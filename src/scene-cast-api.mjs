/**
 * [INPUT]: 依赖共享生成任务注册表与飞书同步调度、JSON读写、独立AI模特生成服务及本机OneAPI会话
 * [OUTPUT]: 提供模型及张数目录、幂等合成任务、只读恢复、原图对照及逐图成片与归档回执
 * [POS]: src 的AI模特HTTP边界，模型准入和生成复用同一会话，纳入应用更新忙碌守卫
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import { createGenerationJobRegistry } from "./generation-jobs.mjs";
import { SCENE_CAST_FEATURE, readSceneCastConfig, prepareSceneCastInput, prepareSceneCastBatchInput,
  assertSceneCastModelAccess, executeSceneCast, executeSceneCastBatch, sceneCastImageCount } from "./scene-cast-service.mjs";

const PREFIX = "/api/scene-cast";
const JOB_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{7,159}$/;
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const isObject = value => value && typeof value === "object" && !Array.isArray(value);

function originalAttachment({ originalUrl, fileName, mimeType }) {
  return { imageUrl: originalUrl, fileName, mimeType };
}

function sceneCastSyncInput(jobId, plan, result, imageIndex, imageCount) {
  const { request, upstream, workflow } = result;
  const { prompt, referenceImageCount, ...metadata } = upstream.metadata;
  const digest = createHash("sha256").update(JSON.stringify([jobId, plan.modelKey, imageIndex])).digest("hex");
  return {
    generationId: `scene-cast-${digest}`,
    durationMs: result.durationMs,
    finalPrompt: prompt,
    sourcePrompt: [request.requirements, request.position, request.action].filter(Boolean).join("\n"),
    modelLabel: plan.model.label,
    preview: { ...request, referenceImageCount, transport: upstream.transport },
    referenceImages: [originalAttachment(plan.source)],
    styleReferenceImages: plan.references.map(originalAttachment),
    resultImage: result.images[0],
    workflow: {
      ...metadata, feature: "scene-cast", sceneCastJobId: jobId, imageIndex, imageCount,
      workflowId: workflow.key, workflowVersion: workflow.version, model: request.model, modelKey: request.modelKey,
      provider: request.provider, cast: request.cast, position: request.position, action: request.action,
      requirements: request.requirements, resolvedRatio: request.resolvedRatio, sourceRender: request.sourceRender,
      requestId: upstream.requestId, usageCost: upstream.usageCost,
    },
  };
}

export function createSceneCastApiHandler({ getImageClient, getOneApiModels, readJson, sendJson, scheduleGenerationSync,
  generationJobs = createGenerationJobRegistry() }) {
  const pending = new Map();
  const admitted = new Map();

  function scheduleArchive(jobId, plans, result, imageCount) {
    if (!scheduleGenerationSync) return result;
    function archive(plan, image, imageIndex) {
      let sync;
      try { sync = scheduleGenerationSync(sceneCastSyncInput(jobId, plan, image, imageIndex, imageCount)); }
      catch { sync = { status: "failed", error: "未能启动飞书同步" }; }
      return { ...image, request: { ...image.request, syncMode: "lark" }, sync };
    }
    if (!Array.isArray(result.outputs)) return archive(plans[0], result, 1);
    const byModel = new Map(plans.map(plan => [plan.modelKey, plan]));
    return { ...result, outputs: result.outputs.map(output => output.status === "success"
      ? { ...output, result: archive(byModel.get(output.modelKey), output.result, output.index ?? 1) }
      : output) };
  }

  async function admit(jobId, input, fingerprint, imageCount) {
    const multipleModels = Object.hasOwn(input, "modelKeys");
    const options = { keepOriginalReferences: Boolean(scheduleGenerationSync) };
    const prepared = multipleModels ? await prepareSceneCastBatchInput(input, options) : [await prepareSceneCastInput(input, options)];
    const client = getImageClient();
    await assertSceneCastModelAccess(client, ...prepared);
    admitted.set(jobId, fingerprint);
    return generationJobs.enqueue(jobId, { featureMode: SCENE_CAST_FEATURE, total: prepared.length * imageCount }, async (update) => {
      const result = multipleModels || imageCount > 1 ? await executeSceneCastBatch(prepared, {
        client, imageCount,
        onProgress({ completed, total }) { update({ completed, message: `已完成 ${completed} / ${total} 张` }); },
      }) : await executeSceneCast(prepared[0], {
        client,
        onProgress(progress) { update({ message: progress.message, stages: progress }); },
      });
      return { ...scheduleArchive(jobId, prepared, result, imageCount), comparisonImage: { dataUrl: prepared[0].source.originalUrl } };
    });
  }

  async function handler(request, response, pathname) {
    if (request.method === "GET" && pathname === `${PREFIX}/config`) {
      const config = await readSceneCastConfig({ getOneApiModels });
      sendJson(response, 200, scheduleGenerationSync ? { ...config, archiveMode: "lark" } : config);
      return true;
    }
    if (request.method === "GET" && pathname.startsWith(`${PREFIX}/jobs/`)) {
      const jobId = pathname.slice(`${PREFIX}/jobs/`.length);
      if (!JOB_ID.test(jobId)) throw fail("AI模特任务ID无效");
      const admission = pending.get(jobId);
      const job = generationJobs.get(jobId) || (admission ? { jobId, featureMode: SCENE_CAST_FEATURE,
        status: "running", total: admission.total, completed: 0, message: "正在核验AI模特设置", result: null, error: null } : null);
      sendJson(response, job ? 200 : 404, job ? { job } : { error: "AI模特任务不存在或已过期" });
      return true;
    }
    if (request.method !== "POST" || pathname !== `${PREFIX}/jobs`) return false;
    const body = await readJson(request);
    if (!isObject(body) || typeof body.jobId !== "string" || !JOB_ID.test(body.jobId)) throw fail("AI模特任务ID无效");
    const { jobId, ...rest } = body;
    const input = Object.hasOwn(rest, "input") ? rest.input : rest;
    if (!isObject(input) || (Object.hasOwn(rest, "input") && Object.keys(rest).length !== 1)) throw fail("AI模特任务请求格式无效");
    const fingerprint = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    const previous = admitted.get(jobId) || pending.get(jobId)?.fingerprint;
    if (previous && previous !== fingerprint) throw fail("同一任务ID不能用于不同输入，请新建任务", 409);
    const existing = generationJobs.get(jobId);
    if (existing) {
      sendJson(response, 202, { job: existing });
      return true;
    }
    if (admitted.has(jobId)) throw fail("AI模特任务已超过结果保留期，请新建任务", 409);
    let operation = pending.get(jobId)?.operation;
    if (!operation) {
      const modelCount = Array.isArray(input.modelKeys) ? input.modelKeys.length : 1;
      const imageCount = sceneCastImageCount(input.imageCount, modelCount);
      operation = admit(jobId, input, fingerprint, imageCount);
      pending.set(jobId, { fingerprint, operation, total: modelCount * imageCount });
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
