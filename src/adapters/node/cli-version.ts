// The Copilot CLI's own `--version` (runtime-connection; design.md of
// runtime-health-checks, Decision 5). Used only after a start failed with a
// protocol mismatch, so the message can name the version found.

import { execFile as nodeExecFile } from 'child_process';
import { promisify } from 'util';
import type { Log } from '../../core/diagnostics/logger';
import type { CliLaunch } from '../../core/ports/copilot-runtime';
// The one cmd.exe quoting (ported from cross-spawn 7.1.1); build.js injects the same function into the SDK.
import { quoteCmdLine } from '../../../build-patches/windows-cmd-line.cjs';

export const VERSION_PROBE_TIMEOUT_MS = 5000;

type ExecFile = (
  file: string,
  args: string[],
  options: { env: Record<string, string>; timeout: number; windowsHide: boolean; windowsVerbatimArguments?: boolean },
) => Promise<{ stdout: string; stderr: string }>;

/** The version in `copilot --version` output ("GitHub Copilot CLI 1.0.117."), or null. */
export function parseCliVersion(output: string): string | null {
  const match = /(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)/.exec(output);
  return match ? match[1] : null;
}

/**
 * The probe's arguments. Without `--no-auto-update` the CLI's native binary hands
 * off to the newest version cached in `~/.copilot/pkg` and reports that one, not the
 * version the plugin starts (it always passes `--no-auto-update`). Measured on macOS
 * on 2026-11-30: `@github/copilot@1.0.100` reports 1.0.117 without the flag, 1.0.100 with it.
 */
export const VERSION_PROBE_ARGS = ['--no-auto-update', '--version'];

/** Runs `<cliPath> --no-auto-update --version` with the launch environment; null on any failure. */
export async function probeCliVersion(
  launch: CliLaunch,
  deps: { log: Log; platform?: string; execFile?: ExecFile },
): Promise<string | null> {
  const platform = deps.platform ?? process.platform;
  const execFile = deps.execFile ?? (promisify(nodeExecFile) as unknown as ExecFile);
  const options = { env: launch.env, timeout: VERSION_PROBE_TIMEOUT_MS, windowsHide: true };
  try {
    let result: { stdout: string };
    if (platform === 'win32' && /\.(cmd|bat)$/i.test(launch.cliPath)) {
      // As the build.js shim patch does: the same quoting, run verbatim through cmd.exe.
      const line = quoteCmdLine(launch.cliPath, VERSION_PROBE_ARGS);
      const shell = launch.env.ComSpec ?? launch.env.COMSPEC ?? 'C:\\Windows\\System32\\cmd.exe';
      result = await execFile(shell, ['/d', '/e:on', '/v:off', '/s', '/c', line], { ...options, windowsVerbatimArguments: true });
    } else {
      result = await execFile(launch.cliPath, VERSION_PROBE_ARGS, options);
    }
    const first = result.stdout.split(/\r?\n/)[0]?.trim() ?? '';
    deps.log.debug(`Copilot CLI --version: ${first}`);
    return parseCliVersion(result.stdout);
  } catch (error) {
    deps.log.debug(`Copilot CLI --version failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}
