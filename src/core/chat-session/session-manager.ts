// One Copilot session per conversation, and each message run as a turn
// (chat-session). Moved from src/chatSession.ts by chat-transcript: it now
// works on the CopilotSession port, passes every turn event on, logs each
// turn's start and end without content (design.md Decision 12), and reads the
// agent's todo list when it changes (Decision 8). tool-permissions (design.md
// Decision 7): a session's open approval cards are denied before the session
// is closed or replaced, and its session approvals end with it.

import type { ChatThread } from '../chat/types';
import type { Log } from '../diagnostics/logger';
import type { DenyOpenReason, PermissionAnswer } from '../permissions/types';
import type { CopilotSession, TodoItem } from '../ports/copilot-session';
import type { PluginTool, SessionOptions } from '../ports/copilot-runtime';
import { RuntimeNotRunning, isRuntimeNotRunning } from '../runtime/state';
import type { TurnEvent } from '../turn/events';
import { runTurn, type RunTurnOptions, type TurnResult } from '../turn/run-turn';
import { TodoTracker } from './todos';

/** Asks the agent to link the notes it mentions (note-links, design.md Decision 7); ends every chat system message, with vault tools on or off. */
export const CHAT_NOTE_LINKS_INSTRUCTION =
  'When you mention a note in the vault, link it as a [[wikilink]] with the note\'s vault path, for example [[Projects/Plan]].';

export const CHAT_SYSTEM_MESSAGE = 'You are a helpful AI assistant integrated into Obsidian. When helping users with their documents, provide suggestions, explanations, and content they can use. Never attempt to create, modify, or save files yourself - only provide the content or suggestions. If the user asks you to make changes to their document, provide the modified content that they can review and apply. ' + CHAT_NOTE_LINKS_INSTRUCTION;

/** The system message while vault tools are on (design.md of vault-write-tools, Decision 9; it replaces the read-only text of vault-read-tools). */
export const CHAT_SYSTEM_MESSAGE_VAULT_TOOLS = 'You are a helpful AI assistant integrated into Obsidian. You can read, list and search the user\'s Markdown notes with the vault tools. '
  + 'You may change notes only with vault_create_note and vault_edit_note. The user sees each change as a diff and approves or denies it; '
  + 'never claim a change was made unless the tool reported success. Do not create, modify or save files any other way. '
  + 'Read a note before you edit it and copy old_text exactly from it. If a change is denied or refused, do not repeat it unchanged; '
  + 'tell the user what happened. When the user wants content rather than a change to a note, give it in your reply. '
  + CHAT_NOTE_LINKS_INSTRUCTION;

/** A new chat session's system message for the "Vault tools in chat" setting (chat-session). */
export function chatSystemMessage(vaultToolsOn: boolean): string {
  return vaultToolsOn ? CHAT_SYSTEM_MESSAGE_VAULT_TOOLS : CHAT_SYSTEM_MESSAGE;
}

/** What the debug lines show instead of a plugin tool's arguments and output: they hold note text and queries. */
export const PLUGIN_TOOL_CONTENT_NOT_LOGGED = '[plugin tool: not logged]';

/**
 * Built-ins whose output is a sub-agent's reply, which can quote or paraphrase
 * notes the sub-agent read with the vault tools: their output is logged as its
 * length only (vault-tools, "Vault tool calls are logged without note content").
 */
export const SUBAGENT_OUTPUT_TOOLS: ReadonlySet<string> = new Set(['task', 'read_agent', 'write_agent']);

/** Built-ins whose arguments carry text the main agent writes for a sub-agent (a prompt, a message). */
export const SUBAGENT_PROMPT_TOOLS: ReadonlySet<string> = new Set(['task', 'write_agent']);

/** Short labels and ids of those arguments that are logged as they are; every other text is logged as its length. */
const SUBAGENT_LABEL_FIELDS: ReadonlySet<string> = new Set(['name', 'agent_type', 'mode', 'agent_id']);
/** The fields that hold the text sent to the sub-agent. */
const SUBAGENT_PROMPT_FIELDS: ReadonlySet<string> = new Set(['prompt', 'message']);

const characters = (text: string) => `${text.length.toLocaleString('en-US')} characters`;

