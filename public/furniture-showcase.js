/**
 * [INPUT]: 依赖家具场景和相机目录、本地 GLB 取景器和旋转手势、共用上传和任务工具及家具宣传图 API 的透视与推理配置
 * [OUTPUT]: 管理素材原子替换、全区网格取景、同机位干净图与透视导向、推理模型选择、旧任务同设置恢复和验款
 * [POS]: public 的家具宣传图工作区控制器，主工作台和独立页共用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { mountWorkspaceControls } from "./ai-render-studio-host.js";
import { api, fillSelect, formatBytes, readFileAsInput } from "./workbench-utils.js";
import { readImageDimensions } from "./image-ratio.js";
import { referenceImageMime } from "./reference-image-format.js";
import { prepareBrowserImageDownload } from "./generation-results.js?v=7";
import { bindResultImageViewer } from "./result-image-viewer.js";
import { bindFurnitureModelOrbit } from "./furniture-model-orbit.js?v=3";
import {
  FURNITURE_SCENES, FURNITURE_VIEW_ANGLES, FURNITURE_VIEW_HEIGHTS, FURNITURE_CUSTOM_VIEW,
  FURNITURE_COMPOSITIONS, FURNITURE_RATIOS,
} from "./furniture-showcase-config.js";

const API = "/api/furniture-showcase";
const SESSION_KEY = "canvas-lab:furniture-showcase:job:v1";
const DEFAULT_VIEW = "front_left_45";
const DEFAULT_HEIGHT = "eye_level";
const DEFAULT_RATIO = "1:1";
const CUSTOM_VIEW_LABEL = "自定义视角";
const DEFAULT_POLICY = { maxBytesPerImage: 8 * 1024 * 1024, maxDimension: 4096, maxPixels: 16 * 1024 * 1024 };
const POLL_INTERVAL = 1200;
const nodes = new Map([...document.querySelectorAll("[id]")].map(element => [element.id, element]));
const by = suffix => nodes.get(`furniture${suffix}`);
const settings = by("SettingsForm");
const actions = by("Actions");
const viewer = bindResultImageViewer();
const sceneById = new Map(FURNITURE_SCENES.map(scene => [scene.id, scene]));

const sidebar = settings.closest("aside");
if (mountWorkspaceControls("furnitureShowcase", settings, actions)) {
  sidebar.remove();
  document.body.classList.add("studio-integrated", "furniture-docked");
} else {
  void import("./custom-select.js?v=10");
}

const state = {
  config: null,
  configLoading: false,
  asset: null,
  uploadRevision: 0,
  reading: false,
  orbiting: false,
  scene: "auto",
  frozenScene: null,
  frozenLighting: null,
  frozenModel: null,
  directorModelKey: null,
  result: null,
  snapshot: null,
  jobId: null,
  running: false,
  checking: false,
  uncertain: false,
  resubmit: false,
  downloading: false,
  pollTimer: null,
};

const setVisibility = (suffix, visible) => {
  const element = by(suffix);
  if (element.hidden === visible) element.hidden = !visible;
};
const toOptions = rows => rows.map(({ id, label }) => ({ value: id, label }));
const labelFor = (rows, id) => rows.find(row => row.id === id)?.label;
const isBusy = () => state.running || state.checking || state.uncertain;
function currentCamera() {
  const asset = state.asset;
  if (asset?.kind !== "model") return { view: "source", viewHeight: null };
  const view = by("View").value;
  const front = Number(by("Front").value);
  if (view === FURNITURE_CUSTOM_VIEW) return { view, viewHeight: null, front, freeView: asset.freeView };
  return { view, viewHeight: by("ViewHeight").value, front };
}

const renderCamera = ({ view, viewHeight, front, ratio, freeView }) => ({ angle: view, height: viewHeight, front, ratio, freeView });

function notice(suffix, message = "") {
  const element = by(suffix);
  if (element.textContent !== message) element.textContent = message;
  setVisibility(suffix, Boolean(message));
}

function setImage(suffix, source) {
  const image = by(suffix);
  if (source && image.getAttribute("src") !== source) image.src = source;
  if (!source) image.removeAttribute("src");
  setVisibility(suffix, Boolean(source));
}

// --- 场景、拍摄选项与本地预览 ---

function chooseScene(id, { close = false } = {}) {
  state.scene = id;
  state.frozenScene = null;
  state.frozenLighting = null;
  state.frozenModel = null;
  const scene = sceneById.get(id);
  by("SelectedSceneName").textContent = scene?.label || "自动搭配";
  setImage("SelectedSceneImage", scene?.thumbnail);
  for (const button of by("SceneOptions").querySelectorAll("[data-furniture-scene]")) {
    button.setAttribute("aria-pressed", String(button.value === id));
  }
  if (close) {
    by("ScenePicker").open = false;
    by("SceneSummary").focus({ preventScroll: true });
  }
}

function sceneButton(scene) {
  const button = by("SceneOptions").ownerDocument.createElement("button");
  button.type = "button";
  button.className = "furniture-scene-option";
  button.value = scene.id;
  button.dataset.furnitureScene = scene.id;
  if (scene.description) button.title = scene.description;
  if (scene.thumbnail) {
    const image = button.ownerDocument.createElement("img");
    image.src = scene.thumbnail;
    image.loading = "lazy";
    image.alt = "";
    image.addEventListener("error", () => image.remove(), { once: true });
    button.append(image);
  }
  const label = button.ownerDocument.createElement("span");
  label.textContent = scene.label;
  button.append(label);
  button.addEventListener("click", () => { chooseScene(scene.id, { close: true }); render(); });
  return button;
}

function installScenes() {
  const options = by("SceneOptions");
  options.append(sceneButton({ id: "auto", label: "自动搭配" }));
  for (const [group, name] of [["indoor", "室内"], ["outdoor", "室外"]]) {
    const section = options.ownerDocument.createElement("section");
    section.className = "furniture-scene-group";
    section.setAttribute("aria-label", name);
    const label = options.ownerDocument.createElement("h3");
    label.textContent = name;
    section.append(label, ...FURNITURE_SCENES.filter(scene => scene.group === group).map(sceneButton));
    options.append(section);
  }
  chooseScene("auto");
  by("ScenePicker").addEventListener("keydown", event => {
    if (event.key !== "Escape" || !by("ScenePicker").open) return;
    event.preventDefault();
    event.stopPropagation();
    by("ScenePicker").open = false;
    by("SceneSummary").focus({ preventScroll: true });
  });
}

async function readPhoto(file) {
  const policy = { ...DEFAULT_POLICY, ...state.config?.imagePolicy };
  if (!file.size || file.size > policy.maxBytesPerImage) {
    throw new Error(`请上传 ${formatBytes(policy.maxBytesPerImage)} 以内的有效图片。`);
  }
  const mime = referenceImageMime(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (!mime || (policy.accept && !policy.accept.includes(mime))) throw new Error("请选择 PNG、JPEG、WebP 图片或 GLB 模型。");
  const { dataUrl, name, size } = await readFileAsInput(file);
  const normalized = `data:${mime};base64,${dataUrl.slice(dataUrl.indexOf(",") + 1)}`;
  const { width, height } = await readImageDimensions(normalized, name);
  if (width > policy.maxDimension || height > policy.maxDimension || width * height > policy.maxPixels) {
    throw new Error(`图片超出尺寸上限。请上传单边 ≤ ${policy.maxDimension} px，且总像素 ≤ ${Math.floor(policy.maxPixels / 1e6)} MP 的图片。`);
  }
  return { dataUrl: normalized, name, size, type: mime, width, height };
}

function capture(renderer, name, camera) {
  const options = renderCamera(camera);
  const { dataUrl, perspective = null } = renderer.capturePerspective?.(options) ?? { dataUrl: renderer.capture(options) };
  const encoded = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const size = 3 * encoded.length / 4 - (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0);
  const policy = { ...DEFAULT_POLICY, ...state.config?.imagePolicy };
  if (size > policy.maxBytesPerImage) throw new Error(`当前模型取景图超出 ${formatBytes(policy.maxBytesPerImage)}，请更换模型文件。`);
  return { image: { dataUrl, name: `${name.replace(/\.glb$/i, "")}.png`, type: "image/png", size }, perspective };
}

function setViewSelection(asset, selected) {
  const options = FURNITURE_VIEW_ANGLES.filter(({ id }) => asset?.kind === "model" ? id !== "source" : id === "source");
  const viewOptions = toOptions(options);
  if (asset?.freeView) viewOptions.push({ value: FURNITURE_CUSTOM_VIEW, label: CUSTOM_VIEW_LABEL });
  fillSelect(by("View"), viewOptions, selected);
}

function setCameraControls(asset, values) {
  if (asset?.kind === "model") asset.freeView = values?.freeView;
  setViewSelection(asset, asset?.kind === "model" ? values?.view || DEFAULT_VIEW : "source");
  by("ViewHeight").value = values?.viewHeight || DEFAULT_HEIGHT;
  by("Front").value = String(values?.front ?? 0);
  for (const id of ["ViewHeight", "Front"]) by(id).dispatchEvent(new Event("change"));
}

function resetResult() {
  state.result = null;
  remember(null);
  by("Review").checked = false;
  notice("ResultError");
}

async function useFile(file) {
  if (!file || isBusy()) return;
  const revision = ++state.uploadRevision;
  state.reading = true;
  let renderer;
  notice("SourceError");
  render();
  try {
    let next;
    if (/\.glb$/i.test(file.name) || file.type === "model/gltf-binary") {
      const { loadFurnitureModel } = await import("./furniture-model-preview.js?v=6");
      renderer = await loadFurnitureModel(file);
      if (revision !== state.uploadRevision) return;
      const frames = capture(renderer, file.name, {
        view: DEFAULT_VIEW, viewHeight: DEFAULT_HEIGHT, front: 0, ratio: by("Ratio").value,
      });
      next = { kind: "model", name: file.name, renderer, ...frames };
    } else {
      const image = await readPhoto(file);
      if (revision !== state.uploadRevision) return;
      next = { kind: "image", name: file.name, image };
    }
    state.asset?.renderer?.dispose();
    state.asset = next;
    renderer = null;
    setCameraControls(next);
    state.frozenScene = null;
    state.frozenLighting = null;
    state.frozenModel = null;
    showConfigMessage();
    resetResult();
    notice("JobError");
  } catch (error) {
    if (revision === state.uploadRevision) notice("SourceError", error.message);
  } finally {
    renderer?.dispose();
    if (revision === state.uploadRevision) {
      state.reading = false;
      render();
    }
  }
}

function removeFile() {
  if (isBusy()) return;
  state.uploadRevision += 1;
  state.reading = false;
  state.asset?.renderer?.dispose();
  state.asset = null;
  state.frozenScene = null;
  state.frozenLighting = null;
  state.frozenModel = null;
  setCameraControls(null);
  showConfigMessage();
  resetResult();
  notice("SourceError");
  notice("JobError");
  render();
  by("Upload").focus({ preventScroll: true });
}

function updateCapture() {
  if (state.reading || !state.asset?.renderer) return;
  try {
    Object.assign(state.asset, capture(state.asset.renderer, state.asset.name, {
      ...currentCamera(), ratio: by("Ratio").value,
    }));
    resetResult();
    notice("SourceError");
  } catch (error) {
    state.asset.image = null;
    state.asset.perspective = null;
    notice("SourceError", error.message);
  }
}

function commitOrbit(freeView) {
  const asset = state.asset;
  if (!asset?.renderer) return;
  const view = FURNITURE_CUSTOM_VIEW;
  const camera = { ...currentCamera(), view, viewHeight: null, freeView, ratio: by("Ratio").value };
  try {
    Object.assign(asset, capture(asset.renderer, asset.name, camera));
    asset.freeView = freeView;
    if (by("View").value !== view) setViewSelection(asset, view);
    resetResult();
    notice("SourceError");
    showConfigMessage();
    if (!state.orbiting) render();
  } catch (error) {
    notice("SourceError", error.message);
  }
}

function orbitViewportSize() {
  const { clientWidth: width, clientHeight: height } = by("OrbitFrame");
  return { width, height };
}

function orbitCameraSettings(viewport) {
  return { ...renderCamera({ ...currentCamera(), ratio: by("Ratio").value }), viewport };
}

function activeOrbitView() {
  const asset = state.asset;
  if (!asset?.renderer || by("OrbitPreview").hidden || state.result || state.reading || isBusy()) return null;
  return { renderer: asset.renderer, settings: orbitCameraSettings(orbitViewportSize()) };
}

function renderOrbitViewport(visible) {
  const layer = by("OrbitPreview");
  const renderer = state.asset?.renderer;
  const stage = by("Stage");
  stage.classList.toggle("has-model-viewport", Boolean(visible && renderer));
  if (!visible || !renderer) {
    setVisibility("OrbitPreview", false);
    if (!renderer && layer.firstChild) layer.replaceChildren();
    return false;
  }
  if (layer.firstChild !== renderer.previewElement) layer.replaceChildren(renderer.previewElement);
  setVisibility("OrbitPreview", true);
  try {
    if (!state.orbiting) {
      const viewport = orbitViewportSize();
      if (viewport.width && viewport.height) renderer.renderPreview(orbitCameraSettings(viewport));
    }
    return true;
  } catch (error) {
    stage.classList.remove("has-model-viewport");
    setVisibility("OrbitPreview", false);
    notice("SourceError", error.message);
    return false;
  }
}

function bindUpload() {
  const input = by("SourceInput");
  const open = () => input.click();
  for (const id of ["Upload", "Replace"]) {
    const button = by(id);
    button.addEventListener("click", open);
    button.addEventListener("dragover", event => {
      if (button.disabled || !event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      button.classList.add("dragging");
    });
    button.addEventListener("dragleave", event => {
      if (!button.contains(event.relatedTarget)) button.classList.remove("dragging");
    });
    button.addEventListener("drop", event => {
      event.preventDefault();
      button.classList.remove("dragging");
      if (button.disabled) return;
      const files = event.dataTransfer?.files;
      if (files?.length > 1) notice("SourceError", "每次请上传一件家具的图片或模型。");
      else void useFile(files?.[0]);
    });
  }
  by("AngleImage").addEventListener("click", open);
  by("Remove").addEventListener("click", removeFile);
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    input.value = "";
    void useFile(file);
  });
}

function cameraLabel(view, height) {
  if (view === "source") return "原图视角";
  if (view === FURNITURE_CUSTOM_VIEW) return CUSTOM_VIEW_LABEL;
  return [labelFor(FURNITURE_VIEW_ANGLES, view), labelFor(FURNITURE_VIEW_HEIGHTS, height)].filter(Boolean).join(" · ");
}

function aspectFor(ratio) {
  return FURNITURE_RATIOS.includes(ratio) ? ratio.replace(":", " / ") : "1";
}

function render() {
  const busy = isBusy();
  const locked = busy || state.reading || state.orbiting;
  const { asset, result } = state;
  const image = asset?.image;
  const threeD = asset?.kind === "model";
  const modelReady = Boolean(state.config?.available && modelForRatio(by("Ratio").value));
  const directorEnabled = state.config?.directorEnabled === true;
  const directorReady = !directorEnabled || (state.config.directorAvailable !== false && selectedDirectorModel()?.available === true);
  const detail = by("Composition").value === "detail";
  const customView = currentCamera().view === FURNITURE_CUSTOM_VIEW;
  const canGenerate = Boolean(image && modelReady && directorReady && !state.configLoading && (!detail || by("Detail").value.trim())
    && (!customView || state.config.supportsFreeView === true));
  const count = asset ? "1 / 1" : "0 / 1";
  if (by("SourceCount").textContent !== count) by("SourceCount").textContent = count;
  setVisibility("Upload", !asset);
  setVisibility("SourceSummary", Boolean(asset));
  setVisibility("Remove", Boolean(asset));
  const name = asset?.name || "";
  if (by("SourceName").textContent !== name) by("SourceName").textContent = name;
  setImage("Thumb", image?.dataUrl);
  for (const id of ["Upload", "Replace", "Remove", "SourceInput", "AngleImage"]) by(id).disabled = busy || state.orbiting;
  by("AngleImage").textContent = threeD ? "重新上传 GLB 调整机位" : "更换角度图";
  setVisibility("AngleImage", Boolean(asset && !asset.renderer));
  setVisibility("ModelCamera", Boolean(threeD));
  setVisibility("DetailField", detail);
  setVisibility("DirectorField", directorEnabled);
  const directorVersion = state.config?.directorPrompt?.version;
  notice("DirectorPromptVersion", directorEnabled && directorVersion ? `提示词版本 ${directorVersion}` : "");
  for (const id of ["View", "ViewHeight", "Front"]) by(id).disabled = locked || !asset?.renderer;
  if (customView) by("ViewHeight").disabled = true;
  for (const id of ["Composition", "Detail", "Prompt"]) by(id).disabled = locked;
  by("Ratio").disabled = locked || Boolean(threeD && !asset.renderer);
  by("DirectorModel").disabled = locked || state.configLoading || !state.config?.directorModels?.some(model => model.available);
  by("ScenePicker").inert = locked;
  by("Refresh").disabled = busy || state.configLoading;
  by("Generate").disabled = locked || !canGenerate;
  by("Generate").setAttribute("aria-busy", String(busy));
  by("Generate").setAttribute("aria-label", busy ? "家具宣传图生成中" : "开始生成家具宣传图");
  by("GenerateLabel").textContent = busy ? "RUNNING…" : "START";
  actions.querySelector(".generation-actions").classList.toggle("is-busy", busy);
  setVisibility("Resume", state.uncertain);
  by("Resume").disabled = state.checking;
  by("Resume").textContent = state.resubmit ? "用同一任务重试" : "检查现有任务";
  const showResult = Boolean(result && !busy && !state.reading);
  const showLive = Boolean(image && !showResult && !busy && !state.reading);
  setVisibility("LivePreview", showLive);
  const orbitable = renderOrbitViewport(showLive);
  by("OrbitFrame").classList.toggle("is-orbitable", orbitable);
  setVisibility("OrbitHint", orbitable);
  if (orbitable) by("SourcePreview").setAttribute("aria-describedby", by("OrbitHint").id);
  else by("SourcePreview").removeAttribute("aria-describedby");
  by("SourcePreview").title = orbitable ? "拖动旋转，点击查看送图" : "点击查看大图";
  setVisibility("ResultPanel", showResult);
  setVisibility("Empty", !showResult && !showLive && !busy && !state.reading);
  setVisibility("JobState", busy || state.reading);
  if (state.reading) by("JobMessage").textContent = "正在读取家具素材…";
  if (showLive) {
    const camera = currentCamera();
    const label = cameraLabel(camera.view, camera.viewHeight);
    by("PreviewLabel").textContent = `${orbitable ? "三维取景" : "实际送图预览"} · ${label}`;
    by("LivePreview").style.setProperty("--furniture-aspect", image.width ? `${image.width} / ${image.height}` : aspectFor(by("Ratio").value));
    setImage("SourcePreview", image.dataUrl);
  } else if (!busy) setImage("SourcePreview");
  if (showResult) {
    setVisibility("ReviewField", result.needsReview);
    by("Download").disabled = state.downloading || (result.needsReview && !by("Review").checked);
    by("ChangeScene").disabled = by("Reuse").disabled = !asset || !image;
  }
}

function modelForRatio(ratio) {
  const { models = [], defaultModelKey, defaultModelByRatio = {} } = state.config || {};
  const supports = model => model.available && model.ratios?.includes(ratio);
  return [state.frozenModel, defaultModelByRatio[ratio], defaultModelKey]
    .map(key => models.find(model => model.key === key && supports(model))).find(Boolean) ?? models.find(supports);
}

function selectedDirectorModel() {
  return state.config?.directorModels?.find(model => model.key === state.directorModelKey);
}

function fillDirectorOptions() {
  if (state.config?.directorEnabled !== true) return;
  const select = by("DirectorModel");
  const selected = state.directorModelKey ?? state.config.defaultDirectorModelKey;
  const models = state.config.directorModels ?? [];
  const options = models.map(model => ({ value: model.key, label: `${model.label}${model.available ? "" : "（不可用）"}` }));
  if (!options.some(option => option.value === selected)) {
    options.unshift({ value: selected || "", label: selected ? "已选推理模型（不可用）" : "请选择推理模型" });
  }
  fillSelect(select, options, selected || "");
  for (const option of select.options) option.disabled = !models.some(model => model.key === option.value && model.available);
  state.directorModelKey = selected || null;
}

function showConfigMessage() {
  if (state.config?.available) {
    const awaitingSupport = currentCamera().view === FURNITURE_CUSTOM_VIEW && state.config.supportsFreeView !== true;
    const ratioUnavailable = !modelForRatio(by("Ratio").value);
    const directorModel = selectedDirectorModel();
    const directorUnavailable = state.config.directorEnabled === true && directorModel?.available !== true;
    const directorPromptUnavailable = state.config.directorEnabled === true && state.config.directorAvailable === false;
    notice("ConfigError", awaitingSupport ? "当前工作台服务需要更新才能使用自定义视角出图。"
      : ratioUnavailable ? "当前已连接的模型不支持此画幅，请调整画幅后生成。"
      : directorPromptUnavailable ? state.config.directorReason || "摄影导演的生成配置不可用，请刷新配置。"
      : directorUnavailable ? directorModel?.unavailableReason || `${directorModel?.label || "已选推理模型"}不可用，请检查 OneAPI 连接或选择其他推理模型。` : "");
  }
}

async function loadConfig() {
  if (state.configLoading) return;
  state.configLoading = true;
  notice("ConfigError");
  render();
  try {
    state.config = await api(`${API}/config`);
    fillDirectorOptions();
    if (!state.config.available) notice("ConfigError", state.config.reason || "当前没有可用的生成模型，请检查工作台连接。");
    showConfigMessage();
  } catch (error) {
    state.config = null;
    notice("ConfigError", `生成配置读取失败。 ${error.message}`);
  } finally {
    state.configLoading = false;
    render();
  }
}

// --- 冻结任务参数、恢复与验款 ---

function remember(jobId) {
  state.jobId = jobId;
  try {
    if (jobId) sessionStorage.setItem(SESSION_KEY, jobId);
    else sessionStorage.removeItem(SESSION_KEY);
  } catch { /* 工作台仍可使用内存态。 */ }
}

