// Which commands the menu lists for what is typed (chat-commands, slash-menu
// design.md Decision 1). A plain matcher: prefix of a name or alias first, then
// names, aliases or descriptions that contain the text. Pure.

import { SOURCE_ORDER, commandAvailability, type Availability, type Command, type CommandState } from './registry';

/** The most rows the menu shows. */
export const MENU_LIMIT = 10;

export interface CommandMatch {
  command: Command;
  availability: Availability;
}

const bySourceThenName = (a: Command, b: Command): number =>
  SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

export function matchCommands(list: readonly Command[], typed: string, state: CommandState, limit = MENU_LIMIT): CommandMatch[] {
  const text = typed.toLowerCase();
  const names = (command: Command): string[] => [command.name, ...command.aliases].map((n) => n.toLowerCase());
  const prefix = list.filter((command) => names(command).some((n) => n.startsWith(text)));
  const rest = list.filter((command) => !prefix.includes(command)
    && (names(command).some((n) => n.includes(text)) || command.description.toLowerCase().includes(text)));
  return [...prefix.sort(bySourceThenName), ...rest.sort(bySourceThenName)]
    .slice(0, limit)
    .map((command) => ({ command, availability: commandAvailability(command, state) }));
}
