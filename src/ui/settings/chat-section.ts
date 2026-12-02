// Settings tab section of chat-session: the default chat model.

import { Setting } from 'obsidian';
import { chatSessionTabSection } from '../../core/chat-session/settings';
import type { SettingsTabSection } from './context';
import { addModelDropdown } from './model-dropdown';

export const chatSettingsSection: SettingsTabSection = {
  info: chatSessionTabSection,
  render(containerEl, context) {
    const chatSession = context.store.get('chatSession');
    const setting = new Setting(containerEl)
      .setName('Default chat model')
      .setDesc('Model for new conversations. A conversation keeps its model; change it in the chat\'s model picker.');
    addModelDropdown(setting, context.models(), chatSession.defaultChatModel, null, async (value) => {
      chatSession.defaultChatModel = value || 'auto';
      await context.store.save('chatSession');
    });
  },
};
