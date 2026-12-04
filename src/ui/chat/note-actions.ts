// Notes from the chat (chat-view-split, design.md Q1): finding notes from the
// vault root for the transcript's links, opening and previewing a clicked
// note link (note-links, design.md Decisions 2 and 5), and Insert, which
// writes a reply into a note. A plain class the chat view builds; it reaches
// the app and the view through its deps, not the view itself (design.md Q2).
import { Keymap, MarkdownView, Notice, Platform, getLinkpath, type App } from 'obsidian';
import type { ChatViewHost } from './chat-view-host';
import type { Log } from '../../core/diagnostics/logger';
import { vaultPathCandidates, type NoteLinkKind } from '../../core/chat/note-links';
import type { NoteResolver } from './context';

export interface NoteActionsDeps {
  /** The app, read per call. */
  app(): App;
  /** What owns a page preview's popover: the chat view. */
  hoverParent: unknown;
  /** The page preview's source name (the view type). */
  hoverSource: string;
}

export class NoteActions {
  constructor(
    private readonly host: Pick<ChatViewHost, 'log' | 'noteNames'>,
    private readonly deps: NoteActionsDeps,
  ) {}

  private get log(): Log {
    return this.host.log('chat-session');
  }

  /**
   * Finds notes from the vault root (note-links, design.md Decision 2): link
   * text through the metadata cache, tool paths through the vault's files.
   * Reads the app on each call, so it follows renames and deletions.
   */
  resolver(): NoteResolver {
    return {
      resolveNote: (linktext) => this.deps.app().metadataCache.getFirstLinkpathDest(getLinkpath(linktext), '')?.path ?? null,
      vaultPathOf: (path) => {
        const app = this.deps.app();
        const adapter = app.vault.adapter as { getBasePath?: () => string };
        const basePath = typeof adapter.getBasePath === 'function' ? adapter.getBasePath() : null;
        for (const candidate of vaultPathCandidates(path, basePath, Platform.isWin ? 'win32' : 'other')) {
          const file = app.vault.getFileByPath(candidate);
          if (file) return file.path;
        }
        return null;
      },
      noteIdentity: (path, subpath) => this.host.noteNames().identity(path, subpath),
      noteExists: (path) => this.host.noteNames().has(path),
    };
  }

  /**
   * The note link an event happened on (note-links, design.md Decision 5): a
   * link first (a link inside an embed wins), else an embed. A link with
   * `data-tool-path` is a tool row's path.
   */
  private linkOf(event: MouseEvent): { el: HTMLElement; linktext: string; kind: NoteLinkKind } | null {
    const target = event.target as HTMLElement | null;
    const link = target?.closest?.('a.internal-link') as HTMLElement | null;
    if (link) {
      const linktext = link.getAttribute('data-href') ?? link.getAttribute('href');
      if (!linktext) return null;
      const kind = link.hasAttribute('data-note-path') ? 'note-path' : link.hasAttribute('data-tool-path') ? 'tool-path' : 'wikilink';
      return { el: link, linktext, kind };
    }
    const embed = target?.closest?.('.internal-embed[src]') as HTMLElement | null;
    const src = embed?.getAttribute('src');
    return embed && src ? { el: embed, linktext: src, kind: 'embed' } : null;
  }

  /**
   * Opens a clicked note link from the vault root, as reading view does: a
   * missing note is created by `openLinkText`. Ctrl/Cmd or a middle click
   * opens a new tab. A tool path or a note link of the plugin's own
   * (`data-note-path`) opens only an existing file, checked at click time;
   * when it is gone a notice says so and nothing is created.
   */
  open(event: MouseEvent): void {
    const link = this.linkOf(event);
    if (!link) return;
    event.preventDefault();
    let linktext = link.linktext;
    if (link.kind === 'note-path') {
      const path = link.el.getAttribute('data-note-path') ?? '';
      if (!this.deps.app().vault.getFileByPath(path)) {
        new Notice(`Note not found: ${this.resolver().noteIdentity(path).label}`);
        this.log.debug('Tool path not found', { path });
        return;
      }
      linktext = path;
    } else if (link.kind === 'tool-path') {
      const path = this.resolver().vaultPathOf(link.linktext);
      if (!path) {
        new Notice(`File not found: ${link.linktext}`);
        this.log.debug('Tool path not found', { path: link.linktext });
        return;
      }
      linktext = path;
    }
    const newTab = Keymap.isModEvent(event);
    this.log.debug('Note link opened', { kind: link.kind, newTab: !!newTab, linktext });
    this.deps.app().workspace.openLinkText(linktext, '', newTab).catch((error: unknown) => {
      this.log.error('Could not open note', { linktext }, error);
    });
  }

  /** Page preview for a hovered note link, from the vault root (the 'Page preview' core plugin decides whether to show it). */
  preview(event: MouseEvent): void {
    const link = this.linkOf(event);
    if (!link) return;
    this.deps.app().workspace.trigger('hover-link', {
      event,
      source: this.deps.hoverSource,
      hoverParent: this.deps.hoverParent,
      targetEl: link.el,
      linktext: link.linktext,
      sourcePath: '',
    });
  }

  /**
   * The note Insert writes into: the active one; while the chat has focus, the
   * note last active in the main area; else any loaded note. A tab Obsidian
   * has not loaded yet (a deferred view) has no editor and is skipped.
   */
  private insertTarget(): MarkdownView | null {
    const workspace = this.deps.app().workspace;
    const active = workspace.getActiveViewOfType(MarkdownView);
    if (active) return active;
    const recent = workspace.getMostRecentLeaf(workspace.rootSplit)?.view;
    if (recent instanceof MarkdownView) return recent;
    for (const leaf of workspace.getLeavesOfType('markdown')) {
      if (leaf.view instanceof MarkdownView) return leaf.view;
    }
    return null;
  }

  /** Insert: writes `content` into the target note at the cursor. */
  insert(content: string): void {
    const markdownView = this.insertTarget();
    if (!markdownView) {
      new Notice('No document open. Please open a markdown file.');
      return;
    }

    const editor = markdownView.editor;
    const cursor = editor.getCursor();

    // Insert content at cursor position
    editor.replaceRange('\n' + content + '\n', cursor);

    new Notice('Content inserted into document');
  }
}
