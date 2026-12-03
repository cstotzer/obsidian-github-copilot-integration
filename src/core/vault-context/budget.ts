// The size budget of a message's context (vault-context, design.md Decision 5).
// Sizes are estimates: characters, with the token limit turned into characters
// by CHARS_PER_TOKEN. Pure.
import type { ContextItem } from './items';

export const BUDGET_SHARE = 0.25;
export const CHARS_PER_TOKEN = 4;
/** The budget when the model's prompt limit is not known. */
export const FALLBACK_BUDGET_CHARS = 32_000;

export interface ContextBudget {
  /** What all inline items together may use. */
  budgetChars: number;
  /** What one inline item may use: half the budget. */
  itemCapChars: number;
}

/** 25 % of the model's prompt limit in characters; 32,000 characters without a (positive) limit. */
export function contextBudget(maxPromptTokens?: number): ContextBudget {
  const known = typeof maxPromptTokens === 'number' && Number.isFinite(maxPromptTokens) && maxPromptTokens > 0;
  const budgetChars = known ? Math.round(maxPromptTokens * BUDGET_SHARE * CHARS_PER_TOKEN) : FALLBACK_BUDGET_CHARS;
  return { budgetChars, itemCapChars: Math.floor(budgetChars / 2) };
}

/**
 * Decides each item's delivery in prompt order: inline when it is within the
 * item cap and what the earlier items left, else a reference when the vault
 * tools can read its note, else left out. Items are never cut. Returns new
 * items; sets `readable` from `canRead`.
 */
export function planDelivery(items: readonly ContextItem[], budget: ContextBudget, canRead: (path: string) => boolean): ContextItem[] {
  let left = budget.budgetChars;
  return items.map((item) => {
    const readable = canRead(item.path);
    if (item.chars <= budget.itemCapChars && item.chars <= left) {
      left -= item.chars;
      return { ...item, delivery: 'inline', readable };
    }
    return { ...item, delivery: readable ? 'reference' : 'left-out', readable };
  });
}
