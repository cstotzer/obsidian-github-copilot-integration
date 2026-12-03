import { ItemView, WorkspaceLeaf, MarkdownRenderer, Notice, MarkdownView, setIcon, Keymap, Platform, getLinkpath } from 'obsidian';
import type CopilotPlugin from './main';
import { CHAT_SYSTEM_MESSAGE, ChatSessionManager, chatSystemMessage } from './core/chat-session/session-manager';
import {
  VIEW_TYPE_COPILOT_CHAT,
  ChatMessage,
  ChatThread,
  CopilotChatSettings,
  DEFAULT_CHAT_SETTINGS,
} from './chatTypes';
import { RuntimeLost, type TurnResult } from './core/turn/run-turn';
import type { Log } from './core/diagnostics/logger';
import type { TodoItem } from './core/ports/copilot-session';
import type { TranscriptItem } from './core/chat/transcript/items';
import type { ReplyOutcome } from './core/chat/transcript/reducer';
import { ReplyTranscript } from './core/chat/transcript/reply-transcript';
import { browserTimers, type NoteResolver, type RenderContext, type UndoHost } from './ui/chat/context';
import { undoHostFor } from './ui/chat/undo-host';
import { vaultPathCandidates, type NoteLinkKind } from './core/chat/note-links';
import { MessageView } from './ui/chat/message-view';
import { editMessage } from './ui/chat/message-edit';
import { regenerateReply } from './ui/chat/message-regenerate';
import { regenerableReplyId } from './core/chat-session/message-regenerate';
import { StatusLine, type ContextUse } from './ui/chat/status-line';
import { TodoList } from './ui/chat/todo-list';
import { ChatQueue, takeBackText, turnEnding, type QueuedMessage, type SelectionContext, type TurnEnding } from './core/chat/queue';
import { caretOf, downAction, upAction } from './core/chat/input-keys';
import { PromptHistory, PromptWalk, type WalkResult } from './core/chat/prompt-history';
import { QueuedMessagesView } from './ui/chat/queued-messages';
import { ContextChipRow } from './ui/chat/context-chips';
import { prepareContext, previewContext } from './core/vault-context/context';
import type { ContextSource, PinnedSelection } from './core/vault-context/items';
import type { ActiveNoteSnapshot } from './core/ports/active-note';
import { isRuntimeNotRunning } from './core/runtime/state';
import { conversationTitle } from './core/conversation-history/titles';
import { ChatToolbar } from './ui/chat/toolbar';
import { HistoryModal } from './ui/chat/history-modal';
import { RenameModal } from './ui/chat/rename-modal';
import { confirmDialog } from './ui/settings/confirm-modal';

/** Shown in the reply while a message waits for Copilot to start. */
export const STARTING_TEXT = 'Copilot is starting…';

/** How close to the bottom the messages must be for the chat to follow new content. */
export const FOLLOW_BOTTOM_PX = 40;

/**
 * Whether the messages stay pinned to their end after a scroll event
 * (user-message-markdown, Decision 7): at the end they are; a move up away
 * from it unpins; anything else (content growing, scroll anchoring) keeps the state.
 */
export function nextPinned(pinned: boolean, lastTop: number, el: { scrollTop: number; scrollHeight: number; clientHeight: number }): boolean {
  if (isNearBottom(el)) return true;
  if (el.scrollTop < lastTop) return false;
  return pinned;
}

/** Whether a scrolled element shows its end, give or take FOLLOW_BOTTOM_PX. */
export function isNearBottom(el: { scrollTop: number; scrollHeight: number; clientHeight: number }): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= FOLLOW_BOTTOM_PX;
}

/** How a turn's result ends the reply (chat-transcript, design.md Decision 3). */
export function replyOutcome(result: TurnResult): ReplyOutcome {
  if (result.runtimeLost) return { status: 'stopped-unexpectedly', error: result.error };
  return { status: result.status, ...(result.error !== undefined ? { error: result.error } : {}) };
}

// ── Copilot Chat View ──────────────────────────────────────────────────────────

export class CopilotChatView extends ItemView {
  plugin: CopilotPlugin;
  sessionManager: ChatSessionManager;
  /** The shared chat data (one copy for every chat view): the conversation store's conversations and the chat options. */
  settings: CopilotChatSettings;
  /** This view's own current conversation. The saved one is the one most recently started in any view. */
  private currentThreadId: string | null = null;

  private messagesContainer: HTMLElement | null = null;
  private inputElement: HTMLTextAreaElement | null = null;
  private sendButton: HTMLButtonElement | null = null;
  /** Each shown message, by message id. */
  private messageViews: Map<string, MessageView> = new Map();
  /** Whether the messages show their end: set by each scroll, so growth below does not unset it (user-message-markdown, Decision 7). */
  private pinned = true;
  /** A regenerate waits for Copilot, from the click until its resend has started: typed text is queued (message-regenerate, Decision 7). */
  private regenerateBusy = false;
  /** A turn runs in this view; with `regenerateBusy` it hides Edit and Regenerate. */
  private turnActive = false;
  /** Watches user messages, whose embeds load after they are shown, and keeps a pinned view at the bottom. */
  private userMessageResize: ResizeObserver | null = null;
  private abortController: AbortController | null = null;
  private pendingSelectionContext: SelectionContext | null = null;
  /** The chips above the input: the active note, a selection, the restore chip (vault-context). */
  private chipRow: ContextChipRow | null = null;
  /** The path of the active note whose chip the user removed; the removal lasts while that note stays active (vault-context, Decision 7). Not saved. */
  private removedPath: string | null = null;
  /** The active note the chips last saw, to tell when another note became active. */
  private lastActivePath: string | null = null;
  /** Stops listening to the active note's changes and to "Allowed folders". */
  private stopContextListeners: (() => void) | null = null;
  private modelSelect: HTMLSelectElement | null = null;
  /** Verbose transcript in this view (not saved). */
  private verbose = false;
  private statusLine: StatusLine | null = null;
  private toolbar: ChatToolbar | null = null;
  private todoList: TodoList | null = null;
  /** The last context use the CLI reported, per conversation, in this session. */
  private contextUse: Map<string, ContextUse> = new Map();
  private renderCtx: RenderContext | null = null;
  /** The thread of the running turn; approval card answers go to its session. */
  private turnThreadId: string | null = null;
  /** Messages typed while a turn runs (chat-queue); sent one by one after a completed turn. */
  private queue: ChatQueue;
  /** The queued blocks below the messages (chat-queue). */
  private queueView: QueuedMessagesView | null = null;
  /** The prompts Up and Down recall (prompt-recall); rebuilt from the saved conversations in onOpen(). */
  private promptHistory: PromptHistory;
  private promptWalk: PromptWalk;

