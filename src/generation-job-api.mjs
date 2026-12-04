/**
 * [INPUT]: 依赖分析图飞书模板目录、上架身份和底图准入、美化六档规范化/白模纯词/光影转换/精模及全景光影版本SHA准备、空房画板标注、独立超分双噪声合同、GPT打光/多光源准入、生成服务、任务注册表、Flux后置超分身份及尺寸规划、模型目录、Schema与JSON读写
 * [OUTPUT]: 提供历史精模归档恢复、分析图目录与模板快照、空房和二次编辑标注准入、图像任务入队/查询及模型、工作流、逐张结果和归档身份。
 * [POS]: src 的日常生图 HTTP 适配层，从 server.mjs 抽离以给 Beta跑图独立 API 留出根入口边界，并作为前台提交到飞书同步的后端准入门
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { validateMultiAngleInput, resolveMultiAngleModel } from "./image-multi-angle-service.mjs";
import { validateMaskFillInput } from "./image-mask-fill-service.mjs";
import { MASK_FILL_REMOVAL_PROMPT_VERSION } from "../public/image-mask-fill-geometry.js";
import { validateRelightInput } from "./image-relight-service.mjs";
import { RELIGHT_MODEL_KEY } from "../public/image-relight-geometry.js";
import { runGenerationJobBatch } from "./generation-jobs.mjs";
import { imageOutpaintEngineKey, publicImageOutpaintConfig } from "./image-outpaint-service.mjs";
import { resolveImageOutpaintModel } from "./image-outpaint-workflow.mjs";
import { ONEAPI_OUTPAINT_ENGINE_KEY } from "./image-outpaint-oneapi.mjs";
import { createGenerationRequest, MODEL_CONFIGS, normalizeFluxPostUpscaleInput } from "./model-config.mjs";
import { assertOutpaintResolution } from "../public/image-outpaint-geometry.js";
import { prepareRefinedRenderInput } from "./refined-render-prompt.mjs";
import { assertRefinedLightingAdmission, hasRefinedLightingInput, prepareRefinedLightingInput, refinedLightingFreezeKey } from "./refined-lighting.mjs";
import { normalizePanoramaLighting, preparePanoramaLightingInput } from "./panorama-lighting.mjs";
import { normalizeWhiteModelLighting, prepareWhiteModelLightingInput } from "./white-model-lighting.mjs";
import { normalizeEffectBeautificationLighting, prepareEffectBeautificationLightingInput } from "./effect-beautification-lighting.mjs";
import { effectBeautificationPreset } from "./effect-beautification-workflow.mjs";
import { REFINED_LIGHTING_PRESET_EXECUTIONS } from "../public/refined-flux-reference.js";
import { prepareLightingTransferInput, validateLightingTransferInput } from "./lighting-transfer-workflow.mjs";
import { normalizeImageUpscaleNoise } from "./image-upscale-workflow.mjs";
import { GENERATION_COUNT_VALUES } from "../public/generation-count.js";
import { ANALYSIS_DIAGRAM_MODE } from "../public/analysis-diagram-template-contract.js";
import { analysisDiagramPromptSnapshot, assertAnalysisDiagramFeature, createAnalysisDiagramRequest } from "./analysis-diagram.mjs";
import { EMPTY_ROOM_ANNOTATION_VERSION, normalizeEmptyRoomAnnotations } from "./empty-room-annotations.mjs";

const REPEATABLE_IMAGE_TOOLS = ["imageUpscale", "imageOutpaint", "imageMultiAngle", "imageMaskFill", "imageRelight"];

const FEATURE_MODES = new Set([
  ANALYSIS_DIAGRAM_MODE,
  "effectEnhancement",
  "effectBeautification",
  "emptyRoom",
  "free",
  "imageUpscale",
  "imageMaskFill",
  "imageRelight",
  "imageMultiAngle",
  "imageOutpaint",
  "lightingTransfer",
  "panoramaEnhancement",
  "refinedModel",
  "styleTransfer",
  "textureEnhancement",
  "whiteModel",
]);

export function supportedGenerationFeatureModes() {
  return Object.freeze([...FEATURE_MODES]);
}

export function supportedGenerationFeatureCapabilities() {
  return Object.freeze({
    ...Object.fromEntries(REPEATABLE_IMAGE_TOOLS.map(mode => [mode, Object.freeze({ multipleOutputs: true })])),
    [ANALYSIS_DIAGRAM_MODE]: Object.freeze({ larkTemplates: true }),
    emptyRoom: Object.freeze({ annotations: true, annotationVersion: EMPTY_ROOM_ANNOTATION_VERSION }),
    panoramaEnhancement: Object.freeze({ multipleLightingSelections: true }),
    whiteModel: Object.freeze({ promptLighting: true }),
    effectBeautification: Object.freeze({ promptLighting: true, multipleLightingSelections: true }),
  });
}

export function createGenerationJobApiHandler({
  generationJobs,
  generationService,
  readAnalysisDiagramTemplates = null,
  getImageMultiAngleConfig = null,
  getImageMaskFillConfig = null,
  getImageRelightConfig = null,
  prepareImageRelightPrompt = null,
  prepareRefinedInput = prepareRefinedRenderInput,
  prepareRefinedLighting = prepareRefinedLightingInput,
  preparePanoramaLighting = preparePanoramaLightingInput,
  prepareWhiteModelLighting = prepareWhiteModelLightingInput,
  prepareEffectBeautificationLighting = prepareEffectBeautificationLightingInput,
  prepareLightingTransfer = prepareLightingTransferInput,
  recoverRefined = null,
  getImageOutpaintConfig = async () => publicImageOutpaintConfig(),
  readJson,
  sendJson,
  verifySyncContract = async () => {},
}) {
  const recoveries = new WeakMap();
  return async function handleGenerationJobApi(request, response, pathname) {
    const refreshAnalysis = request.method === "POST" && pathname === "/api/analysis-diagram/config/refresh";
    if (refreshAnalysis || request.method === "GET" && pathname === "/api/analysis-diagram/config") {
      try {
        const { templates, loadedAt } = await readAnalysisDiagramTemplates({ forceRefresh: refreshAnalysis });
        sendJson(response, 200, { loadedAt, templates: templates.map(({ code, label, version, recordId, sha256, reason }) =>
          ({ code, label, version, recordId, sha256, reason })) });
      } catch (error) {
        sendJson(response, error.statusCode || 503, { error: error.statusCode ? error.message : "分析图模板读取失败，请刷新重试" });
      }
      return true;
    }
    const recoveryRoute = /^\/api\/generation-jobs\/(generation-[A-Za-z0-9-]{12,80})\/recovery$/.exec(pathname);
    if (request.method === "GET" && recoveryRoute) {
      const job = generationJobs.get(recoveryRoute[1]);
      if (!recoverRefined || job?.featureMode !== "refinedModel" || job.status !== "success" || !job.result?.outcomes?.length) {
        sendJson(response, 404, { error: "暂无可恢复的精模结果" });
        return true;
      }
      let pending = recoveries.get(job.result);
      if (!pending) {
        pending = Promise.resolve().then(() => recoverRefined(job.result.outcomes));
        recoveries.set(job.result, pending);
      }
      const recovery = await pending.catch(() => null);
      if (!recovery?.source || recovery.entries.length < job.result.outcomes.filter(outcome => outcome.status === "fulfilled").length) {
        recoveries.delete(job.result);
      }
      sendJson(response, 200, { recovery });
      return true;
    }
    if (request.method === "GET" && pathname.startsWith("/api/generation-jobs/")) {
      const jobId = decodeURIComponent(pathname.slice("/api/generation-jobs/".length));
      const job = generationJobs.get(jobId);
      sendJson(
        response,
        job ? 200 : 404,
        job ? { job } : { error: "生成任务不存在或已过期" },
      );
      return true;
    }
    if (request.method !== "POST" || pathname !== "/api/generation-jobs") {
      return false;
    }

    const body = await readJson(request);
    const featureMode = String(body.featureMode || "");
    const localImageRequest = REPEATABLE_IMAGE_TOOLS.includes(featureMode);
    const sharedInput = body.sharedInput && typeof body.sharedInput === "object" ? body.sharedInput : {};
    let imageStage = "comfyUi";
    const jobId = String(body.jobId || "");
    const items = Array.isArray(body.items) ? (featureMode === "imageUpscale"
      ? body.items.map(item => ({ ...item, input: { ...item?.input } })) : body.items) : [];
    let relightPromptSnapshot = null;
    let analysisPromptSnapshot = null;
    if (!/^generation-[A-Za-z0-9-]{12,80}$/.test(jobId)) {
      sendJson(response, 400, { error: "生成任务 ID 无效" });
      return true;
    }
    if (!FEATURE_MODES.has(featureMode)) {
      sendJson(response, 400, { error: "不支持的生成功能" });
      return true;
    }
    if (featureMode !== "whiteModel" && [sharedInput, ...items.map(item => item?.input)]
      .some(input => input?.whiteModelLighting != null)) {
      sendJson(response, 400, { error: "白模光影选择仅适用于白模渲染" });
      return true;
    }
    if (featureMode !== "effectBeautification" && [sharedInput, ...items.map(item => item?.input)]
      .some(input => input?.effectBeautificationLighting != null)) {
      sendJson(response, 400, { error: "美化光影氛围仅适用于效果图美化" });
      return true;
    }
    try {
      for (const input of [sharedInput, ...items.map(item => item?.input)]) assertAnalysisDiagramFeature(input, featureMode);
    } catch (error) { sendJson(response, error.statusCode || 400, { error: error.message }); return true; }
    if (items.length < 1) {
      sendJson(response, 400, { error: "生成任务至少需要 1 个生成项" });
      return true;
    }
    try {
      for (const item of items) {
        const input = { ...sharedInput, ...item?.input };
        const annotations = normalizeEmptyRoomAnnotations(input, featureMode);
        if (annotations.length && (!Array.isArray(input.referenceImages) || input.referenceImages.length !== 1)) {
          throw Object.assign(new Error("画板标注需要且只允许 1 张空房图"), { statusCode: 400 });
        }
      }
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.message });
      return true;
    }
    const outputCount = body.imageCount === undefined ? 1 : body.imageCount;
    if (body.imageCount !== undefined && (!localImageRequest || items.length !== 1 || !GENERATION_COUNT_VALUES.includes(outputCount))) {
      sendJson(response, 400, { error: "图片工具需提交一份设置，生成张数为 1–4 张" });
      return true;
    }
    if (!localImageRequest) {
      try {
        for (const item of items) {
          const input = normalizeFluxPostUpscaleInput({ ...sharedInput, ...item.input, featureMode });
          if (!input.postUpscaleWorkflowKey) continue;
          if (featureMode !== ANALYSIS_DIAGRAM_MODE) createGenerationRequest(input);
          item.input = { ...item.input, postUpscaleWorkflowKey: input.postUpscaleWorkflowKey,
            postUpscaleWorkflowVersion: input.postUpscaleWorkflowVersion };
        }
      } catch (error) { sendJson(response, error.statusCode || 400, { error: error.message }); return true; }
    }
    if (!localImageRequest) {
      const modelCounts = new Map();
      for (const item of items) {
        const modelKey = String(item?.input?.modelKey ?? sharedInput.modelKey ?? "");
        if (!Object.hasOwn(MODEL_CONFIGS, modelKey)) {
          sendJson(response, 400, { error: "生成任务包含不支持的出图模型" });
          return true;
        }
        modelCounts.set(modelKey, (modelCounts.get(modelKey) || 0) + 1);
      }
      const lightingComparison = featureMode === "refinedModel" && items.every(item => {
        const lighting = item.input?.refinedLighting || sharedInput.refinedLighting;
        return lighting?.mode === "preset" && REFINED_LIGHTING_PRESET_EXECUTIONS.includes(lighting.execution);
      });
      const panoramaComparison = featureMode === "panoramaEnhancement";
      const beautificationComparison = featureMode === "effectBeautification";
      const lightingCounts = new Map();
      if (lightingComparison) for (const item of items) {
        const lighting = item.input?.refinedLighting || sharedInput.refinedLighting;
        const presetId = typeof lighting.presetId === "string" ? lighting.presetId.trim() : lighting.presetId;
        const key = JSON.stringify([item.input?.modelKey ?? sharedInput.modelKey, presetId, lighting.execution]);
        lightingCounts.set(key, (lightingCounts.get(key) || 0) + 1);
      }
      if (lightingComparison && [...lightingCounts.values()].some(count => count > (modelCounts.size === 1 ? 4 : 1))) {
        sendJson(response, 400, { error: modelCounts.size === 1
          ? "精模对比每个光影的每种模式只允许1–4张" : "精模多模型对比每个模型、光影和模式只允许1个生成项" });
        return true;
      }
      if (panoramaComparison) {
        try {
          for (const item of items) {
            const input = { ...sharedInput, ...item.input };
            const selection = normalizePanoramaLighting(input.panoramaLighting);
            const key = JSON.stringify([input.modelKey, selection?.presetId || null]);
            lightingCounts.set(key, (lightingCounts.get(key) || 0) + 1);
          }
        } catch (error) { sendJson(response, 400, { error: error.message }); return true; }
        if ([...lightingCounts.values()].some(count => count > (modelCounts.size === 1 ? 4 : 1))) {
          sendJson(response, 400, { error: modelCounts.size === 1
            ? "全景对比每个光影只允许1–4张" : "全景多模型对比每个模型、光影只允许1个生成项" });
          return true;
        }
      }
      if (beautificationComparison) {
        try {
          for (const item of items) {
            const input = { ...sharedInput, ...item.input };
            const selection = normalizeEffectBeautificationLighting(input.effectBeautificationLighting);
            const identity = selection ? ["lighting", selection.presetId]
              : ["atmosphere", effectBeautificationPreset(input.effectBeautification).key];
            const key = JSON.stringify([input.modelKey, ...identity]);
            lightingCounts.set(key, (lightingCounts.get(key) || 0) + 1);
          }
        } catch (error) { sendJson(response, error.statusCode || 400, { error: error.message }); return true; }
        if ([...lightingCounts.values()].some(count => count > (modelCounts.size === 1 ? 4 : 1))) {
          sendJson(response, 400, { error: modelCounts.size === 1
            ? "美化对比每个光影只允许1–4张" : "美化多模型对比每个模型、光影只允许1个生成项" });
          return true;
        }
      }
      if (!lightingComparison && !panoramaComparison && !beautificationComparison && modelCounts.size === 1 && items.length > 4) {
        sendJson(response, 400, { error: "单模型生成张数需要在 1–4 张之间" });
        return true;
      }
      if (!lightingComparison && !panoramaComparison && !beautificationComparison && modelCounts.size > 1 && modelCounts.size !== items.length) {
        sendJson(response, 400, { error: "多模型生成时每个模型只允许 1 个生成项" });
        return true;
      }
    }
    if (featureMode === ANALYSIS_DIAGRAM_MODE) {
      const existing = generationJobs.get?.(jobId);
      if (existing?.featureMode === featureMode) { sendJson(response, 202, { job: existing }); return true; }
      try {
        const input = { ...sharedInput, ...items[0].input };
        if (!input.analysisTemplateCode) {
          sendJson(response, 400, { error: "请选择分析图模板" });
          return true;
        }
        const { templates } = await readAnalysisDiagramTemplates({ forceRefresh: true });
        analysisPromptSnapshot = analysisDiagramPromptSnapshot(input, templates);
        for (const item of items) createAnalysisDiagramRequest({ ...sharedInput, ...item.input }, analysisPromptSnapshot);
      } catch (error) {
        sendJson(response, error.statusCode || 400, { error: error.message });
        return true;
      }
    }
    if (featureMode === "imageUpscale" && items.length > 4) {
      sendJson(response, 400, { error: "图片超分每次只允许 1–4 个生成项" });
      return true;
    }
    if (featureMode === "imageUpscale") {
      try {
        for (let index = 0; index < items.length; index += 1) {
          const noise = normalizeImageUpscaleNoise({ ...sharedInput, ...items[index].input });
          items[index] = { ...items[index], input: { ...items[index].input, ...noise } };
        }
      } catch (error) { sendJson(response, error.statusCode || 400, { error: error.message }); return true; }
    }
    if (featureMode === "imageRelight") {
      if (items.length !== 1) { sendJson(response, 400, { error: "打光每次只允许1个生成项" }); return true; }
      try {
        const validated = await validateRelightInput({ ...sharedInput, ...items[0].input });
        const readConfig = getImageRelightConfig || generationService.getImageRelightConfig;
        if (!readConfig) throw Object.assign(new Error("打光客户端尚未配置"), { statusCode: 409 });
        const config = await readConfig();
        if (!config.available) throw Object.assign(new Error(config.reason || "GPT 打光模型不可用"), { statusCode: 409 });
        const preparePrompt = prepareImageRelightPrompt || generationService.prepareImageRelightPrompt;
        if (!preparePrompt) throw Object.assign(new Error("打光Prompt读取尚未配置"), { statusCode: 409 });
        relightPromptSnapshot = structuredClone(await preparePrompt({ ...sharedInput, ...items[0].input }));
        items[0] = { key: validated.modelKey, label: "GPT · 打光", provider: "oneapi", input: {
          ...items[0].input, modelKey: validated.modelKey, lights: validated.lights, originalLights: structuredClone(validated.originalLights),
          templateKey: validated.templateKey, blendMode: validated.blendMode, prompt: validated.prompt,
          outputResolution: validated.outputResolution, quality: validated.quality,
          relightPromptVersion: relightPromptSnapshot.version, relightPromptSha256: relightPromptSnapshot.sha256,
        } };
        imageStage = "imageEdit";
      } catch (error) { sendJson(response, error.statusCode || 400, { error: error.message }); return true; }
    }
    if (featureMode === "imageMaskFill") {
      if (items.length !== 1) { sendJson(response, 400, { error: "二次编辑每次只允许1个生成项" }); return true; }
      try {
        const input = { ...sharedInput, ...items[0].input };
        const validated = await validateMaskFillInput(input);
        const readConfig = getImageMaskFillConfig || generationService.getImageMaskFillConfig;
        if (!readConfig) throw Object.assign(new Error("二次编辑客户端尚未配置"), { statusCode: 409 });
        const config = await readConfig();
        const model = config.models?.find(entry => entry.key === validated.modelKey);
        const candidate = (model?.modes || (validated.modelKey === "flux2Klein" ? config.modes : []))?.find((entry) => entry.key === validated.mode);
        if (!candidate?.available) throw Object.assign(new Error(candidate?.reason || "所选二次编辑模式不可用"), { statusCode: 409 });
        if (validated.maskFillOperation === "remove" && config.removalPromptVersion !== MASK_FILL_REMOVAL_PROMPT_VERSION) {
          throw Object.assign(new Error("局部消除提示词配置未更新，请重启当前工作台"), { statusCode: 409 });
        }
        items[0] = { key: validated.modelKey === "flux2Klein" ? validated.mode : `${validated.modelKey}-${validated.mode}`, label: candidate.label, provider: validated.provider, input: {
          ...items[0].input, maskFillModel: validated.modelKey, maskFillMode: validated.mode, prompt: validated.prompt,
          inferenceTier: validated.inferenceTier, maskExpand: validated.maskExpand,
          ...(validated.maskFillOperation ? { maskFillOperation: validated.maskFillOperation } : {}),
          ...(validated.fillReferencePurpose ? { fillReferencePurpose: validated.fillReferencePurpose } : {}),
          ...(validated.annotations ? { annotations: validated.annotations } : {}),
          ...(validated.provider === "oneapi" ? { outputResolution: validated.outputResolution, quality: validated.quality, editRegion: validated.editRegion } : {}),
        } };
        if (validated.provider === "oneapi") imageStage = "imageEdit";
      } catch (error) { sendJson(response, error.statusCode || 400, { error: error.message }); return true; }
    }
    if (featureMode === "imageMultiAngle") {
      if (items.length !== 1) { sendJson(response, 400, { error: "多角度每次只允许1个生成项" }); return true; }
      const input = { ...sharedInput, ...items[0].input };
      validateMultiAngleInput(input);
      const model = resolveMultiAngleModel(input.multiAngleModel);
      if (getImageMultiAngleConfig) {
        const config = await getImageMultiAngleConfig();
        const candidate = config.models.find(entry => entry.key === model.key);
        if (!candidate?.available) { sendJson(response, 409, { error: candidate?.reason || "所选多角度模型不可用" }); return true; }
      }
      items[0] = { key: model.key, label: model.label, provider: model.provider,
        input: { ...items[0].input, multiAngleModel: model.key } };
      if (model.provider === "oneapi") imageStage = "imageEdit";
    }
    if (featureMode === "imageOutpaint") {
      if (items.length !== 1) {
        sendJson(response, 400, { error: "AI 扩图每次只允许 1 个生成项" });
        return true;
      }
      let engineKey;
      const outpaintInput = { ...sharedInput, ...items[0].input };
      try {
        assertOutpaintResolution(outpaintInput.resolution);
        assertOutpaintResolution(outpaintInput.outpaintCanvas?.resolution);
        engineKey = imageOutpaintEngineKey(outpaintInput);
        if (engineKey === "comfyui" && outpaintInput.outpaintModel !== undefined) resolveImageOutpaintModel(outpaintInput.outpaintModel);
      } catch (error) {
        sendJson(response, 400, { error: error.message });
        return true;
      }
      const config = await getImageOutpaintConfig();
      const engine = config.engines?.find((entry) => entry.key === engineKey) || (engineKey === "comfyui" ? config : null);
      if (!engine?.available) {
        sendJson(response, 409, { error: engine?.reason || "扩图引擎未配置" });
        return true;
      }
      if (engineKey === "comfyui") {
        let model;
        try {
          model = resolveImageOutpaintModel(outpaintInput.outpaintModel === undefined ? engine.defaultModelKey : outpaintInput.outpaintModel);
        } catch (error) {
          sendJson(response, 400, { error: error.message });
          return true;
        }
        const candidate = engine.models?.find((entry) => entry.key === model.key);
        if (!candidate?.available) {
          sendJson(response, 409, { error: candidate?.reason || "所选扩图模型暂不可用" });
          return true;
        }
        items[0] = { ...items[0], input: { ...items[0].input, outpaintModel: model.key } };
      }
      // -------- 兼容尚未携带 Provider 的旧 Sunburst 目录，Qwen 始终走 ComfyUI --------
      const provider = engine.provider || (engineKey === ONEAPI_OUTPAINT_ENGINE_KEY ? "oneapi" : "comfyui");
      if (provider === "oneapi") imageStage = "imageEdit";
    }
    if (featureMode === "effectBeautification") {
      try {
        const prepared = new Map();
        for (let index = 0; index < items.length; index += 1) {
          const input = { ...sharedInput, ...items[index].input, featureMode };
          const selection = normalizeEffectBeautificationLighting(input.effectBeautificationLighting);
          const key = JSON.stringify([selection, input.prompt, input.lightingReferenceImages, input.styleReferenceImages]);
          if (!prepared.has(key)) prepared.set(key,
            await prepareEffectBeautificationLighting({ ...input, effectBeautificationLighting: selection }));
          const frozen = prepared.get(key);
          items[index] = { ...items[index], input: { ...items[index].input,
            effectBeautificationLighting: structuredClone(frozen.effectBeautificationLighting),
            ...(selection ? { effectBeautification: structuredClone(frozen.effectBeautification), prompt: frozen.prompt } : {}) } };
        }
      } catch (error) { sendJson(response, error.statusCode || 409, { error: error.message }); return true; }
    }
    if (featureMode === "whiteModel") {
      try {
        const prepared = new Map();
        for (let index = 0; index < items.length; index += 1) {
          const input = { ...sharedInput, ...items[index].input };
          const selection = normalizeWhiteModelLighting(input.whiteModelLighting);
          const key = JSON.stringify([selection, input.lightingReferenceImages, input.refinedLighting]);
          if (!prepared.has(key)) prepared.set(key,
            await prepareWhiteModelLighting({ ...input, whiteModelLighting: selection }));
          items[index] = { ...items[index], input: { ...items[index].input,
            whiteModelLighting: structuredClone(prepared.get(key).whiteModelLighting) } };
        }
      } catch (error) { sendJson(response, error.statusCode || 409, { error: error.message }); return true; }
    }
    if (featureMode === "panoramaEnhancement") {
      try {
        const prepared = new Map();
        for (let index = 0; index < items.length; index += 1) {
          const input = { ...sharedInput, ...items[index].input };
          const key = JSON.stringify([input.panoramaLighting, input.prompt, input.panoramaLightingRule]);
          if (!prepared.has(key)) prepared.set(key, await preparePanoramaLighting(input));
          const frozen = prepared.get(key);
          items[index] = { ...items[index], input: { ...items[index].input,
            panoramaLighting: structuredClone(frozen.panoramaLighting),
            panoramaLightingRule: structuredClone(frozen.panoramaLightingRule), prompt: frozen.prompt } };
        }
      } catch (error) { sendJson(response, error.statusCode || 409, { error: error.message }); return true; }
    }
    if (featureMode === "lightingTransfer") {
      try {
        const frozenConfigurations = new Map();
        for (let index = 0; index < items.length; index += 1) {
          const input = { ...sharedInput, ...items[index].input };
          validateLightingTransferInput(input);
          const key = JSON.stringify([refinedLightingFreezeKey(input), input.promptCode, input.promptVersion]);
          if (!frozenConfigurations.has(key)) {
            const prepared = await prepareLightingTransfer(input);
            frozenConfigurations.set(key, { refinedLighting: prepared.refinedLighting,
              promptCode: prepared.promptCode, promptVersion: prepared.promptVersion,
              lightingReferenceImages: [] });
          }
          items[index] = { ...items[index], input: { ...items[index].input,
            ...structuredClone(frozenConfigurations.get(key)) } };
        }
      } catch (error) { sendJson(response, error.statusCode || 409, { error: error.message }); return true; }
    }
    if (featureMode === "refinedModel") {
      try {
        const frozenConfigurations = new Map();
        for (let index = 0; index < items.length; index += 1) {
          const item = items[index];
          const input = { ...sharedInput, ...item.input };
          assertRefinedLightingAdmission(input);
          const key = JSON.stringify([
            input.promptCode, input.promptVersion, input.refinedPromptSha256,
            input.refinedRender, input.refinedAtmospherePromptVersion,
            input.refinedAtmospherePromptSha256,
            refinedLightingFreezeKey(input),
          ]);
          if (!frozenConfigurations.has(key)) {
            const lightingPrepared = await prepareRefinedLighting(input);
            const prepared = await prepareRefinedInput(lightingPrepared);
            frozenConfigurations.set(key, {
              promptCode: prepared.promptCode,
              promptVersion: prepared.promptVersion,
              refinedPromptSha256: prepared.refinedPromptSha256,
              refinedRender: prepared.refinedRender,
              refinedAtmospherePromptVersion: prepared.refinedAtmospherePromptVersion,
              refinedAtmospherePromptSha256: prepared.refinedAtmospherePromptSha256,
              ...(hasRefinedLightingInput(prepared) ? { refinedLighting: prepared.refinedLighting,
                lightingReferenceImages: lightingPrepared.lightingReferenceImages } : {}),
            });
          }
          items[index] = { ...item, input: { ...item.input, ...structuredClone(frozenConfigurations.get(key)) } };
        }
      } catch (error) {
        sendJson(response, error.statusCode || 409, { error: error.message });
        return true;
      }
    }
    if (featureMode !== "imageUpscale") {
      try {
        if (featureMode === "imageRelight") await verifySyncContract(undefined, { scope: "imageRelight" });
        else if (featureMode === "imageMaskFill") await verifySyncContract(undefined, { scope: "imageMaskFill" });
        else await verifySyncContract();
      } catch (error) {
        sendJson(response, 409, {
          error: `飞书同步合同未通过，已阻止生成：${String(error?.message || "Schema 不兼容")}`,
        });
        return true;
      }
    }
    const work = outputCount === 1 ? items : Array.from({ length: outputCount }, (_, index) => ({
      ...items[0], label: `${items[0].label} · ${index + 1}/${outputCount}`,
    }));
    const job = generationJobs.enqueue(
      jobId,
      {
        featureMode,
        stages: localImageRequest || featureMode === "panoramaEnhancement" ? { [imageStage]: "submitting" } : null,
        total: work.length,
      },
      async (update) => ({
        outcomes: await runGenerationJobBatch({
          concurrency: body.forcePromptRegeneration ? 1 : 2,
          items: work,
          onProgress({ completed, total }) {
            update({ completed, message: `已完成 ${completed} / ${total} 张图` });
          },
          execute(item, index) {
            return generationService.executeForMode(featureMode, {
              ...sharedInput,
              ...(item.input || {}),
              batchCount: work.length,
              batchId: body.batchId || null,
              batchIndex: index + 1,
              forcePromptRegeneration:
                Boolean(body.forcePromptRegeneration) && index === 0,
            }, {
              ...(featureMode === "imageRelight" ? { relightPromptSnapshot } : {}),
              ...(featureMode === ANALYSIS_DIAGRAM_MODE ? { analysisPromptSnapshot } : {}),
              onProgress(progress) {
                if (!localImageRequest && featureMode !== "panoramaEnhancement") return;
                update({
                  message: progress.message || (progress.phase === "executing" ? "R5_4 正在生成全景图…" : "全景任务已提交，MaaS排队中…"),
                  stages: {
                    [imageStage]: progress.phase,
                    promptId: progress.promptId || null,
                    ...(progress.upstreamResponseId ? {
                      upstreamResponseId: progress.upstreamResponseId,
                      upstreamStatus: progress.upstreamStatus,
                    } : {}),
                  },
                });
              },
            });
          },
        }),
      }),
    );
    sendJson(response, 202, { job });
    return true;
  };
}
