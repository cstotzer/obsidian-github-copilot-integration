// The approval card (tool-permissions, design.md Decisions 7 and 8): a row on
// the reply's line, right below its tool call's block. Open, it is built from
// sections (header, main argument, reason, arguments, comment, buttons).
// Answered, it is one line. A card that fails to render denies its request.
// An applied vault write's line is text only: its changes are accepted or declined per note in the Changed notes block (turn-review).

import type { PermissionItem } from '../../../core/chat/transcript/items';
import { cardLineLabel, endingFromCard, statusFor } from '../../../core/chat/transcript/ending';
import type { PermissionAnswer } from '../../../core/permissions/types';
import type { RenderContext } from '../context';
import { RENDER_ERROR_TEXT, type EntryView } from '../keyed-list';
import { STATUS_ICONS } from './blocks';

const displayName = (item: PermissionItem): string => item.toolTitle ?? item.toolName;

/** The main argument as the card shows it: as the CLI sent it. */
function mainArgText(item: PermissionItem): string {
  return item.mainArg ?? '';
}

/** `· from sub-agent <label>` for a card a sub-agent's call raised; empty otherwise. */
export function fromSubagent(item: PermissionItem): string {
  return item.subagentLabel ? `· from sub-agent ${item.subagentLabel}` : '';
}

/**
 * The one line of an answered card, in the words its call's block uses
 * (tool-block-outcomes, Decision 5); a sub-agent's card ends by naming the
 * sub-agent. Saved card states are unchanged, so older lines show these words too.
 */
export function outcomeText(item: PermissionItem): string {
  const from = fromSubagent(item);
  return from ? `${baseOutcomeText(item)} ${from}` : baseOutcomeText(item);
}

function baseOutcomeText(item: PermissionItem): string {
  const name = displayName(item);
  const label = cardLineLabel(item.state);
  const scope = item.sessionScopeLabel ? ` (${item.sessionScopeLabel})` : '';
  switch (item.state) {
    case 'allowed-once':
      return `${label}: ${name}${mainArgText(item) ? ` ${mainArgText(item)}` : ''}`;
    case 'allowed-session':
    case 'allowed-by-session':
      return `${label}${scope}: ${name}`;
    case 'denied-user':
      return `${label}: ${name}${item.comment ? `: “${item.comment}”` : ''}`;
    case 'denied-stopped':
      return `${label}: ${name}`;
    case 'denied-closed':
      return `${label}: ${name} (the chat was closed)`;
    case 'denied-left':
      return `${label}: ${name} (you left the conversation)`;
    case 'denied-error':
      return `${label}: ${name} (card could not be shown)`;
    default:
      // A state from a newer version.
      return `Answered: ${name}`;
  }
}

function marker(item: PermissionItem): { cls: string; icon: string } {
  if (item.state === 'open') return { cls: 'is-attention', icon: 'shield-question' };
  if (item.state === 'allowed-once' || item.state === 'allowed-session' || item.state === 'allowed-by-session') return { cls: 'is-succeeded', icon: STATUS_ICONS.succeeded };
  // The marker follows the call's ending, as the block's does: a cancel is muted.
  const ending = endingFromCard(item.state);
  const status = ending ? statusFor(ending.ending) : 'denied';
  return { cls: `is-${status}`, icon: STATUS_ICONS[status] };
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
    el.addClass('kinetic-permission');
    this.render(true);
  }

  update(item: PermissionItem): void {
    this.item = item;
    this.render(false);
  }

  /** The keyed list removes this card; nothing to release. */
  destroy(): void {}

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
    const dot = parent.createSpan({ cls: `kinetic-transcript-dot ${m.cls}` });
    this.ctx.setIcon(dot, m.icon);
  }

  private renderLine(): void {
    this.el.removeClass('is-open');
    const line = this.el.createDiv({ cls: 'kinetic-permission-outcome' });
    this.dot(line);
    line.createSpan({ text: outcomeText(this.item) });
  }

  private renderCard(opening: boolean): void {
    const item = this.item;
    this.el.addClass('is-open');
    const card = this.el.createDiv({ cls: 'kinetic-permission-card', attr: { tabindex: '0', role: 'group', 'aria-label': `Approval for ${displayName(item)}` } });
    this.dot(card);

    // Header: title, raw name, server tag, read-only label.
    const header = card.createDiv({ cls: 'kinetic-permission-header' });
    header.createSpan({ cls: 'kinetic-permission-title', text: `Allow ${displayName(item)}?` });
    if (item.toolTitle && item.toolTitle !== item.toolName) header.createSpan({ cls: 'kinetic-permission-name', text: item.toolName });
    if (item.mcpServer) header.createSpan({ cls: 'kinetic-transcript-tag kinetic-permission-server', text: item.mcpServer });
    if (item.readOnlyHint) header.createSpan({ cls: 'kinetic-transcript-tag kinetic-permission-readonly', text: 'read-only (server says)' });
    if (item.subagentLabel) header.createSpan({ cls: 'kinetic-permission-subagent', text: fromSubagent(item) });

    if (item.mainArg) card.createEl('pre', { cls: 'kinetic-permission-main', text: mainArgText(item) });
    if (item.reason) card.createDiv({ cls: 'kinetic-permission-reason', text: item.reason });

    if (item.argsText) {
      const args = card.createDiv({ cls: 'kinetic-permission-args' });
      const toggle = args.createEl('button', { cls: 'clickable-icon kinetic-permission-args-toggle', text: 'Arguments', attr: { 'aria-expanded': String(this.argsOpen) } });
      let text: HTMLElement | null = null;
      const show = () => {
        toggle.setAttribute('aria-expanded', String(this.argsOpen));
        args.toggleClass('is-expanded', this.argsOpen);
        text?.remove();
        text = this.argsOpen ? args.createEl('pre', { cls: 'kinetic-permission-args-text', text: item.argsText }) : null;
      };
      toggle.addEventListener('click', () => {
        this.argsOpen = !this.argsOpen;
        show();
      });
      show();
    }

    const comment = card.createEl('input', {
      cls: 'kinetic-permission-comment',
      attr: { type: 'text', placeholder: 'Comment for Copilot (optional)', 'aria-label': 'Comment for Copilot (optional)' },
    }) as HTMLInputElement;
    const deny = () => {
      const text = comment.value.trim();
      this.send(text ? { type: 'deny', comment: text } : { type: 'deny' });
    };

    const row = card.createDiv({ cls: 'kinetic-permission-buttons' });
    const buttons: HTMLButtonElement[] = [];
    const add = (label: string, aria: string, cta: boolean, onClick: () => void) => {
      const b = row.createEl('button', { cls: `kinetic-permission-button${cta ? ' mod-cta' : ''}`, text: label, attr: { 'aria-label': aria } });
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
    const line = this.el.createDiv({ cls: 'kinetic-transcript-render-error' });
    const dot = line.createSpan({ cls: 'kinetic-transcript-dot is-failed' });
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
