// The runtime state of runtime-connection (design.md of runtime-manager,
// Decision 3). Discriminated on `status`; runtime-connection 4b adds
// `incompatible`, `signed-out` and `crashed` without changing these members.
// Callers ask isReady(): every other state counts as "not running".

import type { LaunchEnvironment } from '../ports/copilot-runtime';

/** `environment`: where the CLI's environment came from for that start (cli-environment-and-discovery). */
export type RuntimeState =
  | { status: 'stopped' }
  | { status: 'starting'; since: number }
  | { status: 'ready'; cliPath: string; foundBy: string; since: number; environment?: LaunchEnvironment }
  | { status: 'missing'; reason: string; environment?: LaunchEnvironment }
  | { status: 'failed'; reason: string; error: unknown; cliPath: string | null; environment?: LaunchEnvironment };

export type RuntimeStatus = RuntimeState['status'];

/** A settings restart that waits for running replies and actions to end. */
export interface PendingRestart {
  reason: string;
  since: number;
  /** Replies and actions running when the restart was deferred. */
  waitingFor: number;
}

/** Sent on every state change, and when only the pending restart changes (then previous === current). */
export interface RuntimeStateChanged {
  previous: RuntimeState;
  current: RuntimeState;
  pendingRestart: PendingRestart | null;
}

export type RuntimeEvents = { RuntimeStateChanged: RuntimeStateChanged };

export function isReady(state: RuntimeState): state is Extract<RuntimeState, { status: 'ready' }> {
  return state.status === 'ready';
}

/** Where Reconnect is, for the texts that point to it. */
export const RECONNECT_LOCATION = 'Settings → Copilot Agents → Copilot CLI';

export interface RuntimeStateText {
  /** Short label for the Status setting ("Ready", "Not found", …). */
  label: string;
  /** The reason, or what runs, for the Status description. */
  detail: string;
  /** What chat and actions say when they cannot run in this state. */
  notRunning: string;
}

function sentence(text: string): string {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** The texts for a state. Exhaustive: a new state without texts fails the type check. */
export function describeRuntimeState(state: RuntimeState): RuntimeStateText {
  switch (state.status) {
    case 'stopped':
      return {
        label: 'Stopped',
        detail: 'Copilot is not running.',
        notRunning: `Copilot isn't running. Use Reconnect in ${RECONNECT_LOCATION} to start it.`,
      };
    case 'starting':
      return {
        label: 'Starting…',
        detail: 'Copilot is starting.',
        notRunning: 'Copilot is starting.',
      };
    case 'ready':
      return {
        label: 'Ready',
        detail: `Running ${state.cliPath} (${state.foundBy}).`,
        notRunning: '',
      };
    case 'missing':
      return {
        label: 'Not found',
        detail: sentence(state.reason),
        notRunning: `Copilot isn't running: ${sentence(state.reason)} Use Reconnect in ${RECONNECT_LOCATION} after installing it.`,
      };
    case 'failed':
      return {
        label: 'Failed',
        detail: `Copilot could not be started: ${sentence(state.reason)}`,
        notRunning: `Copilot isn't running: ${sentence(state.reason)} Use Reconnect in ${RECONNECT_LOCATION} to try again.`,
      };
    default:
      return assertNever(state);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unknown runtime state: ${JSON.stringify(value)}`);
}

/** The "Environment:" text of the Status setting, or null when the state has none. */
export function describeEnvironment(environment: LaunchEnvironment | undefined): string | null {
  if (!environment) return null;
  if (environment.source === 'login-shell') {
    return `login shell (${environment.shell ?? 'shell'}, ${(environment.durationMs / 1000).toFixed(1)} s)`;
  }
  if (environment.source === 'windows-registry') return 'Windows environment with the registry Path';
  return environment.fallbackReason
    ? `Obsidian's environment (fallback: ${environment.fallbackReason})`
    : "Obsidian's environment (login shell off)";
}

/** Thrown by the runtime manager when a session or the catalog is asked for while Copilot is not running. */
export class RuntimeNotRunning extends Error {
  constructor(readonly state: RuntimeState) {
    super(describeRuntimeState(state).notRunning);
    this.name = 'RuntimeNotRunning';
  }
}

/** True for a RuntimeNotRunning, also from another copy of this module (checked by name). */
export function isRuntimeNotRunning(error: unknown): error is RuntimeNotRunning {
  return error instanceof Error && error.name === 'RuntimeNotRunning';
}
