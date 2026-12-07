// One message of the chat (chat-transcript-layout, design.md Decision 4): the
// user's prompt, or a reply with its transcript, its footer (time and, in
// verbose, duration and tokens) and Copy and Insert once it is complete. The
// user's prompt is rendered as Markdown and offers Copy of the typed text and,
// after it, Edit (message-edit).

import type { ChatMessage } from '../../core/chat/types';
import type { ContextLabel } from '../../core/vault-context/items';
import { ContextLabelLine } from './context-labels';
import type { TranscriptItem } from '../../core/chat/transcript/items';
import type { RenderContext } from './context';
import { linkNotePaths, type LinkedText } from '../../core/chat/note-paths';
import { formatReplyMeta, formatTime } from './format';
import { noteLookupOf } from './note-links';
import { TranscriptView } from './transcript-view';
import { renderUserMessage } from './user-markdown';

/** What Copy, Insert and Edit do; the chat view supplies them. */
export interface MessageActions {
  copy(text: string): void;
  insert(text: string): void;
  /** Edit on a user message (message-edit): the chat view asks, rewinds and returns the text to the input. */
  edit(message: ChatMessage): void;
  /** Regenerate on the last reply (message-regenerate): the chat view rewinds and sends the user message again. */
  regenerate(message: ChatMessage): void;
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
  private regenerateBtn: HTMLElement | null = null;
  /** The labels of the context a user message carried, on the footer line, left of the time (vault-context). */
  private contextLine: ContextLabelLine | null = null;

  constructor(
    private message: ChatMessage,
    private readonly ctx: RenderContext,
    private readonly actions: MessageActions,
  ) {
    this.el = createDiv();
    this.el.addClass('copilot-message', message.role);
    if (message.streaming) this.el.addClass('copilot-message-streaming');

    if (message.role === 'system') {
      // A command block (chat-commands): its items in a transcript, no actions; a render error stays inside it.
      const transcriptEl = this.el.createDiv({ cls: 'copilot-message-transcript' });
      this.transcript = new TranscriptView(transcriptEl, ctx);
      this.transcript.render(message.items ?? []);
    } else if (message.role === 'assistant') {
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
    if (message.role === 'user') this.setContext(message.context);
    this.footer.createSpan({ cls: 'copilot-message-time', text: formatTime(message.timestamp) });
    if (message.role === 'assistant') {
      // Verbose shows the reply's duration and tokens (by the view's verbose class).
      this.meta = this.footer.createSpan({ cls: 'copilot-message-meta', text: formatReplyMeta(message.turn) });
      if (!message.streaming && message.content) this.addActions();
    } else if (message.role === 'user') {
      // Copy gives the text as typed, not as rendered (user-message-markdown, Decision 4); Edit follows it (message-edit).
      this.addActions(false);
    }
  }

  /**
   * Shows the labels of the context this user message carried under its text, or removes the line
   * (none, or a message from before labels existed). The rest of the message is not re-rendered.
   */
  setContext(labels: readonly ContextLabel[] | undefined): void {
    this.contextLine?.el.remove();
    this.contextLine = null;
    if (this.message.role !== 'user' || !labels || labels.length === 0) return;
    this.contextLine = new ContextLabelLine(labels, this.ctx);
    this.footer.insertBefore(this.contextLine.el, this.footer.firstChild);
    this.contextLine.layout();
  }

  /** Recounts the labels that do not fit on the line; the chat view calls it when the message's size changed. */
  layoutContext(): void {
    this.contextLine?.layout();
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
    this.regenerateBtn = null;
    if (this.meta) this.meta.textContent = formatReplyMeta(message.turn);
    if (message.content) {
      this.addActions();
      // A reply that ends live: how many paths it showed as links (note-link-replies, Decision 9); none on reopen.
      const linked = this.linked(message.content);
      if (linked) this.ctx.log.debug('Reply note paths shown as links', { id: message.id, converted: linked.converted, labelled: linked.labelled });
    }
  }

  /** The reply's text with its vault paths as note links, as of now; null without a resolver or when converting fails (warned). */
  private linked(content: string): LinkedText | null {
    if (this.message.role !== 'assistant' || !this.ctx.notes) return null;
    try {
      return linkNotePaths(content, noteLookupOf(this.ctx.notes));
    } catch (error) {
      this.ctx.log.warn('Note paths could not be shown as links, showing the text unchanged', { id: this.message.id }, error);
      return null;
    }
  }

  /** What Copy and Insert give: a reply's text with its paths as links (read at click time), a user message as typed. */
  private shared(): string {
    return this.linked(this.message.content)?.markdown ?? this.message.content;
  }

  /**
   * Offers Regenerate (message-regenerate, design.md Decision 1) after Copy and Insert, or takes it away.
   * Only an ended reply offers it, also one without text, where it is the row's only icon. `finish()`
   * rebuilds the icons without it, so the chat view asks again after a reply ends.
   */
  setRegenerate(offered: boolean): void {
    if (offered) {
      if (this.message.role !== 'assistant' || this.message.streaming || this.regenerateBtn) return;
      const actionsEl = this.actionsEl ?? this.createActions();
      // Hidden while a turn runs by the messages container's `copilot-turn-running` class.
      this.regenerateBtn = this.iconButton(actionsEl, 'refresh-cw', 'Regenerate', () => this.actions.regenerate(this.message), 'copilot-message-regenerate');
    } else if (this.regenerateBtn) {
      this.regenerateBtn.remove();
      this.regenerateBtn = null;
      // A row made only for Regenerate goes with it.
      if (this.actionsEl && this.actionsEl.children.length === 0) {
        this.actionsEl.remove();
        this.actionsEl = null;
      }
    }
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

  /** Copy and, on a reply, Insert, on a user message Edit, as quiet icon buttons, first in the footer (design.md Decision 3). */
  private addActions(insert = true): void {
    const actionsEl = this.createActions();
    this.iconButton(actionsEl, 'copy', 'Copy', () => this.actions.copy(this.shared()));
    if (insert) this.iconButton(actionsEl, 'file-input', 'Insert into note', () => this.actions.insert(this.shared()));
    // Hidden while a turn runs by the messages container's `copilot-turn-running` class (message-edit, Decision 9).
    if (this.message.role === 'user') this.iconButton(actionsEl, 'pencil', 'Edit', () => this.actions.edit(this.message), 'copilot-message-edit');
  }

  private createActions(): HTMLElement {
    const actionsEl = createDiv({ cls: 'copilot-message-actions' });
    this.footer.insertBefore(actionsEl, this.contextLine ? this.contextLine.el.nextSibling : this.footer.firstChild);
    this.actionsEl = actionsEl;
    return actionsEl;
  }

  private iconButton(parent: HTMLElement, icon: string, label: string, onClick: () => void, extraCls = ''): HTMLElement {
    const btn = parent.createEl('button', { cls: `clickable-icon copilot-message-action-btn${extraCls ? ` ${extraCls}` : ''}`, attr: { 'aria-label': label } });
    this.ctx.setIcon(btn, icon);
    btn.addEventListener('click', onClick);
    return btn;
  }
}
