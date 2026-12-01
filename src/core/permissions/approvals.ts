// Session approvals (tool-permissions, design.md Decision 3): what the user
// allowed "for this session", kept in core for one session and never saved.
// The CLI never holds an approval; each covered call still reaches the
// handler and is answered with approve-once.

import type { PermissionAsk, SessionScope } from './types';

/** The scope "Allow for this session" would add for this request; none for writes and other kinds. */
export function scopeFor(ask: PermissionAsk): SessionScope | undefined {
  switch (ask.kind) {
    case 'url': {
      const host = hostOf(ask.url);
      return host ? { type: 'url', host } : undefined;
    }
    case 'mcp':
      return ask.mcpServer && ask.mcpTool ? { type: 'mcp', server: ask.mcpServer, tool: ask.mcpTool } : undefined;
    case 'hook':
      return ask.toolName === 'task' ? { type: 'subagent' } : undefined;
    default:
      return undefined;
  }
}

/** The scope's name on the card's session button, e.g. "example.com". */
export function scopeLabel(scope: SessionScope): string {
  switch (scope.type) {
    case 'url':
      return scope.host;
    case 'mcp':
      return `${scope.tool} on ${scope.server}`;
    case 'subagent':
      return 'sub-agents';
  }
}

/** The session approvals of one session. */
export class SessionApprovals {
  private readonly hosts = new Set<string>();
  private readonly mcpTools = new Set<string>();
  private subagents = false;

  get size(): number {
    return this.hosts.size + this.mcpTools.size + (this.subagents ? 1 : 0);
  }

  add(scope: SessionScope): void {
    switch (scope.type) {
      case 'url':
        this.hosts.add(normalizeHost(scope.host));
        break;
      case 'mcp':
        this.mcpTools.add(mcpKey(scope.server, scope.tool));
        break;
      case 'subagent':
        this.subagents = true;
        break;
    }
  }

  /** Whether an earlier "Allow for this session" covers this request. */
  covers(ask: PermissionAsk): boolean {
    return this.match(ask) !== undefined;
  }

  /** The approved scope that covers this request, for its label; none if no approval covers it. */
  match(ask: PermissionAsk): SessionScope | undefined {
    switch (ask.kind) {
      case 'url': {
        const host = hostOf(ask.url);
        if (!host) return undefined;
        for (const approved of this.hosts) {
          if (host === approved || host.endsWith(`.${approved}`)) return { type: 'url', host: approved };
        }
        return undefined;
      }
      case 'mcp':
        return ask.mcpServer && ask.mcpTool && this.mcpTools.has(mcpKey(ask.mcpServer, ask.mcpTool))
          ? { type: 'mcp', server: ask.mcpServer, tool: ask.mcpTool }
          : undefined;
      case 'hook':
        return this.subagents && ask.toolName === 'task' ? { type: 'subagent' } : undefined;
      default:
        return undefined;
    }
  }
}

function hostOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const host = new URL(url).hostname;
    return host ? normalizeHost(host) : undefined;
  } catch {
    return undefined;
  }
}

function normalizeHost(host: string): string {
  return host.toLowerCase().replace(/\.$/, '');
}

function mcpKey(server: string, tool: string): string {
  return JSON.stringify([server, tool]);
}
