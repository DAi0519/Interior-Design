/**
 * [INPUT]: 依赖参数、读图状态、共享工具栏按钮和图标、画布短提示、光影与控光、任务反馈、成片及归档
 * [OUTPUT]: 提供共用图标的缺图态、原图预览、仅一个控光退出动作、逐图成片与参数、同步及任务恢复
 * [POS]: public 的独立AI渲染台浏览器编排层，仅保存任务ID，不持有模型密钥或运营Prompt正文
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindToast } from "./design-system/toast.js";
import { bindFileDrop } from "./design-system/file-drop.js";
import { bindWorkspaceReadNotice } from "./design-system/workspace-idle.js";
import { bindActionButton } from "./design-system/action-button.js";
import { updateCanvasToolbarButton } from "./design-system/canvas-toolbar.js";
import { iconHref } from "./design-system/icons.js";
import { createRefreshAction, setRefreshButtonBusy } from "./design-system/refresh-action.js";
import { bindImageRelight } from "./image-relight.js?v=8";
import { bindRefinedLightingControls } from "./refined-lighting-controls.js";
import { RELIGHT_ACTIONS, RELIGHT_MODEL_KEY, RELIGHT_IMAGE_POLICY, RELIGHT_MODES, RELIGHT_ORIGINAL_LIGHT_ACTIONS, RELIGHT_TYPES, relightImageIssue } from "./image-relight-geometry.js";
import { RELIGHT_BLEND_MODES } from "./image-relight-presets.js";
import { api, formatBytes, readFileAsInput } from "./workbench-utils.js";
import { readImageDimensions } from "./image-ratio.js";
import { mountWorkspaceControls } from "./ai-render-studio-host.js?v=4";
import { cancelGenerationReveal, revealGenerationImage } from "./generation-feedback.js?v=4";
import { comparisonMedia } from "./generation-results.js?v=27";
import { bindResultImageViewer } from "./result-image-viewer.js?v=4";
import { createImageResultCard, resultOutputSpecs, showResultGallery, submittedImagePrompt } from "./result-receipt.js?v=4";
import { createFailedResultCard, createResultReuseAction, createResultSyncActions, mountResultDownload, startResultDownload, updateResultSyncActions } from "./result-receipt.js?v=4";
import { renderTaskFeedbackRegion, taskFeedback } from "./design-system/task-feedback.js";
import { requestSyncReceipt, syncReceiptFeedback } from "./generation-sync.js?v=2";

const nodes = new Map([...document.querySelectorAll("[id]")].map(node => [node.id, node]));
const by = id => nodes.get(id) || document.getElementById(id);
const root = by("studioLighting"), input = by("studioSourceInput"), upload = by("studioUpload");
const replaceSource = by("studioReplaceSource");
const generate = by("studioGenerate"), resume = by("studioResume");
const generateAction = bindActionButton(generate, { label: by("studioGenerateLabel"), onActivate: submitRendering });
const STORAGE_KEY = "canvas-lab.ai-render-studio.job.v1";
const API_ROOT = "/api/ai-render-studio";
const RENDER_STYLES = new Set(["photoreal", "soft", "cinematic", "film"]);
const terminal = new Set(["success", "failed", "error"]);
let source = null, config = null, relight, lighting, job = null, renderStyle = "photoreal";
let generating = false, uploadPending = false, uploadSequence = 0, pollTimer = null;
let comparisonSource = null, selectedTab = "result", savedJobId = null, queryingId = null, syncReadError = "", syncRetry = null;
let revealJobId = null;
let submittedDraft = null, resultDraft = null, resultJob = null;
const resultCards = new Map();
const studioImagePolicy = () => ({ ...RELIGHT_IMAGE_POLICY, maxBytesPerImage: 8 * 1024 * 1024, maxTotalBytes: 8 * 1024 * 1024, ...config?.imagePolicy });

// --- 只保存任务身份，图片和补充正文停留在当前页面内存 ---
function saveJobId(value) {
  savedJobId = value;
  if (!value) revealJobId = null;
  try { if (value) sessionStorage.setItem(STORAGE_KEY, value); else sessionStorage.removeItem(STORAGE_KEY); } catch {}
}
function readJobId() {
  try { return sessionStorage.getItem(STORAGE_KEY); } catch { return null; }
}
function showError(id, message = "") {
  const node = by(id); node.textContent = message; node.hidden = !message;
}

// --- 仅移动共享控件DOM，保留全部画布事件与几何状态 ---
const stage = document.createElement("section");
stage.className = "result-panel studio-stage";
stage.setAttribute("aria-label", "AI渲染台工作区");
stage.innerHTML = `
  <div class="studio-stage-content">
    <div id="studioPreviewPanel" role="region" aria-label="精细控光画布" tabindex="-1" hidden></div>
    <div id="studioResultPanel" class="studio-result-panel" role="region" aria-label="渲染预览" tabindex="-1">
      <img id="studioSourcePreview" class="studio-source-preview" alt="待渲染模型图" hidden />
      <div id="studioEmptyState" class="workspace-feedback">
        <div class="workspace-feedback-icon" aria-hidden="true"><svg class="ds-icon"><use href="${iconHref("image")}"></use></svg></div>
        <h3 class="workspace-feedback-title">等待上传模型图</h3>
      </div>
      <div id="studioJobState" class="studio-job-state generation-feedback" role="status" aria-live="polite" hidden><h3 id="studioJobTitle"></h3><p id="studioJobMessage"></p><div id="studioJobPlaceholder" class="generation-feedback-preview" aria-hidden="true" hidden></div></div>
      <div id="studioResultFrame" class="result-gallery studio-result-gallery" role="group" aria-label="渲染结果" hidden></div>
    </div>
  </div>
  <footer id="studioStageFooter" class="canvas-toolbar-dock" hidden>
    <div id="studioPreviewActions" class="canvas-toolbar-group" role="group" aria-label="画布视图" hidden>
      <button id="studioReturnResult" class="canvas-toolbar-button canvas-toolbar-icon" type="button" aria-label="返回原图"><svg aria-hidden="true"><use id="studioReturnSymbol" href="/design-system/icons.svg#image"></use></svg><span class="canvas-toolbar-label" aria-hidden="true">返回原图</span></button>
    </div>
  </footer>`;
const showToast = bindToast(by("studioToast"), { duration: 4200, host: stage });
relight = bindImageRelight({ root, getSourceImage: () => source, onChange: render,
  showToast, onRefresh: () => loadConfig(true),
  allowMaterialRender: true, promptCode: "ai-render-studio" });
const settings = root.querySelector(".relight-settings"), preview = root.querySelector(".relight-preview");
const modelSelect = settings.querySelector("[data-relight-model]");
const modelField = modelSelect.parentElement;
modelField.dataset.outputParameter = "model";
modelField.querySelector("span").textContent = "模型";
modelSelect.setAttribute("aria-label", "模型");
by("studioOutputFields").prepend(modelField);
by("studioOutputSection").hidden = false;
const toolbar = root.querySelector(".relight-toolbar");
byInStage("studioPreviewPanel").append(preview);
toolbar.querySelector(".relight-drawing-actions").append(byInStage("studioPreviewActions"));
byInStage("studioStageFooter").append(toolbar);
root.prepend(by("studioRenderSettings"));
by("studioAdvancedPanel").append(settings);
root.append(stage);
const readNotice = bindWorkspaceReadNotice(stage);

const jobFeedback = { region: by("studioJobState"), heading: by("studioJobTitle"), message: by("studioJobMessage"), preview: by("studioJobPlaceholder") };
function showStudioJobFeedback(kind, detail, title = "") {
  renderTaskFeedbackRegion(jobFeedback, { kind, title, detail });
}
for (const node of stage.querySelectorAll("[id]")) nodes.set(node.id, node);
if (mountWorkspaceControls("aiRenderStudio", by("studioSettingsForm"), by("studioRenderActions"))) {
  by("studioRenderSettings").remove();
  document.body.classList.add("studio-integrated");
} else {
  void import("./custom-select.js?v=13");
}
function byInStage(id) { return stage.querySelector(`#${id}`); }
settings.querySelector("h2").textContent = "光线设置";
settings.querySelector("[data-relight-prompt-refresh]").setAttribute("aria-label", "刷新AI渲染台配置");
settings.querySelector("[data-relight-prompt-refresh]").title = "读取当前AI渲染台配置";
preview.querySelector("[data-relight-empty]").textContent = "先添加模型图，再标注需要调整的光源。";
relight.restore({ templateKey: "custom", blendMode: "balanced", originalLights: { action: "keep" }, lights: [], outputResolution: "1K", quality: "medium" });
lighting = bindRefinedLightingControls({ root: by("studioLightingPresets"), onChange: render, showToast,
  optionalPreset: true, optionalPresetLabel: "原光影", allowReferenceUpload: false, presetExecution: "prompt-only",
  allowMultiplePresets: false, withConfigRefresh: true });
by("studioLightingPresets").querySelector("[data-config-refresh]").addEventListener("click", () => loadConfig(true));

function setTab(next) {
  selectedTab = next;
  by("studioPreviewPanel").hidden = next !== "preview";
  by("studioResultPanel").hidden = next !== "result";
  by("studioAdvancedPanel").hidden = next !== "preview";
  by("studioStageFooter").hidden = next !== "preview";
  by("studioPreviewActions").hidden = next !== "preview";
  if (next === "preview") relight.activate();
  render();
}
by("studioAdvancedToggle").addEventListener("click", () => {
  if (generating || uploadPending || !source || selectedTab === "preview") return;
  setTab("preview");
  by("studioPreviewPanel").focus({ preventScroll: true });
});
by("studioReturnResult").addEventListener("click", () => {
  setTab("result");
  const toggle = by("studioAdvancedToggle");
  toggle.focus({ preventScroll: true });
  if (toggle.ownerDocument.activeElement !== toggle) by("studioResultPanel").focus({ preventScroll: true });
});
function lightingPreset() {
  const selection = lighting.value();
  return selection.mode === "unselected" ? null : { id: selection.presetId, version: selection.version, sha256: selection.sha256 };
}
function supportsDraftPrompt(draft) {
  return draft && config?.prompt?.available && config.prompt.version === draft.input.studioPromptVersion
    && config.prompt.sha256 === draft.input.studioPromptSha256 && imageCounts().includes(draft.input.imageCount ?? 1);
}
const imageCounts = () => config?.imageCounts || [1];
const imageCount = () => Number(by("studioImageCount").value);
const hasPendingSync = () => studioOutcomes(resultJob?.result).some(item => item.value?.sync?.status === "pending");

// --- 配置、上传与表单状态 ---
const loadConfig = createRefreshAction(async (force = false) => {
  try {
    const next = await api(`${API_ROOT}/config${force ? "?refresh=1" : ""}`);
    config = next; relight.configure(next);
    for (const item of next.renderStyles || []) {
      if (!RENDER_STYLES.has(item.key)) continue;
      const option = [...by("studioRenderStyle").options].find(entry => entry.value === item.key);
      if (option) option.textContent = item.label;
    }
    lighting.setAvailability({ available: next.lightingPresetAvailable === true, presets: next.lightingPresets || [],
      reason: next.lightingPresetReason, presetExecutions: ["prompt-only"], multiplePresetExecutions: false, multiplePresetSelections: false });
  } catch (error) {
    config = { available: false, reason: `配置读取失败：${error.message}` };
    relight.configure(config);
    lighting.setAvailability({ available: false, presets: [], reason: config.reason });
  } finally {
    for (const option of by("studioImageCount").options) option.disabled = !imageCounts().includes(Number(option.value));
  }
  render();
}, busy => setRefreshButtonBusy(by("studioLightingPresets").querySelector("[data-config-refresh]"), busy));

function render() {
  if (!relight || !lighting || !by("studioResultPanel")) return;
  readNotice({ reading: uploadPending, sourceCount: source ? 1 : 0, sourceLabel: "模型图", centered: !source && !job && !resultJob });
  const sourcePreview = by("studioSourcePreview");
  sourcePreview.hidden = !source || Boolean(job);
  by("studioEmptyState").hidden = Boolean(source || job || uploadPending);
  if (sourcePreview.hidden && sourcePreview.src) sourcePreview.removeAttribute("src");
  else if (!sourcePreview.hidden && sourcePreview.src !== source.dataUrl) sourcePreview.src = source.dataUrl;
  const busy = generating || uploadPending;
  for (const { reuse } of resultCards.values()) {
    if (reuse) reuse.disabled = busy || !supportsDraftPrompt(resultDraft);
  }
  document.body.classList.toggle("is-busy", generating);
  upload.disabled = replaceSource.disabled = input.disabled = by("studioRemoveSource").disabled = busy;
  by("studioPrompt").disabled = busy;
  modelSelect.disabled = busy || !modelSelect.options.length;
  by("studioRenderStyle").disabled = busy;
  const counts = imageCounts();
  const countAvailable = counts.includes(imageCount());
  by("studioImageCountField").hidden = counts.length <= 1 && countAvailable;
  by("studioImageCount").disabled = busy;
  by("studioAdvancedSection").hidden = !source;
  by("studioAdvancedToggle").hidden = selectedTab === "preview";
  by("studioAdvancedToggle").disabled = busy || !source;
  if (selectedTab === "preview") {
    const label = resultJob ? "返回生成结果" : job ? "返回任务状态" : "返回原图";
    const symbol = by("studioReturnSymbol"), href = iconHref(resultJob || job ? "result" : "image");
    updateCanvasToolbarButton(by("studioReturnResult"), { label, hint: label });
    if (symbol.getAttribute("href") !== href) symbol.setAttribute("href", href);
  }
  by("studioLightingPresets").inert = busy;
  settings.inert = busy; toolbar.inert = busy; preview.inert = busy || selectedTab !== "preview";
  by("studioUploadPolicy").textContent = `PNG / JPEG / WebP · 单张 ${Math.floor(studioImagePolicy().maxBytesPerImage / (1024 * 1024))}MB`;
  by("studioSourceCount").textContent = source ? "1 / 1" : "0 / 1";
  const issue = config?.available ? source ? relight.validate()?.message || lighting.validation()
    || (!countAvailable ? "当前服务不支持已选生成张数，请刷新或修改张数。" : "") : ""
    : config?.reason || "正在读取渲染配置。";
  generateAction.update({ state: generating ? "running" : busy || !source || issue ? "blocked" : "ready",
    text: generating ? "RUNNING…" : "START" });
  by("studioActions").classList.toggle("is-busy", generating);
  by("studioSubmitNote").textContent = generating ? job?.message || "正在渲染…" : issue || "";
  by("studioSubmitNote").hidden = !generating && !issue;
  const values = relight.value(), count = values.lights.length;
  by("studioLightCount").textContent = count ? `${count} 处调整` : values.originalLights?.action !== "keep" ? "已调整" : "";
}

async function chooseFile(file) {
  if (!file || generating || uploadPending) return;
  showError("studioUploadError");
  if (!studioImagePolicy().accept.includes(file.type)) { showError("studioUploadError", "请选择PNG、JPEG或WebP图片。"); return; }
  if (file.size > studioImagePolicy().maxBytesPerImage) { showError("studioUploadError", `模型图超过${formatBytes(studioImagePolicy().maxBytesPerImage)}，请压缩后重新添加。${source ? "当前原图已保留。" : ""}`); return; }
  await loadSource(() => readFileAsInput(file));
}
function renderSource() {
  by("studioSourceSummary").hidden = !source;
  upload.hidden = Boolean(source);
  if (!source) { by("studioSourceThumbnail").removeAttribute("src"); return; }
  by("studioSourceThumbnail").src = source.dataUrl;
  by("studioSourceName").textContent = source.name; by("studioSourceName").title = source.name;
  by("studioSourceDimensions").textContent = `${source.width} × ${source.height} · ${formatBytes(source.size)} · 可替换`;
}
async function loadSource(readSource) {
  if (generating || uploadPending) return;
  const sequence = ++uploadSequence; showError("studioUploadError");
  uploadPending = true; render();
  try {
    const value = await readSource(), dimensions = await readImageDimensions(value.dataUrl, value.name);
    const next = { ...value, ...dimensions, id: crypto.randomUUID() }, issue = relightImageIssue(next, studioImagePolicy());
    if (issue) throw new Error(issue);
    if (sequence !== uploadSequence) return;
    source = next; renderSource();
    showError("studioRequestError"); resume.hidden = true;
    if (!resultJob) { job = null; saveJobId(null); stopPoll(); clearResult(); }
    relight.activate(); setTab(resultJob ? "preview" : "result");
  } catch (error) {
    if (sequence === uploadSequence) showError("studioUploadError", `${error.message}。${source ? "当前原图已保留。" : "请重新选择图片。"}`);
  } finally { if (sequence === uploadSequence) { uploadPending = false; render(); } }
}
for (const target of [upload, replaceSource]) target.addEventListener("click", () => input.click());
bindFileDrop({
  input, dropZone: upload, additionalDropZones: [replaceSource],
  isEnabled: () => !generating && !uploadPending,
  onFiles: files => chooseFile(files[0]),
});
by("studioRemoveSource").addEventListener("click", () => {
  if (generating) return;
  ++uploadSequence; uploadPending = false; source = null; renderSource();
  showError("studioUploadError"); showError("studioRequestError"); resume.hidden = true;
  if (!resultJob) { job = null; saveJobId(null); stopPoll(); clearResult(); }
  relight.restore({ templateKey: "custom", blendMode: "balanced", originalLights: { action: "keep" }, lights: [], outputResolution: "1K", quality: "medium" });
  setTab("result"); render();
});
by("studioPrompt").addEventListener("input", () => { by("studioPromptCount").textContent = `${by("studioPrompt").value.length} / 2000`; });
by("studioRenderStyle").addEventListener("change", () => {
  if (generating || uploadPending || !RENDER_STYLES.has(by("studioRenderStyle").value)) return;
  renderStyle = by("studioRenderStyle").value;
});

// --- 仅START提交一次；异常只按原jobId查询，不自动重发收费请求 ---
function stopPoll() { clearTimeout(pollTimer); pollTimer = null; }
const jobExpired = error => error.statusCode === 404 || error.message === "AI渲染台任务不存在或已过期";
const jobPath = id => `${API_ROOT}/jobs/${encodeURIComponent(id)}`;
function pausePolling(error) {
  if (job?.status === "success" && resultJob) {
    stopPoll(); syncReadError = error.message; renderSync(); return;
  }
  stopPoll(); generating = true; resume.hidden = false;
  const feedback = taskFeedback({ status: "unconfirmed" });
  const detail = `${error.message}。点击“${feedback.actionLabel}”继续查询。`;
  showError("studioRequestError"); showStudioJobFeedback(feedback.kind, detail, feedback.title); render();
}
function restorePreviousResult() {
  if (!resultJob) return;
  job = resultJob;
  saveJobId(resultJob.jobId);
  showStudioResultGallery();
  setTab("result");
  renderSync();
  if (hasPendingSync()) pollTimer = setTimeout(queryJob, 1800);
}
async function queryJob() {
  if (!savedJobId || queryingId === savedJobId || syncRetry) return;
  const queriedId = savedJobId; queryingId = queriedId;
  if (resultJob?.jobId === queriedId) renderSync();
  try {
    const response = await api(jobPath(queriedId));
    if (queriedId !== savedJobId) return;
    applyJob(response.job || response);
  } catch (error) {
    if (queriedId !== savedJobId) return;
    if (jobExpired(error)) {
      stopPoll(); generating = false; resume.hidden = true; saveJobId(null);
      if (job?.status === "success" && resultJob) { syncReadError = "任务已过期，无法继续查询飞书同步状态"; renderSync(); render(); return; }
      submittedDraft = null;
      restorePreviousResult();
      showStudioJobFeedback("expired", "未恢复到现有任务。请检查设置后手动发起新任务。", "任务未找到或已过期");
      showError("studioRequestError", "任务不存在或已过期，已解除等待；不会自动重新生成。"); render();
    } else pausePolling(error);
  } finally {
    if (queryingId === queriedId) queryingId = null;
    if (resultJob?.jobId === queriedId) renderSync();
  }
}
function applyJob(next) {
  if (!next?.jobId || next.jobId !== savedJobId) throw new Error("任务状态响应不完整，请按原任务继续查询");
  job = next; generating = !terminal.has(next.status); resume.hidden = true; showError("studioRequestError");
  const shouldReveal = next.jobId === revealJobId;
  if (!generating && shouldReveal) revealJobId = null;
  if (next.status === "success") {
    stopPoll();
    const sameJob = resultJob?.jobId === next.jobId;
    const outcomes = studioOutcomes(next.result);
    if (!outcomes.some(item => item.url)) {
      submittedDraft = null;
      showResultError("任务已结束，但未取得可展示的图片。请保留任务页面检查服务日志。");
      restorePreviousResult();
      render(); return;
    }
    showStudioJobFeedback("success");
    if (!sameJob) {
      resultDraft = submittedDraft?.jobId === next.jobId ? submittedDraft : null;
      submittedDraft = null;
      comparisonSource = resultDraft?.source.dataUrl ?? null;
    }
    resultJob = next;
    if (!sameJob) { renderResultCards(outcomes, shouldReveal); showStudioResultGallery(); setTab("result"); }
    syncReadError = ""; renderSync();
    if (hasPendingSync()) pollTimer = setTimeout(queryJob, 1800);
  } else if (next.status === "failed" || next.status === "error") {
    stopPoll();
    renderTaskFeedbackRegion(jobFeedback, { ...taskFeedback({ status: "failed",
      detail: next.error || next.message || "请检查设置后手动发起新任务。" }), alertOnError: true });
    submittedDraft = null;
    restorePreviousResult();
  } else {
    showStudioJobFeedback("running", next.message || "正在生成，请稍候。");
    stopPoll(); pollTimer = setTimeout(queryJob, 1800);
  }
  render();
}
async function submitRendering() {
  if (generate.disabled || generating || uploadPending || !source) return;
  const issue = relight.validate(); if (issue) { showError("studioRequestError", issue.message); return; }
  const lightingIssue = lighting.validation(); if (lightingIssue) { showError("studioRequestError", lightingIssue); return; }
  const identity = config?.prompt;
  if (!identity?.available || identity.code !== "ai-render-studio" || !identity.version || !identity.sha256) { showError("studioRequestError", "渲染配置未完整加载，请先刷新光线设置。"); return; }
  const jobId = `studio-${crypto.randomUUID()}`;
  const controls = relight.value(), prompt = by("studioPrompt").value;
  const submitted = { ...controls, templateKey: "custom", lightingPreset: lightingPreset(), referenceImages: [{ name: source.name, type: source.type, size: source.size, dataUrl: source.dataUrl }],
    modelKey: controls.modelKey || RELIGHT_MODEL_KEY, materialMode: "faithful", renderStyle, prompt: prompt.trim(), studioPromptVersion: identity.version, studioPromptSha256: identity.sha256 };
  if (imageCount() > 1) submitted.imageCount = imageCount();
  submittedDraft = { jobId, source, input: submitted, prompt, lighting: lighting.value() };
  job = { jobId, status: "running", message: "正在准备光源方案与材质表现…" };
  revealJobId = jobId;
  stopPoll();
  generating = true; saveJobId(jobId); clearResult(); showError("studioRequestError"); resume.hidden = true;
  showStudioJobFeedback("running", job.message);
  render(); setTab("result");
  try {
    const response = await api(`${API_ROOT}/jobs`, { method: "POST", body: JSON.stringify({ jobId, input: submitted }) });
    applyJob(response.job || response);
  } catch (error) { pausePolling(error); await queryJob(); }
}
resume.addEventListener("click", () => { if (!savedJobId) return; resume.hidden = true; void queryJob(); });
function reuseStudioResult() {
  if (generating || uploadPending || !supportsDraftPrompt(resultDraft)) return;
  source = resultDraft.source; renderSource();
  renderStyle = resultDraft.input.renderStyle;
  const style = by("studioRenderStyle"); style.value = renderStyle; style.dispatchEvent(new Event("change"));
  const prompt = by("studioPrompt"); prompt.value = resultDraft.prompt; prompt.dispatchEvent(new Event("input"));
  const count = by("studioImageCount"); count.value = String(resultDraft.input.imageCount ?? 1); count.dispatchEvent(new Event("change"));
  relight.restore(resultDraft.input); lighting.restore(resultDraft.lighting);
  showError("studioUploadError"); showError("studioRequestError");
  setTab("preview");
}
by("studioImageCount").addEventListener("change", render);

// --- 批次直接显示各张结果，后续轮询只更新对应的归档回执 ---
const imageViewer = bindResultImageViewer();
function clearResult() {
  by("studioJobState").hidden = !job;
  by("studioResultFrame").hidden = true;
  for (const { image } of resultCards.values()) cancelGenerationReveal(image);
  syncReadError = ""; syncRetry = null;
}
function showStudioResultGallery() {
  by("studioJobState").hidden = true;
  by("studioResultFrame").hidden = false;
}
function showResultError(message) {
  generating = false;
  showStudioJobFeedback("error", message, "未取得可展示的结果");
  by("studioJobState").hidden = false;
  by("studioResultFrame").hidden = true;
  showError("studioRequestError", message);
}
function safeResultUrl(value) {
  if (typeof value !== "string") return null;
  if (/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value)) return value;
  try { const url = new URL(value, location.href); return url.origin === location.origin && ["http:", "https:"].includes(url.protocol) ? url.href : null; } catch { return null; }
}
function studioOutcomes(result) {
  if (!result) return [];
  const entries = result.outcomes ?? [{ index: null, status: "fulfilled", value: result }];
  return entries.map(outcome => ({ ...outcome,
    url: outcome.status === "fulfilled" ? safeResultUrl(outcome.value?.images?.[0]?.url) : null }));
}
function studioLightParameters(lights) {
  if (!Array.isArray(lights)) return [];
  return lights.map((light, index) => [`标注 ${index + 1}`, [
    RELIGHT_ACTIONS.find(item => item.key === light?.action)?.label,
    RELIGHT_TYPES.find(item => item.key === light?.type)?.label,
    RELIGHT_MODES.find(item => item.key === light?.mode)?.label,
    Number.isFinite(light?.kelvin) ? `色温 ${light.kelvin} K` : undefined,
    Number.isFinite(light?.intensity) ? `相对亮度 ${light.intensity}` : undefined,
    light?.softness === "soft" ? "柔和" : light?.softness === "hard" ? "硬朗" : undefined,
    Number.isFinite(light?.amount) ? `减弱 ${Math.round(light.amount * 100)}%` : undefined,
    light?.fixture,
  ].filter(Boolean).join(" · ")]);
}
function studioResultParameters(value) {
  const request = value.request || {};
  const metadata = value.upstream?.metadata || {};
  const styleKey = request.renderStyle ?? metadata.renderStyle;
  const style = config?.renderStyles?.find(item => item.key === styleKey)?.label ?? styleKey;
  const preset = Object.hasOwn(request, "lightingPreset") ? request.lightingPreset : metadata.lightingPreset;
  const light = request.originalLights ?? metadata.originalLights;
  const originalLights = RELIGHT_ORIGINAL_LIGHT_ACTIONS.find(item => item.key === light?.action)?.label;
  const blend = request.blendMode ?? metadata.blendMode;
  const requestedSize = /^\s*(\d+)\s*[x×]\s*(\d+)\s*$/i.exec(metadata.requestedSize || request.size || "")?.slice(1).join(" × ");
  const { originalSourceWidth, originalSourceHeight } = metadata;
  const sourceSize = originalSourceWidth > 0 && originalSourceHeight > 0 ? `${originalSourceWidth} × ${originalSourceHeight}` : undefined;
  return [
    ["模型原图", resultDraft?.source?.name], ["原图尺寸", sourceSize], ["渲染风格", style],
    ["材质", request.materialMode === "faithful" ? "保留原材质" : request.materialMode],
    ["光影", preset === null ? "原光影" : preset?.name], ["光影版本", preset?.version],
    ["原有灯光", originalLights], ["整体减弱幅度", light?.action === "darken" && Number.isFinite(light.amount) ? `${Math.round(light.amount * 100)}%` : undefined],
    ["调整幅度", RELIGHT_BLEND_MODES.find(item => item.key === blend)?.label ?? blend],
    ["标注光源", request.lightCount ?? metadata.lightCount],
    ...studioLightParameters(metadata.lights),
    ["参考图数量", request.referenceImageCount ?? metadata.referenceImageCount],
    ["请求尺寸", requestedSize], ["请求档位", request.resolution ?? request.outputResolution],
    ["请求格式", request.outputFormat?.toUpperCase()], ["请求质量", request.quality],
    ["出图张数", resultJob?.result?.imageCount], ["提示词版本", metadata.promptVersion],
    ["补充要求", resultDraft?.input?.prompt],
  ];
}
function resultElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}
function renderResultCards(outcomes, reveal) {
  const gallery = by("studioResultFrame");
  resultCards.clear();
  const cards = outcomes.map(({ index, value, url, reason }) => {
    const label = index === null ? "渲染结果" : `第 ${index + 1} 张`;
    const model = config?.models?.find(item => item.key === value?.request?.modelKey)?.label || value?.request?.model || value?.request?.modelKey;
    const title = url && model ? (index === null ? model : `${model} · ${label}`) : label;
    if (!url) return createFailedResultCard(document, { title, message: reason?.message || "未读取到成图" });
    const image = resultElement("img");
    image.alt = `AI渲染台${label}`;
    const original = comparisonSource ? { dataUrl: comparisonSource } : null;
    const { media, toggle } = comparisonMedia(image, original, label, false, true);
    imageViewer.bind(media, image, { renderComparison: toggle && (preview => comparisonMedia(
      preview, original, label, media.classList.contains("comparison-active"),
    )) });
    mountResultDownload(media, { title: `下载${label}`, onDownload: () => downloadResult(url, index) });
    const actions = resultElement("div", "result-card-actions");
    const archive = createResultSyncActions(document, { onAction: () => void retryArchive(index) });
    archive.container.classList.add("studio-sync");
    archive.status.classList.add("studio-sync-status");
    actions.append(archive.container);
    if (toggle) actions.append(toggle);
    const reuse = resultDraft ? createResultReuseAction(document, { label: `复用${label}的参数`, onReuse: reuseStudioResult }) : null;
    if (reuse) actions.append(reuse);
    const duration = Number.isFinite(value.durationMs) ? `${(value.durationMs / 1000).toFixed(1)} 秒` : "";
    const specs = resultOutputSpecs(value);
    const card = createImageResultCard(document, { media, title, modelLabel: model ?? null, duration, actions,
      prompt: submittedImagePrompt(value), specs, measureImage: image, parameters: studioResultParameters(value) });
    const info = card.querySelector(".result-receipt");
    image.addEventListener("error", () => info.append(resultElement("p", "workspace-inline-error", "结果图片读取失败，可关闭后重试查看。")));
    image.src = url;
    resultCards.set(index, { image, archive, reuse });
    return card;
  });
  showResultGallery(gallery, cards);
  if (reveal) for (const { image } of resultCards.values()) revealGenerationImage(image);
}

// --- 归档状态跟随同一job查询；失败只重试现有图片同步 ---
function safeRecordUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && /(^|\.)(feishu\.cn|larksuite\.com)$/.test(url.hostname) ? url.href : null;
  } catch { return null; }
}
function archiveFeedback(sync) {
  const readError = sync?.status === "success" ? "" : syncReadError;
  const state = readError ? "unavailable" : sync?.status || "unavailable";
  const { syncLabel, syncActionLabel } = syncReceiptFeedback(state);
  const action = state === "failed" && sync.retryable === false ? "" : syncActionLabel;
  const error = readError || (state === "failed" ? sync.error : "");
  return { state, action, error, syncLabel };
}
function renderSync() {
  for (const { index, value } of studioOutcomes(resultJob?.result)) {
    const card = resultCards.get(index);
    if (!card) continue;
    const { archive } = card;
    const sync = value?.sync, busy = syncRetry?.index === index;
    const { state, action: availableAction, error, syncLabel } = archiveFeedback(sync);
    const message = busy ? (syncRetry.checking ? "正在检查同步状态…" : "正在提交同步重试…")
      : [syncLabel, error].filter(Boolean).join("：");
    const action = busy ? syncRetry.label : savedJobId === resultJob?.jobId ? availableAction : "";
    updateResultSyncActions(archive, { state: busy ? "pending" : state, message, error, href: safeRecordUrl(sync?.recordUrl),
      synced: state === "success", action, busy, blocked: Boolean(syncRetry || savedJobId && queryingId === savedJobId) });
  }
}
async function readArchiveJob(jobId, index, retry = false) {
  const path = jobPath(jobId);
  const body = index === null ? "{}" : JSON.stringify({ index: index + 1 });
  const response = retry ? await api(`${path}/sync-retry`, { method: "POST", body }) : await api(path);
  const next = response.job || response;
  if (next?.jobId !== jobId || next.status !== "success") throw new Error("同步状态暂未确认");
  const outcome = studioOutcomes(next?.result).find(item => item.index === index);
  if (!outcome?.url || !["pending", "failed", "success"].includes(outcome.value?.sync?.status)) {
    throw new Error("同步状态暂未确认");
  }
  return next;
}
async function retryArchive(index) {
  if (!savedJobId || savedJobId !== resultJob?.jobId || syncRetry || queryingId === savedJobId) return;
  const outcome = studioOutcomes(resultJob?.result).find(item => item.index === index);
  if (!outcome?.url) return;
  const { state, action: label } = archiveFeedback(outcome.value.sync);
  if (!label) return;
  const retryJobId = savedJobId;
  const retry = { index, label, checking: state === "unavailable" };
  stopPoll();
  syncRetry = retry; renderSync();
  try {
    const next = await requestSyncReceipt({
      read: () => {
        retry.checking = true;
        if (syncRetry === retry) renderSync();
        return readArchiveJob(retryJobId, index);
      },
      retry: retry.checking ? undefined : () => readArchiveJob(retryJobId, index, true),
    });
    if (retryJobId === savedJobId && syncRetry === retry) applyJob(next);
  } catch (error) {
    if (retryJobId !== savedJobId || syncRetry !== retry) return;
    if (jobExpired(error)) {
      saveJobId(null);
      syncReadError = "任务已过期，无法继续查询飞书同步状态";
    } else syncReadError = error.message;
  } finally { if (syncRetry === retry) { syncRetry = null; renderSync(); } }
}
function downloadResult(url, index) {
  const fileName = `AI渲染台-${index === null ? "" : `${index + 1}-`}${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
  startResultDownload(document, { href: url, fileName });
}
window.addEventListener("pagehide", stopPoll);
function resumeFollowingJob() {
  const pending = generating || job?.status === "success" && hasPendingSync();
  if (!document.hidden && pending && savedJobId && !pollTimer && resume.hidden && !syncReadError) void queryJob();
}
window.addEventListener("pageshow", resumeFollowingJob);
document.addEventListener("visibilitychange", resumeFollowingJob);

await loadConfig();
savedJobId = readJobId();
if (savedJobId && /^[A-Za-z0-9_-]{8,128}$/.test(savedJobId)) {
  generating = true; job = { jobId: savedJobId, status: "running", message: "正在恢复现有任务状态…" };
  showStudioJobFeedback("running", job.message); clearResult(); render(); setTab("result"); void queryJob();
} else saveJobId(null);
render();
