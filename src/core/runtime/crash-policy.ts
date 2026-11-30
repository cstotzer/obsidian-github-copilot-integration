// The restart policy after a crash (runtime-connection "Copilot restarts after a
// crash, within limits"; design.md of runtime-crash-recovery, Decision 5).
// Fixed limits, no setting: 3 restarts within 10 minutes, after 2 s, 10 s and 30 s.

export const CRASH_WINDOW_MS = 10 * 60_000;
export const RESTART_DELAYS_MS: readonly number[] = [2_000, 10_000, 30_000];
export const MAX_RESTARTS = RESTART_DELAYS_MS.length;

/** The crash times that still count: not older than the window. */
export function recentCrashes(crashTimes: readonly number[], now: number): number[] {
  return crashTimes.filter((t) => now - t <= CRASH_WINDOW_MS);
}

/**
 * The restart after the latest crash (included in `crashTimes`): with n crashes in
 * the window, restart n waits RESTART_DELAYS_MS[n-1]; null once n exceeds the limit.
 */
export function nextRestart(crashTimes: readonly number[], now: number): { delayMs: number; attempt: number } | null {
  const n = recentCrashes(crashTimes, now).length;
  if (n < 1 || n > MAX_RESTARTS) return null;
  return { delayMs: RESTART_DELAYS_MS[n - 1], attempt: n };
}
