# 0033. Replies show vault paths as note links

- Status: Proposed
- Date: 2026-12-04
- Capabilities: chat-session, chat-controls; constrains note-link-guidance, note-link-create and every later change that shows agent text

## Context

The product rule of 2026-12-01 was "no home-made link detection": the chat shows the agent's text as Obsidian renders it, and ADR 0031 rejected rewriting paths into links in the renderer. Since then Christoph's rule (2026-12-04) is that agent replies never show paths: every note mentioned anywhere is a clickable link, with folder parts only when needed to be unique ([ADR 0032](0032-a-note-has-one-canonical-link-and-is-shown-by-its-shortest-unique-label.md)). The agent writes paths because tools, MCP servers and other plugins give it paths, and a prompt rule alone does not stop that: in 264 saved replies in the dev vault, 97 had `[[` and 33 had a note path in backticks. The agent's own full-folder links (`[[Tools/File Formats/Pipapo]]`, which `note-link-guidance` will ask for) show the whole path without a label.

## Decision

Decided by Christoph (BRIEF (rework) thread, 2026-12-04 19:40Z, picks 5 to 8 and 10; "all as recommended"):

1. **Display-time safety net.** Before a reply, its reasoning text or a todo item is shown, one pure core function rewrites vault paths of **existing notes** (vault-relative, or absolute inside the vault folder) into `[[<full path>|<shortest unique label>]]`, and gives the agent's wikilinks without a label of their own that label. Only exact existing notes convert; code blocks, URLs, links, embeds, HTML, math, bare note names, attachments and missing notes stay as written.
2. **The saved text is the agent's.** The saved conversation, prompt history and everything sent to the agent keep the text as the agent wrote it; conversion is redone at each display, against the vault as it is then.
3. **Copy and Insert give the converted text**, so pasted replies carry note links.
4. **This reverses the 2026-12-01 rule for vault paths of existing notes in agent text only**, and amends ADR 0031's rejected alternative "Renderer rewriting of paths into links" in the same scope. The user's own message and plugin-made surfaces are not affected.

## Alternatives considered

- Only a prompt rule (`note-link-guidance`) — the agent still passes on paths from tools and MCP servers; measured above.
- Rewriting the saved text — loses what the agent wrote, and labels would freeze in the conversation file.
- Converting in the DOM after rendering — cannot give Copy and Insert the same text, and splits paths across rendered elements.
- Guessing bare note names — false links on ordinary words.
- A Markdown parser library — heavier, and does not know wikilinks, embeds or `$` math; a small scanner on the existing code-span and fence rules suffices.

## Consequences

- A reply can show a link where the agent wrote a path; the full path stays visible in the hover preview and in the saved conversation.
- The rule is tied to existing notes: paths of notes that do not exist and of attachments stay paths (known gaps) until `note-link-create` decides what a click on a missing note does.
- `note-link-guidance` can ask the agent for full-folder links only, since the user sees them with short labels.
- Every later surface that shows agent text uses the same core function.
