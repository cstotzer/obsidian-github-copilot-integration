// A confirmation dialog for buttons that delete or discard something
// (ADR 0014): Cancel in the default style, the confirm button destructive and
// call to action (the dialog's primary action). Escape or closing the dialog counts as Cancel.

import { Modal, Setting, type App } from 'obsidian';
import type { ConfirmOptions } from './context';
import { styleDestructive } from './button-styles';

class ConfirmModal extends Modal {
  private confirmed = false;

  constructor(app: App, private readonly options: ConfirmOptions, private readonly done: (confirmed: boolean) => void) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText(this.options.title);
    this.contentEl.createEl('p', { text: this.options.message });
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText('Cancel').onClick(() => this.close()))
      .addButton((button) =>
        // The dialog's primary action: destructive and call to action (Obsidian's recommendation).
        styleDestructive(button.setButtonText(this.options.confirmText))
          .setCta()
          .onClick(() => {
            this.confirmed = true;
            this.close();
          }),
      );
  }

  onClose(): void {
    this.contentEl.empty();
    this.done(this.confirmed);
  }
}

export function confirmDialog(app: App, options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => new ConfirmModal(app, options, resolve).open());
}
