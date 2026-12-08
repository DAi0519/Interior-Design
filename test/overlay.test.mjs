/**
 * [INPUT]: 依赖 node:test、共享浮层退出与归焦助手、内存事件目标
 * [OUTPUT]: 验证遮罩退出、门禁、Tab 焦点循环、原生取消和外部焦点保护
 * [POS]: test 的设计系统浮层交互回归
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import { bindModalKeyboard, bindOverlayDismiss, restoreOverlayFocus } from "../public/design-system/overlay.js";

function surface() {
  const overlay = new EventTarget();
  overlay.getBoundingClientRect = () => ({ left: 10, right: 100, top: 10, bottom: 100 });
  const emit = (type, props) => {
    const event = Object.assign(new Event(type, { cancelable: true }), { button: 0, clientX: 1, clientY: 1 }, props);
    overlay.dispatchEvent(event);
    return event;
  };
  return { overlay, emit };
}

test("浮层只在遮罩按下且点击时关闭，忽略从内容区拖出、取消和右键", () => {
  const { overlay, emit } = surface();
  let dismissed = 0;
  const release = bindOverlayDismiss(overlay, { dismiss: () => { dismissed += 1; } });
  emit("click");
  emit("pointerdown", { clientX: 40, clientY: 50 });
  emit("click");
  emit("pointerdown", { button: 2 });
  emit("click");
  emit("pointerdown", { ctrlKey: true });
  emit("click");
  emit("pointerdown");
  emit("pointercancel");
  emit("click");
  assert.equal(dismissed, 0);
  emit("pointerdown");
  emit("click");
  assert.equal(dismissed, 1);
  release();
  emit("pointerdown");
  emit("click");
  assert.equal(dismissed, 1);
});

test("原生取消尊重忙碌及嵌套门禁，自定义取消仅在允许时执行", () => {
  const { overlay, emit } = surface();
  let busy = false, menuOpen = true, dismissals = 0;
  const options = { dismiss: () => { dismissals += 1; }, canDismiss: reason => !busy && !(reason === "backdrop" && menuOpen) };
  const release = bindOverlayDismiss(overlay, options);
  emit("pointerdown");
  menuOpen = false;
  emit("click");
  assert.equal(dismissals, 0);
  busy = true;
  assert.equal(emit("cancel").defaultPrevented, true);
  busy = false;
  assert.equal(emit("cancel").defaultPrevented, false);
  assert.equal(dismissals, 0);
  release();
  bindOverlayDismiss(overlay, { ...options, manualCancel: true });
  assert.equal(emit("cancel").defaultPrevented, true);
  assert.equal(dismissals, 1);
});

test("关闭后恢复可见入口，保留已经转移到外部的焦点", () => {
  const body = {}, unrelated = {}, inside = {};
  const ownerDocument = { body, activeElement: body };
  const overlay = { ownerDocument, contains: node => node === inside };
  const calls = [];
  const preferred = { isConnected: true, hidden: true };
  const fallback = { isConnected: true, focus: options => calls.push(options) };
  const options = { overlay, previous: preferred };
  restoreOverlayFocus([preferred, fallback], options);
  ownerDocument.activeElement = unrelated;
  restoreOverlayFocus([fallback], options);
  assert.deepEqual(calls, [{ preventScroll: true }]);
  ownerDocument.activeElement = inside;
  restoreOverlayFocus([fallback], options);
  assert.deepEqual(calls, [{ preventScroll: true }, { preventScroll: true }]);
});

test("非原生弹层的键盘循环跳过禁用项，允许内层先处理 Escape", () => {
  const doc = new EventTarget();
  const item = ({ disabled = false } = {}) => ({
    tabIndex: 0, matches: () => disabled, closest: () => null, getClientRects: () => [{}],
    focus() { doc.activeElement = this; },
  });
  const first = item(), last = item();
  const panel = { ...item(), ownerDocument: doc, querySelectorAll: () => [first, item({ disabled: true }), last] };
  let active = true, closes = 0;
  const release = bindModalKeyboard(panel, { isActive: () => active, dismiss: () => { closes++; } });
  function press(key, properties) {
    const event = Object.assign(new Event("keydown", { cancelable: true }), { key, ...properties });
    doc.dispatchEvent(event);
    return event;
  }
  last.focus();
  assert.equal(press("Tab").defaultPrevented, true);
  assert.equal(doc.activeElement, first);
  assert.equal(press("Tab").defaultPrevented, false);
  assert.equal(press("Tab", { shiftKey: true }).defaultPrevented, true);
  assert.equal(doc.activeElement, last);
  press("Escape", { isComposing: true });
  active = false;
  press("Escape");
  assert.equal(closes, 0);
  active = true;
  press("Escape");
  release();
  press("Escape");
  assert.equal(closes, 1);
});
