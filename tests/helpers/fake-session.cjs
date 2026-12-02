// A fake CopilotSession (the core port) for tests of runTurn, the session
// manager and the chat view. `emit(type, data, extra)` takes an SDK-shaped
// event and delivers it through the real adapter mapping (mapSessionEvent),
// as SdkSession does: an unmapped type arrives as `activity`. `emitEvent(e)`
// delivers a core TurnEvent as it is.

const { loadSource } = require('./load-source.cjs');

const { mapSessionEvent } = loadSource('adapters/sdk/session.ts');

let nextId = 0;

function fakeSession({ sendError, todos, id, rewind } = {}) {
  const handlers = new Set();
  const session = {
    id: id ?? `fake-session-${++nextId}`,
    sent: [],
    aborts: 0,
    disconnected: false,
    todoReads: 0,
    /** rewindTo calls: the event ids, in order. */
    rewinds: [],
    /** answerPermission calls as [requestId, answer]; denyOpenPermissions reasons, in order. */
    permissionAnswers: [],
    deniedOpen: [],
    /** abort, disconnect, deny and answer calls in the order they happened: 'abort', 'disconnect', 'deny:<reason>', 'answer:<requestId>'. */
    calls: [],
    on(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    async send(options) {
      session.sent.push(options.prompt);
      if (sendError) throw sendError;
      return 'message-id';
    },
    async abort() {
      session.aborts++;
      session.calls.push('abort');
    },
    async disconnect() {
      session.disconnected = true;
      session.calls.push('disconnect');
    },
    answerPermission(requestId, answer) {
      session.permissionAnswers.push([requestId, answer]);
      session.calls.push(`answer:${requestId}`);
    },
    denyOpenPermissions(reason) {
      session.deniedOpen.push(reason);
      session.calls.push(`deny:${reason}`);
    },
    /** The scripted answer (`rewind`: an answer, a function of the event id, or an Error to reject with); default success. */
    async rewindTo(eventId) {
      session.rewinds.push(eventId);
      session.calls.push(`rewind:${eventId}`);
      const answer = typeof rewind === 'function' ? rewind(eventId) : rewind;
      if (answer instanceof Error) throw answer;
      return answer ?? { outcome: 'success', eventsRemoved: 1 };
    },
    async readTodos() {
      session.todoReads++;
      if (typeof todos === 'function') return todos();
      return todos ?? [];
    },
    emit(type, data = {}, extra = {}) {
      const mapped = mapSessionEvent({ type, data, ...extra }, () => 0) ?? { type: 'activity', at: 0 };
      // The adapter's session fills the id of a user-turn, as SdkSession does.
      const event = mapped.type === 'user-turn' ? { ...mapped, sessionId: session.id } : mapped;
      for (const handler of [...handlers]) handler(event);
    },
    emitEvent(event) {
      for (const handler of [...handlers]) handler({ at: 0, ...event });
    },
    get subscriberCount() {
      return handlers.size;
    },
  };
  return session;
}

module.exports = { fakeSession, mapSessionEvent };
