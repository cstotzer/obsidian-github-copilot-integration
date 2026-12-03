// What each Copilot session last received of each note (vault-context,
// design.md Decision 4): per session id and note path, a fingerprint. In
// memory only; anything that may have removed a note from the session
// forgets the session's entry, so the note is sent in full again.

/** A note a turn sent in full: its path and the fingerprint of its text. */
export interface SentNote {
  path: string;
  fingerprint: string;
}

/** What a prompt builder may read. */
export interface SentNotesView {
  get(sessionId: string, path: string): string | undefined;
}

export class SentNotes implements SentNotesView {
  private readonly sessions = new Map<string, Map<string, string>>();

  get(sessionId: string, path: string): string | undefined {
    return this.sessions.get(sessionId)?.get(path);
  }

  record(sessionId: string, notes: readonly SentNote[]): void {
    if (notes.length === 0) return;
    let entry = this.sessions.get(sessionId);
    if (!entry) {
      entry = new Map();
      this.sessions.set(sessionId, entry);
    }
    for (const note of notes) entry.set(note.path, note.fingerprint);
  }

  forgetSession(sessionId: string): void {
    this.sessions.delete(sessionId);
  }

  forgetAll(): void {
    this.sessions.clear();
  }
}
