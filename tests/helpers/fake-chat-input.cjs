// A plain stand-in for the chat input (codemirror-input design.md Decision 15):
// the ChatInput handle without CodeMirror. Tests set `text` and the selection,
// and read `focused` (how often focus() ran). `caret()` uses the real `caretOf`.
const { loadSource } = require('./load-source.cjs');

const { caretOf } = loadSource('core/chat/input-keys.ts');

function fakeChatInput(text = '') {
  return {
    text,
    selectionStart: text.length,
    selectionEnd: text.length,
    focused: 0,
    focusState: false,
    destroyed: 0,
    setText(value) {
      this.text = value;
      this.selectionStart = this.selectionEnd = value.length;
    },
    clear() { this.setText(''); },
    caret() { return caretOf(this.text, this.selectionStart, this.selectionEnd); },
    hasFocus() { return this.focusState; },
    focus() { this.focused++; },
    destroy() { this.destroyed++; },
  };
}

/** The mock of './chat-input' for tests that load chat-view.ts: mountChatInput returns a fake. */
function chatInputMock() {
  const mounted = [];
  return {
    mounted,
    mountChatInput(parent, options) {
      const input = fakeChatInput();
      input.options = options;
      mounted.push(input);
      return input;
    },
  };
}

/** The mock of './note-link-completion' for tests that load chat-view.ts (it touches CodeMirror): pairing always reads as on. */
const noteLinkCompletionMock = { readAutoPairBrackets: () => () => true };

module.exports = { fakeChatInput, chatInputMock, noteLinkCompletionMock };
