// Settings tab section of runtime-connection: the runtime status, Reconnect,
// the Copilot CLI path override and the model catalog.

import { Setting, type ButtonComponent, type TextComponent } from 'obsidian';
import { runtimeTabSection } from '../../core/runtime/settings';
import { describeRuntimeState, type PendingRestart, type RuntimeState } from '../../core/runtime/state';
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
    return 'Full path to copilot.cmd or copilot.exe, for example C:\\Users\\you\\AppData\\Roaming\\npm\\copilot.cmd. '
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

/** The description of "Status": the state, its reason or the CLI in use, and a pending restart. */
export function statusDescription(state: RuntimeState, pending: PendingRestart | null): string {
  const text = describeRuntimeState(state);
  const line = `${text.label} — ${text.detail}`;
  return pending ? `${line} ${PENDING_RESTART_TEXT}` : line;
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

    const statusSetting = new Setting(containerEl)
      .setName('Status')
      .setDesc(statusDescription(context.runtimeState(), context.pendingRestart()));
    // Updated in place, so a half-typed path keeps its focus.
    tab.onCleanup(context.subscribeRuntime((event) => {
      statusSetting.setDesc(statusDescription(event.current, event.pendingRestart));
    }));

    // Always shown, in every state (F9): it also applies a pending restart at once.
    let reconnecting = false;
    new Setting(containerEl)
      .setName('Reconnect')
      .setDesc(RECONNECT_DESCRIPTION)
      .addButton((button) =>
        button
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
          .setPlaceholder(context.platform === 'win32' ? 'C:\\…\\copilot.cmd' : '/…/copilot')
          .setValue(runtime.cliPath)
          .onChange(async (value) => {
            runtime.cliPath = value;
            await context.store.save('runtime');
          });
        text.inputEl.addClass('copilot-cli-path-input');
      })
      .addButton((button) =>
        button.setButtonText('Browse').onClick(() => {
          // Settings can open in their own window: the file input must live in the
          // window that got the click, or Electron blocks the file dialog.
          const doc = button.buttonEl.ownerDocument;
          const input = doc.createElement('input');
          input.type = 'file';
          if (context.platform === 'win32') input.accept = '.exe,.cmd,.bat,.js';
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
