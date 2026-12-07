// The CliLauncher port on Node (runtime-connection; ADR 0017; design.md of
// cli-environment-and-discovery, Decisions 1–8, 10 and 11). One prepare() per
// CLI start:
//   environment source (login shell, Windows registry, or Obsidian's own)
//   → core merge (denylist, extra PATH, user variables)
//   → the override, or the core candidates checked on disk
//   → the native binary behind an npm loader or shim
//   → the plugin-owned working directory (ADR 0009) → LaunchPlan.

import { mkdirSync } from 'fs';
import { arch as osArch, homedir } from 'os';
import { cliLogLevel, type LogLevel } from '../../core/diagnostics/levels';
import type { Log } from '../../core/diagnostics/logger';
import type { CliLauncher, LaunchEnvironment, LaunchPlan } from '../../core/ports/copilot-runtime';
import type { EnvironmentSource, EnvironmentSourceKind, FileProbe } from '../../core/ports/environment';
import {
  CLI_NOT_FOUND_MESSAGE,
  classifyHit,
  discoveryCandidates,
  joinPath,
  knownInstallFolders,
  nativeBinaryCandidates,
  notFoundReason,
  npmPrefix,
  pickWingetPackage,
  sandboxFrom,
  WINGET_PACKAGES_FOLDER,
  type Candidate,
} from '../../core/runtime/discovery';
import {
  applyDenylist,
  envGet,
  logNames,
  mergeEnvironment,
  parseEnvironmentLines,
  parsePathEntries,
  pathEntries,
  prependPath,
  type Environment,
} from '../../core/runtime/environment';
import type { RuntimeSettings } from '../../core/runtime/settings';
import { leftoverAction } from '../../core/runtime/leftovers';
import type { PidFile, PidRecord, ProcessTable } from '../../core/ports/processes';
import { getWorkspaceDirectory } from './workspace-directory';
import { NodeFileProbe } from './file-probe';
import { LoginShellEnvironment } from './login-shell-env';
import { WindowsRegistryEnvironment } from './windows-registry-path';
import { probeCliVersion } from './cli-version';
import type { CliLaunch } from '../../core/ports/copilot-runtime';
import { warnOnCliApprovals } from './cli-approvals';

export { CLI_NOT_FOUND_MESSAGE };

/** The override path does not exist (runtime-health-checks, Decision 8); the SDK's own text names COPILOT_CLI_PATH. */
export const OVERRIDE_MISSING_MESSAGE = (path: string) => `The CLI path set in 'Path to Copilot executable' does not exist: ${path}`;
export const OVERRIDE_NOT_EXECUTABLE_MESSAGE = (path: string) =>
  `The CLI path set in 'Path to Copilot executable' is not an executable file: ${path}`;

export interface NodeCliLauncherOptions {
  /** The plugin id from manifest.json, which names the working folder. */
  pluginId: string;
  /** The current runtime settings (read at every prepare). */
  runtimeSettings(): RuntimeSettings;
  /** The current "Log level"; the CLI takes it only when it starts. */
  logLevel(): LogLevel;
  /** The runtime-connection Log. */
  log: Log;
  /** The "Environment variables" text (KEY=value lines) from secret storage; empty by default. */
  environmentVariables?: () => string;
  // Injected by tests; Node's by default.
  platform?: string;
  arch?: string;
  home?: string;
  processEnv?: Environment;
  probe?: FileProbe;
  environmentSource?: (kind: Exclude<EnvironmentSourceKind, 'process'>) => EnvironmentSource;
  ensureDirectory?: (dir: string) => void;
  /** For the --version probe; Node's by default. */
  execFile?: Parameters<typeof probeCliVersion>[1]['execFile'];
  /** The CLIs earlier instances started; with processTable, the leftover sweep (runtime-crash-recovery, Decision 6). */
  pidFile?: PidFile;
  processTable?: ProcessTable;
  now?: () => number;
  /** The `tool-permissions` Log, for approvals the standalone CLI saved (tool-permissions, Decision 11); defaults to `log`. */
  permissionLog?: Log;
  /** Reads the CLI's permissions file; Node's by default. */
  readTextFile?: (file: string) => Promise<string>;
}

