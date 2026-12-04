/**
 * [INPUT]: 依赖家具宣传图服务、飞书场景模板和导演提示词、OneAPI 会话、共享任务注册表及逐图归档
 * [OUTPUT]: 提供场景与封面、模型能力、提示词版本刷新、幂等任务及单图送模归档
 * [POS]: src 的家具宣传图 HTTP 路由，按提交的参考图和机位冻结同一批生成
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import { createGenerationJobRegistry } from "./generation-jobs.mjs";
import { readFurnitureDirectorPromptIdentity } from "./furniture-showcase-director.mjs";
import { isFurnitureSceneCode } from "./furniture-showcase-scene-library.mjs";
import { sendImage } from "./http-response.mjs";
import { FURNITURE_SHOWCASE_FEATURE, assertFurnitureShowcaseImageClient, executeFurnitureShowcase, prepareFurnitureShowcaseInput,
  readFurnitureShowcaseBatch, readFurnitureShowcaseConfig } from "./furniture-showcase-service.mjs";

const PREFIX = "/api/furniture-showcase";
const JOB_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{7,159}$/;
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const isObject = value => value && typeof value === "object" && !Array.isArray(value);

export function createFurnitureShowcaseApiHandler({ getImageClient, getOneApiModels, getDirectorPrompt, readJson, sendJson,
  getSceneTemplates, readSceneCover, scheduleGenerationSync, generationJobs = createGenerationJobRegistry() }) {
  const pending = new Map();
  const admitted = new Map();

  function archiveReferences(source) {
    const sameSource = source.originalSha256 === source.submittedSha256;
    const referenceImages = [{ imageUrl: source.originalUrl, fileName: source.fileName,
      mimeType: source.originalMimeType, sha256: source.originalSha256 }];
    const referenceRoles = [sameSource ? "original-and-submitted" : "original"];
    if (!sameSource) {
      referenceImages.push({ imageUrl: source.submittedUrl, fileName: "实际送模商品图",
        mimeType: source.submittedMimeType, sha256: source.submittedSha256 });
      referenceRoles.push("submitted");
    }
    return { referenceImages, referenceRoles };
  }

  function attachArchives(jobId, prepared, result) {
    const plans = new Map(prepared.modelPlans.map(plan => [plan.modelKey, plan]));
    const request = { ...result.request, syncMode: "lark" };
    return { ...result, request, images: result.images.map(image => {
      const plan = plans.get(image.modelKey ?? request.modelKey);
      const { source, model, modelKey, size, quality } = plan;
      const scene = image.scene ?? request.scene;
      const resolvedScene = image.resolvedScene ?? request.resolvedScene;
      const { director, prompt, submittedPromptSha256 } = result.sceneReceipts?.[resolvedScene] ?? result.upstream.metadata;
      const imageRequest = { ...request, scene, resolvedScene, model: model.id, modelKey, size, quality };
      const { referenceImages, referenceRoles } = archiveReferences(source);
      const index = image.index ?? 1;
      const generationId = `furniture-showcase-${createHash("sha256").update(JSON.stringify([jobId, index])).digest("hex")}`;
      const upstream = image.upstream ?? result.upstream;
      const { outputSha256 } = upstream.metadata;
      const archive = {
        generationId, modelLabel: model.label, durationMs: image.durationMs ?? result.durationMs,
        sourcePrompt: imageRequest.requirements, finalPrompt: prompt,
        preview: { outputFormat: imageRequest.outputFormat, quality, ratio: imageRequest.ratio,
          referenceImageCount: 1, resolution: imageRequest.resolution, transport: upstream.transport },
        referenceImages, resultImage: { url: image.url, mimeType: "image/png", sha256: outputSha256 },
        workflow: { feature: result.workflow.key, workflowVersion: result.workflow.version,
          jobId, imageIndex: index, total: request.totalImages ?? request.imageCount, request: imageRequest,
          agentModelLabel: director?.model.label, agentCode: director?.asset.code, agentVersion: director?.asset.version,
          referenceRoles, originalSha256: source.originalSha256, submittedSha256: source.submittedSha256,
          submittedPromptSha256,
          outputSha256, receipts: { director, image: { requestId: upstream.requestId, usageCost: upstream.usageCost,
            transport: upstream.transport, requestedSize: upstream.metadata.requestedSize, nativeFormat: upstream.metadata.nativeFormat,
            nativeSha256: upstream.metadata.nativeSha256, actualOutputWidth: upstream.metadata.actualOutputWidth,
            actualOutputHeight: upstream.metadata.actualOutputHeight } },
        },
      };
      try {
        return { ...image, sync: scheduleGenerationSync(archive) };
      } catch (error) {
        return { ...image, sync: { status: "failed", error: String(error?.message || "飞书同步失败"), retryable: false } };
      }
    }) };
  }

  async function admit(jobId, input, fingerprint, total) {
    const client = await getImageClient();
    let catalog;
    try { catalog = await client.listModels(); }
    catch { throw fail("无法读取 OneAPI 模型权限，请检查连接", 409); }
    let sceneTemplates;
    if (getSceneTemplates) {
      try { sceneTemplates = await getSceneTemplates(); }
      catch { throw fail("飞书家具场景模板暂不可用，请刷新后重试", 409); }
    }
    const prepared = await prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt, sceneTemplates });
    assertFurnitureShowcaseImageClient(prepared, client);
    if (prepared.director && typeof client.generatePrompt !== "function") throw fail("当前连接不支持摄影导演推理", 409);
    const job = generationJobs.enqueue(jobId, { featureMode: FURNITURE_SHOWCASE_FEATURE, total }, async update => {
      const result = await executeFurnitureShowcase(prepared, { client, onProgress(progress) {
        update({ message: progress.message, stages: progress, ...(progress.completed == null ? {} : { completed: progress.completed }) });
      } });
      return scheduleGenerationSync ? attachArchives(jobId, prepared, result) : result;
    });
    admitted.set(jobId, fingerprint);
    return job;
  }

  async function handler(request, response, pathname) {
    if (request.method === "GET" && pathname === `${PREFIX}/config`) {
      const config = await readFurnitureShowcaseConfig({ getOneApiModels, getDirectorPrompt, getSceneTemplates });
      sendJson(response, 200, scheduleGenerationSync ? { ...config, archiveMode: "lark" } : config);
      return true;
    }
    if (readSceneCover && request.method === "GET" && pathname.startsWith(`${PREFIX}/scene-cover/`)) {
      const id = pathname.slice(`${PREFIX}/scene-cover/`.length);
      const coverKey = new URL(request.url, "http://localhost").searchParams.get("v");
      if (!isFurnitureSceneCode(id) || !/^[a-f0-9]{64}$/u.test(coverKey ?? "")) throw fail("家具场景封面不存在", 404);
      const image = await readSceneCover(id, coverKey);
      sendImage(response, image, { ifNoneMatch: request.headers["if-none-match"] });
      return true;
    }
    if (request.method === "POST" && pathname === `${PREFIX}/director-prompt/refresh`) {
      const directorPrompt = await readFurnitureDirectorPromptIdentity(getDirectorPrompt, { forceRefresh: true });
      sendJson(response, 200, { directorPrompt });
      return true;
    }
    if (request.method === "GET" && pathname.startsWith(`${PREFIX}/jobs/`)) {
      const jobId = pathname.slice(`${PREFIX}/jobs/`.length);
      if (!JOB_ID.test(jobId)) throw fail("家具宣传图任务 ID 无效");
      const snapshot = generationJobs.get(jobId);
      const admission = pending.get(jobId);
      const job = snapshot?.featureMode === FURNITURE_SHOWCASE_FEATURE ? snapshot : admission
        ? { jobId, featureMode: FURNITURE_SHOWCASE_FEATURE, status: "running", total: admission.total, completed: 0,
          message: "正在核验商品素材和生成设置", result: null, error: null }
        : null;
      sendJson(response, job ? 200 : 404, job ? { job } : { error: "家具宣传图任务不存在或已过期" });
      return true;
    }
    if (request.method !== "POST" || ![`${PREFIX}/generate`, `${PREFIX}/jobs`].includes(pathname)) return false;
    const body = await readJson(request);
    if (!isObject(body) || typeof body.jobId !== "string" || !JOB_ID.test(body.jobId)) throw fail("家具宣传图任务 ID 无效");
    const { jobId, input, ...extra } = body;
    if (!isObject(input) || Object.keys(extra).length) throw fail("家具宣传图请求格式无效");
    const fingerprint = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    const previous = admitted.get(jobId) || pending.get(jobId)?.fingerprint;
    if (previous && previous !== fingerprint) throw fail("同一任务 ID 不能用于不同输入，请新建任务", 409);
    const existing = generationJobs.get(jobId);
    if (existing) {
      if (existing.featureMode !== FURNITURE_SHOWCASE_FEATURE) throw fail("任务 ID 已用于其他功能", 409);
      sendJson(response, 202, { job: existing });
      return true;
    }
    if (admitted.has(jobId)) throw fail("家具宣传图任务已超过结果保留期，请新建任务", 409);
    let operation = pending.get(jobId)?.operation;
    if (!operation) {
      const { totalImages: total } = readFurnitureShowcaseBatch(input,
        getSceneTemplates ? { isAvailableScene: isFurnitureSceneCode } : undefined);
      operation = admit(jobId, input, fingerprint, total);
      pending.set(jobId, { operation, fingerprint, total });
    }
    let job;
    try { job = await operation; }
    finally { if (pending.get(jobId)?.operation === operation) pending.delete(jobId); }
    sendJson(response, 202, { job });
    return true;
  }
  handler.hasActiveJobs = () => pending.size > 0 || generationJobs.hasActiveJobs();
  return handler;
}
