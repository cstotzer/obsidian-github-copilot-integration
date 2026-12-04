# tool-permissions Specification

## Purpose

Decides whether a tool call that a Copilot agent requests may run, so that no tool acts on the user's machine or vault without the user's consent.

## Requirements

### Requirement: A tool call that needs approval shows an approval card
When the policy asks the user about a tool call, the chat SHALL show an approval card right below that call's block, with a marker on the reply's line. The card SHALL show the tool's title and name and, for an MCP tool, its server and whether the server calls the tool read-only. It SHALL show the call's arguments, the main argument first, and the agent's stated reason when it gives one. The tool call SHALL NOT run until the card is answered.

#### Scenario: A web fetch
- **WHEN** the agent asks to fetch `https://example.com`
- **THEN** the reply shows the fetch's block and, below it, a card naming the web fetch tool with `https://example.com` as its first line
- **AND** nothing is fetched while the card waits

#### Scenario: An MCP tool the server marks read-only
- **WHEN** the agent calls an MCP tool whose server marks it as read-only
- **THEN** the card shows the server's name and a "read-only (server says)" label, and still waits for an answer

#### Scenario: A sub-agent's tool call
- **WHEN** a sub-agent's tool call needs approval
- **THEN** the card shows inside the sub-agent's block, below that call

### Requirement: The user allows once, allows for the session, or denies
An approval card SHALL offer Allow once, Deny and, when the policy allows it, Allow for this session. Allow once SHALL run this call only. Allow for this session SHALL run this call and every later call of the same scope in this conversation's session without a card, and SHALL name that scope. With the focus in the card, Enter SHALL allow once and Escape SHALL deny.

#### Scenario: Allow once
- **GIVEN** a card for a fetch of `https://example.com` is open
- **WHEN** the user clicks Allow once
- **THEN** the page is fetched, and a later fetch from the same site shows a new card

#### Scenario: Allow for this session
- **GIVEN** a card for a fetch of `https://example.com` is open
- **WHEN** the user clicks "Allow for this session" (example.com)
- **THEN** the page is fetched, and a later fetch from example.com in the same conversation runs without a card

#### Scenario: Keyboard
- **GIVEN** a card is open and the focus is in it
- **WHEN** the user presses Enter
- **THEN** the call is allowed once
- **AND** pressing Escape on another open card denies that call

### Requirement: A denial tells the agent why
A card SHALL offer an optional comment field. Deny SHALL send the comment to the agent with the denial. Without a comment the agent SHALL be told that the user denied the call. The denied call SHALL NOT run, and the turn SHALL go on.

#### Scenario: Deny with a comment
- **GIVEN** a card for a web fetch is open
- **WHEN** the user types "use the note instead" and clicks Deny
- **THEN** nothing is fetched, the call shows as denied, and the agent receives "use the note instead" as the reason

#### Scenario: Deny without a comment
- **WHEN** the user denies a call without a comment
- **THEN** the agent is told that the user denied the call, and the reply continues

### Requirement: An answered card shrinks to one line
Once a card is answered, or denied because the turn ended, it SHALL shrink to one line that names the tool and the outcome in the words its call's block uses. Its marker SHALL follow the call's ending, as the block's does. A saved reply SHALL keep only that line, without the call's arguments.

#### Scenario: The outcomes a line names
- **WHEN** a card is answered or denied on the user's behalf
- **THEN** its line reads allowed once, allowed for this session (with its scope), denied by you (with the comment), cancelled (with why: the turn was stopped, the chat was closed, or the conversation was left), or failed because the card could not be shown

#### Scenario: After Allow once
- **WHEN** the user allows a card once
- **THEN** the card becomes one line saying the tool was allowed once

#### Scenario: After Stop
- **GIVEN** a card is open
- **WHEN** the user presses Stop
- **THEN** the card becomes the line "Cancelled: <tool>", and the call's block reads "cancelled: turn stopped"
- **AND** the line shows the muted marker, not the denied icon

#### Scenario: After a restart
- **GIVEN** a reply with an answered card was saved
- **WHEN** the chat shows that reply after a restart
- **THEN** the card shows as its one line, without its arguments