/** "45 s", "3 min", "2 h" since `iso`. */
function ago(iso: string, now: number): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (Number.isNaN(seconds)) return 'at an unknown time';
  if (seconds < 120) return `${seconds} s ago`;
  if (seconds < 2 * 3600) return `${Math.round(seconds / 60)} min ago`;
  return `${Math.round(seconds / 3600)} h ago`;
}

function processEnvironment(): Environment {
  const env: Environment = {};
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
  return env;
}

const CHECK_TEXT = { found: 'found', missing: 'missing', 'not-executable': 'not executable' } as const;

export class NodeCliLauncher implements CliLauncher {
  /** The sweep runs once per launcher, that is once per plugin load, before the first start. */
  private swept = false;

  constructor(readonly options: NodeCliLauncherOptions) {}

  /**
   * Ends the CLIs that an earlier instance recorded and left running, but only
   * those whose image and start time match the record (ADR 0018). Every entry is
   * then removed: a mismatch or a gone process can never be ours again.
   */
  private async sweepLeftovers(platform: string): Promise<void> {
    const { pidFile, processTable } = this.options;
    if (!pidFile || !processTable) return;
    const now = this.options.now?.() ?? Date.now();
    const entries = await pidFile.read();
    if (!entries) return;
    for (const record of entries) {
      await this.sweepOne(record, processTable, platform, now);
      await pidFile.remove(record.pid);
    }
  }

