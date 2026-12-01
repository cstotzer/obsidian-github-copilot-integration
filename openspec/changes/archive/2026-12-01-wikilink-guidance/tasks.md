# Tasks

## 1. Tests first

- [x] 1.1 In `tests/chat-session-manager.test.cjs`, the "a created session is told to link the notes…" test asserts that the system message ends with `CHAT_NOTE_LINKS_INSTRUCTION` (was: the literal `[[Projects/Plan]].`).
- [x] 1.2 New test "the link guidance names the heading form and forbids Markdown links to notes, in both messages": the sentence is in both the vault-tools-on and -off messages; it contains `[[Note#Heading]]`, `[[Note#^block-id]]`, `[[Note|shown text]]`, "exactly as written in the note", and "Never write Markdown links such as [text](#anchor)".
- [x] 1.3 The literal copy of today's default system message (`TODAYS_CHAT_SYSTEM_MESSAGE`) carries the new sentence.
- [x] 1.4 Red before the code change: the two updated tests failed on the old sentence.

## 2. Code

- [x] 2.1 `src/core/chat-session/session-manager.ts`: `CHAT_NOTE_LINKS_INSTRUCTION` replaced with the link-form guidance (design.md Decisions 1–3). Both system messages keep appending it.
- [x] 2.2 `npm test`: 1213 pass, 0 fail.
- [x] 2.3 `npm run lint`, `npm run typecheck`, `npm run build:release`: pass.

## 3. Docs

- [x] 3.1 `docs/known-gaps.md`: row for the Markdown-anchor heading link, status `fixed (wikilink-guidance)`.
- [x] 3.2 `docs/architecture.md`: no change (no structure change).

## 4. Manual checks (Obsidian CLI, dev vault `data-engineering-wiki-main`)

Dev vault confirmed first: `obsidian eval code="app.vault.getName()"` → `data-engineering-wiki-main`, the target of `copy-to-obsidian.sh`. Built with `npm run build`, plugin reloaded with `obsidian plugin:reload id=copilot-agents`; `obsidian dev:errors` → no errors.

- [x] 4.1 Heading link. Opened the chat (`copilot-agents:open-copilot-chat`), sent: "Read the note README.md, then link me to its heading "How to run it locally". Reply with the link only." The agent read `README.md` (`vault_read_note`). Reply: one internal link, text `README > How to run it locally`, href `README#How to run it locally`, the rendered form of `[[README#How to run it locally]]`. Not a Markdown anchor (no `#…` href). Clicking it opened `README.md` with the cursor on line 48 `## How to run it locally`. Result: as expected.
- [x] 4.2 Unread note. Sent: "Link me to the note Index. Reply with the link only." Reply: one internal link `Index` with no heading, so it links the note only. Result: as expected.

## 5. Verify and archive

- [x] 5.1 `openspec validate wikilink-guidance --type change --strict`: valid.
- [x] 5.2 `openspec-verify-change`: Completeness, Correctness and Coherence clean; 0 critical, 0 warnings, 0 suggestions that need action. Task count 11/14 before this step; the 3 open items are 5.1–5.3 themselves.
- [ ] 5.3 Archive, commit, no push or merge
