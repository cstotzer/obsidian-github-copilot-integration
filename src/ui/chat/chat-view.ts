import { ItemView, WorkspaceLeaf, MarkdownRenderer, Notice, setIcon } from 'obsidian';
import type { ChatViewHost } from './chat-view-host';
import { CHAT_SYSTEM_MESSAGE, ChatSessionManager, chatSystemMessage } from '../../core/chat-session/session-manager';
import { ChatRunState, type RunChange } from '../../core/chat/run-state';
import { defaultChatData, type ChatData, type ChatMessage, type ChatThread } from '../../core/chat/types';
import { RuntimeLost, type TurnResult } from '../../core/turn/run-turn';
import type { Log } from '../../core/diagnostics/logger';
import type { TodoItem } from '../../core/ports/copilot-session';
import { finishReply, newTurnMessages, turnErrorResult } from '../../core/chat/turn-messages';
import { ReplyTranscript } from '../../core/chat/transcript/reply-transcript';
import { browserTimers, type RenderContext, type UndoHost } from './context';
import { undoHostFor } from './undo-host';
import { mountChatInput, type ChatInput } from './chat-input';
import { NoteActions } from './note-actions';
import { ChatContext } from './chat-context';
import { editMessage } from './message-edit';
import { regenerateReply } from './message-regenerate';
import { StatusLine, type ContextUse } from './status-line';
import { TodoList } from './todo-list';
import { ChatQueue, turnEnding, type SelectionContext, type TurnEnding } from '../../core/chat/queue';
import { QueuedMessagesView } from './queued-messages';
import { PromptInput } from './prompt-input';
import { MessageList } from './message-list';
import { Conversations } from './conversations';
import { ContextChipRow } from './context-chips';
import { ChatToolbar } from './toolbar';
import { confirmDialog } from '../settings/confirm-modal';

export const VIEW_TYPE_COPILOT_CHAT = 'copilot-chat';

/** Shown in the reply while a message waits for Copilot to start. */
export const STARTING_TEXT = 'Copilot is starting…';

// ── Copilot Chat View ──────────────────────────────────────────────────────────

export class CopilotChatView extends ItemView {
  host: ChatViewHost;
  sessionManager: ChatSessionManager;
  /** The shared chat data (one copy for every chat view): the conversation store's conversations and the chat options. */
  settings: ChatData;
  /** What this view runs: its current conversation (the saved one is the one most recently started in any view), the running turn and a waiting regenerate. */
  readonly run = new ChatRunState();

  private messagesContainer: HTMLElement | null = null;
  /** The message input (a CodeMirror editor, src/ui/chat/chat-input.ts); null before onOpen and when it could not be created. */
  private input: ChatInput | null = null;
  private sendButton: HTMLButtonElement | null = null;
  /** The chips above the input: the active note, a selection, the restore chip (vault-context). */
  private chipRow: ContextChipRow | null = null;
  private modelSelect: HTMLSelectElement | null = null;
  /** Verbose transcript in this view (not saved). */
  private verbose = false;
  private statusLine: StatusLine | null = null;
  private toolbar: ChatToolbar | null = null;
  private todoList: TodoList | null = null;
  /** The last context use the CLI reported, per conversation, in this session. */
  private contextUse: Map<string, ContextUse> = new Map();
  private renderCtx: RenderContext | null = null;
  /** Messages typed while a turn runs (chat-queue); sent one by one after a completed turn. */
  private queue: ChatQueue;
  /** The queued blocks below the messages (chat-queue). */
  private queueView: QueuedMessagesView | null = null;
  /** Note links and Insert (note-actions.ts). */
  readonly notes: NoteActions;
  /** The active note, the chips and the pinned selection (chat-context.ts). */
  readonly context: ChatContext;
  /** The input's keys, taking the queue back and the prompts Up and Down recall (prompt-input.ts). */
  readonly prompt: PromptInput;
  /** The shown messages and their scroll (message-list.ts). */
  readonly messageList: MessageList;
  /** The conversations of this view: the shown one, new, switch, delete, rename, save (conversations.ts). */
  readonly conversations: Conversations;

