/**
 * [INPUT]: 依赖设计系统分区、字段和按钮，依赖共享环境效果、Beta 表单索引、功能目录、出图控制器和逐样本二次编辑、草稿、样本库和任务监控
 * [OUTPUT]: 分开加载任务目录、样本、连接和配置，按任务恢复草稿并保留运行校验
 * [POS]: public 的批量跑图配置与任务监控编排器，把跨图像功能复用、按目标功能校验的样本资产交给 beta-sample-library，并把生成/同步/连接异常交给 beta-results；飞书保持结果真源
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createBetaHousePlanConfiguration } from "./beta-house-plan.js?v=5";
import { createBetaFloorPlanCameraConfiguration } from "./beta-floor-plan-camera.js?v=16";
import { isLightingReference } from "./refined-flux-reference.js";
import { beautificationItemsForSelection, beautificationSettingsForSelection, generationItemsForSelection, panoramaItemsForSelection, panoramaLightingRequestSelection } from "./generation-task-request.js";
import { QUALITY_LABELS, generationFeatureUnavailableReason } from "./model-capabilities.js";
import "./custom-select.js?v=13";
import { DEFAULT_BETA_MODEL_KEY, readBetaPageState, readBetaTaskDraft } from "./beta-page-state.js?v=19";
import { createBetaConfigurationPersistence } from "./beta-configuration.js?v=20";
import { BETA_FEATURE_COPY as FEATURE_COPY, assertBetaImageSource, betaFeatureUnavailableReason, betaModelSelectable, betaPostUpscaleUnavailableReason, betaSizeOptions } from "./beta-model-rules.js?v=14";
import { readBetaElements } from "./beta-elements.js?v=5";
import { mountBetaTaskDirectory } from "./beta-task-directory.js";
import { bindBetaLayout, mountBetaOutputParameters } from "./beta-layout.js?v=11";
import { bindBetaConnection, renderBetaPromptAgentModels } from "./beta-connection.js?v=4";
import { createBetaStartup } from "./beta-startup.js";
import { bindFluxNegativePrompt } from "./flux-negative-prompt.js";
import { isEmptyRoomDesign } from "./room-renovation.js";
import { createBetaOutpaintConfiguration } from "./beta-outpaint.js?v=4";
import { createBetaMultiAngleConfiguration } from "./beta-multi-angle.js";
import { createBetaMaskFillConfiguration } from "./beta-mask-fill.js?v=10";
import { createBetaSceneCastConfiguration } from "./beta-scene-cast.js";
import { createBetaFurnitureShowcaseConfiguration } from "./beta-furniture-showcase.js";
import { createBetaUpscaleConfiguration } from "./beta-upscale.js?v=5";
import { createBetaDesignConfiguration } from "./beta-design-config.js?v=2";
import { betaRefinedLightingRunSummary, createBetaRefinedRenderConfiguration } from "./beta-refined-render.js";
import { createRefinedModelSelection } from "./refined-model-controls.js";
import { bindPanoramaLightingControls } from "./panorama-lighting-controls.js";
import { bindEffectBeautificationControls } from "./effect-beautification-controls.js?v=2";
import { bindModelMultiSelect } from "./model-multi-select.js?v=7";
import { checkBetaBatchPayload, packBatchAssets } from "./beta-assets.js?v=3";
import { bindImageDrop, readBetaImage as readImage, renderBetaSingleReference } from "./beta-upload.js?v=2";
import { createBetaSampleLibrary } from "./beta-sample-library.js?v=16";
import { betaJobSummaryChanged, createBetaJobMonitor } from "./beta-job-monitor.js?v=2";
import { betaRecoveryActions, fillBetaSelect as fillSelect, renderBetaRunBar, renderBetaMonitor } from "./beta-results.js?v=7";
import { bindActionButton } from "./design-system/action-button.js";
import { mountEnvironmentEffect } from "./environment-effect.js";
import { createRefreshAction } from "./design-system/refresh-action.js";
import { effectEnhancementPromptStatus } from "./config-refresh.js";
import { createBetaRunId, formatBetaTestTime } from "./beta-run-id.js?v=3";
import { adaptGenerationInputForModel } from "./generation-batch.js";
import { api } from "./workbench-utils.js";
const restoredPageState = readBetaPageState(localStorage);
const refinedModelSelection = createRefinedModelSelection({ saved: readBetaTaskDraft(restoredPageState, "refinedModel").refinedModelSelection });
const referenceDrafts = new Map();
const environment = mountEnvironmentEffect(document.getElementById("effectFields"), { headingTag: "h3" });
mountBetaOutputParameters(document.getElementById("betaOutputSettings"));
const elements = readBetaElements(document);
const layout = bindBetaLayout();
const startup = createBetaStartup(api);
const renderTaskDirectory = mountBetaTaskDirectory(elements.featureModeList, FEATURE_COPY);
const state = {
  betaConfig: null,
  betaConfigIssue: "",
  catalog: { agentModels: [], emptyRoomTypes: [], models: [] },
  connected: false,
  modelAccessProblem: "正在检查 OneAPI 连接…",
  featureMode: null,
  taskDirectoryReady: false,
  switchingTask: false,
  freeReference: null,
  job: null,
  taskState: {},
  modelAccess: new Map(),
  modelAccessChecked: false,
  agentAccess: new Map(),
  agentAccessChecked: false,
  sampleSetIds: { ...restoredPageState.sampleSetIds },
  selectedModelKeys: [],
  styleReference: null,
  stylesConfig: null,
  stylesIssue: "",
  pendingSettingsDraft: null,
};
const jobMonitor = createBetaJobMonitor({ api, storage: sessionStorage, onChange: renderManagedJob });
const actions = {
  run: bindActionButton(elements.runButton, { label: elements.runButtonLabel }),
  check: bindActionButton(elements.monitorRefresh, { onActivate: () => void jobMonitor.check() }),
  sync: bindActionButton(elements.monitorRetrySync, { onActivate: () => void submitBatch("sync") }),
};
const negativePrompt = bindFluxNegativePrompt({ count: elements.negativePromptCount, note: elements.negativePromptNote,
  root: elements.negativePromptField, textarea: elements.negativePromptInput });
const modelSelection = bindModelMultiSelect({
  container: elements.modelOptions,
  onChange(keys) {
    state.selectedModelKeys = refinedModelSelection.chooseByUser(state.featureMode, keys);
    renderOutputControls();
    saveConfiguration();
  },
  onMessage(message) {
    elements.runHint.textContent = message;
  },
  presentOption(model) {
    const supported = betaModelSelectable(model, state.featureMode);
    const available = modelAvailable(model);
    return { label: model.label, selectable: supported && (available || state.selectedModelKeys.includes(model.key)),
      reason: !supported ? "不支持 2:1" : available ? "" : "当前 Key 不可用" };
  },
});
const effectBeautificationControls = bindEffectBeautificationControls({
  root: elements.effectBeautificationFields,
  multiple: true,
  withPromptStatus: false,
  reload: async () => (state.stylesConfig = await api("/api/config/refresh", { method: "POST" })),
  onChange() { renderFeature(); saveConfiguration(); },
});
const outpaintConfiguration = createBetaOutpaintConfiguration({
  elements,
  initialState: readBetaTaskDraft(restoredPageState, "imageOutpaint").outpaint,
  onChange() { renderRunSummary(); saveConfiguration(); },
  onMessage(message) { elements.runHint.textContent = message; },
});
const upscaleConfiguration = createBetaUpscaleConfiguration({
  elements, initialState: readBetaTaskDraft(restoredPageState, "imageUpscale").upscale,
  onChange() { renderRunSummary(); saveConfiguration(); },
  onMessage(message) { elements.runHint.textContent = message; },
});
const multiAngleConfiguration = createBetaMultiAngleConfiguration({
  elements, initialState: readBetaTaskDraft(restoredPageState, "imageMultiAngle").multiAngle,
  onChange() { renderRunSummary(); saveConfiguration(); },
  onMessage(message) { elements.runHint.textContent = message; },
});
const sampleLibrary = createBetaSampleLibrary({
  api,
  elements,
  onChange: renderRunSummary,
  onError(error, { local = false } = {}) { if (!local) reportUploadError(error); },
  onSelectionChange(featureMode, sampleSetId) {
    state.sampleSetIds[featureMode] = sampleSetId;
    saveConfiguration();
  },
  readImage,
  validateSourceImage: assertBetaImageSource,
  canSave: featureMode => !["free", "imageMultiAngle", "imageMaskFill", "sceneCast", "furnitureShowcase"].includes(featureMode) || !betaFeatureUnavailableReason(featureMode, state.betaConfig),
});
const maskFillConfiguration = createBetaMaskFillConfiguration({
  api, elements, modeSettings: layout.maskFillModeSettings, batchSettings: layout.maskFillBatchSettings, storage: localStorage, sampleLibrary, getState: () => state, onChange: renderRunSummary, showStatus });
const housePlanConfiguration = createBetaHousePlanConfiguration({ getState: () => state, sampleLibrary, fillSelect,
  onChange() { if (state.featureMode === "housePlanLayout") renderModels(); }, onError: reportUploadError });
const sceneCastConfiguration = createBetaSceneCastConfiguration({ elements, fillSelect, sourceImages: sampleLibrary.sourceImages,
  initialState: readBetaTaskDraft(restoredPageState, "sceneCast").sceneCast,
  onChange() { renderRunSummary(); saveConfiguration(); } });
const furnitureConfiguration = createBetaFurnitureShowcaseConfiguration({ api, elements, fillSelect,
  onChange() { renderRunSummary(); saveConfiguration(); },
  onMessage(message) { if (message) elements.runHint.textContent = message; },
  onRefresh() { if (state.featureMode === "furnitureShowcase") renderModels(); } });
const floorPlanCameraConfiguration = createBetaFloorPlanCameraConfiguration({ getState: () => state, getModels: selectedModels,
  sampleLibrary, fillSelect, output: elements, onChange() { if (state.featureMode === "floorPlanCamera") renderModels(); }, onPromptChange: renderRunSummary, onError: reportUploadError });
const designConfiguration = createBetaDesignConfiguration({ elements, fillSelect, getState: () => state, restoredPageState });
const refinedRenderConfiguration = createBetaRefinedRenderConfiguration({ elements, fillSelect, getState: () => state,
  getModels: selectedModels, showToast: message => { elements.runHint.textContent = message; },
  onChange() { renderOutputControls(); renderRunSummary(); saveConfiguration(); } });
const panoramaLighting = bindPanoramaLightingControls({ root: elements.panoramaFields, storage: localStorage, storageKey: "canvas-lab:panorama-lighting:beta", reload: () => api("/api/config/refresh", { method: "POST" }), onChange: renderRunSummary, showToast: message => { elements.runHint.textContent = message; } });
const configuration = createBetaConfigurationPersistence({
  currentState: () => ({
    featureMode: state.pendingSettingsDraft ? null : state.featureMode,
    sampleSetIds: state.sampleSetIds,
    selectedModelKeys: state.selectedModelKeys,
    refinedModelSelection: refinedModelSelection.snapshot(),
    multiAngle: multiAngleConfiguration.snapshot(),
    outpaint: outpaintConfiguration.snapshot(),
    sceneCast: state.featureMode === "sceneCast" ? sceneCastConfiguration.snapshot() : undefined,
    furnitureShowcase: state.featureMode === "furnitureShowcase" ? furnitureConfiguration.snapshot() : undefined,
    upscale: upscaleConfiguration.snapshot(),
    stylesReady: Boolean(state.stylesConfig),
    designControls: designConfiguration.snapshot(),
  }),
  effectBeautificationControls,
  refinedRenderConfiguration,
  elements,
  renderFeature,
  renderOutputControls,
  renderRunSummary,
  restoredPageState,
  storage: localStorage,
});
const saveConfiguration = configuration.save;
const renderPromptAgentModels = () => renderBetaPromptAgentModels({ state, elements, fillSelect, renderRunSummary });
const connection = bindBetaConnection({
  api, state, showStatus, renderSummary: renderRunSummary, refreshWorkflows,
  renderAccess(options) { renderModels(options); renderPromptAgentModels(); },
});

function effectPromptReady(key) {
  const config = state.stylesConfig?.[key];
  return key === "effectEnhancementPrompt" ? effectEnhancementPromptStatus(config || {}).ready : config?.available;
}
const refreshEnvironment = createRefreshAction(async () => {
  try {
    const { effectEnhancementPrompt } = await api("/api/config/refresh", { method: "POST" });
    state.stylesConfig = { ...state.stylesConfig, effectEnhancementPrompt };
    environment.setPromptStatus(effectEnhancementPromptStatus(effectEnhancementPrompt || {}));
    renderRunSummary();
  } catch (error) {
    const status = effectEnhancementPromptStatus(state.stylesConfig?.effectEnhancementPrompt || {});
    environment.setPromptStatus({ ...status, note: `配置刷新失败：${error.message}` });
  }
}, environment.setRefreshing);
function updateWorkflows(betaConfig) {
  state.betaConfig = betaConfig;
  outpaintConfiguration.configure(betaConfig.outpaint);
  upscaleConfiguration.configure(betaConfig.upscale);
  multiAngleConfiguration.configure(betaConfig.multiAngle);
  maskFillConfiguration.configure(betaConfig.maskFill);
  sceneCastConfiguration.configure(betaConfig.sceneCast);
  if (state.featureMode === "furnitureShowcase" && !betaFeatureUnavailableReason(state.featureMode, betaConfig)) {
    const pending = state.furnitureLoading = furnitureConfiguration.refresh();
    void pending.finally(() => {
      if (state.furnitureLoading !== pending) return;
      state.furnitureLoading = null;
      if (state.featureMode === "furnitureShowcase") { restoreTaskSettings(); renderModels(); }
    });
  }
  elements.monitorBaseLink.href = betaConfig.baseUrl;
}
function refreshWorkflows() {
  return startup.workflows((value, issue) => {
    state.betaConfigIssue = issue;
    if (value) updateWorkflows(value);
    restoreTaskSettings();
    renderModels();
    renderRunSummary();
  });
}
function taskSettingsIssue() {
  if (["whiteModel", "emptyRoom", "roomRenovation", "styleTransfer", "refinedModel"].includes(state.featureMode)) return state.stylesIssue;
  if (state.featureMode === "furnitureShowcase" && state.furnitureLoading) return "正在读取家具宣传图配置…";
  return ["sceneCast", "furnitureShowcase"].includes(state.featureMode) && !state.betaConfig ? state.betaConfigIssue : "";
}
function restoreTaskSettings() {
  const draft = state.pendingSettingsDraft;
  const issue = draft ? taskSettingsIssue() : "";
  elements.betaConfigScroll.hidden = Boolean(issue);
  Object.assign(elements.betaSettingsWait, { hidden: !issue, textContent: issue });
  if (!draft || issue) return;
  state.pendingSettingsDraft = null;
  if (state.featureMode === "furnitureShowcase") furnitureConfiguration.restore(draft.furnitureShowcase);
  configuration.restore(draft);
  saveConfiguration();
}
function selectedModels() {
  return state.selectedModelKeys
    .map((key) => state.catalog.models.find((model) => model.key === key))
    .filter(Boolean);
}
function selectedCandidates() {
  if (state.featureMode === "imageMultiAngle") return multiAngleConfiguration.selectedModels();
  if (state.featureMode === "imageMaskFill") return maskFillConfiguration.selectedModels();
  if (state.featureMode === "imageUpscale") return upscaleConfiguration.selectedWorkflows();
  if (state.featureMode === "furnitureShowcase") return selectedModels().filter(furnitureConfiguration.candidate);
  return state.featureMode === "imageOutpaint" ? outpaintConfiguration.selectedWorkflows() : selectedModels();
}
function generationAccessIssue() {
  const online = selectedCandidates().filter(model => model.provider === "oneapi");
  if (!online.length) return "";
  const denied = online.find(model => state.catalog.models.some(entry => entry.key === model.key) && !modelAvailable(model));
  return state.modelAccessProblem || (denied ? `${denied.label} 当前 Key 不可用，请调整出图模型` : "");
}
function sampleCount() { return sampleLibrary.sampleCount(); }
function postUpscaleIssue() { if (["housePlanLayout", "floorPlanCamera", "imageMultiAngle", "imageMaskFill", "sceneCast", "furnitureShowcase"].includes(state.featureMode)) return null; return betaPostUpscaleUnavailableReason({ featureMode: state.featureMode, models: selectedModels(), resolution: elements.resolutionSelect.value, sources: sampleLibrary.sourceDimensions(state.freeReference), refinedLighting: refinedRenderConfiguration.snapshot() }); }
function runCount() {
  return state.featureMode === "imageMaskFill" ? maskFillConfiguration.runCount() : sampleCount() * selectedCandidates().length
    * (state.featureMode === "refinedModel" ? refinedRenderConfiguration.selections().length
      : state.featureMode === "effectBeautification" ? effectBeautificationControls.selections().length
      : state.featureMode === "panoramaEnhancement" ? Math.max(1, panoramaLighting.getSelections().length)
      : state.featureMode === "furnitureShowcase" ? furnitureConfiguration.sceneCount()
      : state.featureMode === "floorPlanCamera" ? floorPlanCameraConfiguration.imageCount() : 1);
}
function showStatus(message, { error = false, ready = false } = {}) {
  elements.betaConnectionStatus.textContent = message;
  elements.betaConnectionStatus.hidden = ready;
  elements.betaConnectionStatus.classList.toggle("error", error);
}
function renderSingleReference(key, list, dropZone) {
  renderBetaSingleReference({ list, dropZone, image: state[key], onRemove() {
    state[key] = null;
    renderSingleReference(key, list, dropZone);
    if (key === "styleReference") designConfiguration.referenceChanged();
    renderRunSummary();
    saveConfiguration();
  } });
}
function renderReferenceInputs() {
  renderSingleReference("styleReference", elements.styleReferenceList, elements.styleReferenceDropZone);
  renderSingleReference("freeReference", elements.freeReferenceList, elements.freeReferenceDropZone);
}
function renderRunSummary() {
  renderTaskDirectory(state.featureMode, !state.taskDirectoryReady || state.switchingTask || sampleLibrary.isMutating());
  if (!state.featureMode) return renderBetaRunBar(elements, actions, state, "批次进度", "请先选择任务");
  housePlanConfiguration.decorateSamples();
  floorPlanCameraConfiguration.decorateSamples();
  maskFillConfiguration.decorateSamples();
  const total = runCount();
  elements.freeReferenceField.classList.toggle("hidden", state.featureMode !== "free" || !sampleLibrary.usesTextSamples());
  const samples = sampleCount();
  const sampleIssue = sampleLibrary.startBlockReason();
  const outpaint = state.featureMode === "imageOutpaint";
  const upscale = state.featureMode === "imageUpscale";
  const multiAngle = state.featureMode === "imageMultiAngle";
  const maskFill = state.featureMode === "imageMaskFill";
  const models = selectedCandidates().length;
  const candidateLabel = outpaint || upscale ? "工作流" : "模型";
  const draftSummary = samples && models
    ? state.featureMode === "refinedModel"
      ? betaRefinedLightingRunSummary({ selections: refinedRenderConfiguration.selections(), samples, models })
      : state.featureMode === "effectBeautification" ? `${samples} 个样本 × ${effectBeautificationControls.selections().length} 种光影 × ${models} 个模型 = ${total} 张结果`
      : state.featureMode === "furnitureShowcase" ? `${samples} 个样本 × ${furnitureConfiguration.sceneCount()} 个场景 × ${models} 个模型 = ${total} 张结果`
      : state.featureMode === "panoramaEnhancement" && panoramaLighting.getSelections().length > 1
        ? `${samples} 个样本 × ${models} 个模型 × ${panoramaLighting.getSelections().length} 种光影 = ${total} 张结果`
      : `${samples} 个样本 × ${models} 个${candidateLabel}${state.featureMode === "floorPlanCamera" ? ` × ${floorPlanCameraConfiguration.imageCount()} 张` : ""} = ${total} 张结果`
    : samples ? `请选择${upscale ? "超分工作流" : outpaint ? "扩图工作流" : "出图模型"}` : "请选择样本集";
  const accessIssue = generationAccessIssue();
  const needsPromptAgent = ["whiteModel", "emptyRoom", "roomRenovation", "styleTransfer"].includes(state.featureMode);
  const selectedAgent = state.agentAccess.get(elements.promptAgentModelSelect.value);
  const agentReady = !needsPromptAgent || (state.agentAccessChecked && selectedAgent?.selectable);
  const effectPromptKey = FEATURE_COPY[state.featureMode].promptConfig;
  const effectReady = !effectPromptKey || state.featureMode === "panoramaEnhancement" && !panoramaLighting.requiresOriginalPrompt()
    || state.featureMode === "effectBeautification" && !effectBeautificationControls.requiresOriginalPrompt()
    || effectPromptReady(effectPromptKey);
  const sharedPromptReady = state.featureMode !== "free" || elements.freeSharedPromptInput.value.trim().length >= 3;
  const targetIssue = betaFeatureUnavailableReason(state.featureMode, state.betaConfig) || housePlanConfiguration.reason() || floorPlanCameraConfiguration.reason() || postUpscaleIssue() || maskFillConfiguration.reason()
    || (multiAngle ? multiAngleConfiguration.unavailableReason() : null)
    || (state.featureMode === "sceneCast" ? sceneCastConfiguration.reason(selectedModels()) : null)
    || (state.featureMode === "furnitureShowcase" ? furnitureConfiguration.reason(selectedModels()) : null)
    || (["emptyRoom", "styleTransfer", "roomRenovation"].includes(state.featureMode) ? designConfiguration.unavailableReason() : null);
  const targetReady = !targetIssue;
  const lightingIssue = state.featureMode === "refinedModel" ? refinedRenderConfiguration.validation()
    : state.featureMode === "effectBeautification" ? effectBeautificationControls.validation()
    : state.featureMode === "panoramaEnhancement" ? generationFeatureUnavailableReason(state.featureMode, state.catalog.generationFeatureModes, selectedModels()) || panoramaLighting.validation() : null;
  const workflowConfiguration = upscale ? upscaleConfiguration : outpaintConfiguration;
  const workflowsReady = !(outpaint || upscale) || workflowConfiguration.ready();
  if (upscale) showStatus(workflowsReady ? "ComfyUI 已就绪" : "超分工作流未就绪", { ready: workflowsReady });
  if (multiAngle) showStatus(targetReady ? "多角度已就绪" : "多角度未就绪", { ready: targetReady });
  const agentIssue = agentReady ? "" : state.agentAccessChecked
    ? "提示词模型不可用，请选择当前 Key 已开放的模型" : "正在检测提示词模型权限";
  const blockReason = (state.switchingTask && "正在读取任务设置") || taskSettingsIssue() || state.betaConfigIssue || sampleIssue
    || (!outpaint && !upscale && !multiAngle && !maskFill && !state.connected && state.modelAccessProblem)
    || targetIssue || (!workflowsReady && (workflowConfiguration.unavailableReason() || `请选择${upscale ? "超分" : "扩图"}工作流`))
    || (!effectReady && state.stylesIssue) || lightingIssue || agentIssue || accessIssue || (!effectReady && "当前上架 Prompt 不可用")
    || (!sharedPromptReady && "请填写整批提示词（至少 3 个字符）")
    || ((!sampleLibrary.isReady() || total < 1) && draftSummary);
  renderBetaRunBar(elements, actions, state, draftSummary, blockReason);
}
function modelAvailable(model) {
  if (!state.modelAccessChecked) return true;
  const access = state.modelAccess.get(model.key);
  return access ? access.available : model.provider === "comfyui";
}
function renderModels({ permissionsOnly = false } = {}) {
  if (!state.featureMode || state.pendingSettingsDraft) return;
  if (state.featureMode === "housePlanLayout" && !housePlanConfiguration.configured()) { renderOutputControls(); return; }
  if (state.featureMode === "floorPlanCamera" && !floorPlanCameraConfiguration.configured()) { renderOutputControls(); return; }
  if (state.featureMode === "furnitureShowcase" && !furnitureConfiguration.configured()) {
    modelSelection.render([], []);
    renderOutputControls();
    return;
  }
  const keepDraft = state.keepModelDraft && state.selectedModelKeys.length > 0;
  if (!keepDraft && state.featureMode === "refinedModel") state.selectedModelKeys = refinedModelSelection.forFeature(state.featureMode, state.selectedModelKeys, state.catalog.models, state.modelAccessChecked ? [...state.modelAccess.values()] : undefined);
  if (["imageOutpaint", "imageUpscale", "imageMultiAngle", "imageMaskFill"].includes(state.featureMode)) { renderOutputControls(); return; }
  const runnable = state.catalog.models.filter((model) => (modelAvailable(model) || keepDraft && state.selectedModelKeys.includes(model.key)) && housePlanConfiguration.selectable(model) && floorPlanCameraConfiguration.selectable(model)
    && (state.featureMode !== "sceneCast" || sceneCastConfiguration.candidate(model))
    && (state.featureMode !== "furnitureShowcase" || furnitureConfiguration.candidate(model)));
  const selectable = runnable.filter((model) => betaModelSelectable(model, state.featureMode));
  if (!keepDraft) state.selectedModelKeys = state.selectedModelKeys.filter((key) => selectable.some((model) => model.key === key));
  else if (["sceneCast", "furnitureShowcase"].includes(state.featureMode)) state.selectedModelKeys = state.selectedModelKeys.filter(key => runnable.some(model => model.key === key));
  if (!state.selectedModelKeys.length && selectable[0] && state.featureMode !== "refinedModel") {
    const defaultModel = (state.featureMode === "furnitureShowcase" && selectable.find(model => model.key === furnitureConfiguration.defaultModelKey()))
      || selectable.find((model) => model.key === (state.featureMode === "housePlanLayout" ? "gptImage25Sunburst" : state.featureMode === "floorPlanCamera" ? "banana21"
      : state.featureMode === "sceneCast" ? sceneCastConfiguration.defaultModelKey() : DEFAULT_BETA_MODEL_KEY))
      || selectable[0];
    state.selectedModelKeys = [defaultModel.key];
  }
  modelSelection.render(runnable, state.selectedModelKeys);
  if (permissionsOnly && keepDraft && !["sceneCast", "furnitureShowcase"].includes(state.featureMode)) renderRunSummary();
  else renderOutputControls();
}
function renderOutputControls() {
  if (!state.featureMode) return;
  elements.qualityLabel.textContent = "质量档";
  if (state.featureMode === "furnitureShowcase") {
    furnitureConfiguration.renderOutput(selectedModels());
    elements.negativePromptField.classList.add("hidden");
    renderRunSummary();
    return;
  }
  if (state.featureMode === "sceneCast") {
    sceneCastConfiguration.renderOutput(selectedModels());
    elements.negativePromptField.classList.add("hidden");
    renderRunSummary();
    return;
  }
  if (["imageMultiAngle", "imageMaskFill"].includes(state.featureMode)) { renderRunSummary(); return; }
  if (state.featureMode === "imageUpscale") { upscaleConfiguration.render(); renderRunSummary(); return; }
  if (state.featureMode === "imageOutpaint") {
    outpaintConfiguration.render();
    renderRunSummary();
    return;
  }
  if (state.featureMode === "housePlanLayout") { elements.negativePromptField.classList.add("hidden"); renderRunSummary(); return; }
  if (state.featureMode === "floorPlanCamera") { floorPlanCameraConfiguration.renderOutput(); renderRunSummary(); return; }
  const models = selectedModels();
  refinedRenderConfiguration.setModels(models);
  const sizes = betaSizeOptions({ models, featureMode: state.featureMode, refinedLighting: refinedRenderConfiguration.snapshot(),
    currentRatio: elements.ratioSelect.value, currentResolution: elements.resolutionSelect.value });
  fillSelect(elements.ratioSelect, sizes.ratioOptions, sizes.ratio);
  elements.ratioSelect.querySelector('option[value="auto"]')?.setAttribute("data-compact-label", "跟随原图");
  elements.ratioSelect.disabled = sizes.ratioDisabled;
  fillSelect(elements.resolutionSelect, sizes.resolutionOptions, sizes.resolution);
  const hasQuality = models.some((model) => model.qualityOptions.length > 0);
  elements.qualityField.classList.toggle("hidden", !hasQuality);
  const qualities = [...new Set(models.flatMap((model) => model.qualityOptions))];
  fillSelect(elements.qualitySelect, qualities.map((value) => ({
    label: QUALITY_LABELS[value] || value,
    value,
  })), qualities.includes(elements.qualitySelect.value)
    ? elements.qualitySelect.value
    : models[0]?.defaultQuality || qualities[0]);
  negativePrompt.render(models.map(model => model.key), state.featureMode);
  elements.negativePromptField.classList.toggle("hidden",
    ["panoramaEnhancement", "textureEnhancement"].includes(state.featureMode) || !models.some((model) => model.provider === "comfyui") || state.featureMode === "refinedModel" && isLightingReference(refinedRenderConfiguration.snapshot()),
  );
  renderRunSummary();
}
function renderFeature() {
  housePlanConfiguration.render();
  const copy = FEATURE_COPY[state.featureMode];
  const free = state.featureMode === "free";
  const outpaint = state.featureMode === "imageOutpaint";
  const upscale = state.featureMode === "imageUpscale";
  const multiAngle = state.featureMode === "imageMultiAngle";
  const maskFill = maskFillConfiguration.renderFeature();
  const design = ["whiteModel", "emptyRoom", "roomRenovation", "styleTransfer"].includes(state.featureMode);
  const effect = Boolean(copy.promptConfig);
  const atmosphere = state.featureMode === "effectEnhancement";
  const refined = state.featureMode === "refinedModel";
  elements.taskSettingsSection.classList.toggle("hidden", outpaint || upscale || maskFill);
  elements.outpaintFields.classList.toggle("hidden", !outpaint);
  elements.upscaleFields.classList.toggle("hidden", !upscale);
  elements.multiAngleFields.classList.toggle("hidden", !multiAngle);
  elements.multiAngleModelField.classList.toggle("hidden", !multiAngle);
  sceneCastConfiguration.setVisible(state.featureMode === "sceneCast");
  furnitureConfiguration.setVisible(state.featureMode === "furnitureShowcase");
  elements.ordinaryOutputFields.classList.toggle("hidden", outpaint || upscale || multiAngle || maskFill);
  elements.ordinaryOutputFields.classList.toggle("is-house-plan", state.featureMode === "housePlanLayout");
  elements.outputSettingsHint.textContent = state.featureMode === "housePlanLayout" ? "沿用户型布局默认参数" : multiAngle ? "同机位对比模型 · 长边最高 2K" : upscale ? "保持原图比例" : outpaint ? "固定 2K" : "";
  elements.commonPromptField.classList.toggle("hidden", free || effect || outpaint || upscale || multiAngle || maskFill);
  floorPlanCameraConfiguration.render();
  if (!upscale && !multiAngle && !maskFill) showStatus(state.connected ? "服务已连接" : state.modelAccessProblem, { ready: state.connected });
  elements.designFields.classList.toggle("hidden", !design);
  elements.styleReferenceField.classList.toggle("hidden", !design);
  elements.emptyRoomFields.classList.add("hidden");
  elements.effectFields.classList.toggle("hidden", !atmosphere);
  elements.effectBeautificationFields.classList.toggle("hidden", state.featureMode !== "effectBeautification");
  panoramaLighting.setVisible(state.featureMode === "panoramaEnhancement");
  elements.refinedPromptField.classList.toggle("hidden", !refined);
  elements.freeSharedPromptField.classList.toggle("hidden", !free);
  elements.renderModeSelect.closest("label").classList.toggle("hidden", state.featureMode === "emptyRoom");
  elements.styleReferenceTitle.textContent = state.featureMode === "styleTransfer" ? "风格参考图" : "风格参考图（可选）";
  elements.commonPromptLabel.textContent = copy.prompt;
  elements.configStatus.textContent = design ? "读取设计配置" : refined ? "读取精模 Prompt" : "";
  if (design) designConfiguration.render();
  if (effect && !atmosphere) {
    const effectConfig = state.stylesConfig?.[copy.promptConfig];
    elements.configStatus.textContent = state.featureMode === "effectBeautification" && !effectBeautificationControls.requiresOriginalPrompt()
      ? `已选 ${effectBeautificationControls.selections().length} 种光影` : effectConfig?.available
      ? `Prompt v${effectConfig.version}` : `${copy.label} Prompt 不可用`;
  }
  refinedRenderConfiguration.render();
  renderReferenceInputs();
  renderRunSummary();
  renderModels();
}
function currentCases() {
  return sampleLibrary.currentCases({
    commonPrompt: state.featureMode === "free" ? elements.freeSharedPromptInput.value.trim() : ["imageOutpaint", "imageUpscale", "imageMultiAngle", "imageMaskFill", "textureEnhancement", "sceneCast", "furnitureShowcase"].includes(state.featureMode) ? "" : elements.commonPromptInput.value.trim(),
    freeReference: state.freeReference });
}
function designSettings() { return designConfiguration.settings(); }
function assertFeatureConfig() {
  const unavailableReason = taskSettingsIssue() || state.betaConfigIssue || generationAccessIssue() || betaFeatureUnavailableReason(state.featureMode, state.betaConfig) || housePlanConfiguration.reason() || floorPlanCameraConfiguration.reason() || postUpscaleIssue()
    || (state.featureMode === "sceneCast" ? sceneCastConfiguration.reason(selectedModels()) : null)
    || (state.featureMode === "furnitureShowcase" ? furnitureConfiguration.reason(selectedModels()) : null)
    || (["housePlanLayout", "floorPlanCamera", "imageMultiAngle", "imageMaskFill", "sceneCast", "furnitureShowcase"].includes(state.featureMode) ? null : generationFeatureUnavailableReason(state.featureMode, state.catalog.generationFeatureModes, selectedModels()));
  if (unavailableReason) throw new Error(unavailableReason);
  sampleLibrary.assertRoomTypes();
  if (state.featureMode === "refinedModel") refinedRenderConfiguration.validate();
  if (state.featureMode === "effectBeautification" && effectBeautificationControls.validation()) throw new Error(effectBeautificationControls.validation());
  if (state.featureMode === "panoramaEnhancement" && panoramaLighting.validation()) throw new Error(panoramaLighting.validation());
  const effectCopy = FEATURE_COPY[state.featureMode];
  if (effectCopy.promptConfig && !(state.featureMode === "panoramaEnhancement" && !panoramaLighting.requiresOriginalPrompt())
    && !(state.featureMode === "effectBeautification" && !effectBeautificationControls.requiresOriginalPrompt())
    && !effectPromptReady(effectCopy.promptConfig)) {
    throw new Error(`${effectCopy.label} Prompt 不可用`);
  }
  if (state.featureMode === "panoramaEnhancement" && panoramaLighting.requiresOriginalPrompt()
    && (!Number.isInteger(state.stylesConfig?.panoramaEnhancementPrompt?.version)
      || state.stylesConfig.panoramaEnhancementPrompt.version < 1)) {
    throw new Error("全景图美化 Prompt 版本不可用");
  }
}
function buildItems(startedAt = new Date()) {
  assertFeatureConfig();
  if (state.featureMode === "imageMaskFill") return maskFillConfiguration.buildItems(startedAt);
  const cases = currentCases();
  if (state.featureMode === "housePlanLayout") return housePlanConfiguration.buildItems(cases, selectedModels(), startedAt);
  if (state.featureMode === "floorPlanCamera") return floorPlanCameraConfiguration.buildItems(cases, selectedModels(), startedAt);
  if (state.featureMode === "imageOutpaint") return outpaintConfiguration.buildItems(cases, startedAt);
  if (state.featureMode === "imageUpscale") return upscaleConfiguration.buildItems(cases, startedAt);
  if (state.featureMode === "imageMultiAngle") return multiAngleConfiguration.buildItems(cases, startedAt);
  if (state.featureMode === "sceneCast") return sceneCastConfiguration.buildItems(cases, selectedModels(), startedAt);
  if (state.featureMode === "furnitureShowcase") return furnitureConfiguration.buildItems(cases, selectedModels(), startedAt);
  const models = state.featureMode === "refinedModel"
    ? generationItemsForSelection(selectedModels(), 1, refinedRenderConfiguration.selections())
    : state.featureMode === "effectBeautification" ? beautificationItemsForSelection(selectedModels(), effectBeautificationControls.selections())
    : state.featureMode === "panoramaEnhancement" ? panoramaItemsForSelection(selectedModels(), 1, panoramaLighting.getSelections()) : selectedModels();
  if (!cases.length) throw new Error("请先添加批量样本");
  if (!models.length) throw new Error("请选择出图模型");
  if (state.featureMode === "free"
    && models.some((model) => model.requiresReferenceImage)
    && sampleLibrary.usesTextSamples() && !state.freeReference) {
    throw new Error("当前所选模型需要自由生图参考图");
  }
  const ratioAuto = elements.ratioSelect.value === "auto";
  return cases.flatMap((currentCase, caseIndex) => models.map((model, modelIndex) => {
    const input = {
      featureMode: state.featureMode === "roomRenovation" ? "emptyRoom" : state.featureMode,
      modelKey: model.key,
      negativePrompt: state.featureMode === "textureEnhancement" ? "" : elements.negativePromptInput.value.trim(),
      outputFormat: "png",
      prompt: state.featureMode === "free" ? undefined : state.featureMode === "panoramaEnhancement" ? panoramaLighting.requestFields().prompt : FEATURE_COPY[state.featureMode].promptConfig ? "" : currentCase.prompt,
      quality: elements.qualitySelect.value,
      ratio: ratioAuto ? model.defaultRatio : elements.ratioSelect.value,
      ratioMode: ratioAuto ? "auto" : "manual",
      referenceImages: currentCase.referenceImages,
      resolution: elements.resolutionSelect.value || model.defaultResolution,
      ...(state.featureMode === "textureEnhancement" ? { textureEnhancementPromptVersion: state.stylesConfig.textureEnhancementPrompt.version, textureEnhancementPromptSha256: state.stylesConfig.textureEnhancementPrompt.sha256 } : {}),
      ...(state.featureMode === "effectEnhancement" ? {
        effectTime: elements.effectTimeSelect.value,
        effectWeather: elements.effectWeatherSelect.value,
      } : {}),
      ...(state.featureMode === "effectBeautification" ? beautificationSettingsForSelection(model.beautificationSelection, state.stylesConfig?.effectBeautificationPrompt?.version) : {}),
      ...(state.featureMode === "panoramaEnhancement" ? {
        panoramaLighting: panoramaLightingRequestSelection(model.panoramaLightingSelection || panoramaLighting.requestFields().panoramaLighting),
        panoramaPromptVersion: state.stylesConfig?.panoramaEnhancementPrompt?.version,
      } : {}),
      ...(state.featureMode === "refinedModel" ? refinedRenderConfiguration.settings(model.lightingSelection) : {}),
      ...(["whiteModel", "emptyRoom", "roomRenovation", "styleTransfer"].includes(state.featureMode) ? designSettings() : {}),
      ...(isEmptyRoomDesign(state.featureMode) ? {
        roomType: currentCase.roomType,
        ...(currentCase.roomType === "其他"
          ? { roomTypeDetail: currentCase.roomTypeDetail.trim() }
          : {}),
      } : {}),
    };
    const adapted = adaptGenerationInputForModel(input, model, {
      featureMode: state.featureMode,
      sourceImage: currentCase.referenceImages[0] || currentCase.sourceImage || null,
    });
    if (state.featureMode === "panoramaEnhancement") adapted.ratioMode = "original";
    return {
      attempt: 1,
      caseId: currentCase.caseId,
      sampleId: currentCase.caseId,
      input: adapted,
      label: `${currentCase.label} · ${model.label}`,
      modelLabel: model.modelLabel || model.label,
      runId: createBetaRunId({
        modelKey: model.key,
        sequence: (caseIndex * models.length) + modelIndex + 1,
        startedAt,
      }),
    };
  }));
}

function renderManagedJob(job, taskState) {
  const summaryChanged = betaJobSummaryChanged(state.job, job)
    || Object.keys(taskState).some(key => taskState[key] !== state.taskState[key]);
  const active = document.activeElement;
  state.job = job;
  state.taskState = taskState;
  renderBetaMonitor(elements, job, taskState);
  if (summaryChanged) renderRunSummary();
  layout.updateProgress(job || (taskState.recovering || taskState.submitting ? { status: "running" } : null),
    { error: taskState.error, canRefresh: taskState.recovering });
  if (active === elements.runButton && elements.betaGenerationActions.hidden && !elements.monitorRefresh.hidden) {
    elements.monitorRefresh.focus({ preventScroll: true });
  } else if ((active === elements.monitorRefresh && elements.monitorRefresh.hidden)
    || (active === elements.monitorRetrySync && elements.monitorRetrySync.hidden)) layout.showProgress({ moveFocus: true });
}

async function startBatch(previousJob = null, retryScope = null) {
  if (previousJob?.status === "failed" && previousJob.jobId) {
    if (!retryScope || !betaRecoveryActions(previousJob)[retryScope] || !state.betaConfig?.retryScopes?.includes(retryScope)) return;
    if (retryScope === "generation") {
      const retryUnavailable = ["imageMultiAngle", "imageMaskFill", "sceneCast", "furnitureShowcase"].includes(previousJob.featureMode)
        ? betaFeatureUnavailableReason(previousJob.featureMode, state.betaConfig)
        : generationFeatureUnavailableReason(previousJob.featureMode, state.catalog.generationFeatureModes, state.catalog.models);
      if (retryUnavailable) throw new Error(retryUnavailable);
    }
    return jobMonitor.submit({ retryOfJobId: previousJob.jobId, jobId: `beta-${crypto.randomUUID()}`, retryScope });
  }
  if (retryScope) return;
  saveConfiguration();
  const startedAt = new Date();
  const batchId = `BETA-${crypto.randomUUID().replaceAll("-", "")}`;
  const jobId = `beta-${crypto.randomUUID()}`;
  const packed = packBatchAssets(buildItems(startedAt), state.featureMode);
  return jobMonitor.submit(checkBetaBatchPayload({
    ...packed,
    batchId,
    featureMode: state.featureMode,
    jobId,
    sampleSetId: sampleLibrary.activeSampleSetId(),
    ...(state.featureMode === "free" ? { sharedPrompt: elements.freeSharedPromptInput.value.trim() } : {}),
    ...(state.featureMode === "sceneCast" ? { sceneCast: sceneCastConfiguration.payload() } : {}),
    testTime: formatBetaTestTime(startedAt),
  }));
}

async function submitBatch(retryScope) {
  if (state.taskState.recovering || state.taskState.submitting || state.job?.status === "running") return;
  layout.showProgress();
  try { await startBatch(state.job, retryScope); }
  catch (error) { reportUploadError(error); }
}

function reportUploadError(error) {
  const taskState = { ...state.taskState, error: state.taskState.error || error.message };
  renderBetaMonitor(elements, state.job, taskState);
  layout.updateProgress(state.job, { error: taskState.error, canRefresh: taskState.recovering });
}

async function setSingleReference(fileList, key) {
  try {
    const file = Array.from(fileList)[0];
    if (!file) return;
    const featureMode = state.featureMode;
    const next = await readImage(file);
    if (featureMode !== state.featureMode) { referenceDrafts.get(featureMode)[key] = next; return; }
    state[key] = next;
    renderReferenceInputs();
    if (key === "styleReference") designConfiguration.referenceChanged();
    renderRunSummary();
    saveConfiguration();
  } catch (error) {
    reportUploadError(error);
  }
}
async function selectTask(featureMode) {
  state.switchingTask = true;
  renderRunSummary();
  try {
    if (featureMode === "housePlanLayout") await housePlanConfiguration.refresh();
    if (featureMode === "floorPlanCamera") await floorPlanCameraConfiguration.refresh();
    if (featureMode === "furnitureShowcase" && !betaFeatureUnavailableReason(featureMode, state.betaConfig)) await furnitureConfiguration.refresh();
    if (state.featureMode) {
      saveConfiguration();
      referenceDrafts.set(state.featureMode, { styleReference: state.styleReference, freeReference: state.freeReference });
    }
    const draft = configuration.draftFor(featureMode);
    const references = referenceDrafts.get(featureMode);
    state.featureMode = featureMode;
    const { label, source } = FEATURE_COPY[featureMode];
    elements.betaTaskTitle.textContent = label;
    elements.sourceFilesTitle.textContent = source;
    elements.sourceFilesDropLabel.textContent = `添加或拖入${source}`;
    elements.sourceFilesInput.setAttribute("aria-label", `添加${source}`);
    elements.sourceFilesHint.textContent = featureMode === "imageMaskFill" ? "PNG / JPEG / WebP · 单张 6MB · 单边 4096px"
      : `PNG / JPEG / WebP · 单张 8MB · 逐张上传${featureMode === "panoramaEnhancement" ? " · 必须为 2:1 全景图" : ""}`;
    state.selectedModelKeys = [...draft.selectedModelKeys];
    state.keepModelDraft = draft.hasSavedModelSelection;
    state.styleReference = references?.styleReference ?? null;
    state.freeReference = references?.freeReference ?? null;
    state.pendingSettingsDraft = draft;
    restoreTaskSettings();
    elements.betaEmpty.hidden = true;
    elements.betaForm.hidden = false;
    void sampleLibrary.setFeatureMode(featureMode, state.sampleSetIds[featureMode]).catch(reportUploadError);
    layout.showTask({ maskFill: featureMode === "imageMaskFill" });
  } finally {
    state.switchingTask = false;
    renderRunSummary();
  }
}
function bindEvents() {
  sampleLibrary.bind();
  configuration.bindLifecycle();
  environment.refresh.addEventListener("click", refreshEnvironment);
  elements.featureModeList.addEventListener("click", (event) => {
    const featureMode = event.target.closest("[data-feature-mode]")?.dataset.featureMode;
    if (!state.taskDirectoryReady || state.switchingTask || sampleLibrary.isMutating()
      || !Object.hasOwn(FEATURE_COPY, featureMode) || featureMode === state.featureMode) return;
    selectTask(featureMode).catch(reportUploadError);
  });
  for (const [input, key, list, dropZone] of [
    [elements.styleReferenceInput, "styleReference", elements.styleReferenceList, elements.styleReferenceDropZone],
    [elements.freeReferenceInput, "freeReference", elements.freeReferenceList, elements.freeReferenceDropZone],
  ]) {
    bindImageDrop({
      canReplace: () => Boolean(state[key]),
      dropZone,
      input,
      list,
      onFiles: (files) => setSingleReference(files, key),
    });
  }
  elements.renderModeSelect.addEventListener("change", () => {
    designConfiguration.render();
    renderRunSummary();
    saveConfiguration();
  });
  elements.roomTypeSelect.addEventListener("change", () => {
    elements.roomTypeDetailField.classList.toggle("hidden", elements.roomTypeSelect.value !== "其他");
    saveConfiguration();
  });
  elements.ratioSelect.addEventListener("change", () => {
    renderOutputControls();
    saveConfiguration();
  });
  elements.freeSharedPromptInput.addEventListener("input", () => { renderRunSummary(); saveConfiguration(); });
  for (const input of [
    elements.commonPromptInput,
    elements.negativePromptInput,
    elements.roomTypeDetailInput,
  ]) input.addEventListener("input", () => {
    if (["sceneCast", "furnitureShowcase"].includes(state.featureMode)) renderRunSummary();
    saveConfiguration();
  });
  for (const select of [
    elements.effectTimeSelect,
    elements.effectWeatherSelect,
    elements.promptAgentModelSelect,
    elements.promptAgentVersionSelect,
    elements.qualitySelect,
    elements.refinedPromptSelect,
    elements.resolutionSelect,
    elements.styleSelect,
  ]) select.addEventListener("change", () => {
    if (select === elements.styleSelect) designConfiguration.render();
    if (select === elements.resolutionSelect && state.featureMode === "sceneCast") renderOutputControls();
    renderRunSummary(); saveConfiguration();
  });
  elements.newBatchButton.addEventListener("click", () => {
    if (!jobMonitor.clear()) return;
    const focusTarget = !state.featureMode ? elements.betaEmpty : elements.runButton.disabled ? elements.betaSampleScroll : elements.runButton;
    focusTarget.focus({ preventScroll: true });
  });
  elements.betaForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (elements.runButton.disabled || elements.betaGenerationActions.hidden) return;
    const retry = betaRecoveryActions(state.job);
    void submitBatch(retry.generation ? "generation" : retry.sync ? "sync" : null);
  });
}

async function load() {
  bindEvents();
  renderRunSummary();
  void jobMonitor.check();
  void sampleLibrary.load("").catch(reportUploadError);
  await Promise.all([
    startup.catalog((catalog, issue) => {
      elements.betaEmpty.textContent = issue || "从侧栏选择任务";
      if (!catalog) return;
      state.catalog = catalog;
      panoramaLighting.setCapabilities(catalog.generationFeatureCapabilities);
      effectBeautificationControls.setCapabilities(catalog.generationFeatureCapabilities);
      fillSelect(elements.roomTypeSelect, [{ label: "请选择", value: "" }, ...catalog.emptyRoomTypes.map(value => ({ label: value, value }))]);
      renderPromptAgentModels();
      state.taskDirectoryReady = true;
      configuration.markReady();
      renderRunSummary();
    }),
    refreshWorkflows(),
    startup.styles((styles, issue) => {
      state.stylesIssue = issue;
      if (styles) {
        state.stylesConfig = styles;
        panoramaLighting.configure(styles.refinedLighting);
        effectBeautificationControls.setLightingConfig(styles.refinedLighting);
      }
      environment.setPromptStatus(effectEnhancementPromptStatus(styles?.effectEnhancementPrompt || { reason: issue }));
      restoreTaskSettings();
      if (styles && FEATURE_COPY[state.featureMode]?.promptConfig) renderFeature();
      renderRunSummary();
    }),
    connection.load().catch(() => {
      state.modelAccessProblem = "连接状态读取失败，请刷新重试";
      showStatus(state.modelAccessProblem, { error: true });
      renderRunSummary();
    }),
  ]);
}
load().catch(reportUploadError);
