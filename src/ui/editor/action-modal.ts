import { App, FuzzySuggestModal } from 'obsidian';
import type { CopilotAction } from '../../core/actions/actions';

// ── Action Palette Modal ───────────────────────────────────────────────────────

export class CopilotActionModal extends FuzzySuggestModal<CopilotAction> {
  private actions: CopilotAction[];
  private onChooseAction: (action: CopilotAction) => void;

  constructor(app: App, actions: CopilotAction[], onChoose: (action: CopilotAction) => void) {
    super(app);
    this.actions = actions;
    this.onChooseAction = onChoose;
    this.setPlaceholder('Choose an action...');
  }

  getItems(): CopilotAction[] {
    return this.actions;
  }

  getItemText(action: CopilotAction): string {
    return action.icon + ' ' + action.name;
  }

  onChooseItem(action: CopilotAction): void {
    this.onChooseAction(action);
  }
}
