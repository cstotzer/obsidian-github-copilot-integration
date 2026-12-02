# Design

## Context

The chat system messages tell the agent about the vault and about wikilinks (note-links, wikilink-guidance), but not about the Markdown dialect. The agent writes note text in plain or GitHub Markdown. Obsidian renders Obsidian Flavored Markdown (OFM) and the forms it renders are the ones the user expects in a note. The plugin is not a Markdown processor, and product rule "Obsidian renders, the plugin doesn't rewrite" applies. So the fix is what the model is told.

## Goals / Non-Goals

**Goals**
- The model knows that notes are OFM, what the common OFM forms are, and that it writes text as it should be saved.
- The guidance reaches every caller of the write tools, including sub-agents.
- The system message stays compact: it is sent with every new session. The test caps it at 800 characters; the constant is about 600.

**Non-Goals**
- Checking, linting, converting or repairing the note content the agent writes.
- Changing link rendering, or `CHAT_NOTE_LINKS_INSTRUCTION`.
- Changing the editor actions' prompts.

## Decisions

**Decision 1: one constant, added to both messages.** `CHAT_OBSIDIAN_MARKDOWN_INSTRUCTION` is a constant next to `CHAT_NOTE_LINKS_INSTRUCTION`. Both system messages include it, placed before the link sentence, so the link sentence stays last and the existing test that asserts the ending still holds.

**Decision 2: the write tool descriptions say it too.** Sub-agents get the vault tools (vault-tools, "Sub-agents use the vault tools like the agent that started them"), and their model sees only the tool definitions, not the system message of the chat. The tool descriptions are therefore the one text every caller of the write tools sees. The create and edit descriptions name OFM, and the `content` and `new_text` parameters say OFM and no code fence.

**Decision 3: no validation of note content.** Markdown linters with Obsidian rules (`markdownlint`, `remark-lint` with Obsidian plugins) were considered to check the agent's output before a write. Rejected: the problem is what the model is told. A linter would be plugin-side validation of note content, against "Obsidian renders, the plugin doesn't rewrite", and it adds a dependency for no user-visible gain. The approval card already shows the user the exact text before anything is written.

**Decision 4: the forms follow Obsidian Help.** The forms in the instruction were checked against the Obsidian Help pages (obsidian-flavored-markdown, syntax, advanced-syntax, callouts, properties, tags, embeds). Two forms the brief names are not shown on those pages: the heading embed `![[Note#Heading]]` (the embeds page shows note, block and image embeds) and display math `$$…$$` (the page's prose names double dollar signs, its example uses a code block). They are kept because Obsidian accepts them; the verification step records this. Frontmatter is "at the top of the file", and tags and aliases are shown as YAML lists.

**Decision 5: the variant is named by comparison, not by a new option.** `getOrCreateSession` compares the system message it got with the two exported constants: `vault-tools`, `no-vault-tools`, or `other`. The manager gets no new option. The message text itself is never logged.

## Platform and architecture

Pure core strings and a tool description in `src/core/`. No adapter, UI or Obsidian API is touched, so ADR 0011 holds. No platform differences.

## Logging

One log point:
- Source `chat-session`, level debug, event "Session created" (the message text after the event name is fixed; the fields are the details).
- Fields: conversation id (the thread id), model, system-message variant, system-message length in characters, number of plugin tools.
- Not logged: the system message text, the note text, tool arguments.
- Test: the log test in `tests/chat-session-manager.test.cjs` records the line and checks that no entry contains the message text.

## Libraries

None.
