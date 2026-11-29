# 0018. The plugin ends only processes it can prove it started

- Status: Proposed
- Date: 2026-11-29
- Capabilities: runtime-connection; mcp-servers (the CLI's MCP servers are its child processes)

## Context

Obsidian does not await `onunload()`. After a reload or a quit, the Copilot CLI the plugin started can keep running: on Windows a reload left pid 27964 running next to the new CLI (2026-11-29). Measured on macOS the same day, a stdio CLI ends when its parent dies, but a TCP CLI does not, and Windows always uses TCP. Neither the CLI nor the SDK offers an option that ties the CLI to its parent.

The next plugin instance can end such a CLI, but only through its process id. Process ids are reused. Ending the wrong process would hit an unrelated program on the user's machine, which is far worse than a leftover CLI.

## Decision

- **A record of what the plugin started.** At each spawn, the plugin writes the process id, its start time, the image it started and the vault into a PID file outside the vault, next to its log file (ADR 0008). It removes the entry when the process exits cleanly.
- **Two proofs before ending a process.** The plugin ends a recorded process only when both of these match the record:
  - the image name of the process with that id;
  - its start time, within 2 s.

  A process that fails either check, or whose start time can't be read, is never ended. It is logged at warn with the reason.
- **What is ended.** On Windows the whole process tree (`taskkill /T /F`), because a `.cmd` shim's `copilot.exe` is a grandchild and the CLI's MCP servers are its children. On macOS and Linux the recorded process (SIGTERM, then SIGKILL after 2 s).
- **When.** Only before the first CLI start after the plugin loads, never while a CLI of this instance runs.
- **Scope.** This applies to every process the plugin itself spawns and might end later, not only the CLI.

## Alternatives considered

- **End by image name only** (`taskkill /IM copilot.exe`). This would also end the user's own `copilot` sessions in a terminal.
- **End by process id only.** A reused id would hit another program.
- **Never end, only report.** Safe, but on Windows every reload adds a CLI that runs until the user ends it by hand.
- **Tie the CLI to Obsidian** (a Windows job object with kill-on-close, a parent-pid watch). This needs native code (`koffi` is external and unused) or a CLI feature that doesn't exist. It would remove the problem at its source, and stays a possible later step.

## Consequences

- A CLI left behind by a reload is ended at the next plugin start; one left by a quit runs until Obsidian starts again.
- Where the start time can't be read (on Windows it comes from PowerShell; see runtime-crash-recovery design.md), leftovers are reported, not ended.
- Ending the tree on Windows also ends the CLI's MCP servers, which belong to the leftover CLI anyway. mcp-servers must not expect them to outlive their CLI.
- A future change that spawns its own long-running processes records them the same way, or explains why not.
