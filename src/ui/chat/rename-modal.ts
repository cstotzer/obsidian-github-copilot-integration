// The rename dialog (conversation-list, design.md Decision 7): one text field
// with the current title, selected; Save (call to action) or Enter saves,
// Cancel or Escape changes nothing. An empty name removes the given name.

import { Modal, Setting, type App } from 'obsidian';
import { TITLE_NAME_MAX } from '../../core/conversation-history/titles';

export class RenameModal extends Modal {
  private input: HTMLInputElement | null = null;
  private saved = false;

  constructor(app: App, private readonly current: string, private readonly save: (name: string) => void) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText('Rename conversation');
    const input = this.contentEl.createEl('input', {
      cls: 'kinetic-rename-input',
      attr: { type: 'text', maxlength: String(TITLE_NAME_MAX), 'aria-label': 'Conversation name' },
    });
    input.value = this.current;
    input.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        this.submit();
      }
    });
    this.input = input;
    this.contentEl.createEl('p', { cls: 'setting-item-description', text: 'Leave empty to use the first message as the title.' });
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText('Cancel').onClick(() => this.close()))
      .addButton((button) => button.setButtonText('Save').setCta().onClick(() => this.submit()));
    input.focus();
    input.select();
  }

  /** Saves the field's text once, then closes. */
  submit(): void {
    if (this.saved) return;
    this.saved = true;
    this.save(this.input?.value ?? this.current);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