  constructor(leaf: WorkspaceLeaf, host: ChatViewHost) {
    super(leaf);
    this.host = host;
    this.sessionManager = new ChatSessionManager(() => host.runtime(), host.log('chat-session'), {
      onTodos: (threadId, items) => this.showTodos(threadId, items),
      // Read per new session: a settings change applies to the next conversation (vault-tools).
      tools: () => host.vaultTools()?.tools() ?? [],
      agents: () => host.vaultTools()?.agents() ?? [],
      // Without VaultTools the session gets no tools, so its message names none (vault-write-toggle, Decision 4).
      systemMessage: () => { const vaultTools = host.vaultTools(); return vaultTools ? chatSystemMessage(vaultTools.writesEnabled) : CHAT_SYSTEM_MESSAGE; },
      // Undo notes for the agent (vault-undo), read when used like the tools above.
      undoNotes: {
        bind: (toolCallId, conversationId) => host.vaultTools()?.undoNotes.bind(toolCallId, conversationId),
        take: (conversationId) => host.vaultTools()?.undoNotes.take(conversationId) ?? null,
      },
      // A conversation records its Copilot sessions (conversation-store, Decision 8).
      onSessionCreated: (threadId, sessionId) => {
        host.conversations().recordSession(threadId, sessionId).catch((error: unknown) => this.conversations.saveFailed(threadId, error));
      },
    });
    this.settings = defaultChatData();
    this.queue = new ChatQueue(host.log('chat-session'));
    this.notes = new NoteActions(host, { app: () => this.app, hoverParent: this, hoverSource: VIEW_TYPE_COPILOT_CHAT });
    this.context = new ChatContext(host, {
      data: () => this.settings,
      currentModel: () => this.conversations.current()?.model,
      chipRow: () => this.chipRow,
      input: () => this.input,
    });
    this.prompt = new PromptInput(host, {
      input: () => this.input,
      queueLength: () => this.queue.items.length,
      takeAllQueued: (trigger) => this.queue.takeAll(trigger),
      takeQueued: (id) => this.queue.take(id, 'edit'),
      renderQueue: () => this.renderQueue(),
      send: () => { void this.handleSendMessage(); },
      abort: () => this.handleAbort(),
      hasSelection: () => this.context.selection !== null,
      restoreSelection: (selection) => this.context.restoreSelection(selection),
    });
    this.messageList = new MessageList({
      el: () => this.messagesContainer,
      queueEl: () => this.queueView?.el,
      currentThread: () => this.conversations.current(),
      renderContext: () => this.renderContext(),
      listen: (el, type, handler) => this.registerDomEvent(el, type, handler),
      insert: (text) => this.notes.insert(text),
      edit: (message) => this.editSentMessage(message),
      regenerate: (message) => this.regenerateLastReply(message),
    });
    this.conversations = new Conversations(host, this.run, {
      data: () => this.settings,
      sessions: () => this.sessionManager,
      app: () => this.app,
      defaultModel: () => this.defaultChatModel(),
      modelName: (id) => this.modelName(id),
      shown: (thread) => {
        this.messageList.renderAll();
        this.updateModelSelectValue();
        this.todoList?.render(this.sessionManager.todos(thread.id));
        this.updateIdleStatus();
        this.context.refresh();
      },
      takeBackQueue: (trigger) => this.prompt.takeBack(this.queue.takeAll(trigger)),
      endWalk: () => this.prompt.endWalk(),
      abort: () => this.handleAbort(),
      renderMessages: () => this.messageList.renderAll(),
      renderTodos: (id) => this.todoList?.render(this.sessionManager.todos(id)),
      setTitle: (text) => this.toolbar?.setTitle(text),
    });
    this.run.onChange((change) => this.renderRunState(change));
  }

