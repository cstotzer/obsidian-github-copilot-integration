// Note links in the chat's DOM (note-links, design.md Decisions 3 and 4): the
// user's plain text built with Obsidian's link element for its wikilinks, and
// the unresolved look on a rendered reply's links.
// What counts as a wikilink comes from core (src/core/chat/note-links.ts);
// the resolver decides whether its note exists.

import { findWikilinks, isExternalHref } from '../../core/chat/note-links';
import { notePathSegments, type NoteLookup } from '../../core/chat/note-paths';
import { isNotePath, type NoteIdentity } from '../../core/notes/note-identity';
import type { NoteResolver, RenderContext } from './context';

export const UNRESOLVED_CLASS = 'is-unresolved';

/** On the link of a note named in agent text (reasoning, todo items): a click on it when the note is missing creates it. Cards, notices, rows and chips never carry it. */
export const CREATE_MARK = 'data-note-create';

/**
 * Whether a link looks unresolved (note-link-input-pills, Decisions 3 and 14): its note does not exist, or it is
 * a Markdown note the vault tools' scope refuses (the agent cannot read it). Without a vault tools service the
 * scope is not checked; a non-Markdown file never is.
 */
export function linkLooksUnresolved(notes: NoteResolver, linktext: string): boolean {
  const path = notes.resolveNote(linktext);
  if (!path) return true;
  return isNotePath(path) && notes.noteInScope(path) === false;
}

/**
 * A link to a note as `MarkdownRenderer` draws one (design.md, finding 1):
 * `a.internal-link` with the link text in `data-href` and `href`, opened by
 * the chat view's handler.
 */
export function noteLinkEl(linktext: string, display: string): HTMLElement {
  return createEl('a', {
    cls: 'internal-link',
    text: display,
    attr: { 'data-href': linktext, href: linktext, target: '_blank', rel: 'noopener nofollow' },
  });
}

/**
 * A tool row's path as a link to its vault file (Decision 6): the same element,
 * marked `data-tool-path` so the click handler opens only an existing file.
 */
export function toolPathLinkEl(vaultPath: string, display: string): HTMLElement {
  const a = noteLinkEl(vaultPath, display);
  a.setAttribute('data-tool-path', '');
  return a;
}

/**
 * A note as the plugin shows it (note-link-display, Decision 5): its label,
 * linking to its full path without `.md`; unresolved when it does not exist.
 * `path` is the note's vault path with `.md`, kept in `data-note-path`: the
 * mark that a click opens only an existing note and never creates one.
 */
export function noteIdentityLinkEl(identity: NoteIdentity, path: string, exists: boolean): HTMLElement {
  const a = noteLinkEl(identity.link, identity.label);
  a.setAttribute('data-note-path', path);
  if (!exists) a.addClass(UNRESOLVED_CLASS);
  return a;
}

/**
 * The note link of a context surface (chips, labels, queued selection): the resolver's identity and existence;
 * without a resolver, the note's own name as the label and the link to its path without `.md` (note-link-display).
 */
export function contextNoteLinkEl(notes: NoteResolver | undefined, path: string, name: string): HTMLElement {
  if (notes) return noteIdentityLinkEl(notes.noteIdentity(path), path, notes.noteExists(path));
  return noteIdentityLinkEl({ link: path.replace(/\.md$/i, ''), label: name }, path, true);
}

/** Builds plain text into `el` with a link for each wikilink and embed. Throws if the finder does. */
function buildPlainWithLinks(el: HTMLElement, text: string, notes: NoteResolver): void {
  for (const seg of findWikilinks(text)) {
    if (seg.kind === 'link') {
      // The user's text stays plain: an embed is a link, not embedded content.
      const a = noteLinkEl(seg.linktext, seg.display);
      if (linkLooksUnresolved(notes, seg.linktext)) a.addClass(UNRESOLVED_CLASS);
      el.appendChild(a);
    } else {
      // Text, and code spans with their backticks, as typed.
      el.appendText(seg.kind === 'text' ? seg.text : seg.raw);
    }
  }
}

