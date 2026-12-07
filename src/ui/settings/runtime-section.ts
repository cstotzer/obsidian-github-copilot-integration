// Settings tab section of runtime-connection: the runtime status, Reconnect,
// the Copilot CLI path override, the CLI environment settings
// (cli-environment-and-discovery, Decision 6) and the model catalog.

import { Setting, type ButtonComponent, type TextComponent } from 'obsidian';
import { runtimeTabSection } from '../../core/runtime/settings';
import { parseEnvironmentLines } from '../../core/runtime/environment';
import { describeEnvironment, describeRuntimeState, type PendingRestart, type RuntimeState } from '../../core/runtime/state';
import type { CatalogState, SettingsTabSection } from './context';

type ElectronWithWebUtils = { webUtils?: { getPathForFile(file: File): string } };
export type WindowWithRequire = { require?: (id: string) => unknown };

/**
 * The file system path of a file picked in an <input type="file">. Electron 32
 * removed File.path; webUtils.getPathForFile replaces it (Obsidian runs Electron
 * 39). File.path stays as a fallback for older Obsidian versions.
 */
export function getPickedFilePath(file: File, win: WindowWithRequire): string | null {
  try {
    const electron = win.require?.('electron') as ElectronWithWebUtils | undefined;
    const path = electron?.webUtils?.getPathForFile(file);
    if (path) return path;
  } catch {
    // fall back below
  }
  return (file as File & { path?: string }).path || null;
}

/** The description of the path field for the platform Obsidian runs on. */
export function pathDescription(platform: string): string {
  if (platform === 'win32') {
    return 'Full path to copilot.exe or copilot.cmd, for example C:\\Users\\you\\AppData\\Local\\GitHubCopilotCLI\\copilot.exe. '
      + 'Run "where copilot" in a terminal to find it.';
  }
  if (platform === 'darwin') {
    return 'Full path to the copilot file, for example /opt/homebrew/bin/copilot. Run "which copilot" in Terminal to find it. '
      + '/opt is hidden in Finder: in the Browse dialog, press ⌘⇧G and type the folder, for example /opt/homebrew/bin.';
  }
  return 'Full path to the copilot file, for example /home/you/.local/bin/copilot. Run "which copilot" in a terminal to find it.';
}

/** The description of "Model catalog" for a catalog state and the number of models available. */
export function catalogDescription(catalog: CatalogState, available: number): string {
  const models = (n: number) => `${n} ${n === 1 ? 'model' : 'models'}`;
  switch (catalog.state) {
    case 'loading': return 'Loading models…';
    case 'loaded': return `Loaded ${models(catalog.count)}.`;
    case 'failed': return `Could not load models: ${catalog.error}`;
    default: return available > 0
      ? `${models(available)} available.`
      : 'No models loaded. Click Retry after the connection is up.';
  }
}

export const PENDING_RESTART_TEXT =
  'A restart is pending: it runs when the running reply or action ends. Reconnect applies it now and stops running replies.';

/**
 * The description of "Status": the state, its reason or the CLI in use, the
 * environment source, and a pending restart. After a crash, the last CLI stderr
 * lines follow on lines of their own (the description keeps line breaks).
 */
export function statusDescription(state: RuntimeState, pending: PendingRestart | null): string {
  const text = describeRuntimeState(state);
  const parts = [`${text.label} — ${text.detail}`];
  const environment = 'environment' in state ? describeEnvironment(state.environment) : null;
  if (environment) parts.push(`Environment: ${environment}.`);
  if (pending) parts.push(PENDING_RESTART_TEXT);
  const description = parts.join(' ');
  return text.lines ? [description, 'Last error output:', ...text.lines].join('\n') : description;
}

export const LOGIN_SHELL_DESCRIPTION =
  'Start the Copilot CLI with the environment your login shell sets up (PATH, Node version managers, proxies), as in a terminal. '
  + 'Off: Obsidian\'s environment with the known install folders first on PATH.';

