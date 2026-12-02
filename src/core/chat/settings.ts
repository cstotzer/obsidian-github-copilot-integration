// Settings section of the chat options, under the top-level key
// `chatSettings`. The conversations left it in settings version 5 for the
// conversation store (conversation-store, ADR 0025). Unknown keys are kept, so
// while the move has not finished (the store holds at version 4) the
// conversations still in data.json survive every save.

import type { ChatOptions } from './types';
import { isRecord, readBoolean, type SettingsSection } from '../settings/section';

const DEFAULT_AUTO_INCLUDE_CONTEXT = true;

export const chatSection: SettingsSection<ChatOptions> = {
  keys: ['chatSettings'],
  read(data) {
    const stored = data.chatSettings;
    if (!isRecord(stored)) return { autoIncludeContext: DEFAULT_AUTO_INCLUDE_CONTEXT };
    return { ...stored, autoIncludeContext: readBoolean(stored.autoIncludeContext, DEFAULT_AUTO_INCLUDE_CONTEXT) };
  },
  write: (value) => ({ chatSettings: value }),
};
