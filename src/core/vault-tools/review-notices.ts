// The notices of reviews, in parts (vault-tools; design.md of turn-review,
// Texts). Core builds them; the UI shows them with each note as a link
// (note-link-display, Decision 6).

import type { DeclineOutcome } from './review';

/** A part of a notice: text, or a note (a vault path) the UI shows as a link. */
export type NoticePart = string | { note: string };

const notes = (n: number): string => (n === 1 ? '1 note' : `${n} notes`);
const changes = (n: number): string => (n === 1 ? '1 change' : `${n} changes`);

/** The notice for one decline's outcome. */
export function declineNoticeParts(outcome: DeclineOutcome): NoticePart[] {
  const note: NoticePart = { note: outcome.path };
  switch (outcome.type) {
    case 'declined':
      if (outcome.how === 'trashed') return ['Moved ', note, ' to the trash.'];
      return outcome.kept > 0
        ? ["Declined the agent's changes in ", note, `; kept ${changes(outcome.kept)} you had edited.`]
        : ["Declined the agent's changes in ", note, '.'];
    case 'failed':
      return ["Could not decline the agent's changes in ", note, '. See the log.'];
    case 'refused':
      return outcome.reason === 'note-edited'
        ? [note, ' was created by the agent and you edited it; not moved to the trash.']
        : [note, ' no longer exists; its review is closed.'];
  }
}

/** The summary notice of Decline all. */
export function declineAllNoticeParts(outcomes: readonly DeclineOutcome[]): NoticePart[] {
  let declined = 0;
  let kept = 0;
  let left = 0;
  for (const o of outcomes) {
    if (o.type === 'declined') {
      declined++;
      kept += o.kept;
    } else if (o.type === 'failed' || (o.type === 'refused' && o.reason === 'note-edited')) {
      left++;
    }
  }
  const sentences: string[] = [];
  if (declined > 0) sentences.push(`Declined the agent's changes in ${notes(declined)}.`);
  if (kept > 0) sentences.push(`Kept ${changes(kept)} you had edited.`);
  if (left > 0) sentences.push(`${notes(left)} ${left === 1 ? 'was' : 'were'} not declined; see Changed notes.`);
  return [sentences.length > 0 ? sentences.join(' ') : 'No agent changes to decline.'];
}

/** The notice when leaving a conversation (or deleting it) accepted its reviews. */
export function leaveNoticeParts(paths: readonly string[]): NoticePart[] {
  return paths.length === 1
    ? ["Accepted the agent's changes in ", { note: paths[0] }, '.']
    : [`Accepted the agent's changes in ${notes(paths.length)}.`];
}

/** The notice at the start after reviews were open at the end of the last run. */
export function restartNotice(count: number): string {
  return `Copilot Agents: the agent's changes in ${notes(count)} from the last session were kept. Reviews end when Obsidian restarts.`;
}

export const NO_ACTIVE_NOTE_NOTICE: NoticePart[] = ["Open a note to decline the agent's changes in it."];

export const noReviewNoticeParts = (path: string): NoticePart[] => [{ note: path }, ' has no agent changes to decline.'];

export const saveFailedNoticeParts = (path: string): NoticePart[] => ['Could not save ', { note: path }, ' before declining. Nothing was declined.'];
