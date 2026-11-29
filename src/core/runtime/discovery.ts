// Where the plugin looks for the Copilot CLI, per OS (runtime-connection "The
// plugin finds the Copilot CLI"; design.md of cli-environment-and-discovery,
// Decisions 5, 7, 8 and 10). Pure: the adapter checks the files.

import { envGet, pathEntries, type Environment } from './environment';

export const CLI_NOT_FOUND_MESSAGE =
  'GitHub Copilot CLI not found. Please install it using winget, npm, or your package manager.';

export const SANDBOX_UNSUPPORTED =
  'Copilot Agents does not support sandboxed Obsidian installs (Flatpak, Snap) in this version.';

export type Sandbox = 'flatpak' | 'snap';

export interface Candidate {
  path: string;
  foundBy: 'PATH' | 'known location';
}

export interface DiscoveryInput {
  platform: string;
  /** The resolved environment the CLI will get (its PATH and PATHEXT). */
  env: Environment;
  home: string;
  /** npm's global prefix on Windows (npmPrefix()); null elsewhere. */
  npmPrefix: string | null;
  /** The chosen WinGet package folder name on Windows (pickWingetPackage()), if any. */
  wingetPackage?: string | null;
}

const isWin = (platform: string) => platform === 'win32';
const sepOf = (platform: string) => (isWin(platform) ? '\\' : '/');

/** Joins path parts with the platform's separator, without doubling it. */
export function joinPath(platform: string, ...parts: string[]): string {
  const sep = sepOf(platform);
  const trailing = isWin(platform) ? /[\\/]+$/ : /\/+$/;
  return parts.map((part, i) => (i < parts.length - 1 ? part.replace(trailing, '') : part)).join(sep);
}

export function dirnameOf(platform: string, path: string): string {
  const index = isWin(platform) ? Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/')) : path.lastIndexOf('/');
  return index <= 0 ? (index === 0 ? path.slice(0, 1) : '.') : path.slice(0, index);
}

