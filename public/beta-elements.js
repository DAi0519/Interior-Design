/**
 * [INPUT]: 依赖 Beta 页面中的任务、样本、逐样本二次编辑弹窗和进度表单节点
 * [OUTPUT]: 提供 Beta 工作台使用的控件索引
 * [POS]: public 的 Beta 页面挂接边界，供任务编排及配置、样本和监控控制器消费
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export function readBetaElements(root) {
  return Object.fromEntries([
    "betaConnectionStatus", "featureModeList", "betaForm", "betaEmpty", "betaTaskTitle",
    "betaGenerationActions", "betaConfigScroll", "betaSettingsWait",
    "betaMaskFillClose", "betaMaskFillDialog", "betaMaskFillDone", "betaMaskFillEditor", "betaMaskFillFileName",
    "betaMaskFillNotice", "betaMaskFillTitle", "betaOutputSettings",
    "betaSceneCastFields", "betaSceneCastPeople", "betaSceneCastPet", "betaSceneCastRoles", "betaSceneCastRoleTemplate",
    "commonPromptField", "commonPromptInput", "commonPromptLabel",
    "configStatus", "designFields", "effectFields", "effectTimeSelect", "effectBeautificationFields",
    "effectWeatherSelect", "emptyRoomFields", "freeSharedPromptField", "freeSharedPromptInput",
    "freeReferenceDropZone", "freeReferenceField",
    "freeReferenceInput", "freeReferenceList", "generationProgressBar",
    "generationProgressCount", "generationProgressTrack", "jobProgress",
    "jobProgressBar", "jobProgressCount", "jobProgressLabel", "jobProgressTrack",
    "jobStatus", "modelOptions", "monitorBaseLink",
    "monitorWarnings", "monitorWarningsCount", "monitorWarningsSection", "monitorRefresh", "monitorRetrySync",
    "multiAngleFields", "multiAngleModelField", "multiAngleModelOptions", "multiAngleAzimuth", "multiAngleElevation",
    "multiAngleAzimuthValue", "multiAngleElevationValue", "multiAngleTopDownButton", "multiAngleDistance",
    "negativePromptField", "negativePromptInput", "negativePromptCount", "negativePromptNote", "promptAgentAvailability", "promptAgentModelSelect",
    "ordinaryOutputFields", "outpaintFields", "outpaintWorkflowOptions", "outpaintRatioSelect",
    "outpaintMultipleSelect", "outpaintAvailability", "outputSettingsHint", "taskSettingsSection",
    "upscaleFields", "upscaleWorkflowOptions", "upscaleResolutionField", "upscaleResolutionSelect", "upscaleResolutionNote", "upscaleAvailability",
    "panoramaFields",
    "promptAgentVersionField", "promptAgentVersionSelect", "qualityField", "qualityLabel",
    "qualitySelect", "ratioSelect", "refinedPromptField", "refinedPromptSelect", "refinedRenderFields",
    "renderModeSelect", "resolutionSelect", "roomTypeDetailField",
    "roomTypeDetailInput", "roomTypeSelect", "runButton", "runButtonLabel", "runHint",
    "runSummary", "newBatchButton", "sampleCount", "sampleList", "sampleSetCreatePanel",
    "betaSampleScroll", "betaSampleSearch", "betaSampleSearchField", "betaSampleSearchSummary",
    "sampleSetReadState", "sampleSetReadMessage", "sampleSetReadDetail", "sampleSetRetryRead",
    "sampleSetLibraryPanel", "sampleSetNameInput", "sampleSetSelect",
    "sampleSetSyncStatus",
    "saveSampleSetButton", "cancelSampleSetButton", "newSampleSetButton",
    "sourceFilesDropLabel", "sourceFilesDropZone", "sourceFilesInput", "sourceFilesTitle", "sourceFilesHint",
    "styleField", "styleReferenceDropZone", "styleReferenceField",
    "styleReferenceInput", "styleReferenceList", "styleReferenceTitle", "styleSelect",
    "betaFurnitureFields", "betaFurnitureScenes", "betaFurnitureDirector", "betaFurnitureRefresh",
  ].map(id => [id, root.querySelector(`#${id}`)]));
}
