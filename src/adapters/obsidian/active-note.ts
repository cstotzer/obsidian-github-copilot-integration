// The ActiveNotePort on Obsidian's workspace (vault-context, design.md
// Decision 2). The active note is a Markdown note only: a canvas, a PDF or an
// image gives none. It is read from the editor, so unsaved edits count and the
// live selection is there; the chat view having the focus does not matter,
// because the editor of the last active note is still there.

import { MarkdownView, type TFile, type App, type Editor, type EventRef } from 'obsidian';
import type { ActiveNotePort, ActiveNoteSnapshot, NoteSelection } from '../../core/ports/active-note';

/** How long a burst of editor and selection events waits before listeners are told. */
export const ACTIVE_NOTE_DEBOUNCE_MS = 150;

const isNote = (file: TFile | null | undefined): file is TFile => !!file && file.extension.toLowerCase() === 'md';

export class ObsidianActiveNote implements ActiveNotePort {
  constructor(private readonly app: Pick<App, 'workspace'>) {}

  current(): ActiveNoteSnapshot | null {
    const found = this.find();
    if (!found) return null;
    const { file, editor, view } = found;
    const text = editor ? editor.getValue() : view?.getViewData() ?? '';
    return { path: file.path, name: file.basename, text, selection: editor ? selectionOf(editor) : null };
  }

  onChange(listener: () => void): () => void {
    const workspace = this.app.workspace;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const notify = (): void => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        listener();
      }, ACTIVE_NOTE_DEBOUNCE_MS);
    };
    const refs: EventRef[] = [
      workspace.on('file-open', notify),
      workspace.on('active-leaf-change', notify),
      workspace.on('editor-change', notify),
    ];
    document.addEventListener('selectionchange', notify);
    return () => {
      if (timer) clearTimeout(timer);
      for (const ref of refs) workspace.offref(ref);
      document.removeEventListener('selectionchange', notify);
    };
  }

  /**
   * `workspace.activeEditor` when its file is a Markdown note; else the
   * Markdown view that shows `getActiveFile()` (the editor may be missing
   * there, e.g. in reading view: then its text is the view's data).
   */
  private find(): { file: TFile; editor: Editor | null; view: MarkdownView | null } | null {
    const workspace = this.app.workspace;
    const active = workspace.activeEditor;
    if (active && isNote(active.file)) {
      return { file: active.file, editor: active.editor ?? null, view: active instanceof MarkdownView ? active : null };
    }
    const file = workspace.getActiveFile();
    if (!isNote(file)) return null;
    for (const leaf of workspace.getLeavesOfType('markdown')) {
      const view = leaf.view;
      if (view instanceof MarkdownView && view.file?.path === file.path) return { file, editor: view.editor ?? null, view };
    }
    return null;
  }
}

/** The lines the editor's selection covers, 1-based; a selection that ends at the start of a line does not count that line. */
export function selectionLines(editor: Editor): { fromLine: number; toLine: number } {
  const from = editor.getCursor('from');
  const to = editor.getCursor('to');
  const toLine = to.ch === 0 && to.line > from.line ? to.line : to.line + 1;
  return { fromLine: from.line + 1, toLine };
}

function selectionOf(editor: Editor): NoteSelection | null {
  const text = editor.getSelection();
  if (text === '') return null;
  return { text, ...selectionLines(editor) };
}
