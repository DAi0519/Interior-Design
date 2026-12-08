/**
 * [INPUT]: 依赖共享模型多选、场景图读取与画布短提示、执行与刷新、任务回执、成片画廊、角色预设、出图规格和合成任务 API
 * [OUTPUT]: 管理角色、跨模型规格、导入成品实测属性及任务恢复。提交角色、原图、请求和实际送模回执，支持逐图对比、下载及参数复用
 * [POS]: public 的人物宠物合成控制器；原渲染参数、配角参考及草稿保留在独立工作区
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { api, fillSelect, formatBytes, readFileAsInput } from "./workbench-utils.js";
import { bindFileDrop } from "./design-system/file-drop.js";
import { bindWorkspaceReadNotice } from "./design-system/workspace-idle.js";
import { bindActionButton } from "./design-system/action-button.js";
import { bindToast } from "./design-system/toast.js";
import { setRefreshButtonBusy } from "./design-system/refresh-action.js";
import { confirmTaskSnapshot } from "./design-system/task-monitor.js";
import { taskFeedback } from "./design-system/task-feedback.js";
import { readImageDimensions } from "./image-ratio.js";
import { bindGenerationResults, prepareBrowserImageDownload } from "./generation-results.js?v=27";
import { inlineResultFormat } from "./result-receipt.js?v=3";
import { SCENE_CAST_IMPORT } from "./scene-cast-handoff.js";
import { mountWorkspaceControls } from "./ai-render-studio-host.js?v=4";
import { CAST_PRESETS, MAX_SCENE_CAST_PEOPLE, sceneCastOutputOptions } from "./scene-cast-presets.js?v=4";
import { QUALITY_LABELS } from "./model-capabilities.js";
import { bindModelMultiSelect } from "./model-multi-select.js";

const nodes = new Map([...document.querySelectorAll("[id]")].map(node => [node.id, node]));
const by = id => nodes.get(id);
const readNotice = bindWorkspaceReadNotice(by("castResultPanel"));
const showToast = bindToast(by("castResultStatus"), { host: by("castResultPanel") });
const settingsPanel = document.querySelector(".scene-cast-settings");
const actionPanel = document.querySelector(".scene-cast-actions");
const generationActions = actionPanel.querySelector(".generation-actions");
const generateAction = bindActionButton(by("castGenerate"), { label: by("castGenerateLabel"), onActivate: generate });

const sidebar = settingsPanel.closest("aside");
if (mountWorkspaceControls("sceneCast", settingsPanel, actionPanel)) {
  sidebar.remove();
  document.body.classList.add("scene-cast-integrated");
} else {
  void import("./custom-select.js?v=13");
}

const API = "/api/scene-cast";
const SESSION = "canvas-lab:scene-cast:job:v1";
const DEFAULT_POLICY = { accept: ["image/png", "image/jpeg", "image/webp"], maxBytesPerImage: 8 * 1024 * 1024,
  maxTotalBytes: 20 * 1024 * 1024, maxDimension: 4096, maxPixels: 16 * 1024 * 1024 };
const SOURCE_LABELS = {
  featureLabel: "原功能", model: "原渲染模型", modelKey: "渲染模型标识", size: "原渲染成图尺寸", width: "宽度（px）",
  height: "高度（px）", resolution: "原请求档位", quality: "原请求质量", renderStyle: "渲染风格", materialMode: "材质策略",
  lightingPreset: "光影", sourcePrompt: "原始补充要求", actualPrompt: "实际送模提示词", promptVersion: "提示词版本",
  promptSha256: "提示词指纹", parameters: "其他渲染参数", workflow: "工作流", jobId: "原任务 ID",
  requestId: "原请求 ID", outputSha256: "原图指纹", origin: "结果来源",
};
const REFERENCE_LABELS = { person: "人物", pet: "宠物" };
const PERSON_TRAITS = { age: "年龄", gender: "性别", region: "地区", build: "体型", hairColor: "发色", description: "描述" };
const PET_TRAITS = { species: "种类", breed: "品种", description: "描述" };
const state = {
  config: null, modelKeys: [], sourceRender: null,
  jobId: null, revealJobId: null, running: false, checking: false, waitingForCheck: false, configLoading: false,
  pending: new Set(), pollTimer: null, pendingImport: null, submitted: null, reuseJob: null,
  restoredDirections: null, pendingOutput: null,
};
const policy = () => ({ ...DEFAULT_POLICY, ...state.config?.imagePolicy });
const selectedModels = () => state.modelKeys.map(key => state.config?.models?.find(model => model.key === key)).filter(Boolean);
const outputCount = () => Number(by("castImageCount").value) || 1;
const modelPicker = bindModelMultiSelect({
  container: by("castModel"),
  presentOption: model => ({ label: model.label, reason: model.available ? "" : "无 OneAPI 权限",
    selectable: model.available || state.modelKeys.includes(model.key) }),
  onChange(keys) {
    state.modelKeys = keys;
    applyModels();
  },
  onMessage: message => alertAt("castModelError", message),
});
const gallery = bindGenerationResults({
  api,
  showToast,
  elements: { empty: by("castStage"), loading: by("castProgress"), loadingLabel: by("castProgressText"),
    gallery: by("castGallery"), error: by("castResultError"), errorTitle: by("castResultErrorTitle"),
    errorMessage: by("castResultErrorMessage") },
  canReuse: context => Boolean(reusableSettings(context)),
  onReuse: reuseResultSettings,
});

function setAlert(target, message = "") {
  target.textContent = message;
  target.hidden = !message;
}

function alertAt(id, message) {
  setAlert(by(id), message);
}

function createUpload(prefix, label, section) {
  const fields = [["file", "File"], ["button", "Upload"], ["thumb", "Thumb"], ["hint", "Hint"], ["remove", "Remove"], ["error", "Error"]];
  const parts = Object.fromEntries(fields.map(([name, part]) => {
    const id = `${prefix}${part}`;
    const node = section ? section.querySelector(`[data-upload-part="${part}"]`) : by(id);
    if (section) node.setAttribute("id", id);
    return [name, node];
  }));
  if (section) {
    parts.button.setAttribute("aria-controls", `${prefix}File`);
    parts.button.setAttribute("aria-describedby", `${prefix}Hint`);
    parts.remove.setAttribute("aria-label", `移除${label}`);
  }
  return { ...parts, label, image: null, sequence: 0 };
}

function fillRoleTrait(select, value = "") {
  const presets = CAST_PRESETS[select.dataset.trait];
  const values = value && !presets.includes(value) ? [...presets, value] : presets;
  fillSelect(select, [{ value: "", label: "自动" }, ...values.map(value => ({ value, label: value }))], value);
}

function createRole(type, index = 0) {
  const person = type === "person";
  const prefix = person ? `castPerson${index + 1}` : "castPet";
  const label = person ? `人物 ${index + 1}` : "宠物";
  const section = by("castRoleTemplate").content.firstElementChild.cloneNode(true);
  section.setAttribute("id", prefix);
  const title = section.querySelector("h3");
  title.setAttribute("id", `${prefix}Title`);
  title.textContent = label;
  section.setAttribute("aria-labelledby", `${prefix}Title`);
  const settings = by(person ? "castPersonTemplate" : "castPetTemplate").content.firstElementChild.cloneNode(true);
  settings.setAttribute("id", `${prefix}Settings`);
  const controls = [...settings.querySelectorAll("select[data-trait]")];
  for (const select of controls) fillRoleTrait(select);
  section.append(settings);
  const upload = createUpload(`${prefix}Ref`, person ? `${label} 的参考图` : "宠物参考图", section);
  by(person ? "castPeople" : "castPets").append(section);
  return { type, index, section, settings, controls, upload };
}

const sourceUpload = createUpload("castSource", "场景图");
const personRoles = Array.from({ length: MAX_SCENE_CAST_PEOPLE }, (_, index) => createRole("person", index));
const petRole = createRole("pet");
const allRoles = [...personRoles, petRole];
const allUploads = [sourceUpload, ...allRoles.map(role => role.upload)];

function textParam(value) {
  if (typeof value === "object") return JSON.stringify(value, null, 2);
  return String(value ?? "");
}

function parameterRows(target, labels, values) {
  const rows = Object.entries(labels).flatMap(([key, label]) => {
    const value = values?.[key];
    if (value === undefined || value === null || value === "") return [];
    const doc = target.ownerDocument;
    const row = doc.createElement("div"), title = doc.createElement("dt"), detail = doc.createElement("dd");
    title.textContent = label;
    const display = key === "quality" ? QUALITY_LABELS[value] || value
      : key === "lightingPreset" && typeof value === "object" ? [value.name || value.presetName, JSON.stringify(value, null, 2)].filter(Boolean).join("\n")
      : value;
    detail.textContent = textParam(display);
    row.append(title, detail);
    return [row];
  });
  target.replaceChildren(...rows);
}

function remember(jobId) {
  state.jobId = jobId;
  if (!jobId) state.revealJobId = null;
  try {
    if (jobId) sessionStorage.setItem(SESSION, jobId);
    else sessionStorage.removeItem(SESSION);
  } catch { /* 私密窗口仍可在当前页面跟随任务。 */ }
}

