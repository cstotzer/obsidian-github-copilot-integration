// The runtime manager of runtime-connection (design.md of runtime-manager,
// Decision 5). The one owner of the Copilot CLI's lifecycle: it finds and
// starts the CLI through the CliLauncher and CopilotRuntime ports, runs start,
// stop and Reconnect one at a time, publishes one RuntimeState, lets chat and
// actions wait while Copilot is starting, and restarts the CLI when its
// settings change, once nothing runs.

import { Emitter } from '../events/emitter';
import type { Log } from '../diagnostics/logger';
import type {
  CliLauncher,
  CopilotRuntime,
  CopilotRuntimeFactory,
  ModelInfo,
  SessionOptions,
} from '../ports/copilot-runtime';
import type { RuntimeSettings } from './settings';
import { RESTART_DEBOUNCE_MS, RESTART_FIELDS, launchKey } from './restart-policy';
import { SerialQueue } from './serial-queue';
import {
  RuntimeNotRunning,
  isReady,
  type PendingRestart,
  type RuntimeEvents,
  type RuntimeState,
  type RuntimeStateChanged,
} from './state';

/** The part of the settings store the manager uses. */
export interface RuntimeSettingsSource {
  get(id: 'runtime'): RuntimeSettings;
  subscribe(id: 'runtime', listener: (event: { changed: readonly string[] }) => void): () => void;
}

export interface ManagerTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface RuntimeManagerOptions<S> {
  launcher: CliLauncher;
  factory: CopilotRuntimeFactory<S>;
  store: RuntimeSettingsSource;
  /** The runtime-connection Log. */
  log: Log;
  /** Runs before a running CLI is stopped: cancel chat turns, close chat sessions. */
  beforeStop?: () => Promise<void>;
  timers?: ManagerTimers;
  now?: () => number;
  restartDebounceMs?: number;
  shutdownTimeoutMs?: number;
  /** Launch inputs outside the settings data, e.g. the parsed "Environment variables"; part of the launch key. */
  launchInputs?: () => string;
}

export type ShutdownResult = 'stopped' | 'forced' | 'none';

export const SHUTDOWN_TIMEOUT_MS = 5000;

const defaultTimers: ManagerTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function abortError(): Error {
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}

export class RuntimeManager<S> {
  private current: RuntimeState = { status: 'stopped' };
  private pending: PendingRestart | null = null;
  private runtime: CopilotRuntime<S> | null = null;
  /** The launch key the current runtime (or the last start) was prepared from. */
  private runtimeKey: string | null = null;
  private activity = 0;
  private debounce: unknown = null;
  private queuedReconnect: { token: object; promise: Promise<RuntimeState> } | null = null;
  private shutDown = false;
  /** Starts requested (start() or a new Reconnect) whose start step has not begun yet. */
  private startsQueued = 0;
  /** Reconnects that have not yet stopped the old CLI; sessions wait for the new one. */
  private reconnectsQueued = 0;
  private readonly queue: SerialQueue;
  private readonly events: Emitter<RuntimeEvents>;
  private readonly timers: ManagerTimers;
  private readonly now: () => number;
  private readonly debounceMs: number;
  private readonly shutdownTimeoutMs: number;
  private readonly log: Log;
  private readonly unsubscribeSettings: () => void;

  constructor(private readonly options: RuntimeManagerOptions<S>) {
    this.log = options.log;
    this.timers = options.timers ?? defaultTimers;
    this.now = options.now ?? (() => Date.now());
    this.debounceMs = options.restartDebounceMs ?? RESTART_DEBOUNCE_MS;
    this.shutdownTimeoutMs = options.shutdownTimeoutMs ?? SHUTDOWN_TIMEOUT_MS;
    this.queue = new SerialQueue(this.log, this.now);
    this.events = new Emitter<RuntimeEvents>((error) => this.log.error('Runtime state listener failed:', error));
    this.unsubscribeSettings = options.store.subscribe('runtime', (event) => this.onSettingsChanged(event.changed));
  }

  get state(): RuntimeState {
    return this.current;
  }

  get pendingRestart(): PendingRestart | null {
    return this.pending;
  }

