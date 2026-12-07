# Proposal: rename-kinetic-docs

## Why

The plugin is Kinetic since `rename-kinetic-runtime` (PR #64, id `kinetic`) and its CSS names since `rename-kinetic-css` (PR #67), but the README still says *Copilot Agents*, lists the 1.x feature set, names a CLI floor of v0.0.409 and Obsidian 1.0.0, and lacks the disclosures the Obsidian developer policies ask for before a directory submission. The manifest description promises "your approval for every step", which is wrong since ADR 0037: while "Agents can change notes" is on, note writes apply without a card and are reviewed afterwards in Changed notes. This is step 3 of the Kinetic 0.x launch, before the cut-over to the fresh repo `cstotzer/obsidian-kinetic-plugin`. Christoph accepted the 8 docs picks on 2026-12-07 (design.md, Decisions 1 to 8).

## What Changes

- **Description** in `manifest.json` and `package.json`: "Run GitHub Copilot agents in your vault: chat with your notes, let agents read and edit them, and review each change they make." (127 characters). This is the only text the user sees in Obsidian (Settings → Community plugins). No other manifest field changes; no version bump.
- **Test** `tests/manifest.test.cjs`: the description follows Obsidian's rules (at most 250 characters, ends with a period, no emoji, does not start with "This plugin"), does not promise approval for every step, and `package.json` carries the same text (design.md Q3).
- **README rewritten short for 0.x** from the outline in design.md: title Kinetic and a tagline naming the sister plugin Latent, the independence line, what the plugin does today (checked against `openspec/specs/`), requirements (Obsidian desktop 1.11.4, Copilot CLI 1.0.117, a Copilot subscription, `copilot login`), install through BRAT, the policy disclosures (network, account, files and processes outside the vault, no telemetry; design.md Q1), the CSS snippet note (`kinetic-*`), a History line, developer setup, a link to `docs/architecture.md` instead of "Technical Details", Credits (with the "vibe coded" note folded in) and License.
- **`demo.gif` removed** (file and reference): it shows the old UI.
- **Repo links** in the README point at `cstotzer/obsidian-kinetic-plugin` (dead until the cut-over; accepted). The downloads badge queries `kinetic`. The links to the original plugin (Go2Engle) stay; the History line names the old repo on purpose. `package.json` has no `repository`, `bugs` or `homepage` field, so nothing changes there.
- **Other docs:** AGENTS.md (Project line names Kinetic, reload line `id=kinetic`), `docs/ui-checks.md` line 25, `docs/architecture.md` lines 36, 40 (the local-storage key `kinetic-open-reviews`) and 180, and one short dated note each in ADRs 0008, 0009 and 0025 with the `kinetic` folder; their decision text stays. ADR 0003 stays.

**Out of scope** (named so nobody does them here):
- any code or test change beyond the two `description` strings and the new manifest test (no existing test asserts the old description: `git grep "approval for every step" -- tests src` finds nothing);
- `openspec/specs/` (no delta), `openspec/config.yaml`, archived changes, ADR decision text, ADR 0003;
- the user guide, `known-gaps.md` and the other PM files (WRAP-UP after the merge; cut-over);
- the cut-over itself, the new repo, releases, versions, BRAT entries;
- a new screenshot or GIF;
- the fork approval from Chris Engle (Christoph).

**Settings (plugin-settings):** none added, renamed or removed. **Log output (diagnostics-logging):** none; no log points.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. No requirement in `openspec/specs/` is about the README, the repo docs or the manifest description (checked: `git grep -n -i -E "readme|manifest|description" -- openspec/specs` finds no requirement about them), and the plugin's behaviour does not change. The change sets `skip_specs: true` in `.openspec.yaml` (Decision 1), as `rename-kinetic-css` did.

## Known gaps

- **Fixes:** none. No row of the known-gaps register is about the README or the description (checked 2026-12-07); the `minAppVersion` row is about the code floor and was fixed by PR #64.
- **Partly fixes:** none.
- **Finds:**
  - *README has no screenshot* (new, open): `demo.gif` is removed because it shows the old UI; a current screenshot or GIF is for later.
  - *vault-tools spec Purpose still says every change is approved by the user* (new, open): `openspec/specs/vault-tools/spec.md` line 5 predates ADR 0037. It is the spec's Purpose, not a requirement; out of scope here (no spec delta).
  - *`openspec/config.yaml` context lists custom agents and Smart Connections* (new, open, minor): the product context names capabilities that are not built yet; harmless for planning, but the README must not repeat it (design.md Q2).

## Impact

- `README.md` (rewritten), `demo.gif` (deleted), `manifest.json` and `package.json` (`description` only), new `tests/manifest.test.cjs`.
- `AGENTS.md` (2 lines), `docs/ui-checks.md` (1 line), `docs/architecture.md` (3 lines), `docs/adr/0008-…`, `0009-…`, `0025-…` (one note each).
- No code under `src/`, no new dependency, no new folder, no structure change.