function resetSourceResult(sourceRender = null) {
  clearTimeout(state.pollTimer);
  state.sourceRender = sourceRender;
  state.submitted = state.reuseJob = state.restoredDirections = null;
  state.waitingForCheck = false;
  remember(null);
  alertAt("castJobError");
  showToast("");
}

function updateUpload(upload) {
  const { image, thumb, button, remove } = upload;
  const isSource = upload === sourceUpload;
  thumb.hidden = !image;
  if (image) thumb.src = image.dataUrl;
  else thumb.removeAttribute("src");
  button.querySelector("svg").toggleAttribute("hidden", Boolean(image));
  const label = isSource ? "添加场景图" : "添加参考图";
  button.querySelector(".reference-upload-label").textContent = image?.name || label;
  button.title = image ? `${image.name} · 点击或拖入新图替换` : "";
  remove.hidden = !image;
  if (isSource) {
    by("castSourceCount").textContent = image ? "1 / 1" : "0 / 1";
    button.setAttribute("aria-label", image ? `更换场景图，当前 ${image.name}` : "添加场景图，必填");
    by("castSourceDetails").hidden = !state.sourceRender;
    by("castSourceDetails").open = false;
    parameterRows(by("castSourceParams"), SOURCE_LABELS, state.sourceRender);
  } else {
    button.setAttribute("aria-label", image ? `更换${upload.label}，当前 ${image.name}` : `添加${upload.label}`);
  }
}

