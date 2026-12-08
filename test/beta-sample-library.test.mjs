/**
 * [INPUT]: 依赖 node:test/assert、Beta 样本库控制器及最小 DOM/图片读取/飞书 API 替身
 * [OUTPUT]: 验证目录预读、切任务恢复草稿与房型、搜索不改批次、选集和异步隔离、跨功能复用、缺图守卫、启动提示，以及逐张上传、续传与回读，覆盖文件名展开和 Esc 收起
 * [POS]: test 的 Beta 浏览器样本生命周期行为测试，不读写真实飞书或调用生成服务
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import { createBetaSampleLibrary } from "../public/beta-sample-library.js";
import { assertBetaPanoramaSource } from "../public/beta-model-rules.js";

class Element {
  constructor() {
    this.children = [];
    this.dataset = {};
    this.listeners = new Map();
    const classes = new Set();
    this.classList = {
      add: (name) => classes.add(name), remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
      toggle(name, force = !classes.has(name)) { if (force) classes.add(name); else classes.delete(name); },
    };
    this.value = "";
    this.focusCount = 0;
    this.replaceCount = 0;
  }
  get options() { return this.children; }
  append(...children) { this.children.push(...children); }
  insertBefore(child, before) {
    if (this.children.includes(child)) this.removeChild(child);
    this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, child);
  }
  removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
  replaceChildren(...children) { this.children = children; this.replaceCount += 1; }
  setAttribute() {}
  focus() { this.focusCount += 1; }
  cloneNode() { return Object.assign(new Element(), { value: this.value, textContent: this.textContent }); }
  addEventListener(name, callback) {
    this.listeners.set(name, [...this.listeners.get(name) || [], callback]);
  }
  async dispatch(name, event = {}) {
    await Promise.all((this.listeners.get(name) || []).map((callback) => callback({ target: this, ...event })));
  }
}

function createElements() {
  return Object.fromEntries([
    "sampleSetSyncStatus", "sampleSetSelect", "sampleCount", "sampleList",
    "betaSampleSearch", "betaSampleSearchField", "betaSampleSearchSummary",
    "sampleSetReadState", "sampleSetReadMessage", "sampleSetReadDetail", "sampleSetRetryRead",
    "roomTypeSelect", "sampleSetLibraryPanel", "sampleSetCreatePanel", "sourceFilesField",
    "saveSampleSetButton", "cancelSampleSetButton", "newSampleSetButton",
    "sourceFilesInput", "sourceFilesDropZone", "sampleSetNameInput",
  ].map((name) => [name, new Element()]));
}

function imageSet(sampleSetId, featureMode, dimensions = { width: 1024, height: 768 }) {
  return { sampleSetId, featureMode, name: sampleSetId, sampleCount: 1,
    samples: [{ sampleId: `${sampleSetId}-sample`, image: {
      name: `${sampleSetId}.jpg`, type: "image/jpeg", size: 1024,
      previewUrl: `/api/beta/preview/${sampleSetId}`, ...dimensions,
    } }] };
}

function existingFixture(context, sampleSets, overrides = {}) {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: () => new Element(), createElementNS: () => new Element() };
  context.after(() => { globalThis.document = previousDocument; });
  const elements = createElements();
  const calls = [];
  const errors = [];
  const selections = [];
  const validations = [];
  const library = createBetaSampleLibrary({
    elements, onChange() {},
    onError: (error) => errors.push(error),
    onSelectionChange: (...selection) => selections.push(selection),
    readImage: overrides.readImage || (() => assert.fail("已有样本不能读取或重新上传原图")),
    validateSourceImage(featureMode, image) {
      validations.push({ featureMode, image });
      overrides.validateSourceImage?.(featureMode, image);
    },
    async api(path, options) {
      calls.push({ path, options });
      if (overrides.api) return overrides.api(path, options);
      assert.equal(options, undefined);
      if (path === "/api/beta/sample-sets") return { sampleSets };
      return { sampleSet: sampleSets.find((entry) => path.endsWith(`/${entry.sampleSetId}`)) };
    },
  });
  library.bind();
  return { calls, elements, errors, library, selections, validations };
}

async function until(predicate) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail("样本库状态未按预期完成");
}

test("样本名称过滤只控制可见卡片，批次范围和顺序仍用原样本 ID", async (context) => {
  const set = imageSet("living", "whiteModel");
  set.samples.push({
    sampleId: "kitchen-sample",
    image: { ...set.samples[0].image, name: "Kitchen.jpg" },
  });
  set.sampleCount = set.samples.length;
  const { elements, library } = existingFixture(context, [set]);
  await library.load("whiteModel");

  elements.betaSampleSearch.value = " KIT ";
  await elements.betaSampleSearch.dispatch("input");
  assert.deepEqual(elements.sampleList.children.map((card) => card.classList.contains("hidden")), [true, false]);
  assert.deepEqual(library.currentCases().map((entry) => entry.caseId), ["living-sample", "kitchen-sample"]);
  assert.equal(library.sampleCount(), 2);
  assert.equal(elements.betaSampleSearchSummary.textContent, "找到 1 / 2 个样本。本批仍使用全部 2 个样本。");

  elements.betaSampleSearch.value = "客厅";
  await elements.betaSampleSearch.dispatch("input");
  assert.equal(elements.betaSampleSearchSummary.textContent, "找到 0 / 2 个样本。本批仍使用全部 2 个样本。");
  assert.equal(library.isReady(), true);
  await library.setFeatureMode("imageOutpaint");
  assert.equal(elements.betaSampleSearch.value, "");
  assert.equal(elements.betaSampleSearchSummary.classList.contains("hidden"), true);
});

test("换样本集时旧卡立即离场，读取失败就地重读当前选集", async (context) => {
  const first = imageSet("原样本集", "whiteModel");
  const next = imageSet("精模测试集", "whiteModel");
  const requests = [];
  const { elements, library, selections } = existingFixture(context, [first, next], {
    api(path) {
      if (path === "/api/beta/sample-sets") return { sampleSets: [first, next] };
      if (path.endsWith(encodeURIComponent(first.sampleSetId))) return { sampleSet: first };
      assert.ok(path.endsWith(encodeURIComponent(next.sampleSetId)));
      return new Promise((resolve, reject) => requests.push({ resolve, reject }));
    },
  });
  await library.load("whiteModel");
  assert.equal(library.sampleCount(), 1);
  assert.equal(elements.sampleList.children.length, 1);
  elements.sampleSetSelect.value = next.sampleSetId;
  await elements.sampleSetSelect.dispatch("change");
  assert.equal(elements.sampleSetSelect.disabled, false);
  assert.equal(elements.sampleList.children.length, 0);
  assert.equal(library.isReady(), false);
  assert.equal(elements.sampleSetReadMessage.textContent, "正在读取「精模测试集」…");
  assert.equal(elements.sampleSetRetryRead.hidden, true);

  requests[0].reject(new Error("飞书暂不可用"));
  await until(() => elements.sampleSetRetryRead.hidden === false);
  assert.equal(elements.sampleSetReadDetail.textContent, "飞书暂不可用");
  assert.equal(elements.sampleSetSelect.options[1].selected, true);
  assert.equal(selections.length, 1);

  await elements.sampleSetRetryRead.dispatch("click");
  assert.equal(requests.length, 2);
  requests[1].resolve({ sampleSet: next });
  await until(() => library.isReady());
  assert.equal(elements.sampleSetReadState.hidden, true);
  assert.equal(library.activeSampleSetId(), next.sampleSetId);
  assert.deepEqual(library.sourceImages().map(({ name }) => name), ["精模测试集.jpg"]);
});

test("移除别的样本会保留已编辑卡片与房型输入节点", async (context) => {
  const set = imageSet("rooms", "emptyRoom");
  set.samples.push({ sampleId: "second", roomType: "其他", image: { ...set.samples[0].image, name: "second.jpg" } });
  const { elements, library } = existingFixture(context, [set]);
  await library.load("emptyRoom");
  const [first, second] = elements.sampleList.children;
  const detail = second.children[3].children[2];
  const filename = second.children[1].children[0];
  assert.equal(filename.title, "second.jpg");
  await filename.dispatch("click");
  assert.equal(filename.ariaExpanded, "true");
  detail.value = "衣帽间";
  await detail.dispatch("input");
  await first.children[2].dispatch("click");
  assert.equal(elements.sampleList.children.length, 1);
  assert.equal(elements.sampleList.children[0], second);
  assert.equal(second.children[3].children[2], detail);
  assert.equal(library.sourceImages()[0].roomTypeDetail, "衣帽间");
  assert.equal(filename.ariaExpanded, "true");
  await filename.dispatch("keydown", { key: "Escape", stopPropagation() {} });
  assert.equal(filename.ariaExpanded, "false");
  await second.children[2].dispatch("click");
  assert.equal(library.sampleCount(), 0);
});

test("24MB 样本草稿逐张上传且第二张失败后只续传剩余项", async (context) => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: () => new Element(), createElementNS: () => new Element() };
  context.after(() => { globalThis.document = previousDocument; });
  const elements = createElements();
  const calls = [];
  const fullReads = [];
  const previews = [];
  const errors = [];
  const stored = new Map();
  let apiActive = 0;
  let apiPeak = 0;
  let uploadFailure = true;
  let resolveSettled;
  let library;
  library = createBetaSampleLibrary({
    elements,
    onSelectionChange() {},
    onError: (error) => errors.push(error),
    onChange() {
      if (resolveSettled && !elements.saveSampleSetButton.disabled
        && ["success", "error"].includes(elements.sampleSetSyncStatus.dataset.state)) {
        resolveSettled();
        resolveSettled = null;
      }
    },
    async readImage(file, { previewOnly = false } = {}) {
      if (previewOnly) {
        previews.push(file.name);
        return { file, name: file.name, size: file.size, type: file.type, previewUrl: `blob:${file.name}` };
      }
      fullReads.push(file.name);
      return { name: file.name, size: file.size, type: file.type, dataUrl: `data:image/png;base64,${file.name}` };
    },
    async api(path, options = {}) {
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ path, body });
      apiActive += 1;
      apiPeak = Math.max(apiPeak, apiActive);
      try {
        await new Promise((resolve) => setImmediate(resolve));
        if (!options.method) return { sampleSets: [] };
        if (path === "/api/beta/sample-sets") {
          assert.deepEqual(body, { featureMode: "whiteModel", name: "大样本集" });
          return { sampleSet: { sampleSetId: "set-1", name: body.name, featureMode: body.featureMode } };
        }
        if (path.endsWith("/samples")) {
          assert.ok(body.image);
          assert.equal(body.samples, undefined);
          assert.equal(body.image.size, 8 * 1024 * 1024);
          assert.equal(library.isReady(), false);
          assert.equal(library.isBusy(), true);
          await library.setFeatureMode("free");
          assert.equal(library.sampleCount(), 3);
          if (body.image.name === "2.png" && uploadFailure) {
            uploadFailure = false;
            throw new Error("临时上传失败");
          }
          stored.set(body.sampleId, { sampleId: body.sampleId, image: {
            name: body.image.name, size: body.image.size, type: body.image.type,
            previewUrl: `/api/beta/sample-sets/set-1/samples/${body.sampleId}/preview`,
          } });
          return { sample: stored.get(body.sampleId) };
        }
        assert.ok(path.endsWith("/complete"));
        assert.deepEqual(new Set(body.sampleIds), new Set(stored.keys()));
        assert.equal(library.isReady(), false);
        return { sampleSet: {
          sampleSetId: "set-1", name: "大样本集", featureMode: "whiteModel", sampleCount: 3,
          samples: [...stored.values()],
        } };
      } finally {
        apiActive -= 1;
      }
    },
  });
  library.bind();
  await library.load("whiteModel");
  assert.equal(library.startBlockReason(), "请添加样本图片");
  elements.sampleSetNameInput.value = "大样本集";
  elements.sourceFilesInput.files = [1, 2, 3].map((number) => ({
    name: `${number}.png`, type: "image/png", size: 8 * 1024 * 1024, lastModified: number,
  }));
  await elements.sourceFilesInput.dispatch("change");
  assert.equal(library.sampleCount(), 3);
  assert.equal(library.startBlockReason(), "请先保存样本集");
  assert.deepEqual(previews, ["1.png", "2.png", "3.png"]);
  assert.deepEqual(fullReads, []);
  assert.ok(library.sourceImages().every((image) => image.file && !image.dataUrl));
  const draftIds = library.sourceImages().map((image) => image.sampleId);

  const save = async () => {
    const settled = new Promise((resolve) => { resolveSettled = resolve; });
    await elements.saveSampleSetButton.dispatch("click");
    await settled;
  };
  const previousRenderCount = elements.sampleList.replaceCount;
  const secondCard = elements.sampleList.children[1];
  await save();
  assert.equal(elements.sampleList.replaceCount, previousRenderCount);
  assert.equal(elements.sampleList.children[1], secondCard);
  assert.equal(library.isReady(), false);
  assert.equal(elements.sampleSetSyncStatus.textContent, "同步失败 · 1 / 3");
  assert.equal(library.startBlockReason(), "同步失败 · 1 / 3");
  assert.equal(elements.saveSampleSetButton.textContent, "继续保存");
  assert.equal(errors.length, 1);
  assert.deepEqual(fullReads, ["1.png", "2.png"]);
  assert.equal(elements.sourceFilesInput.disabled, true);
  elements.sourceFilesInput.files = [{
    name: "4.png", type: "image/png", size: 8 * 1024 * 1024, lastModified: 4,
  }];
  await elements.sourceFilesInput.dispatch("change");
  assert.equal(library.sampleCount(), 3);
  assert.deepEqual(previews, ["1.png", "2.png", "3.png"]);
  assert.deepEqual(library.sourceImages().map((image) => image.sampleId), draftIds);
  await library.setFeatureMode("imageOutpaint");
  assert.equal(library.sampleCount(), 0);
  await library.setFeatureMode("whiteModel");
  assert.deepEqual(library.sourceImages().map((image) => image.sampleId), draftIds);
  assert.equal(elements.sampleSetSyncStatus.textContent, "同步失败 · 1 / 3");
  assert.equal(elements.saveSampleSetButton.textContent, "继续保存");
  await save();

  assert.equal(apiPeak, 1);
  assert.equal(calls.filter((call) => call.path === "/api/beta/sample-sets" && call.body).length, 1);
  const uploads = calls.filter((call) => call.path.endsWith("/samples"));
  assert.deepEqual(uploads.map((call) => call.body.image.name), ["1.png", "2.png", "2.png", "3.png"]);
  assert.equal(uploads[1].body.sampleId, uploads[2].body.sampleId);
  assert.deepEqual(fullReads, ["1.png", "2.png", "2.png", "3.png"]);
  assert.equal(library.isReady(), true);
  assert.equal(library.startBlockReason(), "");
  assert.equal(library.activeSampleSetId(), "set-1");
  assert.deepEqual(library.currentCases().map((sample) => sample.caseId), draftIds);
  assert.ok(library.currentCases().every((sample) => sample.referenceImages.length === 0));
  assert.ok(library.sourceImages().every((image) => !image.file && !image.dataUrl && image.previewUrl));
  assert.equal(elements.sampleSetSyncStatus.textContent, "已同步飞书");
});

test("已有空房样本只读元信息，旧样本缺房型可在本次补选", async (context) => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: () => new Element(), createElementNS: () => new Element() };
  context.after(() => { globalThis.document = previousDocument; });
  const elements = createElements();
  const calls = [];
  const sampleSet = {
    sampleSetId: "existing", featureMode: "emptyRoom", name: "原样本", sampleCount: 1,
    samples: [{ sampleId: "existing-1", image: {
      name: "space.jpg", size: 7 * 1024 * 1024, type: "image/jpeg", previewUrl: "/api/beta/preview/existing-1",
    } }],
  };
  const library = createBetaSampleLibrary({
    elements, onChange() {}, onError: assert.fail,
    readImage() { assert.fail("已有样本不应在浏览器读取原图"); },
    async api(path) {
      calls.push(path);
      return path === "/api/beta/sample-sets" ? { sampleSets: [sampleSet] } : { sampleSet };
    },
  });
  await library.load("emptyRoom");
  assert.deepEqual(calls, ["/api/beta/sample-sets", "/api/beta/sample-sets/existing"]);
  const preview = elements.sampleList.children[0].children[0];
  assert.equal(preview.src, "/api/beta/preview/existing-1");
  assert.equal(preview.loading, "lazy");
  assert.throws(() => library.assertRoomTypes(), /第 1 张样本选择房间类型/);
  const roomField = elements.sampleList.children[0].children.at(-1);
  const select = roomField.children[1];
  const detail = roomField.children[2];
  select.value = "其他";
  await select.dispatch("change");
  assert.throws(() => library.assertRoomTypes(), /具体空间类型/);
  detail.value = "衣帽间";
  await detail.dispatch("input");
  library.assertRoomTypes();
  assert.deepEqual(library.currentCases({ commonPrompt: "暖色" }), [{
    caseId: "existing-1", label: "space.jpg", roomType: "其他", roomTypeDetail: "衣帽间",
    prompt: "暖色", referenceImages: [],
  }]);
});

test("新全景样本拒绝非 2:1 且释放预览，正确图片仍可加入逐张上传草稿", async (context) => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: () => new Element(), createElementNS: () => new Element() };
  context.after(() => { globalThis.document = previousDocument; });
  const elements = createElements();
  const errors = [];
  const revoked = [];
  context.mock.method(URL, "revokeObjectURL", (url) => revoked.push(url));
  const library = createBetaSampleLibrary({
    elements, onChange() {}, onError: (error) => errors.push(error),
    validateSourceImage: assertBetaPanoramaSource,
    async api(path, options) {
      assert.equal(path, "/api/beta/sample-sets");
      assert.equal(options, undefined);
      return { sampleSets: [] };
    },
    async readImage(file, { previewOnly }) {
      assert.equal(previewOnly, true);
      return { ...file, file, previewUrl: `blob:${file.name}` };
    },
  });
  library.bind();
  await library.load("panoramaEnhancement");
  elements.sourceFilesInput.files = [{ name: "square.png", width: 1024, height: 1024, size: 100 }];
  await elements.sourceFilesInput.dispatch("change");
  assert.equal(library.sampleCount(), 0);
  assert.match(errors[0].message, /square.png 必须是 2:1/);
  assert.deepEqual(revoked, ["blob:square.png"]);
  elements.sourceFilesInput.files = [{ name: "panorama.png", width: 2048, height: 1024, size: 100 }];
  await elements.sourceFilesInput.dispatch("change");
  assert.equal(library.sampleCount(), 1);
  assert.equal(library.sourceImages()[0].name, "panorama.png");
  assert.equal(library.isReady(), false);
});

test("图像功能可选全部已有图像集，加载保留原ID且不读取或复制原件", async (context) => {
  const white = imageSet("white-set", "whiteModel");
  const effect = imageSet("effect-set", "effectBeautification");
  const free = { sampleSetId: "free-set", featureMode: "free", name: "提示词", sampleCount: 1,
    samples: [{ sampleId: "prompt-1", prompt: "客厅" }] };
  const { library, calls, elements, selections, validations } = existingFixture(context, [white, free, effect]);
  await library.load("imageOutpaint");
  assert.deepEqual(elements.sampleSetSelect.options.map((option) => option.value), ["white-set", "effect-set"]);
  assert.equal(elements.sampleSetCreatePanel.classList.contains("hidden"), true);
  assert.equal(library.activeSampleSetId(), "white-set");
  assert.equal(library.currentCases()[0].caseId, "white-set-sample");
  assert.equal(library.sourceImages()[0].previewUrl, white.samples[0].image.previewUrl);
  assert.equal(library.sourceImages()[0].dataUrl, undefined);
  assert.equal(validations[0].featureMode, "imageOutpaint");
  assert.deepEqual(selections[0], ["imageOutpaint", "white-set"]);
  await library.setFeatureMode("imageOutpaint", "effect-set");
  assert.equal(library.currentCases()[0].caseId, "effect-set-sample");
  assert.equal(effect.featureMode, "effectBeautification");
  assert.ok(calls.every((call) => call.options === undefined));
});

test("默认按已保存选择、同功能来源、其他图像集恢复，功能间各自记忆选择", async (context) => {
  const white = imageSet("white-set", "whiteModel");
  const effect = imageSet("effect-set", "effectBeautification");
  const own = imageSet("outpaint-set", "imageOutpaint");
  const { library } = existingFixture(context, [white, effect, own]);
  await library.load("imageOutpaint", "effect-set");
  assert.equal(library.activeSampleSetId(), "effect-set");
  await library.setFeatureMode("whiteModel");
  assert.equal(library.activeSampleSetId(), "white-set");
  await library.setFeatureMode("imageOutpaint");
  assert.equal(library.activeSampleSetId(), "effect-set");
  await library.setFeatureMode("imageOutpaint", "removed-set");
  assert.equal(library.activeSampleSetId(), "outpaint-set");
  await library.setFeatureMode("refinedModel");
  assert.equal(library.activeSampleSetId(), "white-set");
});

test("自由生图跨来源复用原图和旧文字样本，整批使用同一条完整提示词", async (context) => {
  const image = imageSet("image-set", "whiteModel");
  const other = imageSet("other-image", "emptyRoom", { width: 720, height: 1280 });
  image.samples.push(other.samples[0]);
  image.sampleCount = 2;
  const freeImage = { ...imageSet("free-image", "free"), sampleType: "image" };
  const free = { sampleSetId: "free-set", featureMode: "free", name: "旧文字样本", sampleCount: 2,
    samples: [{ sampleId: "prompt-1", prompt: "暖色卧室" }, { sampleId: "prompt-2", prompt: "浅色客厅" }] };
  const { library, elements } = existingFixture(context, [image, free, freeImage]);
  const commonPrompt = "保留原图结构与机位。\n\n所有光源统一为自然柔光。";
  const freeReference = { name: "共用参考图.png", width: 800, height: 600 };
  await library.load("free", "image-set");
  assert.equal(library.activeSampleSetId(), "image-set");
  assert.deepEqual(elements.sampleSetSelect.options.map((option) => option.value), ["image-set", "free-set", "free-image"]);
  assert.equal(library.usesTextSamples(), false);
  const imageCases = library.currentCases({ commonPrompt, freeReference });
  assert.deepEqual(imageCases.map((sample) => sample.caseId), ["image-set-sample", "other-image-sample"]);
  assert.deepEqual(imageCases.map((sample) => sample.label), ["image-set.jpg", "other-image.jpg"]);
  assert.ok(imageCases.every((sample) => sample.prompt === commonPrompt && !sample.referenceImages.length));
  assert.deepEqual(imageCases.map(({ sourceImage: { width, height } }) => ({ width, height })),
    [{ width: 1024, height: 768 }, { width: 720, height: 1280 }]);
  assert.deepEqual(library.sourceDimensions(freeReference), [{ width: 1024, height: 768 }, { width: 720, height: 1280 }]);

  await library.setFeatureMode("free", "free-set");
  assert.equal(library.usesTextSamples(), true);
  assert.deepEqual(library.sourceDimensions(freeReference), [{ width: 800, height: 600 }]);
  const textCases = library.currentCases({ commonPrompt, freeReference });
  assert.deepEqual(textCases.map((sample) => sample.caseId), ["prompt-1", "prompt-2"]);
  assert.deepEqual(textCases.map((sample) => sample.label), ["样本 1", "样本 2"]);
  for (const sample of textCases) {
    assert.equal(sample.prompt, commonPrompt);
    assert.deepEqual(sample.referenceImages, [freeReference]);
  }
  await library.setFeatureMode("imageOutpaint", "free-image");
  assert.equal(library.activeSampleSetId(), "free-image");
  assert.deepEqual(elements.sampleSetSelect.options.map((option) => option.value), ["image-set", "free-image"]);
});

test("只有无兼容集才自动新建，自由生图新集标为图片集并复用上传流程", async (context) => {
  const free = { sampleSetId: "free-set", featureMode: "free", name: "提示词", sampleCount: 1,
    samples: [{ sampleId: "prompt-1", prompt: "客厅" }] };
  let uploaded;
  const sampleSet = { sampleSetId: "new-free-image", featureMode: "free", name: "自由生图样本", sampleType: "image", sampleCount: 1 };
  const { library, elements, calls } = existingFixture(context, [free], {
    async readImage(file, { previewOnly = false } = {}) {
      return previewOnly ? { ...file, file, previewUrl: "blob:sample", width: 800, height: 600 }
        : { ...file, width: 800, height: 600, dataUrl: "data:image/png;base64,AA==" };
    },
    async api(path, options) {
      if (path === "/api/beta/sample-sets" && !options) return { sampleSets: [free] };
      if (!options) return { sampleSet: free };
      const body = JSON.parse(options.body);
      if (path === "/api/beta/sample-sets") {
        assert.deepEqual(body, { featureMode: "free", name: "自由生图样本", sampleType: "image" });
        return { sampleSet };
      }
      if (path.endsWith("/samples")) {
        assert.equal(body.prompt, undefined);
        uploaded = { sampleId: body.sampleId, image: { ...body.image, dataUrl: undefined, previewUrl: "/preview/new" } };
        return { sample: uploaded };
      }
      assert.ok(path.endsWith("/complete"));
      return { sampleSet: { ...sampleSet, samples: [uploaded] } };
    },
  });
  await library.load("imageOutpaint");
  assert.equal(elements.sampleSetCreatePanel.classList.contains("hidden"), false);
  await library.setFeatureMode("free");
  assert.equal(elements.sampleSetCreatePanel.classList.contains("hidden"), true);
  await elements.newSampleSetButton.dispatch("click");
  assert.equal(elements.sourceFilesField.classList.contains("hidden"), false);
  elements.sampleSetNameInput.value = "自由生图样本";
  elements.sourceFilesInput.files = [{ name: "new.png", type: "image/png", size: 100 }];
  await elements.sourceFilesInput.dispatch("change");
  const draftId = library.sourceImages()[0].sampleId;
  await elements.saveSampleSetButton.dispatch("click");
  await until(() => library.isReady());
  assert.equal(library.activeSampleSetId(), "new-free-image");
  assert.equal(library.currentCases()[0].caseId, draftId);
  assert.equal(library.usesTextSamples(), false);
  assert.equal(calls.filter((call) => call.options?.method === "POST").length, 3);
});

test("跨功能加载按目标全景校验已有元数据，缺尺寸旧集不下载原件并留给执行期校验", async (context) => {
  const square = imageSet("square", "whiteModel", { width: 1024, height: 1024 });
  const old = imageSet("old", "effectBeautification", {});
  const { library, errors, validations } = existingFixture(context, [square, old], {
    validateSourceImage: assertBetaPanoramaSource,
  });
  await library.load("panoramaEnhancement", "square");
  assert.equal(library.isReady(), false);
  assert.match(errors[0].message, /square.jpg 必须是 2:1/);
  assert.equal(validations[0].featureMode, "panoramaEnhancement");
  await library.setFeatureMode("panoramaEnhancement", "old");
  assert.equal(library.isReady(), true);
  assert.equal(library.currentCases()[0].caseId, "old-sample");
});

test("空房可复用其他图像集并只在本次补房型，不修改来源元信息", async (context) => {
  const source = imageSet("shared", "whiteModel");
  const { library, elements, calls } = existingFixture(context, [source]);
  await library.load("emptyRoom");
  assert.throws(() => library.assertRoomTypes(), /房间类型/);
  const field = elements.sampleList.children[0].children.at(-1);
  field.children[1].value = "卧室";
  await field.children[1].dispatch("change");
  library.assertRoomTypes();
  assert.equal(library.currentCases()[0].roomType, "卧室");
  assert.equal(source.samples[0].roomType, undefined);
  assert.equal(source.featureMode, "whiteModel");
  assert.ok(calls.every((call) => call.options === undefined));
});

test("重复选择或切换回任务保留本次空房补选，显式目录刷新重新读取元数据", async (context) => {
  const source = imageSet("shared", "whiteModel");
  const { library, elements, calls } = existingFixture(context, [source]);
  await library.load("emptyRoom");
  const field = elements.sampleList.children[0].children.at(-1);
  field.children[1].value = "卧室";
  await field.children[1].dispatch("change");
  const callsBefore = calls.length;
  await library.setFeatureMode("emptyRoom", "shared");
  assert.equal(calls.length, callsBefore);
  assert.equal(library.currentCases()[0].roomType, "卧室");
  await library.setFeatureMode("roomRenovation", "shared");
  assert.equal(library.currentCases()[0].roomType, undefined);
  await library.setFeatureMode("emptyRoom", "shared");
  assert.equal(library.currentCases()[0].roomType, "卧室");
  await library.load("emptyRoom", "shared");
  assert.equal(calls.length, callsBefore + 4);
  assert.equal(library.currentCases()[0].roomType, undefined);
  assert.throws(() => library.assertRoomTypes(), /房间类型/);
});

test("新建样本草稿按任务恢复名称、原图和房型，切换与目录刷新只读", async (context) => {
  const source = imageSet("shared", "whiteModel");
  const revoked = [];
  context.mock.method(URL, "revokeObjectURL", (url) => revoked.push(url));
  const { library, elements, calls } = existingFixture(context, [source], {
    readImage(file, { previewOnly }) {
      assert.equal(previewOnly, true);
      return { ...file, file, previewUrl: `blob:${file.name}` };
    },
  });
  await library.load("emptyRoom");
  await elements.newSampleSetButton.dispatch("click");
  elements.sampleSetNameInput.value = " 空房草稿 ";
  elements.sourceFilesInput.files = [{ name: "room.png", type: "image/png", size: 100 }];
  await elements.sourceFilesInput.dispatch("change");
  const draft = library.sourceImages()[0];
  const field = elements.sampleList.children[0].children.at(-1);
  field.children[1].value = "其他";
  await field.children[1].dispatch("change");
  field.children[2].value = "衣帽间";
  await field.children[2].dispatch("input");

  await library.setFeatureMode("whiteModel");
  assert.equal(library.activeSampleSetId(), "shared");
  assert.equal(elements.sampleSetNameInput.value, "");
  await elements.newSampleSetButton.dispatch("click");
  elements.sampleSetNameInput.value = "白模草稿";

  const focusBeforeRestore = elements.sampleSetNameInput.focusCount;
  await library.setFeatureMode("emptyRoom", "shared");
  assert.equal(library.isReady(), false);
  assert.equal(library.activeSampleSetId(), "");
  assert.equal(elements.sampleSetCreatePanel.classList.contains("hidden"), false);
  assert.equal(elements.sampleSetNameInput.focusCount, focusBeforeRestore);
  assert.equal(elements.sampleSetNameInput.value, " 空房草稿 ");
  assert.equal(library.sourceImages()[0], draft);
  assert.equal(library.currentCases()[0].roomType, "其他");
  assert.equal(library.currentCases()[0].roomTypeDetail, "衣帽间");
  assert.deepEqual(revoked, []);

  await library.load("emptyRoom", "shared");
  assert.equal(library.sourceImages()[0], draft);
  await library.setFeatureMode("whiteModel");
  assert.equal(elements.sampleSetNameInput.value, "白模草稿");
  assert.equal(library.sampleCount(), 0);
  await library.setFeatureMode("emptyRoom");
  await elements.cancelSampleSetButton.dispatch("click");
  await until(() => library.isReady());
  assert.equal(library.activeSampleSetId(), "shared");
  assert.deepEqual(revoked, ["blob:room.png"]);
  assert.ok(calls.every((call) => call.options === undefined));
});

test("样本目录读取完成后仍保持未选任务", async (context) => {
  const white = imageSet("white", "whiteModel");
  const { library, calls, elements, selections } = existingFixture(context, [white]);
  await library.load("");
  assert.deepEqual(calls.map((call) => call.path), ["/api/beta/sample-sets"]);
  assert.deepEqual(selections, []);
  assert.equal(library.activeSampleSetId(), "");
  assert.equal(library.isReady(), false);
  assert.equal(elements.sampleSetCreatePanel.classList.contains("hidden"), true);
  assert.equal(elements.sampleSetNameInput.focusCount, 0);

  await library.setFeatureMode("whiteModel");
  assert.equal(library.activeSampleSetId(), "white");
});

test("未选任务时可在目录读取期间选任务，返回后只加载该任务且不会抢焦点", async (context) => {
  const white = imageSet("white", "whiteModel");
  let releaseCatalog;
  const { library, calls, elements, selections } = existingFixture(context, [white], {
    async api(path) {
      if (path === "/api/beta/sample-sets") return new Promise((resolve) => { releaseCatalog = resolve; });
      return { sampleSet: white };
    },
  });
  const boot = library.load("");
  await until(() => Boolean(releaseCatalog));
  assert.equal(library.isBusy(), false);
  assert.equal(library.isMutating(), false);
  assert.equal(library.activeSampleSetId(), "");
  assert.equal(elements.sampleSetCreatePanel.classList.contains("hidden"), true);
  assert.deepEqual(selections, []);
  assert.deepEqual(calls.map((call) => call.path), ["/api/beta/sample-sets"]);
  await library.setFeatureMode("whiteModel", "white");
  releaseCatalog({ sampleSets: [white] });
  await boot;
  assert.equal(library.activeSampleSetId(), "white");
  assert.deepEqual(selections, [["whiteModel", "white"]]);
  assert.equal(elements.sampleSetNameInput.focusCount, 0);
});

test("功能切换后旧详情响应不会覆盖新目标和选集", async (context) => {
  const white = imageSet("white", "whiteModel");
  const effect = imageSet("effect", "effectBeautification");
  let releaseWhite;
  const { library, calls, selections } = existingFixture(context, [white, effect], {
    async api(path) {
      if (path === "/api/beta/sample-sets") return { sampleSets: [white, effect] };
      if (path.endsWith("/white")) return new Promise((resolve) => { releaseWhite = resolve; });
      return { sampleSet: effect };
    },
  });
  const firstLoad = library.load("whiteModel");
  await until(() => calls.some((call) => call.path.endsWith("/white")));
  await library.setFeatureMode("imageOutpaint", "effect");
  releaseWhite({ sampleSet: white });
  await firstLoad;
  assert.equal(library.activeSampleSetId(), "effect");
  assert.equal(library.currentCases()[0].caseId, "effect-sample");
  assert.deepEqual(selections, [["imageOutpaint", "effect"]]);
});

test("目录读取时切换功能沿最新目标与保存ID加载，不退回初始功能", async (context) => {
  const white = imageSet("white", "whiteModel");
  const effect = imageSet("effect", "effectBeautification");
  let releaseCatalog;
  const { library, selections } = existingFixture(context, [white, effect], {
    async api(path) {
      if (path === "/api/beta/sample-sets") return new Promise((resolve) => { releaseCatalog = resolve; });
      return { sampleSet: effect };
    },
  });
  const firstLoad = library.load("whiteModel");
  await until(() => Boolean(releaseCatalog));
  await library.setFeatureMode("imageOutpaint", "effect");
  releaseCatalog({ sampleSets: [white, effect] });
  await firstLoad;
  assert.equal(library.activeSampleSetId(), "effect");
  assert.deepEqual(selections, [["imageOutpaint", "effect"]]);
});

test("复用集任何一行缺图片或旧提示词均整集阻断，不静默跳过部分样本", async (context) => {
  const image = imageSet("broken-image", "whiteModel");
  image.samples.push({ sampleId: "missing-image" });
  image.sampleCount = 2;
  const free = { sampleSetId: "broken-free", featureMode: "free", name: "提示词", sampleCount: 2,
    samples: [{ sampleId: "prompt-1", prompt: "客厅" }, { sampleId: "prompt-2", prompt: " " }] };
  const { library, errors } = existingFixture(context, [image, free]);
  await library.load("imageOutpaint");
  assert.equal(library.isReady(), false);
  assert.equal(library.sampleCount(), 0);
  assert.match(errors[0].message, /第 2 条样本缺少图片/);
  image.samples[1].image = {};
  await library.setFeatureMode("imageOutpaint");
  assert.equal(library.isReady(), false);
  assert.equal(library.sampleCount(), 0);
  assert.match(errors[1].message, /图片类型无效/);
  await library.setFeatureMode("free", "broken-image");
  assert.equal(library.isReady(), false);
  assert.equal(library.sampleCount(), 0);
  assert.match(errors[2].message, /第 2 条样本缺少图片/);
  await library.setFeatureMode("free", "broken-free");
  assert.equal(library.isReady(), false);
  assert.equal(library.sampleCount(), 0);
  assert.match(errors[3].message, /第 2 条样本缺少提示词/);
});
