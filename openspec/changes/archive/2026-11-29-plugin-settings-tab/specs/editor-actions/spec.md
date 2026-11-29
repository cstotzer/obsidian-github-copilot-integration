# Spec Delta

## ADDED Requirements

### Requirement: The user restores the built-in actions
The settings tab SHALL offer "Restore default actions". After the user confirms a dialog, every built-in action SHALL get its original fields back and deleted ones SHALL return, listed first in default order, followed by the custom actions unchanged. An action whose name is a built-in action's name counts as built-in, and the dialog SHALL say so. Cancelling SHALL change nothing.

#### Scenario: Restore after editing and deleting
- **GIVEN** the user changed the prompt of "Summarize", deleted "Plan" and added the custom action "Translate to German"
- **WHEN** the user clicks "Restore default actions" and confirms
- **THEN** "Summarize" has its original prompt, "Plan" is listed again, the built-in actions come first in their default order, and "Translate to German" follows unchanged
- **AND** the restored list is saved

#### Scenario: A renamed built-in action stays as a custom action
- **GIVEN** the user renamed the built-in "Find action items" to "Tasks"
- **WHEN** the user restores the default actions and confirms
- **THEN** "Find action items" is listed again with its original prompt, and "Tasks" is kept as a custom action

#### Scenario: A custom action with a built-in action's name is reset
- **GIVEN** the user deleted the built-in "Summarize" and added their own action named "Summarize" with a different prompt
- **WHEN** the user clicks "Restore default actions"
- **THEN** the dialog says that actions with a built-in action's name are reset too
- **AND** after the user confirms, "Summarize" has the built-in prompt and is listed among the built-in actions

#### Scenario: Cancel the restore
- **WHEN** the user clicks "Restore default actions" and cancels the dialog
- **THEN** the actions and the saved data are unchanged

## MODIFIED Requirements

### Requirement: The user adds, edits and deletes actions in the settings tab
The settings tab SHALL list every action with fields for its name, icon, mode, model, system prompt and prompt, a Delete button per action, and an "Add action" button that adds a new action in append mode with a generic system prompt and an empty prompt. Delete SHALL remove the action only after the user confirms in a dialog that names the action. Changes SHALL apply to the action palette without a reload.

#### Scenario: Add a custom action
- **WHEN** the user clicks "Add action", names the new action "Translate to German" and enters a prompt
- **THEN** the action palette lists "Translate to German", and choosing it sends the new prompt

#### Scenario: Edit a built-in action
- **GIVEN** the user changed the prompt of a built-in action in the settings tab
- **WHEN** the user runs that action from the action palette
- **THEN** the changed prompt is sent

#### Scenario: Delete an action
- **WHEN** the user clicks Delete on an action and confirms the dialog
- **THEN** the action is no longer listed in the settings tab or in the action palette

#### Scenario: Cancel a delete
- **WHEN** the user clicks Delete on an action and cancels the dialog
- **THEN** the action is still listed and the saved data is unchanged

### Requirement: The default model applies to actions without their own model
The plugin SHALL offer the setting `defaultModel` ("Default action model" in the settings tab's Editor actions section; a model id from the connection's model catalog; default `auto`). An action without its own model, and inline edit unless the user picks another model, SHALL use it. Each action's model field SHALL offer "Use default action model" next to the catalog's models. A saved model that is not in the catalog SHALL still be shown as selected.

#### Scenario: Action without its own model
- **GIVEN** `defaultModel` is GPT and an action has no model set
- **WHEN** the user runs that action
- **THEN** its session is created with GPT

#### Scenario: Action with its own model
- **GIVEN** `defaultModel` is Auto and an action's model is GPT
- **WHEN** the user runs that action
- **THEN** its session is created with GPT

#### Scenario: Saved model not in the catalog
- **GIVEN** `defaultModel` holds a model id that the current catalog does not contain
- **WHEN** the user opens the settings tab
- **THEN** the "Default action model" field shows that model id as selected

#### Scenario: The chat does not use the action model
- **GIVEN** `defaultModel` is GPT and `defaultChatModel` is `auto`
- **WHEN** the user starts a new conversation
- **THEN** the conversation uses `auto`
