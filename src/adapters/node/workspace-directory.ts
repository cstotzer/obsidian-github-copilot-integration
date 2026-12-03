import * as path from 'path';

// Sessions run in an empty, plugin-owned directory (ADR 0009). Tool permissions
// moved to src/core/permissions/ and src/adapters/sdk/permissions.ts (ADR 0021).

/** Plugin id from manifest.json; fixes the folder name in ADR 0009's paths. */
export const PLUGIN_ID = 'copilot-agents';

export interface WorkspaceDirectoryInput {
  platform: string;
  env: Record<string, string | undefined>;
  homedir: string;
}

/** Absolute path of the plugin-owned working directory for the CLI and its sessions. */
export function getWorkspaceDirectory({ platform, env, homedir }: WorkspaceDirectoryInput): string {
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.win32.join(homedir, 'AppData', 'Local');
    return path.win32.join(localAppData, PLUGIN_ID, 'workspace');
  }

  if (platform === 'darwin') {
    return path.posix.join(homedir, 'Library', 'Application Support', PLUGIN_ID, 'workspace');
  }

  const stateHome = env.XDG_STATE_HOME && path.posix.isAbsolute(env.XDG_STATE_HOME)
    ? env.XDG_STATE_HOME
    : path.posix.join(homedir, '.local', 'state');
  return path.posix.join(stateHome, PLUGIN_ID, 'workspace');
}
