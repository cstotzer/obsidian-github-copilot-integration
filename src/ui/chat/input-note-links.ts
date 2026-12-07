// Note links in the chat input (note-link-input-pills, design.md Decisions 1 to
// 3 and 7 to 13): each complete wikilink of the input's text is drawn as a note
// link by its label, one unit while editing. The text stays the only state
// (ADR 0038); a state field finds the links from the text and the selection,
// and draws them with replace decorations. Which links exist is core's
// `inputNoteLinks`; whether a note exists or is in scope is the resolver's.

import { EditorSelection, EditorState, Prec, StateEffect, StateField, type Extension, type SelectionRange } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from '@codemirror/view';
import { inputNoteLinks, type InputNoteLink } from '../../core/chat/note-links';
import type { NoteResolver } from './context';
import { UNRESOLVED_CLASS, linkLooksUnresolved } from './note-links';

export const INPUT_LINK_CLASS = 'kinetic-input-note-link';

export interface InputNoteLinkDeps {
  notes: NoteResolver;
}

/** A link drawn in the input, with what its element shows. */
interface DrawnLink extends InputNoteLink {
  path: string;
  unresolved: boolean;
}

interface LinkSet {
  drawn: DrawnLink[];
  set: DecorationSet;
}

/** Re-reads the resolver (Decision 12): dispatched when the input gains the focus. */
const refreshLinks = StateEffect.define<null>();

/** The vault path in `data-note-path` (Decision 11): the resolved note, else the written path as a `.md` path, else the path as written. */
function pathOf(notes: NoteResolver, linktext: string): string {
  const resolved = notes.resolveNote(linktext);
  if (resolved) return resolved;
  const written = linktext.split('#')[0].trim();
  return notes.notePathOf(written)?.path ?? written;
}

class NoteLinkWidget extends WidgetType {
  constructor(private readonly link: DrawnLink) {
    super();
  }

  eq(other: NoteLinkWidget): boolean {
    const a = this.link;
    const b = other.link;
    return a.linktext === b.linktext && a.label === b.label && a.path === b.path && a.unresolved === b.unresolved;
  }

  toDOM(view: EditorView): HTMLElement {
    const a = view.dom.ownerDocument.createElement('a');
    a.setAttribute('class', `internal-link ${INPUT_LINK_CLASS}${this.link.unresolved ? ` ${UNRESOLVED_CLASS}` : ''}`);
    a.setAttribute('data-href', this.link.linktext);
    a.setAttribute('href', this.link.linktext);
    a.setAttribute('data-note-path', this.link.path);
    a.textContent = this.link.label;
    return a;
  }

  /** Events on the link reach the chat view's handlers on the input row, not CodeMirror (Decision 11). */
  ignoreEvent(): boolean {
    return true;
  }
}

const sameDrawn = (a: DrawnLink[], b: DrawnLink[]): boolean =>
  a.length === b.length &&
  a.every((x, i) => {
    const y = b[i];
    return x.from === y.from && x.to === y.to && x.linktext === y.linktext && x.label === y.label && x.path === y.path && x.unresolved === y.unresolved;
  });

function selectionEnds(state: EditorState): number[] {
  return state.selection.ranges.flatMap((r) => [r.anchor, r.head]);
}

function compute(state: EditorState, notes: NoteResolver): LinkSet {
  const drawn: DrawnLink[] = inputNoteLinks(state.doc.toString(), selectionEnds(state)).map((link) => ({
    ...link,
    path: pathOf(notes, link.linktext),
    unresolved: linkLooksUnresolved(notes, link.linktext),
  }));
  return { drawn, set: Decoration.set(drawn.map((l) => Decoration.replace({ widget: new NoteLinkWidget(l) }).range(l.from, l.to))) };
}

/** Where a selection end inside a drawn link goes (Decision 8): a range grows to cover the link; a caret leaves in its direction of travel. */
function snapRange(range: SelectionRange, before: SelectionRange | undefined, drawn: DrawnLink[]): SelectionRange {
  const inside = (pos: number) => drawn.find((l) => pos > l.from && pos < l.to);
  const a = inside(range.anchor);
  const h = inside(range.head);
  if (!a && !h) return range;
  if (range.empty) {
    const forward = before ? range.head >= before.head : true;
    return EditorSelection.cursor(forward ? a!.to : a!.from);
  }
  const low = Math.min(range.anchor, range.head);
  const snap = (pos: number, link: DrawnLink | undefined): number => (!link ? pos : pos === low ? link.from : link.to);
  const anchor = snap(range.anchor, a);
  const head = snap(range.head, h);
  return EditorSelection.range(anchor, head);
}

/** Removes a drawn link whole with one Backspace right after it or one Delete right before it (Decision 9). */
function removeLink(direction: 'backward' | 'forward', links: StateField<LinkSet>): (view: EditorView) => boolean {
  return (view) => {
    if (view.composing) return false;
    const selection = view.state.selection;
    if (selection.ranges.length !== 1 || !selection.main.empty) return false;
    const at = selection.main.head;
    const link = view.state.field(links).drawn.find((l) => (direction === 'backward' ? l.to === at : l.from === at));
    if (!link) return false;
    view.dispatch({
      changes: { from: link.from, to: link.to },
      selection: { anchor: link.from },
      scrollIntoView: true,
      userEvent: `delete.${direction}`,
    });
    return true;
  };
}

/** Looks up each link's note again (Decision 12); run when the input gains the focus. */
export function refreshInputLinks(view: Pick<EditorView, 'dispatch'>): void {
  view.dispatch({ effects: refreshLinks.of(null) });
}

/** Note links in the chat input: drawn from the text, atomic, removed whole by Backspace and Delete. */
export function inputNoteLinkExtensions(deps: InputNoteLinkDeps): Extension[] {
  const field = StateField.define<LinkSet>({
    create: (state) => compute(state, deps.notes),
    update(value, tr) {
      if (!tr.docChanged && !tr.selection && !tr.effects.some((e) => e.is(refreshLinks))) return value;
      const next = compute(tr.state, deps.notes);
      return sameDrawn(value.drawn, next.drawn) ? value : next;
    },
    provide: (f) => [EditorView.decorations.from(f, (v) => v.set), EditorView.atomicRanges.of((view) => view.state.field(f).set)],
  });
  const selectionFilter = EditorState.transactionFilter.of((tr) => {
    if (!tr.selection || tr.docChanged) return tr;
    const drawn = tr.startState.field(field).drawn;
    if (!drawn.length) return tr;
    const before = tr.startState.selection;
    const ranges = tr.selection.ranges.map((r, i) => snapRange(r, before.ranges[i], drawn));
    if (ranges.every((r, i) => r.anchor === tr.selection!.ranges[i].anchor && r.head === tr.selection!.ranges[i].head)) return tr;
    return [tr, { selection: EditorSelection.create(ranges, tr.selection.mainIndex) }];
  });
  return [
    field,
    selectionFilter,
    Prec.high(keymap.of([
      { key: 'Backspace', run: removeLink('backward', field) },
      { key: 'Delete', run: removeLink('forward', field) },
    ])),
    EditorView.domEventHandlers({ focus: (_event, view) => { refreshInputLinks(view); return false; } }),
  ];
}
