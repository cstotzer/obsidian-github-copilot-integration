## MODIFIED Requirements

### Requirement: A conversation has a title
Every conversation SHALL have a title: the name the user gave it, or else the first line of its first message with each wikilink shown as its label, or as its note's name without a label, cut to about 60 characters with an ellipsis when longer. A conversation without messages SHALL be titled "New conversation". Conversations saved before titles existed SHALL get a derived title without being changed. The given name SHALL be saved with the conversation and SHALL survive a restart.

#### Scenario: Title from the first message
- **GIVEN** a conversation whose first message is "Summarise the meeting notes from Monday" followed by a second line
- **WHEN** the user looks at the conversation's title
- **THEN** the title is "Summarise the meeting notes from Monday"

#### Scenario: A first message with picked links
- **GIVEN** a conversation whose first message is "[[Projects/Plan|Plan]] compare with [[Archive/Old Plan]]"
- **WHEN** the user looks at the conversation's title
- **THEN** the title is "Plan compare with Old Plan"

#### Scenario: A link to a heading
- **GIVEN** a conversation whose first message is "Check [[Projects/Plan#Goals]]"
- **WHEN** the user looks at the conversation's title
- **THEN** the title is "Check Plan > Goals"

#### Scenario: Brackets that are not a link
- **GIVEN** a conversation whose first message is "Why does [[Plan stay open"
- **WHEN** the user looks at the conversation's title
- **THEN** the title is "Why does [[Plan stay open"

#### Scenario: A given name keeps its links
- **GIVEN** the user renamed a conversation to "About [[Plan]]"
- **WHEN** the user looks at the conversation's title
- **THEN** the title is "About [[Plan]]"

#### Scenario: A long first line is cut
- **GIVEN** a conversation whose first message is one line of 200 characters
- **WHEN** the user looks at the conversation's title
- **THEN** the title shows the start of that line, about 60 characters, ending with an ellipsis

#### Scenario: An empty conversation
- **GIVEN** the user started a new conversation and sent nothing
- **WHEN** the user looks at the conversation's title
- **THEN** the title is "New conversation"

#### Scenario: A conversation saved by an earlier version
- **GIVEN** a conversation was saved before titles existed
- **WHEN** Obsidian restarts and the user opens the history
- **THEN** the conversation is listed with the first line of its first message as its title, its links shown as their labels
