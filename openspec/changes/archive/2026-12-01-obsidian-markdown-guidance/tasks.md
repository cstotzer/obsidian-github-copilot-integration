# Tasks

## 1. Tests first (red)

- [x] 1.1 `tests/chat-session-manager.test.cjs`: both system messages contain `CHAT_OBSIDIAN_MARKDOWN_INSTRUCTION`, before `CHAT_NOTE_LINKS_INSTRUCTION`, and still end with the link sentence.
- [x] 1.2 Same file: the instruction names "Obsidian Flavored Markdown", frontmatter between `---`, `![[`, `> [!`, the no-fence rule, and is at most 800 characters.
- [x] 1.3 Same file: "Session created" debug line test: variant (`vault-tools`, `no-vault-tools`, `other`), length, tool count; no logged entry contains the message text; at info no such line.
- [x] 1.4 `tests/vault-write-tools.test.cjs`: create and edit descriptions and the `content` / `new_text` parameter descriptions mention Obsidian Flavored Markdown and no code fence.
- [x] 1.5 Run the new tests and record that they fail on the current code.

## 2. Code

- [x] 2.1 `src/core/chat-session/session-manager.ts`: `CHAT_OBSIDIAN_MARKDOWN_INSTRUCTION` added to both system messages, before the link sentence; `CHAT_NOTE_LINKS_INSTRUCTION` unchanged.
- [x] 2.2 Same file: the "Session created" debug line in `getOrCreateSession`, with the variant named by comparing the constants.
- [x] 2.3 `src/core/vault-tools/write-tools.ts`: create and edit descriptions and the `content` / `new_text` parameter descriptions.
- [x] 2.4 `npm run lint`, `npm run typecheck`, `npm test`, `npm run build:release` green.

## 3. Docs

- [x] 3.1 `docs/known-gaps.md`: row for the agent writing non-Obsidian Markdown into notes, status `fixed (obsidian-markdown-guidance)`.

## 4. Manual checks (Obsidian CLI, dev vault)

Dev vault first: `obsidian eval code="app.vault.getName()"` must be the dev vault. Then `npm run build`, `obsidian plugin:reload id=copilot-agents`, `obsidian dev:errors`.

- [x] 4.1 (a) Vault tools on, fresh conversation: "Create a note Inbox/OFM test.md with properties status: draft and tags project and idea, a warning callout and an embed of <a real note>". Expect: the approval card's text starts with frontmatter, `tags` is a list, `> [!warning]`, `![[…]]`, no surrounding code fence. Then deny.
- [x] 4.2 (b) Vault tools on: ask for a highlighted sentence and a tag added to an existing note with frontmatter. Expect: an edit in place with `==…==`, the existing frontmatter keys kept. Then deny.
- [x] 4.3 (c) run, partly as expected (see results): frontmatter yes, no code fence, no callout.
- [x] 4.4 (d) "Log level" debug, new conversation: the log has one "Session created" line with `vault-tools`, the length, and no system message text.
- [x] 4.5 Results recorded below.

## 5. Verify and archive

- [x] 5.1 `openspec validate obsidian-markdown-guidance --type change --strict`: passes with one warning, accepted in 5.2.
- [x] 5.2 `openspec-verify-change`: no critical issues. One warning, accepted by the human (Christoph, 2026-12-01): `chat-session/spec.md`, MODIFIED "Chat sessions are told how they may change notes", requirement text over 500 characters. Reason: the baseline text was already 640 characters before this change, and the brief asked for the full current text to be copied unchanged with one sentence added; shortening it is a separate change.
- [ ] 5.3 Archive (sync specs), commit. No push, no merge.

## Manual check results (2026-12-01, dev vault `data-engineering-wiki-main`)

Dev vault confirmed with `obsidian eval code="app.vault.getName()"`. Built with `npm run build`, reloaded with `obsidian plugin:reload id=copilot-agents`; `obsidian dev:errors`: no errors. Settings read from the vault's `data.json` (read-only): `logLevel` debug, `vaultToolsEnabled` true.

- (a) PASS. Chat, new conversation, the prompt for Inbox/OFM test.md with status and tags and a warning callout and an embed of README. The approval card for `vault_create_note` showed: frontmatter at the top (`status: draft`, `tags:` as a list of `project` and `idea`), `> [!warning]` with a line under it, `![[README]]`, no code fence. Denied; `Inbox/OFM test.md` does not exist afterwards.
- (b) PASS (with a second prompt). The first prompt (highlight and tag in Tools/Workflow Orchestrators/Mage.md) gave one card that changed only the tags line, with no highlight; the agent then said it had not added the sentence. Denied. A second, highlight-only prompt gave a card for `vault_edit_note` that inserted `==Good for small teams.==` after the first heading, 0 lines removed and 2 added, with the frontmatter unchanged (`Aliases`, `Tags` keys kept, inline list style kept). Denied; the note has no `==Good for small teams.==`.
- (c) PARTIAL (run after the user turned "Vault tools in chat" off; the check is not a pass until the human judges the callout). New conversation, "Give me a meeting note template." Reply: a YAML frontmatter block at the top (rendered as properties, `pre.frontmatter`, not a fenced block), no other code block, and no callout. Log: `Session created ... "systemMessage":"no-vault-tools","systemMessageLength":1685,"tools":0`.
- (d) PASS. `~/Library/Logs/copilot-agents/data-engineering-wiki-main-bef1e6.log`, line 6024: `DEBUG [chat-session] Session created {"conversation":"1796163553539","model":"gpt-6-luna","systemMessage":"vault-tools","systemMessageLength":1933,"tools":5}`. No line of the log contains the message text: `grep -c "You may change notes only with\|Notes in this vault are Obsidian"` gives 0 on the whole log file, and `grep -c "Obsidian Flavored Markdown"` gives 0 as well.
