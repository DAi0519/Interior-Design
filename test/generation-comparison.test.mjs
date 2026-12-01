/**
 * [INPUT]: 依赖 generation-results、任务控制器、带版本入口的生成编排器与结果视觉源码
 * [OUTPUT]: 验证结果区、对比、解码后直接显示、标题行与共用摘要、飞书回执与复用顺序、逐图同步重试及图面下载
 * [POS]: test 的生成结果对比专项测试，不提交真实生图任务或持久化图片数据
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  bindGenerationResults,
  comparisonValueText,
  normalizeComparisonSplit,
} from "../public/generation-results.js";
import { bindGenerationTaskController } from "../public/generation-task-controller.js";
import { createGenerationTask } from "../public/generation-task-state.js";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("对比分界归一化到 0–100 且保留可读语义", () => {
  assert.equal(normalizeComparisonSplit(Number.NaN), 50);
  assert.equal(normalizeComparisonSplit(-20), 0);
  assert.equal(normalizeComparisonSplit(49.6), 50);
  assert.equal(normalizeComparisonSplit(140), 100);
  assert.equal(comparisonValueText(68), "原图显示 68%");
});

test("结果卡默认关闭对比，按需使用原生 range 并可切回纯结果", async () => {
  const [results, css] = await Promise.all([
    read("../public/generation-results.js"),
    read("../public/result.css"),
  ]);
  assert.match(results, /if \(!comparisonImage\?\.dataUrl\) return \{ media, toggle: null \}/);
  assert.match(results, /range\.type = "range"/);
  assert.match(results, /range\.min = "0"/);
  assert.match(results, /range\.max = "100"/);
  assert.match(results, /range\.value = "50"/);
  assert.doesNotMatch(results, /media\.classList\.add\("comparison-active"\)/);
  assert.match(results, /toggle\.textContent = "滑动对比"/);
  assert.match(results, /toggle\.ariaPressed = "false"/);
  assert.doesNotMatch(results, /handle\.textContent/);
  assert.match(results, /setPointerCapture\?\.\(event\.pointerId\)/);
  assert.match(results, /media\.classList\.add\("comparison-dragging"\)/);
  assert.match(results, /range\.addEventListener\("pointerup", stopDragging\)/);
  assert.match(results, /setAttribute\("aria-valuetext", comparisonValueText\(split\)\)/);
  assert.match(results, /media\.classList\.toggle\("comparison-active"\)/);
  assert.match(css, /clip-path: inset\(0 calc\(100% - var\(--comparison-split\)\) 0 0\)/);
  assert.match(css, /\.result-media:focus-within \.result-comparison-divider span/);
  assert.match(css, /\.result-comparison-range:focus-visible \{\s*outline: none;/);
  assert.doesNotMatch(css, /0 0 0 4px rgb\(32 32 36 \/ 48%\)/);
  assert.match(css, /--comparison-handle-size: 30px/);
  assert.match(css, /\.result-comparison-divider span::before/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /\.result-media:not\(\.comparison-active\) \.result-comparison-range/);
  assert.match(css, /\.result-gallery\.multiple \{[^}]*align-content: start;[^}]*grid-auto-rows: max-content;/s);
  assert.match(css, /\.result-gallery\.multiple \.result-media \{[^}]*flex-shrink: 0;/s);
  assert.match(css, /@container \(min-width: 560px\) \{\s*\.result-gallery\.multiple > \.result-card > \.result-media \{[^}]*aspect-ratio: 16 \/ 9;/s);
  assert.match(results, /caption\.append\(summary, meta\);\s+const details = renderDetails\?\.\(doc, result, outcome\.item\.label\);[\s\S]+?caption\.append\(details\);[\s\S]+?card\.append\(comparison\.media, caption\);/);
});

test("首页嵌入的结果区只隔离宽度，让卡片决定对话滚动高度", async () => {
  const [chat, html] = await Promise.all([
    read("../public/home-image-chat.css"), read("../public/index.html"),
  ]);
  assert.match(chat, /^#homeImageChat #resultStage\s*\{[^}]*container-type:\s*inline-size;/m);
  assert.match(html, /home-image-chat\.css\?v=51/);
});

test("首页人宠对话以等待区和画廊的内容决定结果高度", async () => {
  const styles = await read("../public/home-image-chat-tools.css");
  assert.match(styles, /\.home-image-chat-workspace-result #castProgress\s*\{[^}]*flex:\s*none;/);
  assert.match(styles, /\.home-image-chat-workspace-result #castGallery\s*\{[^}]*height:\s*auto;[^}]*overflow:\s*visible;/);
});

test("任务原图只保存在当前页面内存并由生成入口显式传入", async () => {
  const [app, controller, html] = await Promise.all([
    read("../public/app.js"),
    read("../public/generation-task-controller.js"),
    read("../public/index.html"),
  ]);
  assert.match(app, /generationTasks\.start\(task, \{[^}]*\bcomparisonImage: featureMode === "imageOutpaint" \? null : sourceImage\b[^}]*\}\)/);
  assert.match(controller, /const comparisonImages = new Map\(\)/);
  assert.match(controller, /comparisonImages\.set\(currentTask\.featureMode, comparisonImage\)/);
  assert.match(controller, /saveGenerationTask\(storage, currentTask\)/);
  assert.doesNotMatch(controller, /saveGenerationTask\(storage, currentTask, comparisonImage\)/);
  assert.match(html, /result\.css\?v=25/);
  assert.match(html, /app\.js\?v=\d+/);
});

test("新任务切出后保留首次可见的揭示，历史回执与重复渲染直接显示", () => {
  const store = new Map();
  const calls = [];
  let visible = true;
  const options = {
    generationResults: {
      showLoading: (message) => calls.push(message),
      showResults: (outcomes, { jobId, reveal }) => calls.push([outcomes, jobId, reveal]),
    },
    getFeatureMode: () => "free",
    canPresent: () => visible,
    onBusy() {},
    storage: { getItem: (key) => store.get(key), setItem: (key, value) => store.set(key, value) },
  };
  const controller = bindGenerationTaskController(options);
  const task = createGenerationTask({
    featureMode: "free", loadingLabel: "正在提交…",
    models: [{ key: "example", label: "模型" }], createId: () => "feedback",
  });
  const outcomes = [{ status: "fulfilled" }, { status: "rejected" }];
  controller.start(task);
  controller.setJob(task.jobId, { status: "running", completed: 1, total: 2 });
  controller.render();
  const job = { status: "success", result: { outcomes } };
  visible = false;
  controller.setJob(task.jobId, job);
  controller.render();
  assert.deepEqual(calls, ["正在提交…", "已完成 1 / 2 张图…"]);
  visible = true;
  controller.render();
  controller.render();
  const restored = bindGenerationTaskController(options);
  restored.setJob(task.jobId, job);
  restored.render();
  assert.deepEqual(calls, [
    "正在提交…", "已完成 1 / 2 张图…",
    [outcomes, task.jobId, true],
    [outcomes, task.jobId, false],
    [outcomes, task.jobId, false],
  ]);
});

test("首页隐藏背景自由生图任务时继续同步忙碌状态和保留首次揭示", () => {
  const store = new Map();
  const states = [];
  const reveals = [];
  let ownsTask = false;
  const controller = bindGenerationTaskController({
    getFeatureMode: () => "free",
    canShowTask: () => ownsTask,
    onBusy: (busy, { running }) => states.push([busy, running]),
    generationResults: {
      showLoading: () => assert.fail("背景任务不进入首页画廊"),
      showResults: (outcomes, { reveal }) => reveals.push([outcomes, reveal]),
    },
    storage: { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) },
  });
  const task = createGenerationTask({ featureMode: "free", loadingLabel: "生成中",
    models: [{ key: "example", label: "模型" }], createId: () => "background" });
  controller.start(task);
  controller.setJob(task.jobId, { status: "running" });
  controller.render();
  const outcomes = [{ status: "fulfilled" }];
  controller.setJob(task.jobId, { status: "success", result: { outcomes } });
  controller.render();
  assert.deepEqual(states, [[true, false], [true, true], [false, false]]);
  assert.deepEqual(reveals, []);
  ownsTask = true;
  controller.render();
  assert.deepEqual(reveals, [[outcomes, true]]);
});

test("等待状态位于占位上方，画廊只揭示新任务的成功图片", async () => {
  const [results, html] = await Promise.all([read("../public/generation-results.js"), read("../public/index.html")]);
  assert.match(html, /id="loadingLabel" class="generation-feedback-text" role="status"[^>]*>[^<]+<\/p>\s*<div class="generation-feedback-preview" aria-hidden="true">/);
  assert.doesNotMatch(html, /class="scan-line"/);
  assert.match(results, /renderedResults\.outcomes === outcomes/);
  assert.match(results, /showResults\(outcomes, \{[^}]*reveal = false/);
  assert.match(results, /if \(outcome\.status === "fulfilled"\) \{\s*if \(reveal\) revealGenerationImage/);
});

test("首页历史用对应任务的成功卡和原图，不把失败写入图片网格", async () => {
  const [chat, results] = await Promise.all([
    read("../public/home-image-chat.js"), read("../public/generation-results.js"),
  ]);
  const archive = chat.slice(chat.indexOf("function archive(view)"), chat.indexOf("async function upload"));
  const gallery = results.slice(results.indexOf("showArchive("), results.indexOf("showEmpty()"));
  assert.match(archive, /if \(view\.stage !== "results"\) return/);
  assert.match(archive, /renderHistory\(outputs, view, homeJobId\)/);
  assert.match(archive, /if \(!outputs\.childElementCount\) return/);
  assert.match(gallery, /outcome\.status === "fulfilled" && outcome\.value\?\.images\?\.\[0\]\?\.url/);
  assert.match(gallery, /renderedResults\?\.jobId === jobId && renderedResults\.outcomes === outcomes/);
  assert.match(gallery, /resultCard\(outcome, \{ comparisonImage, featureMode, jobId \}\)/);
  assert.match(gallery, /renderGallery\(gallery, cards\)/);
  assert.match(results, /archivedCards\.has\(card\) \? card\.isConnected : renderId === currentRenderId/);
});

function galleryFixture() {
  const selectors = {
    "[data-result-meta]": node => Object.hasOwn(node.dataset, "resultMeta"),
    "[data-result-sync-status]": node => Object.hasOwn(node.dataset, "resultSyncStatus"),
    "[data-record-link]": node => Object.hasOwn(node.dataset, "recordLink"),
    "[data-sync-retry]": node => Object.hasOwn(node.dataset, "syncRetry"),
    ".result-card:not(.failed)": node => node.classList.contains("result-card") && !node.classList.contains("failed"),
  };
  const doc = {
    createElement: () => new Element(),
    createElementNS: namespace => Object.assign(new Element(), { namespaceURI: namespace }),
  };
  class Element {
    ownerDocument = doc;
    children = [];
    dataset = {};
    attributes = new Map();
    listeners = new Map();
    style = { setProperty() {} };
    className = "";
    classList = {
      contains: name => this.className.split(" ").includes(name),
      add: name => this.classList.toggle(name, true),
      toggle: (name, value) => {
        const names = new Set(this.className.split(" ").filter(Boolean));
        if (value) names.add(name);
        else names.delete(name);
        this.className = [...names].join(" ");
      },
    };
    setAttribute(name, value) { this.attributes.set(name, value); }
    removeAttribute(name) { this.attributes.delete(name); }
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    append(...nodes) {
      for (const node of nodes) {
        if (node.parent) node.parent.children = node.parent.children.filter(child => child !== node);
        node.parent = this;
        this.children.push(node);
      }
    }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    querySelectorAll(selector) {
      const matches = selectors[selector] ?? (node => node.classList.contains(selector.slice(1)));
      return this.children.flatMap(child => [...(matches(child) ? [child] : []), ...child.querySelectorAll(selector)]);
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0]; }
  }

  const elements = Object.fromEntries(
    ["empty", "error", "errorMessage", "gallery", "loading", "loadingLabel"].map(key => [key, doc.createElement()]),
  );
  const fulfilled = (label, sync) => ({ status: "fulfilled", item: { label }, value: {
    images: [{ url: "data:image/png;base64,aW1hZ2U=" }], durationMs: 10, request: { size: "1024x1024", outputFormat: "png" },
    sync,
  } });
  return { doc, elements, fulfilled };
}

test("有对应快照的成功图可逐张复用，移入首页历史时保留任务身份", async () => {
  const { doc, elements, fulfilled } = galleryFixture();
  const first = fulfilled("模型 A"), second = fulfilled("模型 B");
  const failed = { status: "rejected", item: { label: "模型 C" }, reason: { message: "未生成" } };
  const outcomes = [first, second, failed];
  const reused = [];
  const snapshots = new Set(["current", "archived"]);
  const gallery = bindGenerationResults({
    elements, showToast: assert.fail,
    canReuse: ({ outcome, jobId }) => snapshots.has(jobId) && outcome === first,
    onReuse: context => reused.push(context),
  });
  const view = { outcomes, comparisonImage: { dataUrl: "data:image/png;base64,aW1hZ2U=" }, featureMode: "free", jobId: "current" };
  gallery.showResults(outcomes, view);
  assert.equal(elements.gallery.querySelector(".result-batch-meta").textContent, "1024 × 1024 · PNG");
  assert.ok(elements.gallery.querySelectorAll("[data-result-meta]").every(meta => meta.hidden));
  assert.equal(elements.gallery.querySelectorAll(".result-card-title").length, 2);
  assert.equal(elements.gallery.querySelectorAll(".result-reuse-button").length, 1);
  assert.equal(elements.gallery.querySelectorAll(".result-image-download").length, 2);
  const downloads = elements.gallery.querySelectorAll(".result-image-download");
  assert.deepEqual(downloads.map(download => download.attributes.get("aria-label")), ["下载 模型 A 生成结果", "下载 模型 B 生成结果"]);
  for (const download of downloads) {
    assert.ok(download.parent.classList.contains("result-image-download-surface"));
    assert.equal(download.children[0].children[0].attributes.get("href"), "/icons/workbench.svg?v=2#download");
  }
  const button = elements.gallery.querySelector(".result-reuse-button");
  assert.equal(button.attributes.get("aria-label"), "复用参数");
  assert.deepEqual(button.parent.children, [
    button.parent.querySelector(".result-card-sync"),
    button.parent.querySelector(".result-compare-button"),
    button,
  ]);
  assert.equal(button.children[0].children[0].attributes.get("href"), "/icons/workbench.svg#reuse");
  await button.listeners.get("click")();
  const expected = { outcome: first, featureMode: "free", jobId: "current" };
  assert.deepEqual(reused, [expected]);

  const archive = doc.createElement();
  gallery.showArchive(archive, view, "current");
  assert.equal(archive.querySelector(".result-reuse-button"), button);
  assert.equal(archive.querySelector(".result-batch-meta").textContent, "1024 × 1024 · PNG");
  await button.listeners.get("click")();
  assert.deepEqual(reused, [expected, expected]);

  gallery.showArchive(archive, view, "archived");
  await archive.querySelector(".result-reuse-button").listeners.get("click")();
  assert.deepEqual(reused.at(-1), { ...expected, jobId: "archived" });
  snapshots.delete("archived");
  await archive.querySelector(".result-reuse-button").listeners.get("click")();
  assert.equal(reused.length, 3);
  gallery.showArchive(archive, view, "no-snapshot");
  assert.equal(archive.querySelectorAll(".result-reuse-button").length, 0);
  assert.equal(archive.querySelectorAll(".result-image-download").length, 2);
});

function mockSyncTimers(context) {
  const timers = [];
  const previousWindow = globalThis.window;
  globalThis.window = { setTimeout(callback, milliseconds) {
    assert.equal(milliseconds, 1500);
    timers.push(callback);
  } };
  context.after(() => {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  });
  return timers;
}

test("按图重试飞书归档，旧卡移入历史后继续原任务轮询", async context => {
  const { doc, elements, fulfilled } = galleryFixture();
  const timers = mockSyncTimers(context);
  const generationId = "图 1";
  const otherId = "图 2";
  const first = fulfilled("模型 A", { generationId, status: "failed", retryable: true, error: "附件未传完" });
  const other = fulfilled("模型 B", { generationId: otherId, status: "failed", error: "不能重试" });
  const outcomes = [first, other];
  const view = { outcomes, featureMode: "sceneCast", jobId: "scene-job" };
  const pending = Promise.withResolvers();
  const calls = [];
  let polls = 0;
  const gallery = bindGenerationResults({ elements, showToast: assert.fail, api: async (pathname, options) => {
    calls.push([pathname, options]);
    if (options) return pending.promise;
    polls += 1;
    if (polls <= 42) return { sync: { generationId, status: "pending" } };
    return { sync: { generationId, status: "success", recordUrl: "https://example.feishu.cn/base/scene" } };
  } });
  gallery.showResults(outcomes, view);
  const [button, unavailable] = elements.gallery.querySelectorAll("[data-sync-retry]");
  assert.equal(button.classList.contains("hidden"), false);
  assert.equal(button.attributes.get("aria-label"), "重试同步 模型 A 生成结果");
  assert.equal(unavailable.classList.contains("hidden"), true);
  const retrying = button.listeners.get("click")();
  await button.listeners.get("click")();
  await unavailable.listeners.get("click")();
  assert.deepEqual(calls, [[`/api/sync-jobs/${encodeURIComponent(generationId)}/retry`, { method: "POST", body: "{}" }]]);
  const archive = doc.createElement();
  gallery.showArchive(archive, view, view.jobId);
  assert.equal(archive.querySelector("[data-sync-retry]"), button);
  archive.querySelectorAll(".result-card:not(.failed)").forEach(card => { card.isConnected = true; });
  gallery.showEmpty();
  pending.resolve({ sync: { generationId, status: "pending" } });
  await retrying;
  assert.equal(button.classList.contains("hidden"), true);
  assert.equal(timers.length, 1);
  for (let i = 0; i < 43; i += 1) {
    assert.equal(timers.length, 1);
    timers.shift()();
    await new Promise(setImmediate);
  }
  assert.equal(timers.length, 0);
  assert.equal(polls, 43);
  assert.match(archive.querySelector("[data-result-sync-status]").textContent, /已同步飞书/);
  assert.equal(archive.querySelector("[data-record-link]").href, "https://example.feishu.cn/base/scene");
  assert.match(archive.querySelectorAll("[data-result-sync-status]")[1].textContent, /飞书同步失败/);
  gallery.showResults(outcomes, view);
  assert.match(elements.gallery.querySelector("[data-result-sync-status]").textContent, /已同步飞书/);
  assert.equal(elements.gallery.querySelector("[data-sync-retry]").classList.contains("hidden"), true);
  assert.equal(timers.length, 0);
});

test("旧失败结果重试请求不明时只读取原同步状态", async context => {
  const { elements, fulfilled } = galleryFixture();
  const timers = mockSyncTimers(context);
  const generationId = "待同步卡";
  const toasts = [];
  const statuses = [
    { generationId, status: "failed", error: "同步调用失败", retryable: true },
    { generationId, status: "success", recordUrl: "https://example.feishu.cn/base/restored" },
  ];
  const calls = [];
  const gallery = bindGenerationResults({ elements, showToast: message => toasts.push(message),
    async api(path, options = {}) {
      calls.push(options.method || "GET");
      if (options.method) throw Object.assign(new Error("任务已成功，无需重试"), { statusCode: 404 });
      return { sync: statuses.shift() };
    },
  });
  const outcomes = [fulfilled("模型", { generationId, status: "pending" })];
  gallery.showResults(outcomes, { jobId: "pending-card" });
  const button = elements.gallery.querySelector("[data-sync-retry]");
  assert.equal(button.classList.contains("hidden"), true);
  assert.equal(timers.length, 1);
  timers.shift()();
  await new Promise(setImmediate);
  assert.equal(button.classList.contains("hidden"), false);
  await button.listeners.get("click")();
  assert.deepEqual(calls, ["GET", "POST", "GET"]);
  assert.deepEqual(toasts, ["飞书同步失败：同步调用失败"]);
  assert.equal(button.classList.contains("hidden"), true);
  assert.match(elements.gallery.querySelector("[data-result-sync-status]").textContent, /已同步飞书/);
  assert.equal(timers.length, 0);
});