/**
 * A sub-agent call's arguments for the debug line: labels and ids as they are,
 * the prompt as `[sub-agent prompt: N characters]`, any other text (the
 * description too: the main agent writes it freely) as `[N characters]`.
 */
export function subagentArguments(args: unknown): unknown {
  if (typeof args === 'string') return `[sub-agent prompt: ${characters(args)}]`;
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return args;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args as Record<string, unknown>)) {
    if (SUBAGENT_LABEL_FIELDS.has(key) || (typeof value !== 'string' && (typeof value !== 'object' || value === null))) result[key] = value;
    else if (typeof value === 'string') result[key] = SUBAGENT_PROMPT_FIELDS.has(key) ? `[sub-agent prompt: ${characters(value)}]` : `[${characters(value)}]`;
    else result[key] = `[${characters(JSON.stringify(value) ?? '')}]`;
  }
  return result;
}

/** `[sub-agent output: 1,234 characters]` */
export function subagentOutputLength(output: string): string {
  return `[sub-agent output: ${output.length.toLocaleString('en-US')} characters]`;
}

/** Tool output logged at debug is cut here. */
export const LOGGED_OUTPUT_MAX = 2_048;

/** The part of the runtime manager chat uses (runtime-connection). */
export interface ChatRuntime {
  /** Waits while Copilot is starting; rejects with RuntimeNotRunning, or an AbortError when `signal` aborts. */
  createSession(options: SessionOptions, signal?: AbortSignal): Promise<CopilotSession>;
  /** Counts a running turn, so a settings restart waits for it. */
  beginActivity(): () => void;
}

