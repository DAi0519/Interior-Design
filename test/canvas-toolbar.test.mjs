/**
 * [INPUT]: 依赖共用画布工具栏的可移植按钮、工具组以及最小 DOM 替身
 * [OUTPUT]: 验证按钮语义、名称转义、独立状态及同值绘制时的原节点稳定性
 * [POS]: test 的工具栏原子回归
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import {
  canvasToolbarButtonMarkup, canvasToolbarGroupMarkup, createCanvasToolbarGroup, updateCanvasToolbarButton,
} from "../public/design-system/canvas-toolbar.js";

test("工具组组合原生按键，转义名称并保留按钮与切换键的语义", () => {
  const tool = canvasToolbarButtonMarkup({
    label: '画笔 <宽度> "设置"', iconHref: "/icons/workbench.svg#canvas-brush",
    hint: "画笔 · 粗细", pressed: false, disabled: true,
    attributes: { "data-tool": 'point"&', onclick: "run()" },
  });
  const action = canvasToolbarButtonMarkup({ label: "撤销", attributes: { "data-undo": "" } });
  const group = canvasToolbarGroupMarkup("绘制工具", tool + action);
  assert.match(tool, /type="button".*aria-label="画笔 &lt;宽度&gt; &quot;设置&quot;".*aria-pressed="false" disabled/);
  assert.match(tool, /data-tool="point&quot;&amp;"/);
  assert.match(tool, /aria-hidden="true">画笔 · 粗细<\/span>/);
  assert.doesNotMatch(tool, /onclick/);
  assert.doesNotMatch(action, /aria-pressed/);
  assert.match(group, /^<div class="canvas-toolbar-group" role="group" aria-label="绘制工具">/);
});

test("相同画布状态保持原按钮，选项、显隐与展开分别更新", () => {
  const attributes = new Map([["aria-controls", "brush-options"]]);
  const caption = { textContent: "" };
  let attributeWrites = 0;
  let disabledWrites = 0;
  let disabled = false;
  const button = {
    className: "canvas-toolbar-button",
    getAttribute: name => attributes.get(name),
    setAttribute(name, value) { attributeWrites += 1; attributes.set(name, value); },
    querySelector(selector) { return selector === ".canvas-toolbar-label" ? caption : null; },
    get disabled() { return disabled; },
    set disabled(value) { disabledWrites += 1; disabled = value; },
  };
  const state = { label: "画笔", hint: "画笔 · 蓝色", pressed: true, expanded: false, disabled: true, hidden: false };
  updateCanvasToolbarButton(button, state);
  updateCanvasToolbarButton(button, state);
  assert.equal(attributeWrites, 3);
  assert.equal(disabledWrites, 1);
  assert.equal(caption.textContent, "画笔 · 蓝色");
  assert.equal(attributes.get("aria-controls"), "brush-options");
  updateCanvasToolbarButton(button, { hidden: true, expanded: true });
  assert.equal(button.hidden, true);
  assert.equal(attributes.get("aria-pressed"), "true");
  assert.equal(attributes.get("aria-expanded"), "true");
  const groupAttributes = new Map();
  const group = createCanvasToolbarGroup({
    createElement: tagName => ({ tagName, setAttribute: (name, value) => groupAttributes.set(name, value) }),
  }, "标注");
  assert.equal(group.className, "canvas-toolbar-group");
  assert.equal(groupAttributes.get("aria-label"), "标注");
});