### Requirement: A call a session approval covers shows one line
A call that runs without a card because an earlier "Allow for this session" covers it SHALL show one line below its call's block, in the style of an answered card. The line SHALL name the tool and the approval's scope. A saved reply SHALL keep that line. Calls allowed by a plugin rule SHALL show no such line.

#### Scenario: A later fetch from an approved site
- **GIVEN** the user allowed fetches from en.wikipedia.org for this session
- **WHEN** the agent fetches another page from en.wikipedia.org
- **THEN** no card opens, and one line below the fetch's block reads "Allowed by session approval (en.wikipedia.org): web_fetch"

### Requirement: Several approval cards can be open at once
When the agent requests several calls that need approval at the same time, the chat SHALL show one card per call, each below its own call's block. Each card's answer SHALL apply only to its own call.

#### Scenario: Two parallel calls
- **WHEN** the agent starts two MCP calls at once and both need approval
- **THEN** two cards are open
- **AND** allowing the first runs only the first call, and the second card still waits

### Requirement: Session approvals end with the session
An approval for the session SHALL hold only for the session of the conversation it was given in. It SHALL end when that session ends: the chat view closes, the plugin unloads, the model changes, Copilot reconnects, or a new conversation starts. It SHALL NOT be saved, and SHALL NOT be stored in the Copilot CLI.

#### Scenario: Another conversation
- **GIVEN** the user allowed an MCP tool for the session in one conversation
- **WHEN** the agent calls that tool in another conversation
- **THEN** a card asks again

#### Scenario: After a restart
- **GIVEN** the user allowed a web fetch from example.com for the session
- **WHEN** Obsidian restarts and the agent fetches from example.com in the same conversation
- **THEN** a card asks again

### Requirement: Writes never get a session option
A call that changes files or notes SHALL always show a card with Allow once and Deny, and SHALL NOT offer Allow for this session.

#### Scenario: A write tool
- **WHEN** a plugin tool registered as a write tool asks to change a note
- **THEN** the card offers Allow once and Deny only

### Requirement: Built-in shell and file tools are not offered
Chat sessions, and the sub-agents they start, SHALL NOT be offered the CLI's built-in tools for running shell commands or reading, searching and writing files. A request for such a tool that arrives anyway SHALL be denied without a card.

#### Scenario: Ask for a shell command
- **WHEN** the user asks the agent in chat to run `ls /`
- **THEN** no command runs, no card asks to run the command, and the agent replies that it cannot run commands

#### Scenario: Through a sub-agent
- **WHEN** the agent starts a sub-agent to run a shell command
- **THEN** the sub-agent has no shell tool and no command runs

### Requirement: Starting a sub-agent asks first
Each start of a sub-agent SHALL show a card naming the sub-agent's task, unless the user allowed sub-agent starts for the session. The card SHALL offer Allow once, Allow for this session and Deny. A denied start SHALL start no sub-agent.

#### Scenario: A delegated task
- **WHEN** the agent wants to start a sub-agent
- **THEN** a card shows the sub-agent's description, with its prompt in the card's arguments, and no sub-agent runs before the user allows it

#### Scenario: Denied
- **WHEN** the user denies a sub-agent start
- **THEN** no sub-agent block appears, and the tool call shows as denied

#### Scenario: Allowed for the session
- **GIVEN** the user allowed sub-agent starts for the session
- **WHEN** the agent starts another sub-agent in the same conversation
- **THEN** it starts without a card

### Requirement: MCP tools ask first
Every call of an MCP tool in a chat session SHALL show a card, also when the server marks the tool as read-only, unless the user allowed that tool for the session. This SHALL hold for the MCP servers built into the Copilot CLI, such as its GitHub server, as for servers the user configured, and for calls made by sub-agents. Allow for this session SHALL cover that one tool of that server. Each call SHALL ask at most once.

#### Scenario: Allowed for the session
- **GIVEN** the user allowed the MCP tool `get_time` of server `time` for the session
- **WHEN** the agent calls `get_time` again
- **THEN** it runs without a card
- **AND** a call of another tool of server `time` shows a card

