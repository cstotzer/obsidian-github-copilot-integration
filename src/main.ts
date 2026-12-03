import { App, Editor, FileSystemAdapter, MarkdownView, Menu, Plugin, PluginManifest, Notice, FuzzySuggestModal, type EventRef } from 'obsidian';
import type { CopilotSession } from './core/ports/copilot-session';
import type { EditorView } from '@codemirror/view';
import { existsSync } from 'fs';
import { homedir } from 'os';
import { dirname } from 'path';
import { spinnerPlugin, SpinnerPlugin } from './ui/editor/spinner-plugin';
import { RuntimeLost, runTurn, type TurnResult } from './core/turn/run-turn';
import {
  requestPositionTracker,
  trackSelectionRange,
  getTrackedRange,
  releaseTrackedRange,
} from './ui/editor/request-position-tracker';
import { CopilotChatView, VIEW_TYPE_COPILOT_CHAT } from './chatView';
import { InlineEditPopup, InlineEditMode } from './ui/editor/inline-edit-popup';
import type { CopilotAction } from './core/actions/actions';
import { actionsSection, type ActionSettings } from './core/actions/settings';
import { chatSection } from './core/chat/settings';
import { chatSessionSection, type ChatSessionSettings } from './core/chat-session/settings';
import { vaultToolsSection, type VaultToolsSettings } from './core/vault-tools/settings';
import { undoNoticeText } from './core/vault-tools/journal';
import { effectiveFolders } from './core/vault-tools/scope';
import { VaultTools } from './core/vault-tools/service';
import { ObsidianVault } from './adapters/obsidian/vault';
import { ObsidianActiveNote, selectionLines } from './adapters/obsidian/active-note';
import type { ActiveNotePort } from './core/ports/active-note';
import { vaultToolsSettingsSection } from './ui/settings/vault-tools-section';
import type { ChatData, ChatOptions } from './core/chat/types';
import type { ConversationStorage } from './core/ports/conversation-storage';
import type { CatalogModel } from './core/ports/copilot-runtime';
import type { SettingsStorage } from './core/ports/settings-storage';
import { ConversationStore, type ConversationLoadReport } from './core/conversation-history/store';
import { openStores, type MoveOutcome } from './core/conversation-history/open';
import { ConversationRetention, conversationRetentionSection, type ConversationRetentionSettings } from './core/conversation-history/retention';
import { SessionCleanup } from './core/conversation-history/session-cleanup';
import { InMemoryConversationStorage, ObsidianConversationStorage } from './adapters/obsidian/conversation-storage';
import { CLI_ENVIRONMENT_SECRET_ID, runtimeSection, type RuntimeSettings } from './core/runtime/settings';
import { SettingsStore, type SettingsIssue } from './core/settings/store';
import { ObsidianSettingsStorage } from './adapters/obsidian/settings-storage';
import { CopilotSettingTab } from './ui/settings/settings-tab';
import { confirmDialog } from './ui/settings/confirm-modal';
import type { SettingsTabContext } from './ui/settings/context';
import { runtimeSettingsSection } from './ui/settings/runtime-section';
import { chatSettingsSection } from './ui/settings/chat-section';
import { conversationsSettingsSection } from './ui/settings/conversations-section';
import { actionsSettingsSection } from './ui/settings/actions-section';
import { inlineDiffField, showInlineDiff } from './ui/editor/inline-diff-view';
import { ConsoleSink } from './core/diagnostics/console-sink';
import { Logger, type Log } from './core/diagnostics/logger';
import { DiagnosticsService } from './core/diagnostics/service';
import { diagnosticsSection, type DiagnosticsSettings } from './core/diagnostics/settings';
import { FileLogSink } from './adapters/node/file-log-sink';
import { defaultLogFilePath, resolveLogFilePath } from './adapters/node/log-paths';
import { JsonPidFile, pidFilePath } from './adapters/node/pid-file';
import { NodeProcessTable } from './adapters/node/process-table';
import { openFolder } from './adapters/electron/shell';
import { diagnosticsSettingsSection } from './ui/settings/diagnostics-section';
import { RuntimeManager, type RuntimeManagerOptions } from './core/runtime/manager';
import { describeRuntimeState, isRuntimeNotRunning, type RuntimeStateChanged } from './core/runtime/state';
import { NodeCliLauncher, type NodeCliLauncherOptions } from './adapters/node/cli-launch';
import { SdkCopilotRuntimeFactory } from './adapters/sdk/copilot-runtime';
import { ToolRuleRegistry } from './core/permissions/rules';
import { ObsidianSecretStore } from './adapters/obsidian/secret-store';
import type { SecretStore } from './core/ports/environment';
import { parseEnvironmentLines } from './core/runtime/environment';

// ── Utilities ──────────────────────────────────────────────────────────────────

interface EditorWithCm extends Editor {
  cm?: EditorView;
}

type WorkspaceWithEditorMenu = {
  on(
    name: 'editor-menu',
    callback: (menu: Menu, editor: Editor, view: MarkdownView) => void,
  ): EventRef;
};

async function disconnectSession(session: CopilotSession): Promise<void> {
  await session.disconnect();
}

// ── Settings ───────────────────────────────────────────────────────────────────

/** The settings sections and their owners (ADR 0012); a capability adds its section here. */
const SETTINGS_SECTIONS = {
  runtime: runtimeSection,
  chatSession: chatSessionSection,
  conversationHistory: conversationRetentionSection,
  vaultTools: vaultToolsSection,
  actions: actionsSection,
  chat: chatSection,
  diagnostics: diagnosticsSection,
};

