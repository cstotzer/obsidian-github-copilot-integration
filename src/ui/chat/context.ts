// What the chat's transcript renderers need from outside (chat-transcript,
// design.md Decision 5). The chat view builds it from Obsidian's
// MarkdownRenderer and setIcon; tests pass fakes.

import type { Log } from '../../core/diagnostics/logger';
import type { NoteIdentity } from '../../core/notes/note-identity';
import type { PermissionAnswer } from '../../core/permissions/types';
import type { NoticePart, UndoEntry, UndoOutcome } from '../../core/vault-tools/journal';

export interface UiTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** What an approval card needs from the chat view (tool-permissions, design.md Decision 8). */
export interface PermissionHost {
  /** Sends the card's answer to the session of the running turn. */
  answer(requestId: string, answer: PermissionAnswer): void;
  /** Whether the chat input is focused and holds text: a new card then takes no focus. */
  chatInputBusy(): boolean;
  /** The tool-permissions log. */
  log: Log;
}

/** The undo journal of agent writes, as an applied write's card line needs it (vault-undo, design.md Decision 4). */
export interface UndoHost {
  /** The journal's entry for a write's tool call; none after a reload, beyond the cap, or when the write was not applied. */
  entryFor(toolCallId: string): UndoEntry | undefined;
  /** Undoes that write; never rejects. */
  undo(id: string): Promise<UndoOutcome>;
  /** Calls `listener` with the id of each entry that changed; returns the unsubscribe. */
  subscribe(listener: (id: string) => void): () => void;
  /** Shows a notice, its notes as links (note-link-display, Decision 6). */
  notify(parts: readonly NoticePart[]): void;
}

/** Finds notes from the vault root (note-links, design.md Decision 2); only existing files resolve. */
export interface NoteResolver {
  /** The vault path of the note a link text names, from the vault root (`#…` ignored), else null. */
  resolveNote(linktext: string): string | null;
  /** The vault path of the existing file a tool path names (design.md Decision 6), else null. */
  vaultPathOf(path: string): string | null;
  /**
   * The note a written path names, for converting paths in a reply (note-link-replies, Decision 2): relative or
   * absolute inside the vault folder, with or without `.md`. The existing note's vault path (exact, else the one
   * note that matches without case); for a `.md` path inside the vault with no such note, that path with
   * `exists: false`; else null (not a note path, outside the vault, or two or more notes match without case).
   */
  notePathOf(written: string): { path: string; exists: boolean } | null;
  /** A note's canonical link and shortest unique label (note-link-display, Decision 2); `path` is its vault path, `subpath` a heading or block. */
  noteIdentity(path: string, subpath?: string): NoteIdentity;
  /** Whether a note exists at the vault path `path`, for the resolved look when a link is drawn. */
  noteExists(path: string): boolean;
  /**
   * For a tool's path argument that names no existing file: the vault path of the note it names (a `.md` path
   * inside the vault folder), and whether the vault tools' scope allows it. Else null (not a note path, outside
   * the vault folder, or no vault tools service).
   */
  missingNote(arg: string): { path: string; inScope: boolean } | null;
}

export interface RenderContext {
  /** Renders Markdown into `el` (Obsidian's MarkdownRenderer); rejects when it fails. */
  renderMarkdown(markdown: string, el: HTMLElement): Promise<void>;
  /** Puts an icon into `el` (Obsidian's setIcon). */
  setIcon(el: HTMLElement, icon: string): void;
  /** The chat-session log. */
  log: Log;
  timers: UiTimers;
  now(): number;
  /** Verbose transcript (per chat view, not saved). */
  verbose: boolean;
  /** Answers approval cards; absent where no turn can run (cards then only show). */
  permissions?: PermissionHost;
  /** Resolves note links and tool paths; absent where messages render as before (e.g. previews): no unresolved look. */
  notes?: NoteResolver;
  /** Undo of applied vault writes; absent where cards only show (e.g. previews): no Undo button. */
  undo?: UndoHost;
}

export const browserTimers: UiTimers = {
  setTimeout: (callback, ms) => window.setTimeout(callback, ms),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
};
