// The diff on a vault write's approval card (vault-tools; design.md of
// vault-write-tools, Decision 7): a read-only, one-column CodeMirror merge
// view with unchanged lines collapsed, on the CodeMirror that Obsidian
// provides. Plain text, no language (a known gap). A new note diffs against
// an empty text, so every line shows as added.

import { unifiedMergeView } from '@codemirror/merge';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

/** The change to show; `before` is null for a new note. */
export interface DiffInput {
  before: string | null;
  after: string;
}

export interface DiffViewHandle {
  destroy(): void;
}

/** The editor's extensions: the merge view against `before`, read-only, wrapped lines. */
export function diffExtensions(before: string | null): Extension[] {
  return [
    unifiedMergeView({
      original: before ?? '',
      mergeControls: false,
      highlightChanges: true,
      gutter: true,
      syntaxHighlightDeletions: false,
      collapseUnchanged: { margin: 3, minSize: 4 },
    }),
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    EditorView.lineWrapping,
  ];
}

/** Builds the diff inside `parent`; the caller destroys it when the card resolves or goes away. */
export function mountDiffView(parent: HTMLElement, diff: DiffInput): DiffViewHandle {
  const view = new EditorView({ parent, doc: diff.after, extensions: diffExtensions(diff.before) });
  return { destroy: () => view.destroy() };
}
