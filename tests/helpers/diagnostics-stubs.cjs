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
  };
  return diag;
}

module.exports = { diagnosticsStubs };
