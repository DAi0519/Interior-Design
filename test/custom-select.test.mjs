/**
 * [INPUT]: 依赖 node:test/assert、node:fs/promises、原生适配器兼容入口及 design-system 的下拉源文件
 * [OUTPUT]: 验证指针、焦点、标签、选项、原生重置及完整标签，检查现有页面仍加载共享样式
 * [POS]: test 的跨浏览器自定义下拉竞态与搜索单选原生适配回归测试，不启动浏览器或真实请求
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { enhanceSearchableSelect, stabilizePointerFocus } from "../public/custom-select.js";

function searchableSelectFixture({ labels = [], trigger, form } = {}) {
  const listeners = new Map();
  const classes = new Set();
  let observerCallback;
  let observed;
  let binding;
  const renders = [];
  const disabled = [];
  const root = { hidden: false, querySelector: () => trigger, remove() {} };
  const picker = {
    render(catalog, keys) { renders.push({ catalog, keys }); },
    setDisabled(value) { disabled.push(value); },
    destroy() {},
  };
  const select = {
    classList: { contains: (name) => classes.has(name) },
    dataset: { placeholder: "请选择平台风格", searchPlaceholder: "搜索风格名称" },
    form,
    labels,
    disabled: false,
    hidden: false,
    options: [
      { value: "", textContent: "请选择平台风格" },
      { value: "modern", textContent: "现代简约" },
      { value: "minimal", textContent: "极简主义", disabled: true },
    ],
    value: "",
    ownerDocument: {
      createElement: () => root,
      defaultView: {
        MutationObserver: class {
          constructor(callback) { observerCallback = callback; }
          observe(target, options) { observed = { target, options }; }
          disconnect() {}
        },
      },
    },
    getAttribute: (name) => name === "aria-label" ? "平台风格" : null,
    insertAdjacentElement(position, element) { assert.equal(position, "afterend"); assert.equal(element, root); },
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); },
    dispatchEvent(event) { this.changeEvents.push(event); listeners.get(event.type)?.(event); },
    changeEvents: [],
  };
  const controller = enhanceSearchableSelect(select, (options) => { binding = options; return picker; });
  return { binding, classes, controller, disabled, observed, renders, root, select,
    mutate: () => observerCallback() };
}

test("搜索风格仅单选，空值显示占位且选择同步原生 change", () => {
  const ui = searchableSelectFixture();
  assert.equal(ui.binding.multiple, false);
  assert.equal(ui.binding.label, "平台风格");
  assert.equal(ui.binding.placeholder, "请选择平台风格");
  assert.equal(ui.binding.searchPlaceholder, "搜索风格名称");
  assert.deepEqual(ui.renders.at(-1).keys, []);
  assert.deepEqual(ui.renders.at(-1).catalog.map((option) => option.key), ["modern", "minimal"]);
  assert.equal(ui.binding.presentOption(ui.renders.at(-1).catalog[1]).selectable, false);

  ui.binding.onChange(["modern"]);
  assert.equal(ui.select.value, "modern");
  assert.deepEqual(ui.renders.at(-1).keys, ["modern"]);
  assert.equal(ui.select.changeEvents.length, 1);
  assert.equal(ui.select.changeEvents[0].bubbles, true);
  ui.binding.onChange(["minimal"]);
  ui.binding.onChange([""]);
  ui.binding.onChange(["missing"]);
  assert.equal(ui.select.value, "modern");
  assert.equal(ui.select.changeEvents.length, 1);
});

test("原生选项将收起短名和菜单全名分别传给共享组件", () => {
  const ui = searchableSelectFixture();
  ui.select.options = [{ value: "auto", textContent: "跟随原图 · 智能适配", dataset: { compactLabel: "跟随原图" } }];
  ui.select.value = "auto";
  ui.mutate();
  const { catalog, keys } = ui.renders.at(-1);
  assert.deepEqual(keys, ["auto"]);
  assert.deepEqual(ui.binding.presentOption(catalog[0]), {
    label: "跟随原图 · 智能适配", compactLabel: "跟随原图", selectable: true,
  });
});

test("关联标签点击同款按钮并阻止原生弹层，交互元素、禁用和销毁保留各自语义", () => {
  function label() {
    let listener;
    return {
      addEventListener(type, callback) { assert.equal(type, "click"); listener = callback; },
      removeEventListener(type, callback) { assert.equal(type, "click"); assert.equal(callback, listener); listener = null; },
      click(interactive = false, options = {}) {
        let prevented = false;
        listener?.({ target: { closest: () => interactive }, preventDefault() { prevented = true; }, ...options });
        return prevented;
      },
    };
  }
  const explicit = label(), implicit = label();
  let opened = 0;
  const ui = searchableSelectFixture({ labels: [explicit, implicit], trigger: { click() { opened += 1; }, removeAttribute() {} } });
  assert.equal(explicit.click(), true);
  assert.equal(implicit.click(), true);
  assert.equal(implicit.click(true), false);
  assert.equal(implicit.click(false, { defaultPrevented: true }), false);
  assert.equal(implicit.click(false, { ctrlKey: true }), true);
  assert.equal(opened, 2);
  ui.select.disabled = true;
  assert.equal(explicit.click(), true);
  assert.equal(opened, 2);
  ui.select.disabled = false;
  ui.select.hidden = true;
  ui.mutate();
  assert.equal(implicit.click(), true);
  assert.equal(opened, 2);
  ui.controller.destroy();
  assert.equal(explicit.click(), false);
  assert.equal(implicit.click(), false);
});

test("原生选项动态替换、禁用与隐藏同步，外部恢复仍由 change 驱动", () => {
  const ui = searchableSelectFixture();
  assert.equal(ui.observed.target, ui.select);
  assert.deepEqual(ui.observed.options, { attributes: true, childList: true, subtree: true });
  ui.select.options = [
    { value: "", textContent: "请选择平台风格" },
    { value: "warm", textContent: "温暖自然" },
    { value: "hidden", textContent: "已下架", hidden: true },
    { value: "grouped", textContent: "禁用分组", parentElement: { disabled: true } },
  ];
  ui.select.value = "warm";
  ui.mutate();
  assert.deepEqual(ui.renders.at(-1).catalog.map((option) => option.key), ["warm", "grouped"]);
  assert.deepEqual(ui.renders.at(-1).keys, ["warm"]);
  ui.binding.onChange(["grouped"]);
  assert.equal(ui.select.changeEvents.length, 0);

  ui.select.disabled = true;
  ui.mutate();
  assert.equal(ui.disabled.at(-1), true);
  ui.binding.onChange(["warm"]);
  assert.equal(ui.select.changeEvents.length, 0);
  ui.select.disabled = false;
  ui.select.value = "";
  ui.select.dispatchEvent(new Event("change"));
  assert.equal(ui.disabled.at(-1), false);
  assert.deepEqual(ui.renders.at(-1).keys, []);
  ui.classes.add("hidden");
  ui.mutate();
  assert.equal(ui.root.hidden, true);
  assert.equal(ui.disabled.at(-1), true);
  ui.classes.delete("hidden");
  ui.select.hidden = true;
  ui.mutate();
  assert.equal(ui.root.hidden, true);
});

test("原生表单 reset 完成后回显初始值，销毁时取消同步", async () => {
  const form = new EventTarget();
  const ui = searchableSelectFixture({ form });
  ui.binding.onChange(["modern"]);
  assert.deepEqual(ui.renders.at(-1).keys, ["modern"]);

  form.dispatchEvent(new Event("reset"));
  await Promise.resolve();
  ui.select.value = "";
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(ui.renders.at(-1).keys, []);
  assert.equal(ui.select.changeEvents.length, 1);

  const renderCount = ui.renders.length;
  form.dispatchEvent(new Event("reset"));
  ui.controller.destroy();
  form.dispatchEvent(new Event("reset"));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(ui.renders.length, renderCount);
});

test("主指针按下时在 click 前固定目标选项焦点", () => {
  let prevented = 0;
  let focusOptions = null;
  const stabilized = stabilizePointerFocus(
    {
      button: 0,
      isPrimary: true,
      pointerType: "mouse",
      preventDefault() {
        prevented += 1;
      },
    },
    {
      focus(options) {
        focusOptions = options;
      },
    },
  );

  assert.equal(stabilized, true);
  assert.equal(prevented, 1);
  assert.deepEqual(focusOptions, { preventScroll: true });
});

test("触笔、触摸、右键和 macOS Ctrl 点击不会抢占下拉选项焦点", () => {
  let touched = false;
  for (const input of [{ pointerType: "mouse", button: 2 }, { pointerType: "mouse", ctrlKey: true },
    { pointerType: "touch" }, { pointerType: "pen" }]) {
    const stabilized = stabilizePointerFocus({
      button: 0,
      isPrimary: true,
      ...input,
      preventDefault() {
        touched = true;
      },
    }, {
      focus() {
        touched = true;
      },
    });
    assert.equal(stabilized, false);
  }
  assert.equal(touched, false);
});

test("下拉统一加载组件视觉真源并保持完整标签与单行省略", async () => {
  const [entry, compat, css, fields] = await Promise.all([
    readFile(new URL("../public/custom-select.css", import.meta.url), "utf8"),
    readFile(new URL("../public/choice-select.css", import.meta.url), "utf8"),
    readFile(new URL("../public/design-system/choice-select.css", import.meta.url), "utf8"),
    readFile(new URL("../public/design-system/form-controls.css", import.meta.url), "utf8"),
  ]);
  assert.match(entry, /@import url\("\.\/choice-select\.css\?v=9"\)/);
  assert.match(compat, /@import url\("\.\/design-system\/choice-select\.css"\)/);
  assert.match(css, /@import url\("\.\/form-controls\.css"\)/);
  assert.match(fields, /@import url\("\.\/pressable\.css"\)/);
  assert.match(css, /select\.custom-select-native\s*\{\s*display:\s*none;/);
  assert.doesNotMatch(css, /max-width:\s*55%/);
  assert.match(css, /text-overflow: ellipsis/);
  assert.match(css, /\.model-picker-option.selected\s*\{[^}]*background: var\(--select-selected-bg\)[^}]*color: var\(--select-selected-ink\)/s);
  assert.match(css, /--select-menu-bg: var\(--panel\)/);
  const selected = css.match(/\.model-picker-option\.selected\s*\{([^}]+)\}/)?.[1] || "";
  assert.doesNotMatch(selected, /(?:box-shadow|outline|border)\s*:/);
  assert.match(css, /--select-selected-bg: var\(--brand-key-selected-bg\)/);
  assert.match(css, /--select-selected-ink: var\(--brand-key-selected-ink\)/);
  assert.match(css, /\.model-picker-trigger\[aria-expanded="true"\]:focus-visible,\s*:is\([^)]*\.model-picker-option[^)]*\):focus-visible:where\(:not\(\.selected\)\),\s*\.model-picker-search\.form-input:focus-visible\s*\{[^}]*background:/s);
  assert.match(css, /\.model-picker-trigger\[aria-expanded="false"\]:focus-visible\s*\{\s*outline: none !important;\s*\}/);
  assert.match(css, /\.model-picker-trigger\[aria-expanded="false"\]:focus-visible \.model-picker-chevron\s*\{[^}]*stroke-width: 2\.25;/);
  const selectedFocus = css.match(/\.model-picker-option\.selected:focus-visible\s*\{([^}]+)\}/)?.[1] || "";
  assert.match(selectedFocus, /outline: none/);
  assert.doesNotMatch(selectedFocus, /background/);
  assert.doesNotMatch(css, /\.model-picker-option\.selected[^\s,{]*::(?:before|after)/);
  assert.match(css, /\.model-picker-option\.selected:focus-visible \.model-picker-option-check\s*\{[^}]*color: currentColor/s);
  assert.match(css, /\.model-picker-option\.selected:focus-visible \.model-picker-option-check svg\s*\{[^}]*stroke-width: 2\.6/s);
  assert.doesNotMatch(css, /text-decoration(?:-line)?:[^;]*underline/);
});

test("普通单选也委托共享组件，不再持有独立菜单渲染", async () => {
  const script = await readFile(new URL("../public/design-system/native-select.js", import.meta.url), "utf8");
  assert.match(script, /placement: select.dataset.dropdownPlacement/);
  assert.match(script, /searchable = select\.dataset\.searchable === "true"/);
  assert.doesNotMatch(script, /createElement\("button"\)|function open\(/);
});
