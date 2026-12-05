// A notice with a note in it (note-link-display, Decision 6): the parts of a
// review notice, every note part a link in the plugin's one note look. A notice
// lives outside the chat view, so each link has its own click listener, with
// the rule of the chat's note links: open an existing note, never create one.
import { Keymap, Notice, type App, type PaneType } from 'obsidian';
import type { Log } from '../../core/diagnostics/logger';
import type { NoteIdentity, NoteNameIndex } from '../../core/notes/note-identity';
import type { NoticePart } from '../../core/vault-tools/review-notices';
import { noteIdentityLinkEl } from './note-links';

export interface NoteNoticeDeps {
  identity(path: string): NoteIdentity;
  /** Whether a file is at the vault path now, read live from the vault (at build time and at click time). */
  exists(path: string): boolean;
  /** Opens the note at its vault path. */
  open(path: string, newTab: PaneType | boolean): void;
  log: Log;
}

/** The deps for the plugin's app and name index; `log` takes the error lines (the chat views' or the command's). */
export function noteNoticeDeps(app: App, names: Pick<NoteNameIndex, 'identity'>, log: Log): NoteNoticeDeps {
  return {
    identity: (path) => names.identity(path),
    exists: (path) => app.vault.getFileByPath(path) !== null,
    open: (path, newTab) => {
      app.workspace.openLinkText(path, '', newTab).catch((error: unknown) => {
        log.error('Could not open note', { linktext: path }, error);
      });
    },
    log,
  };
}

const plainText = (parts: readonly NoticePart[]): string => parts.map((part) => (typeof part === 'string' ? part : part.note.replace(/\.md$/i, ''))).join('');

function noteLabel(deps: NoteNoticeDeps, path: string): string {
  try {
    return deps.identity(path).label;
  } catch {
    return path.replace(/\.md$/i, '');
  }
}

/** Shows `parts` as a notice with each note as a link; if building the links fails, logs it and shows plain text. */
export function showNoteNotice(parts: readonly NoticePart[], deps: NoteNoticeDeps): void {
  let fragment: DocumentFragment;
  try {
    fragment = createFragment();
    for (const part of parts) {
      if (typeof part === 'string') {
        fragment.appendText(part);
        continue;
      }
      const path = part.note;
      const link = noteIdentityLinkEl(deps.identity(path), path, deps.exists(path));
      link.addEventListener('click', (event: MouseEvent) => {
        event.preventDefault();
        // Checked now, not when the notice was built: a note deleted or restored since decides (Decision 6).
        if (!deps.exists(path)) {
          new Notice(`Note not found: ${noteLabel(deps, path)}`);
          return;
        }
        deps.open(path, Keymap.isModEvent(event));
      });
      fragment.appendChild(link);
    }
  } catch (error) {
    deps.log.error('A notice with a note link could not be shown', error);
    new Notice(plainText(parts));
    return;
  }
  new Notice(fragment);
}
