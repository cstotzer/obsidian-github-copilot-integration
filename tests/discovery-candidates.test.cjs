// Discovery candidates in core, per OS (runtime-connection "The plugin finds
// the Copilot CLI", "Sandboxed Obsidian is named when no CLI is found";
// design.md of cli-environment-and-discovery, Decisions 5, 7 and 10).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const {
  discoveryCandidates, knownInstallFolders, npmPrefix, parseNpmrcPrefix, sandboxFrom, notFoundReason,
  CLI_NOT_FOUND_MESSAGE, SANDBOX_UNSUPPORTED,
} = loadSource('core/runtime/discovery.ts');

const paths = (list) => list.map((c) => c.path);

test('macOS: the resolved PATH first, then /opt/homebrew/bin, /usr/local/bin and ~/.local/bin', () => {
  const list = discoveryCandidates({ platform: 'darwin', env: { PATH: '/Users/me/.volta/bin:/usr/bin' }, home: '/Users/me', npmPrefix: null });
  assert.deepEqual(paths(list), [
    '/Users/me/.volta/bin/copilot', '/usr/bin/copilot',
    '/opt/homebrew/bin/copilot', '/usr/local/bin/copilot', '/Users/me/.local/bin/copilot',
  ]);
  assert.deepEqual(list.map((c) => c.foundBy), ['PATH', 'PATH', 'known location', 'known location', 'known location']);
});

test('PATH entries already among the known folders appear once, as PATH', () => {
  const list = discoveryCandidates({ platform: 'darwin', env: { PATH: '/opt/homebrew/bin/:/usr/bin' }, home: '/Users/me', npmPrefix: null });
  assert.deepEqual(list.slice(0, 2), [
    { path: '/opt/homebrew/bin/copilot', foundBy: 'PATH' },
    { path: '/usr/bin/copilot', foundBy: 'PATH' },
  ]);
  assert.equal(paths(list).filter((p) => p === '/opt/homebrew/bin/copilot').length, 1);
});

test('Linux: ~/.local/bin, /usr/local/bin, Linuxbrew (system and user) and /usr/bin', () => {
  assert.deepEqual(knownInstallFolders({ platform: 'linux', env: {}, home: '/home/me', npmPrefix: null }), [
    '/home/me/.local/bin', '/usr/local/bin', '/home/linuxbrew/.linuxbrew/bin', '/home/me/.linuxbrew/bin', '/usr/bin',
  ]);
  assert.deepEqual(paths(discoveryCandidates({ platform: 'linux', env: {}, home: '/home/me', npmPrefix: null })), [
    '/home/me/.local/bin/copilot', '/usr/local/bin/copilot', '/home/linuxbrew/.linuxbrew/bin/copilot', '/home/me/.linuxbrew/bin/copilot', '/usr/bin/copilot',
  ]);
});

const winEnv = {
  Path: 'C:\\Windows\\system32;C:\\Users\\me\\AppData\\Local\\GitHubCopilotCLI\\',
  PATHEXT: '.COM;.EXE;.BAT;.CMD;.PS1',
  LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local',
  APPDATA: 'C:\\Users\\me\\AppData\\Roaming',
  USERPROFILE: 'C:\\Users\\me',
};

test('Windows: PATHEXT order per directory, no .ps1 and no extensionless candidate, then the known files', () => {
  const list = discoveryCandidates({ platform: 'win32', env: winEnv, home: 'C:\\Users\\me', npmPrefix: 'C:\\Users\\me\\AppData\\Roaming\\npm' });
  assert.deepEqual(paths(list), [
    'C:\\Windows\\system32\\copilot.com', 'C:\\Windows\\system32\\copilot.exe', 'C:\\Windows\\system32\\copilot.bat', 'C:\\Windows\\system32\\copilot.cmd',
    'C:\\Users\\me\\AppData\\Local\\GitHubCopilotCLI\\copilot.com', 'C:\\Users\\me\\AppData\\Local\\GitHubCopilotCLI\\copilot.exe',
    'C:\\Users\\me\\AppData\\Local\\GitHubCopilotCLI\\copilot.bat', 'C:\\Users\\me\\AppData\\Local\\GitHubCopilotCLI\\copilot.cmd',
    // known locations; GitHubCopilotCLI\copilot.exe is already a PATH candidate
    'C:\\Users\\me\\AppData\\Local\\Microsoft\\WinGet\\Links\\copilot.exe',
    'C:\\Users\\me\\AppData\\Roaming\\npm\\copilot.cmd',
    'C:\\Users\\me\\scoop\\shims\\copilot.exe',
  ]);
  assert.ok(!paths(list).some((p) => /\.ps1$|\\copilot$/i.test(p)));
});

