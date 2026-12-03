# 0030. The chat input is a CodeMirror 6 editor on Obsidian's instances

- Status: Proposed
- Date: 2026-12-03
- Capabilities: chat-session, chat-controls

## Context

The chat's message input was a `<textarea>`. The next chat changes need an autocomplete popup at the caret (the `/` menu) and atomic inline chips that delete as one unit (`@note` mentions, later notes dropped onto the input). A textarea can do neither. Obsidian ships CodeMirror 6 and exposes its packages to plugins at runtime; the plugin already builds the write diff (`@codemirror/merge`) on Obsidian's `@codemirror/state` and `view`, marked external in `build.js` (vault-write-tools, Decision 10). The key decisions of the input (Up/Down, queue take-back, prompt recall) already live in core and take strings and caret facts only (ADR 0011).

## Decision

- The chat input is a plain CodeMirror 6 `EditorView`, built on the copies of `@codemirror/state`, `@codemirror/view` and `@codemirror/commands` that Obsidian provides. They are externals of the bundle; the plugin never bundles its own copy.
- The editor lives behind one input module in `src/ui/chat/` (`chat-input.ts`). The chat view talks to a small handle (text, set text, caret facts, focus, destroy) and key callbacks; it never touches the `EditorView`. Core keeps deciding what a key does and imports no CodeMirror.
- The `/` menu, `@` mentions, chips and drop extend this editor with CodeMirror extensions (keymaps, `@codemirror/autocomplete`, decorations, atomic ranges) added through the same module. They do not add a second editor.
- No Markdown language in the input, and no textarea fallback.

## Alternatives considered

- Obsidian's own embedded Markdown editor — private API that changes across Obsidian updates.
- A textarea with an overlay for the popup and chips — cannot hold atomic chips; caret and selection would be faked.
- Plain `contenteditable` — undo, selection, composition and paste would all be hand-written.
- Tiptap or ProseMirror — a second editor stack next to Obsidian's CodeMirror, bundled into the plugin.
- Bundling our own CodeMirror copy — two instances of `@codemirror/state` break extensions shared with Obsidian, and the bundle grows.

## Consequences

- The `/` menu and `@` mentions become CodeMirror extensions in one module; their changes stay small.
- The plugin depends on the CodeMirror versions Obsidian ships at runtime, as the diff view already does. A breaking change in a later Obsidian shows in the UI checks, not in `npm test`; the dev dependencies are pinned to versions whose types match Obsidian's declared peers.
- Tests of the input run on the real `@codemirror/state` and `@codemirror/commands` in Node, with `EditorView` faked; growth, theme and key routing through Obsidian are checked in the dev Obsidian.
- Adding a CodeMirror package Obsidian provides means adding it to `EXTERNALS` and `tests/build-externals.test.cjs`.
