/**
 * [INPUT]: 依赖共享表单交互及内存 DOM 的按钮、事件和焦点
 * [OUTPUT]: 验证单选键盘、多选状态、稳定节点和条件字段的草稿保留
 * [POS]: test 的通用表单交互回归
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import { bindChoiceGrid, bindConditionalField } from "../public/design-system/form-controls.js";
import { FixtureElement } from "./choice-element-fixture.mjs";

function createDocument() {
  return { activeElement: null, createElement(tag) { return new FixtureElement(tag, this); } };
}

test("单选网格沿方向键跳过不可选项，重绘时保留焦点与按钮节点", () => {
  const doc = createDocument();
  const root = doc.createElement("div");
  const options = [{ value: "one", label: "客厅" }, { value: "two", label: "书房", disabled: true },
    { value: "three", label: "其他" }];
  const calls = [];
  const grid = bindChoiceGrid(root, {
    onSelect(value) { calls.push(value); grid.render(options, [value]); },
  });
  grid.render(options);
  const original = [...root.children];
  assert.equal(root.attributes.get("role"), "radiogroup");
  assert.deepEqual(original.map(button => button.tabIndex), [0, -1, -1]);
  original[0].focus();
  const event = root.emit("keydown", { key: "ArrowRight", target: original[0] });
  assert.equal(event.prevented, true);
  assert.deepEqual(calls, ["three"]);
  assert.equal(doc.activeElement, original[2]);
  assert.equal(root.children[2], original[2]);
  assert.deepEqual(root.children.map(button => button.attributes.get("aria-checked")), ["false", "false", "true"]);
  assert.deepEqual(root.children.map(button => button.tabIndex), [-1, -1, 0]);
  grid.render([options[2], options[0]], ["three"]);
  assert.equal(root.children[0], original[2]);
  assert.equal(doc.activeElement, original[2]);
});

test("多选保留原生按钮激活，条件必填随可见状态变更并保留文本", () => {
  const doc = createDocument();
  const container = doc.createElement("div");
  const field = doc.createElement("label");
  const detail = doc.createElement("input");
  detail.value = "壁炉";
  const show = bindConditionalField(field, detail, { required: true });
  const options = [{ value: "desk", label: "书桌" }, { value: "other", label: "其他" }];
  let values = ["desk"];
  const grid = bindChoiceGrid(container, {
    multiple: true,
    onSelect(value) {
      values = values.includes(value) ? values.filter(item => item !== value) : [...values, value];
      grid.render(options, values);
      show(values.includes("other"));
    },
  });
  grid.render(options, values);
  show(false);
  assert.equal(field.hidden, true);
  assert.equal(detail.required, false);
  const other = container.children[1];
  assert.equal(other.attributes.get("role"), "checkbox");
  other.click();
  assert.equal(field.hidden, false);
  assert.equal(detail.required, true);
  assert.equal(container.children[0].attributes.get("aria-checked"), "true");
  assert.equal(other.attributes.get("aria-checked"), "true");
  other.click();
  assert.equal(field.hidden, true);
  assert.equal(detail.required, false);
  assert.equal(detail.value, "壁炉");
  assert.equal(doc.activeElement, other);
});
