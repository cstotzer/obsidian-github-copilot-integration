// Context items (vault-context, ADR 0029): every piece of context a chat
// message carries is one item with a kind, a source, a size and a delivery.
// Pure: no Obsidian, SDK, CodeMirror or Node.
import type { ActiveNoteSnapshot } from '../ports/active-note';

export type ItemKind = 'note' | 'selection';

/**
 * How an item goes with the message: its text `inline`; a name, path and
 * a line telling the agent to read it as a `reference`; a short line saying
 * the session already holds it (`unchanged`); or `left-out` when it is too
 * large and the agent cannot read it either.
 */
export type Delivery = 'inline' | 'reference' | 'unchanged' | 'left-out';

/** A selection sent to the chat with "Send to Kinetic chat": it may come from any note. */
export interface PinnedSelection {
  text: string;
  /** The note's file name without extension. */
  name: string;
  path: string;
  fromLine: number;
  toLine: number;
}

/** What the chat view hands in: the active note, whether its chip was removed, and the pinned selection. */
export interface ContextSource {
  activeNote: ActiveNoteSnapshot | null;
  /** The user removed the chip of the active note (it stays removed while that note is active). */
  activeRemoved: boolean;
  pinned: PinnedSelection | null;
}

/** Where an item comes from: the active note (or its live selection), or the selection pinned by "Send to Kinetic chat". */
export type ItemOrigin = 'active' | 'pinned';

export interface ContextItem {
  kind: ItemKind;
  origin: ItemOrigin;
  name: string;
  path: string;
  /** For a selection: the first and last line, 1-based. */
  lines?: [number, number];
  text: string;
  /** The estimated size: the text's length in characters. */
  chars: number;
  delivery: Delivery;
  /** Whether the vault tools may read the note, so a reference or an unchanged line can send the agent there. */
  readable: boolean;
}

/** What is saved with a user message: everything about an item but its text (Decision 9). */
export interface ContextLabel {
  kind: ItemKind;
  name: string;
  path: string;
  lines?: [number, number];
  delivery: Delivery;
}

/**
 * The items a message would carry, in prompt order: the active note (or its
 * live selection), then the pinned selection. When the active note's selection
 * is the same text from the same note as the pinned one, only the pinned one
 * goes. Every item starts `inline`; planDelivery() decides the rest.
 */
export function itemsFrom(source: ContextSource): ContextItem[] {
  const items: ContextItem[] = [];
  const note = source.activeNote;
  const pinned = source.pinned && source.pinned.text.trim() !== '' ? source.pinned : null;
  if (note && !source.activeRemoved) {
    const selection = note.selection && note.selection.text.trim() !== '' ? note.selection : null;
    if (selection) {
      const duplicate = pinned && pinned.path === note.path && pinned.text === selection.text;
      if (!duplicate) {
        items.push(item('active', 'selection', note.name, note.path, selection.text, [selection.fromLine, selection.toLine]));
      }
    } else {
      items.push(item('active', 'note', note.name, note.path, note.text));
    }
  }
  if (pinned) {
    items.push(item('pinned', 'selection', pinned.name, pinned.path, pinned.text, [pinned.fromLine, pinned.toLine]));
  }
  return items;
}

function item(origin: ItemOrigin, kind: ItemKind, name: string, path: string, text: string, lines?: [number, number]): ContextItem {
  return { kind, origin, name, path, ...(lines ? { lines } : {}), text, chars: text.length, delivery: 'inline', readable: true };
}

export function labelOf(item: ContextItem): ContextLabel {
  return { kind: item.kind, name: item.name, path: item.path, ...(item.lines ? { lines: item.lines } : {}), delivery: item.delivery };
}
