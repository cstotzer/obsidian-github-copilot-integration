# Proposal

## Why

The chat agent treats notes as plain or GitHub Markdown. What it writes into a note (through `vault_create_note` and `vault_edit_note`, or as note content in a reply) is Obsidian Flavored Markdown in practice: properties in YAML frontmatter, `#tags`, `![[embeds]]`, `> [!note]` callouts, `==highlights==`, `%%comments%%`, `^block-ids`, math, Mermaid. Nothing tells the agent so. The system messages say only "integrated into Obsidian", and the write tools call the content "(Markdown)". The fix is guidance to the model. The plugin does not inspect or rewrite note content (product rule: Obsidian renders, the plugin doesn't rewrite).

## What Changes

- A new constant `CHAT_OBSIDIAN_MARKDOWN_INSTRUCTION` (about 600 characters) is added to both chat system messages, vault tools on and off, before the wikilink sentence. It says that notes are Obsidian Flavored Markdown, that note text is written as it should be saved and not wrapped in a code fence, and gives the frontmatter, tag, embed, callout and other forms, and the rule to keep a note's existing conventions when editing.
- The write tools' descriptions say the note text is Obsidian Flavored Markdown, and their `content` and `new_text` parameters say so too, without a code fence.
- A debug log line `Session created` from `chat-session` names the conversation, the model, which system message the session got (`vault-tools`, `no-vault-tools` or `other`), the message length and the number of plugin tools. It never holds the message text.
- `CHAT_NOTE_LINKS_INSTRUCTION` is unchanged and stays the last sentence of both messages.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: "Chat sessions are told how they may change notes" gets one sentence and one scenario ("Note content is Obsidian Flavored Markdown"). New requirement "A new chat session's system message is logged by kind, not text".
- `vault-tools`: new requirement "The write tools describe note text as Obsidian Flavored Markdown".

## Impact

- `src/core/chat-session/session-manager.ts`: the new constant, both system messages, the variant check and the debug line in `getOrCreateSession`.
- `src/core/vault-tools/write-tools.ts`: the create and edit descriptions and the `content` and `new_text` parameter descriptions.
- `tests/chat-session-manager.test.cjs`: the literal copy of the default system message, the position and content tests, and the log test. `tests/vault-write-tools.test.cjs`: the description test.
- `docs/known-gaps.md`: one row, fixed by this change.
- No settings, no new log source, no new dependency, no SDK change. Log output: one debug line (see design.md).
- Out of scope: checking, linting, converting or repairing the note content the agent writes; any change to link rendering or to `CHAT_NOTE_LINKS_INSTRUCTION`; the editor actions' prompts (`src/core/actions/actions.ts`); settings; docs beyond what the change itself needs.
