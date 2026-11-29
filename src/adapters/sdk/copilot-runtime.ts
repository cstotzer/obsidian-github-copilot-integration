// The CopilotRuntime port on @microsoft/copilot-sdk (runtime-connection;
// design.md of runtime-manager, Decision 2). One CopilotClient per CLI process,
// spawned from the explicit path with the explicit environment (TCP on
// Windows, stdio elsewhere), and the interim session policy of ADR 0009 on
// every session: tools denied, the plugin-owned working directory.

import {
  CopilotClient,
  CopilotSession,
  RuntimeConnection,
  type CopilotClientOptions,
  type CreateSessionOptions,
} from '@microsoft/copilot-sdk';
import type { Log } from '../../core/diagnostics/logger';
import type {
  CliLaunch,
  CopilotRuntime,
  CopilotRuntimeFactory,
  ModelInfo,
  RuntimeConnectionStatus,
  SessionOptions,
} from '../../core/ports/copilot-runtime';
import { denyAllTools } from '../../sessionPolicy';

export class SdkCopilotRuntime implements CopilotRuntime<CopilotSession> {
  private client: CopilotClient | null = null;
  private workingDirectory: string | null = null;
  private currentStatus: RuntimeConnectionStatus = 'idle';
  private readonly exitListeners = new Set<(info: { code: number | null; signal: string | null }) => void>();

  constructor(private readonly log: Log, private readonly platform: string = process.platform) {}

  get status(): RuntimeConnectionStatus {
    return this.currentStatus;
  }

  async start(launch: CliLaunch): Promise<void> {
    const isWindows = this.platform === 'win32';
    if (isWindows) {
      this.log.debug('Windows detected - using TCP mode');
    } else {
      this.log.debug('Unix/macOS detected - using stdio mode');
    }

    // Spawned connections keep the runtime in a separate CLI process. The SDK's
    // default (in-process native runtime) is deliberately not used, and the
    // explicit path keeps it from downloading its own runtime.
    const processOptions = {
      path: launch.cliPath,
      env: launch.env,
      workingDirectory: launch.workingDirectory,
    };
    const clientOptions: CopilotClientOptions = {
      mode: 'coding-agent',
      // The CLI takes its level only when it starts (diagnostics-logging design.md).
      observability: { logLevel: launch.logLevel },
      runtime: isWindows
        ? RuntimeConnection.forSpawnedTcp(processOptions)
        : RuntimeConnection.forSpawnedStdio(processOptions),
    };

    this.currentStatus = 'starting';
    this.client = new CopilotClient(clientOptions);
    this.workingDirectory = launch.workingDirectory;
    this.log.debug('Starting Copilot client...');
    try {
      await this.client.start();
    } catch (error) {
      this.currentStatus = 'failed';
      throw error;
    }
    this.currentStatus = 'ready';
    this.log.info('Copilot client started successfully');
  }

  async stop(): Promise<void> {
    const client = this.client;
    this.currentStatus = 'stopped';
    if (client) await client.stop();
  }

  async forceStop(): Promise<void> {
    const client = this.client;
    this.currentStatus = 'stopped';
    if (client) await client.forceStop();
  }

  async createSession(options: SessionOptions): Promise<CopilotSession> {
    return this.requireClient().createSession(this.sessionConfig(options));
  }

  async resumeSession(sessionId: string, options: SessionOptions): Promise<CopilotSession> {
    return this.requireClient().resumeSession(sessionId, this.sessionConfig(options));
  }

  async listModels(): Promise<ModelInfo[]> {
    const models = await this.requireClient().listModels();
    return models.map((model) => ({
      id: model.id,
      name: model.name,
      disabledByPolicy: model.policy?.state === 'disabled',
    }));
  }

  /** Not wired to the CLI process yet: crash detection is runtime-connection 4b. */
  onExit(listener: (info: { code: number | null; signal: string | null }) => void): () => void {
    this.exitListeners.add(listener);
    return () => {
      this.exitListeners.delete(listener);
    };
  }

  /** The ADR 0009 policy for every plugin session, chat and editor actions alike. */
  private sessionConfig(options: SessionOptions): CreateSessionOptions {
    return {
      model: options.model,
      events: {
        streaming: true,
        includeSubAgentStreamingEvents: false,
      },
      // No tool runs until the approval dialog exists (ADR 0009).
      permissions: {
        onRequest: denyAllTools,
      },
      workingDirectory: this.workingDirectory ?? undefined,
      systemMessage: {
        content: options.systemMessage,
      },
    };
  }

  private requireClient(): CopilotClient {
    if (!this.client) throw new Error('Copilot client is not connected');
    return this.client;
  }
}

export class SdkCopilotRuntimeFactory implements CopilotRuntimeFactory<CopilotSession> {
  constructor(private readonly log: Log) {}

  create(): SdkCopilotRuntime {
    return new SdkCopilotRuntime(this.log);
  }
}
