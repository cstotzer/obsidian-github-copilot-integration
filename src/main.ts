import { App, Editor, FileSystemAdapter, MarkdownView, Menu, Plugin, PluginManifest, Notice, FuzzySuggestModal, type EventRef } from 'obsidian';
import { CopilotClient, CopilotSession, RuntimeConnection, type CopilotClientOptions } from '@microsoft/copilot-sdk';
import type { EditorView } from '@codemirror/view';
import { exec } from 'child_process';
import { promisify } from 'util';
import { existsSync, mkdirSync } from 'fs';
import { homedir } from 'os';
import { dirname } from 'path';
import { spinnerPlugin, SpinnerPlugin } from './spinnerPlugin';
import { denyAllTools, getWorkspaceDirectory } from './sessionPolicy';
import { runTurn, type TurnResult } from './turnRunner';
import {
  requestPositionTracker,
  trackSelectionRange,
  getTrackedRange,
  releaseTrackedRange,
} from './requestPositionTracker';
import { CopilotChatView, VIEW_TYPE_COPILOT_CHAT } from './chatView';
import { InlineEditPopup, InlineEditMode } from './inlineEditPopup';
import type { CopilotAction } from './core/actions/actions';
import { actionsSection, type ActionSettings } from './core/actions/settings';
import { chatSection } from './core/chat/settings';
import { chatSessionSection, type ChatSessionSettings } from './core/chat-session/settings';
import type { ChatData } from './core/chat/types';
import { runtimeSection, type RuntimeSettings } from './core/runtime/settings';
import { SettingsStore, type SettingsIssue } from './core/settings/store';
import { ObsidianSettingsStorage } from './adapters/obsidian/settings-storage';
import { CopilotSettingTab } from './ui/settings/settings-tab';
import { confirmDialog } from './ui/settings/confirm-modal';
import type { SettingsTabContext } from './ui/settings/context';
import { runtimeSettingsSection } from './ui/settings/runtime-section';
import { chatSettingsSection } from './ui/settings/chat-section';
import { actionsSettingsSection } from './ui/settings/actions-section';
import { inlineDiffField, showInlineDiff } from './inlineDiffView';
import { ConsoleSink } from './core/diagnostics/console-sink';
import { cliLogLevel } from './core/diagnostics/levels';
import { Logger, type Log } from './core/diagnostics/logger';
import { DiagnosticsService } from './core/diagnostics/service';
import { diagnosticsSection, type DiagnosticsSettings } from './core/diagnostics/settings';
import { FileLogSink } from './adapters/node/file-log-sink';
import { defaultLogFilePath, resolveLogFilePath } from './adapters/node/log-paths';
import { openFolder } from './adapters/electron/shell';
import { diagnosticsSettingsSection } from './ui/settings/diagnostics-section';

const execAsync = promisify(exec);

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