/**
 * Shows the user's plain text in `el`: no Markdown, but its wikilinks as note
 * links (Decision 4). Without a resolver, or when finding links fails
 * (logged), the text is set as it is.
 */
export function appendPlainWithLinks(el: HTMLElement, text: string, ctx: RenderContext, messageId: string): void {
  if (!ctx.notes) {
    el.textContent = text;
    return;
  }
  try {
    buildPlainWithLinks(el, text, ctx.notes);
  } catch (error) {
    ctx.log.error('Note links could not be found in a message', { message: messageId }, error);
    el.empty();
    el.textContent = text;
  }
}

/**
 * Shows plain text (reasoning, todo items) in `el` with the vault paths of notes as note links
 * (note-link-replies, Decision 12): text as text nodes, each note as the plugin's own link element, which opens
 * only an existing note, except a missing one, which a click creates as in a reply (`data-note-create`). Without a
 * resolver, or when converting fails (warned), the text is set as it is. `open`: the text may still grow.
 */
export function appendPlainWithNoteLinks(
  el: HTMLElement,
  text: string,
  ctx: Pick<RenderContext, 'notes' | 'log'>,
  id: string,
  options: { open?: boolean } = {},
): void {
  el.empty();
  if (!ctx.notes) {
    el.textContent = text;
    return;
  }
  try {
    const segments = notePathSegments(text, noteLookupOf(ctx.notes), options);
    for (const seg of segments) {
      if (seg.kind === 'text') el.appendText(seg.text);
      else {
        const a = noteIdentityLinkEl(seg.identity, seg.path, seg.exists);
        // Agent text behaves as reading view: a click on a missing note creates it (note-link-create, Decision 7).
        if (!seg.exists) a.setAttribute(CREATE_MARK, '');
        el.appendChild(a);
      }
    }
  } catch (error) {
    ctx.log.warn('Note paths could not be shown as links, showing the text unchanged', { id }, error);
    el.empty();
    el.textContent = text;
  }
}

/**
 * Sets or clears is-unresolved on each internal link below `el`; embeds and
 * their content are left alone. Resolves all links first, so a resolver that
 * throws leaves the DOM unchanged.
 */
function markLinks(el: HTMLElement, notes: NoteResolver, scope: boolean): void {
  const marks: [Element, boolean][] = [];
  for (const a of Array.from(el.querySelectorAll('a.internal-link'))) {
    if (a.closest('.internal-embed')) continue;
    const linktext = a.getAttribute('data-href') ?? a.getAttribute('href');
    if (!linktext || isExternalHref(linktext)) continue;
    marks.push([a, scope ? linkLooksUnresolved(notes, linktext) : !notes.resolveNote(linktext)]);
  }
  for (const [a, missing] of marks) a.toggleClass(UNRESOLVED_CLASS, missing);
}

/**
 * Gives the links of a just-rendered reply block Obsidian's unresolved look
 * (Decision 3): `MarkdownRenderer.render` does not set it. Without a resolver
 * nothing changes; when the resolver fails (logged) the block keeps
 * Obsidian's render.
 */
export function markUnresolved(
  el: HTMLElement,
  ctx: Pick<RenderContext, 'notes' | 'log'>,
  messageId: string,
  options: { scope?: boolean } = {},
): void {
  if (!ctx.notes) return;
  try {
    markLinks(el, ctx.notes, options.scope === true);
  } catch (error) {
    ctx.log.error('Unresolved links could not be marked', { message: messageId }, error);
  }
}

/** The converter's view of the vault (note-link-replies, Decision 2), from the chat's resolver. */
export function noteLookupOf(notes: NoteResolver): NoteLookup {
  return {
    notePath: (written) => notes.notePathOf(written),
    resolveLink: (linktext) => {
      const path = notes.resolveNote(linktext);
      return path && isNotePath(path) ? path : null;
    },
    identity: (path, subpath) => notes.noteIdentity(path, subpath),
  };
}
