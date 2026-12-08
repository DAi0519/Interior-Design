/**
 * [INPUT]: 依赖空房图标注和分析图参数控制器、生成尺寸控制器的后置KS输入/旧进程门禁、共享全景模型准入、效果图美化六氛围/新增纯词光影控制器、ai-render-studio-host保活宿主、白模光影、质感Prompt、精模光影、图片工具、任务/飞书状态、首页对话及设计/模型/上传/结果与连接中心
 * [OUTPUT]: 编排右侧空房原图标注、任务视图切换和运行校验；接管 AI设计分析图入口、飞书模板刷新和独立生图任务，恢复任务原图和冻结的逐图全部参数。绑定当前功能布局并切换首帧隔离与错误态；提供首页自由生图、同对话完整历史卡片、已选功能原表单、内嵌画布与独立原图/模型/尺寸/张数草稿、共享任务；提供AI渲染人物宠物独立功能导航；异步普通模型刷新不覆盖图片工具尺寸与参数；提供效果图美化六档/九卡混合多选×模型×每模板张数、逐项标签与旧进程门禁；提供AI渲染台正式目录分流与保活宿主，隔离旧START且保留输入任务；白模默认自动/单卡纯词光影、能力门禁及Prompt复用指纹隔离；AI渲染光影转换卡片双图迁移/独立补充要求与规则冻结；运行进程不支持新功能时阻止START/重试；全景R5_4多光影×模型独立对比/逐卡标签与旧进程多选门禁、自定义要求； 对外提供质感增强飞书固定Prompt版本冻结/可用性门禁及单图入口、GPT点线面打光/逐灯两模式、二次编辑标注提交与重试、URL功能直达、按功能任务恢复与飞书记录、生图/二次编辑与三引擎扩图的飞书同步合同阻断、超分保留本机路径；旧房独立Prompt配置/版本记忆与共享单流程、分析图默认 GPT Image 2.6 Sunburst、精模默认Banana2.1、普通功能默认Flux2 Klein、多角度生成与飞书同步、连接/换Key后的权限刷新、任务恢复与图片工具画布/进度/准入、效果图/全景美化、房型家具、精模预设/上传参考及Flux双图尺寸切换、白模/空房/旧房/风格转换设计配置、双参考图、旧房独立Flux负向草稿、模型×精模模式展开/单模型每模式多张与独立飞书反馈，多模型时显示当前参数来源。成功成片与首页历史可复用冻结的素材和参数，图片工具可按运行配置选张数。
 * [POS]: public 的生成状态编排器，将环境子分区装配到共享出图参数，按功能选择进度详情并通过原任务入口恢复
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { isEmptyRoomDesign } from "./room-renovation.js";
import { bindAnalysisDiagramControls } from "./analysis-diagram-controls.js?v=7";
import { bindAiRenderStudioHost } from "./ai-render-studio-host.js?v=18";
import { SCENE_CAST_MODE } from "./scene-cast-handoff.js";
import { FURNITURE_SHOWCASE_MODE } from "./furniture-showcase-config.js";
import { bindConfigRefresh, effectEnhancementPromptStatus } from "./config-refresh.js?v=3";
import { mountOutputParameters } from "./design-system/parameter-section.js";
import { bindToast } from "./design-system/toast.js";
import { mountEnvironmentEffect } from "./environment-effect.js";
import { bindConnectionCenter } from "./connection-center.js?v=11";
import { createAppElements } from "./app-elements.js?v=7";
import { bindFeatureDrafts, bindWorkbenchIdle, designPromptConfiguration, designSourceValidation, loadWorkbenchStartup, platformStyleAvailability, renderConnectionAvailability, renderModelParameterNote, renderPromptAgentContext as renderAgentContext, renderPromptAgentModels as renderAgentControls, renderQualityControl, updateReferenceRequirements as renderReferenceControls } from "./app-config-controls.js?v=12";
import { bindDesignInputs } from "./design-inputs.js?v=6";
import { bindEmptyRoomAnnotationControl } from "./empty-room-annotation-control.js?v=25";
import { bindPanoramaLightingControls } from "./panorama-lighting-controls.js";
import { bindLightingTransferControls } from "./lighting-transfer-controls.js";
import { bindEffectBeautificationControls } from "./effect-beautification-controls.js";
import { bindFluxNegativePrompt } from "./flux-negative-prompt.js";
import { bindGenerationCount } from "./generation-count.js";
import { bindGenerationSizeControls, SOURCE_ASPECT_OPTION } from "./generation-size-controls.js?v=5";
import { bindWorkbenchGenerationDraft, workbenchGenerationInput, workbenchPromptIdentity } from "./workbench-generation-draft.js?v=6";
import { bindGenerationActions } from "./generation-actions.js?v=6";
import { bindGenerationResults } from "./generation-results.js?v=33";
import { bindGenerationTaskController } from "./generation-task-controller.js?v=7";
import { bindHomeComposerFeatures, bindHomeImageChat } from "./home-image-chat.js?v=80";
import { bindImageTools } from "./image-tools.js?v=28";
import { beautificationItemsForSelection, buildGenerationJobRequest, generationItemsForSelection, generationLoadingCopy, panoramaItemsForSelection } from "./generation-task-request.js?v=2";
import { createGenerationTask } from "./generation-task-state.js?v=3";
import { describeFinalModelOption, finalModelCatalogStatus } from "./final-model-availability.js";
import { bindModelMultiSelect } from "./model-multi-select.js?v=7";
import { bindPromptAgentVersionSelect } from "./prompt-agent-version-select.js?v=2";
import { bindReferenceUpload } from "./reference-upload.js?v=8";
import { bindRefinedModelControls, createRefinedModelSelection } from "./refined-model-controls.js";
import { bindStyleDnaChat } from "./style-dna-chat.js?v=8";
import { bindWhiteModelRenderMode } from "./white-model-render-mode.js?v=2";
import { bindWhiteModelLighting } from "./white-model-lighting.js";
import { analysisReferenceValidation, generationFeatureUnavailableReason, panoramaModelSelectable, referenceCapability, referenceSubject, singleReferenceValidation } from "./model-capabilities.js?v=6";
import { api } from "./workbench-utils.js";
import "./custom-select.js?v=13";
const state = {
  availablePromptAgents: new Map(),
  catalog: [],
  checkedModels: null,
  connected: false,
  generationFeatureModes: null,
  generationFeatureCapabilities: null,
  effectBeautificationPrompt: { available: false, version: null },
  textureEnhancementPrompt: { available: false, version: null },
  emptyRoomConfig: { promptAgent: { defaultVersion: null, versions: [] }, smartDefault: { available: false, reason: "读取中", version: null } },
  roomRenovationConfig: { promptAgent: { defaultVersion: null, versions: [] }, smartDefault: { available: false, reason: "读取中", version: null } },
  styleTransferConfig: { promptAgent: { defaultVersion: null, versions: [] }, reference: { available: false, reason: "读取中", version: null } },
  featureMode: "whiteModel",
  modelKeys: ["aiTextureEnhancement"],
  promptAgentCatalog: [],
  promptAgentModelKey: "gemini3pro",
  ratioMode: "auto",
  referencePolicy: null,
  fusionPromptConfig: { defaultVersion: null, versions: [] },
  larkReady: false,
  smartDefaultConfig: { available: false, reason: "读取中", version: null },
};
const refinedModelSelection = createRefinedModelSelection();
let referenceUpload;
let styleReferenceUpload;
const outputSection = document.getElementById("parameterSection");
const environmentEffect = mountEnvironmentEffect(document.getElementById("effectEnhancementSection"), { headingTag: "h3" });
mountOutputParameters(outputSection, {
  titleId: "parameterTitle",
  fields: [...outputSection.children].filter(node => node !== environmentEffect.root),
  content: [environmentEffect.root],
});
const elements = createAppElements(document, { environmentEffect });
const showToast = bindToast(elements.toast, { duration: 2400,
  host: () => document.querySelector(".workspace > :is(.result-panel, #aiRenderStudioHost):not([hidden])") });
const analysisDiagram = bindAnalysisDiagramControls({ root: elements.analysisDiagramSection,
  onRefresh: ({ forceRefresh }) => forceRefresh ? api("/api/analysis-diagram/config/refresh", { method: "POST" }) : api("/api/analysis-diagram/config"),
  onChange() { if (state.featureMode === "analysisDiagram") { updateReferenceRequirements(); referenceUpload.render(); generationActions.refresh(); } },
});
const featureDrafts = bindFeatureDrafts({ elements, state });
const aiRenderStudioHost = bindAiRenderStudioHost();
const emptyRoomAnnotation = bindEmptyRoomAnnotationControl({ getMode: () => state.featureMode, isWorkspace: () => !homeChat.active(),
  getSource: () => referenceUpload?.imagesForScope("emptyRoom")[0], showToast,
  getAnnotationVersion: () => state.generationFeatureCapabilities?.emptyRoom?.annotationVersion,
  onChange: () => generationActions.clearReusable() });
const homeChat = bindHomeImageChat({
  environmentEffect,
  send: prompt => void generate({ homePrompt: prompt }),
  checkTask: () => void generationTasks.check(),
  decorateReferencePreview: emptyRoomAnnotation.decoratePreview,
  deactivateNativeCanvas: () => imageTools.setFeatureMode(null),
  renderHistory: (...args) => generationResults.showArchive(...args),
  getBlockReason(prompt) {
    const mode = state.featureMode;
    const tool = imageTools.forMode(mode);
    const { multiple } = referenceCapability({ featureMode: mode, model: selectedModel(), policy: state.referencePolicy });
    const referenceError = mode === "analysisDiagram" ? analysisReferenceValidation(referenceImages().length, analysisDiagram.referenceCount())
      : tool || !multiple ? singleReferenceValidation(mode, referenceImages().length) : null;
    if (referenceError) return { message: referenceError, field: "reference" };
    if (!tool && !selectedModel()) return { message: "请选择出图模型" };
    if (mode === "free" && prompt.length < 3 && selectedModels().some(model => model.provider !== "comfyui")) return { message: "提示词至少填写 3 个字符" };
    return { message: tool?.availabilityReason?.() || tool?.validate?.()?.message
      || (isEmptyRoomDesign(mode) && emptyRoomType.validation()?.message) || generationUnavailableReason() };
  },
  selectModel: key => selectModels([key]),
  addImages: files => referenceUpload.addFiles(files, { replace: referenceLimit() === 1 }),
  removeImage: id => referenceUpload.remove(id),
  openHome: () => selectComposerFeature({ featureMode: "free", label: "" }),
  openFeature: detail => selectComposerFeature(detail),
});
const panoramaLighting = bindPanoramaLightingControls({ root: elements.panoramaLightingSection, storage: sessionStorage, storageKey: "canvas-lab:panorama-lighting:main", reload: () => api("/api/config/refresh", { method: "POST" }), onChange: () => generationActions.refresh(), showToast });
const effectBeautification = bindEffectBeautificationControls({
  root: elements.effectBeautificationSection,
  multiple: true,
  onChange: () => generationActions.refresh(),
});
const emptyRoomType = bindDesignInputs({ root: document.querySelector("#emptyRoomTypeList"),
  onChange: () => generationActions.clearReusable() });
const generationCount = bindGenerationCount({
  root: document.querySelector("#generationCountField"),
});
const fluxNegativePrompt = bindFluxNegativePrompt({
  count: document.querySelector("#negativePromptCount"),
  note: document.querySelector("#negativePromptNote"),
  root: document.querySelector("#negativePromptSection"), scopeByFeature: true,
  textarea: document.querySelector("#negativePromptInput"),
});
const promptAgentVersionSelect = bindPromptAgentVersionSelect({
  availability: elements.promptAgentVersionAvailability,
  select: elements.promptAgentVersionSelect,
});
const refinedModel = bindRefinedModelControls({ elements, onChange: () => { if (state.catalog?.length && selectedModel() && state.featureMode === "refinedModel") { generationSize.configure({ preserveResolution: true }); generationSize.renderSummary(); fluxNegativePrompt.render(refinedModel.usesReference() ? [] : state.modelKeys, state.featureMode); } generationActions.refresh(); },
  getPolicy: () => state.referencePolicy, showToast });
const lightingTransfer = bindLightingTransferControls({ root: elements.lightingTransferSection,
  getPolicy: () => state.referencePolicy, showToast, onChange: () => {
    if (state.featureMode === "lightingTransfer" && selectedModel()) { generationSize.configure({ preserveResolution: true }); generationSize.renderSummary(); }
    generationActions.refresh();
  } });
function activeLighting() { return state.featureMode === "lightingTransfer" ? lightingTransfer : refinedModel; }
const whiteModelLighting = bindWhiteModelLighting({ root: elements.whiteModelLightingSection, showToast,
  onChange: () => generationActions.clearReusable() });
const generationSize = bindGenerationSizeControls({ elements, getContext: () => ({
  featureMode: state.featureMode, refinedLighting: activeLighting().requestFields().refinedLighting,
  model: selectedModel(), sourceImage: selectedSourceImage(), ratioMode: state.ratioMode,
}) });
const imageTools = bindImageTools({ api, elements, getSourceImage: mode => referenceUpload?.imagesForScope(mode)[0],
  onChange: () => generationActions.refresh(), showToast });
const { upscale: imageUpscale, outpaint: imageOutpaint } = imageTools;
function selectedModels() { return state.modelKeys.map((key) =>
  state.catalog.find((model) => model.key === key)).filter(Boolean); }
function selectedModel() { return selectedModels()[0]; }
function referenceImages() { return referenceUpload?.images() || []; }
function styleReferenceImages() { return styleReferenceUpload?.images() || []; }
function selectedSourceImage() { return referenceImages()[0]; }
function isDesignPromptFlow() { return (isEmptyRoomDesign(state.featureMode) || ["styleTransfer", "whiteModel"].includes(state.featureMode)); }
function activeDesignPromptConfig() { return designPromptConfiguration(state).smartDefault; }
function renderActivePromptAgentVersions() { promptAgentVersionSelect.render(
  designPromptConfiguration(state).promptAgent, { scope: { roomRenovation: "room-renovation", emptyRoom: "empty-room", styleTransfer: "style-transfer" }[state.featureMode] || "" }); }
function selectedPromptAgentModel() { return state.promptAgentCatalog.find(
  (model) => model.key === state.promptAgentModelKey); }
function renderPromptAgentModels() {
  renderAgentControls(elements, state);
}
function selectPromptAgent(modelKey) {
  const model = state.promptAgentCatalog.find((entry) => entry.key === modelKey);
  const live = model && state.availablePromptAgents.get(model.id);
  if (!model || !model.imageInput || (live && !live.selectable)) return;
  state.promptAgentModelKey = modelKey;
  renderPromptAgentModels();
}
function renderPromptAgentContext(renderMode) {
  renderAgentContext(elements, state, renderMode);
}
function referenceLimit() {
  if (imageTools.forMode(state.featureMode)) return 1;
  return referenceCapability({
    featureMode: state.featureMode,
    model: selectedModel(),
    policy: state.referencePolicy,
    analysisReferenceCount: analysisDiagram.referenceCount(),
  }).limit;
}
function updateReferenceRequirements() {
  renderReferenceControls(elements, {
    featureMode: state.featureMode,
    model: selectedModel(),
    policy: state.referencePolicy,
    analysisReferenceCount: analysisDiagram.referenceCount(),
  });
  homeChat.setReferenceLabel(`添加${elements.referenceTitleCopy.textContent}`);
  updateWorkspaceIdle();
}
function selectFeatureMode(featureMode, { navigation = false, home = homeChat.active() && !navigation } = {}) {
  if (navigation && !home) homeChat.leave();
  if (home || featureMode !== "emptyRoom") emptyRoomAnnotation.hideWorkspace();
  if (["aiRenderStudio", SCENE_CAST_MODE, FURNITURE_SHOWCASE_MODE].includes(featureMode)) { aiRenderStudioHost.show(featureMode); return; }
  if (aiRenderStudioHost.isActive() && !navigation) return;
  const supported = [
    "analysisDiagram", "effectEnhancement", "effectBeautification", "textureEnhancement", "lightingTransfer", "emptyRoom", "roomRenovation", "free",
    "imageUpscale", "imageOutpaint", "imageMultiAngle", "imageMaskFill", "imageRelight", "panoramaEnhancement", "refinedModel", "styleDna", "styleTransfer", "whiteModel",
  ];
  if (!supported.includes(featureMode)) return;
  document.documentElement.classList.remove("feature-workspace-pending", "feature-workspace-error");
  aiRenderStudioHost.hide(home ? null : featureMode);
  const draft = featureDrafts(featureMode);
  const keys = refinedModelSelection.forFeature(featureMode, featureMode === "refinedModel" && draft ? draft.modelKeys : state.modelKeys, state.catalog);
  state.modelKeys = draft && featureMode !== "refinedModel" ? [...draft.modelKeys] : keys;
  if (home) homeChat.enter();
  if (navigation) homeChat.route(home ? null : featureMode);
  if (draft) { homeChat.refs(referenceImages()); styleReferenceUpload.render(); }
  if (featureMode === "panoramaEnhancement" && state.catalog.length) {
    state.modelKeys = state.modelKeys.filter((key) =>
      state.catalog.some((model) => model.key === key && panoramaModelSelectable(model)));
    if (!state.modelKeys.length) state.modelKeys = ["aiTextureEnhancement"];
  }
  const isWhiteModel = featureMode === "whiteModel";
  const isAnalysisDiagram = featureMode === "analysisDiagram";
  const isEmptyRoom = isEmptyRoomDesign(featureMode);
  const isStyleTransfer = featureMode === "styleTransfer";
  const isDesignModel = isWhiteModel || isEmptyRoom || isStyleTransfer;
  const isEffectEnhancement = featureMode === "effectEnhancement";
  const isEffectBeautification = featureMode === "effectBeautification";
  const isTextureEnhancement = featureMode === "textureEnhancement";
  const isPanoramaEnhancement = featureMode === "panoramaEnhancement";
  const isRefinedModel = featureMode === "refinedModel";
  const isStyleDna = featureMode === "styleDna";
  const imageTool = imageTools.setFeatureMode(featureMode);
  for (const button of elements.featureModeButtons) {
    const selected = !home && button.dataset.featureMode === featureMode;
    button.classList.toggle("selected", selected);
    button.ariaChecked = String(selected);
  }
  for (const control of elements.generationControls) {
    control.classList.toggle("hidden", isStyleDna);
  }
  for (const result of elements.generationResults) {
    result.classList.toggle("hidden", isStyleDna);
  }
  styleDnaChat.setVisible(isStyleDna, { home });
  generationActions.setFeatureMode(featureMode);
  if (isStyleDna) {
    generationActions.setBusy(false);
    return;
  }
  const platformStyles = platformStyleAvailability(featureMode, styleReferenceImages().length);
  whiteModelRenderMode.setDesignContext({ featureMode, platformStyles,
    reference: state.styleTransferConfig.reference, referenceCount: styleReferenceImages().length });
  if (!isStyleTransfer) whiteModelRenderMode.setSmartDefault(activeDesignPromptConfig());
  elements.promptAgentSection.classList.toggle("hidden", !isDesignModel);
  if (isDesignModel) {
    renderActivePromptAgentVersions();
    renderPromptAgentContext(whiteModelRenderMode.current().mode);
  }
  elements.styleSection.classList.toggle("hidden", !isDesignModel);
  elements.imageUpscaleSection.classList.toggle("hidden", featureMode !== "imageUpscale");
  elements.imageMultiAngleSection.classList.toggle("hidden", featureMode !== "imageMultiAngle");
  elements.imageMaskFillSection.classList.toggle("hidden", featureMode !== "imageMaskFill");
  elements.imageRelightSection.classList.toggle("hidden", featureMode !== "imageRelight");
  elements.imageOutpaintSection.classList.toggle("hidden", featureMode !== "imageOutpaint");
  const toolCountAvailable = state.generationFeatureCapabilities?.[featureMode]?.multipleOutputs === true;
  elements.parameterSection.classList.toggle("hidden", generationSize.placeOutputFields(featureMode));
  elements.resolutionField.classList.toggle("hidden", ["imageOutpaint", "imageMultiAngle", "imageMaskFill", "imageRelight"].includes(featureMode));
  elements.modelSection.classList.toggle("hidden", Boolean(imageTool));
  elements.effectEnhancementSection.classList.toggle("hidden", !isEffectEnhancement);
  elements.effectBeautificationSection.classList.toggle("hidden", !isEffectBeautification);
  elements.textureEnhancementSection.classList.toggle("hidden", !isTextureEnhancement);
  elements.emptyRoomTypeSection.classList.toggle("hidden", !isEmptyRoom);
  analysisDiagram.setVisible(isAnalysisDiagram);
  if (isAnalysisDiagram) analysisDiagram.load();
  emptyRoomType.setFeatureMode(featureMode);
  elements.styleReferenceSection.classList.toggle("hidden", !isDesignModel);
  elements.styleTitle.textContent = isStyleTransfer ? "目标风格" : isEmptyRoom ? "设计风格" : "风格选择";
  elements.whiteModelRenderModeList.setAttribute("aria-label",
    isStyleTransfer ? "风格转换目标风格" : featureMode === "roomRenovation" ? "旧房改造风格选择" : isEmptyRoom ? "空房设计风格选择" : "白模风格选择");
  refinedModel.setVisible(isRefinedModel);
  whiteModelLighting.setVisible(isWhiteModel);
  lightingTransfer.setVisible(featureMode === "lightingTransfer");
  panoramaLighting.setVisible(isPanoramaEnhancement);
  elements.promptSection.classList.toggle(
    "hidden", isAnalysisDiagram || featureMode === "lightingTransfer" || isRefinedModel || isEffectEnhancement || isEffectBeautification || isTextureEnhancement || isPanoramaEnhancement || Boolean(imageTool),
  );
  elements.ratioField.classList.toggle("hidden", Boolean(imageTool));
  if (imageTool) generationCount.setSingleModel(toolCountAvailable, draft?.count);
  elements.qualityField.classList.toggle("hidden", Boolean(imageTool));
  if (imageTool) {
    fluxNegativePrompt.render([], featureMode);
    imageTool.activate();
  } else configurePrimaryModel(draft, navigation || home);
  updateReferenceRequirements();
  referenceUpload.render();
  generationTasks.render();
}
function renderModelSelect() {
  refinedModel.setModels(selectedModels());
  lightingTransfer.setModels(selectedModels());
  modelMultiSelect.render(state.catalog, state.modelKeys);
  renderModelParameterNote(elements.modelNote, state, selectedModel());
}
function configurePrimaryModel(draft = null, preserveResolution = homeChat.active()) {
  if (imageTools.forMode(state.featureMode)) { fluxNegativePrompt.render([], state.featureMode); imageTools.forMode(state.featureMode).activate(); return; }
  if (homeChat.active() && state.featureMode === "free") state.modelKeys = homeChat.models(state.catalog, state.checkedModels);
  if (!selectedModel()) { fluxNegativePrompt.render([], state.featureMode); renderModelSelect(); return; }
  const model = selectedModel();
  renderModelSelect();
  fluxNegativePrompt.render(state.featureMode === "lightingTransfer" || state.featureMode === "refinedModel" && refinedModel.usesReference() ? [] : state.modelKeys, state.featureMode);
  generationCount.setSingleModel(state.modelKeys.length === 1, draft?.count);
  updateReferenceRequirements();
  generationSize.configure({ preserveResolution, draft });
  renderQualityControl(elements, model, draft?.quality);
  generationSize.renderSummary();
  referenceUpload.render();
}
function selectModels(modelKeys) {
  state.modelKeys = refinedModelSelection.chooseByUser(state.featureMode, modelKeys);
  configurePrimaryModel();
}
const draftContext = () => ({ elements, state, homeChat, imageTools, referenceUpload, styleReferenceUpload,
  activeLighting, selectedModel, generationSize, generationCount, fluxNegativePrompt, promptAgentVersionSelect,
  analysisDiagram, emptyRoomType, emptyRoomAnnotation, whiteModelRenderMode, whiteModelLighting, panoramaLighting, refinedModel, effectBeautification, lightingTransfer,
  selectModels, selectPromptAgent, configurePrimaryModel, isDesignPromptFlow, showToast,
  refresh: generationActions.refresh, view: generationTasks.view,
  selectFeature: mode => homeChat.active()
    ? selectComposerFeature({ featureMode: mode, label: elements.featureModeButtons.find(button => button.dataset.featureMode === mode)?.textContent.trim() || "" })
    : selectFeatureMode(mode, { navigation: true }),
});
function updatePromptCount() { elements.promptCount.textContent = `${elements.promptInput.value.length} / 8000`; }
function setApiConnectionState(connected) {
  if (state.connected !== connected) generationActions.clearReusable();
  state.connected = connected;
  styleDnaChat.setConnected(connected);
  renderConnectionAvailability(elements, connected, state.catalog);
  generationTasks.render();
}
const updateWorkspaceIdle = bindWorkbenchIdle({ elements, state, selectedModel, referenceImages,
  isReading: () => referenceUpload?.isReading() ?? false, imageTool: imageTools.forMode, analysisReferenceCount: analysisDiagram.referenceCount });

const generationDraft = bindWorkbenchGenerationDraft(draftContext);
const generationResults = bindGenerationResults({ api, showToast, omitFailedCards: homeChat.active,
  canReuse: generationDraft.canReuse, onReuse: generationDraft.reuse,
  resultInput: generationDraft.savedInput, onCheckTask: () => void generationTasks.check(),
  onEmpty: updateWorkspaceIdle,
});
const generationTasks = bindGenerationTaskController({
  api, generationResults,
  getFeatureMode: () => state.featureMode,
  canPresent: () => !aiRenderStudioHost.isActive(),
  canShowTask: task => !homeChat.active() || homeChat.nativeActive() || homeChat.owns(task),
  async restoreResult(task, job) {
    const comparisonImage = await generationDraft.restore(task);
    if (comparisonImage || task.featureMode !== "refinedModel" || !job.result?.outcomes?.length) return { comparisonImage };
    const { recovery } = await api(`/api/generation-jobs/${encodeURIComponent(task.jobId)}/recovery`);
    return recovery ? generationDraft.restoreArchive(task, recovery, job) : null;
  },
  onBusy(busy, { view, task, running, submitting }) {
    generationActions.setBusy(busy);
    imageTools.setStage(view.stage, task, { submitting, needsCheck: view.feedback?.kind === "unconfirmed" });
    emptyRoomAnnotation.setStage(view.stage, task);
    if (homeChat.active()) homeChat.task(view, task, running);
  },
});
const selectComposerFeature = bindHomeComposerFeatures({
  homeChat, host: aiRenderStudioHost, state, view: generationTasks.view, render: generationTasks.render, selectFeatureMode,
});
const modelMultiSelect = bindModelMultiSelect({
  container: elements.modelSelect,
  onChange: selectModels,
  onMessage: showToast,
  presentOption: (model) => state.featureMode === "panoramaEnhancement" && !panoramaModelSelectable(model)
    ? { label: `${model.label} · 不支持 2:1`, selectable: false }
    : describeFinalModelOption(model),
});
async function checkAvailableModels() {
  if (!state.connected) return;
  try {
    const body = await api("/api/check-models", { method: "POST" });
    state.availablePromptAgents = new Map(
      body.agentModels.map((model) => [model.id, model]),
    );
    styleDnaChat.setAvailability(body.agentModels);
    const selectedAgent = selectedPromptAgentModel();
    if (!state.availablePromptAgents.get(selectedAgent?.id)?.selectable) {
      const fallback = body.agentModels.find((model) => model.selectable);
      if (fallback) state.promptAgentModelKey = fallback.key;
    }
    const availableAgentCount = body.agentModels.filter(
      (model) => model.selectable,
    ).length;
    elements.modelAvailability.textContent = finalModelCatalogStatus(body.models);
    elements.promptAgentAvailability.textContent = `${availableAgentCount} / ${body.agentModels.length} 可选`;
    elements.modelAvailability.classList.add("ready");
    elements.promptAgentAvailability.classList.add("ready");
    renderPromptAgentModels();
    state.checkedModels = body.models;
    state.modelKeys = refinedModelSelection.forFeature(state.featureMode, state.modelKeys, state.catalog, body.models);
    configurePrimaryModel();
  } catch (error) {
    elements.modelAvailability.textContent = "检查失败";
    elements.promptAgentAvailability.textContent = "检查失败";
    elements.modelAvailability.classList.remove("ready");
    elements.promptAgentAvailability.classList.remove("ready");
    showToast(error.message);
  }
}
function resetModelAvailability() {
  state.availablePromptAgents.clear();
  state.checkedModels = null;
  styleDnaChat.setAvailability([]);
  renderPromptAgentModels();
  if (homeChat.active()) configurePrimaryModel();
  else renderModelSelect();
}
async function generate({ forcePromptRegeneration = false, homePrompt } = {}) {
  if (aiRenderStudioHost.isActive()) return;
  const featureMode = state.featureMode;
  if (generationTasks.view(featureMode).blocksStart) {
    if (featureMode === "imageMaskFill") imageTools.showMaskTask();
    return;
  }
  const freePrompt = homePrompt ?? (homeChat.active() && featureMode === "free" ? homeChat.lastPrompt() : elements.promptInput.value.trim());
  const unavailableReason = generationUnavailableReason();
  if (unavailableReason) { showToast(unavailableReason); return; }
  const imageTool = imageTools.forMode(featureMode);
  const markDraft = imageTool?.markDraft?.();
  const localImageRequest = Boolean(imageTool);
  if (!state.larkReady && featureMode !== "imageUpscale") {
    connectionCenter.open();
    showToast("飞书同步合同未通过，已阻止生成");
    return;
  }
  const models = localImageRequest ? [imageTool.currentItem()] : selectedModels();
  const whiteModelRequest = featureMode === "whiteModel";
  const emptyRoomRequest = isEmptyRoomDesign(featureMode);
  const styleTransferRequest = featureMode === "styleTransfer";
  const designPromptRequest = whiteModelRequest || emptyRoomRequest || styleTransferRequest;
  const refinedModelRequest = featureMode === "refinedModel";
  const effectEnhancementRequest = featureMode === "effectEnhancement";
  const effectBeautificationRequest = featureMode === "effectBeautification";
  const textureEnhancementRequest = featureMode === "textureEnhancement";
  const lightingTransferRequest = featureMode === "lightingTransfer";
  const panoramaEnhancementRequest = featureMode === "panoramaEnhancement";
  const roomTypeValidation = emptyRoomRequest ? emptyRoomType.validation() : null;
  if (roomTypeValidation?.message) {
    if (homeChat.active()) homeChat.revealParameters("emptyRoomTypeSection");
    emptyRoomType.focusInvalid();
    showToast(roomTypeValidation.message);
    return;
  }
  const requiresOneApi = designPromptRequest || models.some(
    (model) => model.provider !== "comfyui");
  if (!state.connected && requiresOneApi) {
    connectionCenter.open({ focusApi: true });
    return;
  }
  if (models.length < 1) {
    showToast("请至少选择 1 个出图模型");
    return;
  }
  if (localImageRequest) {
    if (!imageTool.isAvailable(markDraft)) {
      showToast(imageTool.availabilityReason?.(markDraft) || "ComfyUI 当前不可用，请检查工作流服务");
      return;
    }
    if (referenceImages().length !== 1) {
      showToast("图片处理需要且只允许 1 张待处理图片");
      return;
    }
  }
  if (localImageRequest && imageTool.validate?.(markDraft)?.message) { showToast(imageTool.validate(markDraft).message); return; }
  if (designPromptRequest) {
    const renderMode = whiteModelRenderMode.current();
    if (!renderMode.available) {
      showToast(renderMode.reason || (styleTransferRequest ? "请选择平台风格，或上传风格参考图" : "飞书智能默认 Agent 暂不可用"));
      return;
    }
    if (renderMode.mode === "style-dna") {
      if (!promptAgentVersionSelect.value()) {
        showToast(styleTransferRequest ? "飞书风格转换融合 Agent 没有可用的已上架版本" : featureMode === "roomRenovation" ? "飞书旧房风格融合 Agent 没有可用的已上架版本" : emptyRoomRequest
          ? "飞书空房风格融合 Agent 没有可用的已上架版本"
          : "飞书场景融合 Agent 没有可用的已上架版本");
        return;
      }
      if (!renderMode.style) {
        showToast("飞书风格库没有可用的已上架 Style DNA");
        return;
      }
    }
    const sourceError = designSourceValidation(featureMode, referenceImages().length);
    if (sourceError) {
      showToast(sourceError);
      return;
    }
  }
  if (refinedModelRequest) {
    if (refinedModel.validation()) {
      showToast(refinedModel.validation());
      return;
    }
    if (referenceImages().length !== 1) {
      showToast("精模渲染需要且只允许 1 张带材质模型图");
      return;
    }
  }
  if (panoramaEnhancementRequest && panoramaLighting.validation()) { showToast(panoramaLighting.validation()); return; }
  if (panoramaEnhancementRequest && selectedSourceImage() && selectedSourceImage().width !== selectedSourceImage().height * 2) { showToast("请上传2:1等距柱状全景图"); return; }
  if ((lightingTransferRequest || effectEnhancementRequest || effectBeautificationRequest || textureEnhancementRequest || panoramaEnhancementRequest)
    && referenceImages().length !== 1) {
    showToast(panoramaEnhancementRequest
      ? "全景图美化需要且只允许 1 张待美化全景图"
      : `${lightingTransferRequest ? "光影转换" : textureEnhancementRequest ? "质感增强" : effectEnhancementRequest ? "效果图氛围转换" : "效果图美化"}需要且只允许 1 张效果图`);
    return;
  }
  if (
    featureMode === "free" &&
    models.some((model) => model.requiresReferenceImage) &&
    referenceImages().length !== 1
  ) {
    const required = models.find((model) => model.requiresReferenceImage);
    showToast(`${required.label} 需要且只允许 1 张参考图`);
    return;
  }
  if (
    featureMode === "free" &&
    models.some((model) => model.provider !== "comfyui") &&
    freePrompt.length < 3
  ) {
    if (!homeChat.active()) elements.promptInput.focus();
    showToast("请先输入至少 3 个字符的提示词");
    return;
  }
  const promptIdentity = designPromptRequest
    ? generationActions.currentIdentity()
    : null;
  const loadingCopy = localImageRequest ? imageTool.loadingCopy() : generationLoadingCopy({
    designPromptRequest,
    emptyRoomRequest,
    styleTransferRequest,
    effectEnhancementRequest,
    featureMode,
    effectBeautificationRequest,
    effectBeautificationSelections: effectBeautification.selections(),
    textureEnhancementRequest,
    lightingTransferRequest,
    panoramaEnhancementRequest,
    panoramaLightingSelections: panoramaLighting.getSelections(),
    forcePromptRegeneration,
    generationCount: generationCount.value(),
    models,
    refinedModelRequest,
    refinedPrompt: elements.refinedPromptInput.value.trim(),
    ...refinedModel.requestFields(),
    renderMode: whiteModelRenderMode.current().mode,
    styleReferenceCount: styleReferenceImages().length,
  });
  const generationItems = localImageRequest
    ? generationItemsForSelection(models, state.generationFeatureCapabilities?.[featureMode]?.multipleOutputs ? generationCount.value() : 1)
    : panoramaEnhancementRequest ? panoramaItemsForSelection(models, generationCount.value(), panoramaLighting.getSelections())
    : effectBeautificationRequest ? beautificationItemsForSelection(generationItemsForSelection(models, generationCount.value()), effectBeautification.selections())
    : generationItemsForSelection(models, generationCount.value(), refinedModelRequest ? refinedModel.selections() : null);
  const sourceImage = selectedSourceImage();
  const task = createGenerationTask({ featureMode, loadingLabel: loadingCopy, models: generationItems });
  let request;
  try {
    const baseInput = localImageRequest ? null : workbenchGenerationInput(draftContext(), freePrompt);
    const batchId = generationItems.length > 1 ? crypto.randomUUID().replaceAll("-", "") : null;
    request = localImageRequest ? imageTool.jobRequest({ image: sourceImage, jobId: task.jobId, annotationDraft: markDraft })
      : buildGenerationJobRequest({ baseInput, batchId, featureMode,
        forcePromptRegeneration: designPromptRequest && forcePromptRegeneration, jobId: task.jobId, models: generationItems, sourceImage });
    if (localImageRequest && generationItems.length > 1) Object.assign(request, { imageCount: generationItems.length, batchId });
    const comparisonImage = featureMode === "imageOutpaint" ? null : sourceImage;
    const savedDraft = generationDraft.remember(request, baseInput, generationItems, comparisonImage);
    if (homeChat.active()) {
      homeChat.start(task.jobId, imageTool?.chatMessage?.(markDraft) || (homePrompt ?? (featureMode === "free" ? freePrompt : homeChat.promptText())),
        generationTasks.view(featureMode), homePrompt !== undefined || Boolean(markDraft), markDraft);
    }
    if (!generationTasks.start(task, { comparisonImage })) return;
    await savedDraft;
  } catch (error) {
    if (generationTasks.task(featureMode)?.jobId === task.jobId) generationTasks.showUnsubmittedError(task, error.message);
    else showToast(error.message);
    return;
  }
  const job = await generationTasks.submit(task, request);
  if (designPromptRequest && job?.result?.outcomes?.some(outcome => outcome.status === "fulfilled")) generationActions.markReusable(promptIdentity);
}
function generationUnavailableReason() {
  if (state.featureMode === "imageUpscale") return imageUpscale.availabilityReason();
  if (state.featureMode === "analysisDiagram") {
    if (!state.generationFeatureCapabilities?.analysisDiagram?.larkTemplates) return state.generationFeatureModes === null
      ? "正在加载分析图配置…" : "请重启工作台以加载飞书分析图模板";
    const required = analysisDiagram.referenceCount();
    const error = analysisDiagram.availabilityReason() || analysisReferenceValidation(referenceImages().length, required)
      || (selectedModels().some(model => model.maxReferenceImages < required) ? "请选择支持两张参考图的出图模型" : null);
    if (error) return error;
  }
  const emptyRoomReason = state.featureMode === "emptyRoom" ? emptyRoomAnnotation.validation() || whiteModelRenderMode.unavailableReason() : null;
  return emptyRoomReason || generationSize.unavailableReason(selectedModels())
    || generationFeatureUnavailableReason(state.featureMode, state.generationFeatureModes, selectedModels())
    || (state.featureMode === "lightingTransfer" ? lightingTransfer.validation() : state.featureMode === "refinedModel" ? refinedModel.validation()
      : state.featureMode === "whiteModel" ? whiteModelLighting.validation()
      : state.featureMode === "effectBeautification" ? effectBeautification.validation()
        || (effectBeautification.selections().length > 1 && state.generationFeatureCapabilities?.effectBeautification?.multipleLightingSelections !== true
          ? "当前服务尚未支持美化光影多选，请重新启动工作台" : null)
        || (effectBeautification.requiresOriginalPrompt() && !state.effectBeautificationPrompt.available
          ? state.effectBeautificationPrompt.reason || "效果图美化 Prompt 不可用，请刷新飞书配置" : null)
      : state.featureMode === "textureEnhancement" && !effectEnhancementPromptStatus(state.textureEnhancementPrompt).ready ? state.textureEnhancementPrompt.reason || "未读取到质感增强的上架 Prompt，请刷新飞书配置"
      : state.featureMode === "panoramaEnhancement" ? panoramaLighting.validation() : null);
}
const generationActions = bindGenerationActions({
  getUnavailableReason: () => generationTasks.view().feedback?.actionLabel ? "请先检查现有任务" : generationUnavailableReason(),
  onStateChange: homeChat.refreshAction,
  getPromptIdentity: () => workbenchPromptIdentity(draftContext()),
  onGenerate: () => void generate(),
  onRegenerate: () => void generate({ forcePromptRegeneration: true }),
});
const whiteModelRenderMode = bindWhiteModelRenderMode({
  availability: elements.styleAvailability,
  note: elements.styleNote,
  root: elements.whiteModelRenderModeList,
  smartDefaultAvailable: false,
  onChange() {
    if (isDesignPromptFlow()) selectFeatureMode(state.featureMode);
    generationActions.clearReusable();
  },
});
const styleDnaChat = bindStyleDnaChat({
  api,
  onConnectionRequired() {
    connectionCenter.open({ focusApi: true });
  },
  showToast,
});
const connectionCenter = bindConnectionCenter({
  api,
  onApiConnected: async () => { await Promise.all([checkAvailableModels(), imageTools.refreshOutpaint(), imageTools.refreshMultiAngle(), imageTools.refreshMaskFill(), imageTools.refreshRelight()]); },
  onApiDisconnected: () => { resetModelAvailability(); void imageTools.refreshOutpaint(); void imageTools.refreshMultiAngle(); void imageTools.refreshMaskFill(); void imageTools.refreshRelight(); },
  onApiStateChange: session => setApiConnectionState(session.connected),
  onLarkReady: async () => {
    await loadConfiguration();
  },
  onLarkStateChange(setup) {
    state.larkReady = Boolean(setup?.ready);
  },
  showToast,
});
async function initialize() {
  const initialFeature = new URLSearchParams(window.location.search).get("feature");
  if (!initialFeature) selectFeatureMode("free", { home: true });
  else selectFeatureMode(elements.featureModeButtons.some(button => button.dataset.featureMode === initialFeature) ? initialFeature : state.featureMode);
  generationTasks.resume();
  const [catalogBody, sessionBody, imageUpscaleConfig, imageOutpaintConfig, multiAngleConfig, maskFillConfig, relightConfig] =
    await loadWorkbenchStartup({ api, loadConnection: () => connectionCenter.load({ autoOpen: Boolean(initialFeature) }), configureRelight: imageTools.relight.configure });
  state.catalog = catalogBody.models;
  homeChat.setReady(true);
  state.generationFeatureModes = catalogBody.generationFeatureModes;
  state.generationFeatureCapabilities = catalogBody.generationFeatureCapabilities;
  panoramaLighting.setCapabilities(catalogBody.generationFeatureCapabilities);
  whiteModelLighting.setCapabilities(catalogBody.generationFeatureCapabilities);
  effectBeautification.setCapabilities(catalogBody.generationFeatureCapabilities);
  state.promptAgentCatalog = catalogBody.agentModels;
  state.referencePolicy = catalogBody.referenceImage;
  refinedModel.setPolicy(state.referencePolicy);
  lightingTransfer.setPolicy(state.referencePolicy);
  imageUpscale.configure(imageUpscaleConfig);
  imageOutpaint.configure(imageOutpaintConfig);
  imageTools.multiAngle.configure(multiAngleConfig);
  imageTools.maskFill.configure(maskFillConfig);
  imageTools.relight.configure(relightConfig);
  emptyRoomType.setOptions(catalogBody.emptyRoomTypes, catalogBody.emptyRoomTypeDetailMaxLength, catalogBody.emptyRoomFurniture, catalogBody.otherFurnitureMaxLength);
  styleDnaChat.setCatalog(catalogBody.agentModels);
  renderPromptAgentModels();
  selectFeatureMode(state.featureMode);
  await loadConfiguration();
  referenceUpload.render();
  styleReferenceUpload.render();
  updatePromptCount();
  setApiConnectionState(sessionBody.connected);
  if (sessionBody.connected) await checkAvailableModels();
}
for (const button of elements.featureModeButtons) {
  button.addEventListener("click", () => selectFeatureMode(button.dataset.featureMode, { navigation: true }));
}
elements.promptAgentModelSelect.addEventListener("change", (event) => {
  selectPromptAgent(event.target.value);
  generationActions.refresh();
});
const loadConfiguration = bindConfigRefresh({
  api, environmentEffect,
  onRefinedLighting(config) { refinedModel.setLightingConfig(config); lightingTransfer.setLightingConfig(config); panoramaLighting.configure(config); whiteModelLighting.setLightingConfig(config); effectBeautification.setLightingConfig(config); generationActions.refresh(); },
  onLightingTransferPrompt(config) { lightingTransfer.setPromptConfig(config); },
  onEffectBeautificationPrompt(config) { state.effectBeautificationPrompt = config; },
  onTextureEnhancementPrompt(config) { state.textureEnhancementPrompt = config; generationActions.refresh(); },
  onEmptyRoom(config) {
    state.emptyRoomConfig = config;
    if (state.featureMode === "emptyRoom") {
      whiteModelRenderMode.setSmartDefault(config.smartDefault);
      selectFeatureMode(state.featureMode);
    }
    generationActions.clearReusable();
  },
  onRoomRenovation(config) {
    state.roomRenovationConfig = config;
    if (state.featureMode === "roomRenovation") selectFeatureMode("roomRenovation");
    generationActions.clearReusable();
  },
  onStyleTransfer(config) {
    state.styleTransferConfig = config;
    if (state.featureMode === "styleTransfer") selectFeatureMode("styleTransfer");
    generationActions.clearReusable();
  },
  onPromptAgentVersions(config) {
    state.fusionPromptConfig = config;
    if (state.featureMode === "whiteModel") renderActivePromptAgentVersions();
    generationActions.clearReusable();
  },
  onSmartDefault(config) {
    state.smartDefaultConfig = config;
    if (state.featureMode === "whiteModel") {
      whiteModelRenderMode.setSmartDefault(config);
      selectFeatureMode("whiteModel");
    }
    generationActions.clearReusable();
  },
  onStyles(styles) {
    whiteModelRenderMode.setStyles(styles);
    generationActions.clearReusable();
  },
  onRefinedPromptVersions(config) {
    refinedModel.setPromptConfig(config);
  },
  showToast,
});
referenceUpload = bindReferenceUpload({
  count: elements.referenceCount,
  dropZone: elements.referenceDropZone,
  getLimit: referenceLimit,
  getPolicy: () => imageTools.forMode(state.featureMode)?.inputPolicy?.(state.referencePolicy) || state.referencePolicy,
  getSubject: () => referenceSubject(state.featureMode), getScope: () => state.featureMode,
  input: elements.referenceInput,
  list: elements.referenceList,
  onReadState: updateWorkspaceIdle,
  onChange({ images, previousImages }) {
    homeChat.refs(images);
    emptyRoomAnnotation.syncWorkspace({ reveal: images[0]?.id !== previousImages[0]?.id });
    updateWorkspaceIdle();
    generationActions.refresh();
    if (imageTools.forMode(state.featureMode)) imageTools.forMode(state.featureMode).renderSummary();
    else if (selectedModel()) {
      generationSize.configure({ preserveResolution: true });
      generationSize.renderSummary();
    }
  },
  showToast,
});
styleReferenceUpload = bindReferenceUpload({
  count: elements.styleReferenceCount,
  dropZone: elements.styleReferenceDropZone,
  getLimit: () => 1,
  getPolicy: () => state.referencePolicy,
  getSubject: () => "风格参考图", getScope: () => state.featureMode,
  input: elements.styleReferenceInput,
  list: elements.styleReferenceList,
  onChange() {
    if ((isEmptyRoomDesign(state.featureMode) || state.featureMode === "styleTransfer")) selectFeatureMode(state.featureMode);
    generationActions.refresh();
  },
  showToast,
});
elements.retryButton.addEventListener("click", () => {
  const view = generationTasks.view();
  if (view.feedback?.actionLabel) void generationTasks.check();
  else if (view.retry) void generationDraft.retry(generationTasks.task, generate);
});
elements.promptInput.addEventListener("input", () => {
  updatePromptCount();
  generationActions.refresh();
});
elements.promptAgentVersionSelect.addEventListener("change", generationActions.refresh);
elements.effectTimeSelect.addEventListener("change", generationActions.refresh);
elements.effectWeatherSelect.addEventListener("change", generationActions.refresh);
elements.ratioSelect.addEventListener("change", () => {
  state.ratioMode = elements.ratioSelect.value === SOURCE_ASPECT_OPTION ? "auto" : "manual";
  generationSize.configure({ preserveResolution: true });
  generationSize.renderSummary();
});
elements.resolutionSelect.addEventListener("change", () => {
  if (imageTools.forMode(state.featureMode)) imageTools.forMode(state.featureMode).renderSummary();
  else generationSize.renderSummary();
  generationActions.refresh();
});
initialize().catch((error) => {
  if (homeChat.active()) homeChat.showStartupError();
  generationResults.showError(`工作台初始化失败：${error.message}`);
  document.documentElement.classList.replace("feature-workspace-pending", "feature-workspace-error");
});
