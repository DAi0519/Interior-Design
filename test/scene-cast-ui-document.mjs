/**
 * [INPUT]: 依赖添加人物/宠物与批量跑图页面的静态 HTML
 * [OUTPUT]: 提供支持表单事件、选择器、模板克隆、共享参数栏及出图参数挂载的内存文档
 * [POS]: test 的场景合成页面替身，供真实控制器和共享成片卡片离线运行
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

// --- 模拟表单 DOM，实际控制器处理上传、提交和任务恢复。 ---
export function readSceneCastTestDocument(html) {
  const voidTags = new Set(["meta", "link", "input", "img", "br"]);
  const document = { createElement: tag => new Element(tag) };
  const asDataKey = name => name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
  class Element {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.attributes = new Map();
      this.listeners = new Map();
      this.children = [];
      this.dataset = {};
      this.hidden = this.open = this.disabled = this.checked = false;
      this.ownerDocument = document;
      const classes = () => new Set(this.className.split(/\s+/).filter(Boolean));
      this.classList = {
        contains: name => classes().has(name),
        add: (...names) => names.forEach(name => this.classList.toggle(name, true)),
        remove: name => this.classList.toggle(name, false),
        toggle: (name, enabled = !classes().has(name)) => {
          const values = classes();
          values[enabled ? "add" : "delete"](name);
          this.className = [...values].join(" ");
          return enabled;
        },
      };
    }
    get textContent() { return (this.text || "") + this.children.map(child => child.textContent).join(""); }
    set textContent(value) { this.text = value; this.replaceChildren(); }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children.at(-1) || null; }
    get nextElementSibling() {
      const siblings = this.parentElement?.children;
      return siblings?.[siblings.indexOf(this) + 1] ?? null;
    }
    get nextSibling() { return this.nextElementSibling; }
    get className() { return this.getAttribute("class") || ""; }
    set className(value) { this.setAttribute("class", value); }
    get id() { return this.getAttribute("id") || ""; }
    set id(value) { this.setAttribute("id", value); }
    get options() { return this.children; }
    get selectedOptions() {
      const option = this.options.find(item => item.selected) || this.options[0];
      return option ? [option] : [];
    }
    get value() {
      if (this.tagName === "SELECT") return this.selectedOptions[0]?.value ?? "";
      if (this.tagName === "OPTION") return this.formValue ?? this.textContent.trim();
      return this.formValue ?? "";
    }
    set value(value) {
      if (this.tagName === "SELECT") for (const option of this.options) option.selected = option.value === String(value);
      else this.formValue = String(value);
    }
    get src() { return this.getAttribute("src"); }
    set src(value) { this.setAttribute("src", value); }
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
      if (name.startsWith("data-")) this.dataset[asDataKey(name.slice(5))] = String(value);
    }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    hasAttribute(name) { return this.attributes.has(name); }
    removeAttribute(name) {
      this.attributes.delete(name);
      if (name.startsWith("data-")) delete this.dataset[asDataKey(name.slice(5))];
    }
    toggleAttribute(name, active) { if (active) this.setAttribute(name, ""); else this.removeAttribute(name); }
    append(...children) {
      for (const child of children) {
        if (typeof child === "string") this.text = (this.text || "") + child;
        else this.insertBefore(child, null);
      }
    }
    prepend(child) { this.insertBefore(child, this.firstElementChild); }
    insertBefore(child, before) {
      if (child === before) return;
      child.remove();
      const index = before === null ? this.children.length : this.children.indexOf(before);
      if (index < 0) throw new Error("插入点不属于当前父节点");
      this.children.splice(index, 0, child);
      child.parentElement = this;
    }
    replaceChildren(...children) {
      for (const child of this.children) child.parentElement = null;
      this.children = [];
      this.append(...children);
    }
    after(node) {
      const parent = this.parentElement;
      if (!parent) return;
      node.remove();
      parent.children.splice(parent.children.indexOf(this) + 1, 0, node);
      node.parentElement = parent;
    }
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
      this.parentElement = null;
    }
    matches(selectors) {
      return selectors.split(",").some(selector => {
        const [, part, attr, value] = selector.trim().match(/^([\w.#-]*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/) || [];
        if (part === undefined) return false;
        const actual = attr ? this.getAttribute(attr) : null;
        if (attr && (actual === null || (value !== undefined && actual !== value))) return false;
        if (part.startsWith("#")) return this.id === part.slice(1);
        if (part.startsWith(".")) return this.getAttribute("class")?.split(/\s+/).includes(part.slice(1));
        return !part || this.tagName === part.toUpperCase();
      });
    }
    querySelectorAll(selector) {
      return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    closest(selector) {
      if (this.matches(selector)) return this;
      return this.parentElement?.closest(selector) || null;
    }
    cloneNode(deep) {
      const clone = new Element(this.tagName);
      for (const [name, value] of this.attributes) clone.setAttribute(name, value);
      Object.assign(clone, { text: this.text, hidden: this.hidden, formValue: this.formValue });
      if (deep) clone.append(...this.children.map(child => child.cloneNode(true)));
      return clone;
    }
    addEventListener(name, listener) { this.listeners.set(name, [...(this.listeners.get(name) || []), listener]); }
    fire(name) {
      const event = { target: this, preventDefault() {} };
      for (let node = this; node; node = node.parentElement) {
        for (const listener of node.listeners.get(name) || []) listener(event);
      }
    }
    focus() {}
  }
  const root = new Element("document"), stack = [root];
  for (const [token] of html.matchAll(/<!--[\s\S]*?-->|<![^>]*>|<\/?[\w-]+\b[^>]*>|[^<]+/g)) {
    const parent = stack.at(-1);
    if (token.startsWith("<!")) continue;
    if (token.startsWith("</")) { stack.pop(); continue; }
    const opening = token.match(/^<([\w-]+)\b([^>]*)>/);
    if (!opening) { parent.text = (parent.text || "") + token; continue; }
    const [, tag, attributes] = opening;
    const element = new Element(tag);
    for (const [, name, value = ""] of attributes.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) {
      element.setAttribute(name, value);
      if (["id", "value"].includes(name)) element[name] = value;
      else if (["hidden", "disabled", "open", "checked", "selected"].includes(name)) element[name] = true;
    }
    parent.append(element);
    if (tag === "template") element.content = new Element("fragment");
    if (!voidTags.has(tag) && !token.endsWith("/>")) stack.push(element.content || element);
  }
  document.querySelectorAll = selector => root.querySelectorAll(selector);
  document.querySelector = selector => root.querySelector(selector);
  document.body = document.querySelector("body");
  return document;
}