  /**
   * True while a session request would wait: the CLI is starting, a start is
   * queued, or a Reconnect has not yet stopped the old CLI. Chat and actions
   * show "Copilot is starting" while it is true. False after a shutdown.
   */
  get waiting(): boolean {
    return !this.isSettled();
  }

  /** Listens for RuntimeStateChanged; the returned function stops listening. */
  subscribe(listener: (event: RuntimeStateChanged) => void): () => void {
    return this.events.subscribe('RuntimeStateChanged', listener);
  }

  /** Starts the CLI unless it already runs. Resolves with the state after the start. */
  start(): Promise<RuntimeState> {
    this.startsQueued++;
    return this.queue.run('start', async () => {
      if (!isReady(this.current)) return this.startStep();
      this.startsQueued--;
      return this.current;
    });
  }

  /** Stops the CLI. Resolves with the state afterwards. */
  stop(): Promise<RuntimeState> {
    return this.queue.run('stop', async () => {
      await this.stopStep();
      return this.current;
    });
  }

  /**
   * Restarts the CLI with the current settings. A Reconnect that has not yet
   * begun its start is joined, so a double click starts one CLI.
   */
  reconnect(reason: string): Promise<RuntimeState> {
    if (this.shutDown) return Promise.resolve(this.current);
    if (this.queuedReconnect) {
      this.log.debug('Reconnect joined the one already waiting');
      return this.queuedReconnect.promise;
    }
    this.setPending(null);
    const token = {};
    const began = this.now();
    this.startsQueued++;
    this.reconnectsQueued++;
    const promise = this.queue.run('reconnect', async () => {
      try {
        await this.stopStep();
      } catch (error) {
        this.startsQueued--;
        throw error;
      } finally {
        this.reconnectsQueued--;
        if (this.queuedReconnect?.token === token) this.queuedReconnect = null;
      }
      const state = await this.startStep();
      this.log.info(`Reconnect (${reason}) took ${this.now() - began} ms`);
      return state;
    });
    this.queuedReconnect = { token, promise };
    return promise;
  }

  /** Resolves once the runtime is not starting; rejects with an AbortError when `signal` aborts first. */
  whenSettled(signal?: AbortSignal): Promise<RuntimeState> {
    if (signal?.aborted) return Promise.reject(abortError());
    if (this.isSettled()) return Promise.resolve(this.current);
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        unsubscribe();
        reject(abortError());
      };
      const unsubscribe = this.subscribe(() => {
        if (!this.isSettled()) return;
        unsubscribe();
        signal?.removeEventListener('abort', onAbort);
        resolve(this.current);
      });
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  /** A new session on the running CLI; waits while Copilot is starting, throws RuntimeNotRunning otherwise. */
  async createSession(options: SessionOptions, signal?: AbortSignal): Promise<S> {
    this.rejectAfterShutdown();
    const state = await this.whenSettled(signal);
    // A shutdown ends every wait, also one whose start finished in the same turn.
    this.rejectAfterShutdown();
    const runtime = this.runtime;
    if (!isReady(state) || !runtime) throw new RuntimeNotRunning(state);
    return runtime.createSession(options);
  }

  /** No session is created on a CLI that the unload is stopping. */
  private rejectAfterShutdown(): void {
    if (!this.shutDown) return;
    const state: RuntimeState = { status: 'stopped' };
    this.log.debug(`Session request rejected: the plugin is unloading (state ${this.current.status})`);
    throw new RuntimeNotRunning(state);
  }

  /** The models of the running CLI without those disabled by policy. A list from a replaced runtime is discarded. */
  async listModels(): Promise<{ id: string; name: string }[]> {
    const runtime = this.runtime;
    if (!isReady(this.current) || !runtime) throw new RuntimeNotRunning(this.current);
    const models: ModelInfo[] = await runtime.listModels();
    if (runtime !== this.runtime) throw new Error('Copilot connection changed while loading models');
    return models.filter((model) => !model.disabledByPolicy).map(({ id, name }) => ({ id, name }));
  }