  private async sweepOne(record: PidRecord, processTable: ProcessTable, platform: string, now: number): Promise<void> {
    const log = this.options.log;
    let info;
    try {
      info = await processTable.lookup(record.pid);
    } catch (error) {
      log.warn(`Not ending pid ${record.pid}: the process could not be looked up: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    const action = leftoverAction(record, info, platform);
    const seen = info === 'gone' ? 'not running' : `${info.image}, started ${info.startedAt ?? 'unknown'}`;
    const outcome = typeof action === 'string' ? action : `keep (${action.keep})`;
    log.debug(`Checking pid ${record.pid}: ${seen} → ${outcome}`);
    if (action === 'gone') return;
    if (action !== 'end') {
      log.warn(`Not ending pid ${record.pid}: ${action.keep}`);
      return;
    }
    try {
      await processTable.endTree(record.pid);
      log.info(`Ended a Copilot CLI left behind by an earlier instance (pid ${record.pid}, started ${ago(record.startedAt, now)})`);
    } catch (error) {
      log.warn(`Could not end pid ${record.pid}`, error);
    }
  }

  /** `<cliPath> --version`, after a start failed with a protocol mismatch. */
  probeVersion(launch: CliLaunch): Promise<string | null> {
    return probeCliVersion(launch, { log: this.options.log, platform: this.options.platform, execFile: this.options.execFile });
  }

  async prepare(): Promise<LaunchPlan> {
    const o = this.options;
    const log = o.log;
    const platform = o.platform ?? process.platform;
    const home = o.home ?? homedir();
    const processEnv = o.processEnv ?? processEnvironment();
    const probe = o.probe ?? new NodeFileProbe({ platform });
    const settings = o.runtimeSettings();
    if (!this.swept) {
      this.swept = true;
      await this.sweepLeftovers(platform);
    }
    log.debug('Attempting to locate GitHub Copilot CLI...');

    // 1. The environment: one lookup per start (design.md, Decisions 3–5).
    const { base, environment } = await this.resolveBase(platform, home, processEnv, probe, settings);
    const variables = parseEnvironmentLines(o.environmentVariables?.() ?? '', platform);
    const env = mergeEnvironment({
      platform,
      base,
      processEnv,
      extraPath: parsePathEntries(settings.extraPathEntries),
      userVars: variables.vars,
      home,
    });
    log.debug(`CLI environment variables: ${logNames(env).join(', ')}`);
    log.debug('CLI PATH entries:', pathEntries(env, platform));

    // 2. Sandboxed Obsidian (Flatpak, Snap) can't reach a CLI on the host.
    const sandbox = sandboxFrom({
      platform,
      env: processEnv,
      flatpakInfoExists: platform === 'linux' && (await probe.exists('/.flatpak-info')),
    });
    if (sandbox) log.warn(`Obsidian runs as ${sandbox}; the Copilot CLI on the host is not reachable from it`);

    // 3. The override, or the first candidate that is an executable file.
    const override = settings.cliPathOverride ? settings.cliPath.trim() : '';
    let hit: { path: string; foundBy: string } | null = override ? { path: override, foundBy: 'override' } : null;
    if (override) {
      // The plugin's own words; the SDK's would name COPILOT_CLI_PATH, which the plugin does not read.
      const check = await this.check(probe, override);
      if (check === 'missing') {
        const reason = OVERRIDE_MISSING_MESSAGE(override);
        log.error(reason);
        return { kind: 'missing', reason, environment };
      }
      if (check === 'not-executable') {
        return { kind: 'unusable', reason: OVERRIDE_NOT_EXECUTABLE_MESSAGE(override), cliPath: override, environment };
      }
    }
    if (!hit) {
      const prefix = await this.npmPrefixFor(platform, env, home, probe);
      const wingetPackage = await this.wingetPackageFor(platform, env, probe);
      for (const candidate of discoveryCandidates({ platform, env, home, npmPrefix: prefix, wingetPackage })) {
        if (await this.check(probe, candidate.path) === 'found') {
          hit = candidate as Candidate;
          break;
        }
      }
    }
    if (!hit) {
      const reason = notFoundReason(sandbox);
      log.error(reason);
      return { kind: 'missing', reason, ...(sandbox ? { sandbox } : {}), environment };
    }

    // 4. The native binary behind an npm loader or Windows shim (design.md, Decision 8).
    const resolved = await this.resolveNative(platform, hit, probe, o.arch ?? osArch());
    if ('unusable' in resolved) return { kind: 'unusable', reason: resolved.unusable, cliPath: hit.path, environment };
    const { path: cliPath, foundBy } = resolved;
    log.info(`Found Copilot CLI at: ${cliPath} (${foundBy})`);

    // 5. The CLI and its sessions run in an empty, plugin-owned directory
    // outside the vault, never in Obsidian's own working directory (ADR 0009).
    const workingDirectory = getWorkspaceDirectory({ pluginId: o.pluginId, platform, env: processEnv, homedir: home });
    try {
      (o.ensureDirectory ?? ((dir: string) => mkdirSync(dir, { recursive: true })))(workingDirectory);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const message = `Copilot could not create its working directory ${workingDirectory}: ${reason}`;
      log.error(message);
      return { kind: 'unusable', reason: message, cliPath, environment };
    }

    // 6. Approvals the standalone CLI saved for this folder apply without a card: warn (never throws).
    await warnOnCliApprovals({
      env, home, platform, workingDirectory, log: o.permissionLog ?? log,
      ...(o.readTextFile ? { readFile: o.readTextFile } : {}),
    });

    log.info('Initializing Copilot SDK client with path:', cliPath);
    return {
      kind: 'launch',
      foundBy,
      environment,
      launch: { cliPath, env, workingDirectory, logLevel: cliLogLevel(o.logLevel()) },
    };
  }

  /** The source's variables, or Obsidian's environment with the known folders first (the fallback). */
  private async resolveBase(
    platform: string,
    home: string,
    processEnv: Environment,
    probe: FileProbe,
    settings: RuntimeSettings,
  ): Promise<{ base: Environment; environment: LaunchEnvironment }> {
    const log = this.options.log;
    const kind = platform === 'win32' ? 'windows-registry'
      : (platform === 'darwin' || platform === 'linux') && settings.useLoginShellEnvironment ? 'login-shell'
        : null;
    let fallbackReason: string | undefined;
    let shell: string | undefined;
    let durationMs = 0;
    if (kind) {
      const source = this.options.environmentSource?.(kind) ?? this.defaultSource(kind, platform, home, processEnv);
      const result = await source.resolve();
      durationMs = result.durationMs;
      shell = result.shell;
      if (result.ok) {
        log.info(kind === 'login-shell'
          ? `CLI environment: login shell ${result.shell} in ${result.durationMs} ms`
          : `CLI environment: Windows environment with registry Path in ${result.durationMs} ms`);
        return { base: result.env, environment: { source: kind, ...(shell ? { shell } : {}), durationMs } };
      }
      fallbackReason = result.reason;
    }

    // Fallback, or the login shell is off: Obsidian's environment with the
    // known install folders that exist first on PATH (design.md, Decision 5).
    const prefix = await this.npmPrefixFor(platform, processEnv, home, probe);
    const folders: string[] = [];
    for (const folder of knownInstallFolders({ platform, env: processEnv, home, npmPrefix: prefix })) {
      if (await probe.exists(folder)) folders.push(folder);
    }
    const base = prependPath(applyDenylist(processEnv, platform), folders, platform);
    log.info(`CLI environment: Obsidian's environment (${fallbackReason ?? 'login shell off'})`);
    const environment: LaunchEnvironment = fallbackReason
      ? { source: 'process', ...(shell ? { shell } : {}), durationMs, fallbackReason }
      : { source: 'process', durationMs, loginShellOff: true };
    return { base, environment };
  }

  private defaultSource(kind: 'login-shell' | 'windows-registry', platform: string, home: string, processEnv: Environment): EnvironmentSource {
    const log = this.options.log;
    return kind === 'windows-registry'
      ? new WindowsRegistryEnvironment({ log, processEnv })
      : new LoginShellEnvironment({ log, platform, processEnv, home });
  }

  /** The newest WinGet portable package folder of the CLI on Windows; null elsewhere or without one. */
  private async wingetPackageFor(platform: string, env: Environment, probe: FileProbe): Promise<string | null> {
    if (platform !== 'win32') return null;
    const local = envGet(env, 'LOCALAPPDATA', platform);
    if (!local) return null;
    const { chosen, others } = pickWingetPackage(await probe.listDir(joinPath(platform, local, WINGET_PACKAGES_FOLDER)));
    if (chosen) this.options.log.debug(`WinGet package folders: ${[`${chosen} (chosen)`, ...others].join(', ')}`);
    return chosen;
  }

  /** npm's global prefix on Windows (npm_config_prefix, %USERPROFILE%\.npmrc, %APPDATA%\npm); null elsewhere. */
  private async npmPrefixFor(platform: string, env: Environment, home: string, probe: FileProbe): Promise<string | null> {
    if (platform !== 'win32') return null;
    const profile = envGet(env, 'USERPROFILE', platform) ?? home;
    const npmrc = await probe.readText(joinPath(platform, profile, '.npmrc'));
    return npmPrefix({ platform, env, npmrc });
  }

  private async check(probe: FileProbe, path: string) {
    const result = await probe.checkExecutable(path);
    this.options.log.debug(`Checking ${path}: ${CHECK_TEXT[result]}`);
    return result;
  }

  private async resolveNative(
    platform: string,
    hit: { path: string; foundBy: string },
    probe: FileProbe,
    arch: string,
  ): Promise<{ path: string; foundBy: string } | { unusable: string }> {
    const log = this.options.log;
    const kind = classifyHit({ hit: hit.path, real: await probe.realpath(hit.path), platform });
    if (kind.kind === 'native') return hit;
    for (const candidate of nativeBinaryCandidates({ packageDir: kind.packageDir, platform, arch, musl: probe.isMusl() })) {
      if (await this.check(probe, candidate) === 'found') {
        return { path: candidate, foundBy: `${hit.foundBy}, native binary behind npm ${kind.kind}` };
      }
    }
    if (kind.kind === 'shim') {
      if (/\.ps1$/i.test(hit.path)) return { unusable: "PowerShell scripts can't be started; choose copilot.exe or copilot.cmd" };
      log.warn(`No native Copilot CLI binary beside ${hit.path}; starting the shim`);
      return hit;
    }
    // The SDK would start a .js path with process.execPath, which in Obsidian is Obsidian itself.
    if (/\.js$/i.test(hit.path) || platform === 'win32') {
      return {
        unusable: `${hit.path} is the npm loader script, which Obsidian can't start (it needs Node.js). `
          + 'Install the CLI\'s native binary (npm install -g @github/copilot installs it for this platform) '
          + 'or point "Path to Copilot executable" at it.',
      };
    }
    log.warn(`No native Copilot CLI binary beside the npm loader ${hit.path}; starting the loader, which needs Node.js on PATH`);
    return hit;
  }
}
