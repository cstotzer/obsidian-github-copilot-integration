// A fake NoteResolver (note-links, design.md Decision 2) over a list of vault
// file paths: link text resolves by path (with or without .md) or by note
// name, as Obsidian's getFirstLinkpathDest does from the vault root; tool
// paths go through the real vaultPathCandidates.
const { loadSource } = require('./load-source.cjs');

const { vaultPathCandidates } = loadSource('core/chat/note-links.ts');

function fakeNotes(paths, { basePath = '/vault', platform = 'other' } = {}) {
  const files = new Set(paths);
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
  };
  return notes;
}

module.exports = { fakeNotes };
