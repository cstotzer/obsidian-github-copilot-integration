// Plugin tools on the SDK (ADR 0022; design.md of vault-read-tools,
// Decision 3): a core PluginTool becomes an SDK tool definition. The handler
// guard turns an exception into a failure result and an error line, because
// a thrown message never reaches the model (probe 1). A failure's ending
// (refused or failed) goes to the session's endings sink, so the transcript
// shows it without reading the CLI's error text (tool-block-outcomes,
// Decision 4; ADR 0023).

import type { Tool, ToolInvocation, ToolResultObject } from '@microsoft/copilot-sdk';
import type { Log } from '../../core/diagnostics/logger';
import { endingFromToolResult, type EndingInfo, type EndingReasonCode } from '../../core/chat/transcript/ending';
import type { PluginTool, PluginToolResult } from '../../core/ports/copilot-runtime';

/** What the model gets when a handler throws. */
export const FAILED_INSIDE_FOR_MODEL = 'The tool failed inside the plugin. Tell the user; do not retry.';
/** The short reason the transcript's block shows for it. */
export const FAILED_INSIDE_REASON = 'failed inside the plugin';

/** A plugin tool call's ending, reported to its session. */
export interface PluginToolEnding {
  toolCallId: string;
  info: EndingInfo;
  reasonCode: EndingReasonCode;
}

/** One per session, created next to its broker: the plugin tools report here, the session listens. */
export class EndingsSink {
  private readonly listeners = new Set<(ending: PluginToolEnding) => void>();

  constructor(private readonly log: Log) {}

  subscribe(listener: (ending: PluginToolEnding) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  report(ending: PluginToolEnding): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(ending);
      } catch (error) {
        this.log.error('A tool ending listener failed', error);
      }
    }
  }
}

/** A plugin result as the SDK's result object; results never spill to a file (the session has no tool to read it). */
export function toSdkResult(result: PluginToolResult): ToolResultObject {
  return result.ok
    ? { resultType: 'success', textResultForLlm: result.text, skipLargeOutputProcessing: true }
    : { resultType: 'failure', textResultForLlm: result.forModel, error: result.reason, skipLargeOutputProcessing: true };
}

/**
 * The SDK definition of a plugin tool. Read tools skip the permission request
 * and are idempotent; write tools ask. `defer: 'never'`: always loaded, so the
 * model never needs tool search to find them. `log` is the tool's capability
 * log (`vault-tools`).
 */
export function toSdkTool(tool: PluginTool, log: Log, endings?: EndingsSink): Tool {
  const read = tool.access === 'read';
  return {
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
    ...(read ? { skipPermission: true } : {}),
    defer: 'never',
    idempotent: read,
    handler: async (args: unknown, invocation: ToolInvocation): Promise<ToolResultObject> => {
      const toolCallId = invocation?.toolCallId ?? '';
      let result: PluginToolResult;
      try {
        result = await tool.handler(args, { toolCallId });
      } catch (error) {
        log.error(`${tool.name} failed inside the plugin`, error);
        result = { ok: false, forModel: FAILED_INSIDE_FOR_MODEL, reason: FAILED_INSIDE_REASON };
      }
      const ending = endingFromToolResult(result);
      // Before the result returns, so the ending is there when the CLI's end arrives.
      if (ending && toolCallId) endings?.report({ toolCallId, ...ending });
      return toSdkResult(result);
    },
  };
}
