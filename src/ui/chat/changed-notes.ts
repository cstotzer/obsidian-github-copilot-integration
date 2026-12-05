// The Changed notes block above the chat input (turn-review, design.md
// Decision 8): one row per note the agent changed in the shown conversation,
// with Accept and Decline as icon buttons, and Accept all and Decline all
// below. Empty and hidden without an open review. The chat view decides when
// it redraws; this only draws it. It imports nothing from Obsidian: `setIcon`,
// the modifier-key test and the button style come in through the context.
import type { NoteResolver } from './context';
import { contextNoteLinkEl } from './note-links';
import type { ReviewHost } from './review-host';

export interface ChangedNotesContext {
  /** Puts an icon into `el` (Obsidian's setIcon). */
  setIcon(el: HTMLElement, icon: string): void;
  /** Styles a button as destructive (Decision 12). */
  destructive(el: HTMLElement): void;
  /** Whether the click asks for a new tab or split (`Keymap.isModEvent`). */
  isModEvent(event: MouseEvent): boolean;
  notes?: NoteResolver;
  /** An action threw: the chat view logs it. */
  onError(error: unknown): void;
}

export const BLOCK_TOOLTIP = "The agent's changes to these notes. Leaving this conversation or restarting Obsidian accepts them.";

const basename = (path: string): string => (path.split('/').pop() ?? path).replace(/\.md$/i, '');

export class ChangedNotesView {
  constructor(
    readonly el: HTMLElement,
    private readonly ctx: ChangedNotesContext,
    private readonly host: ReviewHost,
    /** The conversation this view shows, read per call. */
    private readonly conversationId: () => string | null,
  ) {
    el.addClass('copilot-changed-notes');
    this.render();
  }

  /** Redraws from the host's current reviews. */
  render(): void {
    this.el.empty();
    const id = this.conversationId();
    const rows = id ? this.host.list(id) : [];
    this.el.toggleClass('is-hidden', rows.length === 0);
    if (!id || rows.length === 0) return;

    const header = this.el.createDiv({ cls: 'copilot-changed-notes-header', attr: { 'aria-label': BLOCK_TOOLTIP } });
    header.createSpan({ cls: 'copilot-changed-notes-title', text: 'Changed notes' });
    header.createSpan({ cls: 'copilot-changed-notes-count', text: String(rows.length) });

    const list = this.el.createDiv({ cls: 'copilot-changed-notes-list' });
    for (const row of rows) {
      const item = list.createDiv({ cls: 'copilot-changed-notes-row' });
      const label = contextNoteLinkEl(this.ctx.notes, row.path, basename(row.path));
      label.addEventListener('click', (event: MouseEvent) => {
        event.preventDefault();
        this.run(this.host.open(id, row.path, this.ctx.isModEvent(event)));
      });
      item.createSpan({ cls: 'copilot-changed-notes-label' }).appendChild(label);
      const name = label.textContent ?? basename(row.path);
      const actions = item.createDiv({ cls: 'copilot-changed-notes-actions' });
      const accept = actions.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': `Accept the agent's changes in ${name}` } });
      this.ctx.setIcon(accept, 'check');
      accept.addEventListener('click', () => this.host.accept(id, row.path));
      const decline = actions.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': `Decline the agent's changes in ${name}` } });
      this.ctx.setIcon(decline, 'x');
      this.ctx.destructive(decline);
      decline.addEventListener('click', () => this.run(this.host.decline(id, row.path)));
    }

    const footer = this.el.createDiv({ cls: 'copilot-changed-notes-footer' });
    footer.createEl('button', { text: 'Accept all' }).addEventListener('click', () => this.host.acceptAll(id));
    const declineAll = footer.createEl('button', { text: 'Decline all' });
    this.ctx.destructive(declineAll);
    declineAll.addEventListener('click', () => this.run(this.host.declineAll(id)));
  }

  private run(action: Promise<void>): void {
    action.catch((error: unknown) => this.ctx.onError(error));
  }
}
