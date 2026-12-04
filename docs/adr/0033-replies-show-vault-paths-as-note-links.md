# 0033. Replies show vault paths as note links

- Status: Accepted (Christoph, 2026-12-04, gate P round 2, "all picks")
- Amended by [0035](0035-the-create-tool-takes-a-note-link-and-places-it-as-obsidian-does.md): a click on a missing note in reasoning or a todo item creates it, as in a reply (Consequences, the open click question)
- Date: 2026-12-04
- Capabilities: chat-session, chat-controls; constrains note-link-guidance, note-link-create and every later change that shows agent text

## Context

The product rule of 2026-12-01 was "no home-made link detection": the chat shows the agent's text as Obsidian renders it, and ADR 0031 rejected rewriting paths into links in the renderer. Since then Christoph's rule (2026-12-04) is that agent replies never show paths: every note mentioned anywhere is a clickable link, with folder parts only when needed to be unique ([ADR 0032](0032-a-note-has-one-canonical-link-and-is-shown-by-its-shortest-unique-label.md)). The agent writes paths because tools, MCP servers and other plugins give it paths, and a prompt rule alone does not stop that: in 264 saved replies in the dev vault, 97 had `[[` and 33 had a note path in backticks. The agent's own full-folder links (`[[Tools/File Formats/Pipapo]]`, which `note-link-guidance` will ask for) show the whole path without a label.

## Decision

Decided by Christoph (BRIEF (rework) thread, 2026-12-04 19:40Z, picks 5 to 8 and 10; "all as recommended"), with the gate P answers of 2026-12-04 21:23Z ("All picks accepted": missing notes, subpaths, case, Markdown links labelled with their path), and the gate P round 2 answers of 2026-12-04 21:37Z ("all picks": a click on a missing-note link in reasoning or a todo item only shows a notice; a missing `.md` name without a folder converts too; this ADR accepted):

1. **Display-time safety net.** Before a reply, its reasoning text or a todo item is shown, one pure core function rewrites vault paths of notes (vault-relative, or absolute inside the vault folder; with a `#heading` or `#^block` as a heading or block link) into `[[<full path>|<shortest unique label>]]`, gives the agent's wikilinks without a label of their own that label, and does the same for a Markdown link labelled with its own path. A path converts when it names an existing note exactly, or in another case when exactly one note matches without case. A `.md` path to a note that does not exist shows as an unresolved link with its short label, never with `.md`, only where the path is unambiguous (a code span holding only it, or a prose token without spaces). Code blocks, URLs, links with their own label, embeds, HTML, math, bare note names, attachments and missing-note paths with spaces in prose stay as written.
2. **The saved text is the agent's.** The saved conversation, prompt history and everything sent to the agent keep the text as the agent wrote it; conversion is redone at each display, against the vault as it is then.
3. **Copy and Insert give the converted text**, so pasted replies carry note links.
4. **This reverses the 2026-12-01 rule for vault paths of notes in agent text only** (existing notes, and missing ones where the path is unambiguous), and amends ADR 0031's rejected alternative "Renderer rewriting of paths into links" in the same scope. The user's own message and plugin-made surfaces are not affected.

## Alternatives considered

- Only a prompt rule (`note-link-guidance`) — the agent still passes on paths from tools and MCP servers; measured above.
- Rewriting the saved text — loses what the agent wrote, and labels would freeze in the conversation file.
- Converting in the DOM after rendering — cannot give Copy and Insert the same text, and splits paths across rendered elements.
- Guessing bare note names — false links on ordinary words.
- A Markdown parser library — heavier, and does not know wikilinks, embeds or `$` math; a small scanner on the existing code-span and fence rules suffices.

## Consequences

- A reply can show a link where the agent wrote a path; the full path stays visible in the hover preview and in the saved conversation.
- Paths of attachments, and missing-note paths with spaces in prose, stay paths (known gaps). A missing-note link in a reply acts as the agent's own unresolved wikilinks do (reading view); in reasoning and todo items its click only says the note is not found. `note-link-create` decides what a click on a missing note finally does.
- `note-link-guidance` can ask the agent for full-folder links only, since the user sees them with short labels.
- Every later surface that shows agent text uses the same core function.
