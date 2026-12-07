// Core turn events (chat-transcript, design.md Decision 2; ADR 0019). The SDK
// adapter maps each SDK SessionEvent to one of these, or to `activity` when the
// event is dropped, so the core never sees SDK types. `at` is the event's time
// in ms since the epoch; `agentId` is set for events of a sub-agent.

import type { PermissionCardData } from '../permissions/card';
import type { PermissionOutcome } from '../permissions/types';
import type { EndingReasonCode, ToolEnding } from '../chat/transcript/ending';

interface TurnEventBase {
  at: number;
  /** The sub-agent that sent the event; absent for the main agent and session-level events. */
  agentId?: string;
}

export type TurnEventBody =
  /** Any CLI event the adapter does not map: it only proves the CLI is alive. */
  | { type: 'activity' }
  | { type: 'step-start'; stepId: string }
  /** `phase` here and on `message` is set by phased-output models, e.g. `commentary` or `final_answer`. */
  | { type: 'message-start'; messageId: string; phase?: string }
  | { type: 'message-delta'; messageId: string; delta: string }
  | { type: 'message'; messageId: string; content: string; outputTokens?: number; phase?: string }
  | { type: 'reasoning-delta'; reasoningId: string; delta: string }
  | { type: 'reasoning'; reasoningId: string; content: string }
  | { type: 'intent'; text: string }
  | { type: 'usage'; model?: string; inputTokens?: number; outputTokens?: number; durationMs?: number }
  | { type: 'context'; currentTokens: number; tokenLimit: number }
  | {
      type: 'tool-start';
      toolCallId: string;
      toolName: string;
      title?: string;
      arguments?: unknown;
      mcpServer?: string;
      mcpTool?: string;
      readOnly?: boolean;
      /** The shell command as the CLI shows it, for shell tools. */
      command?: string;
    }
  | { type: 'tool-progress'; toolCallId: string; message: string }
  | { type: 'tool-output'; toolCallId: string; text: string }
  | {
      type: 'tool-complete';
      toolCallId: string;
      success: boolean;
      /** The concise result sent to the model. */
      output?: string;
      /** The detailed result for display (diffs, full text). */
      detail?: string;
      errorCode?: string;
      errorMessage?: string;
    }
  | {
      type: 'subagent-start';
      /** The tool call (the `task` tool) that started the sub-agent. */
      toolCallId: string;
      /** The new sub-agent's id; its own events carry it as `agentId`. */
      childAgentId: string;
      name: string;
      displayName?: string;
      description?: string;
    }
  | {
      type: 'subagent-end';
      toolCallId: string;
      outcome: 'completed' | 'failed' | 'cancelled';
      error?: string;
      durationMs?: number;
      toolCalls?: number;
    }
  | {
      /** A tool call waits for the user's answer on an approval card (tool-permissions). */
      type: 'permission-request';
      requestId: string;
      toolCallId?: string;
      card: PermissionCardData;
      /** The "Allow for this session" option; absent when the card offers none. */
      sessionScope?: { label: string };
    }
  | {
      type: 'permission-resolved';
      requestId: string;
      toolCallId?: string;
      outcome: PermissionOutcome;
      comment?: string;
      scopeLabel?: string;
    }
  | {
      /** A call an earlier "Allow for this session" covers: no card, one line (tool-permissions, task 5.5). */
      type: 'permission-covered';
      requestId: string;
      toolCallId?: string;
      card: PermissionCardData;
      /** The label of the approval that covers the call, e.g. "example.com". */
      scopeLabel: string;
    }
  | {
      /** How a call ended, from the part that knows it: the broker or a plugin tool's result (tool-block-outcomes, ADR 0023). */
      type: 'tool-ending';
      toolCallId: string;
      /** The request kind (`custom-tool`, `hook`, `url`, …), for the log line. */
      kind: string;
      ending: ToolEnding;
      /** Short, for the row. */
      reason: string;
      /** A fixed token for the log line. */
      reasonCode: EndingReasonCode;
      /** The full text for the expanded body. */
      detail?: string;
    }
  | { type: 'compaction'; phase: 'start' | 'end'; success?: boolean }
  | { type: 'todos-changed' }
  /** The conversation's last session could not be resumed, so the turn runs in a new one (conversation-resume, design.md Decision 5). Sent by the session manager, never by the CLI. */
  | { type: 'session-not-resumed' }
  /** The conversation's last session was resumed for this turn (resume-dividers, design.md Decision 1). Sent by the session manager, never by the CLI. */
  | { type: 'session-resumed' }
  /** The turn's prompt reached the session: the CLI's id of that `user.message` event, the point an edit rewinds to (message-edit, Decision 2). `sessionId` is added by the session manager. */
  | { type: 'user-turn'; eventId: string; sessionId?: string }
  /** `errorType` and `errorCode` are the CLI's own values for the failure, when it sent them (gap-cleanup-2, Decision 7). */
  | { type: 'error'; message: string; errorType?: string; errorCode?: string }
  | { type: 'idle' };

export type TurnEvent = TurnEventBase & TurnEventBody;

export type TurnEventType = TurnEvent['type'];