  /** Counts a running reply or action until the returned function is called (once). */
  beginActivity(): () => void {
    this.activity++;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      this.activity--;
      if (this.activity === 0 && this.pending) this.runPendingRestart();
    };
  }

  /**
   * Unload: stops listening, cancels chat turns and closes chat sessions, then
   * stops the CLI, waiting at most the shutdown timeout before ending it.
   */
  shutdown(): Promise<ShutdownResult> {
    if (this.shutDown) return Promise.resolve('none');
    this.shutDown = true;
    this.clearDebounce();
    this.unsubscribeSettings();
    this.pending = null;
    // Waiters for a start settle: no start follows a shutdown.
    this.events.emit('RuntimeStateChanged', { previous: this.current, current: this.current, pendingRestart: null });
    return this.queue.run('shutdown', async (): Promise<ShutdownResult> => {
      const runtime = this.runtime;
      if (!runtime) return 'none';
      const seconds = this.shutdownTimeoutMs / 1000;
      this.log.debug(`Stopping Copilot CLI on unload (waiting up to ${seconds} s)`);
      const began = this.now();
      await this.runBeforeStop();
      const stopped = await this.stopWithin(runtime, this.shutdownTimeoutMs);
      let result: ShutdownResult = 'stopped';
      if (stopped) {
        this.log.debug(`Copilot CLI stopped on unload in ${this.now() - began} ms`);
      } else {
        const pid = runtime.processId;
        const which = pid === undefined || pid === null ? 'Copilot CLI' : `Copilot CLI (pid ${pid})`;
        this.log.warn(`${which} did not stop within ${seconds} s; ending it`);
        await this.forceStop(runtime);
        result = 'forced';
      }
      this.runtime = null;
      this.setState({ status: 'stopped' }, { durationMs: this.now() - began });
      return result;
    });
  }

  // ── Lifecycle steps (always inside the queue) ──────────────────────────────

  private async startStep(): Promise<RuntimeState> {
    this.startsQueued--;
    if (this.shutDown) {
      // Waiters on a start that will not come settle now.
      this.events.emit('RuntimeStateChanged', { previous: this.current, current: this.current, pendingRestart: this.pending });
      return this.current;
    }
    const began = this.now();
    this.runtimeKey = this.currentLaunchKey();
    this.setState({ status: 'starting', since: began });

    let plan;
    try {
      plan = await this.options.launcher.prepare();
    } catch (error) {
      plan = { kind: 'unusable' as const, reason: errorMessage(error), cliPath: null };
    }
    const environment = plan.environment ? { environment: plan.environment } : {};
    if (plan.kind === 'missing') {
      this.setState({ status: 'missing', reason: plan.reason, ...environment }, { durationMs: this.now() - began });
      return this.current;
    }
    if (plan.kind === 'unusable') {
      this.setState(
        { status: 'failed', reason: plan.reason, error: null, cliPath: plan.cliPath, ...environment },
        { durationMs: this.now() - began },
      );
      return this.current;
    }

    const runtime = this.options.factory.create();
    try {
      await runtime.start(plan.launch);
    } catch (error) {
      this.log.error('Failed to initialize Copilot SDK client:', error);
      await this.forceStop(runtime);
      this.setState(
        { status: 'failed', reason: errorMessage(error), error, cliPath: plan.launch.cliPath, ...environment },
        { durationMs: this.now() - began },
      );
      return this.current;
    }
    this.runtime = runtime;
    this.setState(
      { status: 'ready', cliPath: plan.launch.cliPath, foundBy: plan.foundBy, since: this.now(), ...environment },
      { durationMs: this.now() - began },
    );
    return this.current;
  }

  private async stopStep(): Promise<void> {
    const runtime = this.runtime;
    if (!runtime) {
      if (this.current.status !== 'stopped') this.setState({ status: 'stopped' });
      return;
    }
    const began = this.now();
    await this.runBeforeStop();
    try {
      await runtime.stop();
    } catch (error) {
      this.log.warn('Copilot CLI did not stop cleanly; ending it', error);
      await this.forceStop(runtime);
    }
    this.runtime = null;
    this.setState({ status: 'stopped' }, { durationMs: this.now() - began });
  }

  private async runBeforeStop(): Promise<void> {
    try {
      await this.options.beforeStop?.();
    } catch (error) {
      this.log.warn('Closing chat sessions before the stop failed', error);
    }
  }

  private async forceStop(runtime: CopilotRuntime<S>): Promise<void> {
    try {
      await runtime.forceStop();
    } catch (error) {
      this.log.error('Copilot CLI could not be ended:', error);
    }
  }

  /** True when `runtime.stop()` resolved (or failed) within `ms`; false on timeout. */
  private stopWithin(runtime: CopilotRuntime<S>, ms: number): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = this.timers.setTimeout(() => resolve(false), ms);
      runtime.stop().then(
        () => { this.timers.clearTimeout(timer); resolve(true); },
        (error: unknown) => {
          this.timers.clearTimeout(timer);
          this.log.warn('Copilot CLI did not stop cleanly; ending it', error);
          void this.forceStop(runtime).then(() => resolve(true));
        },
      );
    });
  }

  // ── Settings restart ───────────────────────────────────────────────────────

  /**
   * A launch input outside the settings data changed (the "Environment
   * variables" in secret storage): restarts like a settings change.
   */
  notifyLaunchInputChanged(): void {
    this.scheduleRestartCheck();
  }

  private currentLaunchKey(): string {
    return launchKey(this.options.store.get('runtime'), this.options.launchInputs?.() ?? '');
  }

  private onSettingsChanged(changed: readonly string[]): void {
    if (!changed.some((field) => (RESTART_FIELDS as readonly string[]).includes(field))) return;
    this.scheduleRestartCheck();
  }

  /** The debounced check of design.md Decision 6: restart when the launch key changed and nothing runs. */
  private scheduleRestartCheck(): void {
    if (this.shutDown) return;
    this.clearDebounce();
    this.debounce = this.timers.setTimeout(() => {
      this.debounce = null;
      this.onSettingsSettled();
    }, this.debounceMs);
  }

  private onSettingsSettled(): void {
    if (this.shutDown) return;
    if (this.currentLaunchKey() === this.runtimeKey) {
      // Back to what runs (or last started): nothing to restart.
      this.setPending(null);
      return;
    }
    if (this.activity > 0) {
      if (!this.pending) {
        const waitingFor = this.activity;
        this.log.info(`Restart deferred until ${waitingFor} running ${waitingFor === 1 ? 'reply or action ends' : 'replies or actions end'}`, { reason: 'settings changed' });
        this.setPending({ reason: 'settings changed', since: this.now(), waitingFor });
      }
      return;
    }
    void this.reconnect('settings changed');
  }

  private runPendingRestart(): void {
    const pending = this.pending;
    if (!pending || this.shutDown) return;
    const waited = ((this.now() - pending.since) / 1000).toFixed(1);
    this.log.info(`Deferred restart runs now (waited ${waited} s)`);
    void this.reconnect(pending.reason);
  }

  private clearDebounce(): void {
    if (this.debounce !== null) this.timers.clearTimeout(this.debounce);
    this.debounce = null;
  }

  // ── State ──────────────────────────────────────────────────────────────────

  private isSettled(): boolean {
    // A shutdown ends every wait: no start follows it.
    if (this.shutDown) return true;
    if (this.current.status === 'starting') return false;
    // A Reconnect is about to replace the running CLI: wait for the new one.
    if (this.reconnectsQueued > 0) return false;
    // Stopped, but a start is queued (plugin load, or between the stop and the start of a Reconnect).
    if (this.current.status === 'stopped' && this.startsQueued > 0) return false;
    return true;
  }

  private setPending(pending: PendingRestart | null): void {
    if (pending === null && this.pending === null) return;
    this.pending = pending;
    this.events.emit('RuntimeStateChanged', { previous: this.current, current: this.current, pendingRestart: pending });
  }

  private setState(next: RuntimeState, timing: { durationMs?: number } = {}): void {
    const previous = this.current;
    this.current = next;
    const details = stateDetails(next, timing);
    const message = `Copilot runtime: ${previous.status} → ${next.status}`;
    if (Object.keys(details).length > 0) this.log.info(message, details);
    else this.log.info(message);
    this.events.emit('RuntimeStateChanged', { previous, current: next, pendingRestart: this.pending });
  }
}

function stateDetails(state: RuntimeState, timing: { durationMs?: number }): Record<string, unknown> {
  const details: Record<string, unknown> = {};
  if (state.status === 'ready') {
    details.cliPath = state.cliPath;
    details.foundBy = state.foundBy;
  }
  if (state.status === 'missing' || state.status === 'failed') details.reason = state.reason;
  if (timing.durationMs !== undefined) details.durationMs = timing.durationMs;
  return details;
}
