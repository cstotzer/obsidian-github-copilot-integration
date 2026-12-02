// One message of the chat (chat-transcript-layout, design.md Decision 4): the
// user's prompt, or a reply with its transcript, its footer (time and, in
// verbose, duration and tokens) and Copy and Insert once it is complete. The
// user's prompt is rendered as Markdown and offers Copy of the typed text.

import type { ChatMessage } from '../../core/chat/types';
import type { TranscriptItem } from '../../core/chat/transcript/items';
import type { RenderContext } from './context';
import { formatReplyMeta, formatTime } from './format';
import { TranscriptView } from './transcript-view';
import { renderUserMessage } from './user-markdown';

/** What Copy and Insert do with a reply's text; the chat view supplies them. */
export interface MessageActions {
  copy(text: string): void;
  insert(text: string): void;
  /** Edit on a user message (message-edit); without it the message offers no Edit. */
  edit?(message: ChatMessage): void;
}

/** A reply's items to show: its saved timeline, or its text for a reply without one. */
export function replyItems(message: ChatMessage): TranscriptItem[] {
  if (message.items) return message.items;
  return message.content ? [{ kind: 'text', id: `${message.id}-0`, markdown: message.content, streaming: false, at: message.timestamp }] : [];
}

export class MessageView {
  readonly el: HTMLElement;
  private readonly transcript: TranscriptView | null = null;
  private readonly footer: HTMLElement;
  private readonly meta: HTMLElement | null = null;
  private starting: HTMLElement | null = null;
  private actionsEl: HTMLElement | null = null;
  /** Whether a user message offers Edit now: not while a turn runs (message-edit, chat-controls). */
  private editable = true;

  constructor(
    private message: ChatMessage,
    private readonly ctx: RenderContext,
    private readonly actions: MessageActions,
  ) {
    this.el = createDiv();
    this.el.addClass('copilot-message', message.role);
    if (message.streaming) this.el.addClass('copilot-message-streaming');

    if (message.role === 'assistant') {
      // The reply's timeline (chat-transcript): text, tool and sub-agent blocks, notes.
      const transcriptEl = this.el.createDiv({ cls: 'copilot-message-transcript' });
      this.transcript = new TranscriptView(transcriptEl, ctx);
      this.transcript.render(replyItems(message));
      if (message.streaming) this.starting = this.el.createDiv({ cls: 'copilot-message-starting' });
    } else {
      // The user's text as Obsidian Markdown, like a reply's (user-message-markdown, Decision 2).
      const promptEl = this.el.createDiv({ cls: 'copilot-message-prompt copilot-message-content markdown-rendered' });
      void renderUserMessage(promptEl, message.content, ctx, message.id);
    }

    // One line: the actions, the time and, on a reply, the meta (design.md Decision 1).
    this.footer = this.el.createDiv({ cls: 'copilot-message-footer' });
    this.footer.createSpan({ cls: 'copilot-message-time', text: formatTime(message.timestamp) });
    if (message.role === 'assistant') {
      // Verbose shows the reply's duration and tokens (by the view's verbose class).
      this.meta = this.footer.createSpan({ cls: 'copilot-message-meta', text: formatReplyMeta(message.turn) });
      if (!message.streaming && message.content) this.addActions();
    } else {
      // Copy gives the text as typed, not as rendered (user-message-markdown, Decision 4).
      this.addActions(false);
    }
  }

  /** While the reply waits or streams: its status line ("Copilot is starting…"; empty clears it). */
  setStarting(text: string): void {
    if (this.starting) this.starting.textContent = text;
  }

  /** The reply is final: ends the streaming look, sets the meta, adds Copy and Insert when it has text. */
  finish(message: ChatMessage = this.message): void {
    this.message = message;
    this.starting?.remove();
    this.starting = null;
    this.el.removeClass('copilot-message-streaming');
    this.actionsEl?.remove();
    this.actionsEl = null;
    if (this.meta) this.meta.textContent = formatReplyMeta(message.turn);
    if (message.content) this.addActions();
  }

  /** Shows or hides Edit on a user message (hidden while a turn runs). */
  setEditable(editable: boolean): void {
    if (this.editable === editable) return;
    this.editable = editable;
    if (this.message.role !== 'user') return;
    this.actionsEl?.remove();
    this.addActions(false);
  }

  /** Shows the reply's current items in its transcript. */
  render(items: readonly TranscriptItem[]): void {
    this.transcript?.render(items);
  }

  setVerbose(verbose: boolean): void {
    this.transcript?.setVerbose(verbose);
  }

  destroy(): void {
    this.transcript?.destroy();
  }

  /** Copy and, on a reply, Insert as quiet icon buttons, first in the footer (design.md Decision 3). */
  private addActions(insert = true): void {
    const actionsEl = createDiv({ cls: 'copilot-message-actions' });
    this.footer.insertBefore(actionsEl, this.footer.firstChild);
    this.actionsEl = actionsEl;
    this.iconButton(actionsEl, 'copy', 'Copy', () => this.actions.copy(this.message.content));
    if (insert) this.iconButton(actionsEl, 'file-input', 'Insert into note', () => this.actions.insert(this.message.content));
    const edit = this.actions.edit;
    if (this.message.role === 'user' && edit && this.editable) this.iconButton(actionsEl, 'pencil', 'Edit message', () => edit(this.message));
  }

  private iconButton(parent: HTMLElement, icon: string, label: string, onClick: () => void): void {
    const btn = parent.createEl('button', { cls: 'clickable-icon copilot-message-action-btn', attr: { 'aria-label': label } });
    this.ctx.setIcon(btn, icon);
    btn.addEventListener('click', onClick);
  }
}
