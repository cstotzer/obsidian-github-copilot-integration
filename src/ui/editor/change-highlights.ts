// The gutter marks of an open review (vault-tools; design.md of
// change-highlights, Decisions 3 to 5): a thin bar beside each line the agent
// added or changed, and a small marker where it removed lines. The lines come
// from core (`ReviewSet.highlightsOf`); the marks follow the user's typing.

import { RangeSet, StateEffect, StateField, type Text, type Transaction } from '@codemirror/state';
import { GutterMarker, gutter } from '@codemirror/view';
import type { Highlights } from '../../core/vault-tools/highlights';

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
