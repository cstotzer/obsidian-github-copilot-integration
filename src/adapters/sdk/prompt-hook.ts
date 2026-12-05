// The prompt context hook (note-link-guidance, design.md Decisions 5, 6 and 8,
// and turn-review, Decision 7): the SDK's `onUserPromptSubmitted` hook adds
// the link reminder and a per-turn block (the declined notes) to the model's
// context for every root prompt of a chat session. It never changes the prompt
// (`modifiedPrompt`) and never blocks it (`decision`), so what the plugin
// stores, shows and sends stays the user's text, and the CLI keeps it out of
// the user's message and the rewind points. A sub-agent's prompt (`agentId`
// set) gets nothing and does not take the per-turn block. Nothing here throws
// into the turn.

import type { SessionHooks } from '@microsoft/copilot-sdk';
import type { Log } from '../../core/diagnostics/logger';

type UserPromptSubmittedHandler = NonNullable<SessionHooks['onUserPromptSubmitted']>;

export interface PromptContext {
  /** The line added to every root prompt. */
  reminder?: string;
  /** The block for this turn, once; called only for a root prompt. */
  perTurn?: () => string | null;
}

/**
 * The hook for a chat session: `{ additionalContext }` for a root prompt (the
 * reminder, then the per-turn block), nothing for a sub-agent's. Logs the
 * session id and lengths only, never the prompt or the context; anything that
 * throws ends in a warn line and no context, never in a failed turn.
 */
export function createPromptContextHook(context: PromptContext, log: Log): UserPromptSubmittedHandler {
  return (input, invocation) => {
    const session = invocation?.sessionId ?? input?.sessionId;
    try {
      if (input?.agentId) return undefined;
      const perTurn = context.perTurn?.() ?? null;
      const parts = [context.reminder, perTurn].filter((part): part is string => typeof part === 'string' && part !== '');
      if (parts.length === 0) return undefined;
      const output = { additionalContext: parts.join('\n\n') };
      log.debug('Prompt context added', { session, reminder: !!context.reminder, perTurnLength: perTurn?.length ?? 0 });
      return output;
    } catch (error) {
      try {
        log.warn('Prompt context not added', { session }, error);
      } catch {
        // The turn goes on without its context and without the line.
      }
      return undefined;
    }
  };
}
