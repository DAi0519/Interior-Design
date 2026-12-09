/**
 * [INPUT]: 依赖旧房/空房模式判定、模型能力、二次编辑/打光/多角度原图策略、共享上传提示、下拉填充及各设计场景的 Agent 状态
 * [OUTPUT]: 提供启动目录、模型能力、出图规格草稿、设计 Agent、上传要求和右侧空闲、图内读图及备用角落反馈
 * [POS]: public 的生图配置展示层，由 app.js 在状态变化后调用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { isEmptyRoomDesign } from "./room-renovation.js";
import { MULTI_ANGLE_IMAGE_POLICY } from "./image-multi-angle-geometry.js";
import { MASK_FILL_IMAGE_POLICY } from "./image-mask-fill-geometry.js";
import { RELIGHT_IMAGE_POLICY } from "./image-relight-geometry.js";
import { QUALITY_LABELS, referenceCapability } from "./model-capabilities.js";
import { referenceUploadHint } from "./reference-upload.js";
import { bindWorkspaceIdle, bindWorkspaceReadNotice } from "./design-system/workspace-idle.js";
import { fillSelect } from "./workbench-utils.js";

export function bindWorkbenchIdle({ elements, state, selectedModel, referenceImages, isReading, imageTool, analysisReferenceCount }) {
  const { referenceInput } = elements;
  const document = referenceInput.ownerDocument;
  const idle = document.querySelector("#emptyState");
  const render = bindWorkspaceIdle(idle, {
    onUpload: () => referenceInput.click(),
    readNotice: bindWorkspaceReadNotice(idle.closest(".result-panel")),
    previewReadNotice: bindWorkspaceReadNotice(idle.querySelector(".workspace-idle-preview")),
  });
  return () => {
    const { featureMode, referencePolicy } = state;
    const references = referenceImages();
    const capability = referenceCapability({ featureMode, model: selectedModel(), policy: referencePolicy,
      analysisReferenceCount: analysisReferenceCount() });
    const original = references[0];
    const reading = isReading();
    render({
      requiredSources: imageTool(featureMode) ? 1 : capability.requiredCount,
      sourceCount: references.length,
      reading,
      sourceLabel: capability.requiredCount > 1 ? capability.title : "原图",
      source: original ? { src: original.dataUrl, alt: original.name } : null,
      canUpload: Boolean(referencePolicy) && !referenceInput.disabled,
    });
  };
}

export function bindFeatureDrafts({ elements, state }) {
  const count = elements.generationCountField.querySelector("select");
  const defaults = { modelKeys: [...state.modelKeys], ratioMode: state.ratioMode,
    promptAgentModelKey: state.promptAgentModelKey, ratio: "", resolution: "", quality: "", count: "1" };
  const analysisDefaults = { ...defaults, modelKeys: ["gptImage26Sunburst"] };
  const drafts = new Map();

  return function switchDraft(mode) {
    if (mode === state.featureMode) return null;
    drafts.set(state.featureMode, { modelKeys: [...state.modelKeys], ratioMode: state.ratioMode,
      promptAgentModelKey: state.promptAgentModelKey, ratio: elements.ratioSelect.value,
      resolution: elements.resolutionSelect.value, quality: elements.qualitySelect.value, count: count.value });
    const draft = drafts.get(mode) ?? (mode === "analysisDiagram" ? analysisDefaults : defaults);
    state.featureMode = mode;
    state.ratioMode = draft.ratioMode;
    state.promptAgentModelKey = draft.promptAgentModelKey;
    return draft;
  };
}

export function loadWorkbenchStartup({ api, loadConnection, configureRelight }) {
  return Promise.all([
    api("/api/catalog"),
    loadConnection(),
    api("/api/image-upscale/config"),
    api("/api/image-outpaint/config"),
    api("/api/image-multi-angle/config"),
    api("/api/image-mask-fill/config").catch(() => ({ available: false, reason: "二次编辑配置读取失败，请重新启动本机工作台", modes: [] })),
    api("/api/image-relight/config").catch(() => ({ available: false, reason: "打光配置读取失败，请重新启动本机工作台" }))
      .then(config => { configureRelight(config); return config; }),
  ]);
}

export function renderConnectionAvailability(elements, connected, models) {
  const workflowCount = models.filter(model => model.provider === "comfyui").length;
  elements.modelAvailability.textContent = connected
    ? "检查模型中"
    : workflowCount > 0
      ? `${workflowCount} 个工作流已配置`
      : "等待连接";
  elements.promptAgentAvailability.textContent = connected ? "检查模型中" : "等待连接";
  elements.modelAvailability.classList.toggle("ready", connected || workflowCount > 0);
  elements.promptAgentAvailability.classList.toggle("ready", connected);
}

export function renderModelParameterNote(note, { modelKeys, catalog }, primary) {
  const count = modelKeys.length;
  const unavailable = !count && catalog.length > 0;
  const showParameterSource = count > 1 && Boolean(primary?.label);
  note.hidden = !unavailable && !showParameterSource;
  note.classList.toggle("error", unavailable);
  note.textContent = unavailable ? "当前默认模型不可用，请检查 API 权限或手动选择。"
    : showParameterSource ? `已选 ${count} 个模型。当前显示 ${primary.label} 的参数。` : "";
}

export function designPromptConfiguration(state) {
  if (state.featureMode === "roomRenovation") return state.roomRenovationConfig || {
    promptAgent: { defaultVersion: null, versions: [] },
    smartDefault: { available: false, reason: "旧房提示词未配置", version: null },
  };
  return ({ emptyRoom: state.emptyRoomConfig, styleTransfer: state.styleTransferConfig })[state.featureMode]
    || { promptAgent: state.fusionPromptConfig, smartDefault: state.smartDefaultConfig };
}

export function platformStyleAvailability(featureMode, referenceCount) {
  const label = ({ emptyRoom: "空房设计", roomRenovation: "旧房改造", styleTransfer: "风格转换" })[featureMode];
  const available = !label || referenceCount === 0;
  return { available, reason: available ? "" : ["styleTransfer", "emptyRoom"].includes(featureMode)
    ? "已上传风格参考图，当前使用参考图风格" : `已上传风格参考图，${label}固定使用智能默认` };
}

export function designSourceValidation(featureMode, referenceCount) {
  const subject = ({ roomRenovation: ["旧房改造", "旧房照片"], emptyRoom: ["空房设计", "空房图"], styleTransfer: ["风格转换", "空间图"],
    whiteModel: ["白模渲染", "白模图"] })[featureMode];
  return subject && referenceCount !== 1 ? `${subject[0]}需要且只允许 1 张${subject[1]}` : null;
}

export function renderPromptAgentContext(elements, state, renderMode) {
  const prefix = ({ roomRenovation: "旧房", emptyRoom: "空房", styleTransfer: "风格转换" })[state.featureMode] || "";
  const smartDefault = renderMode === "smart-default";
  const reference = renderMode === "style-reference" || state.featureMode === "emptyRoom" && smartDefault;
  const referenceLabel = `${prefix}参考图 Agent`;
  const implicitVersion = smartDefault || reference;
  elements.promptAgentTitle.textContent = reference ? referenceLabel : smartDefault
    ? `${prefix}智能默认 Agent` : prefix ? `${prefix}风格融合 Agent` : "场景融合 Agent";
  for (const field of [elements.promptAgentVersionAvailability, elements.promptAgentVersionField,
    elements.promptAgentVersionLabel]) field.classList.toggle("hidden", implicitVersion);
  elements.promptAgentModelLabelCopy.textContent = implicitVersion ? "Agent 基模" : "融合基模";
  elements.promptAgentModelSelect.setAttribute("aria-label", reference ? `${referenceLabel} 基模` : smartDefault
    ? `${prefix}智能默认 Agent 基模` : prefix ? `${prefix}风格融合基模` : "融合基模");
  renderPromptAgentModels(elements, state);
}

export function renderPromptAgentModels(elements, state) {
  const options = state.promptAgentCatalog.map((model) => {
    const live = state.availablePromptAgents.get(model.id);
    const selectable = live ? live.selectable : model.imageInput;
    const reason = live?.reason || (!model.imageInput ? "不支持图片输入" : null);
    const option = document.createElement("option");
    option.value = model.key;
    option.disabled = !selectable;
    option.selected = model.key === state.promptAgentModelKey;
    option.textContent = `${model.shortLabel}${reason ? ` · ${reason}` : ""}`;
    return option;
  });
  elements.promptAgentModelSelect.replaceChildren(...options);
  const selected = state.promptAgentCatalog.find(
    (model) => model.key === state.promptAgentModelKey);
  elements.promptAgentNote.textContent = state.featureMode === "styleTransfer"
    ? [selected?.note, "保留空间结构、家具布局与原视角，按目标风格转换材质、色彩与软装。"].filter(Boolean).join("；")
    : state.featureMode === "roomRenovation"
    ? [selected?.note, "只参考旧房空间结构与原视角，重新设计家具和软装；使用独立旧房提示词。"].filter(Boolean).join("；")
    : isEmptyRoomDesign(state.featureMode)
    ? selected?.note
      ? `${selected.note}；用于理解空房并生成完整设计提示词。`
      : "用于理解空房并生成完整设计提示词。"
    : selected?.note || "用于理解白模并整合最终提示词。";
}

export function updateReferenceRequirements(elements, { featureMode, model, policy, analysisReferenceCount }) {
  const hint = elements.referenceDropZone?.querySelector?.("#referenceFileHint");
  const imageTool = ["imageUpscale", "imageOutpaint", "imageMultiAngle", "imageMaskFill", "imageRelight"].includes(featureMode);
  const capability = referenceCapability({ featureMode, model, policy, analysisReferenceCount });
  const multiAngleLimit = MULTI_ANGLE_IMAGE_POLICY.maxInputBytes;
  const uploadPolicies = {
    imageMultiAngle: { ...policy, maxBytesPerImage: multiAngleLimit, maxTotalBytes: multiAngleLimit },
    imageMaskFill: MASK_FILL_IMAGE_POLICY,
    imageRelight: RELIGHT_IMAGE_POLICY,
  };
  if (hint) hint.textContent = referenceUploadHint(uploadPolicies[featureMode] ?? policy,
    imageTool || !capability.multiple || capability.limit === 1);
  if (imageTool) {
    const subject = featureMode === "imageRelight" ? "打光原图" : featureMode === "imageMaskFill" ? "待编辑原图" : featureMode === "imageMultiAngle" ? "多角度原图" : featureMode === "imageOutpaint" ? "待扩图图片" : "待超分图片";
    elements.referenceTitleCopy.textContent = subject;
    elements.referenceOptional.textContent = "必填 · 1张";
    elements.referenceDropLabel.textContent = `添加或拖入${subject}`;
    elements.referenceInput.multiple = false;
    elements.referenceInput.ariaLabel = `添加${subject}`;
    return;
  }
  elements.referenceTitleCopy.textContent = capability.title;
  elements.referenceOptional.textContent = capability.optionalLabel;
  elements.referenceDropLabel.textContent = capability.dropLabel;
  elements.referenceInput.multiple = capability.multiple;
  elements.referenceInput.ariaLabel = capability.ariaLabel;
}

export function renderQualityControl(elements, model, preferred = elements.qualitySelect.value) {
  if (model.qualityOptions.length > 0) {
    elements.qualityField.classList.remove("hidden");
    fillSelect(
      elements.qualitySelect,
      model.qualityOptions.map((value) => ({ value, label: QUALITY_LABELS[value] || value })),
      model.qualityOptions.includes(preferred) ? preferred : model.defaultQuality || "auto",
    );
  } else {
    elements.qualityField.classList.add("hidden");
    elements.qualitySelect.replaceChildren();
  }
}