  constructor(leaf: WorkspaceLeaf, plugin: CopilotPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.sessionManager = new ChatSessionManager(() => plugin.runtime, plugin.logger.forSource('chat-session'), {
      onTodos: (threadId, items) => this.showTodos(threadId, items),
      // Read per new session: a settings change applies to the next conversation (vault-tools).
      tools: () => plugin.vaultTools?.tools() ?? [],
      agents: () => plugin.vaultTools?.agents() ?? [],
      // Without VaultTools the session gets no tools, so its message names none (vault-write-toggle, Decision 4).
      systemMessage: () => (plugin.vaultTools ? chatSystemMessage(plugin.vaultTools.writesEnabled) : CHAT_SYSTEM_MESSAGE),
      // Undo notes for the agent (vault-undo), read when used like the tools above.
      undoNotes: {
        bind: (toolCallId, conversationId) => plugin.vaultTools?.undoNotes.bind(toolCallId, conversationId),
        take: (conversationId) => plugin.vaultTools?.undoNotes.take(conversationId) ?? null,
      },
      // A conversation records its Copilot sessions (conversation-store, Decision 8).
      onSessionCreated: (threadId, sessionId) => {
        plugin.conversations.recordSession(threadId, sessionId).catch((error: unknown) => this.saveFailed(threadId, error));
      },
    });
    this.settings = { ...DEFAULT_CHAT_SETTINGS };
    this.queue = new ChatQueue(plugin.logger.forSource('chat-session'));
    this.promptHistory = PromptHistory.fromThreads([]);
    this.promptWalk = new PromptWalk(this.promptHistory);
  }

  private get log(): Log {
    return this.plugin.logger.forSource('chat-session');
  }

  /** What the transcript renderers use: Obsidian's Markdown renderer and icons, and this view's mode. */
  private renderContext(): RenderContext {
    if (!this.renderCtx) {
      this.renderCtx = {
        renderMarkdown: (markdown, el) => MarkdownRenderer.render(this.app, markdown, el, '', this),
        setIcon,
        log: this.log,
        timers: browserTimers,
        now: () => Date.now(),
        verbose: this.verbose,
        permissions: {
          // Cards exist only in the running reply, so their answers go to its thread.
          answer: (requestId, answer) => {
            if (this.turnThreadId) this.sessionManager.answerPermission(this.turnThreadId, requestId, answer);
          },
          chatInputBusy: () => {
            const input = this.inputElement;
            return !!input && input.value.trim() !== '' && input.ownerDocument?.activeElement === input;
          },
          log: this.plugin.logger.forSource('tool-permissions'),
        },
        notes: this.noteResolver(),
        undo: this.undoHost(),
      };
    }
    return this.renderCtx;
  }

  /** The plugin's undo journal for the cards' Undo (vault-undo, design.md Decision 4); none before the vault tools exist. */
  private undoHost(): UndoHost | undefined {
    const journal = this.plugin.vaultTools?.journal;
    if (!journal) return undefined;
    return undoHostFor(journal, (text) => { new Notice(text); });
  }

  /**
   * Finds notes from the vault root (note-links, design.md Decision 2): link
   * text through the metadata cache, tool paths through the vault's files.
   * Reads `this.app` on each call, so it follows renames and deletions.
   */
  private noteResolver(): NoteResolver {
    return {
      resolveNote: (linktext) => this.app.metadataCache.getFirstLinkpathDest(getLinkpath(linktext), '')?.path ?? null,
      vaultPathOf: (path) => {
        const adapter = this.app.vault.adapter as { getBasePath?: () => string };
        const basePath = typeof adapter.getBasePath === 'function' ? adapter.getBasePath() : null;
        for (const candidate of vaultPathCandidates(path, basePath, Platform.isWin ? 'win32' : 'other')) {
          const file = this.app.vault.getFileByPath(candidate);
          if (file) return file.path;
        }
        return null;
      },
    };
  }

  getViewType(): string {
    return VIEW_TYPE_COPILOT_CHAT;
  }

  getDisplayText(): string {
    return 'Copilot Chat';
  }

  getIcon(): string {
    return 'message-square';
  }

  async onOpen(): Promise<void> {
    // Load chat settings
    await this.loadSettings();

    // The prompts Up and Down recall, from every saved conversation (prompt-recall, design.md Decision 1).
    this.promptHistory = PromptHistory.fromThreads(this.settings.threads);
    this.promptWalk = new PromptWalk(this.promptHistory);
    this.log.debug('Prompt history built', { entries: this.promptHistory.entries.length });

    // Build UI
    this.buildUI();

    // Create initial thread if none exists
    if (this.settings.threads.length === 0) {
      this.createNewThread();
    } else if (this.currentThreadId) {
      // Restore current thread
      this.renderMessages();
    }

    // The chips follow the active note and its selection, and "Allowed folders", which decides
    // whether a too-large note goes as a reference or is left out (vault-context).
    const stopNote = this.plugin.activeNote.onChange(() => this.refreshContextChips());
    const stopScope = this.plugin.settingsStore.subscribe('vaultTools', () => this.refreshContextChips());
    this.stopContextListeners = () => {
      stopNote();
      stopScope();
    };
    this.refreshContextChips();
  }

  async onClose(): Promise<void> {
    this.stopContextListeners?.();
    this.stopContextListeners = null;
    this.userMessageResize?.disconnect();
    this.userMessageResize = null;
    // Save this view's conversation and, while a turn runs, the turn's (conversation-store, Decision 1).
    const toSave = new Set([this.currentThreadId, this.turnThreadId].filter((id): id is string => id !== null));
    await Promise.all([...toSave].map((id) => this.saveConversation(id)));

    // Deny open approval cards and close the sessions, then cancel the turn.
    await this.sessionManager.closeAll();

    // Abort any in-flight requests
    if (this.abortController) {
      this.abortController.abort();
    }

    for (const view of this.messageViews.values()) view.destroy();
    this.messageViews.clear();
    this.statusLine?.destroy();
  }

