// The chips above the chat input (vault-context, design.md Decisions 7 and 8):
// the active Markdown note (or its live selection) with a close button, a
// muted restore chip after it was removed, and the selection sent with "Send
// to Copilot Chat". The chat view decides what shows; this only draws it.
import type { ContextItem } from '../../core/vault-context/items';
import { approximateChars } from '../../core/vault-context/prompt';
import type { RenderContext } from './context';
import { selectionLabel } from './selection-label';

export interface ChipRowActions {
  /** × on the active-note chip: the note leaves the context while it stays active. */
  removeActive(): void;
  /** The restore chip: the removed active note comes back. */
  restoreActive(): void;
  /** × on the selection chip. */
  removePinned(): void;
}

export interface ChipRowState {
  /** The items the next message would carry, with their delivery. */
  items: readonly ContextItem[];
  /** The name of the active note whose chip was removed; null when it was not. */
  removedActive: string | null;
}

export const REFERENCE_TOOLTIP = (chars: number): string => `Too large to include (about ${approximateChars(chars)} characters). Copilot reads it with the vault tools.`;
export const LEFT_OUT_TOOLTIP = 'Too large to include, and outside the folders the vault tools may read. Not sent.';

/** The text of an item's chip. */
export function chipText(item: ContextItem): string {
  let text: string;
  if (item.origin === 'pinned') {
    text = selectionLabel({ text: item.text, sourceFile: item.name });
  } else if (item.kind === 'selection' && item.lines) {
    const count = item.lines[1] - item.lines[0] + 1;
    text = `${item.name} · ${count} ${count === 1 ? 'line' : 'lines'} selected`;
  } else {
    text = item.name;
  }
  if (item.delivery === 'reference') text += ' · reference';
  if (item.delivery === 'left-out') text += ' · not sent';
  return text;
}

export class ContextChipRow {
  constructor(
    readonly el: HTMLElement,
    private readonly ctx: Pick<RenderContext, 'setIcon'>,
    private readonly actions: ChipRowActions,
  ) {
    el.addClass('copilot-context-row');
    this.render({ items: [], removedActive: null });
  }

  /** Rebuilds the row; it is empty, and hidden, without a chip. */
  render(state: ChipRowState): void {
    this.el.empty();
    this.el.toggleClass('is-hidden', state.items.length === 0 && state.removedActive === null);
    for (const item of state.items) this.chip(item);
    if (state.removedActive !== null) this.restoreChip(state.removedActive);
  }

  private chip(item: ContextItem): void {
    const classes = ['copilot-context-chip'];
    if (item.kind === 'selection') classes.push('is-selection');
    if (item.delivery === 'reference') classes.push('is-reference');
    if (item.delivery === 'left-out') classes.push('is-left-out');
    const chip = this.el.createDiv({ cls: classes.join(' ') });
    if (item.delivery === 'reference') chip.setAttribute('aria-label', REFERENCE_TOOLTIP(item.chars));
    if (item.delivery === 'left-out') chip.setAttribute('aria-label', LEFT_OUT_TOOLTIP);
    chip.createSpan({ cls: 'copilot-context-label', text: chipText(item) });
    const pinned = item.origin === 'pinned';
    const close = chip.createEl('button', {
      cls: 'clickable-icon copilot-context-remove',
      attr: { 'aria-label': pinned ? 'Remove selection' : 'Remove from context' },
    });
    this.ctx.setIcon(close, 'x');
    close.addEventListener('click', () => (pinned ? this.actions.removePinned() : this.actions.removeActive()));
  }

  private restoreChip(name: string): void {
    const chip = this.el.createEl('button', {
      cls: 'copilot-context-chip is-restore',
      text: `+ ${name}`,
      attr: { 'aria-label': `Add ${name} to the context` },
    });
    chip.addEventListener('click', () => this.actions.restoreActive());
  }
}
