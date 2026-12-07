// The chat's status line (chat-transcript design.md Decision 5). While a turn
// runs: a spinner, what the agent says it is doing ("Working" when it says
// nothing), the time since the message was sent, refreshed every second, and
// "Esc to stop". Idle: the conversation's model and, once known, its context
// use. A part without data is hidden.

import type { RenderContext } from './context';
import { contextPercent, formatElapsed } from './format';

export const ELAPSED_TICK_MS = 1_000;

export interface ContextUse {
  currentTokens: number;
  tokenLimit: number;
}

export class StatusLine {
  private readonly icon: HTMLElement;
  private readonly activity: HTMLElement;
  private readonly elapsed: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly model: HTMLElement;
  private readonly context: HTMLElement;
  private startedAt: number | null = null;
  private timer: unknown = null;

  constructor(private readonly el: HTMLElement, private readonly ctx: RenderContext) {
    el.addClass('kinetic-status-line');
    this.icon = el.createSpan({ cls: 'kinetic-status-spinner' });
    ctx.setIcon(this.icon, 'loader-circle');
    this.activity = el.createSpan({ cls: 'kinetic-status-activity' });
    this.elapsed = el.createSpan({ cls: 'kinetic-status-elapsed' });
    this.hint = el.createSpan({ cls: 'kinetic-status-hint', text: 'Esc to stop' });
    this.model = el.createSpan({ cls: 'kinetic-status-model' });
    this.context = el.createSpan({ cls: 'kinetic-status-context' });
    this.showIdle('', undefined);
  }

  get running(): boolean {
    return this.startedAt !== null;
  }

  /** A turn started at `at`. */
  start(at: number): void {
    this.startedAt = at;
    this.setIntent(undefined);
    this.layout(true);
    this.tick();
  }

  /** What the agent says it is doing; empty or undefined shows "Working". */
  setIntent(intent: string | undefined): void {
    this.activity.setText(intent && intent.trim() ? intent.trim() : 'Working');
  }

  /** The turn ended: show the model and context use. */
  stop(model: string, context: ContextUse | undefined): void {
    this.startedAt = null;
    if (this.timer !== null) this.ctx.timers.clearTimeout(this.timer);
    this.timer = null;
    this.showIdle(model, context);
  }

  /** Idle state for the shown conversation. */
  showIdle(model: string, context: ContextUse | undefined): void {
    if (this.running) return;
    this.model.setText(model);
    this.model.toggleClass('is-hidden', !model);
    const percent = context ? contextPercent(context.currentTokens, context.tokenLimit) : null;
    this.context.setText(percent !== null ? `${percent}% context used` : '');
    this.context.toggleClass('is-hidden', percent === null);
    if (percent !== null && context) this.context.setAttribute('aria-label', `${context.currentTokens} of ${context.tokenLimit} tokens`);
    this.layout(false);
  }

  destroy(): void {
    if (this.timer !== null) this.ctx.timers.clearTimeout(this.timer);
    this.timer = null;
  }

  private tick(): void {
    if (this.startedAt === null) return;
    this.elapsed.setText(formatElapsed(this.ctx.now() - this.startedAt));
    this.timer = this.ctx.timers.setTimeout(() => this.tick(), ELAPSED_TICK_MS);
  }

  private layout(running: boolean): void {
    this.el.toggleClass('is-running', running);
    for (const part of [this.icon, this.activity, this.elapsed, this.hint]) part.toggleClass('is-hidden', !running);
    if (running) {
      this.model.addClass('is-hidden');
      this.context.addClass('is-hidden');
    }
  }
}
