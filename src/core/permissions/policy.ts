// The permission policy (tool-permissions, design.md Decision 3, ADR 0021):
// one pure function that decides every request. No clock, no log; the broker
// logs and fails closed around it.

import { scopeFor, type SessionApprovals } from './approvals';
import { TOOL_DENIED_FEEDBACK, TOOL_NOT_AVAILABLE_FEEDBACK } from './feedback';
import type { ToolRuleLookup } from './rules';
import type { DenyRuleReason, PermissionAsk, PolicyOutcome, SessionKind } from './types';

export interface PolicyContext {
  kind: SessionKind;
  rules: ToolRuleLookup;
  approvals: SessionApprovals;
}

/** Raw kinds of tools the chat filter hides, besides shell, read, write and memory. */
const EXCLUDED_RAW_KINDS: ReadonlySet<string> = new Set([
  'workflow',
  'extension-management',
  'extension-launch',
  'extension-env-access',
]);

export function decide(ask: PermissionAsk, context: PolicyContext): PolicyOutcome {
  if (context.kind === 'action') return denied('action-session', TOOL_DENIED_FEEDBACK);

  const isWrite = ask.kind === 'custom-tool' && context.rules.lookup(ask.toolName)?.access === 'write';
  if (!isWrite && context.approvals.covers(ask)) return { type: 'allow', by: 'session-approval' };

  switch (ask.kind) {
    case 'url':
    case 'mcp':
      return askWithScope(ask);
    case 'hook':
      return ask.toolName === 'task' ? askWithScope(ask) : denied('unknown');
    case 'custom-tool': {
      const rule = context.rules.lookup(ask.toolName);
      if (!rule) return denied('unknown');
      return rule.access === 'read' ? { type: 'allow', by: 'rule' } : { type: 'ask' };
    }
    case 'shell':
    case 'read':
    case 'write':
    case 'memory':
      return denied('excluded');
    default:
      return denied(EXCLUDED_RAW_KINDS.has(ask.rawKind) ? 'excluded' : 'unknown');
  }
}

function askWithScope(ask: PermissionAsk): PolicyOutcome {
  const sessionScope = scopeFor(ask);
  return sessionScope ? { type: 'ask', sessionScope } : { type: 'ask' };
}

function denied(reason: DenyRuleReason, feedback = TOOL_NOT_AVAILABLE_FEEDBACK): PolicyOutcome {
  return { type: 'deny', by: 'rule', feedback, reason };
}
