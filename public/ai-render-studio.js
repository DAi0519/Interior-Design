/**
 * [INPUT]: 依赖工作台参数挂接、共享光影和打光画布工具、共享成片卡片和画廊、大图查看器及独立生成与归档接口
 * [OUTPUT]: 提供光影、独立渲染风格、可修正失效张数的共享出图参数及精细控光，逐图显示实测像素、请求参数、实际送模词及同步状态，支持任务恢复和参数复用
 * [POS]: public 的独立AI渲染台浏览器编排层，仅保存任务ID，不持有模型密钥或运营Prompt正文
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindImageRelight } from "./image-relight.js?v=5";
import { bindRefinedLightingControls } from "./refined-lighting-controls.js";
import { RELIGHT_ACTIONS, RELIGHT_MODEL_KEY, RELIGHT_IMAGE_POLICY, RELIGHT_MODES, RELIGHT_ORIGINAL_LIGHT_ACTIONS, RELIGHT_TYPES, relightImageIssue } from "./image-relight-geometry.js";
import { RELIGHT_BLEND_MODES } from "./image-relight-presets.js";
import { api, formatBytes, readFileAsInput } from "./workbench-utils.js";
import { readImageDimensions } from "./image-ratio.js";
import { mountWorkspaceControls } from "./ai-render-studio-host.js?v=4";
import { cancelGenerationReveal, revealGenerationImage } from "./generation-feedback.js?v=4";
import { comparisonMedia } from "./generation-results.js?v=27";
import { bindResultImageViewer } from "./result-image-viewer.js?v=4";
import { createImageResultCard, resultOutputSpecs, showResultGallery, submittedImagePrompt } from "./result-receipt.js?v=3";

const nodes = new Map([...document.querySelectorAll("[id]")].map(node => [node.id, node]));
const by = id => nodes.get(id) || document.getElementById(id);
const root = by("studioLighting"), input = by("studioSourceInput"), upload = by("studioUpload");
const replaceSource = by("studioReplaceSource");
const generate = by("studioGenerate"), resume = by("studioResume");
const STORAGE_KEY = "canvas-lab.ai-render-studio.job.v1";
const API_ROOT = "/api/ai-render-studio";
const RENDER_STYLES = new Set(["photoreal", "soft", "cinematic", "film"]);
const terminal = new Set(["success", "failed", "error"]);
const DOWNLOAD_ICON = '<svg aria-hidden="true"><use href="/icons/workbench.svg?v=2#download"></use></svg>';
let source = null, config = null, relight, lighting, job = null, renderStyle = "photoreal";
let generating = false, uploadPending = false, uploadSequence = 0, pollTimer = null, toastTimer = null;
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
function showToast(message) {
  clearTimeout(toastTimer); by("studioToast").textContent = message; by("studioToast").hidden = false;
  toastTimer = setTimeout(() => { by("studioToast").hidden = true; }, 4200);
}
function showError(id, message = "") {
  const node = by(id); node.textContent = message; node.hidden = !message;
}

relight = bindImageRelight({ root, getSourceImage: () => source, onChange: render,
  showToast, onRefresh: () => loadConfig(true),
  allowMaterialRender: true, promptCode: "ai-render-studio" });

// --- 仅移动共享控件DOM，保留全部画布事件与几何状态 ---
const stage = document.createElement("section");
stage.className = "result-panel studio-stage";
stage.setAttribute("aria-label", "AI渲染台工作区");
stage.innerHTML = `
  <div class="studio-stage-content">
    <div id="studioPreviewPanel" role="region" aria-label="精细控光画布" hidden></div>
    <div id="studioResultPanel" class="studio-result-panel" role="region" aria-label="渲染预览" tabindex="-1">
      <img id="studioSourcePreview" class="studio-source-preview" alt="待渲染模型图" hidden />
      <div id="studioEmptyState" class="empty-state">
        <div class="empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 4.5h14A1.5 1.5 0 0 1 20.5 6v12a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18V6A1.5 1.5 0 0 1 5 4.5Z" /><path d="m6.5 16 3.8-4 2.7 2.6 2.3-2.1 2.2 3.5" /></svg></div>
        <h3>等待生成</h3><p>配置完成后，结果会显示在这里。</p>
        <p class="studio-conversation-empty">上传模型图开始渲染</p>
      </div>
      <div id="studioJobState" class="studio-job-state generation-feedback" role="status" aria-live="polite" hidden><h3 id="studioJobTitle"></h3><p id="studioJobMessage"></p><div id="studioJobPlaceholder" class="generation-feedback-preview" aria-hidden="true" hidden></div></div>
      <div id="studioResultFrame" class="result-gallery studio-result-gallery" role="group" aria-label="渲染结果" hidden></div>
    </div>
  </div>
  <footer id="studioStageFooter" class="canvas-toolbar-dock" hidden>
    <div id="studioPreviewActions" class="canvas-toolbar-group" role="group" aria-label="画布视图" hidden>
      <button id="studioReturnResult" class="canvas-toolbar-button canvas-toolbar-icon" type="button" aria-label="返回生成结果"><svg aria-hidden="true"><use href="/icons/workbench.svg#result"></use></svg><span class="canvas-toolbar-label" aria-hidden="true">返回生成结果</span></button>
    </div>
  </footer>`;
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
  by("studioAdvancedToggle").setAttribute("aria-expanded", String(next === "preview"));
  if (next === "preview") relight.activate();
  render();
}
by("studioAdvancedToggle").addEventListener("click", () => { if (!generating && !uploadPending) setTab(selectedTab === "preview" ? "result" : "preview"); });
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
async function loadConfig(force = false) {
  const refresh = by("studioLightingPresets").querySelector("[data-config-refresh]");
  refresh.disabled = true; refresh.setAttribute("aria-busy", "true");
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
    refresh.disabled = false; refresh.setAttribute("aria-busy", "false");
  }
  render();
}

function render() {
  if (!relight || !lighting || !by("studioResultPanel")) return;
  const sourcePreview = by("studioSourcePreview");
  sourcePreview.hidden = !source || Boolean(job);
  if (sourcePreview.hidden && sourcePreview.src) sourcePreview.removeAttribute("src");
  else if (!sourcePreview.hidden && sourcePreview.src !== source.dataUrl) sourcePreview.src = source.dataUrl;
  const busy = generating || uploadPending;
  for (const { reuse } of resultCards.values()) {
    if (reuse) reuse.disabled = busy || !supportsDraftPrompt(resultDraft);
  }
  const showProgress = generating && resume.hidden;
  by("studioJobTitle").hidden = generating;
  by("studioJobMessage").classList.toggle("generation-feedback-text", showProgress);
  by("studioJobPlaceholder").hidden = !showProgress;
  document.body.classList.toggle("is-busy", generating);
  upload.disabled = replaceSource.disabled = input.disabled = by("studioRemoveSource").disabled = busy;
  by("studioPrompt").disabled = busy;
  modelSelect.disabled = busy || !modelSelect.options.length;
  by("studioRenderStyle").disabled = busy;
  const counts = imageCounts();
  const countAvailable = counts.includes(imageCount());
  by("studioImageCountField").hidden = counts.length <= 1 && countAvailable;
  by("studioImageCount").disabled = busy;
  by("studioAdvancedToggle").disabled = busy || !source;
  by("studioLightingPresets").inert = busy;
  settings.inert = busy; toolbar.inert = busy; preview.inert = busy || selectedTab !== "preview";
  by("studioUploadPolicy").textContent = `PNG / JPEG / WebP · 单张 ${Math.floor(studioImagePolicy().maxBytesPerImage / (1024 * 1024))}MB`;
  by("studioSourceCount").textContent = source ? "1 / 1" : "0 / 1";
  const issue = config?.available ? source ? relight.validate()?.message || lighting.validation()
    || (!countAvailable ? "当前服务不支持已选生成张数，请刷新或修改张数。" : "") : ""
    : config?.reason || "正在读取渲染配置。";
  generate.disabled = busy || !source || Boolean(issue);
  generate.setAttribute("aria-busy", String(generating));
  by("studioActions").classList.toggle("is-busy", generating);
  by("studioGenerateLabel").textContent = generating ? "RUNNING…" : "START";
  by("studioSubmitNote").textContent = busy ? generating ? job?.message || "正在渲染…" : "正在读取模型图…" : issue || "";
  by("studioSubmitNote").hidden = !busy && !issue;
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
input.addEventListener("change", () => { const file = input.files?.[0]; input.value = ""; void chooseFile(file); });
for (const target of [upload, replaceSource]) {
  target.addEventListener("click", () => input.click());
  for (const name of ["dragenter", "dragover"]) target.addEventListener(name, event => { event.preventDefault(); if (!generating) target.classList.add("dragging"); });
  for (const name of ["dragleave", "drop"]) target.addEventListener(name, event => { event.preventDefault(); target.classList.remove("dragging"); });
  target.addEventListener("drop", event => { void chooseFile(event.dataTransfer?.files?.[0]); });
}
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
function pausePolling(error) {
  if (job?.status === "success" && resultJob) {
    stopPoll(); syncReadError = error.message; renderSync(); return;
  }
  stopPoll(); generating = true; resume.hidden = false;
  const text = `任务状态暂未确认：${error.message}。点击“检查现有任务”继续查询，不会重新提交。`;
  showError("studioRequestError", text); by("studioJobMessage").textContent = text; render();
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
  if (!savedJobId || queryingId === savedJobId) return;
  const queriedId = savedJobId; queryingId = queriedId;
  try {
    const response = await api(`${API_ROOT}/jobs/${encodeURIComponent(queriedId)}`);
    if (queriedId !== savedJobId) return;
    applyJob(response.job || response);
  } catch (error) {
    if (queriedId !== savedJobId) return;
    if (error.message === "AI渲染台任务不存在或已过期") {
      stopPoll(); generating = false; resume.hidden = true; saveJobId(null);
      if (job?.status === "success" && resultJob) { syncReadError = "任务已过期，无法继续查询飞书同步状态"; renderSync(); render(); return; }
      submittedDraft = null;
      restorePreviousResult();
      by("studioJobTitle").textContent = "任务未找到或已过期";
      by("studioJobMessage").textContent = "未恢复到现有任务。请检查设置后手动发起新任务。";
      showError("studioRequestError", "任务不存在或已过期，已解除等待；不会自动重新生成。"); render();
    } else pausePolling(error);
  } finally { if (queryingId === queriedId) queryingId = null; }
}
function applyJob(next) {
  if (!next?.jobId || next.jobId !== savedJobId) throw new Error("任务状态响应不完整，请按原任务继续查询");
  job = next; generating = !terminal.has(next.status); resume.hidden = true; showError("studioRequestError");
  const shouldReveal = next.jobId === revealJobId;
  if (!generating && shouldReveal) revealJobId = null;
  const message = next.message || "正在生成，请稍候。";
  const jobMessage = by("studioJobMessage");
  if (jobMessage.textContent !== message) jobMessage.textContent = message;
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
    stopPoll(); by("studioJobTitle").textContent = "本次渲染未完成";
    by("studioJobMessage").textContent = next.error || next.message || "请检查设置后手动发起新任务。";
    submittedDraft = null;
    restorePreviousResult();
    showError("studioRequestError", next.error || "本次渲染失败；不会自动重新生成。");
  } else { stopPoll(); pollTimer = setTimeout(queryJob, 1800); }
  render();
}
generate.addEventListener("click", async () => {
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
  generating = true; saveJobId(jobId); clearResult(); showError("studioRequestError"); resume.hidden = true;
  by("studioJobMessage").textContent = job.message;
  render(); setTab("result");
  try {
    const response = await api(`${API_ROOT}/jobs`, { method: "POST", body: JSON.stringify({ jobId, input: submitted }) });
    applyJob(response.job || response);
  } catch (error) { pausePolling(error); await queryJob(); }
});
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
  by("studioEmptyState").hidden = Boolean(job); by("studioJobState").hidden = !job;
  by("studioResultFrame").hidden = true;
  for (const { image } of resultCards.values()) cancelGenerationReveal(image);
  syncReadError = ""; syncRetry = null;
}
function showStudioResultGallery() {
  by("studioEmptyState").hidden = true;
  by("studioJobState").hidden = true;
  by("studioResultFrame").hidden = false;
}
function showResultError(message) {
  generating = false; by("studioJobTitle").textContent = "未取得可展示的结果";
  by("studioJobMessage").textContent = message;
  by("studioEmptyState").hidden = true; by("studioJobState").hidden = false;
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
    if (!url) {
      const card = resultElement("article", "result-card failed");
      const copy = resultElement("div");
      copy.append(resultElement("strong", null, title), resultElement("p", null, reason?.message || "未读取到成图"));
      card.append(resultElement("div", "result-card-error", "!"), copy);
      return card;
    }
    const image = resultElement("img");
    image.alt = `AI渲染台${label}`;
    const original = comparisonSource ? { dataUrl: comparisonSource } : null;
    const { media, toggle } = comparisonMedia(image, original, label, false, true);
    media.classList.add("result-image-download-surface");
    imageViewer.bind(media, image, { renderComparison: toggle && (preview => comparisonMedia(
      preview, original, label, media.classList.contains("comparison-active"),
    )) });
    const download = resultElement("button", "result-image-download");
    download.type = "button"; download.title = `下载${label}`; download.setAttribute("aria-label", download.title);
    download.innerHTML = DOWNLOAD_ICON;
    download.addEventListener("click", () => downloadResult(url, index));
    media.append(download);
    const actions = resultElement("div", "result-card-actions");
    const sync = resultElement("div", "result-card-sync studio-sync");
    const status = resultElement("span", "studio-sync-status");
    status.setAttribute("role", "status");
    const link = resultElement("a", "result-record-link", "飞书记录");
    link.hidden = true; link.rel = "noopener noreferrer"; link.target = "_blank";
    const retry = resultElement("button", "result-download-button"); retry.type = "button"; retry.hidden = true;
    retry.addEventListener("click", () => void retryArchive(index));
    sync.append(status, link, retry);
    actions.append(sync);
    if (toggle) actions.append(toggle);
    const reuse = resultDraft ? resultElement("button", "result-download-button result-reuse-button") : null;
    if (reuse) {
      reuse.type = "button";
      reuse.title = "复用参数";
      reuse.setAttribute("aria-label", `复用${label}的参数`);
      reuse.innerHTML = '<svg aria-hidden="true"><use href="/icons/workbench.svg?v=3#reuse"></use></svg>';
      reuse.addEventListener("click", reuseStudioResult);
      actions.append(reuse);
    }
    const duration = Number.isFinite(value.durationMs) ? `${(value.durationMs / 1000).toFixed(1)} 秒` : "";
    const specs = resultOutputSpecs(value);
    const card = createImageResultCard(document, { media, title, modelLabel: model ?? null, duration, actions,
      prompt: submittedImagePrompt(value), specs, measureImage: image, parameters: studioResultParameters(value) });
    const info = card.querySelector(".result-receipt");
    image.addEventListener("error", () => info.append(resultElement("p", "studio-error", "结果图片读取失败，可关闭后重试查看。")));
    image.src = url;
    resultCards.set(index, { image, sync, status, link, retry, reuse });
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
function renderSync() {
  for (const { index, value } of studioOutcomes(resultJob?.result)) {
    const card = resultCards.get(index);
    if (!card) continue;
    const { sync: container, status, link, retry } = card;
    const sync = value?.sync, retrying = syncRetry?.index === index;
    const readError = sync?.status === "success" ? "" : syncReadError;
    container.dataset.status = readError ? "unknown" : sync?.status || "unknown";
    const messages = { pending: "正在同步飞书…", success: "已同步飞书",
      failed: `飞书同步失败${sync?.error ? `：${sync.error}` : ""}` };
    const message = retrying ? "正在检查飞书同步…" : readError ? `飞书同步状态暂未确认：${readError}`
      : messages[sync?.status] || "未取得飞书同步状态";
    if (status.textContent !== message) status.textContent = message;
    const href = safeRecordUrl(sync?.recordUrl);
    link.hidden = !href; if (href) link.href = href; else link.removeAttribute("href");
    container.classList.toggle("has-record", Boolean(href) && sync?.status === "success");
    retry.hidden = !savedJobId || !readError && sync?.status !== "failed" && !retrying;
    retry.disabled = Boolean(syncRetry);
    retry.textContent = retrying ? "同步中" : readError ? "检查飞书同步" : "仅重试飞书同步";
  }
}
async function retryArchive(index) {
  if (!savedJobId || syncRetry) return;
  const outcome = studioOutcomes(resultJob?.result).find(item => item.index === index);
  if (!outcome?.url || !syncReadError && outcome.value?.sync?.status !== "failed") return;
  const retryJobId = savedJobId;
  const retry = { index };
  syncRetry = retry; renderSync();
  try {
    if (syncReadError) { await queryJob(); return; }
    const body = index === null ? "{}" : JSON.stringify({ index: index + 1 });
    const response = await api(`${API_ROOT}/jobs/${encodeURIComponent(retryJobId)}/sync-retry`, { method: "POST", body });
    if (retryJobId !== savedJobId) return;
    applyJob(response.job || response);
  } catch (error) {
    if (retryJobId !== savedJobId) return;
    syncReadError = error.message;
  } finally { if (syncRetry === retry) { syncRetry = null; renderSync(); } }
}
function downloadResult(url, index) {
  const link = document.createElement("a"); link.href = url;
  link.download = `AI渲染台-${index === null ? "" : `${index + 1}-`}${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
  document.body.append(link); link.click(); link.remove();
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
  by("studioJobMessage").textContent = job.message; clearResult(); render(); setTab("result"); void queryJob();
} else saveJobId(null);
render();
