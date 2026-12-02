// What a plugin keeps on disk, in memory, for tests that load the plugin
// (main.ts) and "restart" it: data.json behind a SettingsStorage with its
// backups, and the conversation folder (conversation-store). Pass it to
// `plugin.loadSettings(disk.ports)`; a fresh plugin on the same disk is a restart.
// Loads and saves take a tick, like real I/O.
const { memoryConversationStorage } = require('./memory-conversation-storage.cjs');

const tick = () => new Promise((resolve) => setImmediate(resolve));

function pluginDisk(initial = null, { conversations } = {}) {
  const disk = {
    data: initial === undefined ? null : structuredClone(initial),
    writes: 0,
    backups: new Map(),
    /** An error the next load(s) reject with, while set. */
    loadError: null,
    /** An error the next save rejects with, once. */
    failNextSave: null,
    conversations: conversations ?? memoryConversationStorage(),
    settingsStorage: {
      async load() {
        await tick();
        if (disk.loadError) throw disk.loadError;
        return disk.data === null ? null : structuredClone(disk.data);
      },
      async save(data) {
        await tick();
        if (disk.failNextSave) {
          const error = disk.failNextSave;
          disk.failNextSave = null;
          throw error;
        }
        disk.data = structuredClone(data);
        disk.writes++;
      },
      async backup(name) {
        await tick();
        if (!disk.backups.has(name)) disk.backups.set(name, JSON.stringify(disk.data));
      },
      async removeBackup(name) {
        await tick();
        return disk.backups.delete(name);
      },
    },
    get ports() {
      return { settingsStorage: disk.settingsStorage, conversationStorage: disk.conversations };
    },
    /** The saved conversations and current id, as the next start reads them from the folder (in list order). */
    get saved() {
      const folder = disk.conversations;
      const index = folder.index === null ? { currentId: null, conversations: [] } : JSON.parse(folder.index);
      const threads = index.conversations.filter((c) => folder.files.has(c.id)).map((c) => JSON.parse(folder.files.get(c.id)));
      return { threads, currentThreadId: index.currentId };
    },
  };
  return disk;
}

module.exports = { pluginDisk };