function validImageUrl(value) {
  if (typeof value !== "string") return null;
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) return value;
  try {
    const url = new URL(value, window.location.href);
    if (url.origin === window.location.origin && !url.pathname.startsWith("//") && /^https?:$/.test(url.protocol)) {
      return `${url.pathname}${url.search}`;
    }
  } catch { /* 让缺失成片进入可见的错误路径。 */ }
  return null;
}

function restoreSettings(request, { sameScene = true } = {}) {
  if (!request || !state.asset) return;
  chooseScene(request.scene || "auto");
  if (sameScene) {
    state.frozenScene = request.scene === "auto" ? request.resolvedScene : null;
    state.frozenLighting = request.lighting ?? null;
  }
  state.frozenModel = request.modelKey;
  if (request.directorModelKey) {
    state.directorModelKey = request.directorModelKey;
    fillDirectorOptions();
  }
  by("Composition").value = request.composition || "product";
  by("Detail").value = request.detailTarget || "";
  by("Ratio").value = request.ratio || DEFAULT_RATIO;
  by("Prompt").value = request.requirements || "";
  setCameraControls(state.asset, request);
  showConfigMessage();
  for (const id of ["Composition", "Ratio"]) by(id).dispatchEvent(new Event("change"));
}

function finish(result) {
  const request = result?.request || state.snapshot || {};
  const frozen = result?.comparisonImage || state.snapshot?.sourceImage;
  const sourceUrl = validImageUrl(frozen?.dataUrl);
  const resultUrl = validImageUrl(result?.images?.[0]?.url);
  if (!sourceUrl || !resultUrl) throw new Error("任务结果缺少可展示的成片或实际送图。");
  if (!state.asset) {
    state.asset = {
      kind: request.sourceKind === "model" ? "model" : "image",
      name: frozen.name || "上次实际送图",
      image: { ...frozen, dataUrl: sourceUrl },
      perspective: request.sourceKind === "model" ? result?.perspective ?? state.snapshot?.perspective ?? null : null,
    };
    restoreSettings(request);
  }
  state.result = { resultUrl, request, needsReview: request.reviewStatus !== "generated" };
  by("Review").checked = false;
  by("ResultPanel").style.setProperty("--furniture-aspect", aspectFor(request.ratio));
  const camera = cameraLabel(request.view, request.viewHeight);
  by("SubmittedLabel").textContent = ["本次实际送图", camera].filter(Boolean).join(" · ");
  const { actualOutputWidth, actualOutputHeight } = result?.upstream?.metadata || {};
  const imageSize = actualOutputWidth && actualOutputHeight
    ? `${actualOutputWidth} × ${actualOutputHeight}` : request.size?.replace?.("x", " × ");
  const directorName = request.directorModelLabel || state.config?.directorModels?.find(model => model.key === request.directorModelKey)?.label;
  by("ResultMeta").textContent = [sceneById.get(request.resolvedScene || request.scene)?.label,
    labelFor(FURNITURE_COMPOSITIONS, request.composition), request.ratio, imageSize, directorName].filter(Boolean).join(" · ");
  setImage("SubmittedPreview", sourceUrl);
  setImage("ResultPreview", resultUrl);
  notice("ResultError");
}

