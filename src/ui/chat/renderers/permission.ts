// The approval card (tool-permissions, design.md Decisions 7 and 8): a row on
// the reply's line, right below its tool call's block. Open, it is built from
// sections (header, main argument, reason, arguments, a detail section with a
// vault write's diff, comment, buttons). Answered, it is one line. A card that
// fails to render denies its request; a diff that fails to render does not.
// An applied vault write's line offers Undo while the journal has it (vault-undo, Decision 4).

import type { PermissionItem } from '../../../core/chat/transcript/items';
import { cardLineLabel, endingFromCard, statusFor } from '../../../core/chat/transcript/ending';
import type { PermissionAnswer } from '../../../core/permissions/types';
import { undoNoticeParts } from '../../../core/vault-tools/journal';
import { lineCounts } from '../../../core/vault-tools/plan';
import type { RenderContext } from '../context';
import { RENDER_ERROR_TEXT, type EntryView } from '../keyed-list';
import { STATUS_ICONS } from './blocks';
import { noteIdentityLinkEl } from '../note-links';
import { mountDiffView, type DiffViewHandle } from './diff-view';

/** The Undo button's accessible name and tooltip (Obsidian shows `aria-label` as the tooltip). */
export const UNDO_LABEL = 'Undo this edit. Available until Obsidian restarts.';

/** Above this many characters before or after, the card describes the change by its size instead (vault-write-tools Decision 7). */
export const DIFF_MAX_CHARS = 200_000;

const fmt = (n: number) => n.toLocaleString('en-US');
/** "1 line", "<n> lines" (singular only for exactly 1). */
const lines = (n: number): string => `${fmt(n)} ${n === 1 ? 'line' : 'lines'}`;

