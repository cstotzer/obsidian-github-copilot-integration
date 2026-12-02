// The Copilot CLI version policy (runtime-connection; design.md of
// runtime-health-checks, Decisions 5 and 6): version comparison, the install
// kind read from the CLI path, and the update hint. Pure.

/** Compares `major.minor.patch[-pre]` versions: -1, 0 or 1; null when either can't be parsed. */
export function compareVersions(a: string, b: string): -1 | 0 | 1 | null {
  const pa = parse(a);
  const pb = parse(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) {
    if (pa.core[i] !== pb.core[i]) return pa.core[i] < pb.core[i] ? -1 : 1;
  }
  // A pre-release sorts below its release.
  if (pa.pre.length === 0 || pb.pre.length === 0) {
    if (pa.pre.length === pb.pre.length) return 0;
    return pa.pre.length === 0 ? 1 : -1;
  }
  for (let i = 0; i < Math.max(pa.pre.length, pb.pre.length); i++) {
    const x = pa.pre[i];
    const y = pb.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny) return Number(x) < Number(y) ? -1 : 1;
    if (nx !== ny) return nx ? -1 : 1; // numeric identifiers sort below text ones
    return x < y ? -1 : 1;
  }
  return 0;
}

function parse(version: string): { core: number[]; pre: string[] } | null {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(version.trim());
  if (!match) return null;
  return { core: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4] ? match[4].split('.') : [] };
}

export type InstallKind = 'npm' | 'homebrew' | 'winget' | 'other';

/** How the CLI was installed, read from its path (foundBy says where it was found, not how). */
export function installKind(cliPath: string, platform: string): InstallKind {
  const path = platform === 'win32' ? cliPath.replace(/\//g, '\\').toLowerCase() : cliPath;
  if (platform === 'win32') {
    if (path.includes('\\microsoft\\winget\\') || path.includes('\\githubcopilotcli\\')) return 'winget';
    if (path.includes('\\node_modules\\@github\\copilot') || /\\npm\\copilot\.(cmd|bat|ps1)$/.test(path)) return 'npm';
    return 'other';
  }
  if (path.includes('/Cellar/copilot-cli/') || path.includes('/Caskroom/copilot-cli/')) return 'homebrew';
  if (path.includes('/node_modules/@github/copilot')) return 'npm';
  return 'other';
}

export const UPDATE_COMMANDS: Readonly<Record<Exclude<InstallKind, 'other'>, string>> = {
  npm: 'npm install -g @github/copilot',
  homebrew: 'brew upgrade copilot-cli',
  winget: 'winget upgrade GitHub.Copilot',
};

export const INSTALL_DOCS_URL = 'https://docs.github.com/copilot/how-tos/set-up/install-copilot-cli';

/** The sentence that says how to update the CLI. */
export function updateHint(kind: InstallKind): string {
  return kind === 'other' ? `Update it as described in ${INSTALL_DOCS_URL}` : `Update it with: ${UPDATE_COMMANDS[kind]}`;
}