function samePath(a: string, b: string, platform: string): boolean {
  return isWin(platform) ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** The install folders per OS (design.md, Decision 5); also prepended to PATH in the fallback environment. */
export function knownInstallFolders(input: DiscoveryInput): string[] {
  const { platform, env, home } = input;
  if (platform === 'darwin') return ['/opt/homebrew/bin', '/usr/local/bin', joinPath(platform, home, '.local/bin')];
  if (isWin(platform)) {
    const local = envGet(env, 'LOCALAPPDATA', platform);
    const profile = envGet(env, 'USERPROFILE', platform) ?? home;
    return [
      local ? joinPath(platform, local, 'GitHubCopilotCLI') : '',
      local ? joinPath(platform, local, 'Microsoft\\WinGet\\Links') : '',
      input.npmPrefix ?? '',
      profile ? joinPath(platform, profile, 'scoop\\shims') : '',
    ].filter((folder) => folder !== '');
  }
  return [
    joinPath(platform, home, '.local/bin'),
    '/usr/local/bin',
    '/home/linuxbrew/.linuxbrew/bin',
    joinPath(platform, home, '.linuxbrew/bin'),
    '/usr/bin',
  ];
}

/** The CLI file in each known folder: `copilot` on POSIX; the file each Windows installer puts there. */
function knownFiles(input: DiscoveryInput): string[] {
  const { platform } = input;
  if (!isWin(platform)) return knownInstallFolders(input).map((folder) => joinPath(platform, folder, 'copilot'));
  const local = envGet(input.env, 'LOCALAPPDATA', platform);
  const profile = envGet(input.env, 'USERPROFILE', platform) ?? input.home;
  return [
    local ? joinPath(platform, local, 'GitHubCopilotCLI', 'copilot.exe') : '',
    local && input.wingetPackage ? joinPath(platform, local, WINGET_PACKAGES_FOLDER, input.wingetPackage, 'copilot.exe') : '',
    local ? joinPath(platform, local, 'Microsoft\\WinGet\\Links', 'copilot.exe') : '',
    input.npmPrefix ? joinPath(platform, input.npmPrefix, 'copilot.cmd') : '',
    profile ? joinPath(platform, profile, 'scoop\\shims', 'copilot.exe') : '',
  ].filter((file) => file !== '');
}

const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD';

/** WinGet's portable package folders, under %LOCALAPPDATA% (runtime-health-checks, Decision 9). */
export const WINGET_PACKAGES_FOLDER = 'Microsoft\\WinGet\\Packages';
export const WINGET_PACKAGE_PREFIX = 'GitHub.Copilot_';

/** The newest GitHub.Copilot_ package folder; the others, newest first, for the log. */
export function pickWingetPackage(entries: readonly { name: string; mtimeMs: number; isDirectory: boolean }[]): { chosen: string | null; others: string[] } {
  const matching = entries
    .filter((entry) => entry.isDirectory && entry.name.startsWith(WINGET_PACKAGE_PREFIX))
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .map((entry) => entry.name);
  return { chosen: matching[0] ?? null, others: matching.slice(1) };
}

/** The PATHEXT extensions a CLI candidate may have on Windows (design.md, Decision 7). */
export const STARTABLE_EXTENSIONS: readonly string[] = ['.com', '.exe', '.bat', '.cmd'];

/** Ordered, deduplicated candidates: the resolved PATH, then the known locations (design.md, Decision 7). */
export function discoveryCandidates(input: DiscoveryInput): Candidate[] {
  const { platform, env } = input;
  const list: Candidate[] = [];
  const add = (path: string, foundBy: Candidate['foundBy']) => {
    if (!list.some((c) => samePath(c.path, path, platform))) list.push({ path, foundBy });
  };
  const exts = isWin(platform)
    ? (envGet(env, 'PATHEXT', platform) || DEFAULT_PATHEXT)
      .split(';')
      .map((ext) => ext.trim().toLowerCase())
      // Only what the plugin can start: .com/.exe directly, .bat/.cmd through cmd.exe.
      // .vbs, .js, .msc, .ps1 and the like would be started directly and fail.
      .filter((ext) => STARTABLE_EXTENSIONS.includes(ext))
    : [''];
  for (const dir of pathEntries(env, platform)) {
    for (const ext of exts) add(joinPath(platform, dir, `copilot${ext}`), 'PATH');
  }
  for (const file of knownFiles(input)) add(file, 'known location');
  return list;
}

/** `prefix=` from an .npmrc text, unquoted; null when it has none. */
export function parseNpmrcPrefix(text: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*prefix\s*=\s*(.*?)\s*$/);
    if (match && match[1] !== '') return match[1].replace(/^(["'])(.*)\1$/, '$2');
  }
  return null;
}

/** npm's global prefix on Windows: npm_config_prefix, then the user .npmrc, then %APPDATA%\npm. */
export function npmPrefix(input: { platform: string; env: Environment; npmrc: string | null }): string | null {
  const { platform, env } = input;
  if (!isWin(platform)) return null;
  const fromEnv = envGet(env, 'npm_config_prefix', platform);
  if (fromEnv) return fromEnv;
  const fromRc = input.npmrc ? parseNpmrcPrefix(input.npmrc) : null;
  if (fromRc) return fromRc;
  const appData = envGet(env, 'APPDATA', platform);
  return appData ? joinPath(platform, appData, 'npm') : null;
}

export type HitKind =
  | { kind: 'loader'; packageDir: string }
  | { kind: 'shim'; packageDir: string }
  | { kind: 'native' };

/**
 * What a found or configured file is (design.md, Decision 8). `real` is its
 * resolved path (symlinks followed), or null when it could not be read.
 */
export function classifyHit(input: { hit: string; real: string | null; platform: string }): HitKind {
  const { hit, platform } = input;
  const real = input.real ?? hit;
  if (/\.js$/i.test(real)) return { kind: 'loader', packageDir: dirnameOf(platform, real) };
  if (isWin(platform) && /\.(cmd|bat|ps1)$/i.test(hit)) {
    return { kind: 'shim', packageDir: joinPath(platform, dirnameOf(platform, hit), 'node_modules\\@github\\copilot') };
  }
  return { kind: 'native' };
}

/** The native binaries of an npm package folder, nested first, then hoisted; linuxmusl before linux. */
export function nativeBinaryCandidates(input: { packageDir: string; platform: string; arch: string; musl: boolean }): string[] {
  const { packageDir, platform, arch } = input;
  const oses = platform === 'darwin' ? ['darwin']
    : isWin(platform) ? ['win32']
      : platform === 'linux' ? (input.musl ? ['linuxmusl', 'linux'] : ['linux'])
        : [];
  const exe = isWin(platform) ? 'copilot.exe' : 'copilot';
  const scope = isWin(platform) ? 'node_modules\\@github' : 'node_modules/@github';
  const nested = oses.map((os) => joinPath(platform, packageDir, scope, `copilot-${os}-${arch}`, exe));
  const hoisted = oses.map((os) => joinPath(platform, dirnameOf(platform, packageDir), `copilot-${os}-${arch}`, exe));
  return [...nested, ...hoisted];
}

/** Flatpak or Snap Obsidian on Linux (design.md, Decision 10). */
export function sandboxFrom(input: { platform: string; env: Environment; flatpakInfoExists: boolean }): Sandbox | null {
  if (input.platform !== 'linux') return null;
  if (input.env.FLATPAK_ID || input.flatpakInfoExists) return 'flatpak';
  if (input.env.SNAP || input.env.SNAP_NAME) return 'snap';
  return null;
}

/** The not-found reason (notice, Status and log). */
export function notFoundReason(sandbox: Sandbox | null): string {
  return sandbox ? `${CLI_NOT_FOUND_MESSAGE} ${SANDBOX_UNSUPPORTED}` : CLI_NOT_FOUND_MESSAGE;
}
