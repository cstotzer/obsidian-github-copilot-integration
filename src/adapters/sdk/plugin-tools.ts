// Plugin tools on the SDK (ADR 0022; design.md of vault-read-tools,
// Decision 3): a core PluginTool becomes an SDK tool definition. The handler
// guard turns an exception into a failure result and an error line, because
// a thrown message never reaches the model (probe 1).

import type { Tool, ToolInvocation, ToolResultObject } from '@microsoft/copilot-sdk';
import type { Log } from '../../core/diagnostics/logger';
import type { PluginTool, PluginToolResult } from '../../core/ports/copilot-runtime';

/** What the model gets when a handler throws. */
export const FAILED_INSIDE_FOR_MODEL = 'The tool failed inside the plugin. Tell the user; do not retry.';
/** The short reason the transcript's block shows for it. */
export const FAILED_INSIDE_REASON = 'failed inside the plugin';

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
export function toSdkTool(tool: PluginTool, log: Log): Tool {
  const read = tool.access === 'read';
  return {
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
    ...(read ? { skipPermission: true } : {}),
    defer: 'never',
    idempotent: read,
    handler: async (args: unknown, invocation: ToolInvocation): Promise<ToolResultObject> => {
      try {
        return toSdkResult(await tool.handler(args, { toolCallId: invocation?.toolCallId ?? '' }));
      } catch (error) {
        log.error(`${tool.name} failed inside the plugin`, error);
        return toSdkResult({ ok: false, forModel: FAILED_INSIDE_FOR_MODEL, reason: FAILED_INSIDE_REASON });
      }
    },
  };
}
