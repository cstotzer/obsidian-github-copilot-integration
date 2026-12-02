# 0020. The chat transcript is one column on a line of markers

- Status: Accepted
- Date: 2026-12-01
- Capabilities: chat-session, chat-controls; later tool-permissions, chat-commands, custom-agents, vault-tools (every capability that adds an item kind, ADR 0019)

## Context

ADR 0019 makes a reply a timeline of typed items, rendered by kind. It does not say how the rows are laid out. Until 1.5 the chat was a messenger: a right-aligned accent bubble for the user, and a bordered bubble for the reply. chat-transcript put tool and sub-agent blocks on a line of status dots, but only inside a reply that has such blocks. So the chat had two layouts.

Approval cards (tool-permissions), question cards, command results (chat-commands), delegation (custom-agents) and diffs with undo (vault-tools) will all add item kinds. Each needs to know where its row goes and what it looks like next to the others. The reference is the Claude Code app's transcript (Christoph, 2026-11-30).

## Decision

- **One column, full width.** The conversation is one column at the width of the chat view. No item or message is aligned to the right or drawn as a bubble.
- **One line of markers per turn.** A thin vertical line runs along the left of each reply, in a fixed gutter, from its first marker to its last. It breaks at each of the user's messages, so each turn has its own segment, as in the Claude Code app. Every item of a reply is a row with a marker on that line:
  - a kind with a status (tool, sub-agent, approval, …) shows the status as its marker;
  - a kind without one (text) shows a small neutral marker.

  A new item kind brings its marker with its renderer. Nested items (a sub-agent's work) sit on a line of their own inside the parent row.
- **The user's message is a block, not a row.** It has no marker and breaks the line. It spans the full width on a subtle background, so turns are easy to find while scrolling.
- **Message actions stay quiet.** Actions on a message (Copy, Insert, and later edit or rewind) are small icon buttons with an accessible name and a tooltip. They are shown while the pointer is over the message or focus is inside it. The chat view does not use the call-to-action style for them; ADR 0014 covers the settings tab, not the chat.
- **Theme variables only.** Colours, sizes and radii come from Obsidian's CSS variables, so light, dark and community themes work.

## Alternatives considered

- **Keep the bubbles and widen only replies with blocks** (the state after chat-transcript). Two layouts in one chat. A plain answer looks unlike an answer with tools, and every new kind must choose between them.
- **Bubbles for the user, the line for replies.** This is close to many chat apps. But a right-aligned bubble wastes width in a narrow sidebar, and the accent fill pulls attention from the reply.
- **A line segment per block** (chat-transcript's CSS). The line breaks between text and blocks, and the gaps show which parts have no marker.
- **One line through the whole conversation, beside the user's messages.** A continuous thread, but the turns are harder to tell apart while scrolling.

## Consequences

- An approval card, question card, command result or diff is a row on the line with its own marker, keyed like every item (ADR 0019). Its buttons follow the message-action rule unless they ask the user to decide something (an approval card's Allow is a call to action).
- Message-level actions added by chat-controls (edit, resend, rewind) join Copy and Insert in the reply's footer as icon buttons.
- The layout is CSS plus one marker element per row. A theme that restyles the chat has one set of classes to target (the class plan in chat-transcript-layout's design.md).
