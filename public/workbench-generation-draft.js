/**
 * [INPUT]: 依赖生图任务 ID、冻结的送模请求、本机草稿缓存、工作台原表单及图片和独立工具控制器
 * [OUTPUT]: 冻结设计提示词身份、成片原图与参数，从提交快照恢复空房图形与色组、分析图模板或实际提交的二次编辑标注，支持标注任务重试
 * [POS]: public 的主工作台和首页对话共用参数复用，提交仍走原生成入口
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { buildGenerationInput } from "./generation-input.js?v=5";
import { createGenerationDraftStore } from "./generation-draft-store.js";
import { isEmptyRoomDesign } from "./room-renovation.js";
import { MASK_FILL_ANNOTATION_MODE } from "./image-mask-fill-geometry.js";

export function workbenchGenerationInput(context, freePrompt) {
  const { state, elements, analysisDiagram, lightingTransfer, effectBeautification, panoramaLighting, refinedModel,
    whiteModelRenderMode, whiteModelLighting, emptyRoomType, emptyRoomAnnotation, fluxNegativePrompt, promptAgentVersionSelect,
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
    emptyRoomAnnotations: emptyRoomAnnotation.value(),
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

export function workbenchPromptIdentity({ state, elements, emptyRoomType, emptyRoomAnnotation,
  referenceUpload, styleReferenceUpload, whiteModelRenderMode, promptAgentVersionSelect, whiteModelLighting }) {
  const renderMode = whiteModelRenderMode.current();
  return JSON.stringify([
    state.featureMode,
    isEmptyRoomDesign(state.featureMode) ? emptyRoomType.requestFields() : null,
    emptyRoomAnnotation.value(),
    referenceUpload?.images().map(image => image.id) || [],
    styleReferenceUpload?.images().map(image => image.id) || [],
    renderMode.mode, renderMode.styleCode, renderMode.agentVersion,
    elements.promptInput.value.trim(), state.promptAgentModelKey, promptAgentVersionSelect.value(),
    state.featureMode === "whiteModel" ? whiteModelLighting.value() : null,
  ]);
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

  function submittedMarks(request) {
    const input = request?.items?.[0]?.input;
    if (request?.featureMode !== "imageMaskFill" || input?.maskFillMode !== MASK_FILL_ANNOTATION_MODE) return null;
    return { prompt: input.prompt, annotations: input.annotations };
  }

  async function markEditForJob(jobId) {
    if (!jobId) return null;
    const saved = drafts.get(jobId) || await store.get(jobId).catch(() => null);
    const draft = submittedMarks(saved?.request);
    return draft ? { draft, source: saved.comparisonImage } : null;
  }

  async function retry(getTask, submit) {
    const { state, imageTools, referenceUpload, showToast } = getContext();
    const mode = state.featureMode;
    if (mode !== "imageMaskFill") return submit();
    const jobId = getTask(mode)?.jobId;
    const saved = await markEditForJob(jobId);
    if (state.featureMode !== mode || jobId !== getTask(mode)?.jobId) return;
    if (saved && (!imageTools.maskFill.isMarkEdit() || saved.source?.dataUrl !== referenceUpload.images()[0]?.dataUrl)) {
      showToast("请返回标注改图并选回原图，再重试这次修改");
      return;
    }
    return saved ? submit({ annotationDraft: saved.draft }) : submit();
  }

  function remember(request, baseInput, items, comparisonImage) {
    const context = getContext();
    const mode = context.state.featureMode;
    const native = context.imageTools.forMode(mode);
    if (native && !native.restoreDraft && !native.restore) return;
    const draft = { mode, request, baseInput, items, comparisonImage, nativeDraft: native?.captureDraft?.(submittedMarks(request) ?? undefined),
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
      if (draft.mode === "emptyRoom") context.emptyRoomAnnotation.restore(resolved.emptyRoomAnnotations);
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

  return { remember, restore, restoreArchive, savedInput, markEditForJob, retry, canReuse, reuse };
}
