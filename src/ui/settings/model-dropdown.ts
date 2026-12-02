// A dropdown of the connection's model catalog. A saved model the catalog does
// not contain is still listed and selected.

import type { Setting } from 'obsidian';

export function addModelDropdown(
  setting: Setting,
  models: readonly { id: string; name: string }[],
  currentValue: string,
  defaultOptionLabel: string | null,
  onChange: (value: string) => Promise<void>,
): void {
  setting.addDropdown((dropdown) => {
    if (defaultOptionLabel !== null) dropdown.addOption('', defaultOptionLabel);
    for (const model of models) dropdown.addOption(model.id, model.name);
    if (currentValue && !models.some((model) => model.id === currentValue)) {
      dropdown.addOption(currentValue, currentValue);
    }
    dropdown.setValue(currentValue);
    dropdown.onChange(onChange);
  });
}
