/**
 * [INPUT]: 依赖生图任务 ID、冻结的送模请求、本机草稿缓存、工作台原表单及图片和独立工具控制器
 * [OUTPUT]: 为成功结果保留任务对比原图、用户正文和规格，复用时恢复分析图类型、风格和色板
 * [POS]: public 的主工作台和首页对话共用参数复用，提交仍走原生成入口
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { buildGenerationInput } from "./generation-input.js?v=3";
import { createGenerationDraftStore } from "./generation-draft-store.js";
import { isEmptyRoomDesign } from "./room-renovation.js";

export function workbenchGenerationInput(context, freePrompt) {
  const { state, elements, analysisDiagram, lightingTransfer, effectBeautification, panoramaLighting, refinedModel,
    whiteModelRenderMode, whiteModelLighting, emptyRoomType, fluxNegativePrompt, promptAgentVersionSelect,
    generationSize, activeLighting, selectedModel, referenceUpload, styleReferenceUpload } = context;
  return buildGenerationInput({
    analysisDiagram: state.featureMode === "analysisDiagram" ? analysisDiagram.value() : undefined,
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

export function bindWorkbenchGenerationDraft(getContext, { store = createGenerationDraftStore() } = {}) {
  const drafts = new Map();
  function canReuse({ jobId, outcome }) {
    const draft = drafts.get(jobId);
    return Boolean(draft && (!draft.archived || draft.archived.has(outcome?.value?.sync?.generationId)));
  }

  function cache(jobId, draft) {
    drafts.set(jobId, draft);
    if (drafts.size > 24) drafts.delete(drafts.keys().next().value);
  }

  function remember(request, baseInput, items, comparisonImage) {
    const context = getContext();
    const mode = context.state.featureMode;
    const native = context.imageTools.forMode(mode);
    if (native && !native.restoreDraft && !native.restore) return;
    const draft = { mode, request, baseInput, items, comparisonImage, nativeDraft: native?.captureDraft?.(),
      references: context.referenceUpload.images(), styles: context.styleReferenceUpload.images(),
      count: context.generationCount.value(),
      lighting: context.activeLighting().requestFields(),
      agentVersion: context.promptAgentVersionSelect.value(),
    };
    cache(request.jobId, draft);
    return store.put(request.jobId, draft).catch(() => {});
  }

  async function restore({ jobId, featureMode }) {
    const draft = drafts.get(jobId) || await store.get(jobId).catch(() => null);
    if (draft?.mode !== featureMode) return null;
    cache(jobId, draft);
    return draft.comparisonImage ?? null;
  }

  function savedInput({ jobId, outcome }) {
    const draft = drafts.get(jobId);
    if (draft?.archived) {
      const entry = draft.archived.get(outcome?.value?.sync?.generationId);
      if (!entry) return {};
      const request = outcome.value.request;
      return { ...request, featureMode: draft.mode, modelKey: outcome.item.key, prompt: entry.sourcePrompt,
        promptVersion: entry.promptVersion, refinedLighting: entry.refinedLighting,
        ratioMode: request.sizeMode?.startsWith("source-") ? "auto" : "manual" };
    }
    return draft ? { ...draft.baseInput, ...draft.request.sharedInput, ...draft.request.items[outcome.index ?? 0]?.input } : {};
  }

  function restoreArchive({ jobId, featureMode }, { source, entries }, job) {
    if (featureMode !== "refinedModel" || !source?.dataUrl || !entries?.length) return null;
    const archived = new Map(entries.map(entry => [entry.generationId, entry]));
    const outcomes = job.result.outcomes.map(outcome => {
      const entry = archived.get(outcome.value?.sync?.generationId);
      if (!entry || outcome.status !== "fulfilled") return outcome;
      return { ...outcome, comparisonImage: source, value: { ...outcome.value, finalPrompt: entry.finalPrompt } };
    });
    cache(jobId, { mode: featureMode, archived, references: [source], styles: [], count: 1 });
    return { job: { ...job, result: { ...job.result, outcomes } } };
  }

  function reuse({ jobId, outcome }) {
    const draft = drafts.get(jobId);
    if (!canReuse({ jobId, outcome })) return;
    const context = getContext();
    const { state, elements, homeChat, imageTools, view, showToast } = context;
    if (view(state.featureMode).stage === "loading" || view(draft.mode).stage === "loading") {
      showToast("请等当前任务完成后再复用参数");
      return;
    }
    context.selectFeature(draft.mode);
    context.referenceUpload.restore(draft.references);
    const native = imageTools.forMode(draft.mode);
    const item = draft.items?.[outcome.index ?? 0];
    if (native) {
      const input = { ...draft.request.sharedInput, ...draft.request.items[0]?.input };
      if (native.restoreDraft) native.restoreDraft(draft.nativeDraft ?? input);
      else native.restore(input);
      if (state.generationFeatureCapabilities?.[draft.mode]?.multipleOutputs) context.generationCount.setSingleModel(true, draft.count);
      imageTools.showPreview(draft.mode);
    } else {
      const resolved = savedInput({ jobId, outcome });
      const saved = draft.baseInput ?? resolved;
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
        context.refinedModel.restore({ ...draft.lighting, refinedLighting: item?.lightingSelection || draft.lighting?.refinedLighting || resolved.refinedLighting,
          promptVersion: resolved.promptVersion });
        setField(elements.refinedPromptInput, saved.prompt, "input");
      } else if (draft.mode === "analysisDiagram") {
        context.analysisDiagram.restore(saved);
        setField(elements.analysisPromptInput, saved.prompt, "input");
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

  return { remember, restore, restoreArchive, savedInput, canReuse, reuse };
}
