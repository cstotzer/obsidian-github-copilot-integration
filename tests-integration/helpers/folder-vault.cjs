// A VaultPort on a folder, shared by the vault integration tests (a test
// double, not in src/): enough of Obsidian's behaviour for the checks
// (normalizePath, Markdown notes, direct children), without Obsidian's metadata cache.

const fs = require('node:fs');
const path = require('node:path');
const { normalizePath } = require('../../tests/helpers/fake-vault.cjs');

/** The headings of a note's text: text, level and 1-based line (no code-fence handling; enough for the fixtures). */
function headingsIn(text) {
  const out = [];
  text.split('\n').forEach((line, i) => {
    const m = /^(#{1,6})\s+(.*?)\s*$/.exec(line);
    if (m) out.push({ text: m[2], level: m[1].length, line: i + 1 });
  });
  return out;
}

/** A VaultPort on a folder (test double): Markdown notes are `.md` files; dot folders are hidden as Obsidian hides them. */
function folderVault(root) {
  const full = (p) => path.join(root, ...p.split('/').filter(Boolean));
  const hidden = (name) => name.startsWith('.');
  const walk = (dir, prefix, out) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (hidden(entry.name)) continue;
      const p = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), p, out);
      else if (/\.md$/i.test(entry.name)) out.push(p);
    }
    return out;
  };
  return {
    configDir: '.obsidian',
    normalize: normalizePath,
    stat(p) {
      try {
        const s = fs.statSync(full(p));
        return { type: s.isDirectory() ? 'folder' : /\.md$/i.test(p) ? 'note' : 'file' };
      } catch {
        return null;
      }
    },
    async readNote(p) {
      return fs.promises.readFile(full(p), 'utf8');
    },
    async readFresh(p) {
      return fs.promises.readFile(full(p), 'utf8');
    },
    // Reads and writes in one synchronous step, so unlike vault.process it never interleaves (a test double).
    async transform(p, fn) {
      let text;
      try {
        if (!fs.statSync(full(p)).isFile()) return 'missing';
        text = fs.readFileSync(full(p), 'utf8');
      } catch {
        return 'missing';
      }
      const next = fn(text);
      if (next === null || next === text) return 'unchanged';
      fs.writeFileSync(full(p), next);
      return 'written';
    },
    async createIfAbsent(p, text) {
      if (fs.existsSync(full(p))) return 'exists';
      fs.mkdirSync(path.dirname(full(p)), { recursive: true });
      try {
        fs.writeFileSync(full(p), text, { flag: 'wx' });
        return 'created';
      } catch (error) {
        if (error.code === 'EEXIST') return 'exists';
        throw error;
      }
    },
    /** Where a link without a folder is created; settable like Obsidian's "Default location for new notes". */
    newFolder: '',
    newNoteFolder() {
      return this.newFolder;
    },
    findIgnoringCase(p) {
      const lower = p.toLowerCase();
      const all = [];
      const each = (dir, prefix) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (hidden(entry.name)) continue;
          const child = prefix ? `${prefix}/${entry.name}` : entry.name;
          all.push(child);
          if (entry.isDirectory()) each(path.join(dir, entry.name), child);
        }
      };
      each(root, '');
      return all.find((c) => c.toLowerCase() === lower) ?? null;
    },
    listFolder(p) {
      const dir = full(p);
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return null;
      const folders = [];
      const notes = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (hidden(entry.name)) continue;
        const child = p ? `${p}/${entry.name}` : entry.name;
        if (entry.isDirectory()) folders.push(child);
        else if (/\.md$/i.test(entry.name)) notes.push(child);
      }
      return { folders, notes };
    },
    notes: () => walk(root, '', []),
    tagsOf: () => [],
    // Links: Obsidian's pick is the exact path without `.md`, else the shortest path whose end is the name.
    resolveLink(linkpath) {
      const name = linkpath.replace(/\.md$/i, '').toLowerCase();
      const matches = walk(root, '', []).filter((n) => {
        const bare = n.replace(/\.md$/i, '').toLowerCase();
        return bare === name || bare.endsWith(`/${name}`);
      }).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
      return matches.length === 0 ? null : { path: matches[0], matches };
    },
    headingSection(p, heading) {
      const list = headingsIn(fs.readFileSync(full(p), 'utf8'));
      const at = list.findIndex((h) => h.text.toLowerCase() === heading.toLowerCase());
      if (at === -1) return null;
      const next = list.slice(at + 1).find((h) => h.level <= list[at].level);
      return { startLine: list[at].line, endLine: next ? next.line - 1 : null };
    },
    headingsOf: (p) => headingsIn(fs.readFileSync(full(p), 'utf8')).map(({ text, level }) => ({ text, level })),
    async trashIfUnchanged(p, expected) {
      let text;
      try {
        text = fs.readFileSync(full(p), 'utf8');
      } catch {
        return 'missing';
      }
      if (text !== expected) return 'changed';
      fs.rmSync(full(p));
      return 'trashed';
    },
    prepareSearch(query) {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      return (text) => {
        const lower = text.toLowerCase();
        const matches = [];
        for (const word of words) {
          const at = lower.indexOf(word);
          if (at === -1) return null;
          matches.push([at, at + word.length]);
        }
        return { score: 0, matches };
      };
    },
    prepareFuzzy(query) {
      const chars = [...query.toLowerCase().replace(/\s+/g, '')];
      return (text) => {
        const lower = text.toLowerCase();
        let at = -1;
        let first = -1;
        const matches = [];
        for (const c of chars) {
          at = lower.indexOf(c, at + 1);
          if (at === -1) return null;
          if (first === -1) first = at;
          matches.push([at, at + 1]);
        }
        // Higher is better, 0 the best: gaps and a late start cost.
        const span = chars.length === 0 ? 0 : at - first + 1 - chars.length;
        return { score: -(span + first * 0.01), matches };
      };
    },
  };
}

module.exports = { folderVault };
