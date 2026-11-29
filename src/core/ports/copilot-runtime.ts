// The CopilotRuntime port (runtime-connection; design.md of runtime-manager,
// Decision 2). One CLI process and its connection, implemented on the SDK in
// src/adapters/sdk/. The session type is a parameter: core never names the
// SDK's session type (chat-session replaces it with a session port later).

import type { CliLogLevel } from '../diagnostics/levels';
import type { EnvironmentSourceKind } from './environment';

/** Everything needed to start one CLI process. */
export interface CliLaunch {
  cliPath: string;
  env: Record<string, string>;
  /** The plugin-owned working directory of the CLI and its sessions (ADR 0009). */
  workingDirectory: string;
  logLevel: CliLogLevel;
}

/** Where the CLI's environment came from for one start (cli-environment-and-discovery, Decision 1). */
export interface LaunchEnvironment {
  source: EnvironmentSourceKind;
  /** The login shell's name (zsh, bash, …), when one was used or tried. */
  shell?: string;
  durationMs: number;
  /** Set when the lookup failed and Obsidian's environment was used instead. */
  fallbackReason?: string;
  /** "Use login shell environment" is off. */
  loginShellOff?: boolean;
}

/** What the launcher found for the current settings. `environment` is absent only from launchers without one (tests). */
export type LaunchPlan =
  | { kind: 'launch'; launch: CliLaunch; foundBy: string; environment?: LaunchEnvironment }
  | { kind: 'missing'; reason: string; sandbox?: 'flatpak' | 'snap'; environment?: LaunchEnvironment }
  /** A CLI path is known, but it cannot be started (e.g. the working directory could not be created). */
  | { kind: 'unusable'; reason: string; cliPath: string | null; environment?: LaunchEnvironment };

export interface CliLauncher {
  /** Finds the CLI and prepares its launch from the current settings. Never throws. */
  prepare(): Promise<LaunchPlan>;
}

export interface SessionOptions {
  model: string;
  systemMessage: string;
}

export interface ModelInfo {
  id: string;
  name: string;
  disabledByPolicy: boolean;
}

export type RuntimeConnectionStatus = 'idle' | 'starting' | 'ready' | 'stopped' | 'failed';

/** One CLI process. Used once: a stopped or failed runtime is dropped and a new one created. */
export interface CopilotRuntime<S> {
  readonly status: RuntimeConnectionStatus;
  /** The OS process id of the spawned CLI, for log lines; null or absent when unknown. */
  readonly processId?: number | null;
  /** Starts the CLI and connects; rejects with the start error. */
  start(launch: CliLaunch): Promise<void>;
  /** Asks the CLI to stop and waits for it, including the process's exit. */
  stop(): Promise<void>;
  /** Ends the CLI process without waiting for it. */
  forceStop(): Promise<void>;
  createSession(options: SessionOptions): Promise<S>;
  resumeSession(sessionId: string, options: SessionOptions): Promise<S>;
  listModels(): Promise<ModelInfo[]>;
  /** Called when the process ends without stop(). Unused until runtime-connection 4b. */
  onExit(listener: (info: { code: number | null; signal: string | null }) => void): () => void;
}

export interface CopilotRuntimeFactory<S> {
  create(): CopilotRuntime<S>;
}