test('Windows: PATHEXT defaults to .COM;.EXE;.BAT;.CMD and the PATH key is found case-insensitively', () => {
  const list = discoveryCandidates({ platform: 'win32', env: { PATH: 'C:\\bin' }, home: 'C:\\Users\\me', npmPrefix: null });
  // Without USERPROFILE, scoop's folder is under the home folder.
  assert.deepEqual(paths(list), ['C:\\bin\\copilot.com', 'C:\\bin\\copilot.exe', 'C:\\bin\\copilot.bat', 'C:\\bin\\copilot.cmd', 'C:\\Users\\me\\scoop\\shims\\copilot.exe']);
});

test('Windows known folders: WinGet GitHubCopilotCLI first, then WinGet Links, the npm prefix and scoop', () => {
  assert.deepEqual(knownInstallFolders({ platform: 'win32', env: winEnv, home: 'C:\\Users\\me', npmPrefix: 'C:\\npm\\prefix' }), [
    'C:\\Users\\me\\AppData\\Local\\GitHubCopilotCLI',
    'C:\\Users\\me\\AppData\\Local\\Microsoft\\WinGet\\Links',
    'C:\\npm\\prefix',
    'C:\\Users\\me\\scoop\\shims',
  ]);
});

test('npm prefix on Windows: npm_config_prefix, then prefix= in .npmrc, then %APPDATA%\\npm', () => {
  assert.equal(npmPrefix({ platform: 'win32', env: { NPM_CONFIG_PREFIX: 'D:\\npm', APPDATA: 'C:\\A' }, npmrc: 'prefix=E:\\x' }), 'D:\\npm');
  assert.equal(npmPrefix({ platform: 'win32', env: { APPDATA: 'C:\\A' }, npmrc: '; comment\nregistry=https://r\nprefix = "C:\\npm\\prefix"\n' }), 'C:\\npm\\prefix');
  assert.equal(npmPrefix({ platform: 'win32', env: { APPDATA: 'C:\\A' }, npmrc: null }), 'C:\\A\\npm');
  assert.equal(npmPrefix({ platform: 'win32', env: {}, npmrc: null }), null);
  assert.equal(npmPrefix({ platform: 'darwin', env: { npm_config_prefix: '/x' }, npmrc: null }), null);
  assert.equal(parseNpmrcPrefix('prefix=C:\\p\r\n'), 'C:\\p');
  assert.equal(parseNpmrcPrefix('registry=x'), null);
});

test('sandbox: Flatpak by FLATPAK_ID or /.flatpak-info, Snap by SNAP or SNAP_NAME, Linux only', () => {
  assert.equal(sandboxFrom({ platform: 'linux', env: { FLATPAK_ID: 'md.obsidian.Obsidian' }, flatpakInfoExists: false }), 'flatpak');
  assert.equal(sandboxFrom({ platform: 'linux', env: {}, flatpakInfoExists: true }), 'flatpak');
  assert.equal(sandboxFrom({ platform: 'linux', env: { SNAP: '/snap/obsidian/1' }, flatpakInfoExists: false }), 'snap');
  assert.equal(sandboxFrom({ platform: 'linux', env: { SNAP_NAME: 'obsidian' }, flatpakInfoExists: false }), 'snap');
  assert.equal(sandboxFrom({ platform: 'linux', env: {}, flatpakInfoExists: false }), null);
  assert.equal(sandboxFrom({ platform: 'darwin', env: { SNAP: '/x' }, flatpakInfoExists: true }), null);
});