#### Scenario: A read of the built-in GitHub server
- **WHEN** the agent reads a file from a GitHub repository with the GitHub server's `get_file_contents` tool
- **THEN** a card shows the GitHub server's name, the tool's title, the main argument and a "read-only (server says)" label
- **AND** nothing is read from GitHub while the card waits

#### Scenario: A GitHub read is denied
- **GIVEN** a card for the GitHub server's `get_file_contents` is open
- **WHEN** the user clicks Deny
- **THEN** the call does not run, no file content reaches the agent, and the agent is told that the user denied the call

#### Scenario: A GitHub tool allowed for the session
- **GIVEN** the user clicked "Allow for this session" on a card for the GitHub server's `get_file_contents`
- **WHEN** the agent calls `get_file_contents` again in the same conversation
- **THEN** it runs without a card, with the line for a call a session approval covers
- **AND** a call of the GitHub server's `search_code` shows a card

#### Scenario: A GitHub read in a sub-agent
- **GIVEN** the user allowed a sub-agent to start
- **WHEN** that sub-agent, or a follow-up task the agent sends to it, reads a file with the GitHub server's `get_file_contents`
- **THEN** a card for that call shows inside the sub-agent's block, and the call does not run before the user answers

#### Scenario: A user server's tool asks once
- **WHEN** the agent calls a tool of an MCP server the user configured
- **THEN** exactly one card shows for that call, and after Allow once the tool runs once

### Requirement: Requests the plugin does not know are denied
A permission request of a kind the plugin does not know, or for a plugin tool without a registered rule, SHALL be denied without a card, and the agent SHALL be told that the tool is not available in this plugin.

#### Scenario: A new kind of request
- **WHEN** the CLI sends a permission request of a kind the plugin does not know
- **THEN** the request is denied, no card is shown, and a warning is logged

### Requirement: Nothing is approved without the user or a rule
A tool call SHALL run only when the user allowed it, the user allowed its scope for the session, or a rule of the plugin allows it. If deciding a request fails, the request SHALL be denied. A card that cannot be shown SHALL deny its call, and the rest of the reply SHALL keep working.

#### Scenario: The decision fails
- **WHEN** deciding a permission request throws an error
- **THEN** the call is denied and an error is logged

#### Scenario: The card fails to render
- **WHEN** showing an approval card throws an error
- **THEN** the call is denied, an error line shows in the card's place, and the chat keeps accepting messages

### Requirement: Permission decisions are logged without arguments
Each decision SHALL be logged from `tool-permissions` at info. The line SHALL give the request's kind, the tool, the MCP server, the outcome, who decided (the user, a session approval, a rule or the hook) and how long the request waited. It SHALL NOT contain arguments or diffs. Arguments MAY be logged at debug, redacted and cut to 500 characters, except those of a plugin tool, which SHALL be logged as `[plugin tool: not logged]`.

#### Scenario: A denied fetch at info
- **GIVEN** "Log level" is info
- **WHEN** the user denies a web fetch after 4 seconds
- **THEN** the log has a `tool-permissions` line with kind `url`, the outcome denied, decided by the user, and about 4000 ms
- **AND** the line holds neither the URL nor the comment

#### Scenario: A call covered by a session approval
- **GIVEN** the user allowed an MCP tool for the session
- **WHEN** the agent calls that tool again
- **THEN** the log has a `tool-permissions` line for that call with the outcome allowed, decided by a session approval

#### Scenario: A plugin write's arguments at debug
- **GIVEN** "Log level" is debug
- **WHEN** the agent edits a note with the vault edit tool
- **THEN** the `tool-permissions` debug line for the request names the kind and the tool and holds `[plugin tool: not logged]`, and no text of the passage or the new text

#### Scenario: A plugin write refused before its card
- **WHEN** a plugin write is refused before its card
- **THEN** the `tool-permissions` decision line reads denied by rule with the reason `refused`, and holds neither the path nor the reason

### Requirement: Plugin read tools run without a card
A call of a plugin tool registered as a read tool SHALL run without an approval card and without a one-line approval below its block. It SHALL show as a tool block like any other call. If a permission request for such a call arrives anyway, the plugin SHALL allow it by rule without a card.

#### Scenario: A vault read
- **WHEN** the agent reads a note with the vault read tool
- **THEN** no card opens, no "Allowed …" line shows, and the reply shows the call's block

