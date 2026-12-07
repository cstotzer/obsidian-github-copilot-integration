// Fakes for NodeCliLauncher's dependencies (cli-environment-and-discovery): a
// FileProbe over a set of files and symlinks, and an EnvironmentSource that
// returns a fixed resolution. Pass `options` to new NodeCliLauncher({...}) or
// as `launcherOptions` to plugin.createRuntime().
//   const deps = fakeLauncherDeps({ files: ['/opt/homebrew/bin/copilot'], env: { PATH: '/opt/homebrew/bin' } });

function fakeProbe({ files = [], notExecutable = [], links = {}, texts = {}, dirs = [], musl = false, listings = {} } = {}) {
  const probe = {
    files: new Set(files),
    checked: [],
    async checkExecutable(path) {
      probe.checked.push(path);
      if (notExecutable.includes(path)) return 'not-executable';
      return probe.files.has(path) ? 'found' : 'missing';
    },
    async realpath(path) {
      if (links[path]) return links[path];
      return probe.files.has(path) ? path : null;
    },
    async readText(path) {
      return texts[path] ?? null;
    },
    async exists(path) {
      return probe.files.has(path) || dirs.includes(path);
    },
    isMusl: () => musl,
    /** `listings`: folder → [{ name, mtimeMs, isDirectory }]. */
    async listDir(path) {
      return listings[path] ?? [];
    },
  };
  return probe;
}

/** An EnvironmentSource that resolves to `resolution` (default: a login shell with `env`). */
function fixedEnvironment(resolution) {
  const source = {
    calls: 0,
    async resolve() {
      source.calls++;
      return typeof resolution === 'function' ? resolution() : resolution;
    },
  };
  return source;
}

function fakeLauncherDeps({
  platform = 'darwin',
  files = [],
  links,
  texts,
  dirs,
  musl,
  notExecutable,
  listings,
  env = { PATH: '/usr/bin:/bin', HOME: '/Users/me' },
  resolution,
  processEnv = { PATH: '/usr/bin:/bin', HOME: '/Users/me' },
  home = '/Users/me',
  arch = 'arm64',
  environmentVariables = () => '',
  ensureDirectory,
  /** The working folder's name; only for a direct `new NodeCliLauncher` (plugin.createRuntime passes manifest.id). */
  pluginId,
  /** CLI config files by path (the CLI-saved approvals, tool-permissions); others are missing. */
  cliFiles = {},
} = {}) {
  const probe = fakeProbe({ files, links, texts, dirs, musl, notExecutable, listings });
  const source = fixedEnvironment(resolution ?? { ok: true, source: platform === 'win32' ? 'windows-registry' : 'login-shell', shell: platform === 'win32' ? undefined : 'zsh', env, durationMs: 42 });
  const sources = [];
  return {
    probe,
    source,
    sources,
    options: {
      ...(pluginId ? { pluginId } : {}),
      platform,
      arch,
      home,
      processEnv,
      probe,
      environmentVariables,
      environmentSource: (kind) => {
        sources.push(kind);
        return source;
      },
      // Never the real ~/.copilot: a file not in cliFiles is missing.
      readTextFile: async (file) => {
        if (file in cliFiles) return cliFiles[file];
        throw Object.assign(new Error(`ENOENT: ${file}`), { code: 'ENOENT' });
      },
      // Default: the launcher's own mkdirSync (tests may stub 'fs').
      ...(ensureDirectory ? { ensureDirectory } : {}),
    },
  };
}

/** A PidFile over `entries` (null: unreadable); records add and remove (runtime-crash-recovery). */
function fakePidFile(entries = []) {
  const pidFile = {
    entries: entries === null ? null : [...entries],
    calls: [],
    async read() {
      pidFile.calls.push(['read']);
      return pidFile.entries === null ? null : [...pidFile.entries];
    },
    async add(record) {
      pidFile.calls.push(['add', record.pid]);
      pidFile.entries = [...(pidFile.entries ?? []), record];
    },
    async remove(pid) {
      pidFile.calls.push(['remove', pid]);
      pidFile.entries = (pidFile.entries ?? []).filter((e) => e.pid !== pid);
    },
  };
  return pidFile;
}

/** A ProcessTable over `processes` (pid → { image, startedAt }; missing → gone, an Error → lookup fails). */
function fakeProcessTable(processes = {}) {
  const table = {
    ended: [],
    looked: [],
    async lookup(pid) {
      table.looked.push(pid);
      const info = processes[pid];
      if (info instanceof Error) throw info;
      return info ?? 'gone';
    },
    async endTree(pid) {
      table.ended.push(pid);
    },
  };
  return table;
}

module.exports = { fakeProbe, fixedEnvironment, fakeLauncherDeps, fakePidFile, fakeProcessTable };