const imageCaption = image => `${image.width} × ${image.height} · ${formatBytes(image.size)} · 拖入新图可直接替换`;
const uploadLimitCaption = () => `PNG / JPEG / WebP · 单张 ${policy().maxBytesPerImage / 1024 / 1024}MB`;

function imageInputIssue(file) {
  const rules = policy();
  if (!rules.accept.includes(file.type)) return "请选择 PNG、JPEG 或 WebP 图片。";
  if (file.size > rules.maxBytesPerImage) return `图片大于 ${formatBytes(rules.maxBytesPerImage)}，请缩小文件后再试。`;
  return null;
}

function sourceRenderWithImageDetails(sourceRender, image) {
  if (!sourceRender) return null;
  const { size: _size, width: _width, height: _height, origin, ...parameters } = sourceRender;
  const { outputFormat: _outputFormat, ...originFields } = origin ?? {};
  const outputFormat = inlineResultFormat(image?.dataUrl);
  if (outputFormat) originFields.outputFormat = outputFormat;
  if (Object.keys(originFields).length) parameters.origin = originFields;
  const { width, height } = image || {};
  if (!(width > 0 && height > 0)) return parameters;
  return { ...parameters, width, height, size: `${width}x${height}` };
}

async function acceptImage(upload, readFile, sourceRender = null) {
  if (state.running) {
    alertAt("castJobError", "合成任务进行中，请在当前任务结束后更换场景图。");
    return;
  }
  const seq = ++upload.sequence;
  state.pending.add(upload); setAlert(upload.error); render();
  try {
    const file = await readFile();
    const issue = imageInputIssue(file);
    if (issue) throw new Error(issue);
    const input = await readFileAsInput(file);
    const size = await readImageDimensions(input.dataUrl, input.name);
    const rules = policy();
    if (!size.width || !size.height || Math.max(size.width, size.height) > rules.maxDimension || size.width * size.height > rules.maxPixels) {
      throw new Error(`图片超出单边 ${rules.maxDimension}px 或 ${(rules.maxPixels / 1_000_000).toFixed(1)} 百万像素限制。`);
    }
    if (seq !== upload.sequence) return;
    upload.image = { ...input, ...size };
    const isSource = upload === sourceUpload;
    if (isSource) resetSourceResult(sourceRenderWithImageDetails(sourceRender, upload.image));
    updateUpload(upload);
    if (isSource) renderPreview();
  } catch (error) {
    if (seq === upload.sequence) setAlert(upload.error, error.message || "无法读取图片。");
  } finally {
    if (seq === upload.sequence) { state.pending.delete(upload); render(); }
  }
}

function bindUpload(upload) {
  const { file: input, button, remove } = upload;
  button.addEventListener("click", () => input.click());
  bindFileDrop({
    input, dropZone: button, isEnabled: () => !state.running,
    onFiles(files) { if (files[0]) return acceptImage(upload, () => files[0]); },
  });
  remove.addEventListener("click", () => {
    if (state.running || !upload.image) return;
    upload.sequence += 1; state.pending.delete(upload);
    upload.image = null;
    if (upload === sourceUpload) {
      state.pendingImport = null;
      button.classList.remove("dragging");
      resetSourceResult();
      renderPreview();
    }
    setAlert(upload.error);
    updateUpload(upload);
    render();
    button.focus({ preventScroll: true });
  });
}

