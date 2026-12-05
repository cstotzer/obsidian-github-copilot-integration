// Rules for the plugin's own tools (tool-permissions, design.md Decision 3).
// A plugin tool, read or write, is allowed by its rule (the write tools check
// the toggle and the scope in their handlers, ADR 0037). One owner per tool:
// a name registers once.

import type { ToolRule } from './types';

/** What the policy needs from the registry. */
export interface ToolRuleLookup {
  lookup(name: string): ToolRule | undefined;
}

export class ToolRuleRegistry implements ToolRuleLookup {
  private readonly rules = new Map<string, ToolRule>();

  /** Throws when a rule for the name exists already. */
  register(rule: ToolRule): void {
    if (this.rules.has(rule.name)) throw new Error(`A tool rule for '${rule.name}' is registered already.`);
    this.rules.set(rule.name, rule);
  }

  lookup(name: string): ToolRule | undefined {
    return this.rules.get(name);
  }

  /** The rule's display details for a call; empty without a rule or a describe. */
  describe(name: string, args: unknown): { mainArg?: string; mainArgNote?: string } {
    return this.rules.get(name)?.describe?.(args) ?? {};
  }
}
