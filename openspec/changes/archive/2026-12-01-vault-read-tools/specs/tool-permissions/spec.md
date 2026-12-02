# Spec Delta

## ADDED Requirements

### Requirement: Plugin read tools run without a card
A call of a plugin tool registered as a read tool SHALL run without an approval card and without a one-line approval below its block. It SHALL show as a tool block like any other call. If a permission request for such a call arrives anyway, the plugin SHALL allow it by rule without a card.

#### Scenario: A vault read
- **WHEN** the agent reads a note with the vault read tool
- **THEN** no card opens, no "Allowed …" line shows, and the reply shows the call's block

#### Scenario: A request for a read tool arrives anyway
- **WHEN** the CLI sends a permission request for a plugin read tool
- **THEN** the call is allowed by rule without a card, and a `tool-permissions` line logs it as allowed by rule