async function renderedFile(payload) {
  const outputFormat = payload.outputFormat === "jpg" ? "jpeg" : payload.outputFormat;
  const { objectUrl, fileName } = await prepareBrowserImageDownload({ imageUrl: payload.imageUrl, modelLabel: payload.modelLabel, outputFormat });
  try {
    const blob = await fetch(objectUrl).then(response => response.blob());
    return new File([blob], fileName, { type: blob.type.split(";")[0] });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function importScene() {
  if (state.running || !state.pendingImport) return;
  const payload = state.pendingImport;
  state.pendingImport = null;
  void acceptImage(sourceUpload, () => renderedFile(payload), payload.sourceRender);
}

function castCounts() {
  return [Number(by("castPeopleCount").value), by("castAddPet").checked ? 1 : 0];
}

function activeRoles([people, pet]) {
  return [...personRoles.slice(0, people), ...(pet ? [petRole] : [])];
}

function uploadCapacityIssue(roles) {
  const references = roles.filter(role => role.upload.image);
  if (state.config && references.some(role => !state.config.referenceRoles?.includes(role.type))) {
    return "当前服务未更新到人物、宠物独立参考图，请重启工作台后刷新配置。";
  }
  if (state.config && !state.config.supportsIndexedReferences && references.some(role => role.type === "person" && role.index > 0)) {
    return "第 2 位及后续人物的参考图需要新版工作台服务，请重启后刷新配置。";
  }
  const total = references.reduce((bytes, role) => bytes + role.upload.image.size, sourceUpload.image?.size || 0);
  const maxTotal = policy().maxTotalBytes;
  return total > maxTotal ? `场景图与在用参考图共 ${formatBytes(total)}，请将总大小缩至 ${formatBytes(maxTotal)} 以内。` : "";
}

function updateCastControls([people, pet]) {
  by("castEmptyRoles").hidden = people + pet > 0;
  by("castAddPet").disabled = state.running;
  by("castPeople").hidden = people === 0;
  by("castPets").hidden = pet === 0;
  for (const role of allRoles) {
    role.section.hidden = role.type === "person" ? role.index >= people : pet === 0;
    role.settings.hidden = Boolean(role.upload.image);
    for (const control of role.controls) control.disabled = state.running || role.section.hidden || role.settings.hidden;
  }
}

function currentCast(roles) {
  const cast = { people: [], pets: [], interaction: state.restoredDirections?.interaction ?? "auto" };
  for (const role of roles) {
    const traits = role.upload.image ? {} : { ...role.restoredTraits, ...Object.fromEntries(
      role.controls.filter(control => control.value).map(control => [control.dataset.trait, control.value]),
    ) };
    cast[role.type === "person" ? "people" : "pets"].push(traits);
  }
  return cast;
}

function applyModels({ resolution, ratio, quality, imageCount } = {}) {
  const models = selectedModels();
  const options = sceneCastOutputOptions(models, { currentResolution: resolution ?? by("castResolution").value,
    currentRatio: ratio ?? by("castRatio").value, currentQuality: quality ?? by("castQuality").value });
  fillSelect(by("castResolution"), options.resolutionOptions, options.resolution);
  fillSelect(by("castRatio"), options.ratioOptions, options.ratio);
  by("castQualityField").hidden = !options.qualityModelCount;
  by("castQualityLabel").textContent = options.qualityModelCount && options.qualityModelCount < models.length ? "质量档（仅 GPT）" : "质量档";
  if (options.qualityModelCount) {
    fillSelect(by("castQuality"), options.qualityOptions, options.quality);
  }
  const counts = state.config?.imageCounts || [];
  const requestedCount = imageCount ?? outputCount();
  by("castCountField").hidden = !counts.length;
  fillSelect(by("castImageCount"), counts.map(value => ({ value: String(value), label: `${value} 张` })),
    String(counts.includes(requestedCount) ? requestedCount : 1));
  render();
}

async function loadConfig() {
  if (state.configLoading) return;
  state.configLoading = true; alertAt("castConfigError"); render();
  try {
    const config = await api(`${API}/config`);
    state.config = config;
    const models = config.models || [];
    const defaultModel = models.find(model => model.key === config.defaultModelKey && model.available) || models.find(model => model.available);
    state.modelKeys = state.modelKeys.filter(key => models.some(model => model.key === key));
    if (!state.modelKeys.length && defaultModel) state.modelKeys = [defaultModel.key];
    modelPicker.render(models, state.modelKeys);
    applyModels(state.pendingOutput ?? undefined);
    state.pendingOutput = null;
    if (!config.available) alertAt("castConfigError", config.reason || "当前没有可用的合成模型，请检查模型连接。");
    if (Number.isInteger(config.maxDescriptionLength)) {
      by("castRequirements").maxLength = config.maxDescriptionLength;
    }
  } catch {
    state.config = null;
    alertAt("castConfigError", "合成配置读取失败，请检查工作台连接后刷新配置。");
  } finally {
    state.configLoading = false; render();
  }
}

function imageUrl(value) {
  if (typeof value !== "string") return null;
  if (/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) return value;
  try {
    const url = new URL(value, window.location.href);
    return url.origin === window.location.origin && ["http:", "https:"].includes(url.protocol) && !url.pathname.startsWith("//")
      ? `${url.pathname}${url.search}` : null;
  } catch { return null; }
}

// --- 场景预览与共享结果卡 ---
function renderPreview({ keepResults = false } = {}) {
  const preview = by("castPreview");
  const image = sourceUpload.image;
  preview.hidden = !image;
  if (image) preview.src = image.dataUrl;
  else preview.removeAttribute("src");
  if (!keepResults) gallery.showEmpty();
}

function roleParameters(entries, label, fields) {
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry, index) => {
    const values = Object.entries(fields).flatMap(([key, name]) => typeof entry?.[key] === "string" && entry[key]
      ? [`${name}：${entry[key]}`] : []);
    return values.length ? [[label === "人物" || entries.length > 1 ? `${label} ${index + 1}` : label, values.join(" · ")]] : [];
  });
}