async function getCopilotCliPath(log: Log): Promise<string | null> {
  const isWindows = process.platform === 'win32';

  // Platform-specific paths to check
  const knownPaths = isWindows
    ? [
        // npm global install (most common on Windows)
        process.env.APPDATA ? `${process.env.APPDATA}\\npm\\copilot.cmd` : '',
        process.env.APPDATA ? `${process.env.APPDATA}\\npm\\copilot` : '',
        // winget install
        process.env.LOCALAPPDATA ? `${process.env.LOCALAPPDATA}\\Microsoft\\WinGet\\Links\\copilot.cmd` : '',
        process.env.LOCALAPPDATA ? `${process.env.LOCALAPPDATA}\\Microsoft\\WinGet\\Links\\copilot` : '',
        // scoop install
        process.env.USERPROFILE ? `${process.env.USERPROFILE}\\scoop\\shims\\copilot.cmd` : '',
        process.env.USERPROFILE ? `${process.env.USERPROFILE}\\scoop\\shims\\copilot.exe` : '',
      ].filter(Boolean)
    : [
        '/opt/homebrew/bin/copilot',
        '/usr/local/bin/copilot',
      ];

  // Check known paths first
  for (const path of knownPaths) {
    if (existsSync(path)) {
      log.info('Found Copilot CLI at:', path);
      return path;
    }
  }

  // On Windows, use PowerShell to read User+Machine PATH from the registry — Obsidian's process
  // inherits a restricted PATH that may not include user-installed tools even when the terminal can find them.
  if (isWindows) {
    try {
      const psCmd = [
        '$u=[System.Environment]::GetEnvironmentVariable("Path","User")',
        '$m=[System.Environment]::GetEnvironmentVariable("Path","Machine")',
        '$env:PATH="$u;$m"',
        '(Get-Command copilot -ErrorAction SilentlyContinue).Source',
      ].join(';');
      const { stdout: psOut } = await execAsync(
        `powershell -NoProfile -NonInteractive -Command "${psCmd}"`,
        { timeout: 8000 }
      );
      const psPath = psOut.trim().split(/\r?\n/)[0];
      if (psPath && existsSync(psPath)) {
        log.info('Found Copilot CLI via PowerShell:', psPath);
        return psPath;
      }
    } catch {
      log.error('PowerShell Copilot CLI lookup failed');
    }
  }

  // Final fallback: PATH lookup with inherited process env
  const pathCommand = isWindows ? 'where copilot' : 'which copilot';
  try {
    const { stdout } = await execAsync(pathCommand, { env: { ...process.env } });
    const path = stdout.trim().split(/\r?\n/)[0];
    if (path && existsSync(path)) {
      log.info('Found Copilot CLI via PATH:', path);
      return path;
    }
  } catch {
    log.error('Copilot CLI not found in PATH');
  }

  return null;
}

function getCopilotCliEnvironment(): Record<string, string> {
  if (process.platform === 'win32') {
    const npmGlobal = process.env.APPDATA ? `${process.env.APPDATA}\\npm` : '';
    const parentPath = process.env.PATH || process.env.Path || '';
    const systemPath = 'C:\\Windows\\System32;C:\\Windows;C:\\Windows\\System32\\WindowsPowerShell\\v1.0';
    const pathParts = [npmGlobal, parentPath, systemPath].filter(Boolean);
    return {
      Path: pathParts.join(';'),
      SystemRoot: 'C:\\Windows',
      ComSpec: 'C:\\Windows\\System32\\cmd.exe',
      ...(process.env.APPDATA ? { APPDATA: process.env.APPDATA } : {}),
      ...(process.env.LOCALAPPDATA ? { LOCALAPPDATA: process.env.LOCALAPPDATA } : {}),
    };
  }

  return {
    PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
  };
}

// ── Settings ───────────────────────────────────────────────────────────────────

/** The settings sections and their owners (ADR 0012); a capability adds its section here. */
const SETTINGS_SECTIONS = {
  runtime: runtimeSection,
  chatSession: chatSessionSection,
  actions: actionsSection,
  chat: chatSection,
  diagnostics: diagnosticsSection,
};

/** The settings tab sections (ADR 0014); a capability with settings in the tab adds its section here. */
const SETTINGS_TAB_SECTIONS = [runtimeSettingsSection, chatSettingsSection, actionsSettingsSection, diagnosticsSettingsSection];