function acceptJob(job) {
  if (!job || job.jobId !== state.jobId || !["running", "success", "failed"].includes(job.status)) {
    throw new Error("任务状态返回不完整。");
  }
  clearTimeout(state.pollTimer);
  state.running = job.status === "running";
  state.uncertain = state.resubmit = false;
  notice("JobError");
  if (state.running) {
    by("JobMessage").textContent = job.message || "正在生成家具宣传图…";
    state.pollTimer = setTimeout(checkJob, POLL_INTERVAL);
  } else if (job.status === "success") {
    try { finish(job.result); }
    catch (error) { notice("JobError", error.message); }
  } else {
    notice("JobError", job.error || "生成未完成，请检查设置后再试。");
  }
  if (!state.running) state.snapshot = null;
  render();
}

async function checkJob() {
  if (!state.jobId || state.checking) return;
  const id = state.jobId;
  state.checking = true;
  render();
  try {
    const { job } = await api(`${API}/jobs/${encodeURIComponent(id)}`);
    if (id === state.jobId) acceptJob(job);
  } catch (error) {
    if (id !== state.jobId) return;
    clearTimeout(state.pollTimer);
    if (error.statusCode === 404 && state.snapshot) {
      state.running = false;
      state.uncertain = state.resubmit = true;
      by("JobMessage").textContent = "尚未查到提交结果，可用同一任务编号重试。";
      notice("JobError");
    } else if (error.statusCode === 404) {
      state.running = state.uncertain = false;
      state.snapshot = null;
      remember(null);
      notice("JobError", "任务尚未接收或已过期，请检查设置后重新发起。");
    } else {
      state.uncertain = true;
      by("JobMessage").textContent = "暂时无法确认已有任务，请检查现有任务。";
      notice("JobError", error.message);
    }
  } finally {
    state.checking = false;
    render();
  }
}

