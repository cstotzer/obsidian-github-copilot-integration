// "Is this recorded process ours?" (runtime-connection "A process that is not
// shown to be the plugin's CLI is never ended"; design.md of
// runtime-crash-recovery, Decision 6; ADR 0018). Two proofs, never one: the
// image name and the start time. Anything unreadable means keep.

import type { PidRecord, ProcessInfo } from '../ports/processes';

export const START_TIME_TOLERANCE_MS = 2000;
/** Linux `ps -o comm=` shows at most 15 characters of the name. */
const LINUX_COMM_LENGTH = 15;

export type LeftoverAction = 'end' | 'gone' | { keep: string };

function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function sameImage(seen: string, recorded: string, platform: string): boolean {
  if (platform === 'win32') return seen.toLowerCase() === recorded.toLowerCase();
  if (seen === recorded) return true;
  return platform === 'linux' && seen.length === LINUX_COMM_LENGTH && recorded.startsWith(seen);
}

export function leftoverAction(record: PidRecord, info: ProcessInfo | 'gone', platform: string): LeftoverAction {
  if (info === 'gone') return 'gone';
  const image = basename(info.image);
  if (!sameImage(image, record.image, platform)) return { keep: `image ${image} ≠ ${record.image}` };
  const seen = info.startedAt === null ? NaN : Date.parse(info.startedAt);
  const recorded = Date.parse(record.startedAt);
  if (Number.isNaN(seen) || Number.isNaN(recorded)) return { keep: 'start time unreadable' };
  if (Math.abs(seen - recorded) > START_TIME_TOLERANCE_MS) {
    return { keep: `started at ${info.startedAt}, recorded ${record.startedAt}` };
  }
  return 'end';
}
