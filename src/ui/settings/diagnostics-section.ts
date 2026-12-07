// Settings tab section of diagnostics-logging: the log level, the log-file path
// and "Open log folder" (ADR 0008 consequence). The button is an action and
// stores nothing.

import { Setting } from 'obsidian';
import { isLogLevel, type LogLevel } from '../../core/diagnostics/levels';
import { diagnosticsTabSection } from '../../core/diagnostics/settings';
import type { SettingsTabSection } from './context';

export const LOG_LEVEL_LABELS: Record<LogLevel, string> = {
  error: 'Error',
  warn: 'Warning',
  info: 'Info',
  debug: 'Debug',
};

export const LOG_LEVEL_DESCRIPTION =
  'Messages at this level and above are written to the log. The plugin uses a new level at once; '
  + 'the Copilot CLI uses it from its next start, for example after restarting Obsidian.';

export const LOG_FILE_PATH_DESCRIPTION =
  'Leave empty to use the default location outside the vault. A custom file\'s folder must already exist. '
  + 'When the file reaches 5 MB it is renamed to .1, and up to three old files (.1 to .3) are kept.';

export const diagnosticsSettingsSection: SettingsTabSection = {
  info: diagnosticsTabSection,
  render(containerEl, context) {
    const diagnostics = context.store.get('diagnostics');

    new Setting(containerEl)
      .setName('Log level')
      .setDesc(LOG_LEVEL_DESCRIPTION)
      .addDropdown((dropdown) => {
        for (const [value, label] of Object.entries(LOG_LEVEL_LABELS)) dropdown.addOption(value, label);
        dropdown.setValue(diagnostics.logLevel).onChange(async (value) => {
          if (!isLogLevel(value)) return;
          diagnostics.logLevel = value;
          await context.store.save('diagnostics');
        });
      });

    new Setting(containerEl)
      .setName('Log-file path')
      .setDesc(LOG_FILE_PATH_DESCRIPTION)
      .addText((text) => {
        text
          .setPlaceholder(context.defaultLogFilePath)
          .setValue(diagnostics.logFilePath)
          .onChange(async (value) => {
            diagnostics.logFilePath = value;
            await context.store.save('diagnostics');
          });
        text.inputEl.addClass('kinetic-cli-path-input');
      });

    new Setting(containerEl)
      .setName('Open log folder')
      .setDesc('Shows the folder of the current log file in the system file manager.')
      .addButton((button) =>
        button.setButtonText('Open log folder').onClick(() => {
          void context.openLogFolder();
        }),
      );
  },
};
