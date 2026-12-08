/**
 * [INPUT]: 依赖全景光影控件、共享输入/逐模型适配/光影批次展开/尺寸规则与内存DOM/存储替身
 * [OUTPUT]: 验证光影卡片选择、版本漂移、草稿隔离、模型准入及批量出图和同步重试边界
 * [POS]: test 的全景光影浏览器交互与请求合同测试，不访问网络、飞书或GPU
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { bindPanoramaLightingControls, normalizePanoramaLighting, panoramaLightingValidation } from "../public/panorama-lighting-controls.js";
import { buildGenerationInput } from "../public/generation-input.js";
import { adaptGenerationInputForModel } from "../public/generation-batch.js";
import { panoramaItemsForSelection } from "../public/generation-task-request.js";
import { betaFeatureUnavailableReason, betaSizeOptions } from "../public/beta-model-rules.js";
import { betaRecoveryActions } from "../public/beta-results.js";
import { generationFeatureUnavailableReason, sizeControlState, sizeSummary } from "../public/model-capabilities.js";

const SHA = "a".repeat(64);
const preset = { id: "recSunset", name: "斜阳长影", version: 3, sha256: SHA, previewUrl: "/api/refined-lighting/preview?id=recSunset" };
const selection = { presetId: preset.id, version: preset.version, sha256: SHA };
const secondPreset = { ...preset, id: "recNight", name: "暖灯静夜", sha256: "b".repeat(64) };
const flux = { key: "aiTextureEnhancement", label: "Flux2 Klein", provider: "comfyui", sizingMode: "source",
  defaultRatio: "source", defaultResolution: "2K", sizes: { source: { "1K": 1048576, "2K": 4194304 } },
  formats: ["png"], qualityOptions: [], defaultFormat: "png", panoramaWorkflow: { id: "panorama-r5-4", sourceSize: true } };
const oneapi = { key: "seedream5Pro", label: "Seedream", provider: "oneapi", defaultRatio: "2:1", defaultResolution: "2K",
  sizes: { "2:1": { "1K": "1440x720", "2K": "2880x1440" } }, formats: ["png"], qualityOptions: [], defaultFormat: "png" };

function fixture(storage = new Map(), storageKey = "main", { reload = null } = {}) {
  const document = { activeElement: null, createElement: tagName => element(tagName) };
  function element(tagName = "div") {
    return { ownerDocument: document, tagName, value: "", textContent: "", children: [], attributes: new Map(), listeners: new Map(),
      classList: { toggle() {} },
      setAttribute(name, value) { this.attributes.set(name, String(value)); }, removeAttribute(name) { this.attributes.delete(name); },
      addEventListener(name, listener) { this.listeners.set(name, listener); },
      append(...children) { this.children.push(...children); }, replaceChildren(...children) { this.children = children; },
      querySelectorAll(tag) { return this.children.flatMap(child => [...(child.tagName === tag ? [child] : []), ...child.querySelectorAll(tag)]); },
      focus() { document.activeElement = this; }, fire(name, event = {}) { return this.listeners.get(name)?.(event); },
    };
  }
  const nodes = new Map();
  const root = element();
  root.querySelector = selector => { if (!nodes.has(selector)) nodes.set(selector, element()); return nodes.get(selector); };
  const controller = bindPanoramaLightingControls({ root, storageKey, reload, storage: {
    getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value),
  } });
  controller.configure({ available: true, presets: [preset, secondPreset] });
  controller.setCapabilities({ panoramaEnhancement: { multipleLightingSelections: true } });
  return { controller, storage, at: key => nodes.get(`[data-panorama-${key}]`) };
}

test("原光影首卡默认勾选且不增加请求，模板/自定义互斥并可明确复位", () => {
  const ui = fixture();
  const originalCard = ui.at("grid").children[0], firstCard = ui.at("grid").children[1];
  assert.equal(originalCard.attributes.has("data-panorama-original"), true);
  assert.equal(originalCard.children[1].textContent, "保留原光影");
  assert.equal(originalCard.attributes.get("aria-pressed"), "true");
  assert.equal(originalCard.children[2].hidden, false);
  assert.deepEqual(ui.controller.getSelections(), []);
  assert.deepEqual(ui.controller.requestFields(), { panoramaLighting: null, prompt: "" });
  assert.equal(ui.controller.requiresOriginalPrompt(), true);
  assert.equal(panoramaItemsForSelection([flux], 1, ui.controller.getSelections()).length, 1);
  ui.at("toggle").fire("click");
  assert.equal(ui.at("grid").hidden, false);
  firstCard.fire("click");
  assert.deepEqual(ui.controller.requestFields().panoramaLighting, selection);
  assert.equal(originalCard.attributes.get("aria-pressed"), "false");
  assert.equal(ui.at("grid").hidden, false);
  assert.equal(firstCard.ownerDocument.activeElement, firstCard);
  assert.equal(ui.at("selected-name").textContent, "斜阳长影");
  firstCard.fire("click");
  assert.equal(originalCard.attributes.get("aria-pressed"), "true", "取消最后模板自动恢复原光影");
  firstCard.fire("click");
  ui.at("prompt").value = "  改成暖灯夜景  "; ui.at("prompt").fire("input");
  assert.equal(ui.controller.requestFields().prompt, "改成暖灯夜景");
  ui.at("clear").fire("click");
  assert.equal(ui.controller.requestFields().panoramaLighting, null);
  assert.equal(ui.controller.requiresOriginalPrompt(), false);
  assert.equal(ui.at("selected-name").textContent, "自定义光影");
  assert.equal(ui.controller.requestFields().prompt, "改成暖灯夜景");
  assert.equal(originalCard.attributes.get("aria-pressed"), "false");
  firstCard.fire("click"); originalCard.fire("click");
  assert.deepEqual(ui.controller.getSelections(), []);
  assert.deepEqual(ui.controller.requestFields(), { panoramaLighting: null, prompt: "" });
  assert.deepEqual(JSON.parse(ui.storage.get("main")), { selections: [], prompt: "" });
  assert.equal(ui.at("selected-name").textContent, "保留原光影");
  assert.equal(ui.controller.requiresOriginalPrompt(), true);
  assert.equal(originalCard.attributes.get("aria-pressed"), "true");
  assert.equal(panoramaItemsForSelection([flux, oneapi], 1, ui.controller.getSelections()).length, 2);
  ui.at("prompt").value = "  "; ui.at("prompt").fire("input");
  assert.equal(originalCard.attributes.get("aria-pressed"), "true", "空白要求沿用原光影合同");
});

test("全景连续多选/重复取消、全部清空与独立要求保留，刷新恢复每张身份", () => {
  const ui = fixture();
  ui.at("toggle").fire("click");
  const firstCard = ui.at("grid").children[1];
  firstCard.fire("click");
  ui.at("grid").children[2].fire("click");
  assert.equal(ui.controller.getSelections().length, 2);
  assert.equal(ui.at("selected-name").textContent, "2 种光影");
  assert.deepEqual(ui.at("grid").children.map(card => card.children[2].hidden), [true, false, false]);
  assert.deepEqual(ui.at("grid").children.map(card => card.children[1].textContent), ["保留原光影", preset.name, secondPreset.name]);
  assert.equal(panoramaItemsForSelection([flux, oneapi], 1, ui.controller.getSelections()).length, 4, "不多展开默认原光影");
  assert.equal(ui.controller.validation(), null);
  const restored = fixture(ui.storage);
  assert.deepEqual(restored.controller.getSelections(), ui.controller.getSelections());
  ui.at("prompt").value = "保留材质颜色"; ui.at("prompt").fire("input");
  assert.equal(ui.at("grid").children[1], firstCard);
  firstCard.fire("click");
  assert.equal(ui.controller.getSelections().length, 1);
  assert.equal(ui.controller.getSelections()[0].presetId, secondPreset.id);
  ui.at("clear").fire("click");
  assert.deepEqual(ui.controller.getSelections(), []);
  assert.equal(ui.controller.requestFields().prompt, "保留材质颜色");
  assert.equal(ui.controller.requiresOriginalPrompt(), false);
});

test("全景多选逐卡检查下架与旧进程能力，不因首卡有效放行其他卡", () => {
  const ui = fixture();
  ui.at("grid").children[1].fire("click"); ui.at("grid").children[2].fire("click");
  ui.controller.setCapabilities({});
  assert.match(ui.controller.validation(), /尚未支持多光影/);
  ui.controller.setCapabilities({ panoramaEnhancement: { multipleLightingSelections: true } });
  ui.controller.configure({ presets: [preset] });
  assert.match(ui.controller.validation(), /更新或下架/);
});

test("全景同ID模板漂移不误勾原光影，保留失效草稿并可用原光影明确恢复", () => {
  const ui = fixture();
  ui.at("grid").children[1].fire("click");
  ui.controller.configure({ presets: [{ ...preset, version: 4, sha256: "c".repeat(64) }] });
  assert.equal(ui.at("grid").children[0].attributes.get("aria-pressed"), "false");
  assert.equal(ui.at("grid").children[0].children[2].hidden, true);
  assert.equal(ui.at("grid").children[1].attributes.get("aria-pressed"), "false");
  assert.equal(ui.at("grid").children[1].children[2].hidden, true);
  assert.match(ui.controller.validation(), /更新或下架/);
  assert.deepEqual(ui.controller.requestFields().panoramaLighting, selection);
  assert.equal(ui.at("selected-name").textContent, "重新选择光影模板");
  assert.equal(ui.at("clear").hidden, false);
  ui.at("grid").children[0].fire("click");
  assert.equal(ui.controller.validation(), null);
  assert.deepEqual(ui.controller.getSelections(), []);
  assert.equal(ui.at("grid").children[0].attributes.get("aria-pressed"), "true");
  ui.at("grid").children[1].fire("click");
  ui.controller.configure({ presets: [] });
  assert.match(ui.controller.validation(), /更新或下架/);
  ui.at("clear").fire("click");
  assert.equal(ui.controller.validation(), null);
  assert.deepEqual(ui.controller.getSelections(), []);
});

test("首位原光影加入键盘导航，选模板与填写要求保留卡片图片节点和焦点", () => {
  const ui = fixture();
  ui.at("toggle").fire("click");
  const grid = ui.at("grid"), cards = [...grid.children], preview = cards[1].children[0];
  const key = value => grid.fire("keydown", { key: value, preventDefault() {} });
  cards[0].focus(); key("ArrowRight");
  assert.equal(cards[0].ownerDocument.activeElement, cards[1]);
  cards[1].fire("click");
  assert.equal(cards[0].ownerDocument.activeElement, cards[1], "预设点击不能错位聚焦原光影");
  ui.at("prompt").value = "保留材质"; ui.at("prompt").fire("input");
  cards.forEach((card, index) => assert.equal(grid.children[index], card));
  assert.equal(grid.children[1].children[0], preview);
  assert.equal(preview.src, preset.previewUrl);
  key("End"); assert.equal(cards[0].ownerDocument.activeElement, cards[2]);
  key("Home"); assert.equal(cards[0].ownerDocument.activeElement, cards[0]);
  key("Escape");
  assert.equal(grid.hidden, true);
  assert.equal(cards[0].ownerDocument.activeElement, ui.at("toggle"));
});

test("刷新期间原光影与模板都禁用，不能清掉既有选择和要求", async () => {
  let finishRefresh;
  const ui = fixture(new Map(), "main", { reload: () => new Promise(resolve => { finishRefresh = resolve; }) });
  ui.at("grid").children[1].fire("click");
  ui.at("prompt").value = "傍晚"; ui.at("prompt").fire("input");
  const refresh = ui.at("refresh").fire("click");
  assert.equal(ui.at("refresh").disabled, true);
  assert.ok(ui.at("grid").children.every(card => card.disabled));
  ui.at("grid").children[0].fire("click");
  assert.deepEqual(ui.controller.requestFields(), { panoramaLighting: selection, prompt: "傍晚" });
  finishRefresh({ refinedLighting: { presets: [preset, secondPreset] } });
  await refresh;
  assert.equal(ui.at("refresh").disabled, false);
  assert.ok(ui.at("grid").children.every(card => !card.disabled));
  assert.deepEqual(ui.controller.requestFields(), { panoramaLighting: selection, prompt: "傍晚" });
});

test("旧单卡草稿迁移与重复身份去重，不持久化预览和正文", () => {
  const storage = new Map([["main", JSON.stringify({ selection, prompt: "傍晚" })]]);
  assert.equal(fixture(storage).controller.getSelections()[0].presetId, preset.id);
  storage.set("main", JSON.stringify({ selections: [selection, selection], prompt: "" }));
  assert.equal(fixture(storage).controller.getSelections().length, 1);
});

test("全景卡片下架阻断选择，Main/Beta草稿互相隔离且不保存正文", () => {
  const storage = new Map(), main = fixture(storage, "main");
  main.at("grid").children[1].fire("click");
  main.at("prompt").value = "傍晚"; main.at("prompt").fire("input");
  const restored = fixture(storage, "main"), beta = fixture(storage, "beta");
  assert.deepEqual(restored.controller.requestFields(), { panoramaLighting: selection, prompt: "傍晚" });
  assert.equal(beta.controller.requestFields().panoramaLighting, null);
  assert.equal(beta.at("grid").children[0].attributes.get("aria-pressed"), "true");
  restored.controller.configure({ presets: [] });
  assert.match(restored.controller.validation(), /更新或下架/);
  assert.deepEqual(normalizePanoramaLighting(selection), selection);
  assert.throws(() => normalizePanoramaLighting({ ...selection, prompt: "注入正文" }), /身份无效/);
  assert.equal(panoramaLightingValidation(null, {}), null);
  assert.doesNotMatch(storage.get("main"), /previewUrl|光影提示词|reference/);
});

test("全景用户光影要求和卡片身份透传，普通功能不携全景卡片", () => {
  const base = { model: flux, prompt: { panorama: "改成夜晚", free: "自由词", refined: "精模词" }, panoramaLighting: selection,
    renderMode: { mode: "smart-default" }, referenceImages: [], emptyRoomFields: {} };
  const panorama = buildGenerationInput({ ...base, featureMode: "panoramaEnhancement" });
  assert.equal(panorama.prompt, "改成夜晚"); assert.deepEqual(panorama.panoramaLighting, selection);
  assert.equal(buildGenerationInput({ ...base, featureMode: "effectEnhancement" }).prompt, "");
  assert.equal("panoramaLighting" in buildGenerationInput({ ...base, featureMode: "free" }), false);
});

test("R5_4全景只提供原尺寸，普通Flux保留2K，混选API逐模型使用自身档位", () => {
  const sourceImage = { width: 4096, height: 2048 };
  const controls = sizeControlState({ model: flux, featureMode: "panoramaEnhancement", currentResolution: "4K" });
  assert.deepEqual(controls.resolutionOptions.map(option => option.value), ["original"]);
  assert.equal(sizeSummary({ model: flux, featureMode: "panoramaEnhancement", sourceImage }).exactSize, "4096 × 2048 · R5_4 全景");
  assert.equal(sizeControlState({ model: flux, featureMode: "refinedModel" }).resolution, "2K");
  const input = { resolution: "original", ratio: "2:1", ratioMode: "original", outputFormat: "png" };
  assert.equal(adaptGenerationInputForModel(input, flux, { featureMode: "panoramaEnhancement", sourceImage }).resolution, "original");
  assert.equal(adaptGenerationInputForModel(input, oneapi, { featureMode: "panoramaEnhancement", sourceImage }).resolution, "2K");
  const beta = betaSizeOptions({ models: [flux], featureMode: "panoramaEnhancement" });
  assert.equal(beta.resolution, "original"); assert.match(beta.resolutionOptions[0].label, /原图尺寸/);
});


test("全景R5_4旧目录阻断普通Flux回退，新目录/OneAPI及原质感门禁保持正确", () => {
  const reason = "当前服务尚未加载R5_4全景链路，请使用已更新的工作台入口";
  assert.equal(generationFeatureUnavailableReason("panoramaEnhancement", ["panoramaEnhancement"], [{ ...flux, panoramaWorkflow: undefined }]), reason);
  assert.equal(generationFeatureUnavailableReason("panoramaEnhancement", ["panoramaEnhancement"], [{ ...flux, panoramaWorkflow: { id: "old-panorama" } }]), reason);
  assert.equal(generationFeatureUnavailableReason("panoramaEnhancement", ["panoramaEnhancement"], [oneapi, flux]), null);
  assert.equal(generationFeatureUnavailableReason("panoramaEnhancement", ["panoramaEnhancement"], [oneapi]), null);
  assert.equal(generationFeatureUnavailableReason("panoramaEnhancement", null, [oneapi]), reason);
  assert.equal(generationFeatureUnavailableReason("panoramaEnhancement", ["textureEnhancement"], [flux]), reason);
  assert.equal(generationFeatureUnavailableReason("free", null, [{ ...flux, panoramaWorkflow: undefined }]), null);
  assert.match(generationFeatureUnavailableReason("textureEnhancement", null), /尚未加载质感增强/);
  assert.equal(generationFeatureUnavailableReason("textureEnhancement", ["textureEnhancement"]), null);
});

test("Main在START和重试前复核所选模型，Beta批次准入和按钮均复核R5_4身份", async () => {
  const [main, beta] = await Promise.all([readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../public/beta-app.js", import.meta.url), "utf8")]);
  assert.match(main, /generationFeatureUnavailableReason\(state\.featureMode, state\.generationFeatureModes, selectedModels\(\)\)/);
  assert.match(main, /getUnavailableReason: \(\) => [^\n]*generationUnavailableReason\(\)/);
  assert.match(main, /async function generate\([^]*?const unavailableReason = generationUnavailableReason\(\);\s*if \(unavailableReason\) \{ showToast\(unavailableReason\); return; \}/);
  const admission = beta.match(/function assertFeatureConfig\(\) \{([^]*?)\n\}/)?.[1];
  assert.ok(admission);
  assert.match(admission, /generationFeatureUnavailableReason\(state\.featureMode, state\.catalog\.generationFeatureModes, selectedModels\(\)\)/);
  assert.match(admission, /if \(unavailableReason\) throw new Error\(unavailableReason\)/);
  assert.match(beta, /const lightingIssue = [^;]*?generationFeatureUnavailableReason\(state\.featureMode, state\.catalog\.generationFeatureModes, selectedModels\(\)\)/);
});


test("Beta补出图按原任务复核全景目录，仅同步复用原图并绕过出图门禁", async () => {
  const source = await readFile(new URL("../public/beta-app.js", import.meta.url), "utf8");
  const start = source.match(/async function startBatch\([^]*?\n\}/)?.[0];
  assert.ok(start);
  const requests = [];
  const monitor = { submit: payload => requests.push(payload) };
  const state = { featureMode: "free", selectedModelKeys: [oneapi.key],
    catalog: { models: [oneapi, { ...flux, panoramaWorkflow: undefined }] }, betaConfig: { retryScopes: ["generation", "sync"] } };
  const startBatch = new Function("state", "betaRecoveryActions", "betaFeatureUnavailableReason",
    "generationFeatureUnavailableReason", "jobMonitor", `return (${start})`)(
    state, betaRecoveryActions, betaFeatureUnavailableReason, generationFeatureUnavailableReason, monitor,
  );
  const previousJob = { jobId: "beta-panorama-original", status: "failed", featureMode: "panoramaEnhancement",
    result: { retryWork: { generate: 1, sync: 1 } } };
  await assert.rejects(startBatch(previousJob, "generation"), /尚未加载R5_4全景链路/);
  state.catalog.generationFeatureModes = ["panoramaEnhancement"];
  await assert.rejects(startBatch(previousJob, "generation"), /尚未加载R5_4全景链路/);
  assert.equal(requests.length, 0);
  await startBatch(previousJob, "sync");
  state.catalog.models = [oneapi, flux];
  await startBatch(previousJob, "generation");
  assert.deepEqual(requests.map(({ retryOfJobId, retryScope }) => [retryOfJobId, retryScope]), [
    [previousJob.jobId, "sync"], [previousJob.jobId, "generation"],
  ]);
});
