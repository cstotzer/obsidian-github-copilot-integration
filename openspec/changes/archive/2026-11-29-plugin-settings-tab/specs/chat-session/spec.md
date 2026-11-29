# Spec Delta

## MODIFIED Requirements

### Requirement: A new conversation starts with the chat default model
The plugin SHALL offer the setting `defaultChatModel` ("Default chat model" in the settings tab's Chat section; a model id from the connection's model catalog; default `auto`), stored with the plugin options. A new conversation SHALL start with it; existing conversations keep their model. The field SHALL list the catalog's models, and a saved model that is not in the catalog SHALL still be shown as selected.

#### Scenario: Fresh install
- **GIVEN** no chat data has been saved, and the model catalog is empty or contains `auto`
- **WHEN** the chat view opens and creates its first conversation
- **THEN** the conversation's model is `auto`

#### Scenario: Change the default chat model
- **GIVEN** the chat shows a conversation that uses `auto`
- **WHEN** the user sets "Default chat model" to GPT in the settings tab and starts a new conversation
- **THEN** the new conversation uses GPT, without a restart
- **AND** the earlier conversation still uses `auto`

#### Scenario: Saved chat model not in the catalog
- **GIVEN** `defaultChatModel` holds a model id that the current catalog does not contain
- **WHEN** the user opens the settings tab
- **THEN** the "Default chat model" field shows that model id as selected
