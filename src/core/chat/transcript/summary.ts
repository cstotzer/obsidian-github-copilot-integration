// One-line summaries of tool calls (chat-transcript design.md Decision 3): the
// tool's title when the CLI gives one, else its main argument shortened to 80
// characters, else its name. The main argument depends on the kind of tool.

export const SUMMARY_MAX = 80;

/** Argument names that hold a tool's main argument, in the order they are tried. */
const MAIN_ARGUMENT_KEYS = ['command', 'pattern', 'path', 'file_path', 'filePath', 'url', 'description', 'query', 'prompt'];
/** Argument names that hold a path, shortened to their last two segments. */
const PATH_KEYS = new Set(['path', 'file_path', 'filePath']);

export interface ToolSummaryInput {
  toolName: string;
  title?: string;
  arguments?: unknown;
  /** The shell command as the CLI shows it. */
  command?: string;
}

export interface ToolSummary {
  summary: string;
  mainArg?: string;
  /** The main argument came from a path key (note-links: the row may link it to its vault file). */
  mainArgIsPath?: true;
  /** All arguments as formatted JSON; absent when there are none. */
  argsText?: string;
}

/** The last two segments of a path, at `/` or `\`: `…/notes/today.md`. */
export function shortenPath(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= 2) return path;
  return `…/${parts.slice(-2).join('/')}`;
}

/** A note link as the main argument: `[[Plan]]`, `![[Plan#Goals|text]]` (note-link-tools: the row shows it whole). */
export function isWrappedLink(value: string): boolean {
  return /^!?\[\[[\s\S]*\]\]$/.test(value.trim());
}

/** One line, at most `max` characters, with an ellipsis when cut. */
export function oneLine(text: string, max = SUMMARY_MAX): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function mainArgument(args: unknown, command?: string): { value: string; key?: string } | undefined {
  if (command) return { value: command, key: 'command' };
  if (typeof args === 'string') return args ? { value: args } : undefined;
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return undefined;
  const record = args as Record<string, unknown>;
  for (const key of MAIN_ARGUMENT_KEYS) {
    const value = record[key];
    if (typeof value === 'string' && value) return { value, key };
  }
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'string' && value) return { value, key };
  }
  return undefined;
}

function formatArguments(args: unknown): string | undefined {
  if (args === undefined || args === null) return undefined;
  if (typeof args === 'string') return args;
  try {
    const text = JSON.stringify(args, null, 2);
    return text === '{}' || text === '[]' ? undefined : text;
  } catch {
    return String(args);
  }
}

export function toolSummary(input: ToolSummaryInput): ToolSummary {
  const main = mainArgument(input.arguments, input.command);
  const argsText = formatArguments(input.arguments);
  const isPath = !!main?.key && PATH_KEYS.has(main.key);
  const shown = main ? (isPath && !isWrappedLink(main.value) ? shortenPath(main.value) : main.value) : undefined;
  const summary = input.title ? oneLine(input.title) : shown ? oneLine(shown) : input.toolName;
  return {
    summary,
    ...(main ? { mainArg: main.value } : {}),
    ...(isPath ? { mainArgIsPath: true as const } : {}),
    ...(argsText !== undefined ? { argsText } : {}),
  };
}
