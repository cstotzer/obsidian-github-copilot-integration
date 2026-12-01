import { ItemView, WorkspaceLeaf, MarkdownRenderer, Notice, MarkdownView, setIcon, Keymap } from 'obsidian';
import type CopilotPlugin from './main';
import { ChatSessionManager } from './core/chat-session/session-manager';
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
import { browserTimers, type RenderContext } from './ui/chat/context';
import { formatDuration, formatTime, formatTokens } from './ui/chat/format';
import { StatusLine, type ContextUse } from './ui/chat/status-line';
import { TodoList } from './ui/chat/todo-list';
import { TranscriptView } from './ui/chat/transcript-view';

/** Shown in the reply while a message waits for Copilot to start. */
export const STARTING_TEXT = 'Copilot is starting…';

/** How close to the bottom the messages must be for the chat to follow new content. */
export const FOLLOW_BOTTOM_PX = 40;

/** Whether a scrolled element shows its end, give or take FOLLOW_BOTTOM_PX. */
export function isNearBottom(el: { scrollTop: number; scrollHeight: number; clientHeight: number }): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= FOLLOW_BOTTOM_PX;
}

/** How a turn's result ends the reply (chat-transcript, design.md Decision 3). */
export function replyOutcome(result: TurnResult): ReplyOutcome {
  if (result.runtimeLost) return { status: 'stopped-unexpectedly', error: result.error };
  return { status: result.status, ...(result.error !== undefined ? { error: result.error } : {}) };
}

/** A reply's items to show: its saved timeline, or its text for a reply without one. */
export function replyItems(message: ChatMessage): TranscriptItem[] {
  if (message.items) return message.items;
  return message.content ? [{ kind: 'text', id: `${message.id}-0`, markdown: message.content, streaming: false, at: message.timestamp }] : [];
}

// ── Copilot Chat View ──────────────────────────────────────────────────────────

export class CopilotChatView extends ItemView {
  plugin: CopilotPlugin;
  sessionManager: ChatSessionManager;
  /** The shared chat data (one copy for every chat view, from the settings store). */
  settings: CopilotChatSettings;
  /** This view's own current conversation. The saved one is the one most recently started in any view. */
  private currentThreadId: string | null = null;