function castReceiptParameters(request, metadata) {
  const { cast, position, action: direction, requirements, imageCount } = request;
  const refs = Array.isArray(metadata.referenceImages) ? metadata.referenceImages : [];
  const referenceLabel = ({ role, subjectIndex }) => role === "person" && subjectIndex ? `人物 ${subjectIndex}` : REFERENCE_LABELS[role];
  const roles = request.referenceSubjects || (request.referenceSubject ? [request.referenceSubject] : []);
  const refRoles = (refs.length ? refs.map(referenceLabel) : roles.map(role => REFERENCE_LABELS[role])).filter(Boolean).join("、");
  const refFiles = refs.map(ref => [referenceLabel(ref), ref.fileName,
    ref.width > 0 && ref.height > 0 ? `${ref.width} × ${ref.height}` : null].filter(Boolean).join(" · ")).filter(Boolean).join("\n");
  const { sourceFileName, sourceWidth, sourceHeight } = metadata;
  const sourceSize = sourceWidth > 0 && sourceHeight > 0 ? `${sourceWidth} × ${sourceHeight}` : undefined;
  const interaction = { auto: "自动", yes: "互动", no: "不互动" }[cast?.interaction];
  return [["场景图", sourceFileName], ["原图尺寸", sourceSize], ["人数", Array.isArray(cast?.people) ? cast.people.length : undefined],
    ["宠物数", Array.isArray(cast?.pets) ? cast.pets.length : undefined], ...roleParameters(cast?.people, "人物", PERSON_TRAITS),
    ...roleParameters(cast?.pets, "宠物", PET_TRAITS), ["互动", interaction], ["参考图用途", refRoles], ["参考图文件", refFiles],
    ["位置", position], ["动作与要求", direction], ["补充要求", requirements], ["每模型生成张数", imageCount]];
}

function resultOutcomes(result) {
  const resultGroupCount = result?.imageCount;
  const outputs = Array.isArray(result?.outputs) ? result.outputs : [
    { status: "success", modelKey: result?.request?.modelKey, model: result?.request?.model, result },
  ];
  return outputs.map(output => {
    const configured = state.config?.models?.find(model => model.key === output.modelKey);
    const modelLabel = output.modelLabel || configured?.label || output.model || "合成结果";
    const item = { key: output.modelKey, label: output.index ? `${modelLabel} · 第 ${output.index} 张` : modelLabel };
    if (output.status === "failed") return { status: "rejected", item, reason: { message: output.error } };
    const result = output.result;
    const url = imageUrl(result?.images?.[0]?.url);
    if (!url) return { status: "rejected", item, reason: { message: "未取得可展示的合成图。" } };
    const request = { syncMode: "local-only", ...result.request,
      ...(resultGroupCount > 1 ? { imageCount: resultGroupCount } : {}) };
    const metadata = result.upstream?.metadata || {};
    return { status: "fulfilled", item, value: { ...result, request, images: [{ ...result.images[0], url }],
      receiptParameters: castReceiptParameters(request, metadata) } };
  });
}

