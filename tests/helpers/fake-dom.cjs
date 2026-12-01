// A minimal fake of the DOM elements Obsidian extends (createDiv, createEl,
// setText, addClass, …), enough for renderer and chat view tests without a
// browser. Elements form a tree; `find`/`findAll` search it by class or text.

class FakeElement {
  constructor(tag = 'div', options = {}) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentElement = null;
    this.classes = new Set();
    this.attributes = {};
    this.listeners = {};
    this.style = {};
    this.cssProps = {};
    this.ownText = '';
    this.disabled = false;
    this.value = '';
    this.scrollTop = 0;
    this.scrollHeight = 0;
    this.clientHeight = 0;
    this.icon = null;
    applyOptions(this, options);
  }

  get textContent() {
    return this.ownText + this.children.map((c) => c.textContent).join('');
  }

  set textContent(value) {
    this.children = [];
    this.ownText = value == null ? '' : String(value);
  }

  get className() { return [...this.classes].join(' '); }
  get isConnected() { return true; }
  get firstChild() { return this.children[0] ?? null; }
  get nextSibling() {
    if (!this.parentElement) return null;
    const list = this.parentElement.children;
    return list[list.indexOf(this) + 1] ?? null;
  }

  createEl(tag, options = {}, callback) {
    const el = new FakeElement(tag, typeof options === 'string' ? { cls: options } : options);
    this.appendChild(el);
    if (callback) callback(el);
    return el;
  }
  createDiv(options = {}) { return this.createEl('div', options); }
  createSpan(options = {}) { return this.createEl('span', options); }

  appendChild(el) {
    if (el.parentElement) el.parentElement.removeChild(el);
    el.parentElement = this;
    this.children.push(el);
    return el;
  }
  insertBefore(el, ref) {
    if (!ref) return this.appendChild(el);
    if (el.parentElement) el.parentElement.removeChild(el);
    el.parentElement = this;
    this.children.splice(this.children.indexOf(ref), 0, el);
    return el;
  }
  removeChild(el) {
    const i = this.children.indexOf(el);
    if (i >= 0) this.children.splice(i, 1);
    el.parentElement = null;
    return el;
  }
  remove() { if (this.parentElement) this.parentElement.removeChild(this); }
  replaceWith(el) {
    const parent = this.parentElement;
    if (!parent) return;
    parent.insertBefore(el, this);
    parent.removeChild(this);
  }
  empty() { this.children = []; this.ownText = ''; }
  setText(text) { this.textContent = text; }
  addClass(...cls) { for (const c of cls) this.classes.add(c); }
  removeClass(...cls) { for (const c of cls) this.classes.delete(c); }
  toggleClass(cls, on) { if (on) this.classes.add(cls); else this.classes.delete(cls); }
  hasClass(cls) { return this.classes.has(cls); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  setAttr(name, value) { this.setAttribute(name, value); }
  setCssProps(props) { Object.assign(this.cssProps, props); }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn); }
  dispatch(type, event = {}) {
    for (const fn of this.listeners[type] ?? []) fn({ preventDefault() {}, stopPropagation() {}, ...event });
  }
  click() { this.dispatch('click'); }
  /** Records the element as focused (FakeElement.focused); no blur events. */
  focus() { FakeElement.focused = this; }

  /** Every element below (and including) this one, depth first. */
  all() { return [this, ...this.children.flatMap((c) => c.all())]; }
  findAll(cls) { return this.all().filter((el) => el.classes.has(cls)); }
  find(cls) { return this.findAll(cls)[0] ?? null; }
  findText(text) { return this.all().filter((el) => el.ownText.includes(text)); }
}

function applyOptions(el, options) {
  if (!options) return;
  const cls = options.cls;
  if (Array.isArray(cls)) cls.forEach((c) => c.split(' ').filter(Boolean).forEach((x) => el.classes.add(x)));
  else if (cls) cls.split(' ').filter(Boolean).forEach((x) => el.classes.add(x));
  if (options.text !== undefined) el.ownText = String(options.text);
  if (options.attr) for (const [k, v] of Object.entries(options.attr)) el.attributes[k] = String(v);
  if (options.title) el.attributes.title = options.title;
}

/** `setIcon` stand-in: records the icon name on the element. */
function setIcon(el, icon) { el.icon = icon; }

/** A div outside any tree, like Obsidian's global `createDiv`. */
const createDiv = (options) => new FakeElement('div', options);

FakeElement.focused = null;

module.exports = { FakeElement, setIcon, createDiv };
