# Tasks

## 1. Tests first (red)

- [ ] 1.1 `tests/chat-session-manager.test.cjs`: both system messages contain `CHAT_OBSIDIAN_MARKDOWN_INSTRUCTION`, before `CHAT_NOTE_LINKS_INSTRUCTION`, and still end with the link sentence.
- [ ] 1.2 Same file: the instruction names "Obsidian Flavored Markdown", frontmatter between `---`, `![[`, `> [!`, the no-fence rule, and is at most 800 characters.
- [ ] 1.3 Same file: "Session created" debug line test: variant (`vault-tools`, `no-vault-tools`, `other`), length, tool count; no logged entry contains the message text; at info no such line.
- [ ] 1.4 `tests/vault-write-tools.test.cjs`: create and edit descriptions and the `content` / `new_text` parameter descriptions mention Obsidian Flavored Markdown and no code fence.
- [ ] 1.5 Run the new tests and record that they fail on the current code.

## 2. Code

- [ ] 2.1 `src/core/chat-session/session-manager.ts`: `CHAT_OBSIDIAN_MARKDOWN_INSTRUCTION` added to both system messages, before the link sentence; `CHAT_NOTE_LINKS_INSTRUCTION` unchanged.
- [ ] 2.2 Same file: the "Session created" debug line in `getOrCreateSession`, with the variant named by comparing the constants.
- [ ] 2.3 `src/core/vault-tools/write-tools.ts`: create and edit descriptions and the `content` / `new_text` parameter descriptions.
- [ ] 2.4 `npm run lint`, `npm run typecheck`, `npm test`, `npm run build:release` green.

## 3. Docs

- [ ] 3.1 `docs/known-gaps.md`: row for the agent writing non-Obsidian Markdown into notes, status `fixed (obsidian-markdown-guidance)`.

## 4. Manual checks (Obsidian CLI, dev vault)

Dev vault first: `obsidian eval code="app.vault.getName()"` must be the dev vault. Then `npm run build`, `obsidian plugin:reload id=copilot-agents`, `obsidian dev:errors`.

- [ ] 4.1 (a) Vault tools on, fresh conversation: "Create a note Inbox/OFM test.md with properties status: draft and tags project and idea, a warning callout and an embed of <a real note>". Expect: the approval card's text starts with frontmatter, `tags` is a list, `> [!warning]`, `![[…]]`, no surrounding code fence. Then deny.
- [ ] 4.2 (b) Vault tools on: ask for a highlighted sentence and a tag added to an existing note with frontmatter. Expect: an edit in place with `==…==`, the existing frontmatter keys kept. Then deny.
- [ ] 4.3 (c) Vault tools off: "give me a meeting note template". Expect: the reply uses frontmatter and a callout, not a fenced Markdown block.
- [ ] 4.4 (d) "Log level" debug, new conversation: the log has one "Session created" line with `vault-tools`, the length, and no system message text.
- [ ] 4.5 Record the results here, with what each reply showed.

## 5. Verify and archive

- [ ] 5.1 `openspec validate obsidian-markdown-guidance --type change --strict`.
- [ ] 5.2 `openspec-verify-change`: no critical issues, no unaccepted warnings.
- [ ] 5.3 Archive (sync specs), commit. No push, no merge.
