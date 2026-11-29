# 0016. The default log file name carries a short id of the vault's path

- Status: Proposed
- Date: 2026-11-29
- Capabilities: diagnostics-logging
- Supersedes: the file-name part of ADR 0008 (`<vault-name>.log`). The rest of ADR 0008 (folder per OS, rotation, CLI level) stays.

## Context

ADR 0008 names the default log file after the vault: `<log folder>/<vault-name>.log`. The vault name is only the folder name, so two vaults with the same name in different places (`~/Work/Notes` and `~/Personal/Notes`, or a copied test vault) share one file. Obsidian can open both at once, each window with its own plugin instance, so:

- lines from both vaults interleave, and no line says which vault wrote it
- two writers rotate the same file, each counting its size on its own
  - on macOS and Linux, the writer that didn't rotate keeps appending to the renamed `.1`, so the 5 MB limit no longer holds
  - on Windows, the rename can fail while the other has the file open, and the plugin falls back to the developer console

Generic vault names ("Notes", "Obsidian", "Vault") make this common enough to fix before the first release of the log file.

## Decision

- The default file name is `<sanitised vault name>-<id>.log`, for example `Notes-3f2a1c.log`. The folder per OS stays as in ADR 0008.
- `<id>` is the first 6 hex characters of the SHA-256 of the vault's absolute path, as Obsidian's `FileSystemAdapter.getBasePath()` reports it, after normalising:
  - resolved to an absolute path
  - trailing separators removed
  - lower-cased on Windows and macOS, whose default file systems are case-insensitive
- The vault name stays in front, so users still find their file by name. The id only tells same-name vaults apart.
- When the adapter is not a `FileSystemAdapter` (not expected: the plugin is desktop-only), the name is `<sanitised vault name>.log`, as in ADR 0008.
- A custom log-file path is used as entered. The id applies only to the default.

## Alternatives considered

- **Keep `<vault-name>.log` (ADR 0008).** Nothing to build, but the problems above stay for same-name vaults.
- **Obsidian's internal vault id (`app.appId`).** It stays the same when the vault moves, but it is undocumented API, and the file name says nothing a user recognises.
- **Detect a clash with a lock file and only then add an id.** Readable names in the common case, but more code and new failure modes, such as a stale lock after a crash. The two vaults' file names would also depend on which vault opened first.
- **The full path, sanitised, as the file name.** Unique and readable, but long, and it exposes the folder structure in a file name.

## Consequences

- Same-name vaults get separate files, rotate independently, and have no shared writers.
- Moving or renaming the vault folder changes the id, so the log continues in a new file. The old file and its `.1` to `.3` stay until the user deletes them. Rotation still bounds each one, at about 20 MB per vault location.
- A synced vault gets a different id on each device when its path differs. That's harmless: logs are per device.
- 6 hex characters (24 bits) make an accidental clash between one user's vaults vanishingly unlikely. The id is not a security measure.
- ADR 0008's status becomes "Accepted; file name superseded by 0016" when this ADR is accepted.
