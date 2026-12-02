// Settings section of editor-actions: the action list and the default model.
// Stored at the top level as `actions` and `defaultModel`.

import { BUILT_IN_ACTIONS, type CopilotAction } from './actions';
import { isRecord, readList, readNonEmptyString, type SettingsSection } from '../settings/section';
import type { TabSectionInfo } from '../settings/tab-sections';

export interface ActionSettings {
  /** The actions in the palette; see openspec/specs/editor-actions. */
  actions: CopilotAction[];
  /** Model id for actions without their own model and for inline edit; default `auto`. */
  defaultModel: string;
}

export function isCopilotAction(value: unknown): value is CopilotAction {
  if (!isRecord(value)) return false;
  return (
    typeof value.name === 'string' &&
    typeof value.icon === 'string' &&
    typeof value.system === 'string' &&
    typeof value.prompt === 'string' &&
    (value.replaceSelection === undefined || typeof value.replaceSelection === 'boolean') &&
    (value.model === undefined || typeof value.model === 'string')
  );
}

const copyBuiltIns = (): CopilotAction[] => BUILT_IN_ACTIONS.map((action) => ({ ...action }));

export const actionsSection: SettingsSection<ActionSettings> = {
  keys: ['actions', 'defaultModel'],
  read(data) {
    // Saved entries are copied with any fields this version does not know.
    const actions = readList(data.actions, isCopilotAction, copyBuiltIns).map((action) => ({ ...action }));
    // Built-in actions added by an update appear after the saved ones.
    const names = new Set(actions.map((action) => action.name));
    for (const builtIn of BUILT_IN_ACTIONS) {
      if (!names.has(builtIn.name)) actions.push({ ...builtIn });
    }
    return { actions, defaultModel: readNonEmptyString(data.defaultModel, 'auto') };
  },
  write: (value) => ({ actions: value.actions, defaultModel: value.defaultModel }),
};

export const actionsTabSection: TabSectionInfo = { id: 'editor-actions', heading: 'Editor actions', order: 300 };
