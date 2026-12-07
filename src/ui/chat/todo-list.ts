// The agent's todo list above the status line (chat-transcript design.md
// Decision 5): one row per item, checked when done, a dot while in progress.
// Hidden when the list is empty or unavailable for the session.

import type { TodoItem } from '../../core/ports/copilot-session';
import type { RenderContext } from './context';
import { appendPlainWithNoteLinks } from './note-links';

const ICONS: Record<TodoItem['status'], string> = {
  pending: 'circle',
  in_progress: 'circle-dot',
  done: 'circle-check',
};

export class TodoList {
  constructor(readonly el: HTMLElement, private readonly ctx: RenderContext) {
    el.addClass('kinetic-todo-list');
    this.render(null);
  }

  /** The new list; null or empty hides it. */
  render(items: readonly TodoItem[] | null): void {
    this.el.empty();
    const visible = !!items && items.length > 0;
    this.el.toggleClass('is-hidden', !visible);
    if (!visible) return;
    for (const item of items) {
      const row = this.el.createDiv({ cls: `kinetic-todo is-${item.status.replace('_', '-')}` });
      const icon = row.createSpan({ cls: 'kinetic-todo-icon' });
      this.ctx.setIcon(icon, ICONS[item.status]);
      // Plain text, the vault paths of notes as links (note-link-replies, Decision 12).
      appendPlainWithNoteLinks(row.createSpan({ cls: 'kinetic-todo-title' }), item.title, this.ctx, item.id);
    }
  }
}
