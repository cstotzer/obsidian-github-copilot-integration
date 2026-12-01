// Removes ANSI escape sequences from tool output (chat-transcript design.md,
// Libraries). The pattern is inlined from ansi-regex 6.6.0, which is ESM only
// and would need loader work for one regular expression.
//
// ansi-regex — MIT License, Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (https://sindresorhus.com)
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
// associated documentation files (the "Software"), to deal in the Software without restriction, including
// without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the
// following conditions: The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY
// KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
// PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR
// ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

const ST = String.raw`(?:\u001B\|\u009C)`;
const stringControls = String.raw`\u0018\u001A\u001B\u0080-\u009F`;
const osc = String.raw`(?:\u001B\]|\u009D)[^\u0007${stringControls}]*(?:\u0007|${ST})`;
const controlString = String.raw`(?:\u001B[PX^_k]|[\u0090\u0098\u009E\u009F])[^${stringControls}]*${ST}`;
const linuxPalette = String.raw`\u001B\](?:P[\dA-Fa-f]{7}|R)(?:\u0007|${ST})?`;
const csi = String.raw`(?:\u001B\[|\u009B)[0-?]*[ -/]*[@-~]`;
const escape = String.raw`\u001B(?:[ -/]+[0-~]|[\dA-PR-TZcf-oq-uy=><~|}])`;

const ANSI_PATTERN = new RegExp(`${linuxPalette}|${osc}|${controlString}|${csi}|${escape}`, 'g');

/** The text without ANSI escape sequences (colours, cursor moves, titles). */
export function stripAnsi(text: string): string {
  return text.includes('\u001B') || /[\u0090-\u009F]/.test(text) ? text.replace(ANSI_PATTERN, '') : text;
}
