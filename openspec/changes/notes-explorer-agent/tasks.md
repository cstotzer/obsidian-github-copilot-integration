# Tasks

## 1. ADR and tests first

- [x] 1.1 Write `docs/adr/0024-agents-skills-and-instructions-reach-the-cli-as-data.md` from design.md Decision 6 (template `docs/adr/template.md`), add its row to `docs/adr/README.md`, and make design.md Decision 6 link to the file instead of holding the text. Verify: the file exists, the README row links to it, and `npm run lint` passes.
- [x] 1.2 `tests/sdk-copilot-runtime.test.cjs`, new tests (red first). (a) A chat session with `agents: [def]` and `hiddenBuiltinAgents: ['explore']` gets `config.agents` = `{ definitions: [{ name, displayName, description, prompt, tools, infer: true }], excludedBuiltinAgents: ['explore'] }`, with no `model` key and `tools` a copy of the list. (b) A chat session with only `hiddenBuiltinAgents` gets `excludedBuiltinAgents` and no `definitions`. (c) A chat session with neither has no `agents` key. (d) An action session with both has no `agents` key. (e) `resumeSession` maps the same way. Verify: the tests fail on the current code.
- [x] 1.3 `tests/vault-tools-service.test.cjs`, new tests (red first). `agents()` returns one definition `notes-explorer` / "Notes Explorer" while the setting is on and `[]` while it is off, read live. Its `tools` equal exactly `vault_read_note`, `vault_list_folder` and `vault_search_notes`, all of them names in `tools()`, with no write tool. Its prompt ends with `CHAT_NOTE_LINKS_INSTRUCTION`, and its description mentions notes. Verify: the tests fail on the current code.
- [x] 1.4 `tests/chat-session-manager.test.cjs`, new tests (red first). A new session passes the `agents` provider's list and `hiddenBuiltinAgents: ['explore']` to `createSession`, with the provider giving the agent and with it empty (vault tools off). With no `agents` option, `agents` is `[]` and `explore` is still hidden. The "Session created" debug line (recording Log fake) has `agents: ['notes-explorer']` and `hiddenBuiltinAgents: ['explore']`, and no part of the agent's prompt or description. At info there is no such line. Verify: the tests fail on the current code. `npm test` runs (only the new tests fail).

## 2. Code

- [x] 2.1 `src/core/ports/copilot-runtime.ts`: `AgentDefinition`, `SessionOptions.agents` and `SessionOptions.hiddenBuiltinAgents` (design.md Decision 1). `src/adapters/sdk/copilot-runtime.ts`: `sessionConfig()` maps them for chat sessions only (Decision 2). Verify: the 1.2 tests pass, and `npm run typecheck` passes.
- [x] 2.2 `src/core/vault-tools/notes-explorer.ts` (`NOTES_EXPLORER`, Decision 3) and `VaultTools.agents()`. Verify: the 1.3 tests pass.
- [x] 2.3 `src/core/chat-session/session-manager.ts`: `CHAT_HIDDEN_BUILTIN_AGENTS`, the `agents` option and the two log fields (Decision 4, Logging). `src/chatView.ts`: wire `agents: () => plugin.vaultTools?.agents() ?? []`. Add the new import to the `mocks` of the tests that load `chatView.ts` or `main.ts`, if one needs a stub. Verify: the 1.4 tests pass.
- [x] 2.4 Verify the group: `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` all pass.

## 3. Integration tests (opt-in, signed-in CLI)

- [x] 3.1 `tests-integration/vault-tools.test.cjs`: `openSession` passes `agents: world.vaultTools.agents()` and `hiddenBuiltinAgents: CHAT_HIDDEN_BUILTIN_AGENTS`, as the chat does, and gets an option for vault tools off.
  - (a) The case "a sub-agent started with task reads a note…" becomes "a sub-agent started without a named type reads the note through the vault tools". Prompt: "Use a sub-agent to find which note mentions the code word <token> and report it." Assert: a `hook:task` request was answered; the sub-agent is `notes-explorer`; it made at least one successful vault read-tool call (any of the three) carrying its `agentId`; no vault permission request; the reply contains `Projects/Plan`.
  - (b) New case: `rpc.agent.list({ includeBuiltInAgents: true })` lists `notes-explorer` with exactly the three read tools and no `explore`. With vault tools off, it lists neither.
  - (c) The write case "a sub-agent's edit asks inside its block…" keeps `agent_type "general-purpose"`: the Notes Explorer cannot write.

  Verify: `npm run test:integration` passes for this file (task 3.3).