async function generate() {
  if (by("Generate").disabled) return;
  const sourceImage = state.asset.image;
  const composition = by("Composition").value;
  const ratio = by("Ratio").value;
  const input = {
    sourceImage: { name: sourceImage.name, type: sourceImage.type, size: sourceImage.size, dataUrl: sourceImage.dataUrl },
    sourceKind: state.asset.kind, scene: state.scene, composition, ratio,
    ...(state.config?.perspectiveGuide === true && state.asset.perspective ? { perspective: state.asset.perspective } : {}),
    ...currentCamera(), requirements: by("Prompt").value.trim(),
    ...(state.frozenLighting ? { lighting: state.frozenLighting } : {}),
    modelKey: modelForRatio(ratio).key,
    ...(state.config?.directorEnabled === true ? { directorModelKey: state.directorModelKey } : {}),
    ...(composition === "detail" ? { detailTarget: by("Detail").value.trim() } : {}),
    ...(state.scene === "auto" && state.frozenScene ? { resolvedScene: state.frozenScene } : {}),
  };
  const jobId = `furniture-showcase-${crypto.randomUUID()}`;
  remember(jobId);
  state.snapshot = input;
  state.result = null;
  await submitSnapshot();
}

async function submitSnapshot() {
  if (!state.snapshot || !state.jobId || state.checking) return;
  const jobId = state.jobId;
  const input = state.snapshot;
  state.uncertain = state.resubmit = false;
  state.running = true;
  by("JobMessage").textContent = "正在提交家具宣传图任务…";
  notice("JobError");
  render();
  try {
    const { job } = await api(`${API}/generate`, { method: "POST", body: JSON.stringify({ jobId, input }) });
    acceptJob(job);
  } catch (error) {
    if (error.statusCode >= 400 && error.statusCode < 500) {
      state.running = false;
      state.snapshot = null;
      remember(null);
      notice("JobError", error.message);
      render();
    } else {
      by("JobMessage").textContent = "正在检查已提交的任务…";
      await checkJob();
    }
  }
}

