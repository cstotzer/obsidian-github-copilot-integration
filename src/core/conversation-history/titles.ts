// Conversation titles, the summaries the history lists and its filter
// (conversation-list, design.md Decisions 2, 4 and 5). Pure: no Obsidian.

import type { ChatThread } from '../chat/types';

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
  const line = prompt.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).find((l) => l !== '');
  return line ? cut(line) : NEW_CONVERSATION_TITLE;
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
    messageCount: thread.messages.length,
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