test('not-found reason: the install hint, plus the sandbox sentence in Flatpak or Snap', () => {
  assert.equal(notFoundReason(null), CLI_NOT_FOUND_MESSAGE);
  assert.equal(notFoundReason('flatpak'), `${CLI_NOT_FOUND_MESSAGE} ${SANDBOX_UNSUPPORTED}`);
  assert.equal(SANDBOX_UNSUPPORTED, 'Copilot Agents does not support sandboxed Obsidian installs (Flatpak, Snap) in this version.');
});

test('Windows: only the PATHEXT extensions the plugin can start, in PATHEXT order (the Windows run\'s PATHEXT)', () => {
  const env = { Path: 'C:\\bin', PATHEXT: '.COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC' };
  const list = discoveryCandidates({ platform: 'win32', env, home: 'C:\\Users\\me', npmPrefix: null });
  assert.deepEqual(paths(list).filter((p) => p.startsWith('C:\\bin\\')), ['C:\\bin\\copilot.com', 'C:\\bin\\copilot.exe', 'C:\\bin\\copilot.bat', 'C:\\bin\\copilot.cmd']);
  const reordered = discoveryCandidates({ platform: 'win32', env: { Path: 'C:\\bin', PATHEXT: '.CMD;.JS;.EXE' }, home: 'C:\\Users\\me', npmPrefix: null });
  assert.deepEqual(paths(reordered).filter((p) => p.startsWith('C:\\bin\\')), ['C:\\bin\\copilot.cmd', 'C:\\bin\\copilot.exe']);
});

// ── runtime-health-checks: WinGet's portable package folder (Decision 9) ──

const { pickWingetPackage, WINGET_PACKAGE_PREFIX } = loadSource('core/runtime/discovery.ts');

test('pickWingetPackage: the newest GitHub.Copilot_ folder; files and other names ignored', () => {
  assert.equal(WINGET_PACKAGE_PREFIX, 'GitHub.Copilot_');
  assert.deepEqual(pickWingetPackage([]), { chosen: null, others: [] });
  const one = [{ name: 'GitHub.Copilot_Microsoft.Winget.Source_8wekyb3d8bbwe', mtimeMs: 5, isDirectory: true }];
  assert.deepEqual(pickWingetPackage(one), { chosen: 'GitHub.Copilot_Microsoft.Winget.Source_8wekyb3d8bbwe', others: [] });
  const many = [
    { name: 'GitHub.Copilot_a', mtimeMs: 10, isDirectory: true },
    { name: 'GitHub.Copilot_b', mtimeMs: 30, isDirectory: true },
    { name: 'GitHub.Copilot_c', mtimeMs: 20, isDirectory: true },
    { name: 'GitHub.Copilot_file', mtimeMs: 99, isDirectory: false },
    { name: 'Microsoft.PowerToys_x', mtimeMs: 50, isDirectory: true },
  ];
  assert.deepEqual(pickWingetPackage(many), { chosen: 'GitHub.Copilot_b', others: ['GitHub.Copilot_c', 'GitHub.Copilot_a'] });
});

test('Windows: the WinGet package copilot.exe comes right after GitHubCopilotCLI among the known locations', () => {
  const list = discoveryCandidates({ platform: 'win32', env: { Path: 'C:\\bin', LOCALAPPDATA: 'C:\\L', USERPROFILE: 'C:\\U' }, home: 'C:\\U', npmPrefix: null, wingetPackage: 'GitHub.Copilot_x' });
  const known = list.filter((c) => c.foundBy === 'known location').map((c) => c.path);
  assert.deepEqual(known.slice(0, 3), [
    'C:\\L\\GitHubCopilotCLI\\copilot.exe',
    'C:\\L\\Microsoft\\WinGet\\Packages\\GitHub.Copilot_x\\copilot.exe',
    'C:\\L\\Microsoft\\WinGet\\Links\\copilot.exe',
  ]);
  const without = discoveryCandidates({ platform: 'win32', env: { LOCALAPPDATA: 'C:\\L' }, home: 'C:\\U', npmPrefix: null });
  assert.ok(!without.some((c) => c.path.includes('Packages')));
});
