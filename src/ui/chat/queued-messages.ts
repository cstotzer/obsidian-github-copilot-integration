// The queued messages below the conversation (chat-queue, design.md Decision
// 5): muted blocks, last in the messages column (ADR 0020). A held block says
// so and offers Play while no turn runs; every block offers Edit.
import type { QueuedMessage } from '../../core/chat/queue';
import type { RenderContext } from './context';
import { appendSelectionLabel } from './selection-label';

export interface QueuedMessagesActions {
  /** Moves the message into the input. */
  edit(id: string): void;
  /** Sends the held message now. */
  play(id: string): void;
}

export interface QueueRenderState {
  held: boolean;
  turnRunning: boolean;
}

export const HELD_TOOLTIP = 'Not sent: the last reply did not complete';

export class QueuedMessagesView {
  constructor(
    readonly el: HTMLElement,
    private readonly ctx: RenderContext,
    private readonly actions: QueuedMessagesActions,
  ) {
    el.addClass('kinetic-queue');
    el.setAttribute('role', 'list');
    el.setAttribute('aria-label', 'Queued messages');
    this.render([], { held: false, turnRunning: false });
  }

  /** Rebuilds the blocks; the list is short and has no streaming state. */
  render(items: readonly QueuedMessage[], state: QueueRenderState): void {
    this.el.empty();
    this.el.toggleClass('is-hidden', items.length === 0);
    for (const item of items) this.renderBlock(item, state);
  }

  private renderBlock(item: QueuedMessage, { held, turnRunning }: QueueRenderState): void {
    const block = this.el.createDiv({
      cls: held ? 'kinetic-queued-message is-held' : 'kinetic-queued-message',
      attr: { role: 'listitem' },
    });
    block.createDiv({ cls: 'kinetic-queued-text', text: item.text });
    if (item.selection) appendSelectionLabel(block.createDiv({ cls: 'kinetic-queued-selection' }), item.selection, this.ctx.notes);

    const footer = block.createDiv({ cls: 'kinetic-queued-footer' });
    footer.createSpan(held
      ? { cls: 'kinetic-queued-label', text: 'Held', attr: { 'aria-label': HELD_TOOLTIP } }
      : { cls: 'kinetic-queued-label', text: 'Queued' });
    if (held && !turnRunning) {
      this.button(footer, 'kinetic-queued-play', 'play', 'Send now', () => this.actions.play(item.id));
    }
    this.button(footer, 'kinetic-queued-edit', 'pencil', 'Move to input', () => this.actions.edit(item.id));
  }

  private button(parent: HTMLElement, cls: string, icon: string, label: string, onClick: () => void): void {
    const button = parent.createEl('button', {
      cls: `clickable-icon kinetic-queued-action ${cls}`,
      attr: { 'aria-label': label },
    });
    this.ctx.setIcon(button, icon);
    button.addEventListener('click', onClick);
  }
}
