// Small display formats of the chat transcript.

import type { ReplyTurn } from '../../core/chat/types';

/** "0.4 s", "12 s", "2m 05s". */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

/** Elapsed time of a running turn: "12 s", "2:05". */
export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** "830", "23k", "1.2M". */
export function formatTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/** The local time of day, as the chat showed message times before. */
export function formatTime(at: number): string {
  return new Date(at).toLocaleTimeString();
}

/** Share of the context window in whole percent. */
export function contextPercent(currentTokens: number, tokenLimit: number): number {
  return tokenLimit > 0 ? Math.round((currentTokens / tokenLimit) * 100) : 0;
}

/** A reply's footer meta: "12.3 s · in 23k · out 280", from how its turn went; empty when unknown. */
export function formatReplyMeta(turn: ReplyTurn | undefined): string {
  if (!turn) return '';
  const parts: string[] = [];
  if (turn.durationMs !== undefined) parts.push(formatDuration(turn.durationMs));
  if (turn.inputTokens) parts.push(`in ${formatTokens(turn.inputTokens)}`);
  if (turn.outputTokens) parts.push(`out ${formatTokens(turn.outputTokens)}`);
  return parts.join(' · ');
}
