/**
 * [INPUT]: 依赖 node:test/assert、node:fs 与 Beta 功能目录/旧房准入和共享空房判定、HTML/CSS/样本库/浏览器编排器、批次图片去重、飞书 Base 存储和 server 路由源码
 * [OUTPUT]: 覆盖批量任务与人宠参考图请求、机位取景距离及旧草稿迁移、共享任务与输出分区、桌面和窄屏面板、样本工具栏、二次编辑左栏和附件、配置刷新、启动反馈和恢复操作
 * [POS]: test 的批量跑图页面合同测试，不启动浏览器或发送真实请求
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { checkBetaBatchPayload, packBatchAssets } from "../public/beta-assets.js";
import { renderBetaPromptAgentModels } from "../public/beta-connection.js";
import { createBetaFloorPlanCameraConfiguration } from "../public/beta-floor-plan-camera.js";
import { BETA_FEATURE_COPY, betaFeatureUnavailableReason } from "../public/beta-model-rules.js";
import { isEmptyRoomDesign } from "../public/room-renovation.js";
import { cameraGuide } from "../public/floor-plan-camera-geometry.js";
import { beautificationItemsForSelection, beautificationSettingsForSelection } from "../public/generation-task-request.js";
import { effectEnhancementPromptStatus } from "../public/config-refresh.js";
import { createRefreshAction } from "../public/design-system/refresh-action.js";

test("Beta机位使用原尺寸底图，迁移旧取景距离并冻结逐样本直出配置", async (t) => {
  const createNode = () => {
    const classes = new Set();
    return Object.assign(new EventTarget(), { value: "", children: [], classList: {
      toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
      contains: name => classes.has(name),
    } });
  };
  const nodes = new Map();
  const getElementById = id => {
    if (!nodes.has(id)) nodes.set(id, createNode());
    return nodes.get(id);
  };
  const cameras = {
    first: { x: 0.3, y: 0.4, heading: 25, fov: 48 },
    second: { x: 0.7, y: 0.5, heading: 200, fov: 52, guideDepth: .35 },
  };
  let savedDraft = JSON.stringify({ imageCount: 2, cameras: { ...cameras, second: { ...cameras.second, guideDepth: .85 } } });
  const [width, height] = [400, 320];
  const dialog = getElementById("betaCameraDialog");
  const canvas = getElementById("betaCameraCanvas");
  let drawnImageUrl, annotationStrokes = 0;
  const context = new Proxy({}, { get: (_target, method) => method === "drawImage"
    ? image => { drawnImageUrl = image.src; annotationStrokes = 0; }
    : method === "stroke" ? () => { annotationStrokes++; } : () => {} });
  Object.assign(canvas, { dataset: {}, setPointerCapture: () => {}, getContext: () => context,
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }) });
  const samples = Object.keys(cameras).map(sampleId => ({ sampleId, name: sampleId, previewUrl: "/sample.png" }));
  let button;
  getElementById("sampleList").children = [{ querySelector: () => button, append: node => { button = node; } }];
  for (const [name, value] of Object.entries({
    document: { getElementById, createElement: () => Object.assign(createNode(), { dataset: {} }) },
    Image: class { async decode() {} },
    Path2D: class { arc() {} },
    localStorage: { getItem: () => savedDraft, setItem: (_key, data) => { savedDraft = data; } },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : delete globalThis[name]);
  }
  const model = { key: "banana21", label: "Banana 2.1", available: true };
  let config = {
    available: true, generationModes: ["agent", "direct"],
    prompt: { version: 3, sha256: "prompt-sha" }, defaultAgentModel: "qwen",
    agentModels: [{ key: "qwen", label: "Qwen", selectable: true }],
    models: [model], batch: { imageCounts: [1, 2], maxImages: 4 }, cameraDefaults: { heading: 0, fov: 50, height: 1.5 },
    cameraLimits: { guideDepth: [.05, .35], showFrame: true }, workflowVersion: "v1",
  };
  const imageDataUrl = "data:image/png;base64,aGlnaC1yZXM=";
  t.mock.method(globalThis, "fetch", async url => ({ ok: true, json: async () =>
    url.endsWith("/camera-annotation") ? { width, height, walls: null, imageDataUrl } : config }));
  const commonPromptField = createNode();
  const cases = Object.keys(cameras).map(caseId => ({ caseId, label: caseId, prompt: "补充要求" }));
  const controller = createBetaFloorPlanCameraConfiguration({
    getState: () => ({ featureMode: "floorPlanCamera" }), getModels: () => [model],
    sampleLibrary: { sourceImages: () => samples, isBusy: () => false, activeSampleSetId: () => "set" },
    fillSelect: (select, options, value) => { select.options = options; select.value = value; },
    output: { commonPromptField, outputSettingsHint: createNode(),
      ratioSelect: { value: "16:9" }, resolutionSelect: { value: "2K" } },
    onChange: () => {}, onError: error => { throw error; },
  });
  const run = () => controller.buildItems(cases, [model], new Date("2026-11-11T10:00:00Z"));
  const mode = getElementById("betaCameraMode");
  const prompt = getElementById("betaCameraDirectPrompt");
  const changeMode = value => { mode.value = value; mode.dispatchEvent(new Event("change")); };
  await controller.refresh();
  assert.equal(mode.value, "agent");
  assert.equal(mode.options.find(option => option.value === "direct").disabled, true);
  changeMode("direct");
  assert.equal(mode.value, "agent");
  assert.equal(run()[0].input.promptAgentModelKey, "qwen");

  config = { ...config, betaGenerationModes: ["agent", "direct"], available: false, prompt: null, agentModels: [] };
  await controller.refresh();
  changeMode("direct");
  assert.equal(getElementById("betaCameraAgentField").classList.contains("hidden"), true);
  assert.equal(getElementById("betaCameraDirectPromptField").classList.contains("hidden"), false);
  assert.equal(commonPromptField.classList.contains("hidden"), true);
  assert.match(controller.reason(), /请填写整批直出提示词/);
  const fixedPrompt = "  蓝色点位是模拟人物点位。\n\nArchitectural photograph.  ";
  prompt.value = fixedPrompt;
  prompt.dispatchEvent(new Event("input"));
  assert.equal(controller.reason(), null);
  const items = run();
  assert.deepEqual(items.map(item => item.sampleId), ["first", "first", "second", "second"]);
  assert.equal(new Set(items.map(item => item.runId)).size, 4);
  for (const { input, sampleId } of items) {
    assert.equal(input.prompt, fixedPrompt);
    assert.equal(input.floorPlanCameraGenerationMode, "direct");
    assert.deepEqual(input.camera, { ...cameras[sampleId], height: 1.5 });
    for (const key of ["promptAgentModelKey", "promptVersion", "floorPlanCameraPromptSha256"]) assert.equal(Object.hasOwn(input, key), false);
  }
  changeMode("agent");
  changeMode("direct");
  assert.equal(prompt.value, fixedPrompt);
  assert.equal(JSON.parse(savedDraft).directPrompt, fixedPrompt);

  const openCamera = () => new Promise(resolve => {
    dialog.showModal = resolve;
    dialog.close = () => {};
    button.dispatchEvent(new Event("click"));
  });
  await openCamera();
  assert.equal(drawnImageUrl, imageDataUrl);
  assert.equal(samples[0].previewUrl, "/sample.png");
  const showFrame = getElementById("betaCameraShowFrame");
  assert.equal(showFrame.checked, true);
  assert.equal(showFrame.disabled, false);
  const guide = cameraGuide(cameras.first, width, height);
  assert.equal(guide.depth, .20);
  const { x, y } = guide.depthHandle;
  const pointer = (clientX, clientY) => ({ clientX, clientY, pointerId: 1, pointerType: "mouse", button: 0 });
  const farPoint = pointer(x + guide.direction.x * 32, y + guide.direction.y * 32);
  canvas.onpointerdown(pointer(x, y));
  canvas.onpointermove(farPoint);
  canvas.onpointermove(pointer(x, y));
  canvas.onpointerup(pointer(x, y));
  getElementById("betaCameraSave").onclick();
  assert.deepEqual(JSON.parse(savedDraft).cameras.first, cameras.first);
  await openCamera();
  canvas.onpointerdown(pointer(x, y));
  canvas.onpointermove(farPoint);
  canvas.onpointerup(farPoint);
  getElementById("betaCameraSave").onclick();
  const expectedDepth = .30;
  const expectedPose = { ...cameras.first, guideDepth: expectedDepth };
  assert.deepEqual(JSON.parse(savedDraft).cameras.first, expectedPose);
  await openCamera();
  const strokesWithFrame = annotationStrokes;
  showFrame.checked = false;
  showFrame.onchange();
  assert.equal(annotationStrokes, strokesWithFrame - 1);
  assert.equal(Object.hasOwn(JSON.parse(savedDraft).cameras.first, "showFrame"), false);
  getElementById("betaCameraSave").onclick();
  assert.deepEqual(JSON.parse(savedDraft).cameras.first, { ...expectedPose, showFrame: false });
  assert.deepEqual(run()[0].input.camera, { ...expectedPose, height: 1.5, showFrame: false });
  assert.deepEqual(run().at(-1).input.camera, { ...cameras.second, height: 1.5 });
  await openCamera();
  assert.equal(showFrame.checked, false);
  assert.equal(annotationStrokes, strokesWithFrame - 1);
  assert.match(getElementById("betaCameraHelp").textContent, /虚线三角远边的白色握把/);
  const hiddenGuide = cameraGuide({ ...expectedPose, showFrame: false }, width, height);
  const handle = hiddenGuide.depthHandle;
  const fartherPoint = pointer(handle.x + hiddenGuide.direction.x * 80, handle.y + hiddenGuide.direction.y * 80);
  canvas.onpointerdown(pointer(handle.x, handle.y));
  assert.equal(canvas.dataset.depthDrag, "active");
  canvas.onpointermove(fartherPoint);
  canvas.onpointerup(fartherPoint);
  getElementById("betaCameraSave").onclick();
  const resizedPose = { ...expectedPose, guideDepth: .35 };
  assert.deepEqual(run()[0].input.camera, { ...resizedPose, height: 1.5, showFrame: false });
  config = { ...config, cameraLimits: { guideDepth: [.05, .35] } };
  await controller.refresh();
  assert.throws(run, /更新服务后提交不带取景框的机位/);
  await openCamera();
  assert.equal(showFrame.disabled, true);
  getElementById("betaCameraCancel").onclick();
  config = { ...config, cameraLimits: { showFrame: true } };
  await controller.refresh();
  assert.match(controller.reason(), /刷新配置以使用已调整的视野范围/);
  assert.throws(run, /刷新配置以使用已调整的视野范围/);
  config = { ...config, cameraLimits: { guideDepth: [.05, .35], showFrame: true } };
  await controller.refresh();
  await openCamera();
  showFrame.checked = true;
  showFrame.onchange();
  assert.equal(annotationStrokes, strokesWithFrame);
  getElementById("betaCameraSave").onclick();
  assert.deepEqual(run()[0].input.camera, { ...resizedPose, height: 1.5 });
  config = { ...config, models: [] };
  await controller.refresh();
  assert.match(controller.reason(), /请选择当前可用的生图模型/);
  assert.equal(button.disabled, false);
  await openCamera();
  assert.equal(showFrame.disabled, false);
  getElementById("betaCameraCancel").onclick();
});

test("Beta提示词模型提示反映授权，原页切换 Key 时保留草稿选择", () => {
  const catalog = [{ key: "gemini3pro", label: "Gemini", imageInput: true },
    { key: "claude", label: "Claude", imageInput: true }];
  const check = ({ connected = true, checked = true, access = [true, true], keepModelDraft = false } = {}) => {
    const classes = new Set();
    const elements = { promptAgentModelSelect: { value: "gemini3pro" },
      promptAgentAvailability: { classList: { toggle(name, enabled) {
        if (enabled) classes.add(name); else classes.delete(name);
      } } } };
    const state = { connected, keepModelDraft, agentAccessChecked: checked, catalog: { agentModels: catalog },
      agentAccess: new Map(catalog.map((model, index) => [model.key, { selectable: access[index] }])) };
    const fillSelect = (select, options, current) => {
      select.value = (options.find(option => option.value === current && !option.disabled)
        || options.find(option => !option.disabled))?.value || "";
    };
    renderBetaPromptAgentModels({ state, elements, fillSelect, renderRunSummary() {} });
    return { note: elements.promptAgentAvailability, classes, selected: elements.promptAgentModelSelect.value };
  };
  const ready = check();
  assert.equal(ready.note.hidden, true);
  assert.equal(ready.classes.has("error"), false);
  for (const [input, message, error] of [
    [{ connected: false, checked: false }, /请先连接/, true],
    [{ checked: false }, /正在检测/, false],
    [{ access: [false, false] }, /没有可用/, true],
    [{ access: [false, true] }, /已切换为 Claude/, true],
  ]) {
    const status = check(input);
    assert.equal(status.note.hidden, false);
    assert.match(status.note.textContent, message);
    assert.equal(status.classes.has("error"), error);
  }
  const draft = check({ keepModelDraft: true, access: [false, true] });
  assert.equal(draft.selected, "gemini3pro");
  assert.equal(draft.note.hidden, false);
  assert.match(draft.note.textContent, /Gemini 当前 Key 不可用/);
});

test("批量跑图任务目录、并排工作台与任务进度", async () => {
  const [html, source, assetSource, configuration, sampleLibrary, resultSource, css, uploadSource, server, betaBase, layout] = await Promise.all([
    readFile(new URL("../public/beta.html", import.meta.url), "utf8"),
    readFile(new URL("../public/beta-app.js", import.meta.url), "utf8"),
    readFile(new URL("../public/beta-assets.js", import.meta.url), "utf8"),
    readFile(new URL("../public/beta-configuration.js", import.meta.url), "utf8"),
    readFile(new URL("../public/beta-sample-library.js", import.meta.url), "utf8"),
    readFile(new URL("../public/beta-results.js", import.meta.url), "utf8"),
    readFile(new URL("../public/beta.css", import.meta.url), "utf8"),
    readFile(new URL("../public/beta-upload.js", import.meta.url), "utf8"),
    readFile(new URL("../server.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/beta-base.mjs", import.meta.url), "utf8"),
    readFile(new URL("../public/beta-layout.js", import.meta.url), "utf8"),
  ]);

  assert.match(html, /<title>Canvas Lab · 批量跑图<\/title>/);
  const currentPageLink = html.match(/<a\b(?=[^>]*\bhref="\/beta\.html")(?=[^>]*\baria-current="page")[^>]*>[\s\S]*?<\/a>/)?.[0] || "";
  assert.match(currentPageLink, /\baria-label="批量跑图"/);
  assert.match(currentPageLink, /<span class="product-switch-label">批量跑图<\/span>/);
  assert.match(html, /<h1 class="visually-hidden">批量跑图<\/h1>/);
  const sidebar = html.match(/<aside id="productSidebar"[^>]*>[\s\S]*?<\/aside>/)?.[0] || "";
  assert.match(sidebar, /data-app-update-label[\s\S]*?<button id="connectionButton"[^>]*aria-haspopup="dialog"[\s\S]*?id="apiQuotaValue"[\s\S]*?id="apiQuotaRefresh"/);
  assert.doesNotMatch(sidebar, /betaConnectionStatus/);
  assert.match(html, /class="run-bar" hidden>\s*<p id="betaConnectionStatus"[^>]*role="status"/);
  assert.match(source, /const connection = bindBetaConnection\(/);
  assert.match(source, /connection\.load\(\)/);
  assert.match(sidebar, /data-feature-catalog-open[^>]*aria-label="查找任务"/);
  assert.match(sidebar, /<nav id="featureModeList" class="feature-directory" aria-label="批量任务" data-expand-active-group="false">/);
  const taskGroups = [...sidebar.matchAll(/data-beta-task-modes="([^"]+)"/g)].map(([, keys]) => keys.split(" "));
  assert.deepEqual(taskGroups, [
    ["housePlanLayout", "emptyRoom", "roomRenovation", "styleTransfer"],
    ["furnitureShowcase", "floorPlanCamera", "whiteModel", "refinedModel", "effectBeautification", "effectEnhancement", "panoramaEnhancement", "textureEnhancement", "sceneCast"],
    ["imageUpscale", "imageOutpaint", "imageMultiAngle", "imageMaskFill"],
    ["free"],
  ]);
  assert.deepEqual(taskGroups.flat().sort(), Object.keys(BETA_FEATURE_COPY).sort());
  assert.doesNotMatch(html, /id="betaFeatureSelect"/);
  assert.match(html, /<p id="betaEmpty"[^>]*>从侧栏选择任务<\/p>\s*<header id="betaTaskHeading"[^>]*\bhidden>\s*<h2 id="betaTaskTitle"><\/h2>/);
  assert.match(html, /class="beta-panel-switch"[\s\S]*?id="betaSampleTab"[\s\S]*?id="betaSettingsTab"[\s\S]*?id="betaProgressTab"/);
  assert.match(html, /<\/nav>\s*<form id="betaForm"[^>]*aria-labelledby="betaTaskTitle"[^>]*\bhidden>/);
  assert.match(html, /class="beta-workspace-panels"[\s\S]*?id="betaSettingsPanel"[\s\S]*?id="betaConfigScroll"[\s\S]*?id="betaSamplePanel"[\s\S]*?id="betaSampleScroll"/);
  assert.match(css, /\.beta-grid > \[hidden\] \{ display: none; \}/);
  assert.doesNotMatch(html, /betaFeatureOptions|data-feature-mode=/);
  assert.deepEqual(Object.entries(BETA_FEATURE_COPY).map(([key, copy]) => [key, copy.label]), [
    ["housePlanLayout", "户型平面布局"], ["floorPlanCamera", "平面图机位渲染"], ["furnitureShowcase", "家具宣传图"], ["sceneCast", "添加人物/宠物"], ["whiteModel", "白模渲染"], ["emptyRoom", "空房设计"], ["roomRenovation", "旧房改造"], ["styleTransfer", "风格转换"],
    ["refinedModel", "精模渲染"], ["textureEnhancement", "质感增强"], ["effectEnhancement", "效果图氛围转换"],
    ["effectBeautification", "效果图美化"], ["panoramaEnhancement", "全景图美化"],
    ["free", "自由生图"], ["imageOutpaint", "AI扩图"], ["imageMultiAngle", "多角度"], ["imageUpscale", "AI超分"], ["imageMaskFill", "二次编辑"],
  ]);
  assert.match(source, /BETA_FEATURE_COPY as FEATURE_COPY[^\n]+"\.\/beta-model-rules\.js\?v=\d+"/);
  assert.match(source, /mountBetaTaskDirectory\(elements\.featureModeList, FEATURE_COPY\)/);
  assert.match(source, /const state = \{[\s\S]*?featureMode: null,/);
  assert.match(source, /renderTaskDirectory\(state\.featureMode, [^\n]*sampleLibrary\.isMutating\(\)\)/);
  const featureChange = source.match(/elements\.featureModeList\.addEventListener\("click", \(event\) => \{([\s\S]*?)\n  \}\);/)?.[1] || "";
  assert.match(featureChange, /const featureMode = event\.target\.closest\("\[data-feature-mode\]"\)\?\.dataset\.featureMode/);
  assert.match(featureChange, /sampleLibrary\.isMutating\(\)[\s\S]*?!Object\.hasOwn\(FEATURE_COPY, featureMode\) \|\| featureMode === state\.featureMode\) return/);
  assert.match(featureChange, /selectTask\(featureMode\)\.catch\(reportUploadError\)/);
  const selectTask = source.match(/async function selectTask\(featureMode\) \{([\s\S]*?)\n\}/)?.[1] || "";
  assert.match(selectTask, /saveConfiguration\(\);[\s\S]*?draftFor\(featureMode\);[\s\S]*?state\.featureMode = featureMode;[\s\S]*?restoreTaskSettings\(\);\s*elements\.betaEmpty\.hidden = true;\s*elements\.betaForm\.hidden = false;[\s\S]*?sampleLibrary\.setFeatureMode\(featureMode, state\.sampleSetIds\[featureMode\]\)/);
  const startup = source.slice(source.indexOf("async function load()"));
  assert.match(startup, /sampleLibrary\.load\(""\)/);
  assert.doesNotMatch(startup, /selectTask\(|configuration\.restore\(|state\.featureMode\s*=/);
  assert.doesNotMatch(source, /betaFeatureOptions|button\.dataset\.featureMode/);
  assert.doesNotMatch(html, /styleDnaReverse|风格反推/);
  assert.match(html, /id="sourceFilesInput"[^>]*multiple/);
  assert.doesNotMatch(html, /class="beta-hero"|选择样本集，设置后运行。/);
  assert.match(html, /data-output-parameter="model"><span>模型 <small class="beta-field-qualifier">可多选<\/small>/);
  assert.match(html, /结果自动同步飞书/);
  assert.match(html, /<h2 id="betaSampleTitle">样本集<\/h2>/);
  assert.doesNotMatch(html, /<span>0[1-4]<\/span>/);
  assert.match(html, /id="sampleSetSelect"/);
  assert.match(html, /id="betaSampleSearch" type="search"/);
  assert.match(html, /id="sampleSetSyncStatus"[^>]*role="status"[^>]*>读取飞书中/);
  assert.match(html, /id="saveSampleSetButton" class="quiet-button sample-set-save"[^>]*>保存样本集/);
  assert.match(html, /id="taskSettingsSection"[\s\S]+id="freeSharedPromptInput"[^>]*maxlength="8000"/);
  assert.match(html, /id="designFields"[\s\S]*?id="styleReferenceField"[\s\S]*?id="commonPromptField"[\s\S]*?id="betaOutputSettings"/);
  assert.match(html, /<details id="negativePromptField"[^>]*>\s*<summary>Flux 负向提示词/);
  assert.doesNotMatch(html, /<details id="negativePromptField"[^>]*\sopen(?:[\s=>])/);
  assert.doesNotMatch(html, /每行一个样本|freePromptsInput|freePromptList/);
  assert.match(source, /!sharedPromptReady && "请填写整批提示词（至少 3 个字符）"/);
  assert.match(source, /betaForm\.addEventListener\("submit"[\s\S]+if \(elements\.runButton\.disabled \|\| elements\.betaGenerationActions\.hidden\) return/);
  assert.doesNotMatch(html, /id="sampleSetStatus"|添加样本后保存|正在读取飞书样本集/);
  assert.doesNotMatch(html, /整批共用 · 仅智能默认|整批提示词共用/);
  assert.doesNotMatch(html, /BATCH GENERATION|<p class="eyebrow">RUNS|一条 Case/);
  assert.match(html, /custom-select\.css\?v=19/);
  assert.match(html, /generation-actions\.css\?v=18/);
  assert.match(html, /href="\/parameter-section\.css\?v=6"[\s\S]*href="\/beta\.css\?v=\d+"/);
  assert.match(html, /beta-app\.js\?v=\d+/);
  assert.match(html, /<select id="betaCameraMode"[^>]*aria-label="机位生成模式"/);
  assert.match(html, /<textarea id="betaCameraDirectPrompt"[^>]*maxlength="4000"[^>]*aria-required="true"/);
  assert.match(source, /createBetaFloorPlanCameraConfiguration[^\n]+"\.\/beta-floor-plan-camera\.js\?v=16"/);
  assert.match(html, /<input id="betaCameraShowFrame" type="checkbox" checked disabled[^>]*> 显示取景框/);
  assert.match(html, /id="multiAngleTopDownButton"[^>]*>正俯视/);
  assert.match(html, /id="multiAngleElevation"[^>]*min="-30" max="90"/);
  assert.match(source, /multiAngleConfiguration\.configure\(betaConfig\.multiAngle\)/);
  assert.match(source, /multiAngleConfiguration\.buildItems\(cases, startedAt\)/);
  assert.match(betaFeatureUnavailableReason("imageMultiAngle", {}), /更新工作台服务/);
  assert.match(html, /id="betaSceneCastFields"[^>]*hidden[\s\S]*?id="betaSceneCastPeople"[\s\S]*?id="betaSceneCastPet"[^>]*role="switch"/);
  assert.match(source, /sceneCastConfiguration\.configure\(betaConfig\.sceneCast\)/);
  assert.match(source, /sceneCastConfiguration\.buildItems\(cases, selectedModels\(\), startedAt\)/);
  assert.match(source, /sceneCast: sceneCastConfiguration\.payload\(\)/);
  assert.match(betaFeatureUnavailableReason("sceneCast", {}), /更新工作台服务/);
  assert.match(html, /id="betaFurnitureFields"[^>]*hidden[\s\S]*?id="betaFurnitureScenes"[\s\S]*?id="betaFurnitureDirector"/);
  assert.match(source, /furnitureConfiguration\.buildItems\(cases, selectedModels\(\), startedAt\)/);
  assert.match(betaFeatureUnavailableReason("furnitureShowcase", {}), /更新工作台服务/);
  assert.equal(betaFeatureUnavailableReason("sceneCast", { features: ["sceneCast"] }), null);
  assert.match(html, /id="upscaleResolutionField"[^>]*><span>分辨率<\/span>/);
  assert.match(html, /id="upscaleResolutionSelect"[^>]*aria-label="超分输出尺寸"[^>]*><\/select>/);
  assert.match(html, /id="upscaleResolutionNote"[^>]*>按所选工作流的共同尺寸输出，保持每张原图比例。/);
  assert.match(source, /createBetaUpscaleConfiguration[^\n]+"\.\/beta-upscale\.js\?v=5"/);
  assert.doesNotMatch(html, /model-picker\.css/);
  assert.match(source, /import \{ bindModelMultiSelect \} from "\.\/model-multi-select\.js\?v=7"/);
  assert.match(source, /const modelSelection = bindModelMultiSelect\(\{/);
  assert.match(source, /modelSelection\.render\(runnable, state\.selectedModelKeys\)/);
  assert.match(source, /state\.selectedModelKeys = refinedModelSelection\.chooseByUser\(state\.featureMode, keys\);\s*renderOutputControls\(\);\s*saveConfiguration\(\);/);
  assert.match(source, /const supported = betaModelSelectable\(model, state\.featureMode\)/);
  assert.match(source, /reason: !supported \? "不支持 2:1" : available \? "" : "当前 Key 不可用"/);
  assert.doesNotMatch(source, /modelOptions\.replaceChildren|modelOptions\.addEventListener/);
  assert.doesNotMatch(configuration, /modelOptions\.querySelector/);
  assert.match(html, /单张 8MB · 逐张上传/);
  assert.doesNotMatch(html, /合计 20MB/);
  assert.match(configuration, /configurationState = "saved"/);
  assert.match(html, /class="beta-config-scroll"/);
  assert.match(html, /id="betaConfigScroll"[^>]*>\s*<section id="betaMaskFillModeSettings"[^>]*hidden><\/section>\s*<section id="betaMaskFillBatchSettings"[^>]*hidden><\/section>/);
  assert.match(html, /<section id="taskSettingsSection" class="panel-section beta-settings"[^>]*>\s*<div class="section-heading">[\s\S]*?<\/div>\s*<div class="beta-settings-fields">/);
  assert.match(html, /<section id="betaOutputSettings" class="beta-settings beta-output-settings">\s*<small id="outputSettingsHint"><\/small>\s*<div class="beta-settings-fields">/);
  assert.match(layout, /mountOutputParameters\(root, \{\s*titleId: "outputSettingsTitle", status, content:/);
  assert.match(html, /data-output-parameter="model" data-output-parameter-wide><span>扩图工作流/);
  assert.match(html, /data-output-parameter="model" data-output-parameter-wide><span>超分工作流/);
  assert.match(html, /id="ordinaryOutputFields"[\s\S]*?class="output-parameter-fields"[\s\S]*?data-output-parameter="model"[\s\S]*?id="ratioSelect"[\s\S]*?id="resolutionSelect"[\s\S]*?id="betaCameraCount"/);
  assert.match(layout, /createParameterField\(doc, \{ label, control \}\);\s*field.dataset.outputParameter = kind/);
  assert.match(html, /id="sourceFilesDropZone" class="reference-drop-zone"/);
  assert.match(html, /id="styleReferenceList" class="reference-list upload-reference-list"/);
  assert.match(html, /id="runButton" class="generate-button functional-accent-button"/);
  assert.match(html, /id="ratioSelect" data-dropdown-placement="top"/);
  assert.match(html, /ORwJbt5EYauNORsrhqJcpetLnEb/);
  assert.match(html, /<\/form>\s*<aside id="betaMonitorPanel" class="beta-card beta-monitor-card" aria-labelledby="jobMonitorTitle" hidden>[\s\S]*?<\/aside>\s*<div id="betaRunBar" class="run-bar" hidden>/);
  assert.doesNotMatch(html, /id="betaMonitorToggle"/);
  assert.match(html, /id="betaMonitorOpen"[^>]*aria-controls="betaMonitorPanel"/);
  assert.doesNotMatch(html, /betaMonitorDialog|betaMonitorClose/);
  assert.match(source, /bindBetaLayout[^\n]+beta-layout\.js\?v=11/);
  assert.match(layout, /maskFillModeSettings\.hidden = maskFillBatchSettings\.hidden = !maskFill/);
  assert.match(layout, /panels\.progress\.hidden = form\.hidden && !job && !error/);
  assert.match(layout, /runBar\.hidden = form\.hidden && !job && !canRefresh/);
  assert.match(layout, /tab\.setAttribute\("aria-pressed"/);
  assert.match(source, /layout\.showProgress\(\{/);
  assert.match(html, /id="jobProgress" class="job-progress"[^>]*hidden/);
  assert.match(html, /id="generationProgressCount"[^>]*>0 \/ 0/);
  assert.match(html, /id="jobProgressCount"[^>]*>0 \/ 0/);
  assert.match(html, />生成进度<\/span>/);
  assert.match(html, />飞书同步<\/span>/);
  assert.match(html, /id="monitorWarnings" class="monitor-warnings-list"[^>]*aria-live="polite"/);
  assert.match(html, /id="monitorWarningsSection"[^>]*hidden/);
  const monitorDetails = html.match(/<div id="betaMonitorDetails"[\s\S]*?<\/aside>/)?.[0];
  const runBar = html.match(/<div id="betaRunBar"[\s\S]*?<\/main>/)?.[0];
  assert.ok(monitorDetails && runBar);
  assert.doesNotMatch(monitorDetails, /<(a|button)\b/);
  assert.doesNotMatch(monitorDetails, /monitorBatchSummary/);
  assert.match(runBar, /id="monitorBaseLink"[^>]*hidden>在飞书查看结果<\/a>/);
  assert.match(runBar, /id="monitorRefresh"[^>]*hidden>检查现有任务<\/button>/);
  assert.match(runBar, /id="monitorRetrySync"[^>]*hidden>重试同步<\/button>/);
  assert.match(runBar, /id="newBatchButton"[^>]*hidden>新批次<\/button>/);
  assert.match(runBar, /id="runButton"[^>]*form="betaForm"/);
  assert.doesNotMatch(html, /id="betaBaseLink"|class="section-link"|>打开飞书<\/a>/);
  assert.match(source, /createBetaJobMonitor\(\{ api, storage: sessionStorage, onChange: renderManagedJob \}\)/);
  assert.match(source, /adaptGenerationInputForModel/);
  assert.match(source, /packBatchAssets\(buildItems\(startedAt\), state\.featureMode\)/);
  assert.match(assetSource, /export function packBatchAssets\(items, featureMode\)/);
  assert.match(assetSource, /referenceAssetKey/);
  assert.match(source, /import "\.\/custom-select\.js\?v=13"/);
  assert.match(source, /import \{ createBetaSampleLibrary \} from "\.\/beta-sample-library\.js\?v=16"/);
  assert.match(source, /sampleSetId: sampleLibrary\.activeSampleSetId\(\)/);
  assert.match(source, /sampleId: currentCase\.caseId/);
  assert.doesNotMatch(source, /MAX_BATCH_IMAGE_BYTES|assertBatchImageSize|assertCurrentAssetSize/);
  assert.match(source, /import \{ [^}]*renderBetaMonitor \} from "\.\/beta-results\.js\?v=7"/);
  assert.match(source, /import \{ createBetaRunId, formatBetaTestTime \} from "\.\/beta-run-id\.js\?v=3"/);
  assert.match(source, /testTime: formatBetaTestTime\(startedAt\)/);
  assert.match(source, /DEFAULT_BETA_MODEL_KEY/);
  assert.match(source, /readBetaPageState\(localStorage\)/);
  assert.match(source, /createBetaConfigurationPersistence/);
  assert.match(source, /storage: localStorage/);
  assert.match(configuration, /saveBetaPageState\(storage/);
  assert.match(configuration, /window\.addEventListener\("pagehide", save\)/);
  assert.match(configuration, /document\.visibilityState === "hidden"/);
  assert.match(source, /selectable\.find\(\(model\) => model\.key === \(state\.featureMode === "housePlanLayout" \? "gptImage25Sunburst" : state\.featureMode === "floorPlanCamera" \? "banana21"\s+: state\.featureMode === "sceneCast" \? sceneCastConfiguration\.defaultModelKey\(\) : DEFAULT_BETA_MODEL_KEY\)\)/);
  assert.match(source, /bindImageDrop/);
  assert.match(source, /createBetaSampleLibrary/);
  assert.match(source, /bindActionButton\(elements\.runButton, \{ label: elements\.runButtonLabel \}\)/);
  assert.match(resultSource, /taskFeedback\(\{ status, total, generated, syncStatus/);
  assert.match(resultSource, /job\.stages\?\.generated/);
  assert.match(resultSource, /job\.stages\?\.synced/);
  assert.match(resultSource, /elements\.jobProgress\.hidden = !job/);
  assert.match(source, /retryOfJobId: previousJob\.jobId/);
  assert.match(source, /state\.taskState\.submitting/);
  assert.match(source, /newBatchButton\.addEventListener\("click"[^]*if \(!jobMonitor.clear\(\)\) return/);
  assert.match(resultSource, /export function renderBetaWarnings/);
  assert.match(resultSource, /warning\.recordUrl/);
  assert.doesNotMatch(resultSource, /createElement\("img"\)|previewUrl|innerHTML/);
  assert.match(resultSource, /taskFeedback\(\{ syncStatus: "failed" \}\)\.syncActionLabel/);
  assert.match(sampleLibrary, /\/api\/beta\/sample-sets/);
  assert.match(sampleLibrary, /function beginCreate\(/);
  assert.match(sampleLibrary, /preferredSampleSetId/);
  assert.match(sampleLibrary, /onSelectionChange\(state\.featureMode, state\.activeSampleSetId\)/);
  assert.match(sampleLibrary, /setSyncStatus\("同步飞书中", "syncing"\)/);
  assert.match(sampleLibrary, /setSyncStatus\("已同步飞书", "success"\)/);
  assert.match(sampleLibrary, /setSyncStatus\(`同步失败 · \$\{completed\} \/ \$\{samples.length\}`, "error", error\.message\)/);
  assert.doesNotMatch(source, /MAX_RUNS|20 张上限|单批最多运行/);
  assert.doesNotMatch(sampleLibrary, /maxRuns|\.slice\(0, maxRuns\)/);
  assert.match(betaBase, /createBetaSampleStore/);
  assert.match(uploadSource, /renderImagePreviews/);
  assert.match(uploadSource, /拖入新图可直接替换/);
  assert.match(uploadSource, /import \{ bindFileDrop, focusAfterFileRemoval \} from "\.\/design-system\/file-drop\.js"/);
  assert.match(uploadSource, /export \{ bindFileDrop as bindImageDrop \}/);
  assert.doesNotMatch(source, /\/api\/benchmark/);
  assert.match(server, /createBetaBaseStore/);
  assert.match(server, /scheduleGenerationSync: captureBetaGenerationArchive/);
  assert.doesNotMatch(css, /transition\s*:\s*all\b/);
  assert.match(css, /@import url\("\/workbench-colors\.css/);
  assert.doesNotMatch(css, /--choice-control-height\s*:/);
  assert.match(css, /\.sample-set-actions\s*\{[^}]*gap:\s*6px;/s);
  assert.match(css, /--beta-control-height:\s*var\(--ds-control-parameter\)/);
  assert.match(css, /@media \(pointer: coarse\)\s*\{\s*:root\s*\{\s*--beta-control-height:\s*var\(--ds-touch-target\)/);
  assert.match(css, /\.beta-settings \.refined-lighting-executions\s*\{\s*grid-template-columns:\s*minmax\(0, 1fr\);/);
  assert.match(css, /\.quiet-button\.run-text-action\s*\{[^}]*box-shadow:\s*none;[^}]*min-height:\s*var\(--beta-control-height\);/s);
  assert.doesNotMatch(css, /\.section-link|\.monitor-base-link/);
  assert.doesNotMatch(source, /betaBaseLink/);
  assert.match(css, /\.quiet-button\.sample-set-save\s*\{[^}]*box-shadow:\s*var\(--brand-key-shadow, var\(--control-shadow\)\);/s);
  assert.doesNotMatch(css, /\.sample-set-save\s*\{[^}]*brand-primary-shadow/s);
  assert.match(css, /\.run-bar\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/);
  assert.match(css, /\.beta-settings\s*\{[^}]*grid-template-columns:\s*minmax\(0, 560px\);/);
  assert.match(css, /\.beta-task-heading\s*\{[^}]*block-size:\s*var\(--workbench-header-height\);/s);
  assert.match(css, /\.beta-config-scroll\b[\s\S]*?scrollbar-gutter:\s*stable;/s);
  assert.match(css, /\.run-bar\s*\{[^}]*overflow:\s*hidden;[^}]*scrollbar-gutter:\s*stable;/s);
  assert.match(css, /\.beta-config-scroll\s*\{[^}]*--parameter-section-inset:\s*var\(--beta-section-inset\);[^}]*--parameter-section-padding-block:\s*16px 20px;/s);
  assert.match(css, /\.beta-settings-panel\s*\{[^}]*background:\s*var\(--panel\);/);
  assert.match(css, /\.beta-settings-fields,[^{]*\.beta-upscale-fields\s*\{[^}]*gap:\s*var\(--beta-field-gap\);/);
  assert.doesNotMatch(css, /\.beta-section\b|margin-block-end:\s*-4px/);
  assert.doesNotMatch(css, /\.section-heading > div > span/);
  assert.match(css, /\.beta-shell\s*\{[^}]*overflow:\s*auto;/s);
  assert.match(css, /\.beta-config-scroll,\s*\.beta-monitor-details\s*\{[^}]*position:\s*relative;/s);
  assert.match(css, /html\s*\{\s*overflow:\s*clip;/s);
  assert.match(css, /body\s*\{[^}]*overflow:\s*clip;/s);
  assert.match(css, /\.beta-config-card\s*\{[^}]*height:\s*100%;/s);
  assert.doesNotMatch(css, /\.beta-hero|\.beta-intro-copy|\.base-link/);
  assert.match(css, /\.beta-workspace-panels\s*\{[^}]*grid-template-columns:\s*clamp\(236px, 28%, 340px\) minmax\(0, 1fr\);/s);
  assert.match(css, /\.beta-grid:has\(> \.beta-monitor-card:not\(\[hidden\]\)\)\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) clamp\(224px, 22%, 300px\);/s);
  assert.match(css, /\.run-bar\s*\{[^}]*grid-column:\s*1 \/ -1;/s);
  assert.match(css, /@container beta-samples \(min-width: 680px\) \{/);
  assert.match(css, /data-beta-panel="progress"/);
  assert.doesNotMatch(css, /\.beta-monitor-dialog/);
  assert.match(css, /\.sync-progress-track\s*\{\s*--ds-progress-ink:\s*var\(--muted\);/s);
  assert.match(css, /\.job-progress-row\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) auto;/s);
  assert.match(css, /\.beta-monitor-details\s*\{[^}]*overflow:\s*auto;/s);
  assert.match(css, /\.monitor-warning\s*\{/);
  assert.match(css, /@import url\("\.\/design-system\/file-drop\.css"\)/);
  assert.doesNotMatch(css, /\.model-options \+ \.output-grid|\.field-grid \+ \.field|\.compact-upload\s*\{[^}]*margin-top/s);
  assert.match(css, /\.run-bar \.generation-actions \.generate-button\s*\{[^}]*min-height:\s*54px/s);
});

test("Beta 出图参数包含环境子分区，刷新防重且失败保留已确认版本", async () => {
  const [html, source] = await Promise.all([
    readFile(new URL("../public/beta.html", import.meta.url), "utf8"),
    readFile(new URL("../public/beta-app.js", import.meta.url), "utf8"),
  ]);
  assert.match(html, /id="betaOutputSettings"[^>]*>(?:(?!<\/section>)[\s\S])*?<section id="effectFields" class="hidden" data-parameter-nested><\/section>\s*<\/section>/);
  assert.doesNotMatch(html, /id="effectTimeSelect"|id="effectWeatherSelect"/);
  assert.match(source, /mountEnvironmentEffect\(document.getElementById\("effectFields"\), \{ headingTag: "h3" \}\);[\s\S]+readBetaElements\(document\)/);
  assert.match(source, /environment.refresh.addEventListener\("click", refreshEnvironment\)/);

  const refresh = source.match(/const refreshEnvironment = createRefreshAction\([\s\S]*?\n\}, environment.setRefreshing\);/)[0];
  const busy = [], statuses = [], requests = [];
  const other = { available: true, version: 4 };
  const state = { stylesConfig: { effectEnhancementPrompt: { available: true, version: 2 }, effectBeautificationPrompt: other } };
  let settle;
  let renders = 0;
  const fixture = {
    state, effectEnhancementPromptStatus, createRefreshAction,
    environment: { setRefreshing: value => busy.push(value), setPromptStatus: status => statuses.push(status) },
    api(path, options) {
      requests.push([path, options.method]);
      return new Promise((resolve, reject) => { settle = { resolve, reject }; });
    },
    renderRunSummary() { renders += 1; },
  };
  const run = new Function(...Object.keys(fixture), `${refresh}; return refreshEnvironment;`)(...Object.values(fixture));
  const first = run();
  await run();
  assert.deepEqual(requests, [["/api/config/refresh", "POST"]]);
  assert.deepEqual(busy, [true]);
  settle.resolve({ effectEnhancementPrompt: { available: true, version: 8 } });
  await first;
  assert.deepEqual(busy, [true, false]);
  assert.equal(statuses.at(-1).availability, "Prompt v8 · 已上架");
  assert.equal(state.stylesConfig.effectBeautificationPrompt, other);
  assert.equal(renders, 1);

  const next = run();
  settle.reject(new Error("连接中断"));
  await next;
  assert.equal(statuses.at(-1).availability, "Prompt v8 · 已上架");
  assert.equal(statuses.at(-1).note, "配置刷新失败：连接中断");
  assert.equal(state.stylesConfig.effectEnhancementPrompt.version, 8);
  assert.deepEqual(busy, [true, false, true, false]);
});

test("自由生图批次仅提交一条完整提示词和样本 ID，旧文字集保留共用参考图", async () => {
  const source = await readFile(new URL("../public/beta-app.js", import.meta.url), "utf8");
  const build = source.match(/function buildItems\(startedAt = new Date\(\)\) \{[\s\S]*?\n\}/)?.[0];
  const start = source.match(/async function startBatch\(previousJob = null, retryScope = null\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(build && start);
  assert.match(betaFeatureUnavailableReason("free", {}), /更新工作台服务/);
  assert.equal(betaFeatureUnavailableReason("free", { freeSharedPrompt: true }), null);
  const sharedPrompt = "保留原图机位与结构。\n\n统一改为柔和自然光。";
  const state = { featureMode: "free", freeReference: null };
  const model = { key: "flux", label: "Flux", requiresReferenceImage: true, defaultRatio: "source" };
  const submissions = [];
  const imageMetadata = [{ width: 1280, height: 720 }, { width: 600, height: 800 }];
  const adaptedSources = [];
  let usesTextSamples = false;
  const context = {
    state, FEATURE_COPY: BETA_FEATURE_COPY, isEmptyRoomDesign, checkBetaBatchPayload, packBatchAssets,
    assertFeatureConfig() {}, saveConfiguration() {},
    jobMonitor: { submit(payload) { submissions.push(JSON.parse(JSON.stringify(payload))); } },
    formatBetaTestTime: () => "2026-11-10 10:00:00",
    createBetaRunId: ({ sequence }) => `RUN-${sequence}`,
    elements: {
      freeSharedPromptInput: { value: `  ${sharedPrompt} \n` }, ratioSelect: { value: "source" },
      negativePromptInput: { value: "" }, qualitySelect: { value: "" }, resolutionSelect: { value: "2K" },
    },
    selectedModels: () => [model],
    sampleLibrary: { activeSampleSetId: () => "SET-1", usesTextSamples: () => usesTextSamples },
    currentCases: () => ["SAMPLE-1", "SAMPLE-2"].map((caseId, index) => ({
      caseId, label: caseId, prompt: "旧逐样本提示词",
      referenceImages: usesTextSamples && state.freeReference ? [state.freeReference] : [],
      sourceImage: usesTextSamples ? null : imageMetadata[index],
    })),
    adaptGenerationInputForModel(input, _model, { sourceImage }) {
      adaptedSources.push(sourceImage);
      return input;
    },
  };
  const submit = new Function(...Object.keys(context), `${build}\n${start}\nreturn startBatch();`);
  await submit(...Object.values(context));
  const [imageBatch] = submissions;
  assert.equal(imageBatch.sharedPrompt, sharedPrompt);
  assert.equal(imageBatch.sampleSetId, "SET-1");
  assert.deepEqual(imageBatch.items.map((item) => item.sampleId), ["SAMPLE-1", "SAMPLE-2"]);
  assert.deepEqual(adaptedSources, imageMetadata);
  assert.deepEqual(imageBatch.assets, {});
  assert.ok(imageBatch.items.every(({ input }) => !("prompt" in input) && !("referenceImages" in input) && !("sourceImage" in input)));
  usesTextSamples = true;
  await assert.rejects(() => submit(...Object.values(context)), /需要自由生图参考图/);
  assert.equal(submissions.length, 1);
  state.freeReference = { dataUrl: "data:image/png;base64,AA==" };
  await submit(...Object.values(context));
  const textBatch = submissions[1];
  assert.equal(textBatch.sharedPrompt, sharedPrompt);
  assert.deepEqual(textBatch.assets, { "shared-source": [state.freeReference] });
  assert.ok(textBatch.items.every((item) => item.referenceAssetKey === "shared-source"));
});

test("Beta效果图美化复用六氛围及新增模板控件，与氛围转换分别准入和传参", async () => {
  const [html, source, configuration, css, featureRules] = await Promise.all([
    readFile(new URL("../public/beta.html", import.meta.url), "utf8"),
    readFile(new URL("../public/beta-app.js", import.meta.url), "utf8"),
    readFile(new URL("../public/beta-configuration.js", import.meta.url), "utf8"),
    readFile(new URL("../public/beta.css", import.meta.url), "utf8"),
    readFile(new URL("../public/beta-model-rules.js", import.meta.url), "utf8"),
  ]);
  assert.match(html, /effect-beautification\.css\?v=\d+/);
  assert.match(html, /id="effectBeautificationFields"[^>]*aria-label="效果图光影氛围"/);
  assert.match(source, /bindEffectBeautificationControls\(\{\s*root: elements\.effectBeautificationFields/);
  assert.match(source, /effectBeautificationControls\.setCapabilities\(catalog\.generationFeatureCapabilities\)/);
  assert.match(source, /effectBeautificationControls\.setLightingConfig\(styles\.refinedLighting\)/);
  assert.match(source, /effectBeautificationControls\.validation\(\)/);
  assert.match(featureRules, /promptConfig: "effectBeautificationPrompt"/);
  assert.match(featureRules, /promptConfig: "effectEnhancementPrompt"/);
  assert.match(source, /multiple: true/);
  assert.match(source, /beautificationItemsForSelection\(selectedModels\(\), effectBeautificationControls\.selections\(\)\)/);
  assert.match(source, /beautificationSettingsForSelection\(model\.beautificationSelection, state\.stylesConfig\?\.effectBeautificationPrompt\?\.version\)/);
  assert.match(source, /!effectReady && "当前上架 Prompt 不可用"/);
  const promptExpression = source.match(/\n\s+prompt: ([^\n]+),\n/)?.[1];
  assert.ok(promptExpression, "批次构造必须显式决定实际用户Prompt");
  const promptFor = new Function("state", "panoramaLighting", "FEATURE_COPY", "currentCase", `return (${promptExpression});`);
  const lighting = { requestFields: () => ({ prompt: "夜晚暖灯，减弱窗外日光" }) };
  const currentCase = { prompt: "样本补充要求" };
  for (const featureMode of ["effectBeautification", "effectEnhancement"]) {
    assert.equal(promptFor({ featureMode }, lighting, BETA_FEATURE_COPY, currentCase), "");
  }
  assert.equal(promptFor({ featureMode: "panoramaEnhancement" }, lighting, BETA_FEATURE_COPY, currentCase), "夜晚暖灯，减弱窗外日光");
  assert.match(source, /panoramaLighting: panoramaLightingRequestSelection\(model\.panoramaLightingSelection \|\| panoramaLighting\.requestFields\(\)\.panoramaLighting\)/);
  assert.match(configuration, /effectBeautificationControls\.restore\(/);
  assert.match(configuration, /effectBeautificationIntensity: beautification\.intensity/);
  assert.match(configuration, /effectBeautificationTone: beautification\.tone/);
  assert.match(configuration, /effectBeautificationControls\.setLightingValue\?\.\(controlsToRestore\.effectBeautificationLighting\)/);
  assert.doesNotMatch(css, /\.feature-options \.feature-mode-option:last-child/);
});

test("原 Benchmark 保留独立页面和原评测编排器", async () => {
  const benchmarkHtml = await readFile(
    new URL("../public/benchmark.html", import.meta.url),
    "utf8",
  );
  assert.match(benchmarkHtml, /模型评测/);
  assert.match(benchmarkHtml, /benchmark-app\.js/);
  assert.match(benchmarkHtml, /id="reviewButton"/);
  assert.doesNotMatch(benchmarkHtml, /beta-app\.js/);
});

test("Beta美化新增模板无需旧六档Prompt，但失效卡片必须在提交前阻断", async () => {
  const source = await readFile(new URL("../public/beta-app.js", import.meta.url), "utf8");
  const functionSource = source.match(/function assertFeatureConfig\(\) \{[\s\S]*?\n\}/)?.[0];
  const promptReady = source.match(/function effectPromptReady\(key\) \{[\s\S]*?\n\}/)?.[0];
  const settingsIssue = source.match(/function taskSettingsIssue\(\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(functionSource && promptReady && settingsIssue);
  let requiresOriginalPrompt = true, issue = null;
  const context = {
    state: { featureMode: "effectBeautification", catalog: {}, stylesConfig: { effectBeautificationPrompt: { available: false } } },
    housePlanConfiguration: { reason: () => null }, floorPlanCameraConfiguration: { reason: () => null },
    generationAccessIssue: () => "", generationFeatureUnavailableReason: () => null, betaFeatureUnavailableReason, postUpscaleIssue: () => null,
    selectedModels: () => [], sampleLibrary: { assertRoomTypes() {} }, FEATURE_COPY: BETA_FEATURE_COPY, effectEnhancementPromptStatus,
    effectBeautificationControls: { requiresOriginalPrompt: () => requiresOriginalPrompt, validation: () => issue },
  };
  const validate = new Function(...Object.keys(context), `${promptReady}; ${settingsIssue}; return (${functionSource})();`);
  assert.throws(() => validate(...Object.values(context)), /效果图美化 Prompt 不可用/);
  requiresOriginalPrompt = false;
  assert.doesNotThrow(() => validate(...Object.values(context)));
  requiresOriginalPrompt = true;
  assert.throws(() => validate(...Object.values(context)), /效果图美化 Prompt 不可用/, "混选旧氛围仍须检查原六档Prompt");
  context.state.stylesConfig.effectBeautificationPrompt.available = true;
  assert.doesNotThrow(() => validate(...Object.values(context)));
  issue = "美化光影已更新，请重新选择";
  assert.throws(() => validate(...Object.values(context)), /美化光影已更新/);
  context.state.featureMode = "effectEnhancement";
  context.state.stylesConfig.effectEnhancementPrompt = { available: true };
  assert.throws(() => validate(...Object.values(context)), /效果图氛围转换 Prompt 不可用/);
  context.state.stylesConfig.effectEnhancementPrompt.version = 3;
  assert.doesNotThrow(() => validate(...Object.values(context)));
});

test("Beta美化按样本×原氛围/新模板×模型构造独立任务，保持各自工作流和模板身份", async () => {
  const source = await readFile(new URL("../public/beta-app.js", import.meta.url), "utf8");
  const functionSource = source.match(/function buildItems\(startedAt = new Date\(\)\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(functionSource);
  const lighting = { presetId: "recBeautificationNight", version: 5, sha256: "a".repeat(64) };
  const original = { key: "atmosphere:high-cool", name: "静谧柔光", effectBeautification: { intensity: "high", tone: "cool" }, effectBeautificationLighting: null };
  const natural = { key: "atmosphere:low-natural", name: "明亮自然", effectBeautification: { intensity: "low", tone: "natural" }, effectBeautificationLighting: null };
  const template = { key: "lighting:recBeautificationNight", name: "暖灯静夜", effectBeautification: { intensity: "low", tone: "natural" }, effectBeautificationLighting: lighting };
  let selections = [template];
  const context = {
    assertFeatureConfig() {}, currentCases: () => [{ caseId: "SAMPLE-1", label: "客厅", referenceImages: [{ name: "原图" }] }],
    selectedModels: () => [{ key: "flux", label: "Flux", defaultRatio: "4:3" }, { key: "seedream", label: "Seedream", defaultRatio: "4:3" }],
    state: { featureMode: "effectBeautification", stylesConfig: { effectBeautificationPrompt: { version: 2 } } },
    elements: Object.fromEntries(["ratioSelect", "negativePromptInput", "qualitySelect", "resolutionSelect"].map(key => [key, { value: key === "resolutionSelect" ? "2K" : "" }])),
    FEATURE_COPY: BETA_FEATURE_COPY,
    effectBeautificationControls: { selections: () => selections },
    beautificationItemsForSelection, beautificationSettingsForSelection, isEmptyRoomDesign,
    adaptGenerationInputForModel: input => input, createBetaRunId: ({ sequence }) => `RUN-${sequence}`,
  };
  const build = new Function(...Object.keys(context), `return (${functionSource})();`);
  for (const selected of [template, original]) {
    selections = [selected];
    const batch = packBatchAssets(build(...Object.values(context)), "effectBeautification");
    assert.deepEqual(batch.assets, {});
    assert.equal(batch.items.length, 2);
    for (const { input } of batch.items) {
      assert.deepEqual(input.effectBeautificationLighting, selected.effectBeautificationLighting);
      assert.deepEqual(input.effectBeautification, selected.effectBeautification);
      assert.equal("lightingReferenceImages" in input, false);
      assert.equal("refinedLighting" in input, false);
    }
  }
  selections = [original, natural, template];
  context.currentCases = () => ["SAMPLE-1", "SAMPLE-2"].map((caseId, index) => ({ caseId, label: `客厅${index + 1}`, referenceImages: [{ name: `${caseId}.png` }] }));
  const items = build(...Object.values(context));
  assert.equal(items.length, 12);
  assert.equal(new Set(items.map(item => item.runId)).size, 12);
  assert.equal(new Set(items.map(item => item.label)).size, 12);
  assert.deepEqual([...new Set(items.map(item => item.modelLabel))], ["Flux", "Seedream"]);
  for (const sampleId of ["SAMPLE-1", "SAMPLE-2"]) for (const modelKey of ["flux", "seedream"]) {
    const group = items.filter(item => item.sampleId === sampleId && item.input.modelKey === modelKey);
    assert.equal(group.length, 3);
    assert.deepEqual(group.map(item => item.input.effectBeautification), selections.map(item => item.effectBeautification));
    assert.deepEqual(group.map(item => item.input.effectBeautificationLighting), [null, null, lighting]);
    assert.ok(group.every(item => item.input.effectBeautificationPromptVersion === 2));
    assert.ok(group.every(item => item.input.referenceImages.length === 1));
  }
  const countSource = source.match(/function runCount\(\) \{[\s\S]*?\n\}/)?.[0];
  const count = new Function("sampleCount", "selectedCandidates", "state", "effectBeautificationControls", `return (${countSource})();`);
  assert.equal(count(() => 2, context.selectedModels, context.state, context.effectBeautificationControls), 12);
  const summaryExpression = source.match(/const draftSummary = ([\s\S]*?);\n/)?.[1];
  const summary = new Function("samples", "models", "state", "effectBeautificationControls", "total", `return (${summaryExpression});`);
  assert.equal(summary(2, 2, context.state, context.effectBeautificationControls, 12), "2 个样本 × 3 种光影 × 2 个模型 = 12 张结果");
  selections = [];
  assert.equal(count(() => 2, context.selectedModels, context.state, context.effectBeautificationControls), 0);
});

test("已有样本跨模型只发送稳定 ID 且风格图仅携带一份", () => {
  const image = { dataUrl: "data:image/png;base64,example" };
  const items = ["flux", "seedream"].map((modelKey) => ({
    caseId: "sample-1",
    sampleId: "sample-1",
    input: { referenceImages: [image], styleReferenceImages: [image] },
    modelKey,
  }));
  const packed = packBatchAssets(items, "whiteModel");
  assert.deepEqual(Object.keys(packed.assets), ["shared-style"]);
  assert.equal(packed.items[0].referenceAssetKey, undefined);
  assert.equal(packed.items[0].sampleId, "sample-1");
  assert.equal(packed.items[0].styleReferenceAssetKey, packed.items[1].styleReferenceAssetKey);
  assert.equal(packed.items[0].input.referenceImages, undefined);
  assert.equal(packed.items[1].input.styleReferenceImages, undefined);
});

test("自由生图的共享主图和风格图各传一份", () => {
  const source = { dataUrl: "data:image/png;base64,source" };
  const style = { dataUrl: "data:image/png;base64,style" };
  const items = ["one", "two", "three"].map((caseId) => ({
    caseId, sampleId: caseId, input: { referenceImages: [source], styleReferenceImages: [style] },
  }));
  const packed = packBatchAssets(items, "free");
  assert.deepEqual(packed.assets, { "shared-source": [source], "shared-style": [style] });
  assert.ok(packed.items.every((item) => item.referenceAssetKey === "shared-source"));
  assert.ok(packed.items.every((item) => !item.input.referenceImages && !item.input.styleReferenceImages));
});

test("Beta 二次编辑重复附件只传一份，仍按样本保留遮罩、参考图和修改要求", () => {
  const mask = { name: "mask.png", dataUrl: "data:image/png;base64,mask" };
  const reference = { name: "texture.png", dataUrl: "data:image/png;base64,texture" };
  const inputs = [
    { maskImage: mask, prompt: "改为浅色", expectedSourceSha256: "sha-1" },
    { maskImage: { ...mask }, fillReferenceImage: reference, prompt: "替换纹理", expectedSourceSha256: "sha-2" },
  ];
  const items = inputs.map((input, index) => ({ sampleId: `sample-${index}`, input }));
  const { assets, items: [first, second] } = packBatchAssets(items, "imageMaskFill");
  assert.equal(first.maskImageAssetKey, second.maskImageAssetKey);
  assert.deepEqual(Object.values(assets), [[mask], [reference]]);
  assert.deepEqual([first.input, second.input], [
    { prompt: "改为浅色", expectedSourceSha256: "sha-1" },
    { prompt: "替换纹理", expectedSourceSha256: "sha-2" },
  ]);
  assert.equal(second.sampleId, "sample-1");
  assert.deepEqual(assets[second.fillReferenceAssetKey], [reference]);
  assert.equal(items[1].input.fillReferenceImage, reference);
});

test("精模光影参考按角色只传一份，非活动来源不携带旧参考", () => {
  const image = { dataUrl: "data:image/png;base64,mood" };
  const items = ["gpt", "banana"].map(modelKey => ({ sampleId: "sample-1", input: {
    modelKey, refinedLighting: { mode: "reference" }, lightingReferenceImages: [image],
  } }));
  const packed = packBatchAssets(items, "refinedModel");
  assert.deepEqual(packed.assets, { "shared-lighting": [image] });
  assert.ok(packed.items.every(item => item.lightingReferenceAssetKey === "shared-lighting"));
  assert.ok(packed.items.every(item => !("lightingReferenceImages" in item.input)));
  for (const mode of ["original", "preset"]) {
    const inactive = packBatchAssets([{ input: { refinedLighting: { mode }, lightingReferenceImages: [image] } }], "refinedModel");
    assert.deepEqual(inactive.assets, {});
    assert.equal("lightingReferenceAssetKey" in inactive.items[0], false);
    assert.equal("lightingReferenceImages" in inactive.items[0].input, false);
  }
  assert.deepEqual(packBatchAssets(items, "whiteModel").assets, {});
});