/** Lines of a text as the diff counts them: a final line break ends the last line. */
function lineCount(text: string | null): number {
  if (!text) return 0;
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

const displayName = (item: PermissionItem): string => item.toolTitle ?? item.toolName;

/** A note's file name without `.md`: what a card shows where no link can be built. */
const noteFileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');

/**
 * The note's link for a card (note-link-display, Decision 4): its label, linking to its full path, unresolved
 * when the note does not exist. Without a resolver, the file name without `.md` as text.
 */
function noteLink(parent: HTMLElement, ctx: RenderContext, path: string): void {
  const notes = ctx.notes;
  if (!notes) {
    parent.appendText(noteFileName(path));
    return;
  }
  parent.appendChild(noteIdentityLinkEl(notes.noteIdentity(path), path, notes.noteExists(path)));
}

/** A vault tool's main argument as a card shows it when it names no note the card can link: a trailing `.md` removed (Decision 4). */
function mainArgText(item: PermissionItem): string {
  const arg = item.mainArg ?? '';
  return item.toolName.startsWith('vault_') ? arg.replace(/\.md$/i, '') : arg;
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
      return `${label}: ${name}${argText(item) ? ` ${argText(item)}` : ''}`;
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

/** The main argument in the answered line: the note's file name when the card had one, else the argument. */
function argText(item: PermissionItem): string {
  return item.mainArgNote ? noteFileName(item.mainArgNote) : mainArgText(item);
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
  /** The open card's diff editor; destroyed on every re-render and on removal. */
  private diffView: DiffViewHandle | null = null;
  /** The diff's element: keys inside it are not the card's (except Escape). */
  private diffEl: HTMLElement | null = null;
  /** Stops listening to the undo journal; set while subscribed. */
  private unsubscribeUndo: (() => void) | null = null;

  constructor(private readonly el: HTMLElement, item: PermissionItem, private readonly ctx: RenderContext) {
    this.item = item;
    el.addClass('copilot-permission');
    // The keyed list updates only changed items, so the line follows its journal entry itself (also inside a sub-agent block).
    const undo = ctx.undo;
    if (undo) {
      this.unsubscribeUndo = undo.subscribe((id) => {
        if (id === this.item.toolCallId && this.item.state !== 'open') this.render(false);
      });
    }
    this.render(true);
  }

  update(item: PermissionItem): void {
    this.item = item;
    this.render(false);
  }

  /** The keyed list removes this card. */
  destroy(): void {
    this.destroyDiff();
    this.unsubscribeUndo?.();
    this.unsubscribeUndo = null;
  }

  private destroyDiff(): void {
    const view = this.diffView;
    this.diffView = null;
    this.diffEl = null;
    if (!view) return;
    try {
      view.destroy();
    } catch (error) {
      (this.ctx.permissions?.log ?? this.ctx.log).error('The diff could not be closed', error);
    }
  }

  private render(opening: boolean): void {
    this.destroyDiff();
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
    const item = this.item;
    const notes = this.ctx.notes;
    if (item.state === 'allowed-once' && item.mainArgNote && notes) {
      // The note as a link at the end of the line, in the words baseOutcomeText gives (note-link-display, Decision 4).
      const text = line.createSpan({ text: `${cardLineLabel(item.state)}: ${displayName(item)} ` });
      noteLink(text, this.ctx, item.mainArgNote);
      if (fromSubagent(item)) text.appendText(` ${fromSubagent(item)}`);
    } else {
      line.createSpan({ text: outcomeText(item) });
    }
    this.renderUndo(line);
  }

  /** Undo on an applied write's line, or "Undone" after it; nothing without a journal entry. */
  private renderUndo(line: HTMLElement): void {
    const undo = this.ctx.undo;
    const id = this.item.toolCallId;
    if (!undo || !id || this.item.state !== 'allowed-once') return;
    const entry = undo.entryFor(id);
    if (!entry) return;
    if (entry.state === 'undone') {
      line.createSpan({ cls: 'copilot-permission-undone', text: ' · Undone' });
      return;
    }
    const button = line.createEl('button', { cls: 'clickable-icon copilot-permission-undo', attr: { 'aria-label': UNDO_LABEL } });
    this.ctx.setIcon(button, 'undo-2');
    button.addEventListener('click', () => {
      button.disabled = true;
      // The journal's event re-renders this line; a refusal leaves the button for another try.
      void undo.undo(id).then(
        (outcome) => undo.notify(undoNoticeParts(outcome)),
        (error) => {
          button.disabled = false;
          this.ctx.log.error('Undo failed', error);
        },
      );
    });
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
    if (item.subagentLabel) header.createSpan({ cls: 'copilot-permission-subagent', text: fromSubagent(item) });

    if (item.mainArgNote) noteLink(card.createEl('pre', { cls: 'copilot-permission-main' }), this.ctx, item.mainArgNote);
    else if (item.mainArg) card.createEl('pre', { cls: 'copilot-permission-main', text: mainArgText(item) });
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

    // A vault write's change; empty for every other card.
    const detail = card.createDiv({ cls: 'copilot-permission-detail' });
    if (item.diff) this.renderDiff(detail, item.diff);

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
      // Inside the diff, only Escape is the card's.
      if (event.key !== 'Escape' && this.isInDiff(target)) return;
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

  /** The header line and the diff; too large → its size; a failure → a line and an error, the card stays answerable. */
  private renderDiff(detail: HTMLElement, diff: NonNullable<PermissionItem['diff']>): void {
    const { removed, added } = lineCounts(diff.before, diff.after);
    // A new note names the folder it goes to (as text: folders stay paths), or the vault root (note-link-create, Decision 5).
    const slash = diff.path.lastIndexOf('/');
    const where = slash === -1 ? 'at the vault root' : `in ${diff.path.slice(0, slash)}`;
    const rest = diff.before === null
      ? ` · new note ${where} · ${lines(lineCount(diff.after))}`
      : ` · ${lines(removed)} removed, ${fmt(added)} added`;
    const header = detail.createDiv({ cls: 'copilot-permission-diff-header' });
    noteLink(header, this.ctx, diff.path);
    header.appendText(rest);
    if ((diff.before?.length ?? 0) > DIFF_MAX_CHARS || diff.after.length > DIFF_MAX_CHARS) {
      detail.createDiv({
        cls: 'copilot-permission-diff-toolarge',
        text: `Too large to show as a diff: ${fmt(lineCount(diff.before))} → ${fmt(lineCount(diff.after))} lines.`,
      });
      return;
    }
    const box = detail.createDiv({ cls: 'copilot-permission-diff' });
    try {
      this.diffView = mountDiffView(box, { before: diff.before, after: diff.after });
      this.diffEl = box;
    } catch (error) {
      box.remove();
      detail.createDiv({ cls: 'copilot-permission-diff-error', text: 'The diff could not be shown.' });
      (this.ctx.permissions?.log ?? this.ctx.log).error('The diff could not be shown', { requestId: this.item.id }, error);
    }
  }

  private isInDiff(target: HTMLElement | null): boolean {
    for (let el = target; el; el = el.parentElement) if (el === this.diffEl) return true;
    return false;
  }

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
