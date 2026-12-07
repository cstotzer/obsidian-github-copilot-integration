import * as path from 'path';

// Sessions run in an empty, plugin-owned directory (ADR 0009). Tool permissions
// moved to src/core/permissions/ and src/adapters/sdk/permissions.ts (ADR 0021).

export interface WorkspaceDirectoryInput {
  /** The plugin id from manifest.json; names the folder in ADR 0009's paths. */
  pluginId: string;
  platform: string;
  env: Record<string, string | undefined>;
  homedir: string;
}

/** Absolute path of the plugin-owned working directory for the CLI and its sessions. */
export function getWorkspaceDirectory({ pluginId, platform, env, homedir }: WorkspaceDirectoryInput): string {
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.win32.join(homedir, 'AppData', 'Local');
    return path.win32.join(localAppData, pluginId, 'workspace');
  }

  if (platform === 'darwin') {
    return path.posix.join(homedir, 'Library', 'Application Support', pluginId, 'workspace');
  }

  const stateHome = env.XDG_STATE_HOME && path.posix.isAbsolute(env.XDG_STATE_HOME)
    ? env.XDG_STATE_HOME
    : path.posix.join(homedir, '.local', 'state');
  return path.posix.join(stateHome, pluginId, 'workspace');
}
