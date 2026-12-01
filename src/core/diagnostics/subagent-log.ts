// What the debug lines show of a sub-agent call (vault-tools, "Vault tool
// calls are logged without note content"; design.md of vault-read-tools,
// Decision 9): the prompt the main agent writes for a sub-agent, and the
// sub-agent's reply, can quote notes. Used by `chat-session`'s tool lines and
// `tool-permissions`' "Arguments" line.

/**
 * Built-ins whose output is a sub-agent's reply, which can quote or paraphrase
 * notes the sub-agent read with the vault tools: their output is logged as its
 * length only (vault-tools, "Vault tool calls are logged without note content").
 */
export const SUBAGENT_OUTPUT_TOOLS: ReadonlySet<string> = new Set(['task', 'read_agent', 'write_agent']);

/** Built-ins whose arguments carry text the main agent writes for a sub-agent (a prompt, a message). */
export const SUBAGENT_PROMPT_TOOLS: ReadonlySet<string> = new Set(['task', 'write_agent']);

/** Short labels and ids of those arguments that are logged as they are; every other text is logged as its length. */
const SUBAGENT_LABEL_FIELDS: ReadonlySet<string> = new Set(['name', 'agent_type', 'mode', 'agent_id']);
/** The fields that hold the text sent to the sub-agent. */
const SUBAGENT_PROMPT_FIELDS: ReadonlySet<string> = new Set(['prompt', 'message']);

const characters = (text: string) => `${text.length.toLocaleString('en-US')} characters`;

/**
 * A sub-agent call's arguments for the debug line: labels and ids as they are,
 * the prompt as `[sub-agent prompt: N characters]`, any other text (the
 * description too: the main agent writes it freely) as `[N characters]`.
 */
export function subagentArguments(args: unknown): unknown {
  if (typeof args === 'string') return `[sub-agent prompt: ${characters(args)}]`;
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return args;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args as Record<string, unknown>)) {
    if (SUBAGENT_LABEL_FIELDS.has(key) || (typeof value !== 'string' && (typeof value !== 'object' || value === null))) result[key] = value;
    else if (typeof value === 'string') result[key] = SUBAGENT_PROMPT_FIELDS.has(key) ? `[sub-agent prompt: ${characters(value)}]` : `[${characters(value)}]`;
    else result[key] = `[${characters(JSON.stringify(value) ?? '')}]`;
  }
  return result;
}

/** `[sub-agent output: 1,234 characters]` */
export function subagentOutputLength(output: string): string {
  return `[sub-agent output: ${output.length.toLocaleString('en-US')} characters]`;
}

