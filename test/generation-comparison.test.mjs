/**
 * [INPUT]: 依赖成片卡片、任务控制器、工作台草稿、二次编辑请求与首页对话
 * [OUTPUT]: 验证成片对比、像素与参数回执、历史恢复及归档重试与状态核查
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
import { renderHomeImageChatMessage } from "../public/home-image-chat.js";
import { buildMaskFillJobRequest, MASK_FILL_ANNOTATION_MODE } from "../public/image-mask-fill-geometry.js";
import { generationResultParameters } from "../public/result-parameters.js";
import { createImageResultCard, resultOutputSpecs, submittedImagePrompt } from "../public/result-receipt.js";
import { bindWorkbenchGenerationDraft } from "../public/workbench-generation-draft.js";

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
  assert.match(results, /const label = active \? "只看结果" : "滑动对比"/);
  assert.match(results, /toggle\.ariaPressed = String\(active\)/);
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
});

test("首页嵌入的结果区只隔离宽度，让卡片决定对话滚动高度", async () => {
  const [chat, html] = await Promise.all([
    read("../public/home-image-chat.css"), read("../public/index.html"),
  ]);
  assert.match(chat, /^#homeImageChat #resultStage\s*\{[^}]*container-type:\s*inline-size;/m);
  assert.match(html, /home-image-chat\.css\?v=53/);
});

test("首页人宠对话以等待区和画廊的内容决定结果高度", async () => {
  const styles = await read("../public/home-image-chat-tools.css");
  assert.match(styles, /\.home-image-chat-workspace-result #castProgress\s*\{[^}]*flex:\s*none;/);
  assert.match(styles, /\.home-image-chat-workspace-result #castGallery\s*\{[^}]*height:\s*auto;[^}]*overflow:\s*visible;/);
});

test("对比原图按任务绑定，普通任务引用与原图缓存分开", async () => {
  const [app, controller, html] = await Promise.all([
    read("../public/app.js"),
    read("../public/generation-task-controller.js"),
    read("../public/index.html"),
  ]);
  assert.match(app, /const comparisonImage = featureMode === "imageOutpaint" \? null : sourceImage/);
  assert.match(app, /generationTasks\.start\(task, \{ comparisonImage \}\)/);
  assert.match(controller, /const comparisonImages = new Map\(\)/);
  assert.match(controller, /comparisonImages\.set\(currentTask\.jobId, comparisonImage\)/);
  assert.match(controller, /saveGenerationTask\(storage, currentTask\)/);
  assert.doesNotMatch(controller, /saveGenerationTask\(storage, currentTask, comparisonImage\)/);
  assert.match(html, /result\.css\?v=\d+/);
  assert.match(html, /app\.js\?v=\d+/);
});

test("新工作台恢复原任务素材和逐图设置，按功能及任务隔离", async () => {
  const cache = new Map();
  const store = {
    async put(id, draft) { cache.set(id, structuredClone(draft)); },
    async get(id) { return structuredClone(cache.get(id)); },
  };
  const source = { dataUrl: "data:image/png;base64,AA==" };
  const featureMode = "refinedModel";
  const request = { jobId: "generation-one", sharedInput: { featureMode }, items: [
    { input: { modelKey: "banana21", ratio: "4:5" } }, { input: { modelKey: "seedream55", ratio: "3:4" } },
  ] };
  const context = {
    state: { featureMode }, imageTools: { forMode: () => null },
    referenceUpload: { images: () => [source] }, styleReferenceUpload: { images: () => [] },
    generationCount: { value: () => 1 }, activeLighting: () => ({ requestFields: () => ({}) }),
    promptAgentVersionSelect: { value: () => null },
  };
  const original = bindWorkbenchGenerationDraft(() => context, { store });
  await original.remember(request, { featureMode, prompt: "本次用户要求" }, [], source);
  const restored = bindWorkbenchGenerationDraft(() => context, { store });
  assert.equal(await restored.restore({ jobId: request.jobId, featureMode: "whiteModel" }), null);
  assert.equal(restored.canReuse({ jobId: request.jobId }), false);
  assert.deepEqual(await restored.restore({ jobId: request.jobId, featureMode }), source);
  assert.equal(restored.canReuse({ jobId: request.jobId }), true);
  assert.deepEqual(restored.savedInput({ jobId: request.jobId, outcome: { index: 1 } }),
    { featureMode, prompt: "本次用户要求", modelKey: "seedream55", ratio: "3:4" });
});

test("标注卡片单条发送独立保存本次编辑，历史复用和刷新后重试均读原任务快照", async () => {
  const cache = new Map();
  const store = {
    async put(id, draft) { cache.set(id, structuredClone(draft)); },
    async get(id) { return structuredClone(cache.get(id)); },
  };
  const source = { dataUrl: "data:image/png;base64,AA==", width: 160, height: 120 };
  const featureMode = "imageMaskFill";
  const first = { number: 2, label: "单人椅", description: "改成深蓝色", selection: { type: "point", x: 0.4, y: 0.6 } };
  const second = { number: 5, label: "吊灯", description: "换成纸灯", selection: { type: "point", x: 0.7, y: 0.3 } };
  const currentDraft = { prompt: "[@mark:#2:单人椅] [@mark:#5:吊灯]", annotations: [first, second] };
  const sent = { prompt: "[@mark:#2:单人椅] 改成深蓝色", annotations: [first] };
  const expectedDraft = structuredClone(sent);
  const request = buildMaskFillJobRequest({ ...sent, image: source, mode: MASK_FILL_ANNOTATION_MODE,
    maskFillModel: "gptImage25Sunburst", jobId: "generation-mark-single-card" });
  const restoredState = {};
  const native = {
    captureDraft: (submitted) => ({ annotationDraft: submitted ?? currentDraft }),
    restoreDraft: draft => { restoredState.nativeDraft = draft; },
  };
  const context = {
    state: { featureMode }, imageTools: { forMode: () => native, showPreview() {} },
    referenceUpload: { images: () => [source], restore: images => { restoredState.images = images; } },
    styleReferenceUpload: { images: () => [] }, generationCount: { value: () => 1 },
    activeLighting: () => ({ requestFields: () => ({}) }), promptAgentVersionSelect: { value: () => null },
    view: () => ({ stage: "results" }), selectFeature() {}, refresh() {}, showToast() {},
  };
  const drafts = bindWorkbenchGenerationDraft(() => context, { store });
  await drafts.remember(request, null, request.items, source);
  assert.deepEqual(currentDraft.annotations.map(mark => mark.number), [2, 5]);
  first.description = "后来改成红色";
  first.selection.x = 0.8;

  const restored = bindWorkbenchGenerationDraft(() => context, { store });
  const { jobId } = request;
  assert.deepEqual(await restored.markEditForJob(jobId), { draft: expectedDraft, source });
  assert.equal(await restored.markEditForJob("generation-missing-draft"), null);
  assert.deepEqual(await restored.restore({ jobId, featureMode }), source);
  restored.reuse({ jobId, outcome: { index: 0 } });
  assert.deepEqual(restoredState, { images: [source], nativeDraft: { annotationDraft: expectedDraft } });
  assert.deepEqual(restored.savedInput({ jobId, outcome: { index: 0 } }).annotations, expectedDraft.annotations);
});

test("标注编辑按实际像素展示成图，另显示请求像素和档位", () => {
  const result = { images: [{ width: 1536, height: 1024 }], request: {
    maskFillMode: MASK_FILL_ANNOTATION_MODE, size: "1536x1024", requestedSize: "1584x992", resolution: "1K",
  } };
  const specs = resultOutputSpecs(result);
  assert.equal(specs.size, "1536 × 1024");
  assert.equal(specs.resolution, undefined);
  const params = new Map(generationResultParameters(result, {}, "imageMaskFill", specs));
  assert.equal(params.get("请求尺寸"), "1584 × 992");
  assert.equal(params.get("请求档位"), "1K");
  assert.equal(params.get("编辑模式"), "标注编辑");
});

test("精模历史恢复按同步 ID 绑定原图、用户输入和实际送模词", () => {
  const draft = bindWorkbenchGenerationDraft(() => assert.fail("恢复展示不读取当前面板"));
  const source = { dataUrl: "data:image/png;base64,AA==" };
  const outcome = (generationId, key) => ({ status: "fulfilled", item: { key },
    value: { sync: { generationId }, request: { sizeMode: "source-nearest", ratio: "3:4" } } });
  const first = outcome("verified", "seedream55");
  const second = outcome("unverified", "banana21");
  const job = { result: { outcomes: [first, second] } };
  const task = { featureMode: "refinedModel", jobId: "generation-draft" };
  const refinedLighting = { mode: "preset", presetId: "soft", execution: "prompt-only" };
  const { job: restored } = draft.restoreArchive(task, { source, entries: [{ generationId: "verified", sourcePrompt: "用户词",
    finalPrompt: "最终送模词", refinedLighting, promptVersion: 6 }] }, job);
  const [verified, untouched] = restored.result.outcomes;
  assert.equal(verified.comparisonImage, source);
  assert.equal(verified.value.finalPrompt, "最终送模词");
  assert.equal(untouched, second);
  assert.equal(draft.canReuse({ ...task, outcome: untouched }), false);
  const saved = draft.savedInput({ ...task, outcome: verified });
  assert.equal(saved.modelKey, "seedream55");
  assert.equal(saved.prompt, "用户词");
  assert.equal(saved.ratioMode, "auto");
  assert.equal(saved.refinedLighting, refinedLighting);
});

test("新任务切出后保留首次可见的揭示，历史回执与重复渲染直接显示", async () => {
  const store = new Map();
  const calls = [];
  const nextPoll = Promise.withResolvers();
  let visible = true;
  const task = createGenerationTask({ featureMode: "free", loadingLabel: "正在生成图片",
    models: [{ key: "example", label: "模型" }], createId: () => "feedback" });
  const outcomes = [{ status: "fulfilled" }, { status: "rejected" }];
  const job = { jobId: task.jobId, status: "success", result: { outcomes } };
  const options = {
    api: async (_path, request) => ({ job: request?.method === "POST" ? { jobId: task.jobId, status: "running", completed: 1, total: 2 } : job }),
    wait: () => nextPoll.promise,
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
  controller.start(task);
  const submitted = controller.submit(task, { jobId: task.jobId });
  await new Promise(setImmediate);
  visible = false;
  nextPoll.resolve();
  await submitted;
  assert.deepEqual(calls, ["正在提交任务", "已处理 1 / 2 张"]);
  visible = true;
  controller.render();
  controller.render();
  const restored = bindGenerationTaskController(options);
  restored.resume();
  await new Promise(setImmediate);
  assert.deepEqual(calls, [
    "正在提交任务", "已处理 1 / 2 张",
    [outcomes, task.jobId, true],
    [outcomes, task.jobId, false],
    [outcomes, task.jobId, false],
  ]);
});

test("首页隐藏背景自由生图任务时继续同步忙碌状态和保留首次揭示", async () => {
  const store = new Map();
  const states = [];
  const reveals = [];
  const task = createGenerationTask({ featureMode: "free", loadingLabel: "生成中",
    models: [{ key: "example", label: "模型" }], createId: () => "background" });
  const outcomes = [{ status: "fulfilled" }];
  let ownsTask = false;
  const controller = bindGenerationTaskController({
    api: async (_path, request) => ({ job: request?.method === "POST" ? { jobId: task.jobId, status: "running" }
      : { jobId: task.jobId, status: "success", result: { outcomes } } }),
    wait: async () => {},
    getFeatureMode: () => "free",
    canShowTask: () => ownsTask,
    onBusy: (busy, { running }) => states.push([busy, running]),
    generationResults: {
      showLoading: () => assert.fail("背景任务不进入首页画廊"),
      showResults: (outcomes, { reveal }) => reveals.push([outcomes, reveal]),
    },
    storage: { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) },
  });
  controller.start(task);
  await controller.submit(task, { jobId: task.jobId });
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
  assert.match(archive, /turn\.append\(prompt\.cloneNode\(true\)\)/);
  assert.match(gallery, /outcome\.status === "fulfilled" && outcome\.value\?\.images\?\.\[0\]\?\.url/);
  assert.match(gallery, /renderedResults\?\.jobId === jobId && renderedResults\.outcomes === outcomes/);
  assert.match(gallery, /resultCard\(outcome, \{ comparisonImage, featureMode, jobId \}\)/);
  assert.match(gallery, /showResultGallery\(gallery, cards\)/);
  assert.match(results, /archivedCards\.has\(card\) \? card\.isConnected : renderId === currentRenderId/);
});

function galleryFixture() {
  const selectors = {
    "[data-result-sync-status]": node => Object.hasOwn(node.dataset, "resultSyncStatus"),
    "[data-record-link]": node => Object.hasOwn(node.dataset, "recordLink"),
    "[data-sync-retry]": node => Object.hasOwn(node.dataset, "syncRetry"),
    ".result-card:not(.failed)": node => node.classList.contains("result-card") && !node.classList.contains("failed"),
  };
  const doc = {
    createElement: tag => Object.assign(new Element(), { tagName: tag?.toUpperCase() }),
    createElementNS: namespace => Object.assign(new Element(), { namespaceURI: namespace }),
    createDocumentFragment: () => Object.assign(new Element(), { nodeType: 11 }),
  };
  class Element {
    ownerDocument = doc;
    children = [];
    dataset = {};
    attributes = new Map();
    listeners = new Map();
    style = { setProperty() {} };
    className = "";
    text = "";
    get parentElement() { return this.parent || null; }
    get nextElementSibling() {
      const siblings = this.parentElement?.children;
      return siblings?.[siblings.indexOf(this) + 1] ?? null;
    }
    get textContent() { return this.text + this.children.map(child => child.textContent).join(""); }
    set textContent(value) { this.text = String(value); this.children = []; }
    classList = {
      contains: name => this.className.split(" ").includes(name),
      add: name => this.classList.toggle(name, true),
      toggle: (name, value = !this.classList.contains(name)) => {
        const names = new Set(this.className.split(" ").filter(Boolean));
        if (value) names.add(name);
        else names.delete(name);
        this.className = [...names].join(" ");
        return value;
      },
    };
    setAttribute(name, value) { this.attributes.set(name, value); }
    hasAttribute(name) { return this.attributes.has(name); }
    removeAttribute(name) { this.attributes.delete(name); }
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    append(...nodes) {
      for (const item of nodes) {
        if (item?.nodeType === 11) {
          this.append(...item.children);
          continue;
        }
        const node = typeof item === "string" ? Object.assign(new Element(), { text: item }) : item;
        node.remove();
        node.parent = this;
        this.children.push(node);
      }
    }
    replaceChildren(...nodes) {
      for (const child of this.children) child.parent = null;
      this.children = [];
      this.append(...nodes);
    }
    remove() {
      if (!this.parent) return;
      this.parent.children = this.parent.children.filter(child => child !== this);
      this.parent = null;
    }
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
    images: [{ url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/rS0AAAAASUVORK5CYII=" }], durationMs: 10, request: { size: "1024x1024", outputFormat: "png" },
    sync,
  } });
  return { doc, elements, fulfilled };
}

test("首页标注已发消息保留正文的引用顺序及逐项要求，普通消息保持原文", () => {
  const { doc } = galleryFixture();
  const message = doc.createElement("p");
  renderHomeImageChatMessage(message, "普通文本回退", {
    prompt: "把 [@mark:#2:沙发] 改白，再处理 [@mark:#1:墙面]。",
    annotations: [{ number: 1, label: "墙 <b>面</b>", description: "刷浅灰" },
      { number: 2, label: "沙发", description: "改白" }],
  });
  const chips = () => message.querySelectorAll(".image-mark-edit-chip");
  assert.deepEqual(chips().map(chip => chip.dataset.chatMarkReference), ["2", "1"]);
  assert.equal(message.textContent, "把 2 沙发 改白，再处理 1 墙 <b>面</b>（刷浅灰）。");

  renderHomeImageChatMessage(message, "普通提示词");
  assert.equal(message.textContent, "普通提示词");
  assert.deepEqual(chips(), []);
});

test("共享成片卡片包括媒体区、操作和默认折叠的逐图回执", () => {
  const { doc } = galleryFixture();
  const media = doc.createElement("div");
  const actions = doc.createElement("div");
  const prompt = "第一行\n\n第二行";
  const card = createImageResultCard(doc, {
    media, actions, title: "模型 A · 第 1 张", modelLabel: "模型 A", prompt,
    specs: { size: "1024 × 1024", format: "PNG" },
  });
  const receipt = card.querySelector(".result-receipt");
  const details = receipt.querySelector(".result-receipt-details");
  assert.equal(card.tagName, "ARTICLE");
  assert.equal(card.className, "result-card");
  assert.deepEqual(card.children, [media, receipt]);
  assert.equal(receipt.children[0].children[1], actions);
  assert.equal(details.children[0].textContent, "全部参数");
  assert.equal(details.attributes.has("open"), false);
  const fields = details.querySelector(".result-receipt-parameters").children.map(node => node.textContent);
  assert.deepEqual(fields, ["请求模型", "模型 A", "成图尺寸", "1024 × 1024", "格式", "PNG"]);
  assert.equal(details.querySelector(".result-final-prompt").textContent, prompt);
});

test("共享入口的各项成片依据文件展示，无法读取时不补报请求参数", async () => {
  const { elements, fulfilled } = galleryFixture();
  const html = await read("../public/index.html");
  const independent = new Set(["styleDna", "aiRenderStudio", "floorPlanCamera", "housePlanLayout", "furnitureShowcase"]);
  const sharedModes = [...new Set([...html.matchAll(/data-feature-mode="([^"]+)"/g)].map(([, mode]) => mode))]
    .filter(mode => !independent.has(mode));
  assert.equal(sharedModes.length, 18);
  const results = bindGenerationResults({ elements, showToast: assert.fail });
  for (const featureMode of sharedModes) {
    const outcome = fulfilled(featureMode);
    Object.assign(outcome.value.request, { size: "4096x2048", requestedSize: "4096x2048", ratio: "2:1", resolution: "4K", quality: "medium", requestedQuality: "high", outputFormat: "webp" });
    outcome.value.upstream = { metadata: { actualOutputWidth: 4096, actualOutputHeight: 2048, prompt: "来源不明的候选提示词" } };
    results.showResults([outcome], { featureMode });
    const card = elements.gallery.children[0];
    const summary = card.querySelector(".result-receipt-specs");
    const details = card.querySelector(".result-receipt-parameters");
    const valueFor = label => details.children.find(node => node.tagName === "DT" && node.textContent === label)?.nextElementSibling?.textContent;
    const image = card.querySelector(".result-output-image");
    assert.equal(valueFor("请求尺寸"), "4096 × 2048", featureMode);
    assert.equal(valueFor("请求格式"), "WEBP", featureMode);
    assert.equal(valueFor("请求质量"), "high", featureMode);
    assert.equal(valueFor("成图尺寸"), "未读取", featureMode);
    assert.equal(valueFor("格式"), "PNG", featureMode);
    assert.equal(card.querySelector(".result-final-prompt"), undefined, featureMode);
    assert.equal(summary.textContent, "PNG", featureMode);
    Object.assign(image, { naturalWidth: 1440, naturalHeight: 1080 });
    image.listeners.get("load")();
    assert.equal(summary.textContent, "4:3 · 1440 × 1080 · PNG", featureMode);
    assert.equal(valueFor("成图尺寸"), "1440 × 1080", featureMode);
    image.listeners.get("error")();
    assert.equal(valueFor("成图尺寸"), "读取失败", featureMode);
    assert.equal(summary.textContent, "PNG", featureMode);
  }
});

test("原图、实际压缩送模图与请求推理尺寸分别展示", () => {
  const result = { request: { size: "1536x1024", referenceImages: [{ width: 6000, height: 4000 }] },
    upstream: { metadata: { submittedReferenceImages: [{ ordinal: 1, width: 4200, height: 2800, format: "jpeg" }],
      inferenceDimensionSource: "configured-target", inferenceSize: 2048, requestedInferenceWidth: 2048, requestedInferenceHeight: 1360 } } };
  const frozenInput = { referenceImages: [{ width: 2048, height: 1024 }] };
  const params = new Map(generationResultParameters(result, frozenInput, "imageMaskFill"));
  assert.equal(params.get("原图尺寸"), "6000 × 4000");
  assert.equal(params.get("提交快照原图尺寸"), undefined);
  const oldResult = new Map(generationResultParameters({}, frozenInput, "free"));
  assert.equal(oldResult.get("原图尺寸"), undefined);
  assert.equal(oldResult.get("提交快照原图尺寸"), "2048 × 1024");
  assert.equal(params.get("送模输入尺寸"), "图 1 · 4200 × 2800 · JPEG");
  assert.equal(params.get("请求推理尺寸"), "2048 × 1360");
  assert.equal(params.get("已回读推理尺寸（长边 px）"), undefined);
  assert.equal(params.get("请求尺寸"), "未记录", "历史回包尺寸没有证据时不当请求尺寸");
});

test("结果回执只展示明确的送模词，实际尺寸不拼接来源不同的半个尺寸", () => {
  assert.equal(submittedImagePrompt({ request: { prompt: "用户草稿" }, upstream: { metadata: { prompt: "旧候选词" } } }), undefined);
  assert.equal(submittedImagePrompt({ upstream: { metadata: { prompt: "送模词", submittedPromptSha256: "f".repeat(64) } } }), "送模词");
  const specs = resultOutputSpecs({ images: [{ width: 2048 }], upstream: { metadata: { actualOutputHeight: 720 } },
    request: { size: "4096x2048", outputFormat: "png", ratio: "2:1", quality: "high" } });
  assert.deepEqual(specs, { size: undefined, ratio: undefined, format: undefined });
});

test("全景当前和历史成片卡用加载像素更新折叠摘要，并区分原图、请求和成图尺寸", () => {
  const { doc, elements, fulfilled } = galleryFixture();
  const outcome = fulfilled("Banana 2");
  Object.assign(outcome.value.request, {
    size: "5760x2880", resolution: "4K", ratio: "2:1",
    referenceImages: [{ width: 2880, height: 1440 }],
  });
  Object.assign(outcome.value.images[0], { width: 5760, height: 2880 });
  outcome.value.actual = { aspectRatio: "3:2", actualOutputWidth: 4096, actualOutputHeight: 2048, outputResolution: "4K" };
  outcome.value.upstream = { metadata: { actualOutputWidth: 8192, actualOutputHeight: 4096, outputResolution: "4K" } };
  const results = bindGenerationResults({ elements, showToast: assert.fail });

  function verifyCard(card) {
    const image = card.querySelector(".result-output-image");
    const receipt = card.querySelector(".result-receipt-details");
    const synopsis = card.querySelector(".result-receipt-specs");
    const fields = card.querySelector(".result-receipt-parameters");
    const valueFor = label => fields.children.find(node => node.tagName === "DT" && node.textContent === label)?.nextElementSibling?.textContent;

    assert.equal(receipt.attributes.has("open"), false);
    assert.equal(valueFor("原图尺寸"), "2880 × 1440");
    assert.equal(valueFor("请求尺寸"), "5760 × 2880");
    assert.equal(valueFor("成图尺寸"), "未读取");
    assert.doesNotMatch(synopsis.textContent, /5760|4096|8192|4K|2:1|3:2/);

    Object.assign(image, { naturalWidth: 1440, naturalHeight: 720 });
    image.listeners.get("load")();
    assert.equal(valueFor("画幅"), "2:1");
    assert.equal(valueFor("成图尺寸"), "1440 × 720");
    assert.match(synopsis.textContent, /1440 × 720/);
    assert.match(synopsis.textContent, /2:1/);
    assert.doesNotMatch(synopsis.textContent, /5760|4096|8192|4K|3:2/);
    assert.doesNotMatch(fields.textContent, /4096|8192|4K|3:2/);
  }

  results.showResults([outcome], { featureMode: "panoramaEnhancement" });
  verifyCard(elements.gallery.children[0]);

  const historical = structuredClone(outcome);
  historical.value.request.panoramaLighting = { mode: "preserve" };
  const archive = doc.createElement("div");
  results.showArchive(archive, { outcomes: [historical] });
  verifyCard(archive.children[0]);
});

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
  assert.equal(elements.gallery.querySelector(".result-batch-meta"), undefined);
  assert.ok(elements.gallery.querySelectorAll(".result-receipt-specs").every(meta => meta.hidden));
  assert.equal(elements.gallery.querySelectorAll(".result-card-title").length, 2);
  assert.equal(elements.gallery.querySelector(".workspace-inline-error").textContent, "未生成");
  assert.equal(elements.gallery.querySelectorAll(".result-reuse-button").length, 1);
  assert.equal(elements.gallery.querySelectorAll(".result-image-download").length, 2);
  const downloads = elements.gallery.querySelectorAll(".result-image-download");
  assert.deepEqual(downloads.map(download => download.attributes.get("aria-label")), ["下载 模型 A 生成结果", "下载 模型 B 生成结果"]);
  for (const download of downloads) {
    assert.ok(download.parent.classList.contains("result-image-download-surface"));
    assert.equal(download.children[0].children[0].attributes.get("href"), new URL("../public/design-system/icons.svg#download", import.meta.url).href);
  }
  const button = elements.gallery.querySelector(".result-reuse-button");
  assert.equal(button.attributes.get("aria-label"), "复用参数");
  assert.deepEqual(button.parent.children, [
    button.parent.querySelector(".result-card-sync"),
    button.parent.querySelector(".result-compare-button"),
    button,
  ]);
  const compare = button.parent.querySelector(".result-compare-button");
  assert.equal(compare.attributes.get("aria-label"), "滑动对比");
  assert.equal(compare.children[0].children[0].attributes.get("href"), new URL("../public/design-system/icons.svg#compare", import.meta.url).href);
  assert.equal(button.children[0].children[0].attributes.get("href"), new URL("../public/design-system/icons.svg#reuse", import.meta.url).href);
  await button.listeners.get("click")();
  const expected = { outcome: first, featureMode: "free", jobId: "current" };
  assert.deepEqual(reused, [expected]);

  const archive = doc.createElement();
  const archiveContainer = doc.createElement();
  const following = doc.createElement();
  archiveContainer.append(archive, following);
  gallery.showArchive(archive, view, "current");
  assert.equal(archive.querySelector(".result-reuse-button"), button);
  assert.equal(archive.querySelector(".result-batch-meta"), undefined);
  assert.equal(archive.nextElementSibling, following);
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

test("成片画廊只显示逐图卡片，共用规格与实际生图词在图卡内查看", () => {
  const { doc, elements, fulfilled } = galleryFixture();
  const parent = doc.createElement();
  const trailing = doc.createElement();
  parent.append(elements.gallery, trailing);
  const prompt = "  真实送模第一行\n\n真实送模第二行  ";
  const first = fulfilled("模型 A");
  Object.assign(first.value, { finalPrompt: prompt, upstream: { metadata: { prompt: "候选旧词" } } });
  const second = fulfilled("模型 B");
  second.value.request.size = "2048x2048";
  second.value.request.prompt = "用户填写但未经确认的草稿";
  const results = bindGenerationResults({ elements, showToast: assert.fail });
  results.showResults([first, second], { featureMode: "free" });
  const [firstCard, secondCard] = elements.gallery.querySelectorAll(".result-card");
  assert.equal(elements.gallery.nextElementSibling, trailing);
  assert.equal(elements.gallery.children.length, 2);
  assert.equal(elements.gallery.querySelector(".result-batch-meta"), undefined);
  assert.deepEqual(firstCard.children.map(child => child.tagName), ["DIV", "FOOTER"]);
  assert.ok(firstCard.children[0].classList.contains("result-media"));
  assert.ok(firstCard.children[1].classList.contains("result-receipt"));
  assert.equal(firstCard.querySelector(".result-final-prompt").textContent, prompt);
  const load = (card, size) => {
    const image = card.querySelector(".result-output-image");
    Object.assign(image, { naturalWidth: size, naturalHeight: size });
    image.listeners.get("load")();
  };
  load(firstCard, 1024);
  load(secondCard, 1440);
  assert.equal(firstCard.querySelector(".result-receipt-specs").textContent, "1:1 · 1024 × 1024");
  assert.equal(secondCard.querySelector(".result-receipt-specs").textContent, "1:1 · 1440 × 1440");
  for (const card of [firstCard, secondCard]) {
    assert.match(card.querySelector(".result-receipt-parameters").textContent, /格式PNG/);
  }
  assert.ok(secondCard.querySelector(".result-receipt-details"), "缺少最终提示词仍可查看已记录的参数");
  assert.equal(secondCard.querySelector(".result-final-prompt"), undefined, "草稿不作为最终提示词");
  results.showResults([first], { featureMode: "free" });
  assert.equal(elements.gallery.nextElementSibling, trailing);
  load(elements.gallery.children[0], 1024);
  assert.equal(elements.gallery.querySelector(".result-receipt-specs").textContent, "1:1 · 1024 × 1024 · PNG");
});

test("历史精模的全部参数默认收起，按成片显示冻结设置与实际送模词", () => {
  const { elements, fulfilled } = galleryFixture();
  const output = fulfilled("Seedream 5.5");
  Object.assign(output.value, {
    refinedLighting: { name: "纱幕漫光", version: 2, mode: "preset", execution: "prompt-only" },
    prompt: { version: 6 }, finalPrompt: "实际送模原文", request: { size: "1776x2368", outputFormat: "png", ratio: "3:4", resolution: "2K" },
  });
  const resultInput = () => ({ prompt: "当次用户要求", referenceImages: [{ name: "model.png", dataUrl: "private-image-bytes" }], apiKey: "private-key" });
  const results = bindGenerationResults({ elements, resultInput, showToast: assert.fail });
  results.showResults([output], { featureMode: "refinedModel", jobId: "archived" });
  const card = elements.gallery.querySelector(".result-card");
  const details = card.querySelector(".result-receipt-details");
  const image = card.querySelector(".result-output-image");
  Object.assign(image, { naturalWidth: 1440, naturalHeight: 1080 });
  image.listeners.get("load")();
  assert.match(details.children[0].textContent, /^全部参数/);
  assert.equal(details.attributes.has("open"), false);
  const list = details.querySelector(".result-receipt-parameters");
  const params = new Map(list.children.filter((_, index) => index % 2 === 0)
    .map((key, index) => [key.textContent, list.children[index * 2 + 1].textContent]));
  assert.equal(params.get("请求模型"), "Seedream 5.5");
  assert.equal(params.get("画幅"), "4:3");
  assert.equal(params.get("请求画幅"), "3:4");
  assert.equal(params.get("光影模板"), "纱幕漫光 · v2");
  assert.equal(params.get("渲染方式"), "仅提示词");
  assert.equal(params.get("Prompt 版本"), "v6");
  assert.equal(params.get("上传原图"), "model.png");
  assert.equal(params.get("补充要求"), "当次用户要求");
  assert.equal(params.has("生成质量"), false);
  assert.equal(details.querySelector(".result-final-prompt").textContent, "实际送模原文");
  assert.doesNotMatch(details.textContent, /private-image-bytes|private-key/);
  assert.equal(card.querySelector(".result-handoff-button"), undefined);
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
  const status = elements.gallery.querySelector("[data-result-sync-status]");
  assert.equal(status.textContent, "飞书同步失败：同步调用失败");
  assert.equal(status.classList.contains("workspace-inline-error"), true);
  assert.equal(status.attributes.has("title"), false);
  await button.listeners.get("click")();
  assert.deepEqual(calls, ["GET", "POST", "GET"]);
  assert.deepEqual(toasts, []);
  assert.equal(button.classList.contains("hidden"), true);
  assert.equal(status.textContent, "已同步飞书");
  assert.equal(status.classList.contains("workspace-inline-error"), false);
  assert.equal(timers.length, 0);
});

test("同步重试的回执与查询均不明时，卡片保留且核查只发同一同步 GET", async () => {
  const { elements, fulfilled } = galleryFixture();
  const generationId = "原归档任务";
  const calls = [];
  const gallery = bindGenerationResults({ elements, showToast: assert.fail, api: async (path, options = {}) => {
    calls.push([options.method || "GET", path]);
    if (calls.length < 3) throw new Error("连接中断");
    return { sync: { status: "success", generationId } };
  } });
  const outcomes = [fulfilled("模型 A", { generationId, status: "failed", retryable: true })];
  gallery.showResults(outcomes, { jobId: "archive-check" });
  const button = elements.gallery.querySelector("[data-sync-retry]");
  await button.listeners.get("click")();
  assert.equal(button.textContent, "检查同步状态");
  assert.equal(elements.gallery.querySelectorAll(".result-card:not(.failed)").length, 1);
  await button.listeners.get("click")();
  const route = `/api/sync-jobs/${encodeURIComponent(generationId)}`;
  assert.deepEqual(calls, [["POST", `${route}/retry`], ["GET", route], ["GET", route]]);
  assert.match(elements.gallery.querySelector("[data-result-sync-status]").textContent, /已同步飞书/);
});
