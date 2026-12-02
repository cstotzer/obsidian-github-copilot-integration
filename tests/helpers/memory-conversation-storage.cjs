// An in-memory ConversationStorage (src/core/ports/conversation-storage.ts)
// for tests. `files` maps an id to its text, `index` is index.json's text (or
// null). Every call is recorded in `calls` as [method, id?]. Failures are
// injected per method, optionally per id and for a number of calls:
//   storage.fail('writeConversation', { id: '2', error: new Error('disk full') })
//   storage.fail('writeIndex', { times: 1 })
// `hold()` makes writes wait until the returned function is called, so a test
// can look at the queue while a write runs.

function memoryConversationStorage({ files = {}, index = null } = {}) {
  const failures = [];
  let gate = null;

  const storage = {
    files: new Map(Object.entries(files)),
    index,
    calls: [],
    /** Ids of the conversation files written, in order. */
    get written() {
      return storage.calls.filter(([method]) => method === 'writeConversation').map(([, id]) => id);
    },
    fail(method, { id, error = new Error(`${method} failed`), times = Infinity } = {}) {
      failures.push({ method, id, error, times });
    },
    /** Every write waits until the returned function is called. */
    hold() {
      let release;
      const promise = new Promise((resolve) => { release = resolve; });
      gate = promise;
      return () => { gate = null; release(); };
    },
    async readIndex() {
      record('readIndex');
      await tick();
      check('readIndex');
      return storage.index;
    },
    async listConversations() {
      record('listConversations');
      await tick();
      check('listConversations');
      return [...storage.files.keys()];
    },
    async readConversation(id) {
      record('readConversation', id);
      await tick();
      check('readConversation', id);
      return storage.files.has(id) ? storage.files.get(id) : null;
    },
    async writeConversation(id, text) {
      record('writeConversation', id);
      if (gate) await gate;
      await tick();
      check('writeConversation', id);
      storage.files.set(id, text);
    },
    async writeIndex(text) {
      record('writeIndex');
      if (gate) await gate;
      await tick();
      check('writeIndex');
      storage.index = text;
    },
    async removeConversation(id) {
      record('removeConversation', id);
      await tick();
      check('removeConversation', id);
      storage.files.delete(id);
    },
  };

  function record(method, id) {
    storage.calls.push(id === undefined ? [method] : [method, id]);
  }

  function check(method, id) {
    const failure = failures.find((f) => f.method === method && f.times > 0 && (f.id === undefined || f.id === id));
    if (!failure) return;
    failure.times--;
    throw failure.error;
  }

  return storage;
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

module.exports = { memoryConversationStorage };
