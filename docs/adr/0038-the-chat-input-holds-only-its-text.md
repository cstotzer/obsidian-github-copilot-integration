# 0038. The chat input holds only its text

- Status: Proposed (note-link-input-pills, PROPOSE 2026-12-06; Christoph decides at gate P)
- Date: 2026-12-06
- Capabilities: chat-session; constrains note-mentions and every later change that draws something in the chat input

## Context

`note-link-input-pills` draws each complete wikilink in the chat input as a note link that reads its label. Text reaches the input in many ways: typing, paste, a pick from the `[[` picker, Up (prompt recall), Up or Edit on a queued message, Edit of a sent message. Prompt history and the queue store plain text (`PromptHistory`, `QueuedMessage.text`), and the agent gets the prompt as typed (ADR 0034). `note-mentions` will add `@` mentions to the same input and will face the same choice: keep the drawn thing as hidden state beside the text, or derive it from the text.

## Decision

1. **The chat input's document text is its only state.** Anything the input draws in place of text (note links now, mentions later) is derived from the text alone, every time it is drawn. Nothing is stored beside the text: no hidden ids, no side table of drawn items, no marks that the text does not carry.
2. **What is drawn is the text's own syntax.** A drawn item is a range of the text; Copy, Cut, send, queue, prompt history and Edit move the text as typed, and drawing the same text again gives the same result.
3. **The plugin never rewrites the input's text on its own.** A rename or delete in the vault changes how a link looks at its next drawing, not the text.

## Alternatives considered

- A side table of inserted links (ids, paths) kept next to the text — lost or wrong after paste, recall, take-back and Edit, which carry only text; it would need its own persistence in prompt history and the queue.
- Rewriting links in the input when a note is renamed — the user's draft would change without an edit, and Undo would have to know about it.

## Consequences

- Every path into the input (recall, take-back, Edit) shows the same links without extra wiring.
- Something that cannot be written as text cannot be in the input: a `note-mentions` mention must have a text form that round-trips (for example a wikilink), or a later ADR supersedes this one.
- Drawing costs one pass over the text per change; for chat prompts that is well under a millisecond (note-link-input-pills design.md Decision 7).
