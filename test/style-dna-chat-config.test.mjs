/**
 * [INPUT]: 依赖风格反推控制器、共享 DOM 替身和手动结算的配置请求
 * [OUTPUT]: 验证旁路功能零请求、风格反推首次读取、原位失败和现有刷新入口恢复
 * [POS]: test 的反推浏览器控制器配置回归，不调用飞书或模型
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { setImmediate as afterConfig } from "node:timers/promises";
import test from "node:test";
import { bindStyleDnaChat } from "../public/style-dna-chat.js";
import { FixtureElement } from "./choice-element-fixture.mjs";

test("仅进入风格反推才加载配置，失败在版本区显示，刷新后恢复", async (t) => {
  const nodes = new Map();
  const storage = new Map();
  const document = {
    createElement(tag) { return new FixtureElement(tag, this); },
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, this.createElement("div"));
      return nodes.get(selector);
    },
  };
  const node = id => document.querySelector(`#styleDna${id}`);
  const input = node("MessageInput");
  const refresh = node("PromptRefreshButton");
  const label = document.createElement("span");
  input.before = () => {};
  node("ReferenceList").querySelectorAll = () => [];
  refresh.querySelector = () => label;
  refresh.toggleAttribute = (key, active) => active ? refresh.setAttribute(key, "") : refresh.removeAttribute(key);
  const globals = {
    document,
    window: { getComputedStyle: () => ({}), requestAnimationFrame: callback => callback() },
    sessionStorage: {
      getItem: key => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
  };
  const previous = Object.fromEntries(Object.keys(globals).map(key => [key, globalThis[key]]));
  Object.assign(globalThis, globals);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });

  const calls = [];
  const notices = [];
  const chat = bindStyleDnaChat({
    api: (path, options) => new Promise((resolve, reject) => calls.push({ path, options, resolve, reject })),
    onConnectionRequired: assert.fail,
    showToast: text => notices.push(text),
  });
  chat.setVisible(false);
  assert.equal(calls.length, 0);

  chat.setVisible(true, { home: true });
  chat.setVisible(true);
  assert.deepEqual(calls.map(call => call.path), ["/api/style-dna-reverse/config"]);
  assert.equal(refresh.disabled, true);

  calls[0].reject(new Error("验收未提供该接口"));
  await afterConfig();
  const note = node("PromptVersionNote");
  assert.equal(note.hidden, false);
  assert.equal(note.getAttribute("role"), "status");
  assert.equal(note.classList.contains("error"), true);
  assert.equal(note.textContent, "反推配置读取失败：验收未提供该接口");
  assert.equal(refresh.disabled, false);
  assert.equal(node("PromptVersionSelect").disabled, true);
  assert.deepEqual(notices, []);

  refresh.click();
  assert.equal(calls[1].path, "/api/style-dna-reverse/config/refresh");
  assert.equal(calls[1].options.method, "POST");
  calls[1].resolve({ promptAgent: { defaultVersion: 2, versions: [{ name: "验收 Prompt", version: 2 }] } });
  await afterConfig();
  assert.equal(note.hidden, true);
  assert.equal(node("PromptVersionSelect").children[0].textContent, "验收 Prompt · v2");
  assert.equal(node("PromptVersionSelect").disabled, false);
});