  private buildUI(): void {
    const container = this.containerEl.children[1];
    container.empty();
    container.addClass('copilot-chat-view');

    // Toolbar: New conversation, History, the title, verbose (conversation-list, Decision 8)
    this.toolbar = new ChatToolbar(container.createDiv(), { setIcon }, {
      newConversation: () => this.createNewThread(),
      openHistory: () => this.openHistory(),
      rename: () => this.openRename(),
      toggleVerbose: () => this.toggleVerbose(),
    });
    this.refreshTitle();

    // Messages container
    this.messagesContainer = container.createDiv({ cls: 'copilot-chat-messages' });
    // MarkdownRenderer draws [[links]] as a.internal-link; a custom view opens them itself (note-links, design.md Decision 5).
    this.registerDomEvent(this.messagesContainer, 'click', (event) => this.openNoteLink(event));
    this.registerDomEvent(this.messagesContainer, 'auxclick', (event) => {
      if (event.button === 1) this.openNoteLink(event);
    });
    this.registerDomEvent(this.messagesContainer, 'mouseover', (event) => this.previewNoteLink(event));
    // A user who scrolls away is not pulled back when a user message grows (user-message-markdown, Decision 7).
    const messagesEl = this.messagesContainer;
    // Only a move up, away from the end, unpins: growth and scroll anchoring never move up.
    let lastTop = messagesEl.scrollTop;
    this.registerDomEvent(messagesEl, 'scroll', () => {
      this.pinned = nextPinned(this.pinned, lastTop, messagesEl);
      lastTop = messagesEl.scrollTop;
    });
    if (typeof ResizeObserver !== 'undefined') {
      this.userMessageResize = new ResizeObserver(() => {
        // The labels under a user message count which of them no longer fit its line (vault-context).
        for (const view of this.messageViews.values()) view.layoutContext();
        if (this.pinned) messagesEl.scrollTop = messagesEl.scrollHeight;
      });
    }
    // The queued messages, always the last child of the messages (chat-queue).
    this.queueView = new QueuedMessagesView(this.messagesContainer.createDiv(), this.renderContext(), {
      edit: (id) => this.editQueued(id),
      play: (id) => this.playQueued(id),
    });

    // The agent's todo list and the status line, between the messages and the input
    this.todoList = new TodoList(container.createDiv(), this.renderContext());
    this.statusLine = new StatusLine(container.createDiv(), this.renderContext());
    this.updateIdleStatus();

    // Input container
    const inputContainer = container.createDiv({ cls: 'copilot-chat-input-container' });

    // The context chips (vault-context): empty and hidden until there is one.
    this.chipRow = new ContextChipRow(inputContainer.createDiv(), { setIcon }, {
      removeActive: () => {
        this.removedPath = this.lastActivePath;
        this.refreshContextChips();
      },
      restoreActive: () => {
        this.removedPath = null;
        this.refreshContextChips();
      },
      removePinned: () => this.clearSelectionContext(),
    });

    // Input row (textarea + send button side by side)
    const inputRow = inputContainer.createDiv({ cls: 'copilot-chat-input-row' });

    // Input field
    this.inputElement = inputRow.createEl('textarea', {
      cls: 'copilot-chat-input',
      attr: { placeholder: 'Type a message...', rows: '1' },
    });

    // Auto-resize textarea; an edit ends a prompt walk
    this.inputElement.addEventListener('input', () => this.onInput());

    // Enter sends (or queues), Shift+Enter adds a line, Escape cancels, Up takes back the queue, Up and Down recall
    this.inputElement.addEventListener('keydown', (e) => this.onInputKeydown(e));

    // Send button
    this.sendButton = inputRow.createEl('button', {
      cls: 'mod-cta copilot-chat-send',
      text: 'Send',
    });
    this.sendButton.addEventListener('click', () => this.handleSendButtonClick());

    // Model selector row (below input)
    const modelRow = inputContainer.createDiv({ cls: 'copilot-chat-model-row' });
    this.modelSelect = modelRow.createEl('select', { cls: 'copilot-model-select' });
    this.populateModelSelect();
    this.modelSelect.addEventListener('change', () => {
      const currentThread = this.getCurrentThread();
      if (currentThread && this.modelSelect) {
        currentThread.model = this.modelSelect.value;
        void this.sessionManager.closeSession(currentThread.id);
        void this.saveConversation(currentThread.id);
        this.updateIdleStatus();
        this.refreshContextChips();
      }
    });
    this.refreshContextChips();
  }