- [x] 3.2 `tests-integration/tool-permissions.test.cjs`: new case "an agent's tool list does not widen the chat filter" (design.md P3). An inline agent names `view`, `bash`, `glob`, `grep` and the read tools. It is started with `agent_type`, its task is to read a file written into the plugin's working directory, and its `task` card is allowed. Assert: no `view`, `bash`, `glob` or `grep` tool start; no `read` or `shell` permission request; the file's token is not in the reply. Do not assert on `agent.list` or `subagent.selected` tool lists (they show the authored list). Add the case to the CLI-update re-check comment at the top of the file. Verify: task 3.3.
- [x] 3.3 Run `npm run test:integration` (CLI 1.0.117, signed in) for `vault-tools.test.cjs` and `tool-permissions.test.cjs`. Record the CLI version, the pass counts and the `t.diagnostic` agent types here. Then verify the group: `npm test` and `npm run build:release` pass.

  Result (2026-12-02, macOS, CLI 1.0.117, protocol 4, signed in): `node --test tests-integration/vault-tools.test.cjs tests-integration/tool-permissions.test.cjs`: 17 tests, 16 pass, 0 fail, 1 skipped (the opt-in 6-minute url case). Agent types (`t.diagnostic`): the note case `["notes-explorer"]`; the P3 case `["wide-probe"]`, with tools `["task"]` and requests `["hook:task"]` only. `agent.list` with built-ins: vault tools on `task, general-purpose, rubber-duck, code-review, research, security-review, notes-explorer`; off the same without `notes-explorer`; `explore` in neither. `npm test` (1230 pass) and `npm run build:release` pass.

  Found while running: the first run of the P3 case failed once with no `task` call (no sub-agent started; the reply was not logged then). Two later replies refused to "disclose a token", so the prompt and file now say "probe word" instead of "token", and the case logs the reply (with the word masked). After that change: 4 of 4 runs passed (3 alone, 1 in the full run). The P3 case asserts that `wide-probe` started, so a model that does not delegate fails it rather than passing it vacuously.

## 4. Docs

- [ ] 4.1 `docs/architecture.md`: the plugin-tools and SDK adapter entries name `SessionOptions.agents` and `hiddenBuiltinAgents`, the mapping to `agents.definitions` and `excludedBuiltinAgents` (chat only), the Notes Explorer in `core/vault-tools/notes-explorer.ts` with `VaultTools.agents()`, and the hidden `explore`. `AGENTS.md`, the SDK-patches pitfall: after every CLI update also re-check the P3 case and the list of built-in agents (ADR 0024). `docs/known-gaps.md`: the `explore` row becomes `fixed (notes-explorer-agent)`, with the cause and the P1–P3 results in its notes. Verify: `npm test` and `npm run build:release` pass.

## 5. Manual checks (Obsidian CLI, dev vault)

Before the checks: `obsidian eval code="app.vault.getName()"` names the dev vault that `copy-to-obsidian.sh` copies into (stop and ask otherwise). Then `npm run build`, `obsidian plugin:reload id=copilot-agents`, and `obsidian dev:errors` shows no errors. Use two dev-vault notes that each hold one fact the question needs. Record the steps, the notes used and the results here.

- [ ] 5.1 Vault tools on, debug log level. Open the chat (`copilot-agents:open-copilot-chat`) and send a question that needs both notes, e.g. "Use a sub-agent to compare what <note A> and <note B> say about <topic>." Expected: an approval card for `task` appears (check through DOM queries in `eval`). After Allow once (clicked through `eval`), the transcript shows a sub-agent block labelled "Notes Explorer" with `vault_search_notes`/`vault_read_note` rows inside it and no card for them. The reply links both notes as wikilinks. The log has "Session created" with `notes-explorer` and `explore`. Take a screenshot with `obsidian dev:screenshot`. `obsidian dev:console level=error` shows nothing new.
- [ ] 5.2 Turn "Vault tools in chat" off through the settings UI (human; agents do not change settings through `eval`). Start a new conversation and send the same question. Expected: no "Notes Explorer" block. The log's "Session created" line names no agent and names `explore`, and no sub-agent block shows vault tool rows. Then turn the setting back on (human).

## Workflow follow-up

- Run `openspec validate notes-explorer-agent --type change --strict`, then `openspec-verify-change`, and again after every fix.
- Archive only when verify reports no critical issues and every warning is fixed or accepted by the human. Before archiving, check that the capability table in `docs/product-spec.md` and `docs/known-gaps.md` are still accurate.
