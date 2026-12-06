// A fake NoteResolver (note-links, design.md Decision 2) over a list of vault
// file paths: link text resolves by path (with or without .md) or by note
// name, as Obsidian's getFirstLinkpathDest does from the vault root; tool
// paths go through the real vaultPathCandidates; identities and existence
// come from a real NoteNameIndex over the same list (note-link-display).
const { loadSource } = require('./load-source.cjs');

const { vaultPathCandidates } = loadSource('core/chat/note-links.ts');
const { NoteNameIndex } = loadSource('core/notes/note-identity.ts');

const quietLog = { error() {}, warn() {}, info() {}, debug() {} };

function fakeNotes(paths, { basePath = '/vault', platform = 'other', inScope = () => true } = {}) {
  const files = new Set(paths);
  const names = new NoteNameIndex(() => [...files].filter((f) => /\.md$/i.test(f)), quietLog);
  const notes = {
    files,
    resolveNote(linktext) {
      const path = linktext.split('#')[0].trim();
      if (!path) return null;
      for (const p of [path, `${path}.md`]) if (files.has(p)) return p;
      const name = path.replace(/\.md$/, '');
      for (const f of files) if (f.replace(/\.md$/, '').split('/').pop() === name) return f;
      return null;
    },
    vaultPathOf(path) {
      for (const c of vaultPathCandidates(path, basePath, platform)) if (files.has(c)) return c;
      return null;
    },
    // note-link-replies: the vault path a written path names, as NoteActions.resolver().notePathOf does.
    notePathOf(written) {
      const candidates = vaultPathCandidates(written, basePath, platform).filter((c) => /\.md$/i.test(c));
      for (const c of candidates) if (files.has(c)) return { path: c, exists: true };
      const lower = new Set(candidates.map((c) => c.toLowerCase()));
      const same = [...files].filter((f) => /\.md$/i.test(f) && lower.has(f.toLowerCase()));
      if (same.length === 1) return { path: same[0], exists: true };
      if (same.length > 1) return null;
      return candidates.length ? { path: candidates[0], exists: false } : null;
    },
    missingNote(arg) {
      const path = vaultPathCandidates(arg, basePath, platform).find((c) => /\.md$/i.test(c));
      if (!path) return null;
      const scope = inScope(path);
      return scope === null ? null : { path, inScope: scope };
    },
    // A test may change `files` after the resolver was made: no stale index.
    noteIdentity: (path, subpath) => { names.invalidate(); return names.identity(path, subpath); },
    noteExists: (path) => { names.invalidate(); return names.has(path); },
    noteInScope: (path) => inScope(path),
  };
  return notes;
}

module.exports = { fakeNotes };