export const EXTRA_PATH_DESCRIPTION = 'Folders put first on the CLI\'s PATH, one per line. ~/ is your home folder.';

export const NO_SECRET_STORAGE_NOTE = 'Environment variables need Obsidian 1.11.4 or newer.';

export const VARIABLES_DESCRIPTION =
  'KEY=value per line, applied last. Kept in Obsidian\'s secret storage, not in the plugin\'s data file; values never appear in the log.';

/** The description of "Environment variables", naming the lines that are ignored. */
export function variablesDescription(text: string, platform: string): string {
  const { ignored } = parseEnvironmentLines(text, platform);
  return [VARIABLES_DESCRIPTION, ...ignored.map((i) => `Line ${i.line} ignored: ${i.reason}.`)].join(' ');
}

export const RECONNECT_DESCRIPTION =
  'Restart the Copilot CLI with the current settings. Replies that are still running are stopped.';

export const runtimeSettingsSection: SettingsTabSection = {
  info: runtimeTabSection,
  render(containerEl, context, tab) {
    const runtime = context.store.get('runtime');
    const showWhenOverride = (setting: Setting) => {
      setting.settingEl.style.display = runtime.cliPathOverride ? '' : 'none';
    };

    // "Check again" sits on Status and shows only while signed out; it is then the
    // section's call-to-action, and Reconnect switches to the default style (ADR 0014).
    let checkAgain: ButtonComponent | null = null;
    let reconnectButton: ButtonComponent | null = null;
    let checking = false;
    const showState = (state: RuntimeState) => {
      const signedOut = state.status === 'signed-out';
      if (checkAgain) {
        checkAgain.buttonEl.style.display = signedOut ? '' : 'none';
        if (signedOut) checkAgain.setCta(); else checkAgain.removeCta();
      }
      if (reconnectButton) {
        if (signedOut) reconnectButton.removeCta(); else reconnectButton.setCta();
      }
    };
    const statusSetting = new Setting(containerEl)
      .setName('Status')
      .setDesc(statusDescription(context.runtimeState(), context.pendingRestart()))
      .addButton((button) => {
        checkAgain = button;
        button.setButtonText('Check again').onClick(async () => {
          if (checking) return;
          checking = true;
          button.setButtonText('Checking…').setDisabled(true);
          try {
            await context.checkSignIn();
          } finally {
            checking = false;
            button.setButtonText('Check again').setDisabled(false);
          }
        });
      });
    // The last stderr lines after a crash stay on lines of their own.
    const descStyle = (statusSetting.descEl as { style?: { whiteSpace?: string } } | undefined)?.style;
    if (descStyle) descStyle.whiteSpace = 'pre-line';
    // Updated in place, so a half-typed path keeps its focus.
    tab.onCleanup(context.subscribeRuntime((event) => {
      statusSetting.setDesc(statusDescription(event.current, event.pendingRestart));
      showState(event.current);
    }));

    // Always shown, in every state (F9): it also applies a pending restart at once.
    let reconnecting = false;
    new Setting(containerEl)
      .setName('Reconnect')
      .setDesc(RECONNECT_DESCRIPTION)
      .addButton((button) =>
        (reconnectButton = button)
          .setButtonText('Reconnect')
          .setCta()
          .onClick(async () => {
            if (reconnecting) return;
            reconnecting = true;
            button.setButtonText('Reconnecting…').setDisabled(true);
            try {
              await context.reconnect();
            } finally {
              reconnecting = false;
            }
            tab.redraw();
          }),
      );

    showState(context.runtimeState());

    new Setting(containerEl)
      .setName('Use custom CLI path')
      .setDesc('Start the Copilot CLI from the path below instead of searching for it. Turn this on if the plugin can\'t find the CLI.')
      .addToggle((toggle) =>
        toggle.setValue(runtime.cliPathOverride).onChange(async (value) => {
          runtime.cliPathOverride = value;
          await context.store.save('runtime');
          showWhenOverride(pathSetting);
        }),
      );

    let pathInput: TextComponent;
    const pathSetting = new Setting(containerEl)
      .setName('Path to Copilot executable')
      .setDesc(pathDescription(context.platform))
      .addText((text) => {
        pathInput = text;
        text
          .setPlaceholder(context.platform === 'win32' ? 'C:\\…\\copilot.exe' : '/…/copilot')
          .setValue(runtime.cliPath)
          .onChange(async (value) => {
            runtime.cliPath = value;
            await context.store.save('runtime');
          });
        text.inputEl.addClass('kinetic-cli-path-input');
      })
      .addButton((button) =>
        button.setButtonText('Browse').onClick(() => {
          // Settings can open in their own window: the file input must live in the
          // window that got the click, or Electron blocks the file dialog.
          const doc = button.buttonEl.ownerDocument;
          const input = doc.createElement('input');
          input.type = 'file';
          // No .js: Obsidian can't start the npm loader script (it needs Node.js).
          if (context.platform === 'win32') input.accept = '.exe,.cmd,.bat';
          input.style.display = 'none';
          doc.body.appendChild(input);
          input.addEventListener('change', async () => {
            const file = input.files?.[0];
            const filePath = file ? getPickedFilePath(file, (doc.defaultView ?? window) as unknown as WindowWithRequire) : null;
            if (filePath) {
              pathInput.setValue(filePath);
              runtime.cliPath = filePath;
              await context.store.save('runtime');
            }
            doc.body.removeChild(input);
          });
          input.click();
        }),
      );
    showWhenOverride(pathSetting);

    // The CLI environment (ADR 0017). Each change restarts the CLI like a path change.
    if (context.platform === 'darwin' || context.platform === 'linux') {
      new Setting(containerEl)
        .setName('Use login shell environment')
        .setDesc(LOGIN_SHELL_DESCRIPTION)
        .addToggle((toggle) =>
          toggle.setValue(runtime.useLoginShellEnvironment).onChange(async (value) => {
            runtime.useLoginShellEnvironment = value;
            await context.store.save('runtime');
          }),
        );
    }

    const variables = context.environmentVariables;
    new Setting(containerEl)
      .setName('Extra PATH entries')
      .setDesc(variables.available() ? EXTRA_PATH_DESCRIPTION : `${EXTRA_PATH_DESCRIPTION} ${NO_SECRET_STORAGE_NOTE}`)
      .addTextArea((area) => {
        area
          .setPlaceholder(context.platform === 'win32' ? 'C:\\tools\\bin' : '~/.local/bin')
          .setValue(runtime.extraPathEntries)
          .onChange(async (value) => {
            runtime.extraPathEntries = value;
            await context.store.save('runtime');
          });
        area.inputEl.rows = 3;
      });

    if (variables.available()) {
      const variablesSetting = new Setting(containerEl)
        .setName('Environment variables')
        .setDesc(variablesDescription(variables.get(), context.platform))
        .addTextArea((area) => {
          area
            .setPlaceholder('HTTPS_PROXY=http://proxy.example:8080')
            .setValue(variables.get())
            .onChange((value) => {
              variables.set(value);
              variablesSetting.setDesc(variablesDescription(value, context.platform));
            });
          area.inputEl.rows = 3;
        });
    }

    let retry: ButtonComponent | null = null;
    const catalogSetting = new Setting(containerEl)
      .setName('Model catalog')
      .setDesc(catalogDescription(tab.catalog, context.models().length))
      .addButton((button) => {
        retry = button;
        const loading = tab.catalog.state === 'loading';
        button
          .setButtonText(loading ? 'Loading…' : 'Retry')
          .setDisabled(loading)
          .onClick(() => {
            void tab.reloadCatalog();
          });
      });
    tab.showCatalogLoading = () => {
      catalogSetting.setDesc(catalogDescription({ state: 'loading' }, 0));
      retry?.setButtonText('Loading…').setDisabled(true);
    };
  },
};
