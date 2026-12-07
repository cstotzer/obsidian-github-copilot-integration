# Tasks: rename-kinetic-docs

Known gaps: **fixes** two (proposal.md, Known gaps: vault-tools spec Purpose predates ADR 0037, task 3.4; `openspec/config.yaml` context names unbuilt capabilities, task 3.4), **partly fixes** none, **finds** one (no README screenshot). Decisions 1 to 8 in design.md were accepted by Christoph on 2026-12-07 (docs picks); Q1 to Q3 and the Gate P items were accepted by Christoph on 2026-12-07 (gate P). Decision 6 drops the ADR 0025 note (gate P, F3).

Every group ends with `npm test` and `npm run build:release` passing. Run each command on its own, from the repo root. Do not bump versions. No code under `src/` changes.

## 1. Description (Decision 2, Q3)

- [x] 1.1 Write `tests/manifest.test.cjs` per design.md Q3: `manifest.json` `description` at most 250 characters, ends with `.`, no `\p{Extended_Pictographic}`, does not start with "This plugin" or "A plugin", does not contain "approval for every step"; `package.json` `description` equals it. Verify: `node --test tests/manifest.test.cjs` fails on today's files only in the "approval" and "equals" cases; record which. Result (2026-12-07): red on the old files in exactly the "approval" and "equals" cases (4 pass, 2 fail).
- [x] 1.2 Set `description` in `manifest.json` and `package.json` to the text of Decision 2, nothing else in either file. Verify: `node --test tests/manifest.test.cjs` passes; `git diff manifest.json package.json` shows only the two `description` lines; `npm test` and `npm run build:release` pass; commit 1.1 and 1.2 together.

## 2. README (Decisions 3, 4, 5; Q1, Q2)

- [x] 2.1 Delete `demo.gif` (`git rm demo.gif`). Verify: `git grep -n "demo.gif"` finds nothing outside `openspec/changes/`.
- [x] 2.2 Rewrite `README.md` sections 1 to 6 of design.md's README outline (title and badges, tagline with Latent, independence line, What it does with the seven Q2 bullets, bullet 4 naming `/` commands such as New, History and Rename and no skills or CLI commands, Requirements with the floor comment, Install through BRAT). Check each feature bullet against the spec requirements named in Q2. Verify: no badge or link names `obsidian-github-copilot-integration`; the downloads badge queries `kinetic`.
- [x] 2.3 Write the README's `## Privacy and data` section (outline item 7) from design.md's Q1 table: network (every MCP tool asks first, unless you allowed it for this session), account, processes, files outside the vault with the per-OS table, `permissions-config.json` read and never written, the CLI's `~/.copilot`, conversations and secret storage, no telemetry. Verify: every path in the section matches a row of the Q1 table; no line numbers or source paths in user text; the section does not say each MCP call asks first.
- [x] 2.4 Write outline items 8 to 12: CSS snippets, History (the exact sentence of Decision 3), Development (with `plugins/kinetic`), the architecture link replacing Technical Details, Credits with the vibe-coded sentence, License with both copyright lines. Verify: the README has no em-dash, no emoji and no "Copilot Agents" except in the History line; `npm test` and `npm run build:release` pass; commit group 2.

## 3. Repo docs (Decision 6)

