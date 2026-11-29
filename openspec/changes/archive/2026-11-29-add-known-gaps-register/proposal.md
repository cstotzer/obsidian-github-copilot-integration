# Proposal

## Why

Known gaps are recorded in the gap tables of the two baseline proposals (`baseline-settings-runtime-chat`, `baseline-history-context-actions`). Both are archived, and archived changes are not edited. So the tables can't show which gaps are fixed, which are in progress, or notes added later. One such note already exists for F17: the restart hint that `plugin-settings-tab` adds to the actions description has to go when F17 is fixed. Changes need one living place to look up and update known gaps.

## What Changes

- **New `docs/known-gaps.md`.** A living register of known gaps, built from the gap tables of both baseline proposals, with the columns ID, capability, current behaviour, fixed by and status. The archived proposals stay unchanged.
  - Status reflects the changes archived so far: `plugin-settings-store` fixed F2 (rest) for plugin-settings, part of F16 and the change events. `plugin-settings-tab` is in progress for the rest of F16 and the tab sections.
  - F17 carries the note "also remove the restart hint from the actions description; restore should match built-ins by stable id once F17 adds them". F9 carries the decision that Reconnect's place is settled together with making it always visible.
- **A rule in `openspec/config.yaml`** (proposal and archive): a change that fixes or adds a known gap updates `docs/known-gaps.md`, and archived changes are never edited.
- **Links:** the register is listed in `AGENTS.md` ("Where things are") and in a new "Related documents" table in `docs/product-spec.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. This is a docs and workflow change. No capability behaviour changes, so the change sets `skip_specs: true`. It touches no settings (plugin-settings) and no log output (diagnostics-logging).

## Out of scope

- Fixing any gap.
- Editing the archived baseline proposals.
- Gaps that are not in the baseline gap tables (for example the review findings without behaviour, F22, F24 and F25). A later change can add them under the new rule.
- Updating the shared product-spec doc that `docs/product-spec.md` is a snapshot of.

## Impact

- New: `docs/known-gaps.md`.
- Changed: `openspec/config.yaml`, `AGENTS.md`, `docs/product-spec.md`.
- No code and no tests change.
