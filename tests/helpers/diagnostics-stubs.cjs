// Stubs for the diagnostics adapters that main.ts imports (they touch the file
// system, rotating-file-stream and Electron). Spread into a test's `mocks`:
//   const diag = diagnosticsStubs(); const mocks = { ...diag.mocks, … };
// `diag` records what main.ts passed in, and lets a test make the sink fail.

function diagnosticsStubs() {
  const diag = {
    facts: [],
    sinks: [],
    opened: [],
    /** When set, a new sink reports this failure as soon as it is created. */
    failWith: null,
    defaultPath: '/logs/copilot-agents/Vault-abc123.log',
    openResult: null,
    /** The PID files and process tables main.ts created (runtime-crash-recovery). */
    pidFiles: [],
    processTables: [],
  };
  class FileLogSink {
    constructor(options) {
      this.options = options;
      this.records = [];
      this.closed = 0;
      diag.sinks.push(this);
      if (diag.failWith) options.handlers.onFailure({ path: options.path, reason: diag.failWith }, []);
    }
    write(record) { this.records.push(record); }
    flush() { return Promise.resolve(); }
    close() { this.closed++; return Promise.resolve(); }
  }
  diag.mocks = {
    './adapters/node/file-log-sink': { FileLogSink },
    './adapters/node/log-paths': {
      defaultLogFilePath: (facts) => { diag.facts.push(facts); return diag.defaultPath; },
      resolveLogFilePath: (setting, defaultPath) => {
        const value = setting.trim();
        return value === '' ? { path: defaultPath, createFolder: true } : { path: value, createFolder: false };
      },
    },
    './adapters/electron/shell': { openFolder: async (folder) => { diag.opened.push(folder); return diag.openResult; } },
    // runtime-crash-recovery: the PID file and the process table touch the file system and run ps/tasklist.
    './adapters/node/pid-file': {
      pidFilePath: (logPath) => logPath.replace(/\.log$/i, '') + '.cli-pids.json',
      JsonPidFile: class {
        constructor(path) { this.path = path; this.entries = []; diag.pidFiles.push(this); }
        async read() { return [...this.entries]; }
        async add(record) { this.entries.push(record); }
        async remove(pid) { this.entries = this.entries.filter((e) => e.pid !== pid); }
      },
    },
    './adapters/node/process-table': {
      NodeProcessTable: class {
        constructor(options) { this.options = options; diag.processTables.push(this); }
        async lookup() { return 'gone'; }
        async endTree() {}
      },
    },
  };
  return diag;
}

module.exports = { diagnosticsStubs };
