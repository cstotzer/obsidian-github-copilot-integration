// The environment the Copilot CLI gets (runtime-connection; ADR 0017; design.md
// of cli-environment-and-discovery, Decisions 2 and 6). Pure functions: the
// adapters read the sources (login shell, registry, process), core merges them.

export type Environment = Record<string, string>;

/** The plugin's marker while it reads the login shell; rc files can test it. Never passed to the CLI. */
export const RESOLVING_MARKER = 'COPILOT_AGENTS_RESOLVING_ENVIRONMENT';

/** Set for the login shell only, so common rc-file plugins don't update, attach tmux or do slow work. */
export const GUARD_VARIABLES: Readonly<Record<string, string>> = {
  DISABLE_AUTO_UPDATE: 'true',
  ZSH_TMUX_AUTOSTARTED: 'true',
  ZSH_TMUX_AUTOSTART: 'false',
  [RESOLVING_MARKER]: '1',
};

/** Obsidian's own Electron, Chromium and Node controls, and the marker (design.md, Decision 2). */
export const DENYLIST: { readonly prefixes: readonly string[]; readonly names: readonly string[] } = {
  prefixes: ['ELECTRON_', 'CHROME_'],
  names: [
    'NODE_OPTIONS',
    'NODE_DEBUG',
    'NODE_CHANNEL_FD',
    'NODE_CHANNEL_SERIALIZATION_MODE',
    'NODE_UNIQUE_ID',
    RESOLVING_MARKER,
  ],
};

const isWin = (platform: string) => platform === 'win32';

/** True when `name` is on the denylist (case-insensitive on win32). */
export function isDenied(name: string, platform: string): boolean {
  const key = isWin(platform) ? name.toUpperCase() : name;
  return DENYLIST.prefixes.some((prefix) => key.startsWith(prefix)) || DENYLIST.names.includes(key);
}

export function applyDenylist(env: Environment, platform: string): Environment {
  const out: Environment = {};
  for (const [key, value] of Object.entries(env)) {
    if (!isDenied(key, platform)) out[key] = value;
  }
  return out;
}

/** Drops a guard the plugin set for the shell, unless `processEnv` already had that value. */
export function stripGuards(env: Environment, processEnv: Environment, platform: string): Environment {
  const out: Environment = {};
  for (const [key, value] of Object.entries(env)) {
    const guardKey = Object.keys(GUARD_VARIABLES).find((g) => sameName(g, key, platform));
    if (guardKey !== undefined && value === GUARD_VARIABLES[guardKey] && envGet(processEnv, key, platform) !== value) continue;
    out[key] = value;
  }
  return out;
}

function sameName(a: string, b: string, platform: string): boolean {
  return isWin(platform) ? a.toUpperCase() === b.toUpperCase() : a === b;
}

/** The key of `name` in `env` (its spelling), or undefined. Case-insensitive on win32. */
export function envKey(env: Environment, name: string, platform: string): string | undefined {
  if (!isWin(platform)) return Object.prototype.hasOwnProperty.call(env, name) ? name : undefined;
  return Object.keys(env).find((key) => key.toUpperCase() === name.toUpperCase());
}

export function envGet(env: Environment, name: string, platform: string): string | undefined {
  const key = envKey(env, name, platform);
  return key === undefined ? undefined : env[key];
}

/** The PATH variable's key: `PATH` on POSIX; on win32 the existing spelling, else `Path`. */
export function pathKey(env: Environment, platform: string): string {
  if (!isWin(platform)) return 'PATH';
  return envKey(env, 'PATH', platform) ?? 'Path';
}

export const pathDelimiter = (platform: string) => (isWin(platform) ? ';' : ':');

/** The non-empty PATH entries of `env`, in order. */
export function pathEntries(env: Environment, platform: string): string[] {
  const value = envGet(env, 'PATH', platform) ?? '';
  return value.split(pathDelimiter(platform)).filter((entry) => entry !== '');
}

function samePath(a: string, b: string, platform: string): boolean {
  if (!isWin(platform)) return a === b;
  const norm = (p: string) => p.replace(/\\+$/, '').toLowerCase();
  return norm(a) === norm(b);
}

/** `folders` first on PATH (deduplicated), followed by the existing entries not among them. */
export function prependPath(env: Environment, folders: readonly string[], platform: string): Environment {
  const first: string[] = [];
  for (const folder of folders) {
    if (folder !== '' && !first.some((f) => samePath(f, folder, platform))) first.push(folder);
  }
  const rest = pathEntries(env, platform).filter((entry) => !first.some((f) => samePath(f, entry, platform)));
  const key = pathKey(env, platform);
  return { ...env, [key]: [...first, ...rest].join(pathDelimiter(platform)) };
}

/** `~/…` and `~` with the home folder. */
export function expandHome(path: string, home: string, platform: string): string {
  if (path === '~') return home;
  const sep = isWin(platform) ? /^~[\\/]/ : /^~\//;
  return sep.test(path) ? `${home}${path.slice(1)}` : path;
}

export interface MergeInput {
  platform: string;
  /** The source's variables: the login shell's, the registry-patched process environment, or the fallback. */
  base: Environment;
  /** Obsidian's process environment, to tell a guard the plugin set from one the user had. */
  processEnv: Environment;
  /** "Extra PATH entries", in order. */
  extraPath: readonly string[];
  /** "Environment variables", in order; applied last. */
  userVars: readonly (readonly [string, string])[];
  home: string;
}

/** The CLI's environment (design.md, Decision 2). Keys keep their first spelling. */
export function mergeEnvironment(input: MergeInput): Environment {
  const { platform } = input;
  let env = stripGuards(applyDenylist(input.base, platform), input.processEnv, platform);
  if (input.extraPath.length > 0) {
    env = prependPath(env, input.extraPath.map((p) => expandHome(p, input.home, platform)), platform);
  }
  for (const [name, value] of input.userVars) {
    const key = envKey(env, name, platform) ?? name;
    env = { ...env, [key]: value };
  }
  return env;
}

export interface ParsedVariables {
  vars: [string, string][];
  /** Lines that were not used, by 1-based number, with why. */
  ignored: { line: number; reason: string }[];
}

/** "Environment variables": `KEY=value` lines; `#` comments and blank lines skipped (design.md, Decision 6). */
export function parseEnvironmentLines(text: string, platform: string): ParsedVariables {
  const name = isWin(platform) ? /^[A-Za-z_][A-Za-z0-9_().]*$/ : /^[A-Za-z_][A-Za-z0-9_]*$/;
  const result: ParsedVariables = { vars: [], ignored: [] };
  text.split(/\r?\n/).forEach((line, index) => {
    if (line.trim() === '' || line.trimStart().startsWith('#')) return;
    const eq = line.indexOf('=');
    if (eq < 0) {
      result.ignored.push({ line: index + 1, reason: "no '='" });
      return;
    }
    const key = line.slice(0, eq);
    if (!name.test(key)) {
      result.ignored.push({ line: index + 1, reason: `invalid name "${key}"` });
      return;
    }
    result.vars.push([key, line.slice(eq + 1)]);
  });
  return result;
}

/** "Extra PATH entries": one folder per line, trimmed. */
export function parsePathEntries(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
}

/** The variable names for the log; values are never logged. */
export function logNames(env: Environment): string[] {
  return Object.keys(env).sort();
}
