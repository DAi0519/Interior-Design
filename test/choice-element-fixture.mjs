/**
 * [INPUT]: 依赖用例提供的内存文档及原生 Popover 能力开关
 * [OUTPUT]: 提供 FixtureElement，模拟选择菜单使用的节点、事件、焦点和定位
 * [POS]: test 的共享选择控件 DOM 替身，由模型多选与参数单选测试使用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export class FixtureElement {
  constructor(tag, ownerDocument) {
    this.tagName = tag;
    this.ownerDocument = ownerDocument;
    this.attributes = new Map();
    this.children = [];
    this.dataset = {};
    this.style = {};
    this.listeners = new Map();
    this.className = "";
    this.value = "";
    this.textContent = "";
    this.hidden = false;
    this.disabled = false;
    this.rect = { left: 100, top: 340, right: 360, bottom: 378, width: 260, height: 38 };
    const classes = () => new Set(this.className.split(/\s+/).filter(Boolean));
    this.classList = {
      add: (name) => { const values = classes(); values.add(name); this.className = [...values].join(" "); },
      remove: (name) => { const values = classes(); values.delete(name); this.className = [...values].join(" "); },
      toggle: (name, enabled) => { this.classList[enabled ? "add" : "remove"](name); },
      contains: (name) => classes().has(name),
    };
    if (ownerDocument.nativePopover) {
      this.showPopover = () => { this.popoverOpen = true; this.emit("toggle", { newState: "open" }); };
      this.hidePopover = () => { this.popoverOpen = false; this.emit("toggle", { newState: "closed" }); };
    }
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  addEventListener(name, callback) {
    if (!this.listeners.has(name)) this.listeners.set(name, []);
    this.listeners.get(name).push(callback);
  }
  removeEventListener(name, callback) {
    this.listeners.set(name, (this.listeners.get(name) || []).filter(listener => listener !== callback));
  }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child => child !== this);
    this.parentNode = null;
  }
  emit(name, properties = {}) {
    const event = { type: name, target: this, preventDefault() { this.prevented = true; },
      stopPropagation() { this.stopped = true; }, stopImmediatePropagation() { this.stopped = true; }, ...properties };
    for (const callback of this.listeners.get(name) || []) callback(event);
    return event;
  }
  append(...children) {
    for (const child of children) {
      if (child.parentNode) child.parentNode.children = child.parentNode.children.filter((entry) => entry !== child);
      child.parentNode = this;
      this.children.push(child);
    }
  }
  replaceChildren(...children) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this.append(...children);
  }
  contains(node) { return this === node || this.children.some((child) => child.contains(node)); }
  closest(selector) {
    for (let node = this; node; node = node.parentNode) {
      if (selector.split(",").some((part) => {
        const tag = part.trim().match(/^[a-z][\w-]*/i)?.[0];
        const className = part.trim().match(/^\.([\w-]+)$/)?.[1];
        const attributes = [...part.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)];
        return (!tag || tag === node.tagName)
          && (!className || node.classList.contains(className))
          && attributes.every(([, key, value]) => node.attributes.has(key)
            && (value === undefined || node.attributes.get(key) === value));
      })) return node;
    }
    return null;
  }
  getBoundingClientRect() { return this.rect; }
  focus(options) { this.ownerDocument.activeElement = this; this.focusOptions = options; }
  click() {
    if (this.disabled) return;
    this.focus({ preventScroll: true });
    this.emit("click", { detail: 0 });
  }
}