  /**
   * The chat input's keys; Up and Down are decided by upAction() and
   * downAction() (chat-queue Decision 4, prompt-recall Decision 3).
   */
  private onInputKeydown(e: KeyboardEvent): void {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void this.handleSendMessage();
    } else if (e.key === 'Escape') {
      this.handleAbort();
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing) {
      const input = this.inputElement;
      if (!input) return;
      const caret = caretOf(input.value, input.selectionStart, input.selectionEnd);
      if (e.key === 'ArrowUp') {
        const action = upAction(caret, this.queue.items.length);
        if (action === 'take-back-queue') {
          e.preventDefault();
          this.takeBack(this.queue.takeAll('up'));
        } else if (action === 'recall-older') {
          this.applyRecall(e, this.promptWalk.older(input.value));
        }
      } else if (downAction(caret) === 'recall-newer') {
        this.applyRecall(e, this.promptWalk.newer());
      }
    }
  }

  /** Writes a recalled prompt or the draft into the input, caret at the end; `'default'` leaves the key alone. */
  private applyRecall(e: KeyboardEvent, result: WalkResult): void {
    const input = this.inputElement;
    if (!input || result === 'default') return;
    e.preventDefault();
    if (result === 'unchanged') return;
    input.value = result.text;
    input.selectionStart = input.selectionEnd = input.value.length;
    this.resizeInput();
  }

  /** The input's text was edited by the user: resize, and end a prompt walk so the text is the draft. */
  private onInput(): void {
    this.resizeInput();
    if (this.promptWalk.active) this.promptWalk.end();
  }

  /**
   * Puts taken-back queued messages into the input, before its text, with the
   * caret at the end. Without a chip in the input, the first taken-back
   * selection comes back (design.md D-d).
   */
  private takeBack(messages: readonly QueuedMessage[]): void {
    const input = this.inputElement;
    if (input && messages.length > 0) {
      this.promptWalk.end();
      input.value = takeBackText(messages, input.value);
      if (!this.pendingSelectionContext) {
        const selection = messages.find((m) => m.selection)?.selection;
        if (selection) {
          this.pendingSelectionContext = selection;
          this.refreshContextChips();
        }
      }
      this.resizeInput();
      input.selectionStart = input.selectionEnd = input.value.length;
      input.focus();
    }
    this.renderQueue();
  }

  /** Edit: moves one queued message into the input. */
  private editQueued(id: string): void {
    const message = this.queue.take(id, 'edit');
    this.takeBack(message ? [message] : []);
  }

  populateModelSelect(): void {
    if (!this.modelSelect) return;
    this.modelSelect.empty();
    for (const model of this.plugin.availableModels) {
      const option = this.modelSelect.createEl('option', {
        text: model.name,
        value: model.id,
      });
      option.value = model.id;
    }
    this.updateModelSelectValue();
    this.updateIdleStatus();
    // A catalog that arrives later gives the budget of the conversation's model (vault-context).
    this.refreshContextChips();
  }

  private updateModelSelectValue(): void {
    if (!this.modelSelect) return;
    const currentThread = this.getCurrentThread();
    const preferred = currentThread?.model || this.defaultChatModel();
    // Use preferred model if available, otherwise fall back to first available
    const isAvailable = Array.from(this.modelSelect.options).some((o) => o.value === preferred);
    if (isAvailable) {
      this.modelSelect.value = preferred;
    } else if (this.modelSelect.options.length > 0) {
      this.modelSelect.value = this.modelSelect.options[0].value;
      // Update thread to reflect actual model being used. Its open session was
      // created with the old model, so close it like a manual model change does.
      if (currentThread && currentThread.model !== this.modelSelect.value) {
        currentThread.model = this.modelSelect.value;
        void this.sessionManager.closeSession(currentThread.id);
        void this.saveConversation(currentThread.id);
      }
    }
  }

  /**
   * Abort any in-flight request and close all Copilot sessions, e.g. before
   * the plugin replaces its Copilot client. closeAll() denies the open approval
   * cards at once, before the turn is cancelled (tool-permissions).
   */
  async resetSessions(): Promise<void> {
    const closing = this.sessionManager.closeAll();
    this.handleAbort();
    await closing;
  }

  /** The active note now; null when none is open or it cannot be read (the send logs that). */
  private activeNoteNow(): ActiveNoteSnapshot | null {
    try {
      return this.plugin.activeNote.current();
    } catch {
      return null;
    }
  }

  /**
   * Tells when another note became active: the removal of the chip ends then, and with
   * "autoIncludeContext" off every newly active note starts removed (vault-context, Decision 7).
   */
  private trackActiveNote(note: ActiveNoteSnapshot | null): void {
    const path = note?.path ?? null;
    if (path === this.lastActivePath) return;
    this.lastActivePath = path;
    this.removedPath = path !== null && !this.settings.autoIncludeContext ? path : null;
  }

  /** What the view hands core: the active note, its removal and the pinned selection. */
  private contextSource(note: ActiveNoteSnapshot | null, pinned: SelectionContext | null): ContextSource {
    return {
      activeNote: note,
      activeRemoved: note !== null && this.removedPath === note.path,
      pinned: pinned ? pinnedOf(pinned) : null,
    };
  }

  /** The prompt limit of the shown conversation's model, when the catalog has it. */
  private maxPromptTokens(): number | undefined {
    const model = this.getCurrentThread()?.model;
    return this.plugin.availableModels?.find((m) => m.id === model)?.maxPromptTokens;
  }

  /** Redraws the chips from the active note, the pinned selection and the shown conversation's model. */
  private refreshContextChips(): void {
    if (!this.chipRow) return;
    const note = this.activeNoteNow();
    this.trackActiveNote(note);
    const source = this.contextSource(note, this.pendingSelectionContext);
    const items = previewContext(source, this.maxPromptTokens(), (path) => this.plugin.canReadNote(path));
    this.chipRow.render({ items, removedActive: source.activeRemoved && note ? note.name : null });
  }

  /** "Default chat model" (chat-session), read when needed so a change applies to the next conversation. */
  private defaultChatModel(): string {
    return this.plugin.settingsStore.get('chatSession').defaultChatModel;
  }

  private getCurrentThread(): ChatThread | null {
    if (!this.currentThreadId) return null;
    return this.settings.threads.find((t) => t.id === this.currentThreadId) || null;
  }

  private createNewThread(): void {
    // A current conversation without messages is the new one (conversation-delete, Decision 6).
    const current = this.getCurrentThread();
    if (current && current.messages.length === 0) {
      this.show(current);
      new Notice('New conversation started');
      return;
    }
    this.leaveCurrent('new-conversation');
    this.addEmptyThread();
    new Notice('New conversation started');
  }

  /** Adds an empty conversation, shows it and saves it. */
  private addEmptyThread(): void {
    const thread: ChatThread = {
      id: Date.now().toString(),
      messages: [],
      model: this.defaultChatModel(),
      created: Date.now(),
      updated: Date.now(),
    };
    this.settings.threads.push(thread);
    this.show(thread);
    void this.saveConversation(thread.id);
  }

  /** The conversations this view holds: the one it shows and the one of its running turn (conversation-retention, Decision 6). */
  heldConversationIds(): string[] {
    return [this.currentThreadId, this.turnThreadId].filter((id): id is string => typeof id === 'string');
  }

  /**
   * Conversation `id` is about to be deleted (conversation-delete, design.md
   * Decision 4): when this view shows it, it leaves it like a switch and shows
   * the most recently used other conversation with messages, or a new empty
   * one. Resolves once this view's session of it is closed.
   */
  async conversationDeleting(id: string): Promise<void> {
    if (this.currentThreadId === id) {
      this.leaveCurrent('switch');
      const next = this.plugin.conversations.summaries().find((summary) => summary.id !== id);
      const thread = next ? this.settings.threads.find((t) => t.id === next.id) : undefined;
      if (thread) this.show(thread);
      else this.addEmptyThread();
    }
    await this.sessionManager.closeSession(id, 'left');
    await this.sessionManager.whenClosed(id);
  }

  /** Asks, then deletes conversation `id` (conversation-delete, Decision 4). Resolves true when it was deleted. */
  async confirmDelete(id: string): Promise<boolean> {
    const thread = this.settings.threads.find((t) => t.id === id);
    if (!thread) return false;
    const confirmed = await confirmDialog(this.app, {
      title: 'Delete conversation',
      message: `Delete "${conversationTitle(thread)}"? Its messages and its Copilot sessions are deleted. This cannot be undone.`,
      confirmText: 'Delete',
    });
    if (!confirmed) return false;
    return this.plugin.deleteConversation(id);
  }

  /** The command "Delete current conversation" (conversation-delete, Decision 5). */
  async deleteCurrent(): Promise<void> {
    const thread = this.getCurrentThread();
    if (!thread) return;
    if (thread.messages.length === 0) {
      new Notice('This conversation has no messages to delete');
      return;
    }
    await this.confirmDelete(thread.id);
  }

  /**
   * Leaves the current conversation (chat-session, "Starting another
   * conversation ends the running turn"; conversation-list, Decision 6).
   */
  private leaveCurrent(trigger: 'new-conversation' | 'switch'): void {
    // Queued messages, waiting or held, go into the input and are not sent (chat-queue, Decision 9).
    this.takeBack(this.queue.takeAll(trigger));
    this.promptWalk.end();
    // Leaving a conversation denies its open approval cards, cancels its turn
    // and closes its session, which ends its session approvals (tool-permissions).
    const previous = this.getCurrentThread();
    if (previous) {
      this.sessionManager.denyOpenPermissions(previous.id, 'left');
      this.handleAbort();
      void this.sessionManager.closeSession(previous.id, 'left');
    }
  }

  /** Makes `thread` this view's and the saved current conversation, and shows it. */
  private show(thread: ChatThread): void {
    this.currentThreadId = thread.id;
    this.settings.currentThreadId = thread.id;

    this.renderMessages();
    this.updateModelSelectValue();
    this.todoList?.render(this.sessionManager.todos(thread.id));
    this.updateIdleStatus();
    this.refreshContextChips();
    this.refreshTitle();
  }

  /**
   * Shows the earlier conversation `id` in this view (conversation-list,
   * Decision 6): the current one changes nothing; one that is gone shows a
   * notice. The next message goes into it, in a new session.
   */
  switchTo(id: string): void {
    if (id === this.currentThreadId) return;
    const thread = this.settings.threads.find((t) => t.id === id);
    if (!thread) {
      new Notice('That conversation is no longer available');
      return;
    }
    this.leaveCurrent('switch');
    this.show(thread);
    this.plugin.conversations.saveIndex().catch((error: unknown) => this.saveFailed(id, error));
    this.historyLog.info('Switched conversation', { id, messages: thread.messages.length });
  }

  /** Shows the current conversation's title in the toolbar (also after another view renamed it). */
  refreshTitle(): void {
    const thread = this.getCurrentThread();
    this.toolbar?.setTitle(thread ? conversationTitle(thread) : '');
  }

  /** Opens the history list for this view (conversation-list, Decision 1). */
  openHistory(): void {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the getter reads this view's current id at render time
    const view = this;
    new HistoryModal(this.app, {
      summaries: () => this.plugin.conversations.summaries(),
      get currentId() { return view.currentThreadId; },
      modelName: (id) => this.modelName(id),
      choose: (id) => this.switchTo(id),
      delete: (id) => this.confirmDelete(id),
    }).open();
  }

  /** Opens the rename dialog for the current conversation (conversation-list, Decision 7). */
  openRename(): void {
    const thread = this.getCurrentThread();
    if (!thread) return;
    new RenameModal(this.app, conversationTitle(thread), (name) => void this.rename(thread.id, name)).open();
  }

  /** Renames conversation `id`; every chat view shows the new title. Never rejects. */
  async rename(id: string, name: string): Promise<void> {
    let renamed: boolean;
    try {
      renamed = await this.plugin.conversations.rename(id, name);
    } catch (error) {
      this.saveFailed(id, error);
      this.plugin.refreshChatTitles();
      return;
    }
    if (!renamed) {
      new Notice('This conversation was saved by a newer version and cannot be renamed');
      return;
    }
    this.plugin.refreshChatTitles();
  }

  /** The conversation-history log (conversation-list, Decision 10). */
  private get historyLog(): Log {
    return this.plugin.logger.forSource('conversation-history');
  }

  private renderMessages(): void {
    if (!this.messagesContainer) return;

    this.messagesContainer.empty();
    this.userMessageResize?.disconnect();
    for (const view of this.messageViews.values()) view.destroy();
    this.messageViews.clear();
    if (this.queueView) this.messagesContainer.appendChild(this.queueView.el);

    const currentThread = this.getCurrentThread();
    if (!currentThread) return;

    for (const message of currentThread.messages) this.showMessage(message);
    this.refreshRegenerate();

    this.scrollToBottom(true);
  }

  /** Only the reply `regenerableReplyId` names offers Regenerate; every other one loses it (message-regenerate, Decision 1). */
  private refreshRegenerate(): void {
    const id = regenerableReplyId(this.getCurrentThread());
    for (const [messageId, view] of this.messageViews) view.setRegenerate(messageId === id);
  }

  /** Builds a message's view (src/ui/chat/message-view.ts); Copy and Insert act through this view. */
  private renderMessage(message: ChatMessage): MessageView {
    return new MessageView(message, this.renderContext(), {
      copy: (text) => {
        void navigator.clipboard.writeText(text).then(() => {
          new Notice('Copied to clipboard');
        });
      },
      insert: (text) => this.insertIntoDocument(text),
      edit: (message) => void this.editSentMessage(message),
      regenerate: (message) => void this.regenerateLastReply(message),
    });
  }

  /** Whether a turn runs or a regenerate waits for Copilot: no Edit or Regenerate then, and typed text is queued. */
  private isBusy(): boolean {
    return this.queue.turnRunning || this.regenerateBusy;
  }

  /** Regenerate on the last reply (message-regenerate): the flow is in src/ui/chat/message-regenerate.ts. */
  private async regenerateLastReply(message: ChatMessage): Promise<void> {
    const thread = this.getCurrentThread();
    if (!thread) return;
    await regenerateReply({
      confirm: (options) => confirmDialog(this.app, options),
      turnRunning: () => this.isBusy(),
      rewind: (t, eventId) => this.sessionManager.rewind(t, eventId),
      resetSession: (id) => this.sessionManager.resetSession(id),
      save: (id) => this.saveConversation(id),
      messagesRemoved: (id, options) => this.plugin.messagesRemoved(id, options),
      notice: (text) => { new Notice(text); },
      log: this.log,
      // Not sendOrQueue: the resend starts its turn at once and is not queued behind its own busy state (Decision 7).
      send: (text) => { void this.sendText(text, null); },
      busy: (on) => this.setRegenerateBusy(on),
    }, thread, message.id);
  }

  /**
   * The regenerate's busy state. When it ends without a turn running, nothing was sent: text typed
   * meanwhile is held (Play), as after any turn that does not complete (Decision 7).
   */
  private setRegenerateBusy(on: boolean): void {
    this.regenerateBusy = on;
    this.updateRunningClass();
    if (on || this.queue.turnRunning) return;
    const wasHeld = this.queue.held;
    this.queue.hold('regenerate-failed');
    if (!wasHeld && this.queue.held) this.renderQueueAndFollow();
  }

  private updateRunningClass(): void {
    this.messagesContainer?.toggleClass('copilot-turn-running', this.turnActive || this.regenerateBusy);
  }

  /** Edit on a user message (message-edit, Decision 9): the flow is in src/ui/chat/message-edit.ts. */
  private async editSentMessage(message: ChatMessage): Promise<void> {
    const thread = this.getCurrentThread();
    if (!thread) return;
    await editMessage({
      confirm: (options) => confirmDialog(this.app, options),
      hasDraft: () => (this.inputElement?.value.trim() ?? '') !== '',
      turnRunning: () => this.isBusy(),
      rewind: (t, eventId) => this.sessionManager.rewind(t, eventId),
      resetSession: (id) => this.sessionManager.resetSession(id),
      save: (id) => this.saveConversation(id),
      messagesRemoved: (id, options) => this.plugin.messagesRemoved(id, options),
      setInput: (text) => this.putInInput(text),
      notice: (text) => { new Notice(text); },
      log: this.log,
    }, thread, message.id);
  }

  /**
   * Puts `text` into the input as typed, replacing what was there, with focus and the caret at the end
   * (message-edit, Decision 8). The selection chip stays as it is.
   */
  private putInInput(text: string): void {
    const input = this.inputElement;
    if (!input) return;
    this.promptWalk.end();
    input.value = text;
    this.resizeInput();
    input.selectionStart = input.selectionEnd = input.value.length;
    input.focus();
  }

  /**
   * Messages of conversation `id` were removed by an edit (message-edit, Decision 7): this view shows it
   * without them, and on a reset drops its open session of it. Only the editing view changes its input.
   */
  messagesRemoved(id: string, options: { reset: boolean }): void {
    if (options.reset && this.sessionManager.hasSession(id)) this.sessionManager.resetSession(id);
    if (this.currentThreadId !== id) return;
    this.renderMessages();
    this.refreshTitle();
    this.todoList?.render(this.sessionManager.todos(id));
  }

  /** Adds a message to the end of the shown conversation. */
  private showMessage(message: ChatMessage): void {
    if (!this.messagesContainer) return;
    const view = this.renderMessage(message);
    this.messageViews.get(message.id)?.destroy();
    this.messageViews.set(message.id, view);
    // Above the queued messages, which stay last.
    const queueEl = this.queueView?.el;
    if (queueEl) this.messagesContainer.insertBefore(view.el, queueEl);
    else this.messagesContainer.appendChild(view.el);
    if (message.role === 'user') this.userMessageResize?.observe(view.el);
  }

  /**
   * The note Insert writes into: the active one; while the chat has focus, the
   * note last active in the main area; else any loaded note. A tab Obsidian
   * has not loaded yet (a deferred view) has no editor and is skipped.
   */
  private insertTarget(): MarkdownView | null {
    const workspace = this.app.workspace;
    const active = workspace.getActiveViewOfType(MarkdownView);
    if (active) return active;
    const recent = workspace.getMostRecentLeaf(workspace.rootSplit)?.view;
    if (recent instanceof MarkdownView) return recent;
    for (const leaf of workspace.getLeavesOfType('markdown')) {
      if (leaf.view instanceof MarkdownView) return leaf.view;
    }
    return null;
  }

  private insertIntoDocument(content: string): void {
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

  /**
   * While a reply waits or streams: shows `content` as its status line
   * ("Copilot is starting…"; empty clears it). When it is final
   * (`isStreaming` false): ends the streaming look and adds Copy and Insert
   * when the reply has text of its own.
   */
  private updateMessageContent(messageId: string, content: string, isStreaming = true): void {
    const view = this.messageViews.get(messageId);
    if (!view) return;

    if (isStreaming) view.setStarting(content);
    else view.finish(this.getCurrentThread()?.messages.find((m) => m.id === messageId));

    this.scrollToBottom();
  }

  /**
   * The note link an event happened on (note-links, design.md Decision 5): a
   * link first (a link inside an embed wins), else an embed. A link with
   * `data-tool-path` is a tool row's path.
   */
  private noteLinkOf(event: MouseEvent): { el: HTMLElement; linktext: string; kind: NoteLinkKind } | null {
    const target = event.target as HTMLElement | null;
    const link = target?.closest?.('a.internal-link') as HTMLElement | null;
    if (link) {
      const linktext = link.getAttribute('data-href') ?? link.getAttribute('href');
      return linktext ? { el: link, linktext, kind: link.hasAttribute('data-tool-path') ? 'tool-path' : 'wikilink' } : null;
    }
    const embed = target?.closest?.('.internal-embed[src]') as HTMLElement | null;
    const src = embed?.getAttribute('src');
    return embed && src ? { el: embed, linktext: src, kind: 'embed' } : null;
  }

  /**
   * Opens a clicked note link from the vault root, as reading view does: a
   * missing note is created by `openLinkText`. Ctrl/Cmd or a middle click
   * opens a new tab. A tool path opens only an existing file; when it is gone
   * a notice says so.
   */
  private openNoteLink(event: MouseEvent): void {
    const link = this.noteLinkOf(event);
    if (!link) return;
    event.preventDefault();
    let linktext = link.linktext;
    if (link.kind === 'tool-path') {
      const path = this.renderContext().notes?.vaultPathOf(link.linktext);
      if (!path) {
        new Notice(`File not found: ${link.linktext}`);
        this.log.debug('Tool path not found', { path: link.linktext });
        return;
      }
      linktext = path;
    }
    const newTab = Keymap.isModEvent(event);
    this.log.debug('Note link opened', { kind: link.kind, newTab: !!newTab, linktext });
    this.app.workspace.openLinkText(linktext, '', newTab).catch((error: unknown) => {
      this.log.error('Could not open note', { linktext }, error);
    });
  }

  /** Page preview for a hovered note link, from the vault root (the 'Page preview' core plugin decides whether to show it). */
  private previewNoteLink(event: MouseEvent): void {
    const link = this.noteLinkOf(event);
    if (!link) return;
    this.app.workspace.trigger('hover-link', {
      event,
      source: VIEW_TYPE_COPILOT_CHAT,
      hoverParent: this,
      targetEl: link.el,
      linktext: link.linktext,
      sourcePath: '',
    });
  }

  /** Shows a reply's current items in its transcript view. */
  private renderReply(messageId: string, items: readonly TranscriptItem[]): void {
    this.messageViews.get(messageId)?.render(items);
    this.scrollToBottom();
  }

  /**
   * Reads the input. While a turn runs, including a cancel the CLI has not
   * confirmed yet, the text is queued (chat-queue); else it is sent.
   */
  private async handleSendMessage(): Promise<void> {
    if (!this.inputElement || !this.messagesContainer) return;

    const content = this.inputElement.value.trim();
    if (!content) return;

    // A busy view queues the text, so it needs no conversation; else there must be one.
    if (!this.isBusy() && !this.getCurrentThread()) {
      new Notice('No active conversation');
      return;
    }

    // Capture and clear selection context before sending
    const selectionContext = this.pendingSelectionContext;
    this.clearSelectionContext();

    // Clear input; the prompt walk ends
    this.promptWalk.end();
    this.inputElement.value = '';
    this.inputElement.setCssProps({ '--copilot-chat-input-height': 'auto' });

    await this.sendOrQueue(content, selectionContext);
  }

  /**
   * One turn at a time: while a turn runs, or a regenerate waits for Copilot, the text is queued and
   * the queue sends it after the turn has ended (chat-queue); else it is sent.
   */
  private async sendOrQueue(text: string, selection: SelectionContext | null): Promise<void> {
    if (this.isBusy()) {
      this.queue.add(text, selection);
      this.renderQueueAndFollow();
      return;
    }
    await this.sendText(text, selection);
  }

  /**
   * The one send path for a typed, a queued and a played message: runs its
   * turn, then, after a completed turn, the next queued message (chat-queue,
   * design.md Decision 2).
   */
  private async sendText(text: string, selection: SelectionContext | null): Promise<void> {
    let next: { text: string; selection: SelectionContext | null } | null = { text, selection };
    while (next) {
      const currentThread = this.getCurrentThread();
      if (!currentThread) return;
      const ending = await this.runTurnFor(currentThread, next.text, next.selection);
      const wasHeld = this.queue.held;
      next = this.queue.turnEnded(ending); // logs "Sending queued message"
      // The queue became held: bring the held blocks into view, as when a message is queued.
      if (!wasHeld && this.queue.held) this.renderQueueAndFollow();
      else this.renderQueue();
    }
  }

  /** Sends one held message now (Play); only while no turn runs. */
  private playQueued(id: string): void {
    if (!this.getCurrentThread()) return;
    const message = this.queue.play(id);
    this.renderQueue();
    if (message) void this.sendText(message.text, message.selection);
  }

  /**
   * Redraws the queue and, when the messages were near the bottom before the
   * redraw, scrolls to the bottom after it (design.md Decision 6): a queued
   * block is taller than the follow margin, so measuring afterwards would never
   * follow. A user who has scrolled up is not pulled down.
   */
  private renderQueueAndFollow(): void {
    const el = this.messagesContainer;
    const follow = !!el && isNearBottom(el);
    this.renderQueue();
    if (follow) this.scrollToBottom(true);
  }

  private renderQueue(): void {
    this.queueView?.render(this.queue.items, { held: this.queue.held, turnRunning: this.queue.turnRunning });
  }

  /** One turn: the user message and reply, the prompt with context read now, the send and the save. */
  private async runTurnFor(currentThread: ChatThread, content: string, selectionContext: SelectionContext | null): Promise<TurnEnding> {
    this.setTurnRunning(true);
    this.queue.turnStarted();
    this.renderQueue();

    // Add user message
    const userMessage: ChatMessage = {
      id: Date.now().toString(),
      role: 'user',
      content,
      timestamp: Date.now(),
    };

    currentThread.messages.push(userMessage);
    // Every sent prompt, typed, queued or played, can be recalled (prompt-recall, design.md Decision 1).
    this.promptHistory.record(content);
    this.showMessage(userMessage);
    // The first prompt gives an unnamed conversation its title (conversation-list, Decision 2).
    if (currentThread.id === this.currentThreadId) this.refreshTitle();

    // Create assistant message placeholder
    const assistantMessage: ChatMessage = {
      id: (Date.now() + 1).toString(),
      role: 'assistant',
      content: '',
      timestamp: Date.now(),
      streaming: true,
    };

    currentThread.messages.push(assistantMessage);
    this.showMessage(assistantMessage);
    // No reply offers Regenerate while this one streams.
    this.refreshRegenerate();

    this.scrollToBottom(true);

    // This turn's controller; Escape aborts it, and only this turn clears it.
    const controller = new AbortController();
    this.abortController = controller;
    this.turnThreadId = currentThread.id;

    // The reply's timeline, built from the turn's events (chat-transcript).
    const transcript = new ReplyTranscript(this.log);
    assistantMessage.items = [];
    const started = Date.now();
    this.statusLine?.start(started);

    let result: TurnResult;
    let turnEnded = false;
    let notConnected = false;
    let sawOutput = false;
    // Until the first output, say that the message waits for Copilot to start:
    // while starting, with a start queued, or during a Reconnect (runtime.waiting).
    if (this.plugin.runtime?.waiting) {
      this.updateMessageContent(assistantMessage.id, STARTING_TEXT);
    }
    try {
      // The context is read now; the prompt is built once the Copilot session is known (vault-context, Decision 4).
      const prepared = prepareContext({
        port: this.plugin.activeNote,
        activeRemoved: (note) => {
          this.trackActiveNote(note);
          return this.removedPath === note.path;
        },
        pinned: selectionContext ? pinnedOf(selectionContext) : null,
        maxPromptTokens: this.plugin.availableModels?.find((m) => m.id === currentThread.model)?.maxPromptTokens,
        canRead: (path) => this.plugin.canReadNote(path),
        log: this.plugin.logger.forSource('vault-context'),
      });

      result = await this.sessionManager.sendMessage(
        currentThread,
        (session) => {
          const built = prepared.build(content, session);
          // The labels go with the message once the context is prepared; a turn that fails before keeps none.
          if (built.labels.length > 0) {
            userMessage.context = built.labels;
            this.messageViews.get(userMessage.id)?.setContext(built.labels);
          }
          return { text: built.text, notes: built.notes };
        },
        (event) => {
          if (turnEnded) return;
          if (!sawOutput && event.type !== 'activity') {
            sawOutput = true;
            this.updateMessageContent(assistantMessage.id, '');
          }
          // Where the prompt sits in Copilot's session; the first one is the user's (message-edit, Decision 2).
          if (event.type === 'user-turn' && !userMessage.cli && event.sessionId) {
            userMessage.cli = { sessionId: event.sessionId, eventId: event.eventId };
          }
          transcript.apply(event);
          if (event.type === 'context' && !event.agentId) {
            this.contextUse.set(currentThread.id, { currentTokens: event.currentTokens, tokenLimit: event.tokenLimit });
          }
          if (event.type === 'intent') this.statusLine?.setIntent(transcript.state.intent);
          // The reply text and a compact copy of the timeline stay current, so a save during the turn keeps them.
          assistantMessage.content = transcript.replyText;
          const saved = transcript.savedItemsIfDue();
          if (saved) assistantMessage.items = saved;
          this.renderReply(assistantMessage.id, transcript.tree());
        },
        controller.signal
      );
    } catch (error) {
      // Errors before the turn started: Stop while waiting for Copilot to start,
      // Copilot not running (the message says why and points to Reconnect), or
      // a session that could not be created.
      if (error instanceof Error && error.name === 'AbortError') {
        result = { status: 'cancelled', text: '', cancelConfirmed: true };
      } else {
        notConnected = isRuntimeNotRunning(error);
        const message = error instanceof Error ? error.message : 'Unknown error';
        result = { status: 'failed', text: '', error: message };
      }
    } finally {
      turnEnded = true;
      if (this.abortController === controller) {
        this.abortController = null;
        this.turnThreadId = null;
      }
      this.setTurnRunning(false);
    }

    // Nothing was sent: the selection chip stays (vault-context, "The selection chip goes with the next message").
    if (notConnected && selectionContext && !this.pendingSelectionContext) {
      this.pendingSelectionContext = selectionContext;
      this.refreshContextChips();
    }

    if (result.runtimeLost) {
      // The runtime manager logged the crash at error; the reply says what happened.
      this.log.warn('Reply ended:', result.error);
    } else if (result.status === 'failed' || result.status === 'inactive') {
      this.log.error('Error sending message:', result.error);
      new Notice(`Error: ${result.error ?? 'Unknown error'}`);
    }

    // The message is final now: no later output reaches it. Running blocks
    // stop, the note for how the turn ended is added, and the reply text is
    // only the agent's own text (Copy and Insert use it).
    const outcome = replyOutcome(result);
    transcript.finish(outcome, result.text);
    const { tokens } = transcript.state;
    assistantMessage.content = transcript.replyText;
    assistantMessage.items = transcript.savedItems();
    assistantMessage.turn = {
      status: outcome.status,
      durationMs: Date.now() - started,
      ...(tokens.input ? { inputTokens: tokens.input } : {}),
      ...(tokens.output ? { outputTokens: tokens.output } : {}),
    };
    assistantMessage.streaming = false;
    this.renderReply(assistantMessage.id, transcript.tree());
    this.updateMessageContent(assistantMessage.id, assistantMessage.content, false);
    this.refreshRegenerate();
    // The idle state of the conversation on screen, which may no longer be this turn's (turn-end-fixes, Decision 1).
    this.statusLine?.stop(...this.idleStatus());
    currentThread.updated = Date.now();
    await this.saveConversation(currentThread.id);
    return turnEnding(result, notConnected);
  }

  /** The button reads Send while idle and Stop while a turn runs. */
  private handleSendButtonClick(): void {
    if (this.abortController) {
      this.handleAbort();
    } else {
      void this.handleSendMessage();
    }
  }

  /** While a turn runs the button is a Stop button and the model select is disabled. */
  private setTurnRunning(running: boolean): void {
    if (this.sendButton) {
      this.sendButton.setText(running ? 'Stop' : 'Send');
      this.sendButton.setAttribute('aria-label', running ? 'Stop the reply' : 'Send message');
      if (running) {
        this.sendButton.removeClass('mod-cta');
      } else {
        this.sendButton.addClass('mod-cta');
      }
      this.sendButton.disabled = false;
    }
    if (this.modelSelect) this.modelSelect.disabled = running;
    // No user message offers Edit and no reply Regenerate while a turn runs (message-edit, Decision 9).
    this.turnActive = running;
    this.updateRunningClass();
  }

  /**
   * The CLI stopped unexpectedly (runtime-crash-recovery, Decision 3): ends the
   * running reply at once with `reason` (it keeps its text and is not sent
   * again), and forgets the sessions, which belonged to the CLI that is gone.
   */
  endRunningTurn(reason: string): void {
    if (this.abortController && !this.abortController.signal.aborted) {
      this.abortController.abort(new RuntimeLost(reason));
    }
    this.sessionManager.forgetAllSessions();
  }

  private handleAbort(): void {
    // Only ask the turn to stop. The button stays disabled until the turn has
    // ended (the CLI confirmed the cancel), then setTurnRunning restores Send.
    if (this.abortController && !this.abortController.signal.aborted) {
      this.abortController.abort();
      if (this.sendButton) this.sendButton.disabled = true;
      new Notice('Request aborted');
    }
  }

  /**
   * Follows new content only while the user is near the bottom (within
   * FOLLOW_BOTTOM_PX), so a user who scrolled up is not pulled down
   * (chat-transcript, design.md Decision 5). `force` scrolls anyway: a sent
   * message and a reopened conversation start at the bottom.
   */
  private scrollToBottom(force = false): void {
    const el = this.messagesContainer;
    if (!el) return;
    if (force || isNearBottom(el)) {
      el.scrollTop = el.scrollHeight;
      this.pinned = true;
    }
  }

  private resizeInput(): void {
    if (!this.inputElement) return;
    this.inputElement.setCssProps({ '--copilot-chat-input-height': 'auto' });
    this.inputElement.setCssProps({
      '--copilot-chat-input-height': `${this.inputElement.scrollHeight}px`,
    });
  }

  public setContextAndFocus(selection: SelectionContext): void {
    if (!this.inputElement) return;

    this.pendingSelectionContext = selection;
    this.refreshContextChips();
    this.inputElement.focus();
  }

  private clearSelectionContext(): void {
    this.pendingSelectionContext = null;
    this.refreshContextChips();
  }

  /** Takes the plugin's shared chat data; this view starts on the saved current conversation. */
  async loadSettings(): Promise<void> {
    this.settings = this.plugin.chatData;
    this.currentThreadId = this.settings.currentThreadId;
  }

  /** Saves one conversation and the list (conversation-store); never rejects. */
  async saveConversation(threadId: string): Promise<void> {
    try {
      await this.plugin.conversations.save(threadId);
    } catch (error) {
      this.saveFailed(threadId, error);
    }
  }

  /** A conversation save failed: logged each time; the plugin shows one notice per run (design.md Decision 11). */
  private saveFailed(threadId: string, error: unknown): void {
    this.plugin.logger.forSource('conversation-history').error('Could not save the conversation', { id: threadId }, error);
    this.plugin.reportConversationSaveFailure();
  }

  /** Switches this view between compact and verbose (chat-transcript); not saved. */
  toggleVerbose(): void {
    this.verbose = !this.verbose;
    this.renderContext().verbose = this.verbose;
    this.containerEl.toggleClass('is-verbose', this.verbose);
    for (const view of this.messageViews.values()) view.setVerbose(this.verbose);
    this.log.debug(`Verbose transcript ${this.verbose ? 'on' : 'off'}`);
  }

  get isVerbose(): boolean {
    return this.verbose;
  }

  /** A conversation's todo list changed; shown when it is this view's conversation. */
  private showTodos(threadId: string, items: TodoItem[] | null): void {
    if (threadId === this.currentThreadId) this.todoList?.render(items);
  }

  /** The model's name from the catalog, else its id. */
  private modelName(modelId: string): string {
    return this.plugin.availableModels?.find((m) => m.id === modelId)?.name ?? modelId;
  }

  /** The current conversation's model name and context use, for the idle status line. */
  private idleStatus(): [model: string, context: ContextUse | undefined] {
    const thread = this.getCurrentThread();
    return [thread ? this.modelName(thread.model) : '', thread ? this.contextUse.get(thread.id) : undefined];
  }

  /** The status line while idle: the current conversation's model and context use. */
  private updateIdleStatus(): void {
    this.statusLine?.showIdle(...this.idleStatus());
  }
}

/** The selection chip's selection as core's pinned item. */
function pinnedOf(selection: SelectionContext): PinnedSelection {
  return { text: selection.text, name: selection.sourceFile, path: selection.path, fromLine: selection.fromLine, toLine: selection.toLine };
}

export { VIEW_TYPE_COPILOT_CHAT };
