# 0013. One settings version, forward migrations, and no writes over data the plugin cannot handle

- Status: Accepted
- Date: 2026-11-29
- Capabilities: plugin-settings; every capability that renames, removes or restructures a setting

## Context

FR-15 asks that settings carry over when a new version renames or removes an option. The data file (`data.json`, written through Obsidian's `saveData`) has no version today, so nothing can tell which shape it has. Users also go back to older versions: BRAT testers switch between release candidates, and Obsidian Sync can bring data written by a newer plugin version on another device. If a plugin writes data it does not fully understand, it can destroy settings that the newer version needs.

## Decision

- **One version for the whole file.** The data file holds `settingsVersion`, a whole number. The version goes up only when a stored shape changes (a rename, a removal, a restructure), not with every plugin release. Data without it, or with a value that is not a whole number of 0 or more, is version 0. The first version is 1, and the migration from 0 to 1 only adds the number.
- **Forward migrations in core, step by step.** `src/core/settings/migrations.ts` lists one migration per step (`0 → 1`, `1 → 2`, …). Each is a pure function from the data at version N to the data at version N+1, and each comes with a test. There are no downgrade migrations.
- **Migrate on load and on every write, write only when saving.** Loading migrates in memory and writes nothing. Each save reads the file again, migrates what it read to the current version, applies the section being saved, and writes. So a file is never stamped with the new version while part of it still has the old shape.
- **Unknown keys are kept** at every level on every save.
- **No writes over data the plugin cannot handle.** The session becomes read-only in two cases: the file's version is higher than the plugin's, or the file cannot be read (the storage rejects). In both cases the plugin loads what it can and uses defaults for the rest. Saves still change the in-memory settings and send change events, but nothing is written until Obsidian restarts. The store reports why, as a core issue (`newer-version` with both version numbers, or `unreadable`). `main.ts` shows one notice. A save whose fresh read finds a newer version, or cannot read the file, also turns the session read-only and reports it. That save resolves without writing.

## Alternatives considered

- **A version per section.** This lets capabilities migrate on their own, but it needs one version check and one newer-version rule per section, and a cross-section move (a key changing sections) has no single place to live. One file, one number, is simpler. Sections still own their own steps inside a migration.
- **Write the migrated file on load.** That is an extra write at every first start after an update, and it makes a downgrade before any change already lossy. Writing on the next save gives the same result later.
- **With newer data, write only the keys this version knows.** Keys it knows may have changed meaning in the newer version. Writing them under the newer version number would make the file inconsistent for the newer plugin.
- **Refuse to load with newer or unreadable data.** The plugin would become useless until the user deletes or edits `data.json` by hand.

## Consequences

- Every change that renames, removes or restructures a stored setting adds a migration step and its test, and raises the version. A change that only adds a setting with a default needs no migration.
- A downgrade across a migration that renamed a key loses that setting in the older version: it sees the new key as unknown. The older version keeps the key, though (if it is at least the version that introduced this rule), so upgrading again restores it.
- In a read-only session, changes are lost at restart. The notice says so.
- Reloading settings when `data.json` changes on disk (`onExternalSettingsChange`) is not covered. A later change can build it on the same read and migrate path.