  private messagesContainer: HTMLElement | null = null;
  private inputElement: HTMLTextAreaElement | null = null;
  private sendButton: HTMLButtonElement | null = null;
  private messageElements: Map<string, HTMLElement> = new Map();
  private abortController: AbortController | null = null;
  private pendingSelectionContext: { text: string; sourceFile: string } | null = null;
  private selectionContextChip: HTMLElement | null = null;
  private modelSelect: HTMLSelectElement | null = null;
  /** The transcript of each shown reply, by message id. */
  private replyViews: Map<string, TranscriptView> = new Map();
  /** Verbose transcript in this view (not saved). */
  private verbose = false;
  private statusLine: StatusLine | null = null;
  private todoList: TodoList | null = null;
  /** The last context use the CLI reported, per conversation, in this session. */
  private contextUse: Map<string, ContextUse> = new Map();
  private renderCtx: RenderContext | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: CopilotPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.sessionManager = new ChatSessionManager(() => plugin.runtime, plugin.logger.forSource('chat-session'), {
      onTodos: (threadId, items) => this.showTodos(threadId, items),
    });
    this.settings = { ...DEFAULT_CHAT_SETTINGS };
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
      };
    }
    return this.renderCtx;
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

    // Build UI
    this.buildUI();

    // Create initial thread if none exists
    if (this.settings.threads.length === 0) {
      this.createNewThread();
    } else if (this.currentThreadId) {
      // Restore current thread
      this.renderMessages();
    }

    // Listen for file changes to update context
    this.registerEvent(
      this.app.workspace.on('file-open', () => {
        this.updateContextDisplay();
      })
    );

    // Listen for file changes to update context
    this.registerEvent(
      this.app.workspace.on('editor-change', () => {
        this.updateContextDisplay();
      })
    );
  }

  async onClose(): Promise<void> {
    // Save settings
    await this.saveSettings();

    // Cleanup sessions
    await this.sessionManager.destroyAllSessions();

    // Abort any in-flight requests
    if (this.abortController) {
      this.abortController.abort();
    }

    for (const view of this.replyViews.values()) view.destroy();
    this.replyViews.clear();
    this.statusLine?.destroy();
  }

  private buildUI(): void {
    const container = this.containerEl.children[1];
    container.empty();
    container.addClass('copilot-chat-view');

    // Toolbar
    const toolbar = container.createDiv({ cls: 'copilot-chat-toolbar' });

    // New thread button
    const newButton = toolbar.createEl('button', {
      cls: 'clickable-icon',
      attr: { 'aria-label': 'New conversation' },
    });
    setIcon(newButton, 'plus');
    newButton.addEventListener('click', () => this.createNewThread());

    // Compact or verbose transcript (chat-transcript)
    const verboseButton = toolbar.createEl('button', {
      cls: 'clickable-icon copilot-chat-verbose',
      attr: { 'aria-label': 'Toggle verbose transcript' },
    });
    setIcon(verboseButton, 'list-tree');
    verboseButton.addEventListener('click', () => this.toggleVerbose());

    // Context indicator
    const contextIndicator = toolbar.createDiv({ cls: 'copilot-chat-context' });
    this.updateContextIndicator(contextIndicator);

    // Messages container
    this.messagesContainer = container.createDiv({ cls: 'copilot-chat-messages' });
    // MarkdownRenderer draws [[links]] as a.internal-link; a custom view opens them itself.
    this.registerDomEvent(this.messagesContainer, 'click', (event) => this.openInternalLink(event));
    this.registerDomEvent(this.messagesContainer, 'auxclick', (event) => {
      if (event.button === 1) this.openInternalLink(event);
    });
    this.registerDomEvent(this.messagesContainer, 'mouseover', (event) => this.previewInternalLink(event));

    // The agent's todo list and the status line, between the messages and the input
    this.todoList = new TodoList(container.createDiv(), this.renderContext());
    this.statusLine = new StatusLine(container.createDiv(), this.renderContext());
    this.updateIdleStatus();

    // Input container
    const inputContainer = container.createDiv({ cls: 'copilot-chat-input-container' });

    // Selection context chip (hidden by default)
    this.selectionContextChip = inputContainer.createDiv({
      cls: 'copilot-chat-selection-context is-hidden',
    });

    // Input row (textarea + send button side by side)
    const inputRow = inputContainer.createDiv({ cls: 'copilot-chat-input-row' });

    // Input field
    this.inputElement = inputRow.createEl('textarea', {
      cls: 'copilot-chat-input',
      attr: { placeholder: 'Type a message...', rows: '1' },
    });

    // Auto-resize textarea
    this.inputElement.addEventListener('input', () => {
      if (this.inputElement) {
        this.resizeInput();
      }
    });

    // Handle Enter key (send) and Shift+Enter (newline)
    this.inputElement.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        void this.handleSendMessage();
      } else if (e.key === 'Escape') {
        this.handleAbort();
      }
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
      const currentThread = this.getCurrentThread();
      if (currentThread && this.modelSelect) {
        currentThread.model = this.modelSelect.value;
        void this.sessionManager.destroySession(currentThread.id);
        void this.saveSettings();
        this.updateIdleStatus();
      }
    });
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
        void this.sessionManager.destroySession(currentThread.id);
        void this.saveSettings();
      }
    }
  }

  /**
   * Abort any in-flight request and close all Copilot sessions, e.g. before
   * the plugin replaces its Copilot client.
   */
  async resetSessions(): Promise<void> {
    this.handleAbort();
    await this.sessionManager.destroyAllSessions();
  }

  private updateContextIndicator(container: HTMLElement): void {
    container.empty();

    const currentThread = this.getCurrentThread();
    const parts: string[] = [];

    if (currentThread?.contextFile) {
      parts.push(`📄 ${currentThread.contextFile}`);
    } else if (this.settings.autoIncludeContext) {
      const activeFile = this.app.workspace.getActiveFile();
      if (activeFile) {
        parts.push(`📄 ${activeFile.basename}`);
      }
    }

    if (parts.length > 0) {
      container.setText(parts.join(' '));
    }
  }

  private updateContextDisplay(): void {
    const toolbar = this.containerEl.querySelector('.copilot-chat-toolbar');
    const contextIndicator = toolbar?.querySelector('.copilot-chat-context');
    if (contextIndicator instanceof HTMLElement) {
      this.updateContextIndicator(contextIndicator);
    }
  }

  private toggleContextAttachment(): void {
    const currentThread = this.getCurrentThread();
    const activeFile = this.app.workspace.getActiveFile();

    if (!currentThread) return;

    if (currentThread.contextFile) {
      // Remove context
      currentThread.contextFile = undefined;
      new Notice('Document context removed');
    } else if (activeFile) {
      // Add context
      currentThread.contextFile = activeFile.basename;
      new Notice(`Attached: ${activeFile.basename}`);
    }

    void this.saveSettings();
    const toolbar = this.containerEl.querySelector('.copilot-chat-toolbar');
    const contextIndicator = toolbar?.querySelector('.copilot-chat-context');
    if (contextIndicator instanceof HTMLElement) {
      this.updateContextIndicator(contextIndicator);
    }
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
    const thread: ChatThread = {
      id: Date.now().toString(),
      messages: [],
      model: this.defaultChatModel(),
      created: Date.now(),
      updated: Date.now(),
    };

    this.settings.threads.push(thread);
    this.currentThreadId = thread.id;
    this.settings.currentThreadId = thread.id;

    this.messageElements.clear();
    this.renderMessages();
    this.updateModelSelectValue();
    this.todoList?.render(this.sessionManager.todos(thread.id));
    this.updateIdleStatus();
    void this.saveSettings();

    new Notice('New conversation started');
  }

  private renderMessages(): void {
    if (!this.messagesContainer) return;

    this.messagesContainer.empty();
    this.messageElements.clear();
    for (const view of this.replyViews.values()) view.destroy();
    this.replyViews.clear();

    const currentThread = this.getCurrentThread();
    if (!currentThread) return;

    for (const message of currentThread.messages) {
      const messageEl = this.renderMessage(message);
      this.messagesContainer.appendChild(messageEl);
      this.messageElements.set(message.id, messageEl);
    }

    this.scrollToBottom(true);
  }

  private renderMessage(message: ChatMessage): HTMLElement {
    const messageEl = createDiv();
    messageEl.addClass('copilot-message', message.role);

    if (message.streaming) {
      messageEl.addClass('copilot-message-streaming');
    }

    if (message.role === 'assistant') {
      // The reply's timeline (chat-transcript): text, tool and sub-agent blocks, notes.
      const transcriptEl = messageEl.createDiv({ cls: 'copilot-message-transcript' });
      const view = new TranscriptView(transcriptEl, this.renderContext());
      this.replyViews.get(message.id)?.destroy();
      this.replyViews.set(message.id, view);
      view.render(replyItems(message));
      if (message.streaming) messageEl.createDiv({ cls: 'copilot-message-starting' });
      else if (message.content) this.addMessageActions(messageEl, message);
    } else {
      const contentEl = messageEl.createDiv({ cls: 'copilot-message-content' });
      contentEl.textContent = message.content;
    }

    // The message's time, small and muted, in compact and verbose alike.
    const footer = messageEl.createDiv({ cls: 'copilot-message-timestamp' });
    footer.createSpan({ text: formatTime(message.timestamp) });
    // Verbose adds the reply's duration and tokens (shown by the view's verbose class).
    footer.createSpan({ cls: 'copilot-message-meta', text: this.replyMeta(message) });

    return messageEl;
  }

  /** "12.3 s · in 23k · out 280", from how the reply's turn went; empty when unknown. */
  private replyMeta(message: ChatMessage): string {
    const turn = message.turn;
    if (!turn) return '';
    const parts: string[] = [];
    if (turn.durationMs !== undefined) parts.push(formatDuration(turn.durationMs));
    if (turn.inputTokens) parts.push(`in ${formatTokens(turn.inputTokens)}`);
    if (turn.outputTokens) parts.push(`out ${formatTokens(turn.outputTokens)}`);
    return parts.join(' · ');
  }

  private addMessageActions(messageEl: HTMLElement, message: ChatMessage): void {
    const actionsEl = messageEl.createDiv({ cls: 'copilot-message-actions' });

    // Copy button
    const copyBtn = actionsEl.createEl('button', {
      cls: 'copilot-message-action-btn',
      text: 'Copy',
    });
    copyBtn.addEventListener('click', () => {
      void navigator.clipboard.writeText(message.content).then(() => {
        new Notice('Copied to clipboard');
      });
    });

    // Insert into document button
    const insertBtn = actionsEl.createEl('button', {
      cls: 'copilot-message-action-btn mod-cta',
      text: 'Insert into document',
    });
    insertBtn.addEventListener('click', () => {
      this.insertIntoDocument(message.content);
    });
  }

  private insertIntoDocument(content: string): void {
    // Try to get active markdown view first
    let markdownView = this.app.workspace.getActiveViewOfType(MarkdownView);

    // If chat is active, find any open markdown view
    if (!markdownView) {
      const leaves = this.app.workspace.getLeavesOfType('markdown');
      if (leaves.length > 0) {
        markdownView = leaves[0].view as MarkdownView;
      }
    }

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
    const messageEl = this.messageElements.get(messageId);
    if (!messageEl) return;

    const starting = messageEl.querySelector('.copilot-message-starting');
    if (isStreaming) {
      if (starting) starting.textContent = content;
    } else {
      starting?.remove();
      messageEl.removeClass('copilot-message-streaming');
      messageEl.querySelector('.copilot-message-actions')?.remove();
      const message = this.getCurrentThread()?.messages.find((m) => m.id === messageId);
      const meta = messageEl.querySelector('.copilot-message-meta');
      if (message && meta) meta.textContent = this.replyMeta(message);
      if (message && message.content) this.addMessageActions(messageEl, message);
    }

    this.scrollToBottom();
  }

  /** The internal link (a rendered [[wikilink]]) an event happened on, with its link text. */
  private internalLinkOf(event: MouseEvent): { el: HTMLElement; linktext: string } | null {
    const target = event.target as HTMLElement | null;
    const el = target?.closest?.('a.internal-link') as HTMLElement | null;
    if (!el) return null;
    const linktext = el.getAttribute('data-href') ?? el.getAttribute('href');
    return linktext ? { el, linktext } : null;
  }

  /** Links resolve from the active note, as the reply was usually about it. */
  private linkSourcePath(): string {
    return this.app.workspace.getActiveFile()?.path ?? '';
  }

  /** Opens a clicked [[link]] of a reply; Ctrl/Cmd or a middle click opens it in a new tab. */
  private openInternalLink(event: MouseEvent): void {
    const link = this.internalLinkOf(event);
    if (!link) return;
    event.preventDefault();
    void this.app.workspace.openLinkText(link.linktext, this.linkSourcePath(), Keymap.isModEvent(event));
  }

  /** Page preview for a hovered [[link]] (the 'Page preview' core plugin decides whether to show it). */
  private previewInternalLink(event: MouseEvent): void {
    const link = this.internalLinkOf(event);
    if (!link) return;
    this.app.workspace.trigger('hover-link', {
      event,
      source: VIEW_TYPE_COPILOT_CHAT,
      hoverParent: this,
      targetEl: link.el,
      linktext: link.linktext,
      sourcePath: this.linkSourcePath(),
    });
  }

  /** Shows a reply's current items in its transcript view. */
  private renderReply(messageId: string, items: readonly TranscriptItem[]): void {
    this.replyViews.get(messageId)?.render(items);
    this.scrollToBottom();
  }

  private async handleSendMessage(): Promise<void> {
    if (!this.inputElement || !this.messagesContainer) return;
    // One turn at a time: Enter and Send do nothing until the previous turn,
    // including a cancel the CLI has not confirmed yet, has ended.
    if (this.abortController) return;

    const content = this.inputElement.value.trim();
    if (!content) return;

    const currentThread = this.getCurrentThread();
    if (!currentThread) {
      new Notice('No active conversation');
      return;
    }

    // Capture and clear selection context before sending
    const selectionContext = this.pendingSelectionContext;
    this.clearSelectionContext();

    // Clear input
    this.inputElement.value = '';
    this.inputElement.setCssProps({ '--copilot-chat-input-height': 'auto' });

    this.setTurnRunning(true);

    // Add user message
    const userMessage: ChatMessage = {
      id: Date.now().toString(),
      role: 'user',
      content,
      timestamp: Date.now(),
    };

    currentThread.messages.push(userMessage);
    const userMessageEl = this.renderMessage(userMessage);
    this.messagesContainer.appendChild(userMessageEl);
    this.messageElements.set(userMessage.id, userMessageEl);

    // Create assistant message placeholder
    const assistantMessage: ChatMessage = {
      id: (Date.now() + 1).toString(),
      role: 'assistant',
      content: '',
      timestamp: Date.now(),
      streaming: true,
    };

    currentThread.messages.push(assistantMessage);
    const assistantMessageEl = this.renderMessage(assistantMessage);
    this.messagesContainer.appendChild(assistantMessageEl);
    this.messageElements.set(assistantMessage.id, assistantMessageEl);

    this.scrollToBottom(true);

    // This turn's controller; Escape aborts it, and only this turn clears it.
    const controller = new AbortController();
    this.abortController = controller;

    // The reply's timeline, built from the turn's events (chat-transcript).
    const transcript = new ReplyTranscript(this.log);
    assistantMessage.items = [];
    const started = Date.now();
    this.statusLine?.start(started);

    let result: TurnResult;
    let turnEnded = false;
    let sawOutput = false;
    // Until the first output, say that the message waits for Copilot to start:
    // while starting, with a start queued, or during a Reconnect (runtime.waiting).
    if (this.plugin.runtime?.waiting) {
      this.updateMessageContent(assistantMessage.id, STARTING_TEXT);
    }
    try {
      // Build prompt with context
      const promptWithContext = await this.buildPromptWithContext(content, selectionContext);

      result = await this.sessionManager.sendMessage(
        currentThread,
        promptWithContext,
        (event) => {
          if (turnEnded) return;
          if (!sawOutput && event.type !== 'activity') {
            sawOutput = true;
            this.updateMessageContent(assistantMessage.id, '');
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
        const message = error instanceof Error ? error.message : 'Unknown error';
        result = { status: 'failed', text: '', error: message };
      }
    } finally {
      turnEnded = true;
      if (this.abortController === controller) {
        this.abortController = null;
      }
      this.setTurnRunning(false);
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
    this.statusLine?.stop(this.modelName(currentThread.model), this.contextUse.get(currentThread.id));
    currentThread.updated = Date.now();
    await this.saveSettings();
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

  private async buildPromptWithContext(
    userPrompt: string,
    selectionContext?: { text: string; sourceFile: string } | null,
  ): Promise<string> {
    const currentThread = this.getCurrentThread();
    if (!currentThread) return userPrompt;

    let finalPrompt = userPrompt;
    const parts: string[] = [];

    // Check if we should include full document context
    const shouldIncludeContext =
      currentThread.contextFile || this.settings.autoIncludeContext;

    if (shouldIncludeContext) {
      const activeFile = this.app.workspace.getActiveFile();
      if (activeFile) {
        try {
          const content = await this.app.vault.read(activeFile);
          parts.push(`Full document:\nFile: ${activeFile.basename}\nContent:\n"""\n${content}\n"""`);
        } catch (error) {
          this.plugin.logger.forSource('vault-context').error('Error reading file for context:', error);
        }
      }
    }

    // Include referenced selection if present
    if (selectionContext) {
      parts.push(`Referenced selection from "${selectionContext.sourceFile}":\n"""\n${selectionContext.text}\n"""`);
    }

    // Build final prompt with context
    if (parts.length > 0) {
      finalPrompt = `${parts.join('\n\n')}\n\nUser question: ${userPrompt}`;
    }

    return finalPrompt;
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
    if (force || isNearBottom(el)) el.scrollTop = el.scrollHeight;
  }

  private resizeInput(): void {
    if (!this.inputElement) return;
    this.inputElement.setCssProps({ '--copilot-chat-input-height': 'auto' });
    this.inputElement.setCssProps({
      '--copilot-chat-input-height': `${this.inputElement.scrollHeight}px`,
    });
  }

  public setContextAndFocus(selectedText: string, sourceFile: string): void {
    if (!this.inputElement || !this.selectionContextChip) return;

    this.pendingSelectionContext = { text: selectedText, sourceFile };
    this.showSelectionContextChip();
    this.inputElement.focus();
  }

  private showSelectionContextChip(): void {
    if (!this.selectionContextChip || !this.pendingSelectionContext) return;

    this.selectionContextChip.empty();
    this.selectionContextChip.removeClass('is-hidden');

    const label = this.selectionContextChip.createSpan({ cls: 'copilot-chat-selection-label' });
    const preview = this.pendingSelectionContext.text.length > 60
      ? this.pendingSelectionContext.text.slice(0, 60) + '...'
      : this.pendingSelectionContext.text;
    label.setText(`\u{1F4CE} "${this.pendingSelectionContext.sourceFile}" — ${preview}`);

    const dismissBtn = this.selectionContextChip.createSpan({ cls: 'copilot-chat-selection-dismiss' });
    dismissBtn.setText('\u00D7');
    dismissBtn.addEventListener('click', () => this.clearSelectionContext());
  }

  private clearSelectionContext(): void {
    this.pendingSelectionContext = null;
    if (this.selectionContextChip) {
      this.selectionContextChip.addClass('is-hidden');
      this.selectionContextChip.empty();
    }
  }

  /** Takes the shared chat data from the settings store; this view starts on the saved current conversation. */
  async loadSettings(): Promise<void> {
    this.settings = this.plugin.settingsStore.get('chat');
    this.currentThreadId = this.settings.currentThreadId;
  }

  async saveSettings(): Promise<void> {
    try {
      await this.plugin.settingsStore.save('chat');
    } catch (error) {
      this.log.error('Could not save the conversation', error);
    }
  }

  /** Switches this view between compact and verbose (chat-transcript); not saved. */
  toggleVerbose(): void {
    this.verbose = !this.verbose;
    this.renderContext().verbose = this.verbose;
    this.containerEl.toggleClass('is-verbose', this.verbose);
    for (const view of this.replyViews.values()) view.setVerbose(this.verbose);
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

  /** The status line while idle: the current conversation's model and context use. */
  private updateIdleStatus(): void {
    const thread = this.getCurrentThread();
    this.statusLine?.showIdle(thread ? this.modelName(thread.model) : '', thread ? this.contextUse.get(thread.id) : undefined);
  }
}

export { VIEW_TYPE_COPILOT_CHAT };
