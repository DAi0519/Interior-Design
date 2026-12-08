/**
 * [INPUT]: 依赖 AI 渲染台页面脚本、成片面板和图片准入、共享光影和反馈、带画布节点查找的内存 DOM 与 HTTP/存储/时钟替身
 * [OUTPUT]: 验证上传前后原图预览、光影与控光、失效张数修正、单次提交、逐图参数与实际提示词、归档和复用恢复
 * [POS]: test 的AI渲染台用户交互回归，运行实际页面脚本，不访问浏览器、网络、付费模型或飞书
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { RELIGHT_ACTIONS, RELIGHT_IMAGE_POLICY, RELIGHT_MODEL_KEY, RELIGHT_MODES, RELIGHT_ORIGINAL_LIGHT_ACTIONS, RELIGHT_TYPES, relightImageIssue } from "../public/image-relight-geometry.js";
import { RELIGHT_BLEND_MODES } from "../public/image-relight-presets.js";
import { comparisonMedia } from "../public/generation-results.js";
import { requestSyncReceipt, syncReceiptFeedback } from "../public/generation-sync.js";
import { bindToast } from "../public/design-system/toast.js";
import { bindActionButton } from "../public/design-system/action-button.js";
import { updateCanvasToolbarButton } from "../public/design-system/canvas-toolbar.js";
import { iconHref } from "../public/design-system/icons.js";
import { bindFileDrop } from "../public/design-system/file-drop.js";
import { bindWorkspaceReadNotice } from "../public/design-system/workspace-idle.js";
import { createRefreshAction, setRefreshButtonBusy } from "../public/design-system/refresh-action.js";
import { renderTaskFeedbackRegion, taskFeedback } from "../public/design-system/task-feedback.js";
import {
  createFailedResultCard, createImageResultCard, createResultReuseAction, createResultSyncActions, mountResultDownload,
  resultOutputSpecs, showResultGallery, startResultDownload, submittedImagePrompt, updateResultSyncActions,
} from "../public/result-receipt.js";

const [page, script] = await Promise.all([
  readFile(new URL("../public/ai-render-studio.html", import.meta.url), "utf8"),
  readFile(new URL("../public/ai-render-studio.js", import.meta.url), "utf8"),
]);
const config = { available: true, imagePolicy: { ...RELIGHT_IMAGE_POLICY, maxBytesPerImage: 8 * 1024 * 1024 },
  prompt: { available: true, code: "ai-render-studio", version: 1, sha256: "a".repeat(64) },
  renderStyles: [{ key: "photoreal", label: "写实摄影", description: "保持真实材质" }],
  lightingPresetAvailable: true, lightingPresets: [{ id: "recLighting1", version: 3, sha256: "b".repeat(64), name: "日光暖灯" }] };
const source = { name: "带材质模型.png", type: "image/png", size: 6371448, width: 1900, height: 1100,
  dataUrl: "data:image/png;base64,c291cmNl" };
const output = { images: [{ url: "data:image/png;base64,iVBORw0KGgoAAAANcmVzdWx0" }], request: { size: "1024x592", renderStyle: "photoreal" } };

// --- DOM仅承接浏览器读写和事件；提交/恢复/轮询均执行整份生产脚本 ---
async function fixture(respond, { savedJobId, configuration = config } = {}) {
  const ids = new Map(), styles = [], timers = new Map(), calls = [], storage = new Map(), windowEvents = new Map();
  const reveals = [], viewerPreviews = [], downloads = [];
  if (savedJobId) storage.set("canvas-lab.ai-render-studio.job.v1", savedJobId);
  let sequence = 0, timerSequence = 0, uuidSequence = 0, selectLighting;
  let manualLights = [], relightModelSelect;
  class Node {
    constructor(tag = "div") {
      this.tagName = tag; this.uid = ++sequence; this.children = []; this.listeners = new Map(); this.queries = new Map();
      this.dataset = {}; this.attributes = new Map(); this.hidden = false; this.disabled = false; this.inert = false;
      this.value = ""; this.checked = false; this.srcWrites = 0; this.textContent = "";
      this.style = { setProperty(name, value) { this[name] = value; } };
      this.className = "";
      const classNames = () => new Set(this.className.split(/\s+/).filter(Boolean));
      this.classList = { add: key => this.classList.toggle(key, true), remove: key => this.classList.toggle(key, false),
        contains: key => classNames().has(key), toggle: (key, active = !classNames().has(key)) => {
          const classes = classNames(); classes[active ? "add" : "delete"](key);
          this.className = [...classes].join(" "); return active;
        } };
    }
    get ownerDocument() { return document; }
    get nextElementSibling() {
      const siblings = this.parentElement?.children;
      return siblings?.[siblings.indexOf(this) + 1] ?? null;
    }
    set src(value) { this.imageUrl = value; this.srcWrites += 1; }
    get src() { return this.imageUrl; }
    set innerHTML(value) { this.children = []; this.append(...parse(value)); }
    append(...nodes) { this.children.push(...nodes); for (const node of nodes) node.parentElement = this; }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    prepend(...nodes) { this.children.unshift(...nodes); for (const node of nodes) node.parentElement = this; }
    after(node) {
      const parent = this.parentElement;
      if (!parent) return;
      node.remove();
      parent.children.splice(parent.children.indexOf(this) + 1, 0, node);
      node.parentElement = parent;
    }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    removeAttribute(name) { this.attributes.delete(name); if (name === "src") this.imageUrl = undefined; }
    querySelector(selector) {
      if (selector.startsWith("#")) return ids.get(selector.slice(1));
      if (selector === ".result-receipt") return childWithClass(this, "result-receipt") || null;
      if (!this.queries.has(selector)) this.queries.set(selector, new Node());
      return this.queries.get(selector);
    }
    querySelectorAll(selector) {
      if (selector !== "[id]") return [];
      return this.children.flatMap(child => [...(child.id ? [child] : []), ...child.querySelectorAll(selector)]);
    }
    addEventListener(name, callback) { this.listeners.set(name, [...(this.listeners.get(name) || []), callback]); }
    async fire(name, values = {}) {
      for (const callback of this.listeners.get(name) || []) await callback({ target: this, preventDefault() {}, ...values });
    }
    dispatchEvent(event) { void this.fire(event.type); }
    click() { if (this.tagName === "a") downloads.push({ href: this.href, download: this.download }); }
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children = this.parentElement.children.filter(child => child !== this);
      this.parentElement = null;
    }
    focus() { document.activeElement = this; }
  }
  function parse(html) {
    const nodes = [];
    for (const match of html.matchAll(/<([\w-]+)\b([^>]*)>/g)) {
      const [, tag, attributes] = match, id = attributes.match(/\bid="([^"]+)"/)?.[1];
      const style = attributes.match(/\bdata-render-style="([^"]+)"/)?.[1];
      if (!id && !style) continue;
      const node = new Node(tag); node.hidden = /\bhidden(?:\s|$)/.test(attributes);
      node.className = attributes.match(/\bclass="([^"]+)"/)?.[1] || "";
      nodes.push(node);
      node.value = attributes.match(/\bvalue="([^"]+)"/)?.[1] || "";
      if (id) { node.id = id; ids.set(id, node); }
      if (style) { node.dataset.renderStyle = style; styles.push(node); }
    }
    for (const match of html.matchAll(/<select\b[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)) {
      const select = ids.get(match[1]);
      select.options = [...match[2].matchAll(/<option\b[^>]*value="([^"]+)"[^>]*>([^<]*)/g)].map(([, value, label]) => ({ value, textContent: label }));
      select.value = select.options[0]?.value || "";
    }
    return nodes;
  }
  parse(page);
  const document = { body: new Node("body"), hidden: false, createElement: tag => new Node(tag),
    createElementNS: (_namespace, tag) => new Node(tag),
    getElementById: id => ids.get(id), querySelectorAll: selector => selector === "[id]" ? [...ids.values()] : selector === "[data-render-style]" ? styles : [],
    querySelector: selector => styles.find(node => node.dataset.renderStyle === selector.match(/data-render-style="([^"]+)"/)?.[1]),
    addEventListener() {} };
  const context = vm.createContext({ document, location: { href: "http://localhost/ai-render-studio.html?embedded=1", search: "?embedded=1", origin: "http://localhost" },
    URL, URLSearchParams, Event, bindToast, bindActionButton, updateCanvasToolbarButton, iconHref,
    bindFileDrop, bindWorkspaceReadNotice, createRefreshAction, setRefreshButtonBusy,
    RELIGHT_ACTIONS, RELIGHT_IMAGE_POLICY, RELIGHT_MODEL_KEY, RELIGHT_MODES,
    RELIGHT_ORIGINAL_LIGHT_ACTIONS, RELIGHT_TYPES, RELIGHT_BLEND_MODES, relightImageIssue,
    window: { addEventListener(name, callback) { windowEvents.set(name, callback); } },
    sessionStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuidSequence).padStart(12, "0")}` },
    setTimeout(callback, delay) { const id = ++timerSequence; timers.set(id, { callback, delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    revealGenerationImage: image => reveals.push(image.src), cancelGenerationReveal() {},
    formatBytes: size => `${(size / 1024 / 1024).toFixed(1)}MB`,
    readFileAsInput: async file => ({ ...file }), readImageDimensions: async () => ({ width: source.width, height: source.height }),
    api: async (path, options = {}) => {
      const call = { path, method: options.method || "GET", body: options.body ? JSON.parse(options.body) : undefined };
      calls.push(call);
      if (path === "/api/ai-render-studio/config") return configuration;
      return respond(call, calls);
    },
    mountWorkspaceControls: () => false,
    bindResultImageViewer() {
      return { bind(frame, image, { renderComparison }) {
        image.addEventListener("click", () => {
          const preview = document.createElement("img");
          preview.src = image.src;
          viewerPreviews.push({ frame, src: image.src, comparison: renderComparison ? renderComparison(preview) : null });
        });
      } };
    },
    comparisonMedia, createFailedResultCard, createImageResultCard, createResultReuseAction, createResultSyncActions, mountResultDownload,
    resultOutputSpecs, showResultGallery, startResultDownload, submittedImagePrompt, updateResultSyncActions,
    renderTaskFeedbackRegion, taskFeedback, requestSyncReceipt, syncReceiptFeedback,
    bindRefinedLightingControls({ onChange }) {
      let selection = { mode: "unselected" };
      selectLighting = value => { selection = value; onChange(); };
      return { setAvailability() {}, validation: () => null, value: () => selection, restore: selectLighting };
    },
    bindImageRelight({ root, getSourceImage, onChange }) {
      const field = new Node("label"), label = new Node("span");
      relightModelSelect = new Node("select");
      relightModelSelect.options = [RELIGHT_MODEL_KEY, "gptImage26Sunburst"].map(value => ({ value }));
      field.append(label, relightModelSelect);
      field.queries.set("span", label);
      root.querySelector(".relight-settings").queries.set("[data-relight-model]", relightModelSelect);
      return { configure() { onChange(); }, restore(draft) { manualLights = draft.lights; relightModelSelect.value = draft.modelKey || RELIGHT_MODEL_KEY; },
        activate() {}, validate() { const message = relightImageIssue(getSourceImage(), config.imagePolicy); return message ? { message } : null; },
        value: () => ({ modelKey: relightModelSelect.value, lights: manualLights, originalLights: { action: "keep" }, templateKey: "custom", blendMode: "balanced", outputResolution: "1K", quality: "medium" }) };
    },
  });
  document.defaultView = context;
  const moduleBody = script.replace(/^import[^\n]*\n/gm, "").replace(/^\s*void import\([^\n]*\n/m, "");
  await vm.runInContext(`(async () => {\n${moduleBody}\n})()`, context);
  const node = id => ids.get(id);
  async function settle() { for (let index = 0; index < 3; index += 1) await new Promise(resolve => setImmediate(resolve)); }
  async function upload() {
    node("studioSourceInput").files = [source]; await node("studioSourceInput").fire("change"); await settle();
    assert.equal(node("studioGenerate").disabled, false, "6.37MB模型应通过Studio 8MiB准入并可START");
  }
  async function nextPoll() {
    const timer = [...timers].find(([, value]) => value.delay === 1800);
    assert.ok(timer, "应继续查询已有任务"); timers.delete(timer[0]); await timer[1].callback(); await settle();
  }
  return { node, calls, storage, upload, nextPoll, settle, timers, windowEvents, reveals, viewerPreviews, downloads, relightModelSelect,
    selectLighting: value => selectLighting(value), setLights: value => { manualLights = value; },
    submit: () => node("studioGenerate").fire("click"),
    posts: () => calls.filter(call => call.method === "POST" && call.path === "/api/ai-render-studio/jobs"),
    reads: () => calls.filter(call => call.method === "GET" && call.path.includes("/jobs/")) };
}

function childWithClass(node, className) {
  return node?.classList.contains(className) ? node : node?.children.map(child => childWithClass(child, className)).find(Boolean);
}
const studioCard = (fixture, index = 0) => fixture.node("studioResultFrame").children[index];
const cardImage = (card) => childWithClass(card, "result-output-image");
const archiveStatus = (card) => childWithClass(card, "studio-sync-status");
const archiveRetry = (card) => childWithClass(card, "studio-sync").children[2];

test("刷新后已选张数失效时保留可操作控件，改回唯一有效张数后收起", async () => {
  const f = await fixture(call => {
    assert.equal(call.path, "/api/ai-render-studio/config?refresh=1");
    return { ...config, imageCounts: [1] };
  }, { configuration: { ...config, imageCounts: [1, 2, 3] } });
  await f.upload();
  const count = f.node("studioImageCount");
  const field = f.node("studioImageCountField");
  count.value = "3";
  await count.fire("change");
  await f.node("studioLightingPresets").querySelector("[data-config-refresh]").fire("click");
  assert.equal(count.value, "3");
  assert.equal(field.hidden, false);
  assert.equal(count.options.find(option => option.value === "3").disabled, true);
  assert.equal(count.options.find(option => option.value === "1").disabled, false);
  assert.equal(f.node("studioGenerate").disabled, true);
  count.value = "1";
  await count.fire("change");
  assert.equal(field.hidden, true);
  assert.equal(f.node("studioGenerate").disabled, false);
  assert.deepEqual(f.posts(), []);
});

test("批次部分成功逐张展示、下载及归档，复用返回控光不提交", async () => {
  const first = { ...output, durationMs: 46200, request: { ...output.request, model: "GPT Image 2.6 Sunburst" },
    finalPrompt: "最终实际送模词\n  保留行首空格",
    sync: { status: "success", recordUrl: "https://example.feishu.cn/base/first" } };
  const third = { ...output, images: [{ url: "data:image/png;base64,iVBORw0KGgoAAAANdGhpcmQ=" }], sync: { status: "failed", error: "附件待补传" } };
  let jobId;
  const response = call => {
    if (call.body?.jobId) jobId = call.body.jobId;
    const outcomes = [{ status: "fulfilled", index: 0, value: first },
      { status: "rejected", index: 1, reason: { message: "渲染失败" } },
      { status: "fulfilled", index: 2, value: call.path.endsWith("/sync-retry") ? { ...third, sync: { status: "success" } } : third }];
    return { job: { jobId, status: "success", result: { imageCount: 3, outcomes } } };
  };
  const f = await fixture(response, { configuration: { ...config, imageCounts: [1, 2, 3, 4] } });
  const modelField = f.node("studioOutputFields").children[0];
  assert.equal(modelField.dataset.outputParameter, "model");
  assert.equal(modelField.children[0].textContent, "模型");
  assert.equal(modelField.children[1], f.relightModelSelect);
  assert.equal(f.node("studioOutputSection").hidden, false);
  assert.equal(f.node("studioAdvancedPanel").hidden, true);
  f.relightModelSelect.value = "gptImage26Sunburst";
  await f.relightModelSelect.fire("change");
  await f.upload();
  f.node("studioImageCount").value = "3";
  await f.node("studioImageCount").fire("change");
  f.node("studioRenderStyle").value = "film";
  await f.node("studioRenderStyle").fire("change");
  f.node("studioPrompt").value = "保留木纹";
  await f.submit();
  const original = f.posts()[0].body.input;
  assert.equal(original.imageCount, 3);
  assert.equal(original.modelKey, "gptImage26Sunburst");
  const gallery = f.node("studioResultFrame");
  const [firstCard, failedCard, thirdCard] = gallery.children;
  assert.ok(gallery.classList.contains("result-gallery"));
  assert.ok(gallery.classList.contains("multiple"));
  assert.equal(cardImage(firstCard).src, first.images[0].url);
  assert.ok(failedCard.classList.contains("failed"));
  assert.equal(failedCard.children[1].children[0].textContent, "第 2 张");
  assert.equal(cardImage(thirdCard).src, third.images[0].url);
  const [identity, actions] = childWithClass(firstCard, "result-card-summary").children;
  assert.equal(identity.className, "result-card-title");
  assert.equal(identity.children[0].textContent, "GPT Image 2.6 Sunburst · 第 1 张");
  assert.equal(identity.children[1].textContent, "46.2 秒");
  assert.equal(childWithClass(thirdCard, "result-card-duration"), undefined);
  assert.equal(gallery.children.length, 3);
  assert.ok(!gallery.nextElementSibling?.classList.contains("result-specs-dock"));
  assert.equal(childWithClass(gallery, "result-batch-meta"), undefined);
  for (const card of [firstCard, thirdCard]) {
    const details = childWithClass(card, "result-receipt-details");
    assert.match(details.children[0].textContent, /^全部参数/);
    const image = cardImage(card);
    assert.doesNotMatch(childWithClass(card, "result-receipt-specs").textContent || "", /1024/);
    Object.assign(image, { naturalWidth: 960, naturalHeight: 540 });
    await image.fire("load");
    const rows = childWithClass(details, "result-receipt-parameters").children;
    const params = Object.fromEntries(rows.flatMap((row, index) => row.tagName === "dt" ? [[row.textContent, rows[index + 1].textContent]] : []));
    assert.equal(params.成图尺寸, "960 × 540");
    assert.equal(params.请求尺寸, "1024 × 592");
    assert.equal(params.格式, "PNG");
  }
  assert.equal(childWithClass(firstCard, "result-final-prompt").textContent, first.finalPrompt);
  assert.equal(childWithClass(thirdCard, "result-final-prompt"), undefined);
  const archive = childWithClass(actions, "result-card-sync");
  assert.equal(archive.children[1].textContent, "飞书记录");
  assert.equal(archive.children[1].href, first.sync.recordUrl);
  const thirdDownload = childWithClass(thirdCard, "result-image-download");
  assert.ok(thirdDownload.parentElement.classList.contains("result-image-download-surface"));
  await thirdDownload.fire("click");
  assert.equal(f.downloads[0].href, third.images[0].url);
  assert.match(f.downloads[0].download, /AI渲染台-3-/);
  await childWithClass(firstCard, "result-image-download").fire("click");
  assert.equal(f.downloads[1].href, first.images[0].url);
  assert.equal(archiveRetry(firstCard).hidden, true);
  assert.equal(archiveRetry(thirdCard).hidden, false);
  await archiveRetry(thirdCard).fire("click"); await f.settle();
  assert.deepEqual(f.calls.find(call => call.path.endsWith("/sync-retry")).body, { index: 3 });
  assert.equal(studioCard(f, 2), thirdCard);
  assert.equal(archiveStatus(thirdCard).textContent, "已同步飞书");

  await f.node("studioRemoveSource").fire("click");
  assert.equal(f.node("studioEmptyState").hidden, true);
  assert.equal(f.node("studioResultFrame").hidden, false);
  f.node("studioImageCount").value = "1";
  f.node("studioRenderStyle").value = "soft";
  await f.node("studioRenderStyle").fire("change");
  f.node("studioPrompt").value = "新要求";
  const reuse = childWithClass(thirdCard, "result-reuse-button");
  assert.equal(reuse.disabled, false);
  await reuse.fire("click");
  assert.equal(f.node("studioSourceThumbnail").src, source.dataUrl);
  assert.equal(f.node("studioPreviewPanel").hidden, false);
  assert.equal(f.node("studioImageCount").value, "3");
  assert.equal(f.relightModelSelect.value, "gptImage26Sunburst");
  assert.equal(f.node("studioRenderStyle").value, "film");
  assert.equal(f.node("studioPrompt").value, "保留木纹");
  assert.equal(f.posts().length, 1);
  await f.submit();
  assert.deepEqual(f.posts()[1].body.input, original);
});

test("POST校验拒绝后只GET核对不存在，解除等待并保留原图，不自动重提", async () => {
  const f = await fixture(async call => { throw new Error(call.method === "POST" ? "渲染配置已变更" : "AI渲染台任务不存在或已过期"); });
  await f.upload(); await f.submit();
  assert.equal(f.posts().length, 1);
  assert.equal(f.posts()[0].body.input.lightingPreset, null, "原光影默认不携带任何库卡");
  assert.equal(f.reads().length, 1);
  assert.equal(f.node("studioGenerate").disabled, false);
  assert.equal(f.node("studioSourceThumbnail").src, source.dataUrl);
  assert.equal(f.node("studioResume").hidden, true);
  assert.match(f.node("studioRequestError").textContent, /解除等待/);
  assert.equal(f.storage.size, 0);
});

test("POST响应未知且首次GET断网时锁住原job，手动检查恢复后始终只有一次生成POST", async () => {
  let jobId, reads = 0;
  const f = await fixture(async call => {
    if (call.method === "POST") { jobId = call.body.jobId; throw new Error("提交响应中断"); }
    if (++reads === 1) throw new Error("查询网络暂不可用");
    return { job: { jobId, status: "running", message: "正在校验渲染配置…" } };
  });
  await f.upload(); await f.submit();
  assert.equal(f.node("studioGenerate").disabled, true);
  assert.equal(f.node("studioResume").hidden, false);
  assert.equal(f.node("studioJobState").dataset.state, "unconfirmed");
  assert.equal(f.node("studioJobPlaceholder").hidden, true);
  assert.equal(f.node("studioJobMessage").classList.contains("generation-feedback-text"), false);
  assert.equal([...f.storage.values()][0], jobId);
  await f.node("studioResume").fire("click"); await f.settle();
  assert.equal(f.node("studioResume").hidden, true);
  assert.equal(f.node("studioJobState").dataset.state, "running");
  assert.equal(f.node("studioJobPlaceholder").hidden, false);
  assert.equal(f.node("studioJobMessage").textContent, "正在校验渲染配置…");
  assert.equal(f.node("studioGenerate").disabled, true);
  assert.equal(f.posts().length, 1);
  assert.equal(f.reads().length, 2);
  assert.equal(f.reads()[0].path, f.reads()[1].path, "恢复查询必须保持同一jobId");
});

test("图已生成仍继续GET同步pending到success，不重新提交生成或重载对比图片", async () => {
  let jobId, reads = 0;
  const recordUrl = "https://example.feishu.cn/base/base1?table=table1&record=record1";
  const f = await fixture(async call => {
    if (call.method === "POST") { jobId = call.body.jobId; return { job: { jobId, status: "running" } }; }
    reads += 1;
    return { job: { jobId, status: "success", result: { ...output, sync: { status: reads < 3 ? "pending" : "success", recordUrl: reads < 3 ? null : recordUrl } } } };
  });
  await f.upload(); await f.submit();
  assert.equal(f.node("studioJobPlaceholder").hidden, false);
  assert.equal(f.node("studioJobMessage").classList.contains("generation-feedback-text"), true);
  assert.deepEqual(f.reveals, []);
  await f.nextPoll();
  assert.equal(f.node("studioJobPlaceholder").hidden, true);
  assert.equal(f.node("studioGenerate").disabled, false, "归档期间应允许编辑下一次设置");
  const card = studioCard(f);
  const original = childWithClass(card, "result-before-image");
  const compare = childWithClass(card, "result-compare-button");
  const range = childWithClass(card, "result-comparison-range");
  assert.equal(archiveStatus(card).textContent, "飞书同步中");
  assert.equal(cardImage(card).src, output.images[0].url);
  await compare.fire("click");
  range.value = "73"; await range.fire("input");
  await f.nextPoll(); await f.nextPoll();
  assert.equal(f.posts().length, 1);
  assert.equal(f.reads().length, 3);
  assert.equal(studioCard(f), card);
  assert.equal(cardImage(card).srcWrites, 1);
  assert.deepEqual(f.reveals, [output.images[0].url]);
  assert.equal(original.srcWrites, 1);
  assert.equal(original.src, source.dataUrl);
  assert.equal(compare.ariaPressed, "true");
  assert.equal(range.value, "73", "同步更新不能重置用户选定的对比位置");
  const record = childWithClass(card, "result-record-link");
  assert.equal(record.href, recordUrl);
  assert.equal(record.hidden, false);
  assert.equal(archiveStatus(card).textContent, "已同步飞书");
  assert.equal([...f.timers.values()].filter(timer => timer.delay === 1800).length, 0);
});

test("大图对比使用冻结原图，恢复后仍可预览和查看原任务参数", async () => {
  const captured = { ...output, request: { ...output.request, lightingPreset: null, originalLights: { action: "darken", amount: 0.4 } },
    upstream: { metadata: { lightCount: 1, lights: [{ action: "brighten", type: "point", mode: "lightOnly", kelvin: 4100 }] } } };
  const f = await fixture(async call => ({ job: { jobId: call.body.jobId, status: "success", result: captured } }));
  await f.upload(); await f.submit();
  const card = studioCard(f);
  await childWithClass(card, "result-compare-button").fire("click");
  await cardImage(card).fire("click");
  const [opened] = f.viewerPreviews;
  assert.equal(opened.frame, childWithClass(card, "result-media"));
  assert.equal(opened.src, output.images[0].url);
  assert.equal(childWithClass(opened.comparison.media, "result-before-image").src, source.dataUrl);
  assert.ok(opened.comparison.media.classList.contains("comparison-active"));

  const savedJobId = f.posts()[0].body.jobId;
  const restored = await fixture(async () => ({ job: { jobId: savedJobId, status: "success", result: captured } }), { savedJobId });
  await restored.settle();
  await cardImage(studioCard(restored)).fire("click");
  assert.equal(restored.viewerPreviews[0].src, output.images[0].url);
  assert.equal(restored.viewerPreviews[0].comparison, null);
  const receipt = studioCard(restored);
  assert.equal(childWithClass(receipt, "result-receipt-details").children[0].textContent, "全部参数");
  const rows = childWithClass(receipt, "result-receipt-parameters").children;
  const params = Object.fromEntries(rows.flatMap((row, index) => row.tagName === "dt" ? [[row.textContent, rows[index + 1].textContent]] : []));
  assert.equal(params.渲染风格, "写实摄影");
  assert.equal(params.光影, "原光影");
  assert.equal(params.整体减弱幅度, "40%");
  assert.equal(params["标注 1"], "新增光源 · 点光源 · 只调整光照 · 色温 4100 K");
  assert.equal(params.模型原图, undefined, "无原图的历史任务不补当前草稿的文件名");
  assert.equal(childWithClass(receipt, "result-final-prompt"), undefined);
  assert.equal(restored.posts().length, 0);
});

test("归档失败的重试只发送sync-retry，页面恢复仍GET同一任务，不触碰图模型", async () => {
  let jobId, syncStatus = "failed", retried = false;
  const f = await fixture(async call => {
    if (call.path.endsWith("/sync-retry")) { retried = true; syncStatus = "pending"; }
    else if (call.method === "POST") jobId = call.body.jobId;
    return { job: { jobId, status: "success", result: { ...output, sync: { status: syncStatus, error: syncStatus === "failed" ? "附件上传失败" : null } } } };
  });
  await f.upload(); await f.submit();
  const card = studioCard(f);
  assert.equal(archiveRetry(card).hidden, false);
  await archiveRetry(card).fire("click"); await f.settle();
  assert.equal(retried, true);
  assert.equal(f.posts().length, 1);
  const retry = f.calls.find(call => call.path.endsWith("/sync-retry"));
  assert.equal(retry.method, "POST");
  assert.deepEqual(retry.body, {});
  f.windowEvents.get("pagehide")();
  assert.equal([...f.timers.values()].filter(timer => timer.delay === 1800).length, 0);
  syncStatus = "success"; f.windowEvents.get("pageshow")(); await f.settle();
  assert.equal(f.posts().length, 1);
  assert.equal(archiveStatus(card).textContent, "已同步飞书");
  assert.equal(cardImage(card).srcWrites, 1);
});

test("归档重试回包失联后仅核对原任务，保留成片和同步按钮焦点", async () => {
  let jobId, reads = 0, rejectRetry;
  const f = await fixture(async call => {
    if (call.path.endsWith("/sync-retry")) return new Promise((_resolve, reject) => { rejectRetry = reject; });
    if (call.method === "POST") jobId = call.body.jobId;
    else if (++reads === 1) throw new Error("暂时查不到原任务");
    const sync = { status: reads ? "success" : "failed",
      ...(reads ? { recordUrl: "https://example.feishu.cn/base/recovered" } : { error: "附件上传失败" }) };
    return { job: { jobId, status: "success", result: { ...output, sync } } };
  });
  await f.upload(); await f.submit();
  const card = studioCard(f);
  const retry = archiveRetry(card);
  const status = archiveStatus(card);
  retry.focus();
  assert.equal(retry.textContent, "重试同步");
  await retry.fire("click");
  await retry.fire("click");
  assert.equal(retry.getAttribute("aria-busy"), "true");
  assert.equal(retry.getAttribute("aria-disabled"), "true");
  assert.equal(retry.ownerDocument.activeElement, retry);
  assert.equal(f.calls.filter(call => call.path.endsWith("/sync-retry")).length, 1);
  rejectRetry(new Error("重试回包丢失"));
  await f.settle();
  assert.match(status.textContent, /^飞书同步待确认/);
  assert.equal(retry.textContent, "检查同步状态");
  assert.equal(retry.getAttribute("aria-busy"), null);
  assert.equal(retry.ownerDocument.activeElement, retry);
  assert.deepEqual(f.reads().map(call => call.path), [`/api/ai-render-studio/jobs/${jobId}`]);
  await retry.fire("click"); await f.settle();
  assert.equal(status.textContent, "已同步飞书");
  assert.equal(retry.hidden, true);
  assert.equal(retry.ownerDocument.activeElement, status);
  assert.equal(studioCard(f), card);
  assert.equal(cardImage(card).srcWrites, 1);
  assert.deepEqual(f.reads().map(call => call.path), Array(2).fill(`/api/ai-render-studio/jobs/${jobId}`));
  assert.equal(f.calls.filter(call => call.method === "POST").length, 2);
});

test("上传后显示原图，精细控光按需展开；选库卡与风格保留手动光源且只提交三字段身份", async () => {
  const f = await fixture(async call => ({ job: { jobId: call.body.jobId, status: "running" } }));
  assert.equal(f.node("studioEmptyState").hidden, false);
  assert.equal(f.node("studioSourcePreview").hidden, true);
  assert.equal(f.node("studioStageHeading"), undefined);
  assert.equal(f.node("studioPreviewActions").hidden, true);
  assert.equal(f.node("studioPreviewPanel").hidden, true);
  assert.equal(f.node("studioAdvancedPanel").hidden, true);
  assert.equal(f.node("studioAdvancedSection").hidden, true);
  await f.upload();
  assert.equal(f.node("studioEmptyState").hidden, true);
  assert.equal(f.node("studioSourcePreview").hidden, false);
  assert.equal(f.node("studioSourcePreview").src, source.dataUrl);
  assert.equal(f.node("studioAdvancedSection").hidden, false);
  assert.equal(f.node("studioPreviewPanel").hidden, true, "上传不强制进入控光编辑");
  await f.node("studioAdvancedToggle").fire("click");
  assert.equal(f.node("studioAdvancedPanel").hidden, false);
  assert.equal(f.node("studioPreviewActions").hidden, false);
  assert.equal(f.node("studioPreviewPanel").hidden, false);
  assert.equal(f.node("studioAdvancedToggle").hidden, true);
  assert.equal(f.node("studioReturnResult").getAttribute("aria-label"), "返回原图");
  const lights = [{ id: "light1", type: "point", action: "brighten", kelvin: 3000 }];
  f.setLights(lights);
  const card = config.lightingPresets[0];
  f.selectLighting({ mode: "preset", presetId: card.id, version: card.version, sha256: card.sha256, execution: "prompt-only" });
  await f.node("studioReturnResult").fire("click");
  assert.equal(f.node("studioAdvancedPanel").hidden, true);
  assert.equal(f.node("studioPreviewActions").hidden, true);
  assert.equal(f.node("studioResultPanel").hidden, false);
  assert.equal(f.node("studioSourcePreview").hidden, false);
  assert.equal(f.node("studioAdvancedToggle").hidden, false);
  f.node("studioRenderStyle").value = "cinematic"; await f.node("studioRenderStyle").fire("change");
  await f.submit();
  assert.equal(f.posts().length, 1);
  const submitted = f.posts()[0].body.input;
  assert.deepEqual(submitted.lightingPreset, { id: card.id, version: card.version, sha256: card.sha256 });
  assert.deepEqual(submitted.lights, lights);
  assert.equal(submitted.templateKey, "custom");
  assert.equal(submitted.renderStyle, "cinematic");
  assert.equal(submitted.referenceImages.length, 1, "库卡不作为第二张生图参考图提交");
});
