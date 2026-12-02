// The conversation history (conversation-list, design.md Decision 1): an
// Obsidian picker over the saved conversations, most recent activity first,
// filtered by title (every typed word, ignoring case). Choosing one switches
// the chat view to it.

import { SuggestModal, setIcon, type App } from 'obsidian';
import { filterSummaries, type ConversationSummary } from '../../core/conversation-history/titles';

export interface HistoryHost {
  /** The conversations to list, in order (ConversationStore.summaries()). */
  summaries(): ConversationSummary[];
  /** The conversation this chat view shows; marked in the list. */
  currentId: string | null;
  /** A model id's display name. */
  modelName(id: string): string;
  /** Switches the chat view to conversation `id`. */
  choose(id: string): void;
  /** Asks, then deletes conversation `id` (conversation-delete); true when it was deleted. */
  delete(id: string): Promise<boolean>;
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "5 minutes ago", "3 hours ago" or "2 days ago" within a week, else "2 Dec", with the year when it is not this one. */
export function lastActivity(updated: number, now: number = Date.now(), locale?: string): string {
  const age = Math.max(0, now - updated);
  if (age < 7 * DAY) {
    const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    if (age < MINUTE) return relative.format(0, 'second');
    if (age < HOUR) return relative.format(-Math.floor(age / MINUTE), 'minute');
    if (age < DAY) return relative.format(-Math.floor(age / HOUR), 'hour');
    return relative.format(-Math.floor(age / DAY), 'day');
  }
  const sameYear = new Date(updated).getFullYear() === new Date(now).getFullYear();
  return new Date(updated).toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

export class HistoryModal extends SuggestModal<ConversationSummary> {
  private all: ConversationSummary[];

  constructor(app: App, private readonly host: HistoryHost) {
    super(app);
    this.all = host.summaries();
    this.setPlaceholder('Find a conversation by title');
    this.emptyStateText = this.all.length === 0 ? 'No conversations yet' : 'No conversation matches';
    this.setInstructions([
      { command: '↑↓', purpose: 'to navigate' },
      { command: '↵', purpose: 'to open' },
      { command: 'esc', purpose: 'to dismiss' },
    ]);
    this.modalEl.addClass('copilot-history-modal');
  }

  getSuggestions(query: string): ConversationSummary[] {
    return filterSummaries(this.all, query);
  }

  renderSuggestion(summary: ConversationSummary, el: HTMLElement): void {
    el.addClass('copilot-history-item');
    const current = summary.id === this.host.currentId;
    const titleRow = el.createDiv({ cls: 'copilot-history-title' });
    titleRow.createSpan({ text: summary.title });
    if (current) {
      el.addClass('is-current');
      el.setAttribute('aria-current', 'true');
      titleRow.createSpan({ cls: 'copilot-history-current', text: 'Current' });
    }
    const messages = summary.messageCount === 1 ? '1 message' : `${summary.messageCount} messages`;
    el.createDiv({
      cls: 'copilot-history-meta',
      text: `${lastActivity(summary.updated)} · ${messages} · ${this.host.modelName(summary.model)}`,
    });
    // conversation-delete (design.md Decision 5): shown on hover and on the selected row; never chooses the row.
    const remove = el.createEl('button', { cls: 'copilot-history-delete clickable-icon', attr: { 'aria-label': 'Delete conversation' } });
    setIcon(remove, 'trash-2');
    remove.addEventListener('mousedown', (event) => event.stopPropagation());
    remove.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      void this.deleteRow(summary.id);
    });
  }

  /** Asks and deletes; after a delete the list shows again in place, with the query kept. */
  private async deleteRow(id: string): Promise<void> {
    if (!(await this.host.delete(id))) return;
    this.all = this.host.summaries();
    this.emptyStateText = this.all.length === 0 ? 'No conversations yet' : 'No conversation matches';
    this.inputEl.dispatchEvent(new Event('input'));
  }

  onChooseSuggestion(summary: ConversationSummary): void {
    this.host.choose(summary.id);
  }
}
