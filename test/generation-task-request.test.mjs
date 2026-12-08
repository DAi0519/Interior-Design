/**
 * [INPUT]: 依赖效果图美化新增光影身份投影、node:test/assert、node:fs、工作台入口/状态编排器/连接中心飞书同步合同状态/生成输入映射器、模型目录与 generation-task-request.js 的加载文案/批任务请求组装
 * [OUTPUT]: 校验空房标注的版本门禁、草稿恢复、任务隔离、单份共享与回执，以及空房参考图的 v34 请求和显示名称；保障旧房和空房进度文案、美化与全景组合按场景投影、飞书准入、默认模型/PNG 和总张数文案
 * [POS]: test 的生成任务请求测试，不发送真实生图请求
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  beautificationItemsForSelection,
  buildGenerationJobRequest,
  generationItemsForSelection,
  generationLoadingCopy,
  panoramaItemsForSelection,
} from "../public/generation-task-request.js";
import { publicModelCatalog } from "../src/model-config.mjs";
import { buildGenerationInput } from "../public/generation-input.js";
import { generationResultParameters } from "../public/result-parameters.js";
import { EFFECT_BEAUTIFICATION_ATMOSPHERES } from "../public/effect-beautification-controls.js";
import { emptyRoomAnnotationAvailability } from "../public/empty-room-annotation-control.js";
import { bindWorkbenchGenerationDraft } from "../public/workbench-generation-draft.js";

test("只给空房设计提交一份图形、涂色和文字标注，原图仍是独立附件", () => {
  const models = publicModelCatalog().filter(({ key }) => ["aiTextureEnhancement", "gptImage26Sunburst"].includes(key));
  const image = { dataUrl: "data:image/png;base64,AA==", name: "room.png", type: "image/png", size: 1 };
  const emptyRoomAnnotations = [
    { kind: "polygon", points: [{ x: 0.1, y: 0.3 }, { x: 0.65, y: 0.4 }, { x: 0.6, y: 0.8 }],
      name: "备餐区", label: "靠墙放餐边柜" },
    { kind: "freehand", color: "blue", strokes: [[{ x: 0.1, y: 0.4 }, { x: 0.2, y: 0.5 }], [{ x: 0.6, y: 0.8 }]],
      strokeWidths: [0.01, 0.09], name: "照明", label: "放两盏落地灯" },
    { kind: "text", points: [{ x: 0.25, y: 0.5 }], label: "保留窗前动线" },
  ];
  const common = { model: models[0], referenceImages: [image], prompt: { free: "留出走道" },
    renderMode: { mode: "smart-default" }, ratio: "4:3", ratioMode: "manual", resolution: "1K" };
  const baseInput = buildGenerationInput({ ...common, featureMode: "emptyRoom", emptyRoomAnnotations });
  const request = buildGenerationJobRequest({ baseInput, featureMode: "emptyRoom", models });
  assert.equal(request.items.length, 2);
  assert.deepEqual(request.sharedInput.referenceImages, [image]);
  assert.deepEqual(request.sharedInput.emptyRoomAnnotations, emptyRoomAnnotations);
  assert.ok(request.items.every(({ input }) => !("emptyRoomAnnotations" in input)));
  for (const featureMode of ["whiteModel", "roomRenovation", "free"]) {
    assert.ok(!("emptyRoomAnnotations" in buildGenerationInput({ ...common, featureMode, emptyRoomAnnotations })));
  }
  assert.ok(!("emptyRoomAnnotations" in buildGenerationInput({ ...common, featureMode: "emptyRoom", emptyRoomAnnotations: [] })));

  const result = { emptyRoomAnnotations, request: { emptyRoomAnnotationGuide: { usedForImageGeneration: false } } };
  const receipt = Object.fromEntries(generationResultParameters(result, { emptyRoomAnnotations: [] }, "emptyRoom"));
  assert.equal(receipt["空房标注"], "多边形 · 备餐区 · 靠墙放餐边柜；蓝色涂色 · 2 笔 · 照明 · 放两盏落地灯；文字 · 保留窗前动线");
  assert.equal(receipt["标注用法"], "Prompt Agent 将标注转为位置描述");
});

test("空房风格参考图维持 v34 请求，回执按冻结的参考图显示风格来源", () => {
  const source = { dataUrl: "data:image/png;base64,AA==", name: "room.png", type: "image/png", size: 1 };
  const style = { ...source, name: "style.png" };
  const input = buildGenerationInput({ featureMode: "emptyRoom", model: publicModelCatalog()[0],
    referenceImages: [source], styleReferenceImages: [style], renderMode: { mode: "smart-default", agentVersion: 34 },
    ratio: "4:3", resolution: "1K", prompt: { free: "" } });
  assert.equal(input.renderMode, "smart-default");
  assert.equal(input.emptyRoomSmartDefaultVersion, 34);
  assert.deepEqual(input.styleReferenceImages, [style]);

  const modeLabel = (result, snapshot, featureMode = "emptyRoom") =>
    Object.fromEntries(generationResultParameters(result, snapshot, featureMode))["设计模式"];
  assert.equal(modeLabel({}, input), "参考图风格");
  assert.equal(modeLabel({ renderMode: "smart-default", request: { styleReferenceImages: [style] } }, {}), "参考图风格");
  assert.equal(modeLabel({ renderMode: "smart-default", request: { referenceImages: [source, style] } }, {}), "智能默认");
  assert.equal(modeLabel({ renderMode: "smart-default" }, input, "roomRenovation"), "智能默认");
});

test("空房旧涂色草稿按原形恢复，新色组保留所有笔画并按服务版本提交", async t => {
  const featureMode = "emptyRoom";
  const source = { id: "source-1", dataUrl: "data:image/png;base64,AA==" };
  const firstStroke = [{ x: 0.2, y: 0.5 }, { x: 0.3, y: 0.5 }];
  const secondStroke = [{ x: 0.6, y: 0.7 }, { x: 0.7, y: 0.7 }];
  const legacy = { kind: "freehand", points: firstStroke, label: "保留桌面" };
  const group = { kind: "freehand", color: "orange", strokes: [firstStroke, secondStroke], label: "更换墙面" };
  const dots = { ...group, color: "purple", strokes: [[{ x: 0.5, y: 0.3 }]], label: "增加壁灯" };
  const note = { kind: "text", points: [{ x: 0.55, y: 0.6 }], label: "保留窗前动线" };
  const varied = { ...group, strokeWidths: [0.01, 0.09] };
  assert.equal(emptyRoomAnnotationAvailability([]), null);
  assert.match(emptyRoomAnnotationAvailability([legacy]), /重新启动/);
  assert.equal(emptyRoomAnnotationAvailability([legacy], 2), null);
  assert.match(emptyRoomAnnotationAvailability([legacy, group], 2), /彩色涂色标注.*重启/);
  assert.equal(emptyRoomAnnotationAvailability([legacy, group], 3), null);
  assert.match(emptyRoomAnnotationAvailability([legacy, group, dots], 2), /点状涂色标注.*重启/);
  assert.match(emptyRoomAnnotationAvailability([legacy, group, dots], 3), /点状涂色标注.*重启/);
  assert.equal(emptyRoomAnnotationAvailability([legacy, group, dots], 4), null);
  assert.match(emptyRoomAnnotationAvailability([legacy, group, dots, note], 4), /文字标注.*重启/);
  assert.equal(emptyRoomAnnotationAvailability([legacy, group, dots, note], 5), null);
  assert.match(emptyRoomAnnotationAvailability([legacy, dots, varied], 4), /粗细.*重启/);
  assert.match(emptyRoomAnnotationAvailability([legacy, dots, note, varied], 5), /粗细.*重启/);
  assert.equal(emptyRoomAnnotationAvailability([legacy, dots, note, varied], 6), null);

  const drafts = new Map([["legacy", { mode: featureMode, baseInput: { emptyRoomAnnotations: [legacy] },
    request: { sharedInput: { featureMode }, items: [{}] }, comparisonImage: source, references: [source], styles: [] }]]);
  const promptInput = new EventTarget();
  const previousDocument = globalThis.document;
  globalThis.document = { querySelector: () => new EventTarget() };
  t.after(() => { globalThis.document = previousDocument; });
  const restoreCalls = [];
  const getContext = () => ({
    state: { featureMode }, elements: { promptInput }, imageTools: { forMode: () => null },
    referenceUpload: { images: () => [source], restore: images => restoreCalls.push(images) },
    styleReferenceUpload: { images: () => [], restore() {} },
    emptyRoomType: { restore() {} }, emptyRoomAnnotation: { restore: marks => restoreCalls.push(marks) },
    view: () => ({ stage: "results" }), homeChat: { active: () => false },
    isDesignPromptFlow: () => false, selectFeature() {}, selectModels() {}, configurePrimaryModel() {}, refresh() {}, showToast() {},
    generationCount: { value: () => 1 }, activeLighting: () => ({ requestFields: () => ({}) }),
    promptAgentVersionSelect: { value: () => null },
  });
  const store = {
    async put(id, draft) { drafts.set(id, structuredClone(draft)); },
    async get(id) { return structuredClone(drafts.get(id)); },
  };
  const request = { jobId: "grouped", sharedInput: { emptyRoomAnnotations: [group] }, items: [{}] };
  const original = bindWorkbenchGenerationDraft(getContext, { store });
  await original.remember(request, { featureMode }, [], source);
  await original.remember({ ...request, jobId: "varied", sharedInput: { emptyRoomAnnotations: [varied] } },
    { featureMode }, [], source);
  const restored = bindWorkbenchGenerationDraft(getContext, { store });
  for (const [jobId, expected] of [["legacy", legacy], ["grouped", group], ["varied", varied]]) {
    assert.deepEqual(await restored.restore({ jobId, featureMode }), source);
    const saved = restored.savedInput({ jobId, outcome: { index: 0 } });
    assert.deepEqual(saved.emptyRoomAnnotations, [expected]);
    restored.reuse({ jobId, outcome: { index: 0 } });
    const receipt = Object.fromEntries(generationResultParameters({}, saved, featureMode));
    assert.equal(receipt["空房标注"], jobId === "legacy" ? "涂色 · 保留桌面" : "橙色涂色 · 2 笔 · 更换墙面");
  }
  assert.deepEqual(restoreCalls, [[source], [legacy], [source], [group], [source], [varied]]);
});

test("主工作台美化十五模板按模型独立展开，旧六档显式清除共享卡片且主图只传一份", () => {
  const models = publicModelCatalog().slice(0, 2);
  const selections = [
    ...EFFECT_BEAUTIFICATION_ATMOSPHERES.map(({ name, intensity, tone }) => ({ name,
      effectBeautification: { intensity, tone }, effectBeautificationLighting: null })),
    ...Array.from({ length: 9 }, (_, index) => ({ name: `光影${index + 1}`,
      effectBeautification: { intensity: "low", tone: "natural" },
      effectBeautificationLighting: { presetId: `recLighting${index}`, version: 5, sha256: "a".repeat(64) } })),
  ];
  const image = { dataUrl: "data:image/png;base64,AA==", name: "render.png", type: "image/png", size: 1 };
  for (const selectedModels of [[models[0]], models]) {
    const expanded = beautificationItemsForSelection(generationItemsForSelection(selectedModels, 4), selections);
    const perTemplate = selectedModels.length === 1 ? 4 : selectedModels.length;
    assert.equal(expanded.length, 15 * perTemplate);
    assert.equal(new Set(expanded.map(item => item.label)).size, expanded.length);
    const request = buildGenerationJobRequest({ featureMode: "effectBeautification", models: expanded,
      sourceImage: { width: 1200, height: 900 }, baseInput: {
        featureMode: "effectBeautification", referenceImages: [image], ratio: "4:3", resolution: "2K", outputFormat: "png",
        effectBeautification: selections[6].effectBeautification,
        effectBeautificationLighting: selections[6].effectBeautificationLighting, effectBeautificationPromptVersion: 2,
      } });
    assert.deepEqual(request.sharedInput.referenceImages, [image]);
    for (const [index, item] of request.items.entries()) {
      const expected = expanded[index].beautificationSelection;
      assert.deepEqual(item.input.effectBeautification, expected.effectBeautification);
      assert.deepEqual(item.input.effectBeautificationLighting, expected.effectBeautificationLighting);
      assert.equal(item.input.effectBeautificationPromptVersion, 2);
      assert.equal("referenceImages" in item.input, false);
      assert.equal("lightingReferenceImages" in item.input, false);
      assert.equal(item.label, expanded[index].label);
      assert.ok(item.label.includes(expected.name));
    }
    for (const choice of selections) assert.equal(expanded.filter(item => item.beautificationSelection === choice).length, perTemplate);
  }
  assert.deepEqual(beautificationItemsForSelection(models, []), []);
});

test("美化多选加载文案按单模型每模板张数或多模型每模板一张计算总数", () => {
  const models = publicModelCatalog().slice(0, 2);
  const options = { effectBeautificationRequest: true, effectBeautificationSelections: [{}, {}, {}], generationCount: 4 };
  assert.match(generationLoadingCopy({ ...options, models: [models[0]] }), /3 种光影模板.*12 张/);
  assert.match(generationLoadingCopy({ ...options, models }), /3 种光影模板.*6 张/);
});

test("全景六种光影按模型和每卡张数独立展开，逐项模板正确且底图只传一份", () => {
  const models = publicModelCatalog().filter(model => model.sizes?.["2:1"]);
  const selections = Array.from({ length: 6 }, (_, index) => ({ presetId: `recLight${index}`,
    version: index + 1, sha256: String(index).repeat(64), presetName: `光影${index}` }));
  const items = panoramaItemsForSelection([models[0]], 4, selections);
  assert.equal(items.length, 24);
  for (const selection of selections) assert.equal(items.filter(item => item.panoramaLightingSelection === selection).length, 4);
  assert.equal(panoramaItemsForSelection(models.slice(0, 2), 4, selections).length, 12);
  const request = buildGenerationJobRequest({ baseInput: { featureMode: "panoramaEnhancement", prompt: "保留材质",
    panoramaLighting: selections[0], referenceImages: [{ dataUrl: "data:image/png;base64,AA==" }], ratio: "2:1", resolution: "2K" },
    featureMode: "panoramaEnhancement", models: items, sourceImage: { width: 4096, height: 2048 } });
  assert.equal(request.sharedInput.referenceImages.length, 1);
  for (let index = 0; index < items.length; index += 1) {
    const item = request.items[index], expected = selections[index % selections.length];
    assert.deepEqual(item.input.panoramaLighting, { presetId: expected.presetId, version: expected.version, sha256: expected.sha256 });
    assert.match(item.label, new RegExp(expected.presetName));
    assert.equal(item.input.prompt, "保留材质");
    assert.equal("referenceImages" in item.input, false);
    assert.equal("refinedLighting" in item.input, false);
  }
  assert.match(generationLoadingCopy({ panoramaEnhancementRequest: true, panoramaLightingSelections: selections }), /6 种光影/);
});

test("工作台默认使用空白提示词与 Flux2 Klein", async () => {
  const [html, app] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
  ]);
  assert.match(html, /<textarea\s+id="promptInput"[\s\S]*?>\s*<\/textarea>/);
  assert.doesNotMatch(html, /描述空间、材质、光线和镜头|现代住宅客厅/);
  assert.match(app, /modelKeys:\s*\["aiTextureEnhancement"\]/);
  assert.doesNotMatch(app, /modelKeys:\s*\["seedream5"\]/);
});

test("前台生图/二次编辑及扩图只在飞书实时 Schema 就绪后提交，仅本机超分除外", async () => {
  const [app, connectionCenter] = await Promise.all([
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../public/connection-center.js", import.meta.url), "utf8"),
  ]);
  assert.match(app, /larkReady:\s*false/);
  assert.match(app, /if \(!state\.larkReady && featureMode !== "imageUpscale"\)[\s\S]*飞书同步合同未通过，已阻止生成/);
  assert.match(app, /onLarkStateChange\(setup\)[\s\S]*state\.larkReady = Boolean\(setup\?\.ready\)/);
  assert.match(connectionCenter, /onLarkStateChange\(setup\)/);
});

test("日常生图移除输出格式 UI 并固定提交 PNG", async () => {
  const [html, app, generationInput] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../public/generation-input.js", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(html, /id="formatSelect"|>输出格式</);
  assert.match(html, /id="generationCountField" class="field"/);
  assert.match(generationInput, /outputFormat:\s*"png"/);
  assert.doesNotMatch(app, /formatSelect/);
});

test("超过四个模型的后台任务只在共享输入传递一份图片", () => {
  const models = publicModelCatalog();
  assert.ok(models.length > 4);
  assert.equal(generationItemsForSelection(models, 4), models);
  const request = buildGenerationJobRequest({
    baseInput: {
      featureMode: "free",
      outputFormat: "png",
      prompt: "现代客厅",
      ratio: "4:3",
      referenceImages: [{ dataUrl: "data:image/png;base64,AA==" }],
      resolution: "2K",
    },
    batchId: "batch-1",
    featureMode: "free",
    forcePromptRegeneration: false,
    jobId: "generation-request-123456",
    models,
    sourceImage: null,
  });
  assert.equal(request.sharedInput.referenceImages.length, 1);
  assert.equal(request.items.length, models.length);
  assert.deepEqual(request.items.map((item) => item.key), models.map((model) => model.key));
  assert.ok(request.items.every((item) => !("referenceImages" in item.input)));
  assert.throws(() => generationItemsForSelection([], 1), /至少选择 1 个/);
});

test("单模型生成张数展开为最多四个独立生成项", () => {
  const [model] = publicModelCatalog();
  const items = generationItemsForSelection([model], 4);
  assert.equal(items.length, 4);
  assert.deepEqual(items.map((item) => item.key), Array(4).fill(model.key));
  assert.deepEqual(items.map((item) => item.label), [
    `${model.label} · 1/4`,
    `${model.label} · 2/4`,
    `${model.label} · 3/4`,
    `${model.label} · 4/4`,
  ]);
  assert.equal(generationItemsForSelection([model], 1)[0], model);
  assert.throws(() => generationItemsForSelection([model], 5), /1–4 张/);
});

test("多模型保持每模型一张且单模型多张加载文案准确", () => {
  const models = publicModelCatalog().slice(0, 2);
  assert.equal(generationItemsForSelection(models, 4), models);
  assert.match(generationLoadingCopy({
    designPromptRequest: false,
    emptyRoomRequest: false,
    forcePromptRegeneration: false,
    generationCount: 4,
    models: [models[0]],
    refinedModelRequest: false,
    refinedPrompt: "",
    renderMode: "smart-default",
    styleReferenceCount: 0,
  }), /4 张生成请求/);
});

test("白模风格参考与精模自定义要求显示对应加载文案", () => {
  const base = {
    forcePromptRegeneration: false,
    models: [{ label: "Seedream 5.0" }],
    refinedModelRequest: false,
  };
  assert.match(generationLoadingCopy({
    ...base,
    designPromptRequest: true,
    emptyRoomRequest: false,
    refinedPrompt: "",
    renderMode: "smart-default",
    styleReferenceCount: 1,
  }), /风格参考图/);
  assert.match(generationLoadingCopy({
    ...base,
    designPromptRequest: false,
    emptyRoomRequest: false,
    refinedModelRequest: true,
    refinedPrompt: "保留原材质",
    renderMode: "smart-default",
    styleReferenceCount: 0,
  }), /自定义要求/);
});

test("旧房按风格来源显示改造进度，空房保留自身进度", () => {
  const shared = { designPromptRequest: true, emptyRoomRequest: true };
  const oldRoom = { ...shared, featureMode: "roomRenovation" };
  assert.match(generationLoadingCopy(oldRoom), /旧房结构与原视角/);
  assert.match(generationLoadingCopy({ ...oldRoom, styleReferenceCount: 1 }), /旧房与风格参考图/);
  assert.match(generationLoadingCopy({ ...oldRoom, renderMode: "style-dna" }), /平台风格.*旧房改造/);
  assert.match(generationLoadingCopy({ ...shared, featureMode: "emptyRoom" }), /正在分析空房/);
});

test("效果图氛围转换显示天气时段专用加载文案", () => {
  assert.match(generationLoadingCopy({
    designPromptRequest: false,
    effectEnhancementRequest: true,
    emptyRoomRequest: false,
    forcePromptRegeneration: false,
    generationCount: 1,
    models: [{ label: "Seedream 5.0" }],
    refinedModelRequest: false,
    refinedPrompt: "",
    renderMode: "smart-default",
    styleReferenceCount: 0,
  }), /时段与天气规则/);
});

test("效果图美化六组合在后台任务中完整穿透，主图只共享一次", () => {
  const models = publicModelCatalog().slice(0, 2);
  const image = { dataUrl: "data:image/png;base64,AA==", name: "render.png", size: 1, type: "image/png" };
  for (const intensity of ["low", "high"]) {
    for (const tone of ["natural", "warm", "cool"]) {
      const baseInput = buildGenerationInput({
        effectBeautification: { intensity, tone },
        effectBeautificationPromptVersion: 1,
        effectTime: "night",
        effectWeather: "rainy",
        featureMode: "effectBeautification",
        model: models[0],
        prompt: { free: "其他功能的旧输入", refined: "精模要求" },
        ratio: "4:3",
        ratioMode: "auto",
        referenceImages: [image],
        renderMode: { mode: "smart-default" },
        resolution: "2K",
        styleReferenceImages: [image],
      });
      const request = buildGenerationJobRequest({
        baseInput,
        featureMode: "effectBeautification",
        models,
        sourceImage: { height: 900, width: 1200 },
      });
      assert.deepEqual(baseInput.effectBeautification, { intensity, tone });
      assert.equal(baseInput.effectBeautificationPromptVersion, 1);
      assert.equal(baseInput.prompt, "");
      assert.equal("effectTime" in baseInput, false);
      assert.equal("effectWeather" in baseInput, false);
      assert.equal("styleReferenceImages" in baseInput, false);
      assert.deepEqual(request.sharedInput.referenceImages, [image]);
      for (const item of request.items) {
        assert.deepEqual(item.input.effectBeautification, { intensity, tone });
        assert.equal(item.input.effectBeautificationPromptVersion, 1);
        assert.equal("referenceImages" in item.input, false);
      }
    }
  }
});

test("效果图美化新增光影逐模型保留身份且强制低自然，切回六档和其他功能隔离", () => {
  const lighting = { presetId: "recBeautificationLight", version: 5, sha256: "a".repeat(64) };
  const models = publicModelCatalog().slice(0, 2);
  const image = { dataUrl: "data:image/png;base64,AA==", name: "render.png", size: 1, type: "image/png" };
  const defaults = { model: models[0], prompt: { free: "", refined: "" }, referenceImages: [image],
    styleReferenceImages: [], renderMode: { mode: "smart-default" }, ratio: "4:3", resolution: "2K",
    effectBeautification: { intensity: "high", tone: "cool" } };
  const input = buildGenerationInput({ ...defaults, featureMode: "effectBeautification", effectBeautificationLighting: lighting });
  assert.deepEqual(input.effectBeautification, { intensity: "low", tone: "natural" });
  assert.deepEqual(input.effectBeautificationLighting, lighting);
  const job = buildGenerationJobRequest({ baseInput: input, featureMode: "effectBeautification", models,
    sourceImage: { width: 1200, height: 900 } });
  assert.equal(job.sharedInput.referenceImages.length, 1);
  for (const item of job.items) {
    assert.deepEqual(item.input.effectBeautificationLighting, lighting);
    assert.deepEqual(item.input.effectBeautification, { intensity: "low", tone: "natural" });
    assert.equal("lightingReferenceImages" in item.input, false);
  }
  const original = buildGenerationInput({ ...defaults, featureMode: "effectBeautification", effectBeautificationLighting: null });
  assert.deepEqual(original.effectBeautification, { intensity: "high", tone: "cool" });
  assert.equal(original.effectBeautificationLighting, null);
  for (const featureMode of ["free", "whiteModel", "emptyRoom", "refinedModel", "effectEnhancement", "panoramaEnhancement"]) {
    const other = buildGenerationInput({ ...defaults, featureMode, effectBeautificationLighting: { invalid: true } });
    assert.equal("effectBeautificationLighting" in other, false);
  }
});

test("效果图美化旧客户端与失效选择回退低强度自然调，其他功能不携带选项", () => {
  const defaults = {
    model: publicModelCatalog()[0],
    prompt: { free: "自由提示词", refined: "" },
    referenceImages: [],
    renderMode: { mode: "smart-default" },
    styleReferenceImages: [],
  };
  for (const effectBeautification of [undefined, null, { intensity: "medium", tone: "pink" }]) {
    const input = buildGenerationInput({ ...defaults, effectBeautification, featureMode: "effectBeautification" });
    assert.deepEqual(input.effectBeautification, { intensity: "low", tone: "natural" });
  }
  const free = buildGenerationInput({ ...defaults, effectBeautification: { intensity: "high", tone: "cool" }, featureMode: "free" });
  assert.equal(free.prompt, "自由提示词");
  assert.equal("effectBeautification" in free, false);
  assert.match(generationLoadingCopy({ effectBeautificationRequest: true }), /所选光影模板美化效果图/);
});

test("全景生成加载文案同时说明连续性与光影目标", () => {
  assert.equal(generationLoadingCopy({
    designPromptRequest: false,
    effectEnhancementRequest: false,
    panoramaEnhancementRequest: true,
    emptyRoomRequest: false,
    forcePromptRegeneration: false,
    generationCount: 1,
    models: [{ label: "Seedream 5.0" }],
    refinedModelRequest: false,
    refinedPrompt: "",
    renderMode: "smart-default",
    styleReferenceCount: 0,
  }), "正在保持全景连续性，按光影要求生成全景图…");
});
