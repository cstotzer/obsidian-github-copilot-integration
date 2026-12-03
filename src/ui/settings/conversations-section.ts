// Settings tab section of conversation-history: "Delete conversations after"
// (conversation-retention, design.md Decisions 2 and 7). Lowering the limit so
// that conversations would be deleted asks first, naming the count.

import { Setting } from 'obsidian';
import { RETENTION_CHOICES, conversationRetentionTabSection } from '../../core/conversation-history/retention';
import type { SettingsTabSection } from './context';

export const RETENTION_DESCRIPTION =
  'Deletes conversations that had no reply for this long, together with Copilot\'s saved sessions of them. '
  + 'The conversation on screen is kept. Runs when Obsidian starts and when you change this setting.';

const optionText = (days: number) => (days === 0 ? 'Never' : `${days} days`);

export function retentionDialogMessage(count: number, days: number): string {
  const noun = count === 1 ? 'conversation' : 'conversations';
  return `Delete ${count} ${noun} now? They had no reply for more than ${days} days. Their messages and Copilot's saved sessions of them are deleted. This cannot be undone.`;
}

export const conversationsSettingsSection: SettingsTabSection = {
  info: conversationRetentionTabSection,
  render(containerEl, context) {
    const settings = context.store.get('conversationHistory');
    new Setting(containerEl)
      .setName('Delete conversations after')
      .setDesc(RETENTION_DESCRIPTION)
      .addDropdown((dropdown) => {
        for (const days of RETENTION_CHOICES) dropdown.addOption(String(days), optionText(days));
        dropdown.setValue(String(settings.conversationRetentionDays));
        dropdown.onChange(async (value) => {
          const old = settings.conversationRetentionDays;
          const days = Number(value);
          // Nothing is saved while the settings are read-only: the stored value holds (Decision 6).
          if (context.store.issue) {
            dropdown.setValue(String(old));
            return;
          }
          // Ask whenever the new value would delete something, also on a raise: a
          // conversation can cross the higher limit while Obsidian runs (Decision 7).
          const count = context.conversations.dueCount(days);
          if (count > 0) {
            const confirmed = await context.confirm({
              title: 'Delete old conversations',
              message: retentionDialogMessage(count, days),
              confirmText: 'Delete',
            });
            if (!confirmed) {
              dropdown.setValue(String(old));
              return;
            }
          }
          settings.conversationRetentionDays = days;
          await context.store.save('conversationHistory');
          await context.conversations.applyRetention();
        });
      });
  },
};
