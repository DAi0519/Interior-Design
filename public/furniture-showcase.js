/**
 * [INPUT]: 依赖场景及模型多选、画幅与分辨率合同、照片和 GLB 取景、共享素材读取、执行与刷新、任务回执、视图页签和结果工具
 * [OUTPUT]: 提供照片和 GLB 取景、场景与模型提交、可用视图切换及逐图成片与参数复用
 * [POS]: public 的家具宣传图工作区控制器，主工作台和独立页共用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { mountWorkspaceControls } from "./ai-render-studio-host.js";
import { bindFileDrop } from "./design-system/file-drop.js";
import { bindWorkspaceReadNotice } from "./design-system/workspace-idle.js";
import { bindWorkspaceTaskNotice, taskFeedback } from "./design-system/task-feedback.js";
import { bindActionButton } from "./design-system/action-button.js";
import { setRefreshButtonBusy } from "./design-system/refresh-action.js";
import { bindCanvasViewSwitch } from "./design-system/canvas-view-switch.js";
import { confirmTaskSnapshot } from "./design-system/task-monitor.js";
import { api, fillSelect, formatBytes, readFileAsInput } from "./workbench-utils.js";
import { readImageDimensions } from "./image-ratio.js";
import { referenceImageMime } from "./reference-image-format.js";
import { bindResultImageViewer } from "./result-image-viewer.js";
import { bindGenerationSync } from "./generation-sync.js?v=2";
import { bindFurnitureModelOrbit } from "./furniture-model-orbit.js?v=3";
import { bindFurnitureImageModel } from "./furniture-showcase-models.js?v=4";
import { bindFurnitureScenes } from "./furniture-showcase-scenes.js?v=7";
import { bindFurnitureCount, bindFurnitureResultGallery, furnitureOutputs } from "./furniture-showcase-results.js?v=16";
import {
  bindFurnitureShowcaseCamera, DEFAULT_FURNITURE_VIEW, DEFAULT_FURNITURE_HEIGHT,
  furnitureCameraLabel,
} from "./furniture-showcase-camera.js?v=2";
import { FURNITURE_CUSTOM_VIEW, FURNITURE_RATIOS } from "./furniture-showcase-config.js?v=6";

const API = "/api/furniture-showcase";
const SESSION_KEY = "canvas-lab:furniture-showcase:job:v1";
const DEFAULT_POLICY = { maxTotalBytes: 20 * 1024 * 1024, maxCaptureBytes: 8 * 1024 * 1024, maxDimension: 4096, maxPixels: 16 * 1024 * 1024 };
const POLL_INTERVAL = 1200;
const nodes = new Map([...document.querySelectorAll("[id]")].map(element => [element.id, element]));
const by = suffix => nodes.get(`furniture${suffix}`);
const settings = by("SettingsForm");
const actions = by("Actions");
const generateAction = bindActionButton(by("Generate"), {
  label: by("GenerateLabel"),
  onActivate: () => void generate(),
});
const viewer = bindResultImageViewer();
const readNotice = bindWorkspaceReadNotice(by("Stage"));
const taskNotice = bindWorkspaceTaskNotice(by("Stage"));

const sidebar = settings.closest("aside");
if (mountWorkspaceControls("furnitureShowcase", settings, actions)) {
  sidebar.remove();
  document.body.classList.add("studio-integrated", "furniture-docked");
} else {
  void import("./custom-select.js?v=13");
}

const state = {
  config: null,
  configLoading: false,
  directorPromptRefreshing: false,
  asset: null,
  uploadRevision: 0,
  reading: false,
  orbiting: false,
  frozenLighting: null,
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

const photoUploadLimit = (policy = DEFAULT_POLICY) => policy.maxTotalBytes ?? policy.maxBytesPerImage;

async function readPhoto(file) {
  const policy = state.config?.imagePolicy ?? DEFAULT_POLICY;
  const maxUploadBytes = photoUploadLimit(policy);
  if (!file.size || file.size > maxUploadBytes) {
    throw new Error(`请上传 ${maxUploadBytes / (1024 * 1024)} MiB 以内的有效图片。`);
  }
  const mime = referenceImageMime(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (!mime || (policy.accept && !policy.accept.includes(mime))) throw new Error("请选择 PNG、JPEG、WebP 图片或 GLB 模型。");
  const { dataUrl, name, size } = await readFileAsInput(file);
  const normalized = `data:${mime};base64,${dataUrl.slice(dataUrl.indexOf(",") + 1)}`;
  const { width, height } = await readImageDimensions(normalized, name);
  if (width > policy.maxDimension || height > policy.maxDimension || width * height > policy.maxPixels) {
    throw new Error(`图片超出尺寸上限。请上传最长边 ≤ ${policy.maxDimension} px 的图片。`);
  }
  return { dataUrl: normalized, name, size, type: mime, width, height };
}

function capture(renderer, name, camera) {
  const options = renderCamera(camera);
  const { dataUrl, perspective = null } = renderer.capturePerspective?.(options) ?? { dataUrl: renderer.capture(options) };
  const encoded = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const size = 3 * encoded.length / 4 - (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0);
  const policy = state.config?.imagePolicy ?? DEFAULT_POLICY;
  const maxCaptureBytes = policy.maxCaptureBytes ?? policy.maxBytesPerImage;
  if (size > maxCaptureBytes) throw new Error(`当前模型取景图超出 ${formatBytes(maxCaptureBytes)}，请更换模型文件。`);
  return { image: { dataUrl, name: `${name.replace(/\.glb$/i, "")}.png`, type: "image/png", size }, perspective };
}

async function useFile(file) {
  if (!file || isBusy()) return;
  const revision = ++state.uploadRevision;
  state.reading = true;
  let renderer;
  notice("SourceError");
  taskNotice();
  render();
  try {
    let next;
    if (/\.glb$/i.test(file.name) || file.type === "model/gltf-binary") {
      const { loadFurnitureModel } = await import("./furniture-model-preview.js?v=9");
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
    state.view = "source";
    showConfigMessage();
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
  state.view = state.result ? "result" : "source";
  showConfigMessage();
  notice("SourceError");
  taskNotice();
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
  const upload = by("Upload"), replace = by("Replace");
  const open = () => input.click();
  upload.addEventListener("click", open);
  replace.addEventListener("click", open);
  by("AngleImage").addEventListener("click", open);
  by("Remove").addEventListener("click", removeFile);
  bindFileDrop({
    input, dropZone: upload, additionalDropZones: [replace],
    isEnabled: (target = input) => !target.disabled,
    onFiles(files) {
      if (files.length > 1) notice("SourceError", "每次请上传一件家具的图片或模型。");
      else void useFile(files[0]);
    },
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
  const sceneCount = scenePicker.count;
  const modelCount = imageModel.count;
  const perGroupCount = imageCount.request().imageCount ?? 1;
  const total = sceneCount * modelCount * perGroupCount;
  const limit = state.config?.maxImagesPerTask;
  const overLimit = total > limit;
  const modelReady = state.config?.available && !imageModel.issue();
  const directorEnabled = state.config?.directorEnabled === true;
  const directorVersion = state.config?.directorPrompt?.version;
  const directorReady = !directorEnabled || (directorVersion && selectedDirectorModel()?.available === true);
  const camera = currentCamera();
  const canGenerate = Boolean(image && modelReady && directorReady && !state.configLoading && !state.directorPromptRefreshing
    && !cameraSupportIssue(camera) && !scenePicker.issue() && !overLimit);
  const count = asset ? "1 / 1" : "0 / 1";
  if (by("SourceCount").textContent !== count) by("SourceCount").textContent = count;
  const uploadHint = `PNG / JPEG / WebP ≤ ${photoUploadLimit(state.config?.imagePolicy) / (1024 * 1024)} MiB · GLB ≤ 32 MiB`;
  if (by("SourcePolicy").textContent !== uploadHint) by("SourcePolicy").textContent = uploadHint;
  setVisibility("Upload", !asset);
  setVisibility("SourceSummary", Boolean(asset));
  setVisibility("Remove", Boolean(asset));
  const name = asset?.name || "";
  if (by("SourceName").textContent !== name) by("SourceName").textContent = name;
  setImage("Thumb", image?.dataUrl);
  for (const id of ["Upload", "Replace", "Remove", "SourceInput", "AngleImage"]) by(id).disabled = busy || state.orbiting;
  setVisibility("AngleImage", Boolean(threeD && !asset.renderer));
  setVisibility("ModelViewField", threeD);
  setVisibility("DirectorField", directorEnabled);
  notice("DirectorPromptVersion", directorVersion ? `提示词版本 ${directorVersion}` : "提示词未配置");
  setRefreshButtonBusy(by("DirectorPromptRefresh"), state.directorPromptRefreshing, { unavailable: busy || state.configLoading });
  by("View").disabled = locked || !asset?.renderer;
  by("Prompt").disabled = locked;
  scenePicker.setLocked(locked || state.configLoading || !state.config);
  setVisibility("SceneComparisonHint", state.config?.supportsSceneComparison === true);
  by("Ratio").disabled = locked || state.configLoading || Boolean(threeD && !asset.renderer);
  imageModel.setLocked(locked || state.configLoading);
  imageCount.lock(locked || state.configLoading);
  setVisibility("ModelComparisonHint", state.config?.supportsModelComparison === true);
  const countScope = sceneCount > 1 ? (modelCount > 1 ? "每组" : "每场景") : modelCount > 1 ? "每模型" : "";
  notice("CountLabel", countScope);
  const groups = [sceneCount > 1 && `${sceneCount} 个场景`, modelCount > 1 && `${modelCount} 个模型`].filter(Boolean);
  notice("BatchTotal", groups.length && modelCount
    ? `${groups.join(" × ")} × ${perGroupCount} 张，共 ${total} 张${overLimit ? `（每批最多 ${limit} 张）` : ""}` : "");
  by("BatchTotal").classList.toggle("error", overLimit);
  by("DirectorModel").disabled = locked || state.configLoading || !state.config?.directorModels?.some(model => model.available);
  setRefreshButtonBusy(by("Refresh"), state.configLoading, { unavailable: busy || state.directorPromptRefreshing });
  generateAction.update({
    state: busy ? "running" : locked || !canGenerate ? "blocked" : "ready",
    text: busy ? "RUNNING…" : "START",
    accessibleName: busy ? "家具宣传图生成中" : "开始生成家具宣传图",
  });
  actions.querySelector(".generation-actions").classList.toggle("is-busy", busy);
  setVisibility("Resume", state.uncertain);
  by("Resume").disabled = state.checking;
  by("Resume").textContent = state.resubmit ? "用同一任务重试" : "检查现有任务";
  readNotice({ reading: state.reading, sourceCount: asset ? 1 : 0, sourceLabel: "家具素材", replacementLabel: "新家具素材", centered: !asset && !result && !busy });
  const working = busy;
  const showResult = Boolean(result && state.view === "result" && !working);
  const showSource = !working && state.view === "source";
  const showPreview = Boolean(image && showSource);
  const showViewActions = Boolean(result && !working);
  const showCameraReadout = showViewActions && showPreview && threeD;
  by("ShowSource").hidden = !asset;
  setVisibility("ViewActions", showViewActions);
  setVisibility("CameraReadout", showCameraReadout);
  const previewLabel = by("PreviewLabel"), sourceCaption = by("SourceCaption");
  const labelTarget = showCameraReadout ? by("CameraReadout") : sourceCaption;
  if (previewLabel.parentElement !== labelTarget) labelTarget.prepend(previewLabel);
  sourceCaption.classList.toggle("sr-only", showCameraReadout);
  viewSwitch.render(state.view, { source: { label: threeD ? "调整机位" : "参考图", icon: threeD ? "camera" : "image" } });
  setVisibility("SourceView", showSource);
  setVisibility("InputPreview", Boolean(result && state.view === "input" && !working));
  setVisibility("LivePreview", showPreview);
  by("LivePreview").classList.toggle("is-photo", !threeD);
  const orbitable = renderOrbitViewport(showPreview && threeD);
  by("OrbitFrame").classList.toggle("is-orbitable", orbitable);
  setVisibility("OrbitHint", orbitable);
  const sourcePreview = by("SourcePreview");
  const sourceDescription = [showCameraReadout && previewLabel.id, orbitable && by("OrbitHint").id].filter(Boolean).join(" ");
  if (sourceDescription) sourcePreview.setAttribute("aria-describedby", sourceDescription);
  else sourcePreview.removeAttribute("aria-describedby");
  const previewAlt = threeD ? "实际送图预览" : "家具参考图";
  if (sourcePreview.alt !== previewAlt) {
    sourcePreview.alt = previewAlt;
    sourcePreview.setAttribute("aria-label", `查看大图：${previewAlt}`);
  }
  sourcePreview.title = orbitable ? "拖动旋转，点击查看送图" : "点击查看大图";
  setVisibility("ResultPanel", showResult);
  setVisibility("Empty", showSource && !image && !state.reading);
  setVisibility("JobState", working);
  by("JobState").querySelector(".generation-feedback-preview").hidden = state.uncertain;
  if (showPreview) {
    if (threeD) {
      const label = furnitureCameraLabel(camera.view, camera.viewHeight);
      previewLabel.textContent = `${orbitable ? "三维取景" : "实际送图预览"} · ${label}`;
      by("LivePreview").style.setProperty("--furniture-aspect", image.width ? `${image.width} / ${image.height}` : aspectFor(by("Ratio").value));
    } else previewLabel.textContent = "参考图";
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
    notice("ConfigError", cameraSupportIssue() || scenePicker.issue() || imageModel.issue() || (directorPromptUnavailable ? state.config.directorReason || "摄影导演的生成配置不可用，请刷新配置。"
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
    scenePicker.configure(state.config);
    imageModel.configure(state.config);
    imageModel.refresh();
    imageCount.configure(state.config.imageCounts);
    fillDirectorOptions();
    resultGallery.refreshMetadata();
    if (!state.config.available) notice("ConfigError", state.config.reason || "当前没有可用的生成模型，请检查工作台连接。");
    showConfigMessage();
  } catch (error) {
    state.config = null;
    scenePicker.configure(null);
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
  scenePicker.restore(request);
  state.frozenLighting = request.lighting ?? null;
  state.preferredDirectorModelKey = request.directorModelKey ?? null;
  fillDirectorOptions();
  imageModel.restore(request);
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
  confirmTaskSnapshot(job, state.jobId);
  clearTimeout(state.pollTimer);
  state.running = job.status === "running";
  state.uncertain = state.resubmit = false;
  taskNotice();
  if (state.running) {
    by("JobMessage").textContent = job.total > 1 && job.completed > 0
      ? `已处理 ${job.completed} / ${job.total} 张` : job.message || "正在生成家具宣传图…";
    state.pollTimer = setTimeout(checkJob, POLL_INTERVAL);
  } else if (job.status === "success") {
    try { finish(job.result); }
    catch (error) {
      remember(state.result?.jobId ?? null);
      taskNotice({ title: "成片暂未读取", detail: error.message });
    }
  } else {
    remember(state.result?.jobId ?? null);
    taskNotice(taskFeedback({ status: "failed", detail: job.error || "请检查设置后再试。" }));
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
    } else if (error.statusCode === 404) {
      state.running = state.uncertain = false;
      state.snapshot = null;
      remember(null);
      taskNotice({ title: "任务未找到", detail: "可检查设置后手动开始新任务。" });
    } else {
      state.uncertain = true;
      const feedback = taskFeedback({ status: "unconfirmed" });
      by("JobMessage").textContent = `${feedback.title} · 点击“${feedback.actionLabel}”继续查询。`;
    }
  } finally {
    state.checking = false;
    render();
  }
}

async function generate() {
  const sourceImage = state.asset.image;
  const ratio = by("Ratio").value;
  const { horizonY, cameraHeightRatio, dimensionsMeters } = state.asset.perspective ?? {};
  const input = {
    sourceImage: { name: sourceImage.name, type: sourceImage.type, size: sourceImage.size, dataUrl: sourceImage.dataUrl },
    sourceKind: state.asset.kind, ...scenePicker.request(), ratio,
    ...imageCount.request(),
    ...(state.config?.supportsPerspectiveGeometry === true && Number.isFinite(horizonY)
      ? { perspective: { horizonY, cameraHeightRatio, dimensionsMeters } } : {}),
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
  taskNotice();
  render();
  try {
    const { job } = await api(`${API}/generate`, { method: "POST", body: JSON.stringify({ jobId, input }) });
    acceptJob(job);
  } catch (error) {
    if (error.statusCode >= 400 && error.statusCode < 500) {
      state.running = false;
      state.snapshot = null;
      remember(state.result?.jobId ?? null);
      taskNotice({ title: "请求未接受", detail: error.message });
      render();
    } else {
      by("JobMessage").textContent = "正在检查已提交的任务…";
      await checkJob();
    }
  }
}

const cameraControls = bindFurnitureShowcaseCamera({ view: by("View") });
const scenePicker = bindFurnitureScenes(by("Scene"), {
  onChange() { state.frozenLighting = null; showConfigMessage(); render(); },
  onMessage: message => notice("SceneError", message || ""),
});
const imageModel = bindFurnitureImageModel(by("Model"), {
  ratio: by("Ratio"), resolution: by("Resolution"),
  onChange() {
    const ratio = by("Ratio").value;
    imageModel.refresh({ adaptLegacyRatio: state.asset?.kind !== "model" || Boolean(state.asset.renderer) });
    if (by("Ratio").value !== ratio) updateCapture();
    showConfigMessage();
    render();
  },
  onMessage: message => notice("ModelError", message || ""),
});
imageModel.refresh();
const imageCount = bindFurnitureCount(by("CountField"), by("Count"));
const resultGallery = bindFurnitureResultGallery(by("ResultGallery"), {
  viewer, modelLabel: request => imageModel.receiptLabel(request) || "家具宣传图",
  createSync: elements => bindGenerationSync({ api, ...elements }), onReuse: reuseFurnitureResult,
});
const viewSwitch = bindCanvasViewSwitch(by("ViewSwitch"), {
  choices: [
    { key: "source", button: by("ShowSource"), label: "参考图", icon: "image", controls: by("SourceView").id },
    { key: "input", button: by("ShowInput"), label: "送模预览", icon: "frame", controls: by("InputPreview").id },
    { key: "result", button: by("ShowResult"), label: "生成结果", icon: "result", controls: by("ResultPanel").id },
  ],
  onSelect(view) { state.view = view; render(); },
});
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
for (const id of ["View", "Ratio"]) {
  by(id).addEventListener("change", event => {
    if (id === "Ratio") imageModel.refresh();
    if (event.bubbles) {
      updateCapture();
      showConfigMessage();
    }
    render();
  });
}
by("Resolution").addEventListener("change", () => {
  imageModel.refresh({ resolutionValue: by("Resolution").value });
  showConfigMessage();
  render();
});
by("DirectorModel").addEventListener("change", () => {
  const key = by("DirectorModel").value;
  if (state.config?.directorModels?.some(model => model.key === key && model.available)) state.preferredDirectorModelKey = key;
  showConfigMessage();
  render();
});
by("Count").addEventListener("change", render);
by("Refresh").addEventListener("click", () => void loadConfig());
by("DirectorPromptRefresh").addEventListener("click", () => void refreshDirectorPrompt());
by("Resume").addEventListener("click", () => {
  if (state.resubmit) void submitSnapshot();
  else void checkJob();
});
function reuseFurnitureResult() {
  if (!state.result || isBusy() || state.reading) return;
  state.view = "source";
  notice("SourceError");
  taskNotice();
  restoreResultDraft(state.result);
  render();
  by("ShowSource").focus({ preventScroll: true });
}
by("Prompt").addEventListener("keydown", event => {
  if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.isComposing || event.repeat) return;
  event.preventDefault();
  generateAction.activate(event);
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
scenePicker.configure(null);
void loadConfig();