/** The settings tab sections (ADR 0014); a capability with settings in the tab adds its section here. */
const SETTINGS_TAB_SECTIONS = [runtimeSettingsSection, chatSettingsSection, conversationsSettingsSection, vaultToolsSettingsSection, actionsSettingsSection, diagnosticsSettingsSection];

export type PluginSettings = {
  runtime: RuntimeSettings;
  chatSession: ChatSessionSettings;
  conversationHistory: ConversationRetentionSettings;
  vaultTools: VaultToolsSettings;
  actions: ActionSettings;
  chat: ChatOptions;
  diagnostics: DiagnosticsSettings;
};

/**
 * The chat views' shared ChatData (conversation-store, design.md Decision 1):
 * the conversations live in the conversation store, the chat options in the
 * settings store. Read on every access, so it follows both stores.
 */
function chatDataOn(plugin: CopilotPlugin): ChatData {
  return {
    get threads() { return plugin.conversations.data.threads; },
    set threads(threads) { plugin.conversations.data.threads = threads; },
    get currentThreadId() { return plugin.conversations.data.currentThreadId; },
    set currentThreadId(id) { plugin.conversations.data.currentThreadId = id; },
    get autoIncludeContext() { return plugin.settingsStore.get('chat').autoIncludeContext; },
    set autoIncludeContext(on) { plugin.settingsStore.get('chat').autoIncludeContext = on; },
  };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

// ── Action Palette Modal ───────────────────────────────────────────────────────

class CopilotActionModal extends FuzzySuggestModal<CopilotAction> {
  private actions: CopilotAction[];
  private onChooseAction: (action: CopilotAction) => void;

  constructor(app: App, actions: CopilotAction[], onChoose: (action: CopilotAction) => void) {
    super(app);
    this.actions = actions;
    this.onChooseAction = onChoose;
    this.setPlaceholder('Choose an action...');
  }

  getItems(): CopilotAction[] {
    return this.actions;
  }

  getItemText(action: CopilotAction): string {
    return action.icon + ' ' + action.name;
  }

  onChooseItem(action: CopilotAction): void {
    this.onChooseAction(action);
  }
}

// ── Main Plugin ────────────────────────────────────────────────────────────────

export default class CopilotPlugin extends Plugin {
  /** The one copy of the plugin's settings (plugin-settings). */
  settingsStore!: SettingsStore<PluginSettings>;
  /** The one copy of the conversations (conversation-history, ADR 0025). */
  conversations!: ConversationStore;
  /** What every chat view reads: the conversations and the chat options. */
  chatData!: ChatData;
  /** A failed conversation save has shown its notice in this run (design.md Decision 11). */
  private conversationSaveFailed = false;
  /** Secret storage for "Environment variables" (runtime-connection); null before onload(). */
  private secrets: SecretStore | null = null;
  private stopWatchingSecrets: (() => void) | null = null;
  /** The Copilot runtime (runtime-connection); null before onload() and after onunload(). */
  runtime: RuntimeManager<CopilotSession> | null = null;
  /** Deletes the Copilot sessions of deleted conversations (conversation-delete, ADR 0027). */
  sessionCleanup: SessionCleanup | null = null;
  /** Deletes conversations without a reply for longer than the limit (conversation-retention); null before loadSettings(). */
  retention: ConversationRetention | null = null;
  /** How the move of conversations out of data.json went on this load; the run at load needs it. */
  private moveOutcome: MoveOutcome = 'none';
  /** Rules for the plugin's own tools (tool-permissions); vault-tools and semantic-context register theirs. */
  readonly toolRules = new ToolRuleRegistry();
  /** The vault tools of chat sessions (vault-tools); null before onload(). */
  vaultTools: VaultTools | null = null;
  private obsidianVault?: ObsidianVault;
  private obsidianActiveNote?: ObsidianActiveNote;
  availableModels: CatalogModel[] = [];
  private abortControllers: AbortController[] = [];
  private escapeHandler: (event: KeyboardEvent) => void;
  private activeInlineEditPopup: InlineEditPopup | null = null;
  private pendingDiffReview = false;
  private diagnosticsConsole?: ConsoleSink;
  private diagnosticsLogger?: Logger;
  /** Applies the log settings live; null before onload() and after onunload(). */
  diagnostics: DiagnosticsService | null = null;
  /** The default log file for this vault (ADR 0008, ADR 0016). */
  defaultLogFilePath = '';

  /** The developer console sink of the logger (warn and error, or everything when the file fails). */
  get consoleSink(): ConsoleSink {
    return (this.diagnosticsConsole ??= new ConsoleSink());
  }

  /** The active Markdown note and its selection, for the chat's context items (vault-context). */
  get activeNote(): ActiveNotePort {
    return (this.obsidianActiveNote ??= new ObsidianActiveNote(this.app));
  }

  /** Whether the agent's read tool may read the note at `path`: a too-large context item goes as a reference only then (vault-context). */
  canReadNote = (path: string): boolean => this.vaultTools?.canReadNote(path) ?? false;

  /** The vault behind the vault tools (vault-tools); reads Obsidian's vault only when used. */
  get vaultPort(): ObsidianVault {
    return (this.obsidianVault ??= new ObsidianVault(this.app));
  }

  /** The plugin's one logger (diagnostics-logging, ADR 0015). Exists before the settings load. */
  get logger(): Logger {
    return (this.diagnosticsLogger ??= new Logger(this.consoleSink));
  }

  constructor(app: App, manifest: PluginManifest) {
    super(app, manifest);
    this.escapeHandler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (this.pendingDiffReview) return;
        this.abortControllers.forEach((ac) => ac.abort());
        this.abortControllers = [];
      }
    };
  }

  async onload() {
    await this.loadSettings();
    this.startDiagnostics();
    // After the log level applies, so the run's debug lines reach the log; before any chat view exists.
    await this.runRetentionAtLoad();
    // "Environment variables" live in Obsidian's secret storage, not in data.json.
    this.useSecretStore(new ObsidianSecretStore(this.app));
    this.startVaultTools();
    this.runtime = this.createRuntime();
    this.addSettingTab(this.createSettingTab());

    // Register CM6 editor extensions for decoration-based streaming
    this.registerEditorExtension(spinnerPlugin);
    this.registerEditorExtension(requestPositionTracker);
    this.registerEditorExtension(inlineDiffField);

    // Register chat view
    this.registerView(
      VIEW_TYPE_COPILOT_CHAT,
      (leaf) => new CopilotChatView(leaf, this)
    );
    // Links in chat replies show a page preview on hover (with Ctrl/Cmd, like other views).
    this.registerHoverLinkSource?.(VIEW_TYPE_COPILOT_CHAT, { display: 'Copilot Chat', defaultMod: true });

    // Add ribbon icon for chat
    this.addRibbonIcon('message-square', 'Open Copilot Chat', () => {
      void this.activateChatView();
    });

    // Listen for Escape to abort streaming
    this.registerDomEvent(activeDocument, 'keydown', this.escapeHandler);

    // Chat commands
    this.addCommand({
      id: 'open-copilot-chat',
      name: 'Open chat',
      callback: () => {
        void this.activateChatView();
      },
    });

    this.addCommand({
      id: 'toggle-copilot-chat',
      name: 'Toggle chat',
      callback: () => {
        void this.toggleChatView();
      },
    });

    // Compact or verbose transcript, per chat view (chat-transcript); no default hotkey.
    this.addCommand({
      id: 'toggle-verbose-transcript',
      name: 'Toggle verbose transcript',
      callback: () => {
        this.toggleVerboseTranscript();
      },
    });

    // Conversation history and rename (conversation-list, design.md Decision 9); no default hotkeys.
    this.addCommand({
      id: 'open-conversation-history',
      name: 'Open conversation history',
      callback: () => {
        void this.withChatView((view) => view.openHistory());
      },
    });
    this.addCommand({
      id: 'rename-current-conversation',
      name: 'Rename current conversation',
      callback: () => {
        void this.withChatView((view) => view.openRename());
      },
    });
    // conversation-delete (design.md Decision 5); no default hotkey.
    this.addCommand({
      id: 'delete-current-conversation',
      name: 'Delete current conversation',
      callback: () => {
        void this.withChatView((view) => void view.deleteCurrent());
      },
    });

    // Action Palette
    this.addCommand({
      id: 'copilot-action-palette',
      name: 'Action palette',
      editorCallback: (editor: Editor) => {
        new CopilotActionModal(this.app, this.settingsStore.get('actions').actions, (action) => {
          void this.executeAction(editor, action);
        }).open();
      },
    });

    // Inline edit command
    this.addCommand({
      id: 'copilot-inline-edit',
      name: 'Inline edit',
      editorCallback: (editor: Editor) => {
        this.showInlineEditPopup(editor);
      },
    });

    // Undo of agent writes for this Obsidian run (vault-undo, design.md Decision 5); no default hotkey (Ctrl+Z is the editor's).
    this.addCommand({
      id: 'undo-last-agent-edit',
      name: 'Undo last agent edit',
      callback: () => {
        void this.undoLastAgentEdit();
      },
    });

    // Right-click context menu: send selection to chat
    this.registerEvent(
      (this.app.workspace as unknown as WorkspaceWithEditorMenu).on('editor-menu', (menu, editor, view) => {
        const selection = editor.getSelection();
        if (selection) {
          menu.addItem((item) => {
            item
              .setTitle('Send to Copilot Chat')
              .setIcon('message-square')
              .onClick(() => {
                void this.sendSelectionToChat(selection, view, selectionLines(editor));
              });
          });
        }
      })
    );

    // Register individual action commands
    this.registerActionCommands();

    // Everything is registered: find and start the CLI in the background (F6).
    void this.runtime.start();
  }

  /**
   * The runtime manager on the Node launcher and the SDK adapter (runtime-connection).
   * `ports` replaces them; only tests pass it.
   */
  createRuntime(
    ports: Partial<Pick<RuntimeManagerOptions<CopilotSession>, 'launcher' | 'factory'>> & {
      /** Replaces the launcher's Node dependencies (file probe, environment source, …); tests only. */
      launcherOptions?: Partial<NodeCliLauncherOptions>;
    } = {},
  ): RuntimeManager<CopilotSession> {
    const log = this.logger.forSource('runtime-connection');
    const processes = this.processPorts(log);
    const manager = new RuntimeManager<CopilotSession>({
      launcher: ports.launcher ?? new NodeCliLauncher({
        runtimeSettings: () => this.settingsStore.get('runtime'),
        logLevel: () => this.settingsStore.get('diagnostics').logLevel,
        log,
        environmentVariables: () => this.environmentVariablesText(),
        permissionLog: this.logger.forSource('tool-permissions'),
        ...(processes ? { pidFile: processes.pidFile, processTable: processes.processTable } : {}),
        ...ports.launcherOptions,
      }),
      factory: ports.factory ?? new SdkCopilotRuntimeFactory(log, process.platform, { sessionLog: this.logger.forSource('chat-session'), permissionLog: this.logger.forSource('tool-permissions'), toolRules: this.toolRules, pluginToolLog: this.logger.forSource('vault-tools'), ...(processes ? { pidFile: processes.pidFile, vaultId: processes.vaultId } : {}) }),
      store: this.settingsStore,
      log,
      platform: process.platform,
      // The parsed variables, so a comment line or blank line does not restart the CLI.
      launchInputs: () => JSON.stringify(parseEnvironmentLines(this.environmentVariablesText(), process.platform).vars),
      // Chat sessions are bound to the old CLI; close them while it still runs.
      beforeStop: () => this.closeChatSessions(),
      // The CLI stopped unexpectedly: end what runs on it (runtime-crash-recovery).
      onRuntimeLost: (reason) => this.onRuntimeLost(reason),
    });
    manager.subscribe((event) => this.onRuntimeStateChanged(event));
    return manager;
  }

  /**
   * The PID file of the CLIs this vault's plugin starts, next to the default log
   * file (outside the vault, per vault), and the process table for the leftover
   * sweep (runtime-crash-recovery, Decision 6; ADR 0018). Null before the
   * diagnostics have set the default log file path.
   */
  private processPorts(log: Log): { pidFile: JsonPidFile; processTable: NodeProcessTable; vaultId: string } | null {
    if (!this.defaultLogFilePath) return null;
    const vaultId = (this.defaultLogFilePath.split(/[\\/]/).pop() ?? '').replace(/\.log$/i, '');
    return {
      pidFile: new JsonPidFile(pidFilePath(this.defaultLogFilePath), log),
      processTable: new NodeProcessTable({ platform: process.platform, log }),
      vaultId,
    };
  }

  /**
   * Attaches the secret store of "Environment variables": registers every value
   * with the logger (so it is masked in every log line) now and on each change,
   * and restarts the CLI on a change like a CLI setting.
   */
  useSecretStore(secrets: SecretStore): void {
    this.stopWatchingSecrets?.();
    this.secrets = secrets;
    this.registerVariableSecrets(this.environmentVariablesText());
    this.stopWatchingSecrets = secrets.onChange(CLI_ENVIRONMENT_SECRET_ID, (value) => {
      this.registerVariableSecrets(value ?? '');
      this.runtime?.notifyLaunchInputChanged();
    });
  }

  /** The "Environment variables" text (KEY=value lines); empty without secret storage. */
  environmentVariablesText(): string {
    return this.secrets?.get(CLI_ENVIRONMENT_SECRET_ID) ?? '';
  }

  private registerVariableSecrets(text: string): void {
    for (const [, value] of parseEnvironmentLines(text, process.platform).vars) {
      // A shorter value is masked anyway: only variable names are logged.
      if (value.length >= 4) this.logger.addSecret(value);
    }
  }

  /** Cancels running chat turns and closes every chat session. */
  async closeChatSessions(): Promise<void> {
    await Promise.all(this.getChatViews().map((view) => view.resetSessions()));
  }

  /** Notices and the model catalog follow the runtime state. */
  private onRuntimeStateChanged({ previous, current }: RuntimeStateChanged): void {
    if (previous === current) return; // only the pending restart changed
    switch (current.status) {
      case 'starting':
      case 'stopped':
        this.clearModels();
        return;
      case 'incompatible':
      case 'signed-out':
        // Expected states with a fix the user can do: the notice says which (runtime-health-checks).
        this.clearModels();
        new Notice(describeRuntimeState(current).notRunning, 10000);
        return;
      case 'missing':
        new Notice(current.reason, 8000);
        return;
      case 'failed':
        // A launch that could not even be prepared (e.g. the working directory) keeps its own message.
        new Notice(current.error === null ? current.reason : `Copilot failed to initialize: ${current.reason}`, 8000);
        return;
      case 'ready':
        void this.loadCatalogAfterStart();
        // Sessions of conversations deleted while Copilot was not running (conversation-delete, ADR 0027).
        void this.sessionCleanup?.run();
        return;
    }
  }

  private clearModels(): void {
    if (this.availableModels.length === 0) return;
    this.availableModels = [];
    this.updateChatModelSelectors();
  }

  private async loadCatalogAfterStart(): Promise<void> {
    try {
      await this.fetchModels();
      new Notice('GitHub Copilot initialized successfully');
    } catch (error) {
      // The manager found the sign-in lost: the signed-out notice says what to do.
      if (isRuntimeNotRunning(error)) return;
      this.logger.forSource('runtime-connection').error('Failed to fetch available models:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      new Notice(`Copilot could not load models: ${errorMessage}. Retry in plugin settings.`, 8000);
    }
  }

  async fetchModels(): Promise<void> {
    const runtime = this.runtime;
    if (!runtime) {
      throw new Error('Copilot client is not connected');
    }
    // The manager discards a list from a connection that was replaced meanwhile.
    const availableModels = await runtime.listModels();
    if (availableModels.length === 0) {
      throw new Error('No available models were returned');
    }
    this.availableModels = availableModels;
    this.logger.forSource('runtime-connection').info('Successfully fetched models:', this.availableModels.length);
    this.updateChatModelSelectors();
  }

  /**
   * The CLI stopped unexpectedly (runtime-crash-recovery, Decision 3): every
   * chat view ends its running reply, and running editor actions end with a
   * notice. Nothing is sent again.
   */
  onRuntimeLost(reason: string): void {
    for (const view of this.getChatViews()) view.endRunningTurn(reason);
    for (const controller of this.abortControllers) controller.abort(new RuntimeLost(reason));
  }

  /** Switches the active chat view, else the first one, between compact and verbose. */
  toggleVerboseTranscript(): void {
    const active = this.app.workspace.getActiveViewOfType(CopilotChatView);
    const view = active ?? this.getChatViews()[0];
    view?.toggleVerbose();
  }

  /** Runs `act` on the active chat view, else the first one; opens the chat first when none is open. */
  async withChatView(act: (view: CopilotChatView) => void): Promise<void> {
    let view = this.app.workspace.getActiveViewOfType(CopilotChatView) ?? this.getChatViews()[0];
    if (!view) {
      await this.activateChatView();
      view = this.getChatViews()[0];
    }
    if (view) act(view);
  }

  /**
   * Deletes conversation `id` after the user confirmed (conversation-delete,
   * design.md Decision 4): every chat view leaves it and closes its session
   * first, then the store deletes it and its sessions are deleted. Resolves
   * false when it was not deleted; never rejects.
   */
  async deleteConversation(id: string): Promise<boolean> {
    const views = this.getChatViews();
    await Promise.all(views.map((view) => view.conversationDeleting(id)));
    let deleted: boolean;
    try {
      deleted = await this.conversations.delete(id);
    } catch (error) {
      this.logger.forSource('conversation-history').error('Could not delete the conversation', { id }, error);
      new Notice('Copilot Agents could not delete the conversation. See the log.', 10000);
      return false;
    }
    for (const view of views) view.refreshTitle();
    void this.sessionCleanup?.run();
    return deleted;
  }

  /**
   * An edit removed messages of conversation `id` (message-edit, design.md Decision 7): every chat view shows it
   * without them, and on a reset drops its open session of it.
   */
  messagesRemoved(id: string, options: { reset: boolean }): void {
    for (const view of this.getChatViews()) view.messagesRemoved(id, options);
  }

  /** Every chat view shows its conversation's current title (after a rename). */
  refreshChatTitles(): void {
    for (const view of this.getChatViews()) view.refreshTitle();
  }

  private getChatViews(): CopilotChatView[] {
    return this.app.workspace
      .getLeavesOfType(VIEW_TYPE_COPILOT_CHAT)
      .map((leaf) => leaf.view)
      .filter((view): view is CopilotChatView => view instanceof CopilotChatView);
  }

  private updateChatModelSelectors(): void {
    for (const view of this.getChatViews()) {
      view.populateModelSelect();
    }
  }

  onunload() {
    // Abort any in-flight requests
    this.abortControllers.forEach((ac) => ac.abort());
    this.abortControllers = [];

    // Close chat sessions, then stop the CLI with a bounded wait; then write
    // what is pending to the log file (later lines reach the console only).
    // Obsidian does not await onunload(), so this runs on in the background.
    const runtime = this.runtime;
    this.runtime = null;
    const diagnostics = this.diagnostics;
    this.diagnostics = null;
    // Saves the chat views queued on close run on; Obsidian does not wait for them.
    void this.conversations?.whenIdle();
    void (runtime ? runtime.shutdown() : Promise.resolve('none'))
      .catch((error: unknown) => {
        this.logger.forSource('runtime-connection').error('Error stopping Copilot SDK client:', error);
      })
      .finally(() => {
        void diagnostics?.close();
      });
  }

  async activateChatView() {
    const { workspace } = this.app;

    let leaf = workspace.getLeavesOfType(VIEW_TYPE_COPILOT_CHAT)[0];

    if (!leaf) {
      const rightLeaf = workspace.getRightLeaf(false);
      if (rightLeaf) {
        await rightLeaf.setViewState({
          type: VIEW_TYPE_COPILOT_CHAT,
          active: true,
        });
        leaf = workspace.getLeavesOfType(VIEW_TYPE_COPILOT_CHAT)[0];
      }
    }

    if (leaf) {
      workspace.setActiveLeaf(leaf, { focus: true });
    }
  }

  async toggleChatView() {
    const { workspace } = this.app;
    const leaves = workspace.getLeavesOfType(VIEW_TYPE_COPILOT_CHAT);

    if (leaves.length > 0) {
      // Close all chat views
      leaves.forEach((leaf) => leaf.detach());
    } else {
      // Open chat view
      await this.activateChatView();
    }
  }

  private showInlineEditPopup(editor: Editor): void {
    // Dismiss any existing popup
    if (this.activeInlineEditPopup) {
      this.activeInlineEditPopup.dismiss();
      this.activeInlineEditPopup = null;
    }

    const editorView = (editor as EditorWithCm).cm;
    if (!editorView) {
      new Notice('Unable to open inline edit for this editor.');
      return;
    }
    const cursorFrom = editor.posToOffset(editor.getCursor('from'));
    const cursorTo = editor.posToOffset(editor.getCursor('to'));

    const popup = new InlineEditPopup(
      editorView,
      cursorFrom,
      cursorTo,
      this.availableModels,
      this.settingsStore.get('actions').defaultModel,
      (instruction: string, mode: InlineEditMode, model: string) => {
        popup.dismiss();
        this.activeInlineEditPopup = null;

        const action: CopilotAction = {
          name: 'Inline edit',
          icon: '✏️',
          system: [
            'You are an AI assistant editing text inline. You output RAW CONTENT ONLY.',
            'When outputting code, always wrap it in a fenced Markdown code block with the correct language identifier (e.g. ```python).',
            'NEVER include introductory text, explanations, preamble, or commentary like "Here is..." or "Sure, here\'s...". Output ONLY the raw content that will be inserted directly into the document.',
          ].join('\n'),
          prompt: instruction,
          replaceSelection: mode === 'replace',
          model: model,
        };
        void this.executeAction(editor, action);
      },
      () => {
        popup.dismiss();
        this.activeInlineEditPopup = null;
      },
    );

    this.activeInlineEditPopup = popup;
    popup.show();
  }

  private async sendSelectionToChat(selection: string, view: MarkdownView, lines: { fromLine: number; toLine: number }): Promise<void> {
    await this.activateChatView();

    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_COPILOT_CHAT);
    if (leaves.length === 0) return;

    const chatView = leaves[0].view as CopilotChatView;
    const fileName = view.file?.basename || 'unknown';
    chatView.setContextAndFocus({ text: selection, sourceFile: fileName, path: view.file?.path ?? '', ...lines });
  }

  private registerActionCommands() {
    for (const action of this.settingsStore.get('actions').actions) {
      const id = 'copilot-' + action.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      this.addCommand({
        id,
        name: action.icon + ' ' + action.name,
        editorCallback: (editor: Editor) => this.executeAction(editor, action),
      });
    }
  }

  async executeAction(editor: Editor, action: CopilotAction) {
    const runtime = this.runtime;
    if (!runtime) {
      new Notice(describeRuntimeState({ status: 'stopped' }).notRunning);
      return;
    }

    const selection = editor.getSelection();

    // Access the CM6 EditorView
    const editorView = (editor as EditorWithCm).cm;
    if (!editorView) {
      new Notice('Unable to access the editor view.');
      return;
    }

    // Track cursor positions
    const cursorPositionFrom = editor.getCursor('from');
    const cursorPositionTo = editor.getCursor('to');
    const cursorOffsetFrom = editor.posToOffset(cursorPositionFrom);
    const cursorOffsetTo = editor.posToOffset(cursorPositionTo);

    // Set up abort controller
    const abortController = new AbortController();
    this.abortControllers.push(abortController);

    // Track the selection range through document changes
    let selectionTrackerId = trackSelectionRange(
      editorView,
      cursorOffsetFrom,
      cursorOffsetTo,
    );
    const releaseTracker = () => {
      if (selectionTrackerId) {
        releaseTrackedRange(editorView, selectionTrackerId);
        selectionTrackerId = null;
      }
    };
    abortController.signal.addEventListener('abort', releaseTracker);

    // Show spinner decoration at cursor position
    const spinner = editorView.plugin(spinnerPlugin) as SpinnerPlugin | undefined;
    const hideSpinner = spinner?.show(cursorOffsetTo);
    this.app.workspace.updateOptions();

    abortController.signal.addEventListener('abort', () => {
      hideSpinner?.();
      this.app.workspace.updateOptions();
    });

    // Set up the onUpdate callback for streaming text into the decoration
    const onUpdate = (updatedString: string) => {
      if (!spinner) return;
      spinner.processText(
        updatedString,
        (text: string) => this.processText(text, selection || ''),
        cursorOffsetTo,
      );
      this.app.workspace.updateOptions();
    };

    const actionLog = this.logger.forSource('editor-actions');
    let session: CopilotSession | null = null;
    let result: TurnResult | null = null;
    // A settings restart waits until this action, including its diff review, has ended.
    const endActivity = runtime.beginActivity();

    try {
      // The request waits: starting, a start queued, or a Reconnect not yet past its stop.
      if (runtime.waiting) new Notice('Copilot is starting…');
      // A new session for every action; it waits while Copilot is starting
      // (Escape cancels the wait). Streaming, the working directory (ADR 0009)
      // and the action policy (no tools, every request denied) are set by the runtime.
      session = await runtime.createSession({
        kind: 'action',
        model: action.model || this.settingsStore.get('actions').defaultModel,
        systemMessage: action.system,
      }, abortController.signal);

      // Stream into the decoration (not the document). Escape aborts the
      // controller, which cancels the turn on the CLI.
      let streamedText = '';
      result = await runTurn(session, action.prompt + (selection ? '\n\n' + selection : ''), {
        signal: abortController.signal,
        onDelta: (delta) => {
          streamedText += delta;
          onUpdate(streamedText);
        },
      });

      if (result.runtimeLost) {
        // The runtime manager logged the crash at error.
        actionLog.warn('Action ended:', result.error);
        new Notice(result.error ?? 'Copilot stopped unexpectedly');
      } else if (result.status === 'failed' || result.status === 'inactive') {
        actionLog.error('Copilot SDK error:', result.error);
        new Notice('Copilot error: ' + (result.error ?? 'Unknown error'));
      }

    } catch (error: unknown) {
      if (isRuntimeNotRunning(error)) {
        // Copilot isn't running: say why and where Reconnect is; no session was attempted.
        actionLog.warn('Action not run:', error.message);
        new Notice(error.message, 8000);
      } else if (!abortController.signal.aborted) {
        actionLog.error('Copilot SDK error:', error);
        const message = error instanceof Error ? error.message : 'Unknown error';
        new Notice('Copilot error: ' + message);
      }
    } finally {
      // Remove spinner decoration
      hideSpinner?.();
      this.app.workspace.updateOptions();

      // Clean up the session in the background: after a cancel the CLI did
      // not confirm, disconnecting may not return. After a crash there is
      // nothing to disconnect from.
      if (session && !result?.runtimeLost) {
        disconnectSession(session).catch((error: unknown) => {
          actionLog.error('Error disconnecting session:', error);
        });
      }

      // Remove this abort controller from the list
      this.abortControllers = this.abortControllers.filter((ac) => ac !== abortController);

      // The diff review and the insert have their own finally: a throw in
      // showInlineDiff or replaceRange still ends the activity, so a settings
      // restart does not wait for it forever.
      try {
        // Insert only a completed reply; a failed, timed-out or cancelled turn
        // changes nothing in the note.
        if (result?.status === 'completed') {
          const finalText = result.text.trim();
          if (finalText) {
            const trackedRange = selectionTrackerId
              ? getTrackedRange(editorView, selectionTrackerId)
              : null;
            const mappedRange = trackedRange || {
              from: cursorOffsetFrom,
              to: cursorOffsetTo,
              insertAfter: cursorOffsetTo,
            };

            if (action.replaceSelection && selection) {
              // Show diff review and wait for user decision
              this.pendingDiffReview = true;
              const decision = await showInlineDiff(
                editorView,
                mappedRange.from,
                mappedRange.to,
                finalText,
              );
              this.pendingDiffReview = false;

              if (decision === 'keep') {
                const fromPos = editor.offsetToPos(mappedRange.from);
                const toPos = editor.offsetToPos(mappedRange.to);
                editor.replaceRange(finalText, fromPos, toPos);
                new Notice(action.icon + ' ' + action.name + ' - done!');
              } else {
                new Notice(action.icon + ' ' + action.name + ' - undone');
              }
            } else {
              // Insert after selection
              const insertOffset = mappedRange.insertAfter;
              const insertPos = editor.offsetToPos(insertOffset);
              const isLastLine = editor.lastLine() === insertPos.line;
              const text = this.processText(finalText, selection || '');
              editor.replaceRange(isLastLine ? '\n' + text : text, {
                ch: 0,
                line: insertPos.line + 1,
              });
              new Notice(action.icon + ' ' + action.name + ' - done!');
            }
          }
        }
      } finally {
        this.pendingDiffReview = false;
        releaseTracker();
        endActivity();
      }
    }
  }

  private processText(text: string, selectedText: string): string {
    if (!text.trim()) return '';
    const cleanText = text.trim();
    return ['\n', cleanText.replace(selectedText, '').trim(), '\n'].join('');
  }

  /**
   * Opens the settings store on the plugin data file and the conversation store
   * on the plugin folder, moving the conversations out of data.json once
   * (conversation-store, design.md Decision 7); reports when this session
   * cannot save settings, and conversations that could not be read.
   * `ports` replaces the plugin data file and the folder; only tests pass it.
   */
  async loadSettings(ports: { settingsStorage?: SettingsStorage; conversationStorage?: ConversationStorage } = {}) {
    const settingsLog = this.logger.forSource('plugin-settings');
    const conversationLog = this.logger.forSource('conversation-history');
    const opened = await openStores({
      settingsStorage: ports.settingsStorage ?? new ObsidianSettingsStorage(this),
      sections: SETTINGS_SECTIONS,
      settingsOptions: { onListenerError: (error) => settingsLog.error('Settings listener failed:', error) },
      conversationStorage: ports.conversationStorage ?? this.conversationStorage(conversationLog),
      log: conversationLog,
    });
    this.settingsStore = opened.settings;
    this.conversations = opened.conversations;
    this.sessionCleanup = new SessionCleanup(this.conversations, () => this.runtime, conversationLog);
    this.moveOutcome = opened.move;
    this.retention = new ConversationRetention({
      store: this.conversations,
      now: () => Date.now(),
      limitDays: () => this.settingsStore.get('conversationHistory').conversationRetentionDays,
      protectedIds: () => this.retentionProtectedIds(),
      beforeDelete: async (ids) => {
        for (const id of ids) await Promise.all(this.getChatViews().map((view) => view.conversationDeleting(id)));
      },
      afterDelete: () => this.sessionCleanup?.run(),
      log: conversationLog,
    });
    this.chatData = chatDataOn(this);
    this.conversationSaveFailed = false;
    if (this.settingsStore.issue) this.reportSettingsIssue(this.settingsStore.issue);
    this.settingsStore.onIssue((issue) => this.reportSettingsIssue(issue));
    this.reportConversationLoad(opened.report);
  }

  /** The conversations the retention limit spares: the saved current one and every chat view's shown and running ones (conversation-retention, Decision 6). */
  private retentionProtectedIds(): Set<string> {
    const ids = new Set<string>();
    const current = this.conversations.data.currentThreadId;
    if (current) ids.add(current);
    for (const view of this.getChatViews()) for (const id of view.heldConversationIds()) ids.add(id);
    return ids;
  }

  /** Why the limit must not run on the settings as they are, or null (conversation-retention, Decision 6). */
  private retentionSkipReason(): 'settings-unreadable' | 'settings-newer' | null {
    const issue = this.settingsStore.issue;
    if (!issue) return null;
    return issue.kind === 'newer-version' ? 'settings-newer' : 'settings-unreadable';
  }

  /** The run at load, before any chat view exists: skipped when the move did not finish or the settings are not trustworthy. */
  private async runRetentionAtLoad(): Promise<void> {
    if (!this.retention) return;
    const move = this.moveOutcome === 'held' ? 'move-held' : this.moveOutcome === 'failed' ? 'move-failed' : null;
    const reason = move ?? this.retentionSkipReason();
    if (reason) {
      this.logger.forSource('conversation-history').debug('Old conversations not checked', { reason, trigger: 'load' });
      return;
    }
    await this.retention.run('load');
  }

  /** Runs the limit after the setting changed; skipped when the settings cannot be saved (conversation-retention, Decision 6). */
  async applyRetention(): Promise<void> {
    const reason = this.retentionSkipReason();
    if (reason) {
      this.logger.forSource('conversation-history').debug('Old conversations not checked', { reason, trigger: 'setting' });
      return;
    }
    await this.retention?.run('setting');
  }

  /** The plugin folder's conversations; in memory for this session when there is no plugin folder (never on desktop). */
  private conversationStorage(log: Log): ConversationStorage {
    const dir = this.manifest?.dir;
    const adapter = this.app?.vault?.adapter;
    if (!dir || !adapter) {
      log.error('No plugin folder: conversations are kept in memory for this session');
      return new InMemoryConversationStorage();
    }
    return new ObsidianConversationStorage(adapter, dir, log);
  }

  /** One notice each for conversations that could not be read and ones saved by a newer version (design.md Decision 11). */
  private reportConversationLoad(report: ConversationLoadReport): void {
    if (report.skipped > 0) {
      new Notice(`Copilot Agents could not read ${report.skipped} saved ${plural(report.skipped, 'conversation', 'conversations')}. ${plural(report.skipped, 'It was', 'They were')} left as ${plural(report.skipped, 'it is', 'they are')}; see the log.`, 10000);
    }
    if (report.newer > 0) {
      new Notice(`${report.newer} ${plural(report.newer, 'conversation was', 'conversations were')} saved by a newer version of Copilot Agents. Changes to ${plural(report.newer, 'it', 'them')} will not be saved until you update.`, 10000);
    }
  }

  /**
   * A conversation save failed (the chat view logged it): the first failure in
   * this run shows one notice, later ones only log (design.md Decision 11).
   */
  reportConversationSaveFailure(): void {
    if (this.conversationSaveFailed) return;
    this.conversationSaveFailed = true;
    new Notice('Copilot Agents could not save a conversation. See the log.', 10000);
  }

  /** Undoes the newest applied agent write not undone yet, and says how it went (vault-undo). */
  async undoLastAgentEdit(): Promise<void> {
    const outcome = (await this.vaultTools?.journal.undoLast('command')) ?? null;
    new Notice(undoNoticeText(outcome));
  }

  /** The vault tools on the settings store; their read rules go into toolRules (vault-tools, ADR 0022). */
  startVaultTools(): void {
    this.vaultTools = new VaultTools({
      port: this.vaultPort,
      log: this.logger.forSource('vault-tools'),
      settings: () => this.settingsStore.get('vaultTools'),
      conversationExists: (id) => this.conversations.data.threads.some((thread) => thread.id === id),
    });
    this.vaultTools.registerRules(this.toolRules);
  }

  /** Starts the log file and applies the log settings live (diagnostics-logging). */
  startDiagnostics(): void {
    const adapter = this.app.vault.adapter;
    this.defaultLogFilePath = defaultLogFilePath({
      platform: process.platform,
      env: process.env,
      homedir: homedir(),
      pluginId: this.manifest.id,
      vaultName: this.app.vault.getName(),
      vaultBasePath: adapter instanceof FileSystemAdapter ? adapter.getBasePath() : null,
    });
    const service = new DiagnosticsService({
      logger: this.logger,
      consoleSink: this.consoleSink,
      store: this.settingsStore,
      resolvePath: (setting) => resolveLogFilePath(setting, this.defaultLogFilePath, process.platform),
      openSink: (path, createFolder, handlers) => new FileLogSink({ path, createFolder, handlers }),
    });
    service.onFileFailed((failure) => {
      new Notice(
        `Copilot Agents can't write its log file ${failure.path}: ${failure.reason}. Logs go to the developer console until the log-file path changes.`,
        10000,
      );
    });
    this.diagnostics = service;
    service.start();
  }

  /** Opens the folder of the current log file, or says that it does not exist. */
  async openLogFolder(): Promise<void> {
    const folder = dirname(this.diagnostics?.currentPath ?? this.defaultLogFilePath);
    if (!existsSync(folder)) {
      new Notice(`Log folder does not exist: ${folder}`);
      return;
    }
    const error = await openFolder(folder);
    if (error) new Notice(`Copilot Agents could not open ${folder}: ${error}`);
  }

  /** The settings tab with one section per capability (ADR 0014). */
  createSettingTab(): CopilotSettingTab {
    const context: SettingsTabContext = {
      store: this.settingsStore,
      platform: process.platform,
      models: () => this.availableModels,
      runtimeState: () => this.runtime?.state ?? { status: 'stopped' },
      pendingRestart: () => this.runtime?.pendingRestart ?? null,
      subscribeRuntime: (listener) => this.runtime?.subscribe(listener) ?? (() => {}),
      loadCatalog: async () => {
        await this.fetchModels();
        return this.availableModels.length;
      },
      reconnect: async () => (this.runtime ? this.runtime.reconnect('Reconnect') : { status: 'stopped' }),
      checkSignIn: async () => (this.runtime ? this.runtime.checkSignIn() : { status: 'stopped' }),
      confirm: (options) => confirmDialog(this.app, options),
      conversations: {
        dueCount: (days) => this.retention?.dueCount(days) ?? 0,
        applyRetention: () => this.applyRetention(),
      },
      defaultLogFilePath: this.defaultLogFilePath,
      openLogFolder: () => this.openLogFolder(),
      checkFolders: (entries) => effectiveFolders(entries, this.vaultPort),
      log: this.logger.forSource('runtime-connection'),
      environmentVariables: {
        available: () => this.secrets?.available ?? false,
        get: () => this.environmentVariablesText(),
        set: (text) => this.secrets?.set(CLI_ENVIRONMENT_SECRET_ID, text),
      },
    };
    return new CopilotSettingTab(this.app, this, context, SETTINGS_TAB_SECTIONS);
  }

  private reportSettingsIssue(issue: SettingsIssue): void {
    const message = issue.kind === 'newer-version'
      ? 'Copilot Agents: settings were saved by a newer version of the plugin. Changes in this session will not be saved.'
      : 'Copilot Agents: settings could not be read. Changes in this session will not be saved.';
    this.logger.forSource('plugin-settings').warn(message, issue);
    new Notice(message, 10000);
  }
}
