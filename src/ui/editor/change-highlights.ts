// The gutter marks of an open review (vault-tools; design.md of
// change-highlights, Decisions 3 to 5): a thin bar beside each line the agent
// added or changed, and a small marker where it removed lines. The lines come
// from core (`ReviewSet.highlightsOf`); the marks follow the user's typing.

import { RangeSet, StateEffect, StateField, Transaction, type EditorState, type Extension, type Text } from '@codemirror/state';
import { GutterMarker, ViewPlugin, gutter, type EditorView, type ViewUpdate } from '@codemirror/view';
import { editorInfoField } from 'obsidian';
import type { Log } from '../../core/diagnostics/logger';
import { NO_HIGHLIGHTS, type Highlights } from '../../core/vault-tools/highlights';

const BAR_TIP = 'Changed by the agent · review in the chat';
const REMOVED_TIP = 'Lines removed by the agent · review in the chat';

/** A bar beside a line the agent added or changed. One shared instance. */
class BarMarker extends GutterMarker {
  // Positive: text inserted at a line's start pushes the marker down with the agent's text.
  startSide = 1;
  endSide = 1;

  toDOM(): HTMLElement {
    const el = createDiv({ cls: 'copilot-agent-line' });
    el.setAttribute('aria-label', BAR_TIP);
    el.setAttribute('data-tooltip-position', 'right');
    return el;
  }
}

/** A marker at a line boundary where the agent removed lines; `end` draws it at the bottom of the last line. */
class RemovedMarker extends GutterMarker {
  startSide = 1;
  endSide = 1;

  constructor(readonly end: boolean) {
    super();
  }

  eq(other: GutterMarker): boolean {
    return other instanceof RemovedMarker && other.end === this.end;
  }

  toDOM(): HTMLElement {
    const el = createDiv({ cls: this.end ? 'copilot-agent-removed is-end' : 'copilot-agent-removed' });
    el.setAttribute('aria-label', REMOVED_TIP);
    el.setAttribute('data-tooltip-position', 'right');
    return el;
  }
}

const BAR = new BarMarker();
const REMOVED = new RemovedMarker(false);
const REMOVED_END = new RemovedMarker(true);

/** Replaces the editor's marks with the ones for these highlights, against the state's document. */
export const setAgentLines = StateEffect.define<Highlights>();

/** The marks of an editor: built by `setAgentLines`, mapped through every other change. */
export const agentLinesField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(marks, tr) {
    let next = tr.docChanged ? marks.update({ filter: (from) => !wholeLineDeleted(tr, from) }).map(tr.changes) : marks;
    for (const effect of tr.effects) {
      if (effect.is(setAgentLines)) next = markersFor(tr.state.doc, effect.value);
    }
    return next;
  },
});

/** Whether the transaction deletes the whole line that starts at `pos` (its text and line break), so its mark goes with it. */
function wholeLineDeleted(tr: Transaction, pos: number): boolean {
  const doc = tr.startState.doc;
  let deleted = false;
  tr.changes.iterChangedRanges((from, to) => {
    if (to > from && from <= pos && pos < to && from === doc.lineAt(from).from && (to === doc.length || to === doc.lineAt(to).from)) deleted = true;
  });
  return deleted;
}

/** The markers for `highlights` in `doc`: a bar at the start of each marked line, a removal marker at the start of the line below the removal. */
export function markersFor(doc: Text, highlights: Highlights): RangeSet<GutterMarker> {
  const ranges = [];
  for (const n of highlights.lines) {
    if (n >= 0 && n < doc.lines) ranges.push(BAR.range(doc.line(n + 1).from));
  }
  for (const n of highlights.removals) {
    if (n < 0) continue;
    if (n < doc.lines) ranges.push(REMOVED.range(doc.line(n + 1).from));
    else ranges.push(REMOVED_END.range(doc.line(doc.lines).from));
  }
  return RangeSet.of(ranges, true);
}

/** The gutter column that draws the marks; present in every Markdown editor so the text never moves when a bar appears. */
export const agentGutter = gutter({
  class: 'copilot-agent-gutter',
  markers: (view) => view.state.field(agentLinesField),
});

/** What the extension needs from the plugin: the lines of a note's text, and a log. */
export interface HighlightHost {
  highlightsOf(path: string, text: string): Highlights;
  /** The `vault-tools` log. */
  log: Log;
}

/** The vault path of the note an editor shows; none for an editor without a note (a canvas card without a note). */
const pathOf = (state: EditorState): string | null => state.field(editorInfoField, false)?.file?.path ?? null;

/** Whether a transaction changed the document without a `userEvent`: Obsidian loading a note or putting a vault write into the editor. */
const externalChange = (tr: Transaction): boolean => tr.docChanged && tr.annotation(Transaction.userEvent) === undefined;

/**
 * The editor extension of the highlights. `refresh()` works the marks out again
 * in every live editor (a review opened, grew, moved or closed); an editor also
 * does it when it shows another note and after a change to its document that
 * carries no `userEvent`. Typing, paste, undo and redo only map the marks.
 */
export function changeHighlights(host: HighlightHost): { extension: Extension; refresh(): void; plugin: new (view: EditorView) => HighlightsPlugin } {
  const editors = new Set<HighlightsPlugin>();

  class Plugin implements HighlightsPlugin {
    private path: string | null;
    private marked = false;
    private failedPath: string | null = null;
    private queued = false;
    private destroyed = false;

    constructor(private readonly view: EditorView) {
      this.path = pathOf(view.state);
      editors.add(this);
      this.schedule();
    }

    update(update: ViewUpdate): void {
      const path = pathOf(update.state);
      if (path !== this.path) {
        this.path = path;
        this.schedule();
      } else if (update.transactions.some(externalChange)) {
        this.schedule();
      }
    }

    destroy(): void {
      this.destroyed = true;
      editors.delete(this);
    }

    /** A `ViewPlugin.update` must not dispatch: the work runs in a microtask. */
    private schedule(): void {
      if (this.queued) return;
      this.queued = true;
      queueMicrotask(() => {
        this.queued = false;
        this.recompute();
      });
    }

    recompute(): void {
      if (this.destroyed) return;
      const path = this.path;
      let highlights = NO_HIGHLIGHTS;
      try {
        if (path !== null) highlights = host.highlightsOf(path, this.view.state.doc.toString());
        this.failedPath = null;
      } catch (error) {
        if (this.failedPath !== path) host.log.error(`Editor highlights failed: ${path ?? ''}`, error);
        this.failedPath = path;
        highlights = NO_HIGHLIGHTS;
      }
      const any = highlights.lines.length > 0 || highlights.removals.length > 0;
      if (!any && !this.marked) return;
      this.marked = any;
      this.view.dispatch({ effects: setAgentLines.of(highlights) });
    }
  }

  return {
    extension: [agentLinesField, agentGutter, ViewPlugin.fromClass(Plugin)],
    refresh: () => { for (const editor of [...editors]) editor.recompute(); },
    plugin: Plugin,
  };
}

export interface HighlightsPlugin {
  update(update: ViewUpdate): void;
  destroy(): void;
  recompute(): void;
}
