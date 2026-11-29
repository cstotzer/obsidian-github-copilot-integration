// Settings tab section of editor-actions: the default action model, the action
// list, adding an action and restoring the built-in actions.

import { Setting } from 'obsidian';
import { restoreBuiltInActions, type CopilotAction } from '../../core/actions/actions';
import { actionsTabSection } from '../../core/actions/settings';
import type { SettingsTabSection } from './context';
import { addModelDropdown } from './model-dropdown';
import { styleDestructive } from './button-styles';

const GENERIC_SYSTEM_PROMPT = 'You are an AI assistant that follows instruction extremely well. Help as much as you can.';

export const actionsSettingsSection: SettingsTabSection = {
  info: actionsTabSection,
  render(containerEl, context, tab) {
    const settings = context.store.get('actions');
    const save = () => context.store.save('actions');

    const defaultModel = new Setting(containerEl)
      .setName('Default action model')
      .setDesc('Model for actions that don\'t set their own, and the starting model of inline edit.');
    addModelDropdown(defaultModel, context.models(), settings.defaultModel, null, async (value) => {
      settings.defaultModel = value || 'auto';
      await save();
    });

    new Setting(containerEl)
      .setName('Actions')
      .setDesc(
        'Each action is in the action palette and is also a command. The system prompt tells the model how to behave; '
        + 'the prompt says what to do with the selected text. New or renamed actions appear as commands after Obsidian restarts.',
      );

    settings.actions.forEach((action: CopilotAction, index: number) => {
      const block = containerEl.createDiv({ cls: 'copilot-action-block' });

      new Setting(block)
        .setName(`${action.icon} ${action.name}`)
        .setHeading()
        .addButton((button) =>
          styleDestructive(button.setButtonText('Delete'))
            .onClick(async () => {
              const confirmed = await context.confirm({
                title: 'Delete action?',
                message: `Delete the action “${action.name}”? Its prompts are removed and this can't be undone.`,
                confirmText: 'Delete',
              });
              if (!confirmed) return;
              const at = settings.actions.indexOf(action);
              if (at >= 0) settings.actions.splice(at, 1);
              await save();
              tab.redraw();
            }),
        );

      new Setting(block).setName('Name').addText((text) =>
        text.setValue(action.name).onChange(async (value) => {
          settings.actions[index].name = value;
          await save();
        }),
      );

      new Setting(block)
        .setName('Icon')
        .setDesc('An emoji or a short label.')
        .addText((text) =>
          text.setValue(action.icon).onChange(async (value) => {
            settings.actions[index].icon = value;
            await save();
          }),
        );

      new Setting(block)
        .setName('Replace selection')
        .setDesc('On: the result replaces the selected text. Off: it is added after the selection.')
        .addToggle((toggle) =>
          toggle.setValue(action.replaceSelection ?? false).onChange(async (value) => {
            settings.actions[index].replaceSelection = value;
            await save();
          }),
        );

      const model = new Setting(block).setName('Model').setDesc('The model for this action.');
      addModelDropdown(model, context.models(), action.model || '', 'Use default action model', async (value) => {
        settings.actions[index].model = value || undefined;
        await save();
      });

      new Setting(block)
        .setName('System prompt')
        .addTextArea((area) => {
          area.setValue(action.system).onChange(async (value) => {
            settings.actions[index].system = value;
            await save();
          });
          area.inputEl.rows = 3;
          area.inputEl.addClass('copilot-textarea-full-width');
        });

      new Setting(block)
        .setName('Prompt')
        .addTextArea((area) => {
          area.setValue(action.prompt).onChange(async (value) => {
            settings.actions[index].prompt = value;
            await save();
          });
          area.inputEl.rows = 3;
          area.inputEl.addClass('copilot-textarea-full-width');
        });
    });

    new Setting(containerEl)
      .addButton((button) =>
        button.setButtonText('Add action').onClick(async () => {
          settings.actions.push({ name: 'New Action', icon: '🧠', system: GENERIC_SYSTEM_PROMPT, prompt: '', replaceSelection: false });
          await save();
          tab.redraw();
        }),
      )
      .addButton((button) =>
        styleDestructive(button.setButtonText('Restore default actions'))
          .onClick(async () => {
            const confirmed = await context.confirm({
              title: 'Restore default actions?',
              message: 'The built-in actions get their original names, prompts and settings back, and deleted built-in actions come back. '
                + 'An action of your own that has a built-in action\'s name is reset too. Your other actions are kept.',
              confirmText: 'Restore',
            });
            if (!confirmed) return;
            settings.actions = restoreBuiltInActions(settings.actions);
            await save();
            tab.redraw();
          }),
      );
  },
};