function imageFromComparison(comparison, metadata) {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(comparison?.dataUrl || "");
  if (!match) return null;
  const [, type, encoded] = match;
  const size = encoded.length * 3 / 4 - (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0);
  return { dataUrl: comparison.dataUrl, type, size, name: metadata?.sourceFileName || `场景图.${type.split("/")[1]}`,
    width: metadata?.sourceWidth, height: metadata?.sourceHeight };
}

function reusableSettings({ outcome, featureMode, jobId }) {
  const saved = state.reuseJob;
  if (featureMode !== "sceneCast" || outcome?.status !== "fulfilled" || !saved?.sourceImage || saved.jobId !== jobId) return null;
  const { request, upstream } = outcome.value;
  const metadata = upstream?.metadata;
  const needsReferences = request.referenceSubject || request.referenceSubjects?.length || metadata?.referenceImages?.length
    || metadata?.referenceImageCount > 1 || metadata?.referenceSha256;
  if (needsReferences && !saved.submitted) return null;
  const { submitted } = saved;
  const roleDefaults = request.subject === "mixed" ? { people: [{}], pets: [{}] }
    : request.subject === "person" ? { people: [{}] } : request.subject === "pet" ? { pets: [{}] } : null;
  const cast = request.cast || submitted?.input.cast || roleDefaults;
  const people = cast?.people || [], pets = cast?.pets || [];
  const modelKey = request.modelKey || outcome.item.key || submitted?.input.modelKey
    || state.config?.models?.find(model => model.id === request.model)?.key;
  if (!modelKey || !people.length && !pets.length || people.length > personRoles.length || pets.length > 1) return null;
  return { saved, request, modelKey, cast, people, pets };
}

function restoreUpload(upload, image) {
  upload.sequence += 1;
  state.pending.delete(upload);
  upload.image = image ?? null;
  setAlert(upload.error);
  updateUpload(upload);
}

function reuseResultSettings(context) {
  const draft = reusableSettings(context);
  if (!draft || state.running) return;
  const { saved, request, modelKey, cast, people, pets } = draft;
  const input = saved.submitted?.input;
  state.pendingImport = null;
  state.sourceRender = sourceRenderWithImageDetails(request.sourceRender ?? input?.sourceRender, saved.sourceImage);
  state.restoredDirections = { interaction: cast.interaction, position: request.position, action: request.action };
  restoreUpload(sourceUpload, saved.sourceImage);
  by("castPeopleCount").value = String(people.length);
  by("castAddPet").checked = pets.length > 0;
  for (const [index, role] of allRoles.entries()) {
    const traits = (role.type === "person" ? people[role.index] : pets[0]) || {};
    const visibleTraits = role.controls.map(select => select.dataset.trait);
    role.restoredTraits = Object.fromEntries(Object.entries(traits).filter(([key]) => !visibleTraits.includes(key)));
    for (const select of role.controls) fillRoleTrait(select, traits[select.dataset.trait]);
    restoreUpload(role.upload, saved.submitted?.references[index]);
  }
  by("castRequirements").value = request.requirements ?? input?.requirements ?? "";
  state.modelKeys = [modelKey];
  const output = { resolution: request.resolution ?? input?.resolution, ratio: request.ratio ?? input?.ratio,
    quality: request.quality ?? input?.quality, imageCount: request.imageCount ?? input?.imageCount ?? 1 };
  if (state.config) {
    modelPicker.render(state.config.models || [], state.modelKeys);
    applyModels(output);
  } else state.pendingOutput = output;
  alertAt("castJobError");
  showToast("已带回本次素材和参数，可继续调整后生成。");
  renderPreview({ keepResults: true });
  render();
  by("castRequirements").focus({ preventScroll: true });
}

function modelSelectionIssue(models, total) {
  if (!state.config || !models.length) return "";
  if (models.some(model => !model.available)) return "所选模型包含当前 OneAPI Key 无权限的型号，请调整选择。";
  if (models.length > 1 && !state.config.supportsMultipleModels) return "对比多个模型需要新版工作台服务，请重启后刷新配置。";
  if (total > state.config.maxImages) return `一次最多生成 ${state.config.maxImages} 张，请调整模型或每模型张数。`;
  if (!by("castResolution").value) return "所选模型没有共同的分辨率，请调整选择。";
  if (!by("castQualityField").hidden && !by("castQuality").value) return "所选 GPT 模型没有共同的质量档，请调整选择。";
  return "";
}

