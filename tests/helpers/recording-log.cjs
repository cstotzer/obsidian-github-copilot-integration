// A real Logger at level debug whose lines are recorded, for tests that check
// what a log point writes: source, level and text (after redaction).
const { loadSource } = require('./load-source.cjs');

const { Logger } = loadSource('core/diagnostics/logger.ts');
const { ConsoleSink } = loadSource('core/diagnostics/console-sink.ts');

const quiet = { error() {}, warn() {}, info() {}, debug() {} };

function recordingLogger(level = 'debug') {
  const logger = new Logger(new ConsoleSink(quiet), { level });
  const entries = [];
  logger.setFileSink({
    write: (r) => entries.push({ level: r.level, source: r.source, text: r.line.split('] ').slice(1).join('] ') }),
    flush: async () => {},
    close: async () => {},
  });
  return { logger, entries };
}

/** Gives `target` (a plugin) a recording logger in place of its own; returns the recorded entries. */
function useRecordingLogger(target, level) {
  const rec = recordingLogger(level);
  Object.defineProperty(target, 'logger', { value: rec.logger, configurable: true });
  return rec.entries;
}

module.exports = { recordingLogger, useRecordingLogger };