  private get log(): Log {
    return this.host.log('chat-session');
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
            if (this.run.turnThreadId) this.sessionManager.answerPermission(this.run.turnThreadId, requestId, answer);
          },
          chatInputBusy: () => {
            const input = this.input;
            return !!input && input.text.trim() !== '' && input.hasFocus();
          },
          log: this.host.log('tool-permissions'),
        },
        notes: this.notes.resolver(),
        undo: this.undoHost(),
      };
    }
    return this.renderCtx;
  }

  /** The plugin's undo journal for the cards' Undo (vault-undo, design.md Decision 4); none before the vault tools exist. */
  private undoHost(): UndoHost | undefined {
    const journal = this.host.vaultTools()?.journal;
    if (!journal) return undefined;
    return undoHostFor(journal, (text) => { new Notice(text); });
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
    this.prompt.loadHistory(this.settings.threads);

    // Build UI
    this.buildUI();

    // Create initial thread if none exists
    if (this.settings.threads.length === 0) {
      this.conversations.createNew();
    } else if (this.run.currentThreadId) {
      // Restore current thread
      this.messageList.renderAll();
    }

    // The chips follow the active note, its selection and "Allowed folders" (vault-context).
    this.context.start();
  }

  async onClose(): Promise<void> {
    this.context.stop();
    this.messageList.detach();
    // Save this view's conversation and, while a turn runs, the turn's (conversation-store, Decision 1).
    const toSave = new Set(this.run.heldThreadIds());
    await Promise.all([...toSave].map((id) => this.conversations.save(id)));

    // Deny open approval cards and close the sessions, then cancel the turn.
    await this.sessionManager.closeAll();

    // Abort any in-flight requests
    this.run.abortTurn();

    this.messageList.destroy();
    this.statusLine?.destroy();
    this.input?.destroy();
    this.input = null;
  }

  private buildUI(): void {
    const container = this.containerEl.children[1];
    container.empty();
    container.addClass('copilot-chat-view');

    // Toolbar: New conversation, History, the title, verbose (conversation-list, Decision 8)
    this.toolbar = new ChatToolbar(container.createDiv(), { setIcon }, {
      newConversation: () => this.conversations.createNew(),
      openHistory: () => this.openHistory(),
      rename: () => this.openRename(),
      toggleVerbose: () => this.toggleVerbose(),
    });
    this.refreshTitle();

    // Messages container
    this.messagesContainer = container.createDiv({ cls: 'copilot-chat-messages' });
    // MarkdownRenderer draws [[links]] as a.internal-link; a custom view opens them itself (note-links, design.md Decision 5).
    this.registerDomEvent(this.messagesContainer, 'click', (event) => this.notes.open(event));
    this.registerDomEvent(this.messagesContainer, 'auxclick', (event) => {
      if (event.button === 1) this.notes.open(event);
    });
    this.registerDomEvent(this.messagesContainer, 'mouseover', (event) => this.notes.preview(event));
    // The scroll follows new content only near the end; a user message that grows keeps a pinned view there.
    this.messageList.attach(this.messagesContainer);
    // The queued messages, always the last child of the messages (chat-queue).
    this.queueView = new QueuedMessagesView(this.messagesContainer.createDiv(), this.renderContext(), {
      edit: (id) => this.prompt.editQueued(id),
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
      removeActive: () => this.context.removeActive(),
      restoreActive: () => this.context.restoreActive(),
      removePinned: () => this.context.clearSelection(),
    });

    // Input row (editor + send button side by side)
    const inputRow = inputContainer.createDiv({ cls: 'copilot-chat-input-row' });

    // Input field: Enter sends (or queues), Shift+Enter adds a line, Escape cancels, Up takes back the queue,
    // Up and Down recall; an edit ends a prompt walk (codemirror-input Decision 8)
    this.input = mountChatInput(inputRow, {
      placeholder: 'Type a message...',
      keys: {
        enter: () => this.prompt.onKey('Enter'),
        escape: () => { this.prompt.onKey('Escape'); },
        up: () => this.prompt.onKey('ArrowUp'),
        down: () => this.prompt.onKey('ArrowDown'),
      },
      onEdit: () => this.prompt.onEdit(),
      log: this.log,
    });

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
      const currentThread = this.conversations.current();
      if (currentThread && this.modelSelect) {
        currentThread.model = this.modelSelect.value;
        void this.sessionManager.closeSession(currentThread.id);
        void this.conversations.save(currentThread.id);
        this.updateIdleStatus();
        this.context.refresh();
      }
    });
    this.context.refresh();
  }

  populateModelSelect(): void {
    if (!this.modelSelect) return;
    this.modelSelect.empty();
    for (const model of this.host.models()) {
      const option = this.modelSelect.createEl('option', {
        text: model.name,
        value: model.id,
      });
      option.value = model.id;
    }
    this.updateModelSelectValue();
    this.updateIdleStatus();
    // A catalog that arrives later gives the budget of the conversation's model (vault-context).
    this.context.refresh();
  }

  private updateModelSelectValue(): void {
    if (!this.modelSelect) return;
    const currentThread = this.conversations.current();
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
        void this.conversations.save(currentThread.id);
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

  /** "Default chat model" (chat-session), read when needed so a change applies to the next conversation. */
  private defaultChatModel(): string {
    return this.host.chatSession().defaultChatModel;
  }

  /** The conversations this view holds: the one it shows and the one of its running turn (conversation-retention, Decision 6). */
  heldConversationIds(): string[] {
    return this.run.heldThreadIds();
  }

  /** Conversation `id` is about to be deleted: leaves it when this view shows it (conversation-delete, Decision 4). */
  conversationDeleting(id: string): Promise<void> {
    return this.conversations.deleting(id);
  }

  /** The command "Delete current conversation" (conversation-delete, Decision 5). */
  deleteCurrent(): Promise<void> {
    return this.conversations.deleteCurrent();
  }

  /** Messages of conversation `id` were removed by an edit (message-edit, Decision 7). */
  messagesRemoved(id: string, options: { reset: boolean }): void {
    this.conversations.messagesRemoved(id, options);
  }

  /** Opens the history list for this view (conversation-list, Decision 1). */
  openHistory(): void {
    this.conversations.openHistory();
  }

  /** Opens the rename dialog for the current conversation (conversation-list, Decision 7). */
  openRename(): void {
    this.conversations.openRename();
  }

  /** Shows the current conversation's title in the toolbar (also after another view renamed it). */
  refreshTitle(): void {
    this.conversations.refreshTitle();
  }

  /** Whether a turn runs or a regenerate waits for Copilot: no Edit or Regenerate then, and typed text is queued. */
  private isBusy(): boolean {
    return this.queue.turnRunning || this.run.regenerateBusy;
  }

  /** Regenerate on the last reply (message-regenerate): the flow is in src/ui/chat/message-regenerate.ts. */
  private async regenerateLastReply(message: ChatMessage): Promise<void> {
    const thread = this.conversations.current();
    if (!thread) return;
    await regenerateReply({
      confirm: (options) => confirmDialog(this.app, options),
      turnRunning: () => this.isBusy(),
      rewind: (t, eventId) => this.sessionManager.rewind(t, eventId),
      resetSession: (id) => this.sessionManager.resetSession(id),
      save: (id) => this.conversations.save(id),
      messagesRemoved: (id, options) => this.host.messagesRemoved(id, options),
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
    this.run.setRegenerateBusy(on);
    if (on || this.queue.turnRunning) return;
    const wasHeld = this.queue.held;
    this.queue.hold('regenerate-failed');
    if (!wasHeld && this.queue.held) this.renderQueueAndFollow();
  }

  /** Edit on a user message (message-edit, Decision 9): the flow is in src/ui/chat/message-edit.ts. */
  private async editSentMessage(message: ChatMessage): Promise<void> {
    const thread = this.conversations.current();
    if (!thread) return;
    await editMessage({
      confirm: (options) => confirmDialog(this.app, options),
      hasDraft: () => (this.input?.text.trim() ?? '') !== '',
      turnRunning: () => this.isBusy(),
      rewind: (t, eventId) => this.sessionManager.rewind(t, eventId),
      resetSession: (id) => this.sessionManager.resetSession(id),
      save: (id) => this.conversations.save(id),
      messagesRemoved: (id, options) => this.host.messagesRemoved(id, options),
      setInput: (text) => this.prompt.put(text),
      notice: (text) => { new Notice(text); },
      log: this.log,
    }, thread, message.id);
  }

  /**
   * Reads the input. While a turn runs, including a cancel the CLI has not
   * confirmed yet, the text is queued (chat-queue); else it is sent.
   */
  private async handleSendMessage(): Promise<void> {
    if (!this.input || !this.messagesContainer) return;

    const content = this.input.text.trim();
    if (!content) return;

    // A busy view queues the text, so it needs no conversation; else there must be one.
    if (!this.isBusy() && !this.conversations.current()) {
      new Notice('No active conversation');
      return;
    }

    // Capture and clear selection context before sending
    const selectionContext = this.context.takeSelection();

    // Clear input; the prompt walk ends
    this.prompt.endWalk();
    this.input.clear();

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
      const currentThread = this.conversations.current();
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
    if (!this.conversations.current()) return;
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
    const follow = this.messageList.nearBottom();
    this.renderQueue();
    if (follow) this.messageList.scrollToBottom(true);
  }

  private renderQueue(): void {
    this.queueView?.render(this.queue.items, { held: this.queue.held, turnRunning: this.queue.turnRunning });
  }

  /** One turn: the user message and reply, the prompt with context read now, the send and the save. */
  private async runTurnFor(currentThread: ChatThread, content: string, selectionContext: SelectionContext | null): Promise<TurnEnding> {
    const signal = this.run.startTurn(currentThread.id);
    this.queue.turnStarted();
    this.renderQueue();

    // The user message and the reply placeholder
    const { userMessage, assistantMessage } = newTurnMessages(content, Date.now());

    currentThread.messages.push(userMessage);
    // Every sent prompt, typed, queued or played, can be recalled (prompt-recall, design.md Decision 1).
    this.prompt.record(content);
    this.messageList.show(userMessage);
    // The first prompt gives an unnamed conversation its title (conversation-list, Decision 2).
    if (currentThread.id === this.run.currentThreadId) this.refreshTitle();

    currentThread.messages.push(assistantMessage);
    this.messageList.show(assistantMessage);
    // No reply offers Regenerate while this one streams.
    this.messageList.refreshRegenerate();

    this.messageList.scrollToBottom(true);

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
    if (this.host.runtime()?.waiting) {
      this.messageList.updateMessageContent(assistantMessage.id, STARTING_TEXT);
    }
    try {
      // The context is read now; the prompt is built once the Copilot session is known (vault-context, Decision 4).
      const prepared = this.context.prepare(selectionContext, currentThread.model);

      result = await this.sessionManager.sendMessage(
        currentThread,
        (session) => {
          const built = prepared.build(content, session);
          // The labels go with the message once the context is prepared; a turn that fails before keeps none.
          if (built.labels.length > 0) {
            userMessage.context = built.labels;
            this.messageList.setContext(userMessage.id, built.labels);
          }
          return { text: built.text, notes: built.notes };
        },
        (event) => {
          if (turnEnded) return;
          if (!sawOutput && event.type !== 'activity') {
            sawOutput = true;
            this.messageList.updateMessageContent(assistantMessage.id, '');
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
          this.messageList.renderReply(assistantMessage.id, transcript.tree());
        },
        signal
      );
    } catch (error) {
      // Errors before the turn started (turnErrorResult says what each means).
      ({ result, notConnected } = turnErrorResult(error));
    } finally {
      turnEnded = true;
      this.run.endTurn(signal);
    }

    // Nothing was sent: the selection chip stays (vault-context, "The selection chip goes with the next message").
    if (notConnected && selectionContext) this.context.restoreSelection(selectionContext);

    if (result.runtimeLost) {
      // The runtime manager logged the crash at error; the reply says what happened.
      this.log.warn('Reply ended:', result.error);
    } else if (result.status === 'failed' || result.status === 'inactive') {
      this.log.error('Error sending message:', result.error);
      new Notice(`Error: ${result.error ?? 'Unknown error'}`);
    }

    // The message is final now (finishReply).
    finishReply(assistantMessage, transcript, result, started, Date.now());
    this.messageList.renderReply(assistantMessage.id, transcript.tree());
    this.messageList.updateMessageContent(assistantMessage.id, assistantMessage.content, false);
    this.messageList.refreshRegenerate();
    // The idle state of the conversation on screen, which may no longer be this turn's (turn-end-fixes, Decision 1).
    this.statusLine?.stop(...this.idleStatus());
    currentThread.updated = Date.now();
    await this.conversations.save(currentThread.id);
    return turnEnding(result, notConnected);
  }

  /** The button reads Send while idle and Stop while a turn runs. */
  private handleSendButtonClick(): void {
    if (this.run.hasTurn) {
      this.handleAbort();
    } else {
      void this.handleSendMessage();
    }
  }

  /**
   * The run state changed (design.md Q3). A turn starting or ending: while it runs the button is a
   * Stop button and the model select is disabled; no user message offers Edit and no reply Regenerate
   * (message-edit, Decision 9). Stop: the button stays disabled until the turn has ended (the CLI
   * confirmed the cancel), then the turn's end restores Send. A regenerate waiting sets only the class.
   */
  private renderRunState(change: RunChange): void {
    if (change === 'turn-started' || change === 'turn-ended') {
      const running = change === 'turn-started';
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
    } else if (change === 'stop-requested') {
      if (this.sendButton) this.sendButton.disabled = true;
    }
    if (change === 'current-thread') return;
    this.messagesContainer?.toggleClass('copilot-turn-running', this.run.running);
  }

  /**
   * The CLI stopped unexpectedly (runtime-crash-recovery, Decision 3): ends the
   * running reply at once with `reason` (it keeps its text and is not sent
   * again), and forgets the sessions, which belonged to the CLI that is gone.
   */
  endRunningTurn(reason: string): void {
    this.run.abortTurn(new RuntimeLost(reason));
    this.sessionManager.forgetAllSessions();
  }

  private handleAbort(): void {
    // Only ask the turn to stop. The button stays disabled until the turn has
    // ended (the CLI confirmed the cancel), then renderRunState restores Send.
    if (this.run.requestStop()) new Notice('Request aborted');
  }

  public setContextAndFocus(selection: SelectionContext): void {
    this.context.pin(selection);
  }

  /** Takes the plugin's shared chat data; this view starts on the saved current conversation. */
  async loadSettings(): Promise<void> {
    this.settings = this.host.chatData();
    this.run.setCurrentThread(this.settings.currentThreadId);
  }

  /** Switches this view between compact and verbose (chat-transcript); not saved. */
  toggleVerbose(): void {
    this.verbose = !this.verbose;
    this.renderContext().verbose = this.verbose;
    this.containerEl.toggleClass('is-verbose', this.verbose);
    this.messageList.setVerbose(this.verbose);
    this.log.debug(`Verbose transcript ${this.verbose ? 'on' : 'off'}`);
  }

  get isVerbose(): boolean {
    return this.verbose;
  }

  /** A conversation's todo list changed; shown when it is this view's conversation. */
  private showTodos(threadId: string, items: TodoItem[] | null): void {
    if (threadId === this.run.currentThreadId) this.todoList?.render(items);
  }

  /** The model's name from the catalog, else its id. */
  private modelName(modelId: string): string {
    return this.host.models().find((m) => m.id === modelId)?.name ?? modelId;
  }

  /** The current conversation's model name and context use, for the idle status line. */
  private idleStatus(): [model: string, context: ContextUse | undefined] {
    const thread = this.conversations.current();
    return [thread ? this.modelName(thread.model) : '', thread ? this.contextUse.get(thread.id) : undefined];
  }

  /** The status line while idle: the current conversation's model and context use. */
  private updateIdleStatus(): void {
    this.statusLine?.showIdle(...this.idleStatus());
  }
}

