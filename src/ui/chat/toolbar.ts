// The chat toolbar (conversation-list, design.md Decision 8): New
// conversation, History, the current conversation's title (click to rename),
// the verbose toggle and the note-context indicator. The chat view owns what
// the buttons do and what the indicator shows.

import type { RenderContext } from './context';

export interface ToolbarActions {
  newConversation(): void;
  openHistory(): void;
  rename(): void;
  toggleVerbose(): void;
}

export class ChatToolbar {
  /** The note-context indicator; the chat view fills it. */
  readonly contextEl: HTMLElement;
  private readonly titleEl: HTMLElement;

  constructor(readonly el: HTMLElement, ctx: Pick<RenderContext, 'setIcon'>, actions: ToolbarActions) {
    el.addClass('copilot-chat-toolbar');

    const newButton = el.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': 'New conversation' } });
    ctx.setIcon(newButton, 'plus');
    newButton.addEventListener('click', () => actions.newConversation());

    const historyButton = el.createEl('button', { cls: 'clickable-icon copilot-chat-history', attr: { 'aria-label': 'Conversation history' } });
    ctx.setIcon(historyButton, 'history');
    historyButton.addEventListener('click', () => actions.openHistory());

    this.titleEl = el.createEl('button', { cls: 'copilot-chat-title', attr: { 'aria-label': 'Rename conversation' } });
    this.titleEl.addEventListener('click', () => actions.rename());

    const verboseButton = el.createEl('button', { cls: 'clickable-icon copilot-chat-verbose', attr: { 'aria-label': 'Toggle verbose transcript' } });
    ctx.setIcon(verboseButton, 'list-tree');
    verboseButton.addEventListener('click', () => actions.toggleVerbose());

    this.contextEl = el.createDiv({ cls: 'copilot-chat-context' });
  }

  get title(): string {
    return this.titleEl.textContent ?? '';
  }

  /**
   * Shows `title`. Obsidian shows a button's aria-label as its tooltip, so the
   * full title stays readable when a long one is cut with an ellipsis.
   */
  setTitle(title: string): void {
    this.titleEl.setText(title);
    this.titleEl.setAttribute('aria-label', `Rename conversation: ${title}`);
  }
}
