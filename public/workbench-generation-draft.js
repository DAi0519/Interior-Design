/**
 * [INPUT]: 依赖生图任务 ID、冻结的送模请求、工作台原表单及图片和独立工具控制器
 * [OUTPUT]: 从成功结果恢复对应任务的参考图、用户正文、模型规格和功能参数
 * [POS]: public 的主工作台和首页对话共用参数复用，提交仍走原生成入口
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { buildGenerationInput } from "./generation-input.js";
import { isEmptyRoomDesign } from "./room-renovation.js";

export function workbenchGenerationInput(context, freePrompt) {
  const { state, elements, lightingTransfer, effectBeautification, panoramaLighting, refinedModel,
    whiteModelRenderMode, whiteModelLighting, emptyRoomType, fluxNegativePrompt, promptAgentVersionSelect,
    generationSize, activeLighting, selectedModel, referenceUpload, styleReferenceUpload } = context;
  return buildGenerationInput({
    effectBeautification: effectBeautification.value(),
    effectBeautificationLighting: effectBeautification.lightingValue(),
    effectBeautificationPromptVersion: state.effectBeautificationPrompt.version,
    textureEnhancementPromptVersion: state.textureEnhancementPrompt.version,
    effectTime: elements.effectTimeSelect.value,
    effectWeather: elements.effectWeatherSelect.value,
    emptyRoomFields: emptyRoomType.requestFields(),
    featureMode: state.featureMode,
    model: selectedModel(),
    negativePrompt: fluxNegativePrompt.value(),
    prompt: { free: freePrompt, refined: elements.refinedPromptInput.value.trim(),
      panorama: panoramaLighting.requestFields().prompt, lightingTransfer: lightingTransfer.promptValue() },
    promptAgentModelKey: state.promptAgentModelKey,
    promptAgentVersion: promptAgentVersionSelect.value(),
    promptVersion: refinedModel.promptVersion(),
    ...activeLighting().requestFields(),
    ...whiteModelLighting.requestFields(state.featureMode),
    panoramaLighting: panoramaLighting.requestFields().panoramaLighting,
    quality: elements.qualitySelect.value,
    ratio: generationSize.selectedRatio(),
    ratioMode: referenceUpload.images().length ? state.ratioMode : "manual",
    referenceImages: referenceUpload.images(),
    renderMode: whiteModelRenderMode.current(),
    resolution: elements.resolutionSelect.value,
    styleReferenceImages: styleReferenceUpload.images(),
  });
}

function setField(field, value, event = "change") {
  field.value = String(value ?? "");
  field.dispatchEvent(new Event(event, { bubbles: true }));
}

export function bindWorkbenchGenerationDraft(getContext) {
  const drafts = new Map();
  function canReuse({ jobId }) { return drafts.has(jobId); }

  function remember(request, baseInput, items) {
    const context = getContext();
    const mode = context.state.featureMode;
    const native = context.imageTools.forMode(mode);
    if (native && !native.restoreDraft && !native.restore) return;
    drafts.set(request.jobId, { mode, request, baseInput, items, nativeDraft: native?.captureDraft?.(),
      references: context.referenceUpload.images(), styles: context.styleReferenceUpload.images(),
      count: context.generationCount.value(),
      lighting: context.activeLighting().requestFields(),
      agentVersion: context.promptAgentVersionSelect.value(),
    });
    if (drafts.size > 24) drafts.delete(drafts.keys().next().value);
  }

  function reuse({ jobId, outcome }) {
    const draft = drafts.get(jobId);
    if (!draft) return;
    const context = getContext();
    const { state, elements, homeChat, imageTools, view, showToast } = context;
    if (view(state.featureMode).stage === "loading" || view(draft.mode).stage === "loading") {
      showToast("请等当前任务完成后再复用参数");
      return;
    }
    context.selectFeature(draft.mode);
    context.referenceUpload.restore(draft.references);
    const native = imageTools.forMode(draft.mode);
    const item = draft.items[outcome.index ?? 0];
    if (native) {
      const input = { ...draft.request.sharedInput, ...draft.request.items[0]?.input };
      if (native.restoreDraft) native.restoreDraft(draft.nativeDraft ?? input);
      else native.restore(input);
      if (state.generationFeatureCapabilities?.[draft.mode]?.multipleOutputs) context.generationCount.setSingleModel(true, draft.count);
      imageTools.showPreview(draft.mode);
    } else {
      const saved = draft.baseInput;
      const resolved = { ...saved, ...draft.request.items[outcome.index ?? 0]?.input };
      const modelKey = item?.key || saved.modelKey;
      if (homeChat.active() && draft.mode === "free") homeChat.restoreFreeDraft({ prompt: saved.prompt, modelKey });
      context.styleReferenceUpload.restore(draft.styles);
      context.selectModels([modelKey]);
      if (context.isDesignPromptFlow()) {
        context.whiteModelRenderMode.restore({ mode: saved.renderMode, styleCode: saved.styleCode });
        context.selectPromptAgent(saved.promptAgentModelKey);
        if (draft.agentVersion) setField(elements.promptAgentVersionSelect, draft.agentVersion);
      }
      if (isEmptyRoomDesign(draft.mode)) context.emptyRoomType.restore(saved);
      if (draft.mode === "whiteModel") context.whiteModelLighting.setValue(saved.whiteModelLighting);
      if (draft.mode === "effectBeautification" && item?.beautificationSelection) context.effectBeautification.restoreSelections([item.beautificationSelection]);
      if (draft.mode === "panoramaEnhancement") context.panoramaLighting.restore(item?.panoramaLightingSelection ? [item.panoramaLightingSelection] : [], saved.prompt);
      if (draft.mode === "lightingTransfer") context.lightingTransfer.restore(draft.lighting, saved.prompt);
      if (draft.mode === "refinedModel") {
        context.refinedModel.restore({ ...draft.lighting, refinedLighting: item?.lightingSelection || draft.lighting.refinedLighting,
          promptVersion: resolved.promptVersion });
        setField(elements.refinedPromptInput, saved.prompt, "input");
      } else if (!["panoramaEnhancement", "lightingTransfer"].includes(draft.mode)) {
        setField(elements.promptInput, saved.prompt, "input");
      }
      if (draft.mode === "effectEnhancement") {
        setField(elements.effectTimeSelect, saved.effectTime);
        setField(elements.effectWeatherSelect, saved.effectWeather);
      }
      setField(document.querySelector("#negativePromptInput"), saved.negativePrompt, "input");
      state.ratioMode = saved.ratioMode;
      context.configurePrimaryModel({ ratio: resolved.ratio, resolution: resolved.resolution,
        quality: resolved.quality, count: draft.count });
    }
    context.refresh();
    showToast("已复用素材和参数");
  }

  return { remember, canReuse, reuse };
}
