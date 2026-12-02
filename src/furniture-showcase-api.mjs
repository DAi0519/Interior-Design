/**
 * [INPUT]: 依赖家具宣传图服务、飞书摄影导演上架版本和公开提示词身份、OneAPI 会话、共享任务注册表、飞书逐图归档调度和 HTTP JSON 边界
 * [OUTPUT]: 提供本机模型和多选张数能力、摄影导演提示词版本主动刷新、幂等提交、逐图进度、按 ID 查询和按实际模型及参考图归档的回执
 * [POS]: src 的家具宣传图 HTTP 路由，按提交的参考图和机位冻结同一批生成
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import { createGenerationJobRegistry } from "./generation-jobs.mjs";
import { readFurnitureDirectorPromptIdentity } from "./furniture-showcase-director.mjs";
import { FURNITURE_SHOWCASE_FEATURE, assertFurnitureShowcaseImageClient, executeFurnitureShowcase, prepareFurnitureShowcaseInput,
  readFurnitureShowcaseBatch, readFurnitureShowcaseConfig } from "./furniture-showcase-service.mjs";

const PREFIX = "/api/furniture-showcase";
const JOB_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{7,159}$/;
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const isObject = value => value && typeof value === "object" && !Array.isArray(value);

export function createFurnitureShowcaseApiHandler({ getImageClient, getOneApiModels, getDirectorPrompt, readJson, sendJson,
  scheduleGenerationSync, generationJobs = createGenerationJobRegistry() }) {
  const pending = new Map();
  const admitted = new Map();

  function archiveReferences({ source, perspective }) {
    const sameSource = source.originalSha256 === source.submittedSha256;
    const referenceImages = [{ imageUrl: source.originalUrl, fileName: source.fileName,
      mimeType: source.originalMimeType, sha256: source.originalSha256 }];
    const referenceRoles = [sameSource ? "original-and-submitted" : "original"];
    if (!sameSource) {
      referenceImages.push({ imageUrl: source.submittedUrl, fileName: "实际送模商品图",
        mimeType: source.submittedMimeType, sha256: source.submittedSha256 });
      referenceRoles.push("submitted");
    }
    if (perspective) {
      const { guide } = perspective;
      referenceImages.push({ imageUrl: guide.submittedUrl, fileName: guide.fileName,
        mimeType: guide.submittedMimeType, sha256: guide.submittedSha256 });
      referenceRoles.push("perspective-guide");
    }
    return { referenceImages, referenceRoles };
  }

  function attachArchives(jobId, prepared, result) {
    const plans = new Map(prepared.modelPlans.map(plan => [plan.modelKey, plan]));
    const { director, prompt, submittedPromptSha256 } = result.upstream.metadata;
    const request = { ...result.request, syncMode: "lark" };
    return { ...result, request, images: result.images.map(image => {
      const plan = plans.get(image.modelKey ?? request.modelKey);
      const { source, perspective, model, modelKey, size, quality } = plan;
      const imageRequest = { ...request, model: model.id, modelKey, size, quality };
      const { referenceImages, referenceRoles } = archiveReferences(plan);
      const index = image.index ?? 1;
      const generationId = `furniture-showcase-${createHash("sha256").update(JSON.stringify([jobId, index])).digest("hex")}`;
      const upstream = image.upstream ?? result.upstream;
      const { outputSha256 } = upstream.metadata;
      const archive = {
        generationId, modelLabel: model.label, durationMs: image.durationMs ?? result.durationMs,
        sourcePrompt: imageRequest.requirements, finalPrompt: prompt,
        preview: { outputFormat: imageRequest.outputFormat, quality, ratio: imageRequest.ratio,
          referenceImageCount: perspective ? 2 : 1, resolution: imageRequest.resolution, transport: upstream.transport },
        referenceImages, resultImage: { url: image.url, mimeType: "image/png", sha256: outputSha256 },
        workflow: { feature: result.workflow.key, workflowVersion: result.workflow.version,
          jobId, imageIndex: index, total: request.totalImages ?? request.imageCount, request: imageRequest,
          agentModelLabel: director?.model.label, agentCode: director?.asset.code, agentVersion: director?.asset.version,
          referenceRoles, originalSha256: source.originalSha256, submittedSha256: source.submittedSha256,
          perspectiveGuideSha256: perspective?.guide.submittedSha256, submittedPromptSha256,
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
    const prepared = await prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt });
    assertFurnitureShowcaseImageClient(prepared, client);
    if (input.directorModelKey && typeof client.generatePrompt !== "function") throw fail("当前连接不支持摄影导演推理", 409);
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
      const config = await readFurnitureShowcaseConfig({ getOneApiModels, getDirectorPrompt });
      sendJson(response, 200, scheduleGenerationSync ? { ...config, archiveMode: "lark" } : config);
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
      const { totalImages: total } = readFurnitureShowcaseBatch(input);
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
