/**
 * [INPUT]: 依赖批量样本原图、家具宣传图主服务、飞书场景和摄影母词，以及当前 OneAPI 模型目录
 * [OUTPUT]: 提供逐 Run 设置校验、整批冻结、按样本和场景共享摄影推理、逐张生成和飞书实参投影
 * [POS]: src 的批量家具宣传图适配器，复用主工作台出图与校验协议
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import { FURNITURE_COMPOSITIONS, FURNITURE_LIGHTING } from "../public/furniture-showcase-config.js";
import { fitImageDataUrlForRequest } from "./image-artifact.mjs";
import { MODEL_CONFIGS } from "./model-config.mjs";
import { assertFurnitureShowcaseImageClient, executeFurnitureShowcase, FURNITURE_SHOWCASE_FEATURE,
  prepareFurnitureShowcaseInput, readFurnitureShowcaseConfig } from "./furniture-showcase-service.mjs";
import { isFurnitureSceneCode } from "./furniture-showcase-scene-library.mjs";

const ITEM_FIELDS = new Set(["featureMode", "scene", "modelKey", "ratio", "resolution", "directorModelKey",
  "requirements", "prompt", "composition", "detailTarget", "lighting", "outputFormat"]);
const TERMINAL_IMAGE_ERRORS = new Set(["async_failed", "async_cancelled", "async_incomplete"]);
const UNKNOWN_SUBMISSION_ERRORS = new Set(["async_response_id", "timeout"]);
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const sha256 = value => createHash("sha256").update(value).digest("hex");

export function normalizeBetaFurnitureShowcaseItem(raw) {
  if (Array.isArray(raw) || Object.keys(raw).some(key => !ITEM_FIELDS.has(key))
    || (raw.featureMode !== undefined && raw.featureMode !== FURNITURE_SHOWCASE_FEATURE)) {
    throw fail("家具宣传图只接受样本原图和单次出图设置");
  }
  const { scene, modelKey, ratio, resolution, directorModelKey, composition = "product", lighting = "scene_default" } = raw;
  if (!isFurnitureSceneCode(scene) || scene === "auto" || typeof modelKey !== "string" || !Object.hasOwn(MODEL_CONFIGS, modelKey)
    || typeof ratio !== "string" || typeof resolution !== "string" || typeof directorModelKey !== "string" || !directorModelKey) {
    throw fail("请选择家具场景、图像模型、画幅、分辨率和摄影导演");
  }
  if (raw.outputFormat !== undefined && raw.outputFormat !== "png") throw fail("家具宣传图仅支持 PNG 成片");
  const requirements = raw.requirements ?? raw.prompt ?? "";
  const detailTarget = raw.detailTarget ?? "";
  if (typeof requirements !== "string" || requirements.trim().length > 1000
    || (raw.prompt != null && raw.requirements != null && raw.prompt !== raw.requirements)) throw fail("家具补充要求最多 1000 字");
  if (!FURNITURE_COMPOSITIONS.some(entry => entry.id === composition) || typeof detailTarget !== "string"
    || detailTarget.trim().length > 160 || Boolean(detailTarget.trim()) !== (composition === "detail")) {
    throw fail("请选择有效的家具构图，近景细节须填写 1–160 字");
  }
  if (!FURNITURE_LIGHTING.some(entry => entry.id === lighting)) throw fail("请选择有效的家具光影");
  return { modelLabel: MODEL_CONFIGS[modelKey].label, input: { featureMode: FURNITURE_SHOWCASE_FEATURE, scene, modelKey,
    ratio, resolution, directorModelKey, requirements: requirements.trim(), prompt: requirements.trim(), composition,
    ...(detailTarget.trim() ? { detailTarget: detailTarget.trim() } : {}), lighting, outputFormat: "png" } };
}

function freezeItem(item, config, sceneTemplates) {
  const { input } = item;
  const template = sceneTemplates.find(({ id }) => id === input.scene);
  if (!template) throw fail("家具场景模板未上架，请刷新配置", 409);
  if (template.group === "outdoor" && input.lighting === "studio_soft") throw fail("室外布景请选择随场景、柔和日光或暖光");
  const model = config.models.find(({ key }) => key === input.modelKey);
  if (!model?.available) throw fail("当前 OneAPI Key 未开放所选家具图像模型", 409);
  if (!model.ratiosByResolution[input.resolution]?.includes(input.ratio)) throw fail(`${model.label} 不支持 ${input.ratio} / ${input.resolution}`);
  if (!config.directorModels.some(({ key, available }) => key === input.directorModelKey && available)) {
    throw fail("当前 OneAPI Key 未开放所选家具摄影导演", 409);
  }
  const { id, label, version, promptSha256, recordId } = template;
  const { code, name, version: directorVersion, sha256: directorSha256 } = config.directorPrompt;
  Object.assign(input, { furnitureSceneTemplate: Object.freeze({ id, label, version, promptSha256, recordId }),
    furnitureDirectorPrompt: Object.freeze({ code, name, version: directorVersion, sha256: directorSha256 }),
    furnitureWorkflowVersion: config.workflow.version });
}

export function betaFurnitureAssetIdentity(items) {
  const { furnitureDirectorPrompt, furnitureWorkflowVersion } = items[0].input;
  const sceneTemplates = Object.fromEntries(items.map(({ input }) => [input.scene, input.furnitureSceneTemplate]));
  return { furnitureDirectorPrompt, furnitureWorkflowVersion, sceneTemplates };
}

export function restoreBetaFurnitureAssets(items, assets) {
  const { furnitureDirectorPrompt, furnitureWorkflowVersion, sceneTemplates } = assets ?? {};
  if (!furnitureDirectorPrompt || !furnitureWorkflowVersion || items.some(({ input }) => !sceneTemplates?.[input.scene])) {
    throw fail("家具宣传图重试缺少原摄影资产身份");
  }
  for (const { input } of items) Object.assign(input, { furnitureDirectorPrompt, furnitureWorkflowVersion,
    furnitureSceneTemplate: sceneTemplates[input.scene] });
  return assets;
}

export function createBetaFurnitureShowcaseService({ getClient, getModels, getSceneTemplates, getDirectorPrompt }) {
  return {
    async freeze(items) {
      const client = await getClient();
      const [catalog, sceneTemplates, asset] = await Promise.all([
        getModels(client, { force: true }), getSceneTemplates({ forceRefresh: true }), getDirectorPrompt({ forceRefresh: true }),
      ]);
      const config = await readFurnitureShowcaseConfig({ getOneApiModels: () => catalog,
        getDirectorPrompt: () => asset, getSceneTemplates: () => sceneTemplates });
      if (!config.directorPrompt) throw fail(config.directorReason || "无法读取家具摄影导演配置", 409);
      for (const item of items) freezeItem(item, config, sceneTemplates);
      return { catalog, sceneTemplates, asset, client, directions: new Map() };
    },
    async prepare(item, frozen) {
      const { input } = item;
      if (input.referenceImages?.length !== 1) throw fail("每个家具样本需要一张商品原图");
      const { dataUrl, name, type, size } = input.referenceImages[0];
      const { scene, modelKey, ratio, resolution, directorModelKey, requirements, composition, detailTarget, lighting } = input;
      const prepared = await prepareFurnitureShowcaseInput({ sourceImage: { dataUrl, name, type, size }, sourceKind: "image",
        scene, modelKey, ratio, resolution, directorModelKey, requirements, composition, detailTarget, lighting }, frozen.catalog,
      { getDirectorPrompt: () => frozen.asset, sceneTemplates: frozen.sceneTemplates });
      assertFurnitureShowcaseImageClient(prepared, frozen.client);
      if (typeof frozen.client.generatePrompt !== "function") throw fail("当前连接不支持摄影导演识图", 409);
      return prepared;
    },
    async execute(item, prepared, { client, directions }) {
      const { source } = prepared.modelPlans[0];
      let cacheKey, pending, responseId, directed = false, imageResponseReceived = false;
      const imageMethod = method => typeof client[method] === "function" ? async (...args) => {
        const response = await client[method](...args);
        imageResponseReceived = true;
        return response;
      } : undefined;
      const result = await executeFurnitureShowcase(prepared, { client: {
        generateImage: imageMethod("generateImage"),
        editImageAsync: imageMethod("editImageAsync"),
        generatePrompt(request) {
          const { model, systemPrompt, userPrompt } = request;
          cacheKey = sha256(JSON.stringify([item.sampleId, source.originalSha256, model, systemPrompt, userPrompt]));
          if (!directions.has(cacheKey)) {
            const analysis = fitImageDataUrlForRequest(source.originalUrl).then(imageUrl => client.generatePrompt({ ...request, imageUrl }));
            directions.set(cacheKey, analysis);
          }
          pending = directions.get(cacheKey);
          return pending;
        },
      }, onProgress(event) {
        if (event.phase === "executing") directed = true;
        responseId ||= event.upstreamResponseId;
      } }).catch(error => {
        if (!directed && cacheKey && directions.get(cacheKey) === pending) directions.delete(cacheKey);
        if (directed && !imageResponseReceived && !TERMINAL_IMAGE_ERRORS.has(error?.code)
          && (responseId || UNKNOWN_SUBMISSION_ERRORS.has(error?.code))) {
          const message = `上游家具图任务可能已提交，请先核对结果${responseId ? `（上游 ID：${responseId}）` : ""}`;
          throw Object.assign(new Error(message, { cause: error }), { statusCode: 409, retryable: false, code: "furniture_dispatch_unknown" });
        }
        throw error;
      });
      const { prompt, director, originalSha256, submittedSha256, submittedPromptSha256, outputSha256,
        requestedSize, actualOutputWidth, actualOutputHeight } = result.upstream.metadata;
      const { furnitureSceneTemplate: sceneTemplate, furnitureDirectorPrompt: directorPrompt,
        modelKey, directorModelKey, ratio, resolution, composition, lighting } = item.input;
      const workflow = { ...result.workflow, furnitureShowcase: { sceneTemplate, directorPrompt, modelKey, directorModelKey,
        ratio, resolution, composition, lighting, originalSha256, submittedSha256, submittedPromptSha256, outputSha256,
        requestedSize, actualOutputWidth, actualOutputHeight, director } };
      return { ...result, prompt: director.asset, sync: { archiveFields: {
        "最终 Prompt": prompt, "Prompt融合": director.model.label, "Agent 编码": director.asset.code, "Agent 版本": director.asset.version,
        "生成参数": JSON.stringify({ referenceImageCount: 1, submittedPromptSha256, workflow }),
      } } };
    },
  };
}
