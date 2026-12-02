// Opens the settings store and the conversation store in the right order
// (conversation-store, design.md Decision 7): data.json is read once; version
// 4 data with conversations is moved into the conversation storage before the
// settings are written at version 5. Any failed step leaves data.json as it
// was: the settings hold at version 4, the chat shows the folder's and the
// data file's conversations, and the next load tries again.

import type { Log } from '../diagnostics/logger';
import type { ConversationStorage } from '../ports/conversation-storage';
import type { SettingsStorage } from '../ports/settings-storage';
import { readVersion, migrate } from '../settings/migrations';
import { isRecord } from '../settings/section';
import { SettingsStore, type LoadResult, type SectionList, type SettingsStoreOptions } from '../settings/store';
import { BACKUP_NAME, MoveFailed, backUp, readLegacy, writeAndVerify } from './move';
import { ConversationStore, type ConversationLoadReport } from './store';

export { BACKUP_NAME } from './move';

/** The last settings version that stored the conversations in data.json. */
const LEGACY_VERSION = 4;

/** How the move went on this load: not needed, finished, held by the commit, or failed (Decision 7). */
export type MoveOutcome = 'none' | 'committed' | 'held' | 'failed';

export interface OpenStoresOptions<V> {
  settingsStorage: SettingsStorage;
  sections: SectionList<V>;
  settingsOptions?: Omit<SettingsStoreOptions, 'writeVersion'>;
  conversationStorage: ConversationStorage;
  /** The conversation-history log. */
  log: Log;
}

export interface OpenedStores<V extends { [K in keyof V]: object }> {
  settings: SettingsStore<V>;
  conversations: ConversationStore;
  /** For main.ts's notices (skipped and newer conversations). */
  report: ConversationLoadReport;
  move: MoveOutcome;
}

export async function openStores<V extends { [K in keyof V]: object }>(options: OpenStoresOptions<V>): Promise<OpenedStores<V>> {
  const { settingsStorage, sections, settingsOptions = {}, conversationStorage, log } = options;

  // 1. Read once.
  let loaded: LoadResult;
  try {
    loaded = { data: await settingsStorage.load() };
  } catch (error) {
    loaded = { error };
  }

  const raw = 'data' in loaded && isRecord(loaded.data) ? loaded.data : null;
  const version = raw ? readVersion(raw) : 0;
  const stored = raw && version <= LEGACY_VERSION ? migrate(raw, version, LEGACY_VERSION) : null;
  const legacy = stored ? readLegacy(stored, log) : null;

  if (!legacy || legacy.count === 0) {
    // Unreadable, newer, empty, or nothing to move: the settings open at the current version.
    const settings = new SettingsStore(settingsStorage, sections, loaded, settingsOptions);
    const { store, report } = await ConversationStore.open(conversationStorage, log);
    // The move finished on an earlier load: the backup is no longer needed (conversation-delete, Decision 7).
    if (raw && version > LEGACY_VERSION) await removeOldBackup(settingsStorage, log);
    return { settings, conversations: store, report, move: 'none' };
  }

  // 2. The settings hold at version 4 until the commit: the conversations survive every save.
  const settings = new SettingsStore(settingsStorage, sections, loaded, { ...settingsOptions, writeVersion: LEGACY_VERSION });
  const started = Date.now();
  log.info('Conversation move started', { conversations: legacy.count, bytes: legacy.bytes });

  // The store shows the folder's and the legacy conversations either way; for the same id the newer copy wins.
  const { store, report, details } = await ConversationStore.open(conversationStorage, log, {
    legacy: { threads: legacy.threads, currentThreadId: legacy.currentThreadId },
    preferCurrent: legacy.currentThreadId,
  });

  try {
    await backUp(settingsStorage); // 3.
    const { written, kept } = await writeAndVerify(store, conversationStorage, legacy, details.skippedIds, log); // 4. and 5.
    let result: Awaited<ReturnType<SettingsStore<V>['commitMove']>>;
    try {
      result = await settings.commitMove(legacy.handled); // 6.
    } catch (error) {
      throw new MoveFailed('commit', error);
    }
    if (result !== 'committed') {
      throw new MoveFailed('commit', new Error(result === 'held'
        ? `${BACKUP_NAME} kept; data.json holds a conversation the move did not see`
        : 'the plugin data could not be written (settings are read-only)'));
    }
    log.info('Conversation move finished', { written, kept, durationMs: Date.now() - started });
    return { settings, conversations: store, report, move: 'committed' };
  } catch (error) {
    const failure = error instanceof MoveFailed ? error : new MoveFailed('write', error);
    log.error('Conversation move failed; using the conversations in the data file', { step: failure.step }, failure.cause);
    const held = failure.step === 'commit' && settings.issue === null;
    return { settings, conversations: store, report, move: held ? 'held' : 'failed' };
  }
}

/** Removes data.json.bak-v4 when it is there; a failure is logged and tried again at the next load. */
async function removeOldBackup(settingsStorage: SettingsStorage, log: Log): Promise<void> {
  try {
    if (await settingsStorage.removeBackup(BACKUP_NAME)) log.info('Removed the backup of the plugin data', { file: BACKUP_NAME });
  } catch (error) {
    log.warn('Could not remove the backup of the plugin data', { file: BACKUP_NAME }, error);
  }
}
