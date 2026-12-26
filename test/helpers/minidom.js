/**
 * A very small DOM implementation, just enough to exercise the browser UI
 * modules from Node so the render path is covered by tests.
 */

class ClassList {
  constructor(node) { this.node = node; }
  _list() { return this.node.className.split(/\s+/).filter(Boolean); }
  _set(list) { this.node.className = [...new Set(list)].join(' '); }
  add(...names) { this._set([...this._list(), ...names.flat().filter(Boolean)]); }
  remove(...names) { this._set(this._list().filter((c) => !names.includes(c))); }
  toggle(name, force) {
    const has = this.contains(name);
    const next = force === undefined ? !has : !!force;
    if (next) this.add(name); else this.remove(name);
    return next;
  }
  contains(name) { return this._list().includes(name); }
}

class TextNode {
  constructor(text) {
    this.nodeType = 3;
    this.textContent = String(text);
    this.parentNode = null;
  }
  remove() { this.parentNode?.removeChild(this); }
}

class Element {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.className = '';
    this.dataset = {};
    this.style = {};
    this.attributes = {};
    this.childNodes = [];
    this.parentNode = null;
    this.listeners = new Map();
    this.classList = new ClassList(this);
    this._innerHTML = '';
    this.value = '';
    this.disabled = false;
    this.tabIndex = -1;
    this.scrollTop = 0;
    this.scrollHeight = 0;
  }

  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get childElementCount() { return this.children.length; }
  get firstChild() { return this.childNodes[0] ?? null; }
  get textContent() {
    if (this.childNodes.length === 0) return this._text ?? '';
    return this.childNodes.map((n) => n.textContent).join('');
  }
  set textContent(v) { this.childNodes = []; this._text = String(v); }

  get innerHTML() { return this._innerHTML; }
  set innerHTML(v) { this._innerHTML = String(v); }

  append(...nodes) {
    for (const n of nodes.flat()) {
      if (n == null || n === false) continue;
      const node = typeof n === 'string' ? new TextNode(n) : n;
      node.parentNode = this;
      this.childNodes.push(node);
    }
  }
  removeChild(node) {
    const i = this.childNodes.indexOf(node);
    if (i >= 0) { this.childNodes.splice(i, 1); node.parentNode = null; }
    return node;
  }
  remove() { this.parentNode?.removeChild(this); }

  setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'class') this.className = String(v); if (k === 'disabled') this.disabled = true; }
  getAttribute(k) { return this.attributes[k] ?? null; }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(type, list.filter((f) => f !== fn));
  }
  dispatch(type, event = {}) {
    for (const fn of this.listeners.get(type) ?? []) fn({ target: this, preventDefault() {}, ...event });
  }
  click() { this.dispatch('click'); }
  focus() {}
  childrenMatching(pred, out = []) {
    for (const child of this.children) {
      if (pred(child)) out.push(child);
      child.childrenMatching(pred, out);
    }
    return out;
  }
  querySelectorAll(selector) {
    return this.childrenMatching((el) => matches(el, selector));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}

function matches(el, selector) {
  return selector.split(',').some((part) => matchChain(el, part.trim()));
}

/** Match a compound selector, including descendant combinators. */
function matchChain(el, selector) {
  const parts = selector.split(/\s+/).filter(Boolean);
  if (!parts.length) return false;
  if (!matchSingle(el, parts[parts.length - 1])) return false;
  let node = el.parentNode;
  for (let i = parts.length - 2; i >= 0; i--) {
    while (node && !matchSingle(node, parts[i])) node = node.parentNode;
    if (!node) return false;
    node = node.parentNode;
  }
  return true;
}

/** Match one simple selector: optional tag, id and/or several classes. */
function matchSingle(el, selector) {
  if (!selector) return false;
  if (selector.startsWith('#')) return el.attributes.id === selector.slice(1);
  // "tag.class.class" | ".class.class" | "tag"
  const [head, ...classes] = selector.split('.');
  if (head && el.tagName !== head.toUpperCase()) return false;
  return classes.every((c) => el.classList.contains(c));
}

export function createDocument() {
  const root = new Element('html');
  const body = new Element('body');
  root.append(body);
  const document = {
    documentElement: root,
    body,
    createElement: (tag) => new Element(tag),
    createTextNode: (text) => new TextNode(text),
    querySelector: (sel) => root.querySelector(sel),
    querySelectorAll: (sel) => root.querySelectorAll(sel),
    getElementById: (id) => root.querySelector(`#${id}`),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  return { document, root, body };
}

export function installDom() {
  const { document, root, body } = createDocument();
  globalThis.document = document;
  globalThis.window = globalThis.window ?? {
    addEventListener: () => {},
    matchMedia: () => ({ matches: false }),
  };
  if (!globalThis.localStorage) {
    const store = new Map();
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };
  }
  return { document, root, body };
}

export { Element, TextNode };
