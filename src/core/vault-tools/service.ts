// VaultTools (vault-tools; design.md of vault-read-tools, Decisions 3 and 8,
// and of vault-write-tools, Decisions 3 and 6, and of vault-undo, Decision 1):
// the read and write tools on one port, log and live settings, the one store
// of pending write plans and the undo journal of applied writes. Every new chat
// session gets the read tools and the Notes Explorer sub-agent (notes-explorer-agent);
// the write tools only while "Agents can change notes" is on (vault-write-toggle,
// Decision 1). The write handlers check the setting on every call, so open
// sessions have their writes refused when it is off.

import type { Log } from '../diagnostics/logger';
import type { ToolRule } from '../permissions/types';
import type { AgentDefinition, PluginTool } from '../ports/copilot-runtime';
import type { VaultPort } from '../ports/vault';
import { scopeOf, type VaultToolContext } from './context';
import { UndoJournal } from './journal';
import { UndoNotes } from './undo-notes';
import { PendingWrites } from './pending';
import { NOTES_EXPLORER } from './notes-explorer';
import { notePathForDisplay } from './note-ref';
import { LIST_FOLDER, READ_NOTE, listFolderTool, readNoteTool } from './read-tools';
import { SEARCH_NOTES, searchNotesTool } from './search';
import { checkPath } from './scope';
import type { VaultToolsSettings } from './settings';
import { createNoteTool, editNoteTool, writeRules } from './write-tools';

export interface VaultToolsOptions {
  port: VaultPort;
  /** The `vault-tools` log. */
  log: Log;
  /** The live settings section (ADR 0012: never a copy). */
  settings(): VaultToolsSettings;
  now?: () => number;
  yieldNow?: () => Promise<void>;
  /** Whether a conversation still exists, for the undo notes (vault-undo Decision 7). Default: always. */
  conversationExists?: (conversationId: string) => boolean;
}

/** Where rules are registered (`plugin.toolRules`). */
export interface ToolRuleSink {
  register(rule: ToolRule): void;
}

const pathOf = (args: unknown): string | undefined => {
  const path = typeof args === 'object' && args !== null ? (args as { path?: unknown }).path : undefined;
  return typeof path === 'string' ? path : undefined;
};

/** A search's main argument: the query's length, never its text. */
export function describeSearch(args: unknown): { mainArg?: string } {
  const query = typeof args === 'object' && args !== null ? (args as { query?: unknown }).query : undefined;
  return typeof query === 'string' ? { mainArg: `query of ${query.length} characters` } : {};
}

export class VaultTools {
  private readonly all: readonly PluginTool[];
  private readonly ctx: VaultToolContext;
  /** Plans waiting for their approved write; one per plugin (tool call ids are unique across sessions). */
  private readonly pending = new PendingWrites();
  /** Applied writes of this plugin instance, for undo (vault-undo); empty after a reload. */
  readonly journal: UndoJournal;
  /** Notes that tell the agent about an undo with the conversation's next message (vault-undo). */
  readonly undoNotes: UndoNotes;

  constructor(private readonly options: VaultToolsOptions) {
    const ctx: VaultToolContext = (this.ctx = {
      port: options.port,
      log: options.log,
      settings: options.settings,
      now: options.now ?? (() => Date.now()),
      yieldNow: options.yieldNow ?? (() => new Promise((resolve) => setTimeout(resolve, 0))),
    });
    this.undoNotes = new UndoNotes({ log: options.log, conversationExists: options.conversationExists });
    this.journal = new UndoJournal({ port: options.port, log: options.log, now: ctx.now, onUndone: (entry) => this.undoNotes.queue(entry) });
    this.all = Object.freeze([
      readNoteTool(ctx), listFolderTool(ctx), searchNotesTool(ctx),
      createNoteTool(ctx, this.pending, this.journal), editNoteTool(ctx, this.pending, this.journal),
    ]);
  }

  /** How many write plans wait for their handler (tests and diagnostics). */
  get pendingWrites(): number {
    return this.pending.size;
  }

  /** "Agents can change notes", read live. */
  get writesEnabled(): boolean {
    return this.options.settings().vaultWriteToolsEnabled;
  }

  /** Whether the read tool may read the note at `path` now (the scope check of vault_read_note, without a log line): a context reference needs it (vault-context). */
  canReadNote(path: string): boolean {
    return checkPath(path, 'note', scopeOf(this.ctx)).ok;
  }

  /** The note's link text from the vault root, without `.md` (a context item names its note by it); the path without `.md` when the port cannot say. */
  linkTextOf(path: string): string {
    try {
      return this.ctx.port.linkTextOf(path);
    } catch {
      return path.replace(/\.md$/i, '');
    }
  }

  /** The tools for a new chat session: the three read tools, and the two write tools while note changes are on. */
  tools(): readonly PluginTool[] {
    return this.writesEnabled ? this.all : this.all.filter((tool) => tool.access === 'read');
  }

  /** The sub-agents for a new chat session (ADR 0024): the Notes Explorer, whatever the setting. */
  agents(): readonly AgentDefinition[] {
    return [NOTES_EXPLORER];
  }

  /** Registers one rule per tool (read rules, and write rules with prepare and release), whatever the setting; a second call throws (one owner per name). */
  registerRules(registry: ToolRuleSink): void {
    registry.register({ name: LIST_FOLDER, access: 'read', describe: (args) => { const path = pathOf(args); return path === undefined ? {} : { mainArg: path }; } });
    // A link shows as the note it resolves to, unless that note is outside the scope (note-link-tools, Decision 9).
    registry.register({
      name: READ_NOTE,
      access: 'read',
      describe: (args) => {
        const path = pathOf(args);
        return path === undefined ? {} : { mainArg: notePathForDisplay(this.ctx.port, scopeOf(this.ctx), path) };
      },
    });
    registry.register({ name: SEARCH_NOTES, access: 'read', describe: describeSearch });
    for (const rule of writeRules(this.ctx, this.pending)) registry.register(rule);
  }
}
