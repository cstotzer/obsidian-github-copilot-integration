import type { CopilotSession } from '@microsoft/copilot-sdk';
import { ChatThread } from './chatTypes';
import { runTurn, type RunTurnOptions, type TurnResult } from './turnRunner';
import type { Log } from './core/diagnostics/logger';
import type { SessionOptions } from './core/ports/copilot-runtime';
import { RuntimeNotRunning, isRuntimeNotRunning } from './core/runtime/state';

export const CHAT_SYSTEM_MESSAGE = 'You are a helpful AI assistant integrated into Obsidian. When helping users with their documents, provide suggestions, explanations, and content they can use. Never attempt to create, modify, or save files yourself - only provide the content or suggestions. If the user asks you to make changes to their document, provide the modified content that they can review and apply.';

/** The part of the runtime manager chat uses (runtime-connection). */
export interface ChatRuntime {
  /** Waits while Copilot is starting; rejects with RuntimeNotRunning, or an AbortError when `signal` aborts. */
  createSession(options: SessionOptions, signal?: AbortSignal): Promise<CopilotSession>;
  /** Counts a running turn, so a settings restart waits for it. */
  beginActivity(): () => void;
}

// ── Chat Session Manager ───────────────────────────────────────────────────────

/** Timing overrides for runTurn; only tests pass them. */
type TurnTimingOptions = Pick<RunTurnOptions, 'inactivityMs' | 'abortConfirmMs' | 'timers'>;

export class ChatSessionManager {
  private runtime: () => ChatRuntime | null;
  private activeSessions: Map<string, CopilotSession>;
  private turnTiming: TurnTimingOptions;
  private log: Log;

  /**
   * @param runtime the current runtime, or null while there is none (after unload).
   * @param log the chat-session Log (diagnostics-logging).
   */
  constructor(runtime: () => ChatRuntime | null, log: Log, turnTiming: TurnTimingOptions = {}) {
    this.runtime = runtime;
    this.log = log;
    this.activeSessions = new Map();
    this.turnTiming = turnTiming;
  }

  /**
   * Get or create a Copilot session for a thread. Waits while Copilot is
   * starting; rejects with RuntimeNotRunning when it isn't running, and with an
   * AbortError when `signal` aborts the wait. Other failures resolve to null.
   */
  async getOrCreateSession(thread: ChatThread, signal?: AbortSignal): Promise<CopilotSession | null> {
    // Return existing session if available
    if (this.activeSessions.has(thread.id)) {
      return this.activeSessions.get(thread.id)!;
    }

    const runtime = this.runtime();
    if (!runtime) throw new RuntimeNotRunning({ status: 'stopped' });

    try {
      // Streaming, the denied tools and the working directory (ADR 0009) are set by the runtime.
      const session = await runtime.createSession({ model: thread.model, systemMessage: CHAT_SYSTEM_MESSAGE }, signal);
      this.activeSessions.set(thread.id, session);
      return session;
    } catch (error) {
      if (isRuntimeNotRunning(error) || (error instanceof Error && error.name === 'AbortError')) throw error;
      this.log.error('Failed to create Copilot session:', error);
      return null;
    }
  }

  /**
   * Run one turn in the thread's session. Output reaches onDelta only while
   * the turn runs; aborting the signal cancels the turn on the CLI.
   */
  async sendMessage(
    thread: ChatThread,
    content: string,
    onDelta: (deltaContent: string) => void,
    signal?: AbortSignal
  ): Promise<TurnResult> {
    // A settings restart waits until this turn has ended.
    const endActivity = this.runtime()?.beginActivity() ?? (() => {});
    try {
      const session = await this.getOrCreateSession(thread, signal);
      if (!session) {
        throw new Error('Failed to create session');
      }

      const result = await runTurn(session, content, { ...this.turnTiming, onDelta, signal });

      // The CLI stopped unexpectedly: its sessions are gone, so forget this one
      // without disconnect(), which would wait on a dead connection.
      if (result.runtimeLost) {
        this.activeSessions.delete(thread.id);
      } else if (result.cancelConfirmed === false) {
        // The CLI did not confirm the end of the turn: the session may still be
        // busy, so the next message in this thread gets a new one.
        this.dropSession(thread.id);
      }
      return result;
    } finally {
      endActivity();
    }
  }

  /**
   * Forgets every session without disconnecting: the CLI they belonged to
   * stopped unexpectedly (runtime-crash-recovery, Decision 3).
   */
  forgetAllSessions(): void {
    this.activeSessions.clear();
  }

  /** Forget a session at once and disconnect it in the background. */
  private dropSession(threadId: string): void {
    const session = this.activeSessions.get(threadId);
    if (!session) return;
    this.activeSessions.delete(threadId);
    session.disconnect().catch((error: unknown) => {
      this.log.error('Error disconnecting session:', error);
    });
  }

  /**
   * Destroy a specific session
   */
  async destroySession(threadId: string): Promise<void> {
    const session = this.activeSessions.get(threadId);
    if (session) {
      try {
        await session.disconnect();
      } catch (error) {
        this.log.error('Error destroying session:', error);
      }
      this.activeSessions.delete(threadId);
    }
  }

  /**
   * Destroy all active sessions
   */
  async destroyAllSessions(): Promise<void> {
    const destroyPromises = Array.from(this.activeSessions.keys()).map((threadId) =>
      this.destroySession(threadId)
    );
    await Promise.all(destroyPromises);
    this.activeSessions.clear();
  }

  /**
   * Check if a session exists for a thread
   */
  hasSession(threadId: string): boolean {
    return this.activeSessions.has(threadId);
  }
}
