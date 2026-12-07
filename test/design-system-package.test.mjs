/**
 * [INPUT]: 依赖独立设计系统包、CSS 与 ES 模块入口及账单导出示例
 * [OUTPUT]: 验证包内资源可解析、字体随包分发及独立导出可加载
 * [POS]: test 的可移植性回归，避免新依赖再次绑定 Canvas Lab 宿主
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const directory = new URL("../public/design-system/", import.meta.url);

test("设计系统的静态和模块依赖留在独立包内", async () => {
  const manifest = JSON.parse(await readFile(new URL("package.json", directory), "utf8"));
  const visited = new Set();
  async function inspect(url) {
    assert.ok(url.href.startsWith(directory.href), `依赖超出设计系统目录：${url.href}`);
    if (visited.has(url.href)) return;
    visited.add(url.href);
    const bytes = await readFile(url);
    if (url.pathname.endsWith(".woff2")) {
      assert.equal(bytes.toString("ascii", 0, 4), "wOF2");
      return;
    }
    const body = bytes.toString("utf8");
    const dependencies = [
      ...body.matchAll(/\b(?:from|import)\s+["']([^"']+)["']/g),
      ...body.matchAll(/url\(\s*["']?([^"'\s)]+)["']?\s*\)/g),
      ...body.matchAll(/\b(?:src|href)="([^"]+)"/g),
    ];
    for (const [, path] of dependencies) {
      if (!path.startsWith("data:")) await inspect(new URL(path, url));
    }
  }

  for (const path of Object.values(manifest.exports)) await inspect(new URL(path, directory));
  await inspect(new URL("demo/index.html", directory));
  assert.ok(manifest.files.includes("inter-latin-wght-normal.woff2"));
  assert.ok(manifest.files.includes("inter-OFL-1.1.txt"));
});

test("纯 ES 模块入口可在独立宿主引入", async () => {
  const designSystem = await import(new URL("index.js", directory));
  for (const name of ["bindActionButton", "bindChoiceSelect", "enhanceNativeSelect", "observeNativeSelects"]) {
    assert.equal(typeof designSystem[name], "function");
  }
});

test("执行按钮按实例读状态，点击与快捷键复用同一拦截", async () => {
  const { bindActionButton } = await import(new URL("index.js", directory));
  const document = { activeElement: null };
  function createButton() {
    const data = new Map();
    return Object.assign(new EventTarget(), {
      ownerDocument: document,
      disabled: false,
      setAttribute: (key, value) => data.set(key, value),
      getAttribute: key => data.get(key),
    });
  }
  const button = createButton();
  const other = createButton();
  const label = { textContent: "执行" };
  let submissions = 0;
  const action = bindActionButton(button, { label, onActivate: () => { submissions++; } });
  const otherAction = bindActionButton(other);
  otherAction.update({ state: "ready" });
  document.activeElement = button;
  action.update({ state: "running", text: "处理中", accessibleName: "任务处理中" });
  const click = new Event("click", { cancelable: true });
  const shortcut = new Event("keydown", { cancelable: true });
  button.dispatchEvent(click);
  action.activate(shortcut);
  assert.equal(label.textContent, "处理中");
  assert.equal(button.getAttribute("aria-label"), "任务处理中");
  assert.equal(button.getAttribute("aria-busy"), "true");
  assert.equal(button.disabled, false);
  assert.equal(other.getAttribute("aria-busy"), "false");
  assert.equal(click.defaultPrevented && shortcut.defaultPrevented, true);
  assert.equal(submissions, 0);
  action.update({ state: "blocked" });
  assert.equal(button.disabled, true);
  action.update({ state: "ready" });
  button.dispatchEvent(new Event("click"));
  action.destroy();
  button.dispatchEvent(new Event("click"));
  assert.equal(submissions, 1);
});
