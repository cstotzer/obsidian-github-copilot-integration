// Settings versions and migrations (ADR 0013). One version for the whole
// stored data; it goes up only when a stored shape changes. Each step is a pure
// function from version N to N+1 and has a test.

import { isRecord } from './section';

/** The version this plugin writes. */
export const SETTINGS_VERSION = 2;

type Migration = (data: Record<string, unknown>) => Record<string, unknown>;

/** MIGRATIONS[n] migrates version n to n + 1. */
export const MIGRATIONS: readonly Migration[] = [
  // 0 → 1: settings versions are introduced; the shape stays the same.
  (data) => ({ ...data, settingsVersion: 1 }),
  // 1 → 2: the chat default model moves from the chat data to the plugin
  // options (chat-session's own section), keeping its value. A top-level value
  // that is already there wins. The section validates the value afterwards.
  (data) => {
    const result: Record<string, unknown> = { ...data, settingsVersion: 2 };
    const chat = data.chatSettings;
    if (isRecord(chat) && 'defaultChatModel' in chat) {
      const { defaultChatModel, ...rest } = chat;
      result.chatSettings = rest;
      if (!('defaultChatModel' in data)) result.defaultChatModel = defaultChatModel;
    }
    return result;
  },
];

/** The stored version: a whole number of 0 or more, otherwise 0. */
export function readVersion(data: unknown): number {
  if (!isRecord(data)) return 0;
  const version = data.settingsVersion;
  return typeof version === 'number' && Number.isInteger(version) && version >= 0 ? version : 0;
}

/** Migrates data of version `from` (not newer than SETTINGS_VERSION) to SETTINGS_VERSION. */
export function migrate(data: Record<string, unknown>, from: number): Record<string, unknown> {
  let migrated = data;
  for (let version = from; version < SETTINGS_VERSION; version++) {
    migrated = MIGRATIONS[version](migrated);
  }
  return migrated;
}
