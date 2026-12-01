// The approval card (tool-permissions, design.md Decisions 7 and 8): a row on
// the reply's line, right below its tool call's block. Open, it is built from
// sections (header, main argument, reason, arguments, a detail section kept
// empty for the vault write change's diff, comment, buttons). Answered, it is
// one line. A card that fails to render denies its request.

import type { PermissionItem } from '../../../core/chat/transcript/items';
import type { PermissionAnswer } from '../../../core/permissions/types';
import type { RenderContext } from '../context';
import { RENDER_ERROR_TEXT, type EntryView } from '../keyed-list';
import { STATUS_ICONS } from './blocks';

const displayName = (item: PermissionItem): string => item.toolTitle ?? item.toolName;

/** The one line of an answered card. */
export function outcomeText(item: PermissionItem): string {
  const name = displayName(item);
  switch (item.state) {
    case 'allowed-once':
      return `Allowed once: ${name}${item.mainArg ? ` ${item.mainArg}` : ''}`;
    case 'allowed-session':
      return `Allowed for this session${item.sessionScopeLabel ? ` (${item.sessionScopeLabel})` : ''}: ${name}`;
    case 'allowed-by-session':
      return `Allowed by session approval${item.sessionScopeLabel ? ` (${item.sessionScopeLabel})` : ''}: ${name}`;
    case 'denied-user':
      return `Denied by you: ${name}${item.comment ? `: “${item.comment}”` : ''}`;
    case 'denied-stopped':
      return `Denied: the turn was stopped (${name})`;
    case 'denied-closed':
      return `Denied: the chat was closed (${name})`;
    case 'denied-left':
      return `Denied: you left the conversation (${name})`;
    case 'denied-error':
      return `Denied: the card could not be shown (${name})`;
    default:
      // A state from a newer version.
      return `Answered: ${name}`;
  }
}

function marker(item: PermissionItem): { cls: string; icon: string } {
  if (item.state === 'open') return { cls: 'is-attention', icon: 'shield-question' };
  if (item.state === 'allowed-once' || item.state === 'allowed-session' || item.state === 'allowed-by-session') return { cls: 'is-succeeded', icon: STATUS_ICONS.succeeded };
  if (item.state === 'denied-error') return { cls: 'is-failed', icon: STATUS_ICONS.failed };
  return { cls: 'is-denied', icon: STATUS_ICONS.denied };
}

/** Elements whose own Enter the card leaves alone (a button clicks itself). */
const OWN_ENTER = new Set(['BUTTON', 'A', 'SUMMARY', 'TEXTAREA', 'SELECT']);

export class PermissionView implements EntryView<PermissionItem> {
  private item: PermissionItem;
  /** Set once this card sent an answer (or a render-failed denial); later answers are dropped. */
  private answered = false;
  private argsOpen = false;

  constructor(private readonly el: HTMLElement, item: PermissionItem, private readonly ctx: RenderContext) {
    this.item = item;
    el.addClass('copilot-permission');
    this.render(true);
  }

  update(item: PermissionItem): void {
    this.item = item;
    this.render(false);
  }

  private render(opening: boolean): void {
    this.el.empty();
    try {
      if (this.item.state === 'open') this.renderCard(opening);
      else this.renderLine();
    } catch (error) {
      this.renderFailed(error);
    }
  }

  private dot(parent: HTMLElement): void {
    const m = marker(this.item);
    const dot = parent.createSpan({ cls: `copilot-transcript-dot ${m.cls}` });
    this.ctx.setIcon(dot, m.icon);
  }

  private renderLine(): void {
    this.el.removeClass('is-open');
    const line = this.el.createDiv({ cls: 'copilot-permission-outcome' });
    this.dot(line);
    line.createSpan({ text: outcomeText(this.item) });
  }