- [x] 3.1 AGENTS.md: the Project line names the plugin Kinetic (id `kinetic`); line 70 `obsidian plugin:reload id=kinetic`. `docs/ui-checks.md:25`: `kinetic`. Verify: `git grep -n "copilot-agents" -- AGENTS.md docs/ui-checks.md` prints nothing.
- [x] 3.2 `docs/architecture.md`: line 36 the three `kinetic/workspace` paths, line 40 the key `kinetic-open-reviews`, line 180 `<OS log folder>/kinetic/<vault>-<id>.log`. Leave class, type and module names. Verify: `git grep -n "copilot-agents" -- docs/architecture.md` prints nothing.
- [x] 3.3 ADRs 0008 and 0009: one dated note each under the decision ("Note (2026-12-07): Since the rename to Kinetic (PR #64) the folder is named `kinetic`: …" with the new paths). ADR 0025 gets no note: its line 25 is a rejected alternative, a folder the plugin never uses (design.md Decision 6, gate P F3). The decision text stays as written; ADRs 0003 and 0025 are not touched. Verify: `git diff docs/adr` adds lines only and touches only 0008 and 0009.
- [x] 3.4 Gate P items 4 and 5 (design.md, Gate P): in `openspec/specs/vault-tools/spec.md` replace only the Purpose's "and every change is approved by the user." with "and every change is either approved before it runs or listed for review after it is written (ADR 0037)."; in `openspec/config.yaml` replace only the context parenthetical with "(chat with vault tools, approval cards, MCP servers, editor actions; custom agents and semantic context from the sister plugin Latent are planned)", keeping the capability name list. Verify: `git diff openspec/specs openspec/config.yaml` shows only those two edits; `openspec validate --specs --strict` passes; `npm test` and `npm run build:release` pass; commit group 3.

## 4. Whole-tree checks (Decision 8)

- [x] 4.1 `git grep -n -i -E "copilot agents|copilot-agents|obsidian-github-copilot-integration" -- . ':!openspec/changes'` lists only: ADR 0003 line 13, the README History line, the Go2Engle links in README Credits (the original plugin's repo name), the old-folder names inside the ADR 0008/0009 decision text, ADR 0025 line 25 (a rejected alternative), `openspec/config.yaml:8` and `openspec/specs/vault-tools/spec.md:5` (the reworded Purpose keeps "Copilot agents"). Verify: record the list here. Result (2026-12-07): README.md:8, :82 (History), :95 (Credits, Go2Engle link); ADR 0003:13; ADR 0008:13-16; ADR 0009:15-17; ADR 0025:25; manifest.json:6; package.json:4; openspec/config.yaml:8; vault-tools spec.md:5. Not named in the list above: README.md:8, manifest.json:6 and package.json:4. All three are the generic "GitHub Copilot agents" in text that design.md prescribes (README outline 2, Decision 2).
- [x] 4.2 Every relative link in `README.md`, `AGENTS.md`, `docs/ui-checks.md`, `docs/architecture.md` and the two ADRs resolves to a file (a short scratchpad script, not committed). Verify: record the count of links checked and that none is broken. Result (2026-12-07): 58 relative links in 6 files, none broken.
- [x] 4.3 `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`. Verify: all pass; record the test count here. Result (2026-12-07): npm test 2508/2508 (2502 before this change), lint and typecheck clean. `node build.js` and `npm run build:release` pass; the copy step of `npm run build` was not run, because the APPLY brief forbids touching the dev vault (VERIFY runs it in 5.1).

## 5. Checks in Obsidian (run in VERIFY)

- [ ] 5.1 Dev Obsidian (AGENTS.md, UI checks; if another dev instance runs, set `DEV_OBSIDIAN_PORT` and `DEV_OBSIDIAN_USER_DATA`, runbook 3a): `npm run build`, `npm run dev:obsidian -- reload`, open Settings → Community plugins. Verify: the list shows **Kinetic** with the description of Decision 2; screenshot `.ui-checks/rename-kinetic-docs-description.png`; `browser_console_messages` shows no plugin errors.
- [ ] 5.2 Q1's two facts the code cannot settle: after one approved MCP tool call in the dev Obsidian, read `~/.copilot/permissions-config.json` (do not edit) and confirm it has no entry for the plugin's working directory; list `~/.copilot` read-only and confirm it exists. Verify: record both here. (human): Christoph reads the README at gate V.

## Workflow follow-up

- VERIFY runs `openspec-verify-change` and groups 4 and 5; gate V waits for Christoph's go; ARCHIVE syncs nothing (`skip_specs`) and opens the draft PR into `release/1.5`.
- After merge (WRAP-UP): known-gaps rows for the gap found (no README screenshot, open) and the two found and fixed here (vault-tools Purpose, `openspec/config.yaml` context); user guide links switch at the cut-over.