export interface ChatSessionManagerOptions extends Pick<RunTurnOptions, 'inactivityMs' | 'abortConfirmMs' | 'timers'> {
  now?: () => number;
  /** A conversation's todo list changed: the new list, or null when it is unavailable for the session. */
  onTodos?: (threadId: string, items: TodoItem[] | null) => void;
  /** The plugin tools for a new chat session (vault-tools, ADR 0022); called per new session. Default: none. */
  tools?: () => readonly PluginTool[];
  /** The system message for a new chat session; called per new session. Default: CHAT_SYSTEM_MESSAGE. */
  systemMessage?: () => string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export class ChatSessionManager {
  private readonly activeSessions = new Map<string, CopilotSession>();
  private readonly todoTrackers = new Map<string, TodoTracker>();
  /** The plugin tool names each session was created with: their arguments and output are not logged. */
  private readonly pluginToolNames = new Map<string, ReadonlySet<string>>();
  private readonly now: () => number;

  /**
   * @param runtime the current runtime, or null while there is none (after unload).
   * @param log the chat-session Log (diagnostics-logging).
   */
  constructor(
    private readonly runtime: () => ChatRuntime | null,
    private readonly log: Log,
    private readonly options: ChatSessionManagerOptions = {},
  ) {
    this.now = options.now ?? Date.now;
  }

  /**
   * Get or create a Copilot session for a thread. Waits while Copilot is
   * starting; rejects with RuntimeNotRunning when it isn't running, and with an
   * AbortError when `signal` aborts the wait. Other failures resolve to null.
   */
  async getOrCreateSession(thread: ChatThread, signal?: AbortSignal): Promise<CopilotSession | null> {
    const existing = this.activeSessions.get(thread.id);
    if (existing) return existing;

    const runtime = this.runtime();
    if (!runtime) throw new RuntimeNotRunning({ status: 'stopped' });

    try {
      // Streaming, the denied tools and the working directory (ADR 0009) are set by the runtime.
      // Tools and system message are read per new session, so a settings change applies to the next conversation.
      const tools = this.options.tools?.() ?? [];
      const systemMessage = this.options.systemMessage?.() ?? CHAT_SYSTEM_MESSAGE;
      const session = await runtime.createSession({ kind: 'chat', model: thread.model, systemMessage, tools }, signal);
      this.activeSessions.set(thread.id, session);
      this.pluginToolNames.set(thread.id, new Set(tools.map((tool) => tool.name)));
      this.todoTrackers.set(thread.id, new TodoTracker(session, this.log, (items) => this.options.onTodos?.(thread.id, items), this.now));
      return session;
    } catch (error) {
      if (isRuntimeNotRunning(error) || (error instanceof Error && error.name === 'AbortError')) throw error;
      this.log.error('Failed to create Copilot session:', error);
      return null;
    }
  }

  /**
   * Run one turn in the thread's session. Events reach onEvent only while the
   * turn runs; aborting the signal cancels the turn on the CLI.
   */
  async sendMessage(
    thread: ChatThread,
    content: string,
    onEvent: (event: TurnEvent) => void,
    signal?: AbortSignal,
  ): Promise<TurnResult> {
    // A settings restart waits until this turn has ended.
    const endActivity = this.runtime()?.beginActivity() ?? (() => {});
    try {
      const session = await this.getOrCreateSession(thread, signal);
      if (!session) {
        throw new Error('Failed to create session');
      }
      const tracker = this.todoTrackers.get(thread.id);
      const stats = new TurnStats(this.pluginToolNames.get(thread.id) ?? new Set());
      const started = this.now();
      this.log.info('Turn started', { thread: thread.id, model: thread.model });

      const result = await runTurn(session, content, {
        inactivityMs: this.options.inactivityMs,
        abortConfirmMs: this.options.abortConfirmMs,
        timers: this.options.timers,
        signal,
        onEvent: (event) => {
          stats.count(event, this.log);
          if (event.type === 'todos-changed') void tracker?.changed();
          onEvent(event);
        },
      });

      this.logTurnEnd(result, this.now() - started, stats);
      // One more read at the end, when the list changed during the turn.
      if (stats.todosChanged && !result.runtimeLost) void tracker?.changed();

      // The CLI stopped unexpectedly: its sessions are gone, so forget this one
      // without disconnect(), which would wait on a dead connection.
      if (result.runtimeLost) {
        this.forget(thread.id);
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

  /** The thread's todo list as last read; empty when there is none or it is unavailable. */
  todos(threadId: string): TodoItem[] {
    return this.todoTrackers.get(threadId)?.current ?? [];
  }

  /** Waits for the thread's todo reads (tests). */
  async todosSettled(threadId: string): Promise<void> {
    await this.todoTrackers.get(threadId)?.settled();
  }

  private logTurnEnd(result: TurnResult, durationMs: number, stats: TurnStats): void {
    const parts = [
      result.runtimeLost ? 'stopped unexpectedly' : result.status,
      `${durationMs} ms`,
      plural(stats.tools, 'tool call', 'tool calls'),
      `${stats.denied} denied`,
    ];
    if (stats.inputTokens || stats.outputTokens) parts.push(`tokens ${stats.inputTokens} in / ${stats.outputTokens} out`);
    this.log.info(`Turn ended: ${parts.join(', ')}`);
    this.log.debug('Turn events', { counts: stats.counts, dropped: stats.counts.activity ?? 0 });
  }

  /**
   * Forgets every session without disconnecting: the CLI they belonged to
   * stopped unexpectedly (runtime-crash-recovery, Decision 3).
   */
  forgetAllSessions(): void {
    this.activeSessions.clear();
    this.todoTrackers.clear();
    this.pluginToolNames.clear();
  }

  private forget(threadId: string): void {
    this.activeSessions.delete(threadId);
    this.todoTrackers.delete(threadId);
    this.pluginToolNames.delete(threadId);
  }

  /** Forget a session at once and disconnect it in the background. */
  private dropSession(threadId: string): void {
    const session = this.activeSessions.get(threadId);
    if (!session) return;
    this.forget(threadId);
    denyOpen(session, 'closed', this.log);
    session.disconnect().catch((error: unknown) => {
      this.log.error('Error disconnecting session:', error);
    });
  }

  /**
   * Denies the open approval cards of a thread's session on the user's behalf
   * (`left`: the user started another conversation). The session stays open.
   */
  denyOpenPermissions(threadId: string, reason: DenyOpenReason): void {
    const session = this.activeSessions.get(threadId);
    if (session) denyOpen(session, reason, this.log);
  }

  /** Sends an approval card's answer to the thread's session (tool-permissions, design.md Decision 8). */
  answerPermission(threadId: string, requestId: string, answer: PermissionAnswer): void {
    const session = this.activeSessions.get(threadId);
    if (!session) {
      this.log.warn('Approval card answered, but its conversation has no session', { requestId });
      return;
    }
    session.answerPermission(requestId, answer);
  }

  /**
   * Closes a thread's session: denies its open cards with `reason` first, then
   * disconnects it. Its session approvals end with it. Used for a model change
   * (`closed`) and a new conversation (`left`).
   */
  async closeSession(threadId: string, reason: DenyOpenReason = 'closed'): Promise<void> {
    const session = this.activeSessions.get(threadId);
    if (!session) return;
    this.forget(threadId);
    denyOpen(session, reason, this.log);
    await this.disconnect(session);
  }

  /**
   * Closes every session of the view (view closed, unload, Reconnect). The open
   * cards of all sessions are denied before this returns its promise and before
   * any disconnect, so a caller that cancels the turn right after sees the
   * cards denied as closed.
   */
  async closeAll(): Promise<void> {
    const sessions = Array.from(this.activeSessions.values());
    this.forgetAllSessions();
    for (const session of sessions) denyOpen(session, 'closed', this.log);
    await Promise.all(sessions.map((session) => this.disconnect(session)));
  }

  private async disconnect(session: CopilotSession): Promise<void> {
    try {
      await session.disconnect();
    } catch (error) {
      this.log.error('Error closing session:', error);
    }
  }

  /**
   * Check if a session exists for a thread
   */
  hasSession(threadId: string): boolean {
    return this.activeSessions.has(threadId);
  }
}

/** Denies a session's open cards; a failure is logged and never stops a close. */
function denyOpen(session: CopilotSession, reason: DenyOpenReason, log: Log): void {
  try {
    session.denyOpenPermissions(reason);
  } catch (error) {
    log.error('Denying open approval cards failed:', error);
  }
}

/** What one turn did, for its log lines. */
class TurnStats {
  readonly counts: Record<string, number> = {};
  tools = 0;
  denied = 0;
  inputTokens = 0;
  outputTokens = 0;
  todosChanged = false;
  private readonly toolNames = new Map<string, string>();

  /** @param quiet plugin tool names whose arguments and output are not logged. */
  constructor(private readonly quiet: ReadonlySet<string>) {}

  count(event: TurnEvent, log: Log): void {
    this.counts[event.type] = (this.counts[event.type] ?? 0) + 1;
    switch (event.type) {
      case 'tool-start':
        if (!this.toolNames.has(event.toolCallId)) this.tools++;
        this.toolNames.set(event.toolCallId, event.toolName);
        log.debug('Tool started', {
          toolCallId: event.toolCallId,
          tool: event.toolName,
          arguments: this.quiet.has(event.toolName)
            ? PLUGIN_TOOL_CONTENT_NOT_LOGGED
            : SUBAGENT_PROMPT_TOOLS.has(event.toolName) ? subagentArguments(event.arguments) : event.arguments,
        });
        break;
      case 'tool-complete': {
        if (!this.toolNames.has(event.toolCallId)) this.tools++;
        if (!event.success && event.errorCode === 'denied') this.denied++;
        const tool = this.toolNames.get(event.toolCallId) ?? 'tool';
        const full = event.detail ?? event.output ?? '';
        const output = this.quiet.has(tool)
          ? PLUGIN_TOOL_CONTENT_NOT_LOGGED
          : SUBAGENT_OUTPUT_TOOLS.has(tool) ? subagentOutputLength(full) : full;
        log.debug('Tool ended', {
          toolCallId: event.toolCallId,
          tool,
          success: event.success,
          ...(event.errorCode ? { code: event.errorCode } : {}),
          ...(event.errorMessage ? { error: event.errorMessage } : {}),
          output: output.length > LOGGED_OUTPUT_MAX ? `${output.slice(0, LOGGED_OUTPUT_MAX)}…` : output,
        });
        break;
      }
      case 'usage':
        this.inputTokens += event.inputTokens ?? 0;
        this.outputTokens += event.outputTokens ?? 0;
        break;
      case 'todos-changed':
        this.todosChanged = true;
        break;
    }
  }
}
