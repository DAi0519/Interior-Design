/**
 * [INPUT]: 依赖场景和画幅目录、照片原图与 GLB 取景、共享模型多选、任务、归档和画廊工具
 * [OUTPUT]: 管理原图预览、GLB 机位、场景和多模型出图设置，提交并复用任务，回显成片、同步状态和实际提示词
 * [POS]: public 的家具宣传图工作区控制器，主工作台和独立页共用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { mountWorkspaceControls } from "./ai-render-studio-host.js";
import { api, fillSelect, formatBytes, readFileAsInput } from "./workbench-utils.js";
import { readImageDimensions } from "./image-ratio.js";
import { referenceImageMime } from "./reference-image-format.js";
import { bindResultImageViewer } from "./result-image-viewer.js";
import { bindGenerationSync } from "./generation-sync.js?v=1";
import { bindFurnitureModelOrbit } from "./furniture-model-orbit.js?v=3";
import { bindFurnitureImageModel } from "./furniture-showcase-models.js?v=2";
import { bindFurnitureCount, bindFurnitureResultGallery, furnitureOutputs } from "./furniture-showcase-results.js?v=10";
import {
  bindFurnitureShowcaseCamera, DEFAULT_FURNITURE_VIEW, DEFAULT_FURNITURE_HEIGHT,
  furnitureCameraLabel,
} from "./furniture-showcase-camera.js";
import {
  FURNITURE_ACTIVE_SCENES, FURNITURE_SCENES, FURNITURE_FALLBACK_SCENE,
  FURNITURE_CUSTOM_VIEW, FURNITURE_RATIOS,
} from "./furniture-showcase-config.js?v=4";

const API = "/api/furniture-showcase";
const SESSION_KEY = "canvas-lab:furniture-showcase:job:v1";
const DEFAULT_RATIO = "1:1";
const DEFAULT_POLICY = { maxBytesPerImage: 8 * 1024 * 1024, maxDimension: 4096, maxPixels: 16 * 1024 * 1024 };
const POLL_INTERVAL = 1200;
const nodes = new Map([...document.querySelectorAll("[id]")].map(element => [element.id, element]));
const by = suffix => nodes.get(`furniture${suffix}`);
const settings = by("SettingsForm");
const actions = by("Actions");
const viewer = bindResultImageViewer();
const sceneById = new Map(FURNITURE_SCENES.map(scene => [scene.id, scene]));
const defaultScene = sceneById.get(FURNITURE_FALLBACK_SCENE);

const sidebar = settings.closest("aside");
if (mountWorkspaceControls("furnitureShowcase", settings, actions)) {
  sidebar.remove();
  document.body.classList.add("studio-integrated", "furniture-docked");
} else {
  void import("./custom-select.js?v=11");
}

const state = {
  config: null,
  configLoading: false,
  directorPromptRefreshing: false,
  asset: null,
  sceneId: FURNITURE_FALLBACK_SCENE,
  uploadRevision: 0,
  reading: false,
  orbiting: false,
  frozenLighting: null,
  frozenComposition: null,
  preferredDirectorModelKey: null,
  view: "source",
  result: null,
  snapshot: null,
  jobId: null,
  running: false,
  checking: false,
  uncertain: false,
  resubmit: false,
  pollTimer: null,
};

const setVisibility = (suffix, visible) => {
  const element = by(suffix);
  if (element.hidden === visible) element.hidden = !visible;
};
const isBusy = () => state.running || state.checking || state.uncertain;
const currentCamera = () => cameraControls.value(state.asset);

function cameraSupportIssue(camera = currentCamera()) {
  if (camera.view === FURNITURE_CUSTOM_VIEW && state.config?.supportsFreeView !== true) return "当前工作台服务需要更新才能使用自定义视角出图。";
  return "";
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

// --- 拍摄选项与本地预览 ---

function fillSceneOptions() {
  const advertised = Array.isArray(state.config?.scenes) ? state.config.scenes : [];
  const supported = FURNITURE_ACTIVE_SCENES.filter(scene => advertised.some(item => item?.id === scene.id));
  const scenes = supported.length ? supported : [defaultScene];
  const selected = scenes.find(scene => scene.id === state.sceneId) ?? scenes[0];
  fillSelect(by("Scene"), scenes.map(scene => ({ value: scene.id, label: scene.label })), selected.id);
}

function fillRatioOptions(value = by("Ratio").value, { adapt = false } = {}) {
  const select = by("Ratio");
  const advertised = state.config?.ratios ?? state.config?.models?.flatMap(model => model.ratios ?? []);
  const supported = imageModel.commonRatios(FURNITURE_RATIOS.filter(ratio => !Array.isArray(advertised) || advertised.includes(ratio)));
  let selected = FURNITURE_RATIOS.includes(value) ? value : DEFAULT_RATIO;
  if (adapt && supported.length && !supported.includes(selected)) {
    selected = supported.includes(DEFAULT_RATIO) ? DEFAULT_RATIO : supported[0];
  }
  const unavailable = !supported.includes(selected);
  const options = unavailable ? [{ value: selected, label: `${selected}（不可用）` }, ...supported] : supported;
  fillSelect(select, options, selected);
  if (unavailable) select.options[0].disabled = true;
}

function ratioSupportIssue() {
  const ratio = by("Ratio");
  if (!ratio.selectedOptions[0]?.disabled) return "";
  if (imageModel.count < 2) return "当前模型不支持此画幅，请选择其他画幅。";
  return ratio.options.length > 1 ? "请选择所选模型共同支持的画幅。" : "所选模型没有共同画幅，请调整生图模型。";
}

function reusableSceneId(request) {
  const scene = sceneById.get(request.resolvedScene) ?? sceneById.get(request.scene);
  if (!scene) return FURNITURE_FALLBACK_SCENE;
  if (FURNITURE_ACTIVE_SCENES.includes(scene)) return scene.id;
  return scene.group === "outdoor" ? "natural_outdoors" : "indoor_life";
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
      const { loadFurnitureModel } = await import("./furniture-model-preview.js?v=8");
      renderer = await loadFurnitureModel(file);
      if (revision !== state.uploadRevision) return;
      const frames = capture(renderer, file.name, {
        view: DEFAULT_FURNITURE_VIEW, viewHeight: DEFAULT_FURNITURE_HEIGHT, front: 0, ratio: by("Ratio").value,
      });
      next = { kind: "model", name: file.name, modelSourceId: Symbol(), renderer, ...frames };
    } else {
      const image = await readPhoto(file);
      if (revision !== state.uploadRevision) return;
      next = { kind: "image", name: file.name, image };
    }
    state.asset?.renderer?.dispose();
    state.asset = next;
    renderer = null;
    cameraControls.restore(next);
    state.frozenLighting = null;
    state.frozenComposition = null;
    state.view = "source";
    showConfigMessage();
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
  state.frozenLighting = null;
  state.frozenComposition = null;
  state.view = "source";
  showConfigMessage();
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
    state.view = "source";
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
    if (by("View").value !== view) cameraControls.selectModelView(asset, view);
    state.view = "source";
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
  if (!asset?.renderer || by("OrbitPreview").hidden || state.reading || isBusy()) return null;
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

function aspectFor(ratio) {
  return FURNITURE_RATIOS.includes(ratio) ? ratio.replace(":", " / ") : "1";
}

function render() {
  const busy = isBusy();
  const locked = busy || state.reading || state.orbiting;
  const { asset, result } = state;
  const image = asset?.image;
  const threeD = asset?.kind === "model";
  const modelCount = imageModel.count;
  const perModelCount = imageCount.request().imageCount ?? 1;
  const total = modelCount * perModelCount;
  const limit = state.config?.maxImagesPerTask;
  const overLimit = state.config?.supportsModelComparison === true && total > limit;
  const modelReady = state.config?.available && !imageModel.issue();
  const directorEnabled = state.config?.directorEnabled === true;
  const directorVersion = state.config?.directorPrompt?.version;
  const directorReady = !directorEnabled || (directorVersion && selectedDirectorModel()?.available === true);
  const camera = currentCamera();
  const customView = camera.view === FURNITURE_CUSTOM_VIEW;
  const canGenerate = Boolean(image && modelReady && directorReady && !state.configLoading && !state.directorPromptRefreshing
    && !ratioSupportIssue() && !cameraSupportIssue(camera) && !overLimit);
  const count = asset ? "1 / 1" : "0 / 1";
  if (by("SourceCount").textContent !== count) by("SourceCount").textContent = count;
  setVisibility("Upload", !asset);
  setVisibility("SourceSummary", Boolean(asset));
  setVisibility("Remove", Boolean(asset));
  const name = asset?.name || "";
  if (by("SourceName").textContent !== name) by("SourceName").textContent = name;
  setImage("Thumb", image?.dataUrl);
  for (const id of ["Upload", "Replace", "Remove", "SourceInput", "AngleImage"]) by(id).disabled = busy || state.orbiting;
  setVisibility("AngleImage", Boolean(threeD && !asset.renderer));
  setVisibility("ModelViewField", threeD);
  setVisibility("ModelCamera", Boolean(threeD));
  setVisibility("DirectorField", directorEnabled);
  notice("DirectorPromptVersion", directorVersion ? `提示词版本 ${directorVersion}` : "提示词未配置");
  const directorRefresh = by("DirectorPromptRefresh");
  directorRefresh.disabled = busy || state.configLoading;
  directorRefresh.setAttribute("aria-disabled", String(directorRefresh.disabled || state.directorPromptRefreshing));
  directorRefresh.setAttribute("aria-busy", String(state.directorPromptRefreshing));
  for (const id of ["View", "ViewHeight", "Front"]) by(id).disabled = locked || !asset?.renderer;
  if (customView) by("ViewHeight").disabled = true;
  by("Prompt").disabled = locked;
  by("Scene").disabled = locked || state.configLoading || by("Scene").options.length < 2;
  by("Ratio").disabled = locked || state.configLoading || Boolean(threeD && !asset.renderer);
  imageModel.setLocked(locked || state.configLoading);
  imageCount.lock(locked || state.configLoading);
  setVisibility("ModelComparisonHint", state.config?.supportsModelComparison === true);
  const countLabel = modelCount > 1 ? "每模型张数" : "生成张数";
  if (by("CountLabel").textContent !== countLabel) by("CountLabel").textContent = countLabel;
  notice("BatchTotal", modelCount > 1
    ? `${modelCount} 个模型 × ${perModelCount} 张，共 ${total} 张${overLimit ? `（每批最多 ${limit} 张）` : ""}` : "");
  by("BatchTotal").classList.toggle("error", overLimit);
  by("DirectorModel").disabled = locked || state.configLoading || !state.config?.directorModels?.some(model => model.available);
  by("Refresh").disabled = busy || state.configLoading || state.directorPromptRefreshing;
  by("Generate").disabled = locked || !canGenerate;
  by("Generate").setAttribute("aria-busy", String(busy));
  by("Generate").setAttribute("aria-label", busy ? "家具宣传图生成中" : "开始生成家具宣传图");
  by("GenerateLabel").textContent = busy ? "RUNNING…" : "START";
  actions.querySelector(".generation-actions").classList.toggle("is-busy", busy);
  setVisibility("Resume", state.uncertain);
  by("Resume").disabled = state.checking;
  by("Resume").textContent = state.resubmit ? "用同一任务重试" : "检查现有任务";
  const working = busy || state.reading;
  const showResult = Boolean(result && state.view === "result" && !working);
  const showSource = !working && state.view === "source";
  const showPreview = Boolean(image && showSource);
  setVisibility("ViewActions", Boolean(result && !working));
  for (const [button, view] of viewTabs) button.setAttribute("aria-selected", String(state.view === view));
  const sourceTab = by("ShowSource");
  const sourceLabel = threeD ? "调整机位" : "参考图";
  if (sourceTab.title !== sourceLabel) {
    sourceTab.title = sourceLabel;
    sourceTab.setAttribute("aria-label", sourceLabel);
    by("SourceViewIcon").setAttribute("href", `/icons/workbench.svg#${threeD ? "camera" : "image"}`);
  }
  setVisibility("SourceView", showSource);
  setVisibility("InputPreview", Boolean(result && state.view === "input" && !working));
  setVisibility("LivePreview", showPreview);
  by("LivePreview").classList.toggle("is-photo", !threeD);
  const orbitable = renderOrbitViewport(showPreview && threeD);
  by("OrbitFrame").classList.toggle("is-orbitable", orbitable);
  setVisibility("OrbitHint", orbitable);
  const sourcePreview = by("SourcePreview");
  if (orbitable) sourcePreview.setAttribute("aria-describedby", by("OrbitHint").id);
  else sourcePreview.removeAttribute("aria-describedby");
  const previewAlt = threeD ? "实际送图预览" : "家具参考图";
  if (sourcePreview.alt !== previewAlt) {
    sourcePreview.alt = previewAlt;
    sourcePreview.setAttribute("aria-label", `查看大图：${previewAlt}`);
  }
  sourcePreview.title = orbitable ? "拖动旋转，点击查看送图" : "点击查看大图";
  setVisibility("ResultPanel", showResult);
  setVisibility("Empty", showSource && !image);
  setVisibility("JobState", working);
  if (state.reading) by("JobMessage").textContent = "正在读取家具素材…";
  if (showPreview) {
    if (threeD) {
      const label = furnitureCameraLabel(camera.view, camera.viewHeight);
      by("PreviewLabel").textContent = `${orbitable ? "三维取景" : "实际送图预览"} · ${label}`;
      by("LivePreview").style.setProperty("--furniture-aspect", image.width ? `${image.width} / ${image.height}` : aspectFor(by("Ratio").value));
    } else by("PreviewLabel").textContent = "参考图";
    setImage("SourcePreview", image.dataUrl);
  } else if (!busy) setImage("SourcePreview");
}

function selectedDirectorModel() {
  return state.config?.directorModels?.find(model => model.key === by("DirectorModel").value);
}

function fillDirectorOptions() {
  if (state.config?.directorEnabled !== true) return;
  const select = by("DirectorModel");
  const selected = state.preferredDirectorModelKey ?? state.config.defaultDirectorModelKey;
  const models = state.config.directorModels ?? [];
  const options = models.map(model => ({ value: model.key, label: `${model.label}${model.available ? "" : "（不可用）"}` }));
  if (!options.some(option => option.value === selected)) {
    options.unshift({ value: selected || "", label: selected ? "已选推理模型（不可用）" : "请选择推理模型" });
  }
  fillSelect(select, options, selected || "");
  for (const option of select.options) option.disabled = !models.some(model => model.key === option.value && model.available);
}

function showConfigMessage() {
  if (state.config?.available) {
    const directorModel = selectedDirectorModel();
    const directorUnavailable = state.config.directorEnabled === true && directorModel?.available !== true;
    const directorPromptUnavailable = state.config.directorEnabled === true && !state.config.directorPrompt;
    notice("ConfigError", cameraSupportIssue() || ratioSupportIssue() || imageModel.issue() || (directorPromptUnavailable ? state.config.directorReason || "摄影导演的生成配置不可用，请刷新配置。"
      : directorUnavailable ? directorModel?.unavailableReason || `${directorModel?.label || "已选推理模型"}不可用，请检查 OneAPI 连接或选择其他推理模型。` : ""));
  }
}

async function loadConfig() {
  if (state.configLoading || state.directorPromptRefreshing) return;
  state.configLoading = true;
  notice("ConfigError");
  render();
  try {
    state.config = await api(`${API}/config`);
    fillSceneOptions();
    imageModel.configure(state.config);
    fillRatioOptions();
    imageModel.refresh();
    imageCount.configure(state.config.imageCounts);
    fillDirectorOptions();
    resultGallery.refreshMetadata();
    if (!state.config.available) notice("ConfigError", state.config.reason || "当前没有可用的生成模型，请检查工作台连接。");
    showConfigMessage();
  } catch (error) {
    state.config = null;
    imageModel.configure(null);
    imageModel.refresh();
    imageCount.configure();
    notice("ConfigError", `生成配置读取失败。 ${error.message}`);
  } finally {
    state.configLoading = false;
    render();
  }
}

async function refreshDirectorPrompt() {
  if (!state.config?.directorEnabled || state.configLoading || state.directorPromptRefreshing || isBusy()) return;
  state.directorPromptRefreshing = true;
  notice("DirectorPromptError");
  render();
  try {
    const { directorPrompt } = await api(`${API}/director-prompt/refresh`, { method: "POST" });
    state.config.directorPrompt = directorPrompt;
    showConfigMessage();
  } catch (error) {
    notice("DirectorPromptError", error.statusCode === 404 ? "当前工作台服务尚不支持立即刷新，请重启到新版。"
      : `推理提示词刷新失败。${error.message}`);
  } finally {
    state.directorPromptRefreshing = false;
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

function restoreResultDraft({ request, asset }) {
  const current = state.asset;
  const renderer = current?.modelSourceId === asset.modelSourceId ? current?.renderer : null;
  if (!renderer) current?.renderer?.dispose();
  state.asset = { ...asset, renderer };
  state.sceneId = reusableSceneId(request);
  fillSceneOptions();
  state.frozenLighting = request.lighting ?? null;
  state.preferredDirectorModelKey = request.directorModelKey ?? null;
  fillDirectorOptions();
  const { composition, detailTarget } = request;
  state.frozenComposition = composition ? { composition, ...(detailTarget ? { detailTarget } : {}) } : null;
  imageModel.restore(request);
  fillRatioOptions(request.ratio || DEFAULT_RATIO);
  imageModel.refresh();
  imageCount.restore(request.imageCount);
  by("Prompt").value = request.requirements || "";
  by("Prompt").dispatchEvent(new Event("input", { bubbles: true }));
  cameraControls.restore(state.asset, request);
  showConfigMessage();
  by("Ratio").dispatchEvent(new Event("change"));
}

function finish(result) {
  const request = result?.request || state.snapshot || {};
  const frozen = result?.comparisonImage || state.snapshot?.sourceImage;
  const sourceUrl = validImageUrl(frozen?.dataUrl);
  const outputs = furnitureOutputs(result, request, validImageUrl);
  if (!sourceUrl || !outputs.length) throw new Error("任务结果缺少可展示的成片或实际送图。");
  const metadata = result?.upstream?.metadata;
  const { submittedWidth, submittedHeight } = metadata || {};
  const asset = {
    kind: request.sourceKind === "model" ? "model" : "image",
    name: state.asset?.name || frozen.name || "上次实际送图",
    image: state.asset?.image ?? { ...frozen, dataUrl: sourceUrl, width: submittedWidth, height: submittedHeight },
    modelSourceId: state.asset?.modelSourceId,
    perspective: result?.perspective ?? state.snapshot?.perspective ?? null,
  };
  state.view = "result";
  const camera = furnitureCameraLabel(request.view, request.viewHeight);
  by("SubmittedLabel").textContent = ["本次实际送图", camera].filter(Boolean).join(" · ");
  const failures = result.failures || [];
  state.result = { jobId: state.jobId, request, asset, outputs, failures, prompt: metadata?.prompt,
    total: request.totalImages ?? request.imageCount ?? outputs.length + failures.length, comparisonImage: { dataUrl: sourceUrl } };
  if (!state.asset) restoreResultDraft(state.result);
  resultGallery.render(state.result);
  setImage("SubmittedPreview", sourceUrl);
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
    by("JobMessage").textContent = job.total > 1 && job.completed > 0
      ? `已处理 ${job.completed} / ${job.total} 张` : job.message || "正在生成家具宣传图…";
    state.pollTimer = setTimeout(checkJob, POLL_INTERVAL);
  } else if (job.status === "success") {
    try { finish(job.result); }
    catch (error) {
      remember(state.result?.jobId ?? null);
      notice("JobError", error.message);
    }
  } else {
    remember(state.result?.jobId ?? null);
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
  const ratio = by("Ratio").value;
  const input = {
    sourceImage: { name: sourceImage.name, type: sourceImage.type, size: sourceImage.size, dataUrl: sourceImage.dataUrl },
    sourceKind: state.asset.kind, scene: by("Scene").value, ratio,
    ...imageCount.request(),
    ...(state.frozenComposition ?? { composition: "product" }),
    ...(state.config?.perspectiveGuide === true && state.asset.perspective ? { perspective: state.asset.perspective } : {}),
    ...currentCamera(), requirements: by("Prompt").value.trim(),
    ...(state.frozenLighting ? { lighting: state.frozenLighting } : {}),
    ...imageModel.request(),
    ...(state.config?.directorEnabled === true ? { directorModelKey: by("DirectorModel").value } : {}),
  };
  const jobId = `furniture-showcase-${crypto.randomUUID()}`;
  remember(jobId);
  state.snapshot = input;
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
      remember(state.result?.jobId ?? null);
      notice("JobError", error.message);
      render();
    } else {
      by("JobMessage").textContent = "正在检查已提交的任务…";
      await checkJob();
    }
  }
}

const cameraControls = bindFurnitureShowcaseCamera({
  view: by("View"), height: by("ViewHeight"), front: by("Front"),
});
const imageModel = bindFurnitureImageModel(by("Model"), by("Ratio"), {
  onChange() {
    const ratio = by("Ratio").value;
    fillRatioOptions(ratio, { adapt: Boolean(!state.asset || state.asset.kind !== "model" || state.asset.renderer) });
    imageModel.refresh();
    if (by("Ratio").value !== ratio) updateCapture();
    showConfigMessage();
    render();
  },
  onMessage: message => notice("ModelError", message || ""),
});
fillRatioOptions();
const imageCount = bindFurnitureCount(by("CountField"), by("Count"));
const resultGallery = bindFurnitureResultGallery(by("ResultGallery"), {
  viewer, modelLabel: request => imageModel.receiptLabel(request) || "家具宣传图",
  createSync: elements => bindGenerationSync({ api, ...elements }), onReuse: reuseFurnitureResult,
});
const viewTabs = [[by("ShowSource"), "source"], [by("ShowInput"), "input"], [by("ShowResult"), "result"]];
for (const [button, view] of viewTabs) button.addEventListener("click", () => { state.view = view; render(); });
bindUpload();
for (const id of ["SourcePreview", "SubmittedPreview"]) {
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
by("Scene").addEventListener("change", () => {
  const scene = by("Scene").value;
  if (state.sceneId !== scene) state.frozenLighting = null;
  state.sceneId = scene;
});
for (const id of ["View", "ViewHeight", "Front", "Ratio"]) {
  by(id).addEventListener("change", event => {
    if (id === "Ratio") imageModel.refresh();
    if (event.bubbles) {
      updateCapture();
      showConfigMessage();
    }
    render();
  });
}
by("DirectorModel").addEventListener("change", () => {
  const key = by("DirectorModel").value;
  if (state.config?.directorModels?.some(model => model.key === key && model.available)) state.preferredDirectorModelKey = key;
  showConfigMessage();
  render();
});
by("Count").addEventListener("change", render);
by("Refresh").addEventListener("click", () => void loadConfig());
by("DirectorPromptRefresh").addEventListener("click", () => void refreshDirectorPrompt());
by("Generate").addEventListener("click", () => void generate());
by("Resume").addEventListener("click", () => {
  if (state.resubmit) void submitSnapshot();
  else void checkJob();
});
function reuseFurnitureResult() {
  if (!state.result || isBusy() || state.reading) return;
  state.view = "source";
  notice("SourceError");
  notice("JobError");
  restoreResultDraft(state.result);
  render();
  by("ShowSource").focus({ preventScroll: true });
}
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
fillSceneOptions();
void loadConfig();