async function downloadResult() {
  const result = state.result;
  if (!result || by("Download").disabled) return;
  state.downloading = true;
  notice("ResultError");
  render();
  try {
    const { objectUrl, fileName } = await prepareBrowserImageDownload({
      imageUrl: result.resultUrl, modelLabel: "家具宣传图", outputFormat: result.request.outputFormat || "png",
    });
    const doc = by("Download").ownerDocument;
    const link = doc.createElement("a");
    link.href = objectUrl;
    link.download = fileName;
    doc.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  } catch (error) {
    notice("ResultError", error.message);
  } finally {
    state.downloading = false;
    render();
  }
}

fillSelect(by("ViewHeight"), toOptions(FURNITURE_VIEW_HEIGHTS), DEFAULT_HEIGHT);
fillSelect(by("Composition"), toOptions(FURNITURE_COMPOSITIONS), "product");
fillSelect(by("Ratio"), FURNITURE_RATIOS, DEFAULT_RATIO);
installScenes();
by("SelectedSceneImage").addEventListener("error", () => setVisibility("SelectedSceneImage", false));
bindUpload();
for (const id of ["SourcePreview", "SubmittedPreview", "ResultPreview"]) {
  const image = by(id);
  viewer.bind(image.parentElement, image);
}
const orbit = bindFurnitureModelOrbit({
  frame: by("OrbitFrame"), image: by("SourcePreview"),
  getView: activeOrbitView,
  onDragState(moving) {
    state.orbiting = moving;
    render();
  },
  onCommit: commitOrbit,
  onError: error => notice("SourceError", error.message),
});
new ResizeObserver(() => {
  if (by("OrbitPreview").hidden) return;
  const viewport = orbitViewportSize();
  if (!viewport.width || !viewport.height) return;
  if (state.orbiting) orbit.resize(viewport);
  else render();
}).observe(by("OrbitFrame"));
for (const id of ["View", "ViewHeight", "Front", "Ratio"]) {
  by(id).addEventListener("change", event => {
    if (event.bubbles) {
      state.frozenModel = null;
      updateCapture();
      showConfigMessage();
    }
    render();
  });
}
by("Composition").addEventListener("change", render);
by("DirectorModel").addEventListener("change", () => {
  const key = by("DirectorModel").value;
  if (state.config?.directorModels?.some(model => model.key === key && model.available)) state.directorModelKey = key;
  showConfigMessage();
  render();
});
by("Detail").addEventListener("input", render);
by("Review").addEventListener("change", render);
by("Refresh").addEventListener("click", () => void loadConfig());
by("Generate").addEventListener("click", () => void generate());
by("Resume").addEventListener("click", () => {
  if (state.resubmit) void submitSnapshot();
  else void checkJob();
});
by("Download").addEventListener("click", () => void downloadResult());
by("ChangeScene").addEventListener("click", () => {
  restoreSettings(state.result?.request, { sameScene: false });
  by("ScenePicker").open = true;
  by("SceneSummary").focus();
  render();
});
by("Reuse").addEventListener("click", () => {
  restoreSettings(state.result?.request);
  render();
  by("Generate").focus();
});
by("Prompt").addEventListener("keydown", event => {
  if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.isComposing || event.repeat) return;
  event.preventDefault();
  void generate();
});
window.addEventListener("pagehide", event => {
  if (!event.persisted) state.asset?.renderer?.dispose();
});

try {
  const recentId = sessionStorage.getItem(SESSION_KEY);
  if (recentId) {
    state.jobId = recentId;
    state.running = true;
    by("JobMessage").textContent = "正在恢复家具宣传图任务…";
    void checkJob();
  }
} catch { /* 工作台仍可使用内存态。 */ }
void loadConfig();
