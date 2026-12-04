// The per-turn link reminder (note-link-guidance; design.md Decisions 5, 6 and
// 8): the SDK's `onUserPromptSubmitted` hook adds one line to the model's
// context for every root prompt of a chat session. It never changes the prompt
// (`modifiedPrompt`) and never blocks it (`decision`), so what the plugin
// stores, shows and sends stays the user's text. A sub-agent's prompt
// (`agentId` set) gets nothing. Nothing here throws into the turn.

import type { SessionHooks } from '@microsoft/copilot-sdk';
import type { Log } from '../../core/diagnostics/logger';

type UserPromptSubmittedHandler = NonNullable<SessionHooks['onUserPromptSubmitted']>;

/**
 * The hook for a chat session: `{ additionalContext: text }` for a root prompt,
 * nothing for a sub-agent's. Logs per Decision 8 (session id only, never the
 * prompt or the reminder); anything that throws ends in a warn line and no
 * reminder, never in a failed turn.
 */
export function createLinkReminderHook(text: string, log: Log): UserPromptSubmittedHandler {
  return (input, invocation) => {
    const session = invocation?.sessionId ?? input?.sessionId;
    try {
      if (input?.agentId) return undefined;
      const output = { additionalContext: text };
      log.debug('Link reminder added', { session });
      return output;
    } catch (error) {
      try {
        log.warn('Link reminder not added', { session }, error);
      } catch {
        // The turn goes on without its reminder and without the line.
      }
      return undefined;
    }
  };
}
