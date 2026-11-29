// The CliLauncher port on Node (runtime-connection): finds the Copilot CLI,
// builds its environment and creates the plugin-owned working directory
// (ADR 0009). Discovery and environment are moved unchanged from main.ts by
// runtime-manager; cli-environment-and-discovery replaces them.

import { exec } from 'child_process';
import { promisify } from 'util';
import { existsSync, mkdirSync } from 'fs';
import { homedir } from 'os';
import { cliLogLevel, type LogLevel } from '../../core/diagnostics/levels';
import type { Log } from '../../core/diagnostics/logger';
import type { CliLauncher, LaunchPlan } from '../../core/ports/copilot-runtime';
import type { RuntimeSettings } from '../../core/runtime/settings';
import { getWorkspaceDirectory } from '../../sessionPolicy';

const execAsync = promisify(exec);

export const CLI_NOT_FOUND_MESSAGE =
  'GitHub Copilot CLI not found. Please install it using winget, npm, or your package manager.';

interface FoundCli {
  path: string;
  foundBy: string;
}

async function getCopilotCliPath(log: Log): Promise<FoundCli | null> {
  const isWindows = process.platform === 'win32';

  // Platform-specific paths to check
  const knownPaths = isWindows
    ? [
        // npm global install (most common on Windows)
        process.env.APPDATA ? `${process.env.APPDATA}\\npm\\copilot.cmd` : '',
        process.env.APPDATA ? `${process.env.APPDATA}\\npm\\copilot` : '',
        // winget install
        process.env.LOCALAPPDATA ? `${process.env.LOCALAPPDATA}\\Microsoft\\WinGet\\Links\\copilot.cmd` : '',
        process.env.LOCALAPPDATA ? `${process.env.LOCALAPPDATA}\\Microsoft\\WinGet\\Links\\copilot` : '',
        // scoop install
        process.env.USERPROFILE ? `${process.env.USERPROFILE}\\scoop\\shims\\copilot.cmd` : '',
        process.env.USERPROFILE ? `${process.env.USERPROFILE}\\scoop\\shims\\copilot.exe` : '',
      ].filter(Boolean)
    : [
        '/opt/homebrew/bin/copilot',
        '/usr/local/bin/copilot',
      ];

  // Check known paths first
  for (const path of knownPaths) {
    if (existsSync(path)) {
      log.info('Found Copilot CLI at:', path);
      return { path, foundBy: 'known location' };
    }
  }

  // On Windows, use PowerShell to read User+Machine PATH from the registry — Obsidian's process
  // inherits a restricted PATH that may not include user-installed tools even when the terminal can find them.
  if (isWindows) {
    try {
      const psCmd = [
        '$u=[System.Environment]::GetEnvironmentVariable("Path","User")',
        '$m=[System.Environment]::GetEnvironmentVariable("Path","Machine")',
        '$env:PATH="$u;$m"',
        '(Get-Command copilot -ErrorAction SilentlyContinue).Source',
      ].join(';');
      const { stdout: psOut } = await execAsync(
        `powershell -NoProfile -NonInteractive -Command "${psCmd}"`,
        { timeout: 8000 }
      );
      const psPath = psOut.trim().split(/\r?\n/)[0];
      if (psPath && existsSync(psPath)) {
        log.info('Found Copilot CLI via PowerShell:', psPath);
        return { path: psPath, foundBy: 'PATH' };
      }
    } catch {
      log.error('PowerShell Copilot CLI lookup failed');
    }
  }

  // Final fallback: PATH lookup with inherited process env
  const pathCommand = isWindows ? 'where copilot' : 'which copilot';
  try {
    const { stdout } = await execAsync(pathCommand, { env: { ...process.env } });
    const path = stdout.trim().split(/\r?\n/)[0];
    if (path && existsSync(path)) {
      log.info('Found Copilot CLI via PATH:', path);
      return { path, foundBy: 'PATH' };
    }
  } catch {
    log.error('Copilot CLI not found in PATH');
  }

  return null;
}

function getCopilotCliEnvironment(): Record<string, string> {
  if (process.platform === 'win32') {
    const npmGlobal = process.env.APPDATA ? `${process.env.APPDATA}\\npm` : '';
    const parentPath = process.env.PATH || process.env.Path || '';
    const systemPath = 'C:\\Windows\\System32;C:\\Windows;C:\\Windows\\System32\\WindowsPowerShell\\v1.0';
    const pathParts = [npmGlobal, parentPath, systemPath].filter(Boolean);
    return {
      Path: pathParts.join(';'),
      SystemRoot: 'C:\\Windows',
      ComSpec: 'C:\\Windows\\System32\\cmd.exe',
      ...(process.env.APPDATA ? { APPDATA: process.env.APPDATA } : {}),
      ...(process.env.LOCALAPPDATA ? { LOCALAPPDATA: process.env.LOCALAPPDATA } : {}),
    };
  }

  return {
    PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
  };
}

export interface NodeCliLauncherOptions {
  /** The current runtime settings (read at every prepare). */
  runtimeSettings(): RuntimeSettings;
  /** The current "Log level"; the CLI takes it only when it starts. */
  logLevel(): LogLevel;
  /** The runtime-connection Log. */
  log: Log;
}

export class NodeCliLauncher implements CliLauncher {
  constructor(private readonly options: NodeCliLauncherOptions) {}

  async prepare(): Promise<LaunchPlan> {
    const log = this.options.log;
    log.debug('Attempting to locate GitHub Copilot CLI...');

    const runtime = this.options.runtimeSettings();
    const override = runtime.cliPathOverride ? runtime.cliPath.trim() : '';
    const found: FoundCli | null = override
      ? { path: override, foundBy: 'override' }
      : await getCopilotCliPath(log);

    if (!found) {
      log.error(CLI_NOT_FOUND_MESSAGE);
      return { kind: 'missing', reason: CLI_NOT_FOUND_MESSAGE };
    }

    // The CLI and its sessions run in an empty, plugin-owned directory outside
    // the vault, never in Obsidian's own working directory (ADR 0009).
    const workingDirectory = getWorkspaceDirectory({
      platform: process.platform,
      env: process.env,
      homedir: homedir(),
    });
    try {
      mkdirSync(workingDirectory, { recursive: true });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const message = `Copilot could not create its working directory ${workingDirectory}: ${reason}`;
      log.error(message);
      return { kind: 'unusable', reason: message, cliPath: found.path };
    }

    log.info('Initializing Copilot SDK client with path:', found.path);
    return {
      kind: 'launch',
      foundBy: found.foundBy,
      launch: {
        cliPath: found.path,
        env: getCopilotCliEnvironment(),
        workingDirectory,
        logLevel: cliLogLevel(this.options.logLevel()),
      },
    };
  }
}