function render() {
  const busy = state.running, loading = state.configLoading, models = selectedModels(), counts = castCounts();
  readNotice({ reading: state.pending.has(sourceUpload), sourceCount: sourceUpload.image ? 1 : 0, sourceLabel: "场景图", centered: !sourceUpload.image && !state.jobId });
  by("castEmpty").hidden = Boolean(sourceUpload.image) || state.pending.has(sourceUpload);
  const roles = activeRoles(counts);
  const limitCaption = uploadLimitCaption();
  for (const upload of allUploads) {
    upload.button.disabled = busy;
    upload.remove.disabled = busy;
    const caption = !upload.image ? limitCaption : upload === sourceUpload ? "点击或拖入更换" : imageCaption(upload.image);
    if (upload.hint.textContent !== caption) upload.hint.textContent = caption;
  }
  by("castPeopleCount").disabled = busy;
  by("castRequirements").disabled = busy;
  modelPicker.setDisabled(busy || loading || !state.config?.models?.length);
  for (const id of ["castRatio", "castResolution", "castQuality", "castImageCount"]) {
    const control = by(id);
    control.disabled = busy || loading || !models.length || !control.options.length
      || (id === "castQuality" && by("castQualityField").hidden);
  }
  setRefreshButtonBusy(by("castRefresh"), loading, { unavailable: busy });
  const count = outputCount(), total = count * models.length;
  const totalLabel = models.length > 1 ? `${models.length} 个模型 × ${count} 张，共 ${total} 张` : total > 1 ? `共 ${total} 张` : "";
  alertAt("castImageTotal", by("castCountField").hidden ? "" : totalLabel);
  const modelIssue = modelSelectionIssue(models, total);
  alertAt("castModelError", modelIssue);
  const enabled = Boolean(state.config?.available && models.length && !modelIssue && sourceUpload.image && roles.length);
  const capacityIssue = uploadCapacityIssue(roles);
  alertAt("castCapacityError", capacityIssue);
  const readingImage = state.pending.has(sourceUpload) || roles.some(role => state.pending.has(role.upload));
  const blocked = !enabled || Boolean(capacityIssue) || readingImage || loading;
  generateAction.update({ state: busy ? "running" : blocked ? "blocked" : "ready", text: busy ? "RUNNING…" : "START",
    accessibleName: busy ? "生成中" : "开始生成合成图" });
  generationActions.classList.toggle("is-busy", busy);
  by("castResume").hidden = !state.waitingForCheck;
  by("castResume").disabled = state.checking;
  if (busy) gallery.showLoading(by("castProgressText").textContent || "正在合成…",
    taskFeedback({ status: state.waitingForCheck ? "unconfirmed" : "running" }));
  const showProgress = busy && !state.waitingForCheck;
  by("castProgressText").classList.toggle("generation-feedback-text", showProgress);
  by("castProgressPlaceholder").hidden = !showProgress;
  updateCastControls(counts);
}

function acceptJob(job) {
  confirmTaskSnapshot(job, state.jobId);
  clearTimeout(state.pollTimer);
  state.waitingForCheck = false; state.running = job.status === "running";
  const shouldReveal = job.jobId === state.revealJobId;
  if (!state.running && shouldReveal) state.revealJobId = null;
  const message = job.message || "正在合成…";
  const progressText = by("castProgressText");
  if (progressText.textContent !== message) progressText.textContent = message;
  alertAt("castJobError");
  if (state.running) state.pollTimer = setTimeout(checkJob, 1200);
  else if (job.status === "success") {
    const outcomes = resultOutcomes(job.result);
    const completed = outcomes.find(outcome => outcome.status === "fulfilled")?.value;
    const metadata = completed?.upstream?.metadata;
    const original = job.result?.comparisonImage;
    const comparisonImage = imageUrl(original?.dataUrl) ? original : sourceUpload.image;
    const restoredImage = imageFromComparison(comparisonImage, metadata);
    if (!sourceUpload.image) {
      state.sourceRender = sourceRenderWithImageDetails(completed?.request?.sourceRender, restoredImage ?? { width: metadata?.sourceWidth, height: metadata?.sourceHeight });
      updateUpload(sourceUpload);
    }
    const submitted = state.submitted?.jobId === job.jobId ? state.submitted : null;
    state.reuseJob = { jobId: job.jobId, submitted, sourceImage: submitted?.sourceImage ?? restoredImage };
    gallery.showResults(outcomes, { comparisonImage, featureMode: "sceneCast", jobId: job.jobId, reveal: shouldReveal });
  } else {
    state.submitted = state.reuseJob = null;
    gallery.showError(job.error || "合成未完成。", { feedback: taskFeedback({ status: "failed" }) });
  }
  render();
}

