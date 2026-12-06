// Conversation titles, the summaries the history lists and its filter
// (conversation-list, design.md Decisions 2, 4 and 5). Pure: no Obsidian.

import { findWikilinks } from '../chat/note-links';
import { ownMessages, type ChatThread } from '../chat/types';

/** The title of a conversation without a name and without a prompt. */
export const NEW_CONVERSATION_TITLE = 'New conversation';
/** How many characters of the first prompt a derived title keeps. */
export const TITLE_MAX = 60;
/** The longest name a conversation keeps (Decision 7). */
export const TITLE_NAME_MAX = 200;
/** A word boundary this close to the limit is preferred over a cut inside a word. */
const WORD_SLACK = 15;

/** What the history shows for one conversation; the same fields as an index.json entry. */
export interface ConversationSummary {
  id: string;
  title: string;
  created: number;
  updated: number;
  messageCount: number;
  model: string;
}

/** The given name, else the first line of the first prompt (cut), else "New conversation". */
export function conversationTitle(thread: ChatThread): string {
  const named = thread.title?.trim();
  if (named) return named;
  const prompt = thread.messages.find((message) => message.role === 'user')?.content ?? '';
  const line = prompt.split(/\r?\n/).map((l) => titleText(l).replace(/\s+/g, ' ').trim()).find((l) => l !== '');
  return line ? cut(line) : NEW_CONVERSATION_TITLE;
}

/** The `|label` of a wikilink or embed as written, trimmed; undefined without one. */
function aliasOf(raw: string): string | undefined {
  const alias = /\|([^[\]\n]*)\]\]$/.exec(raw)?.[1].trim();
  return alias || undefined;
}

/** A link's name without its label: the note's last path segment, `.md` dropped, then each `#` part after ` > `; `[[#H]]` is `H`. */
function nameOf(linktext: string): string {
  const [note, ...subpath] = linktext.replace(/\\$/, '').split('#');
  const name = (note.split('/').pop() ?? '').replace(/\.md$/i, '').trim();
  return [name, ...subpath.map((part) => part.trim())].filter((part) => part !== '').join(' > ');
}

/** The line with every wikilink or embed as its label, or as its note's name without one; code spans and other text stay as typed (gap-cleanup-1, Decision 6). */
export function titleText(line: string): string {
  return findWikilinks(line).map((segment) => {
    if (segment.kind === 'text') return segment.text;
    if (segment.kind === 'code') return segment.raw;
    return aliasOf(segment.raw) ?? (nameOf(segment.linktext) || segment.raw);
  }).join('');
}

function cut(line: string): string {
  if (line.length <= TITLE_MAX) return line;
  const head = line.slice(0, TITLE_MAX);
  const space = line.lastIndexOf(' ', TITLE_MAX);
  const body = space >= TITLE_MAX - WORD_SLACK ? line.slice(0, space) : head;
  return `${body.trimEnd()}…`;
}

export function summarize(thread: ChatThread): ConversationSummary {
  return {
    id: thread.id,
    title: conversationTitle(thread),
    created: thread.created,
    updated: thread.updated,
    messageCount: ownMessages(thread).length,
    model: thread.model,
  };
}

/** Most recent activity first, then the most recently created, then by id. */
export function byRecency(a: ConversationSummary, b: ConversationSummary): number {
  return b.updated - a.updated || b.created - a.created || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Keeps the summaries whose title contains every word of `query`, ignoring case; the order is kept. */
export function filterSummaries(summaries: readonly ConversationSummary[], query: string): ConversationSummary[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter((w) => w !== '');
  if (words.length === 0) return [...summaries];
  return summaries.filter((summary) => {
    const title = summary.title.toLocaleLowerCase();
    return words.every((word) => title.includes(word));
  });
}