export type PluginSettings = {
  runtime: RuntimeSettings;
  chatSession: ChatSessionSettings;
  actions: ActionSettings;
  chat: ChatData;
  diagnostics: DiagnosticsSettings;
};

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
  /** The one copy of the plugin's settings and chat data (plugin-settings). */
  settingsStore!: SettingsStore<PluginSettings>;
  copilotClient: CopilotClient | null = null;
  /** Working directory the current client was started with (ADR 0009). */
  workspaceDirectory: string | null = null;
  availableModels: { id: string; name: string }[] = [];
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

    // Add ribbon icon for chat
    this.addRibbonIcon('message-square', 'Open Copilot Chat', () => {
      void this.activateChatView();
    });

    // Listen for Escape to abort streaming
    this.registerDomEvent(activeDocument, 'keydown', this.escapeHandler);

    // Initialize Copilot SDK client (but don't fail plugin load if this fails)
    await this.initializeCopilotClient();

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
                void this.sendSelectionToChat(selection, view);
              });
          });
        }
      })
    );

    // Register individual action commands
    this.registerActionCommands();
  }

  async initializeCopilotClient(): Promise<void> {
    // Stop and discard any existing client before (re-)connecting
    if (this.copilotClient) {
      // Chat sessions are bound to the old client; close them while it is still running.
      await Promise.all(this.getChatViews().map((view) => view.resetSessions()));
      try { await this.copilotClient.stop(); } catch { /* ignore */ }
      this.copilotClient = null;
    }
    this.workspaceDirectory = null;
    this.availableModels = [];
    this.updateChatModelSelectors();

    const log = this.logger.forSource('runtime-connection');
    try {
      log.debug('Attempting to locate GitHub Copilot CLI...');

      const runtime = this.settingsStore.get('runtime');
      const cliPath = runtime.cliPathOverride && runtime.cliPath.trim()
        ? runtime.cliPath.trim()
        : await getCopilotCliPath(log);

      if (!cliPath) {
        const message = 'GitHub Copilot CLI not found. Please install it using winget, npm, or your package manager.';
        log.error(message);
        new Notice(message, 8000);
        return;
      }

      // The CLI and its sessions run in an empty, plugin-owned directory outside
      // the vault, never in Obsidian's own working directory (ADR 0009).
      const workspaceDirectory = getWorkspaceDirectory({
        platform: process.platform,
        env: process.env,
        homedir: homedir(),
      });
      try {
        mkdirSync(workspaceDirectory, { recursive: true });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        const message = `Copilot could not create its working directory ${workspaceDirectory}: ${reason}`;
        log.error(message);
        new Notice(message, 8000);
        return;
      }

      log.info('Initializing Copilot SDK client with path:', cliPath);

      // Always pass an explicit path: without one the SDK would download and
      // run its own bundled runtime instead of the detected CLI.
      const isWindows = process.platform === 'win32';
      if (isWindows) {
        log.debug('Windows detected - using TCP mode');
      } else {
        log.debug('Unix/macOS detected - using stdio mode');
      }

      // Spawned connections keep the runtime in a separate CLI process. The SDK's
      // default (in-process native runtime) is deliberately not used.
      const processOptions = {
        path: cliPath,
        env: getCopilotCliEnvironment(),
        workingDirectory: workspaceDirectory,
      };
      const clientOptions: CopilotClientOptions = {
        mode: 'coding-agent',
        // The CLI takes its level only when it starts (diagnostics-logging design.md).
        observability: { logLevel: cliLogLevel(this.settingsStore.get('diagnostics').logLevel) },
        runtime: isWindows
          ? RuntimeConnection.forSpawnedTcp(processOptions)
          : RuntimeConnection.forSpawnedStdio(processOptions),
      };

      this.copilotClient = new CopilotClient(clientOptions);
      this.workspaceDirectory = workspaceDirectory;

      log.debug('Starting Copilot client...');
      await this.copilotClient.start();
      log.info('Copilot client started successfully');
    } catch (error) {
      log.error('Failed to initialize Copilot SDK client:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      new Notice(`Copilot failed to initialize: ${errorMessage}`, 8000);
      return;
    }

    try {
      await this.fetchModels();
      new Notice('GitHub Copilot initialized successfully');
    } catch (error) {
      log.error('Failed to fetch available models:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      new Notice(`Copilot could not load models: ${errorMessage}. Retry in plugin settings.`, 8000);
    }
  }

  async fetchModels(): Promise<void> {
    const client = this.copilotClient;
    if (!client) {
      throw new Error('Copilot client is not connected');
    }
    const models = await client.listModels();
    if (client !== this.copilotClient) {
      throw new Error('Copilot connection changed while loading models');
    }
    const availableModels = models
      .filter((model) => !model.policy || model.policy.state !== 'disabled')
      .map((model) => ({ id: model.id, name: model.name }));
    if (availableModels.length === 0) {
      throw new Error('No available models were returned');
    }
    this.availableModels = availableModels;
    this.logger.forSource('runtime-connection').info('Successfully fetched models:', this.availableModels.length);
    this.updateChatModelSelectors();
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

    // Write what is pending to the log file; later lines reach the console only.
    const diagnostics = this.diagnostics;
    this.diagnostics = null;
    void diagnostics?.close();

    // Clean up Copilot SDK client
    if (this.copilotClient) {
      void this.copilotClient.stop().catch((error: unknown) => {
        this.logger.forSource('runtime-connection').error('Error stopping Copilot SDK client:', error);
      });
    }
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

  private async sendSelectionToChat(selection: string, view: MarkdownView): Promise<void> {
    await this.activateChatView();

    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_COPILOT_CHAT);
    if (leaves.length === 0) return;

    const chatView = leaves[0].view as CopilotChatView;
    const fileName = view.file?.basename || 'unknown';
    chatView.setContextAndFocus(selection, fileName);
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
    if (!this.copilotClient) {
      new Notice('Copilot SDK client not initialized. Please reload the plugin.');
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

    try {
      // Create a new session with streaming enabled
      session = await this.copilotClient.createSession({
        model: action.model || this.settingsStore.get('actions').defaultModel,
        events: {
          streaming: true,
          includeSubAgentStreamingEvents: false,
        },
        // No tool runs until the approval dialog exists (ADR 0009).
        permissions: {
          onRequest: denyAllTools,
        },
        workingDirectory: this.workspaceDirectory ?? undefined,
        systemMessage: {
          content: action.system,
        },
      });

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

      if (result.status === 'failed' || result.status === 'inactive') {
        actionLog.error('Copilot SDK error:', result.error);
        new Notice('Copilot error: ' + (result.error ?? 'Unknown error'));
      }

    } catch (error: unknown) {
      if (!abortController.signal.aborted) {
        actionLog.error('Copilot SDK error:', error);
        const message = error instanceof Error ? error.message : 'Unknown error';
        new Notice('Copilot error: ' + message);
      }
    } finally {
      // Remove spinner decoration
      hideSpinner?.();
      this.app.workspace.updateOptions();

      // Clean up the session in the background: after a cancel the CLI did
      // not confirm, disconnecting may not return.
      if (session) {
        disconnectSession(session).catch((error: unknown) => {
          actionLog.error('Error disconnecting session:', error);
        });
      }

      // Remove this abort controller from the list
      this.abortControllers = this.abortControllers.filter((ac) => ac !== abortController);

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

      releaseTracker();
    }
  }

  private processText(text: string, selectedText: string): string {
    if (!text.trim()) return '';
    const cleanText = text.trim();
    return ['\n', cleanText.replace(selectedText, '').trim(), '\n'].join('');
  }

  /** Opens the settings store on the plugin data file; reports when this session cannot save. */
  async loadSettings() {
    const settingsLog = this.logger.forSource('plugin-settings');
    this.settingsStore = await SettingsStore.open(new ObsidianSettingsStorage(this), SETTINGS_SECTIONS, {
      onListenerError: (error) => settingsLog.error('Settings listener failed:', error),
    });
    if (this.settingsStore.issue) this.reportSettingsIssue(this.settingsStore.issue);
    this.settingsStore.onIssue((issue) => this.reportSettingsIssue(issue));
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
      hasConnection: () => this.copilotClient !== null,
      loadCatalog: async () => {
        await this.fetchModels();
        return this.availableModels.length;
      },
      reconnect: () => this.initializeCopilotClient(),
      confirm: (options) => confirmDialog(this.app, options),
      defaultLogFilePath: this.defaultLogFilePath,
      openLogFolder: () => this.openLogFolder(),
      log: this.logger.forSource('runtime-connection'),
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