  private renderCard(opening: boolean): void {
    const item = this.item;
    this.el.addClass('is-open');
    const card = this.el.createDiv({ cls: 'copilot-permission-card', attr: { tabindex: '0', role: 'group', 'aria-label': `Approval for ${displayName(item)}` } });
    this.dot(card);

    // Header: title, raw name, server tag, read-only label.
    const header = card.createDiv({ cls: 'copilot-permission-header' });
    header.createSpan({ cls: 'copilot-permission-title', text: `Allow ${displayName(item)}?` });
    if (item.toolTitle && item.toolTitle !== item.toolName) header.createSpan({ cls: 'copilot-permission-name', text: item.toolName });
    if (item.mcpServer) header.createSpan({ cls: 'copilot-transcript-tag copilot-permission-server', text: item.mcpServer });
    if (item.readOnlyHint) header.createSpan({ cls: 'copilot-transcript-tag copilot-permission-readonly', text: 'read-only (server says)' });

    if (item.mainArg) card.createEl('pre', { cls: 'copilot-permission-main', text: item.mainArg });
    if (item.reason) card.createDiv({ cls: 'copilot-permission-reason', text: item.reason });

    if (item.argsText) {
      const args = card.createDiv({ cls: 'copilot-permission-args' });
      const toggle = args.createEl('button', { cls: 'clickable-icon copilot-permission-args-toggle', text: 'Arguments', attr: { 'aria-expanded': String(this.argsOpen) } });
      let text: HTMLElement | null = null;
      const show = () => {
        toggle.setAttribute('aria-expanded', String(this.argsOpen));
        args.toggleClass('is-expanded', this.argsOpen);
        text?.remove();
        text = this.argsOpen ? args.createEl('pre', { cls: 'copilot-permission-args-text', text: item.argsText }) : null;
      };
      toggle.addEventListener('click', () => {
        this.argsOpen = !this.argsOpen;
        show();
      });
      show();
    }

    // Kept empty: the vault write change shows its diff here (design.md Decision 9).
    card.createDiv({ cls: 'copilot-permission-detail' });

    const comment = card.createEl('input', {
      cls: 'copilot-permission-comment',
      attr: { type: 'text', placeholder: 'Comment for Copilot (optional)', 'aria-label': 'Comment for Copilot (optional)' },
    }) as HTMLInputElement;
    const deny = () => {
      const text = comment.value.trim();
      this.send(text ? { type: 'deny', comment: text } : { type: 'deny' });
    };

    const row = card.createDiv({ cls: 'copilot-permission-buttons' });
    const buttons: HTMLButtonElement[] = [];
    const add = (label: string, aria: string, cta: boolean, onClick: () => void) => {
      const b = row.createEl('button', { cls: `copilot-permission-button${cta ? ' mod-cta' : ''}`, text: label, attr: { 'aria-label': aria } });
      b.addEventListener('click', onClick);
      buttons.push(b);
    };
    add('Allow once', `Allow ${displayName(item)} once`, true, () => this.send({ type: 'allow-once' }));
    if (item.sessionScopeLabel) {
      add(`Allow for this session · ${item.sessionScopeLabel}`, `Allow for this session: ${item.sessionScopeLabel}`, false, () => this.send({ type: 'allow-session' }));
    }
    add('Deny', `Deny ${displayName(item)}`, false, deny);
    this.disableButtons = () => { for (const b of buttons) b.disabled = true; };

    card.addEventListener('keydown', (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target === comment) {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          deny();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          comment.value = '';
        }
        return;
      }
      if (event.key === 'Escape') {
        // This card only: the chat input's Escape (cancel the turn) must not see it.
        event.preventDefault();
        event.stopPropagation();
        deny();
      } else if (event.key === 'Enter' && !(target && OWN_ENTER.has(target.tagName))) {
        event.preventDefault();
        event.stopPropagation();
        this.send({ type: 'allow-once' });
      }
    });

    if (opening && !this.answered && !this.ctx.permissions?.chatInputBusy()) card.focus();
  }

  private disableButtons: () => void = () => {};

  private send(answer: PermissionAnswer): void {
    if (this.answered || !this.ctx.permissions) return;
    this.answered = true;
    this.disableButtons();
    this.ctx.permissions.answer(this.item.id, answer);
  }

  /** The error line in the card's place; an open card's request is denied. */
  private renderFailed(error: unknown): void {
    this.el.empty();
    const line = this.el.createDiv({ cls: 'copilot-transcript-render-error' });
    const dot = line.createSpan({ cls: 'copilot-transcript-dot is-failed' });
    try {
      this.ctx.setIcon(dot, STATUS_ICONS.failed);
    } catch {
      // The icon set may be what failed; the marker stays without an icon.
    }
    line.createSpan({ text: RENDER_ERROR_TEXT });
    const log = this.ctx.permissions?.log ?? this.ctx.log;
    if (this.item.state !== 'open' || this.answered) {
      log.error('An approval card line could not be shown', { requestId: this.item.id }, error);
      return;
    }
    log.error('The approval card could not be shown, denied', { requestId: this.item.id, tool: this.item.toolName }, error);
    // Answer after this render has returned: the answer's own event updates this view.
    const host = this.ctx.permissions;
    if (!host) return;
    this.answered = true;
    const id = this.item.id;
    this.ctx.timers.setTimeout(() => host.answer(id, { type: 'deny', reason: 'render-failed' }), 0);
  }
}