async function checkJob() {
  if (!state.jobId || state.checking) return;
  const jobId = state.jobId;
  state.checking = true; render();
  try {
    const { job } = await api(`${API}/jobs/${encodeURIComponent(jobId)}`);
    if (jobId === state.jobId) acceptJob(job);
  } catch (error) {
    if (jobId !== state.jobId) return;
    clearTimeout(state.pollTimer);
    if (error.statusCode === 404) {
      state.running = false; state.waitingForCheck = false; remember(null);
      renderPreview();
      alertAt("castJobError", "任务不存在或已过期，请检查设置后重新发起。");
    } else {
      state.waitingForCheck = true;
      const feedback = taskFeedback({ status: "unconfirmed" });
      const message = `${feedback.title} · ${error.message}。点击“${feedback.actionLabel}”继续查询。`;
      by("castProgressText").textContent = message;
      alertAt("castJobError");
    }
  } finally { state.checking = false; render(); importScene(); }
}

const descriptor = image => ({ name: image.name, dataUrl: image.dataUrl });

function referencePayload([personCount, pet]) {
  const people = personRoles.slice(0, personCount).map(({ upload }) => upload.image ? descriptor(upload.image) : null);
  const last = people.findLastIndex(Boolean);
  const result = {};
  if (last >= 0) {
    if (state.config.supportsIndexedReferences) result.people = people.slice(0, last + 1);
    else result.person = people[0];
  }
  if (pet && petRole.upload.image) result.pet = descriptor(petRole.upload.image);
  return result;
}

async function generate() {
  if (by("castGenerate").disabled) return;
  const counts = castCounts(), roles = activeRoles(counts), cast = currentCast(roles), jobId = `scene-cast-${crypto.randomUUID()}`;
  const referenceImages = referencePayload(counts);
  const requirements = by("castRequirements").value.trim();
  const imageCount = outputCount();
  const body = {
    jobId, sourceImage: descriptor(sourceUpload.image), cast,
    ...(requirements ? { requirements } : {}),
    ...(state.restoredDirections?.position ? { position: state.restoredDirections.position } : {}),
    ...(state.restoredDirections?.action ? { action: state.restoredDirections.action } : {}),
    ...(state.modelKeys.length > 1 ? { modelKeys: state.modelKeys } : { modelKey: state.modelKeys[0] }),
    ...(imageCount > 1 ? { imageCount } : {}),
    resolution: by("castResolution").value, ratio: by("castRatio").value,
    ...(!by("castQualityField").hidden ? { quality: by("castQuality").value } : {}),
    ...(Object.keys(referenceImages).length ? { referenceImages } : {}),
    ...(state.sourceRender ? { sourceRender: state.sourceRender } : {}),
  };
  state.submitted = { jobId, input: body, sourceImage: sourceUpload.image,
    references: allRoles.map(role => roles.includes(role) ? role.upload.image : null) };
  state.reuseJob = null;
  remember(jobId); state.revealJobId = jobId; state.running = true;
  alertAt("castJobError"); showToast("");
  by("castProgressText").textContent = "正在提交合成任务…"; render();
  try {
    const { job } = await api(`${API}/jobs`, { method: "POST", body: JSON.stringify(body) });
    acceptJob(job);
  } catch (error) {
    if (error.statusCode >= 400 && error.statusCode < 500) {
      state.running = false; state.waitingForCheck = false; remember(null);
      renderPreview(); alertAt("castJobError", error.message); render();
    } else {
      by("castProgressText").textContent = "正在检查已提交的任务…";
      await checkJob();
    }
  } finally { importScene(); }
}

for (const upload of allUploads) {
  bindUpload(upload);
  updateUpload(upload);
}
by("castRequirements").addEventListener("keydown", event => {
  if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.isComposing) return;
  event.preventDefault();
  void generateAction.activate(event);
});
for (const id of ["castPeopleCount", "castAddPet"]) by(id).addEventListener("change", render);
by("castRefresh").addEventListener("click", () => void loadConfig());
by("castResolution").addEventListener("change", () => applyModels());
by("castImageCount").addEventListener("change", render);
by("castResume").addEventListener("click", () => void checkJob());
window.addEventListener("message", event => {
  if (event.origin !== window.location.origin || event.source !== window.parent || event.data?.type !== SCENE_CAST_IMPORT) return;
  const payload = event.data.payload;
  if (!payload?.imageUrl || !payload.sourceRender) return;
  state.pendingImport = payload;
  if (state.running) alertAt("castSourceError", "当前合成结束后将带入新场景图。");
  importScene();
});

render();
renderPreview();
void loadConfig();
try {
  const jobId = sessionStorage.getItem(SESSION);
  if (jobId) { state.jobId = jobId; state.running = true; by("castProgressText").textContent = "正在检查现有任务…"; void checkJob(); }
} catch { /* 当前页面仍可生成与查询。 */ }
