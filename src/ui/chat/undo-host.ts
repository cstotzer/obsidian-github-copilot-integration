// The chat view's undo host (vault-undo, design.md Decisions 4 and 5): the
// journal's methods for a card line, with the trigger `button` for the log.

import type { NoticePart, UndoJournal } from '../../core/vault-tools/journal';
import type { UndoHost } from './context';

export function undoHostFor(journal: Pick<UndoJournal, 'entryFor' | 'undo' | 'subscribe'>, notify: (parts: readonly NoticePart[]) => void): UndoHost {
  return {
    entryFor: (id) => journal.entryFor(id),
    undo: (id) => journal.undo(id, 'button'),
    subscribe: (listener) => journal.subscribe(listener),
    notify,
  };
}
