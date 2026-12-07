// A list of child elements keyed by id (chat-transcript design.md Decision 5).
// sync() mounts new entries in order, moves entries whose place changed,
// updates only entries whose value changed (by reference), and removes the
// rest. A view that throws is replaced by an error line, logged at error, and
// tried again with the next value; the other entries keep working.

import type { Log } from '../../core/diagnostics/logger';

export interface EntryView<T> {
  update(value: T): void;
  destroy?(): void;
}

export interface Entry<T> {
  key: string;
  value: T;
  /** Builds the view inside `el` and shows `value`. */
  create(el: HTMLElement, value: T): EntryView<T>;
  /** For the error log line. */
  describe: string;
}

interface Mounted<T> {
  el: HTMLElement;
  view: EntryView<T> | null;
  value: T;
  failed: boolean;
}

export const RENDER_ERROR_TEXT = 'This part of the reply could not be shown.';

export class KeyedList<T> {
  private readonly mounted = new Map<string, Mounted<T>>();

  constructor(
    private readonly container: HTMLElement,
    private readonly log: Log,
    private readonly cls = 'kinetic-transcript-entry',
    /** Puts the error line's marker icon; without it the marker has no icon. */
    private readonly setIcon?: (el: HTMLElement, icon: string) => void,
  ) {}

  sync(entries: readonly Entry<T>[], force = false): void {
    const keep = new Set(entries.map((e) => e.key));
    for (const [key, m] of this.mounted) {
      if (!keep.has(key)) {
        this.safeDestroy(m);
        m.el.remove();
        this.mounted.delete(key);
      }
    }
    let previous: HTMLElement | null = null;
    for (const entry of entries) {
      let m = this.mounted.get(entry.key);
      if (!m) {
        const el = this.container.createDiv({ cls: this.cls });
        m = { el, view: null, value: entry.value, failed: false };
        this.mounted.set(entry.key, m);
        this.run(m, entry, () => { m!.view = entry.create(el, entry.value); });
      } else if (force || m.failed || m.value !== entry.value) {
        const target = m;
        target.value = entry.value;
        this.run(target, entry, () => {
          if (target.failed || !target.view) {
            target.el.empty();
            target.failed = false;
            target.view = entry.create(target.el, entry.value);
          } else {
            target.view.update(entry.value);
          }
        });
      }
      // Keep the DOM order of the entries.
      const wanted: Element | null = previous ? previous.nextSibling as Element | null : this.container.firstChild as Element | null;
      if (wanted !== m.el) this.container.insertBefore(m.el, wanted as Node | null);
      previous = m.el;
    }
  }

  /** Removes every entry. */
  clear(): void {
    for (const m of this.mounted.values()) {
      this.safeDestroy(m);
      m.el.remove();
    }
    this.mounted.clear();
  }

  get size(): number {
    return this.mounted.size;
  }

  private run(m: Mounted<T>, entry: Entry<T>, action: () => void): void {
    try {
      action();
    } catch (error) {
      m.failed = true;
      this.safeDestroy(m);
      m.view = null;
      m.el.empty();
      const line = m.el.createDiv({ cls: 'kinetic-transcript-render-error' });
      const dot = line.createSpan({ cls: 'kinetic-transcript-dot is-failed' });
      try {
        this.setIcon?.(dot, 'x');
      } catch {
        // The icon set may be what failed; the marker stays without an icon.
      }
      line.createSpan({ text: RENDER_ERROR_TEXT });
      this.log.error('A part of the reply could not be shown', { part: entry.describe, id: entry.key }, error);
    }
  }

  private safeDestroy(m: Mounted<T>): void {
    try {
      m.view?.destroy?.();
    } catch {
      // A view that cannot clean up is dropped anyway.
    }
  }
}
