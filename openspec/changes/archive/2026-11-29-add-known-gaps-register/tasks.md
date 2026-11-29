# Tasks

## 1. Register and rules

- [x] 1.1 Create `docs/known-gaps.md`:
  - a short header on how to use it (rule, status values)
  - one row for every row of both baseline gap tables (ID, capability, current behaviour, fixed by), with a status: `open`, `in progress (<change>)`, `partly fixed (<change>)` or `fixed (<change>)`
  - the F17 and F9 notes from the proposal

  Verify the row count equals the two tables together (20 + 18) and that `git diff --stat openspec/changes/archive/` is empty
- [x] 1.2 Add the rule to `openspec/config.yaml`, under `rules.proposal` and `operations.archive.guidance`: a change that fixes or adds a known gap updates `docs/known-gaps.md`; archived changes are never edited. Verify `openspec validate --all --strict` still passes
- [x] 1.3 Add `docs/known-gaps.md` to the "Where things are" table in `AGENTS.md` and to a new "Related documents" table in `docs/product-spec.md`. Verify both entries are present
- [x] 1.4 Run `npm run lint`, `npm test` and `npm run build:release`; all pass (no code changed)

## Check log

- 2026-11-29: `docs/known-gaps.md` is generated from the two archived tables with a script that reads them, so no row is lost. 38 rows: 18 from `baseline-settings-runtime-chat` and 20 from `baseline-history-context-actions`. 4 are not `open`: F2 (rest) twice, F16, and the change-events row. `git diff --stat openspec/changes/archive/` is empty.
- `docs/product-spec.md` had no related-documents table, so a "Related documents" table was added after the Overview. `docs/product-spec.md` is a snapshot of the shared doc, which is not updated here (out of scope).
- `openspec validate --all --strict`: 10 passed. Lint clean, 138 tests pass, the build is complete.

## Workflow follow-up

- Run `openspec validate add-known-gaps-register --strict` and the verify workflow; archive when clean.
