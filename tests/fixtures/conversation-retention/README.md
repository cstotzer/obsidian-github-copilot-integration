# conversation-retention fixtures

Conversation files for the manual UI checks (tasks.md 5.2). Copy them into the dev vault's
`.obsidian/plugins/copilot-agents/conversations/` folder, with `cp`, while the dev instance is stopped
(or before a reload). The file name is the conversation id.

- `retention-fixture-1`, `-2`, `-3`: last activity in March, May and July 2025, so older than every limit
  from August 2026 on (365 days included). `-1` records a fake Copilot session id.
- `retention-fixture-newer`: `formatVersion` 99 (saved by a newer version); never deleted or changed.

Back up the dev vault's `conversations/` folder first and restore it afterwards.