#### Scenario: A request for a read tool arrives anyway
- **WHEN** the CLI sends a permission request for a plugin read tool
- **THEN** the call is allowed by rule without a card, and a `tool-permissions` line logs it as allowed by rule

### Requirement: A plugin write that cannot be done is denied without a card
When the plugin cannot prepare a plugin write tool's change before asking, the request SHALL be denied without a card. The agent's feedback SHALL start with "Not a user decision: the plugin refused this call because", followed by the reason, and the block SHALL show as refused by the plugin with "refused: <reason>" on its row. If preparing throws an error, the request SHALL be denied, the block SHALL show as failed, and an error SHALL be logged.

#### Scenario: Outside the allowed folders
- **GIVEN** "Allowed folders" holds `Projects`
- **WHEN** the agent edits `Journal/Today.md`
- **THEN** no card opens, the block shows a red cross and "refused: allowed", expanding it shows that the note is outside the allowed folders, and nothing is written
- **AND** the agent's feedback starts with "Not a user decision: the plugin refused this call because"

#### Scenario: Preparing fails
- **WHEN** preparing a write throws an error
- **THEN** the call is denied without a card, its block shows as failed, and an error is logged

### Requirement: A card from a sub-agent names the sub-agent
An approval card for a call that a sub-agent made SHALL name that sub-agent, open and in its one line, besides showing inside the sub-agent's block. A saved reply SHALL keep the name in the one line.

#### Scenario: A sub-agent's write
- **GIVEN** the user allowed a sub-agent "Tidy notes" to start
- **WHEN** that sub-agent edits a note
- **THEN** the write's card shows inside the sub-agent's block and names "Tidy notes"
- **AND** after Allow once, its one line still names "Tidy notes"

### Requirement: An approval card names a vault tool's note by its label
When the main argument of a vault tool's call names a note inside the scope, the approval card SHALL show that argument as the note's label (the shortest unique name without `.md`), linked to the note, and the card's "allowed once" line SHALL end with the same link. The card's arguments SHALL still show the call's arguments as sent.

#### Scenario: A vault tool names a note
- **GIVEN** the vault has `Projects/Plan.md` and no other note named "Plan"
- **WHEN** the agent asks to edit `[[Plan]]`, or `Projects/Plan.md`
- **THEN** the card's first line is "Plan" as a link to `Projects/Plan`, without `.md`
- **AND** the card's arguments show the call's arguments as sent

#### Scenario: After Allow once on a note
- **GIVEN** a card for reading `Projects/Plan.md`, the only note named "Plan"
- **WHEN** the user allows it once
- **THEN** the line ends with "Plan" as a link to `Projects/Plan`, without `.md`

#### Scenario: After a restart
- **GIVEN** a reply with an answered card for reading a note was saved
- **WHEN** the chat shows that reply after a restart
- **THEN** the line names the tool without the note, as before this change

### Requirement: An approval card shows a vault tool's other main argument without `.md`
When the main argument of a vault tool's call names no note inside the scope (a note outside the scope, a link to nothing, or a missing path), the approval card and its "allowed once" line SHALL show the argument as written but without a trailing `.md` (in any case), as plain text and not a link. The card's arguments SHALL still show the call's arguments as sent. Every other tool's main argument SHALL show as written.

#### Scenario: A vault tool names a note outside the scope
- **GIVEN** "Allowed folders" is `Journal` and the vault has `Projects/Plan.md`
- **WHEN** a card shows for a vault tool whose main argument is `[[Plan]]`
- **THEN** the card's first line is `[[Plan]]` as written, not a link, and does not name `Projects/Plan.md`

#### Scenario: A vault tool names a path outside the scope
- **GIVEN** "Allowed folders" is `Journal`
- **WHEN** a card shows for a vault tool whose main argument is `Projects/Plan.md`
- **THEN** the card's first line is "Projects/Plan" as plain text, not a link
- **AND** the card's arguments show `Projects/Plan.md` as sent

#### Scenario: Another tool's main argument
- **WHEN** the agent asks to fetch `https://example.com`
- **THEN** the card's first line is `https://example.com` as written
