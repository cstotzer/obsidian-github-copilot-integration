// Renderers of the transcript's simple items: text (live Markdown), reasoning
// ("Thought for N s", collapsed), notices, user prompts, and kinds this
// version does not show (chat-transcript design.md Decision 5).

import type { NoticeItem, ReasoningItem, TextItem, TranscriptItem, UserItem } from '../../../core/chat/transcript/items';
import type { RenderContext } from '../context';
import type { EntryView } from '../keyed-list';
import { formatTime } from '../format';
import { linkNotePaths } from '../../../core/chat/note-paths';
import { MarkdownStream } from '../markdown-stream';
import { appendPlainWithNoteLinks, noteLookupOf } from '../note-links';
import { STATUS_ICONS } from './blocks';
import { renderUserMessage } from '../user-markdown';

export class TextView implements EntryView<TextItem> {
  private readonly stream: MarkdownStream;

  constructor(el: HTMLElement, item: TextItem, ctx: RenderContext) {
    el.addClass('copilot-transcript-text');
    // The neutral marker on the reply's line (chat-transcript-layout, design.md Decision 1).
    el.createSpan({ cls: 'copilot-transcript-dot is-text' });
    // Vault paths of notes show as note links (note-link-replies); the text of the item stays as the agent wrote it.
    const lookup = ctx.notes ? noteLookupOf(ctx.notes) : null;
    const prepare = lookup ? (markdown: string, open: boolean) => linkNotePaths(markdown, lookup, { open }).markdown : undefined;
    this.stream = new MarkdownStream(el.createDiv({ cls: 'copilot-message-content markdown-rendered' }), ctx, item.id, prepare);
    this.update(item);
  }

  update(item: TextItem): void {
    this.stream.update(item.markdown, item.streaming);
  }

  destroy(): void {
    this.stream.destroy();
  }
}

/** "Thought for N s": N from the first to the last piece of reasoning, at least 1. */
export function thoughtLabel(item: ReasoningItem): string {
  if (!item.done) return 'Thinking…';
  const seconds = Math.max(1, Math.round((item.lastAt - item.firstAt) / 1000));
  return `Thought for ${seconds} s`;
}

export class ReasoningView implements EntryView<ReasoningItem> {
  private readonly row: HTMLElement;
  private readonly label: HTMLElement;
  private readonly time: HTMLElement;
  private body: HTMLElement | null = null;
  private expanded: boolean;
  private item: ReasoningItem;

  constructor(private readonly el: HTMLElement, item: ReasoningItem, private readonly ctx: RenderContext) {
    this.item = item;
    this.expanded = ctx.verbose;
    el.addClass('copilot-transcript-reasoning');
    this.row = el.createDiv({ cls: 'copilot-transcript-row is-clickable' });
    ctx.setIcon(this.row.createSpan({ cls: 'copilot-transcript-dot' }), 'brain');
    this.label = this.row.createSpan({ cls: 'copilot-transcript-summary' });
    this.time = this.row.createSpan({ cls: 'copilot-transcript-time' });
    this.row.addEventListener('click', () => {
      this.expanded = !this.expanded;
      this.renderBody();
    });
    this.update(item);
  }

  update(item: ReasoningItem): void {
    this.item = item;
    this.label.setText(thoughtLabel(item));
    this.time.setText(formatTime(item.firstAt));
    this.renderBody();
  }

  private renderBody(): void {
    this.el.toggleClass('is-expanded', this.expanded);
    if (!this.expanded) {
      this.body?.remove();
      this.body = null;
      return;
    }
    if (!this.body) this.body = this.el.createDiv({ cls: 'copilot-transcript-body copilot-transcript-reasoning-text' });
    // Plain text with the vault paths of notes as links (note-link-replies, Decision 12).
    appendPlainWithNoteLinks(this.body, this.item.text, this.ctx, this.item.id, { open: !this.item.done });
  }
}

/** A notice's marker: failed (x), stopped (square) or neutral (chat-transcript-layout, design.md Decision 1). */
function noticeMarker(notice: NoticeItem['notice']): { cls: 'is-failed' | 'is-stopped' | 'is-text'; icon?: string } {
  if (notice === 'error' || notice === 'inactive' || notice === 'stopped-unexpectedly') return { cls: 'is-failed', icon: STATUS_ICONS.failed };
  if (notice === 'cancelled' || notice === 'interrupted') return { cls: 'is-stopped', icon: STATUS_ICONS.stopped };
  return { cls: 'is-text' };
}

export class NoticeView implements EntryView<NoticeItem> {
  constructor(private readonly el: HTMLElement, item: NoticeItem, private readonly ctx: RenderContext) {
    el.addClass('copilot-transcript-notice');
    this.update(item);
  }

  update(item: NoticeItem): void {
    this.el.empty();
    for (const cls of ['is-error', 'is-cancelled', 'is-info', 'copilot-transcript-divider', 'is-resumed', 'is-not-resumed']) this.el.removeClass(cls);
    // A resume's outcome is a divider across the column, with no marker (resume-dividers, design.md Decision 2;
    // a straight line, a glyph and the label, subtle-dividers, design.md Decision 2).
    if (item.notice === 'resumed' || item.notice === 'not-resumed') {
      const resumed = item.notice === 'resumed';
      this.el.addClass('copilot-transcript-divider', resumed ? 'is-resumed' : 'is-not-resumed');
      this.el.createSpan({ cls: 'copilot-transcript-divider-line' });
      const text = this.el.createSpan({ cls: 'copilot-transcript-divider-text' });
      // U+FE0E asks for the text form of the warning sign, so it is not drawn as a colour emoji.
      const glyph = text.createSpan({ cls: 'copilot-transcript-divider-glyph', text: resumed ? '\u21BA' : '\u26A0\uFE0E' });
      glyph.setAttribute('aria-hidden', 'true');
      text.createSpan({ cls: 'copilot-transcript-divider-label', text: item.text });
      this.el.createSpan({ cls: 'copilot-transcript-divider-line' });
      return;
    }
    this.el.addClass(item.notice === 'error' || item.notice === 'inactive' || item.notice === 'stopped-unexpectedly'
      ? 'is-error'
      : item.notice === 'cancelled' || item.notice === 'interrupted' ? 'is-cancelled' : 'is-info');
    const marker = noticeMarker(item.notice);
    const dot = this.el.createSpan({ cls: `copilot-transcript-dot ${marker.cls}` });
    if (marker.icon) this.ctx.setIcon(dot, marker.icon);
    this.el.createSpan({ text: item.text });
  }
}

export class UserView implements EntryView<UserItem> {
  constructor(private readonly el: HTMLElement, item: UserItem, private readonly ctx: RenderContext) {
    el.addClass('copilot-transcript-user', 'markdown-rendered');
    this.update(item);
  }

  /** The prompt as Obsidian Markdown (user-message-markdown, Decision 2). */
  update(item: UserItem): void {
    this.el.empty();
    this.el.removeClass('copilot-md-plain');
    void renderUserMessage(this.el, item.text, this.ctx, item.id);
  }
}

/** Kinds this version does not show (reserved ones, or from a newer version): nothing. */
export class HiddenView implements EntryView<TranscriptItem> {
  constructor(el: HTMLElement) {
    el.addClass('copilot-transcript-hidden');
  }

  update(): void {}
}
