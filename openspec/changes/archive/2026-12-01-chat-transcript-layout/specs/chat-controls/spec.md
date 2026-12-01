# Spec Delta

## MODIFIED Requirements

### Requirement: A completed reply offers Copy and Insert
A completed chat reply SHALL offer a Copy button and an Insert button below it, also when the conversation is shown again after the chat reopens. The buttons SHALL be small icons without a text label, each with a name that assistive technology reads and a tooltip that names it. They SHALL be visible only while the pointer is over the reply or keyboard focus is inside it. A reply SHALL NOT offer them while it streams.

#### Scenario: Reply completes
- **WHEN** a reply finishes streaming and completes
- **THEN** Copy and Insert are offered below it

#### Scenario: Pointer over the reply
- **GIVEN** a completed reply
- **WHEN** the user moves the pointer over it
- **THEN** the Copy and Insert icons appear, and hovering one shows a tooltip "Copy" or "Insert into note"

#### Scenario: Pointer elsewhere
- **GIVEN** a completed reply and the pointer is not over it
- **THEN** its Copy and Insert icons are not visible

#### Scenario: Keyboard
- **GIVEN** a completed reply
- **WHEN** the user moves keyboard focus to its Copy button with Tab
- **THEN** the Copy and Insert icons are visible, and Enter on Copy copies the reply

#### Scenario: Reply still streaming
- **GIVEN** a reply is streaming
- **THEN** it offers no Copy or Insert button

#### Scenario: Restored conversation
- **GIVEN** a conversation with a completed reply is saved
- **WHEN** the chat opens after a restart
- **THEN** that reply offers Copy and Insert
