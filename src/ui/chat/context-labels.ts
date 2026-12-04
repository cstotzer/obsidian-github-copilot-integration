// The label line under a sent user message (vault-context, design.md Decision
// 9): what context the message carried (kind, note name, lines, how it was
// sent), never its content. One line; the labels that do not fit are counted
// as "+N", which shows them all. A label is a note link, so a click opens the
// note as other links in the chat do.
import type { ContextLabel, Delivery } from '../../core/vault-context/items';
import type { RenderContext } from './context';
import { contextNoteLinkEl } from './note-links';

export const DELIVERY_TOOLTIPS: Record<Exclude<Delivery, 'inline'>, string> = {
  reference: 'Sent as a reference',
  unchanged: 'Unchanged, not sent again',
  'left-out': 'Left out: too large',
};

const DELIVERY_ICONS: Record<Exclude<Delivery, 'inline'>, string> = {
  reference: 'link',
  unchanged: 'check',
  'left-out': 'ban',
};

/** The text of a label: the note's name, and for a selection its lines. */
export function labelText(label: ContextLabel): string {
  return label.lines ? `${label.name} · lines ${label.lines[0]}-${label.lines[1]}` : label.name;
}

export class ContextLabelLine {
  readonly el: HTMLElement;
  private readonly chipsEl: HTMLElement;
  private readonly more: HTMLButtonElement;
  private hidden = 0;
  private expanded = false;

  constructor(labels: readonly ContextLabel[], private readonly ctx: Pick<RenderContext, 'setIcon' | 'notes'>) {
    this.el = createDiv({ cls: 'copilot-message-context' });
    this.chipsEl = this.el.createDiv({ cls: 'copilot-message-context-labels' });
    for (const label of labels) this.chip(label);
    this.more = this.el.createEl('button', { cls: 'copilot-message-context-more is-hidden' });
    this.more.addEventListener('click', () => this.toggle());
  }

  /**
   * Counts the labels that do not fit on the line and shows `+N` for them. Called after layout and on
   * resize; while expanded every label shows, and the control only collapses the line again.
   */
  layout(): void {
    if (this.expanded) return;
    const width = this.chipsEl.clientWidth;
    this.hidden = this.chips().filter((chip) => chip.offsetLeft + chip.offsetWidth > width + 1).length;
    this.showControl();
  }

  private toggle(): void {
    this.expanded = !this.expanded;
    this.el.toggleClass('is-expanded', this.expanded);
    this.showControl();
  }

  private showControl(): void {
    const visible = this.expanded || this.hidden > 0;
    this.more.toggleClass('is-hidden', !visible);
    if (!visible) return;
    this.more.setText(this.expanded ? 'Show less' : `+${this.hidden}`);
    this.more.setAttribute('aria-label', this.expanded ? 'Show fewer labels' : `Show ${this.hidden} more`);
  }

  private chips(): HTMLElement[] {
    return Array.from(this.chipsEl.children) as HTMLElement[];
  }

  private chip(label: ContextLabel): void {
    const chip = this.chipsEl.createDiv({ cls: `copilot-message-context-label${label.kind === 'selection' ? ' is-selection' : ''}` });
    const icon = chip.createSpan({ cls: 'copilot-message-context-icon' });
    this.ctx.setIcon(icon, label.kind === 'selection' ? 'text-select' : 'file-text');
    // The note's label as a link to its full path; the lines follow as text (note-link-display, Decision 5).
    chip.appendChild(contextNoteLinkEl(this.ctx.notes, label.path, label.name));
    if (label.lines) chip.appendText(` · lines ${label.lines[0]}-${label.lines[1]}`);
    if (label.delivery !== 'inline') {
      const mark = chip.createSpan({ cls: `copilot-message-context-delivery is-${label.delivery}`, attr: { 'aria-label': DELIVERY_TOOLTIPS[label.delivery] } });
      this.ctx.setIcon(mark, DELIVERY_ICONS[label.delivery]);
    }
  }
}
