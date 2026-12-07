// A command block in the transcript (chat-commands, slash-menu design.md Decision
// 4): a header row with the command as typed and a chevron, the result below as
// Markdown. Expanded when shown; a click on the header collapses it (not saved).
// It offers no Copy, Insert, Edit or Regenerate: the message around it has none.

import type { CommandItem } from '../../../core/chat/transcript/items';
import type { RenderContext } from '../context';
import type { EntryView } from '../keyed-list';
import { MarkdownStream } from '../markdown-stream';

export class CommandBlockView implements EntryView<CommandItem> {
  private readonly header: HTMLElement;
  private readonly chevron: HTMLElement;
  private readonly typed: HTMLElement;
  private readonly body: HTMLElement;
  private readonly stream: MarkdownStream;
  private expanded = true;
  private item: CommandItem;

  constructor(el: HTMLElement, item: CommandItem, private readonly ctx: RenderContext) {
    this.item = item;
    el.addClass('copilot-transcript-command');
    // The header is a button: the result's visibility is its `aria-expanded`.
    this.header = el.createEl('button', { cls: 'copilot-transcript-row is-clickable copilot-command-block-header', attr: { 'aria-expanded': 'true' } });
    ctx.setIcon(this.header.createSpan({ cls: 'copilot-transcript-dot' }), 'terminal');
    this.typed = this.header.createSpan({ cls: 'copilot-transcript-name' });
    this.chevron = this.header.createSpan({ cls: 'copilot-command-block-chevron' });
    this.body = el.createDiv({ cls: 'copilot-transcript-body copilot-command-block-body' });
    this.stream = new MarkdownStream(this.body.createDiv({ cls: 'copilot-message-content markdown-rendered' }), ctx, item.id);
    this.header.addEventListener('click', () => {
      this.expanded = !this.expanded;
      this.showExpanded();
    });
    this.update(item);
    this.showExpanded();
  }

  update(item: CommandItem): void {
    this.item = item;
    this.typed.setText(item.typed);
    this.stream.update(item.markdown, false);
  }

  private showExpanded(): void {
    this.header.setAttribute('aria-expanded', String(this.expanded));
    this.header.setAttribute('aria-label', `${this.item.typed}, ${this.expanded ? 'collapse' : 'expand'} the result`);
    this.body.toggleClass('is-collapsed', !this.expanded);
    this.chevron.empty();
    this.ctx.setIcon(this.chevron, this.expanded ? 'chevron-down' : 'chevron-right');
  }

  destroy(): void {
    this.stream.destroy();
  }
}
