/**
 * [INPUT]: 依赖家具宣传图服务、飞书摄影导演上架版本、现有 OneAPI 会话、共享生成任务注册表和 HTTP JSON 边界
 * [OUTPUT]: 提供本机模型能力查询、幂等生成提交、按任务 ID 还原和忙碌状态
 * [POS]: src 的家具宣传图 HTTP 路由，按提交的参考图和机位冻结一次生成
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import { createGenerationJobRegistry } from "./generation-jobs.mjs";
import { FURNITURE_SHOWCASE_FEATURE, executeFurnitureShowcase, prepareFurnitureShowcaseInput,
  readFurnitureShowcaseConfig } from "./furniture-showcase-service.mjs";

const PREFIX = "/api/furniture-showcase";
const JOB_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{7,159}$/;
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const isObject = value => value && typeof value === "object" && !Array.isArray(value);

export function createFurnitureShowcaseApiHandler({ getImageClient, getOneApiModels, getDirectorPrompt, readJson, sendJson,
  generationJobs = createGenerationJobRegistry() }) {
  const pending = new Map();
  const admitted = new Map();

  async function admit(jobId, input, fingerprint) {
    const client = await getImageClient();
    let catalog;
    try { catalog = await client.listModels(); }
    catch { throw fail("无法读取 OneAPI 模型权限，请检查连接", 409); }
    const prepared = await prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt });
    if (typeof client[prepared.method] !== "function") throw fail("当前连接不支持该模型的图片编辑", 409);
    if (input.directorModelKey && typeof client.generatePrompt !== "function") throw fail("当前连接不支持摄影导演推理", 409);
    const job = generationJobs.enqueue(jobId, { featureMode: FURNITURE_SHOWCASE_FEATURE, total: 1 }, update =>
      executeFurnitureShowcase(prepared, { client, onProgress(progress) { update({ message: progress.message, stages: progress }); } }));
    admitted.set(jobId, fingerprint);
    return job;
  }

  async function handler(request, response, pathname) {
    if (request.method === "GET" && pathname === `${PREFIX}/config`) {
      sendJson(response, 200, await readFurnitureShowcaseConfig({ getOneApiModels, getDirectorPrompt }));
      return true;
    }
    if (request.method === "GET" && pathname.startsWith(`${PREFIX}/jobs/`)) {
      const jobId = pathname.slice(`${PREFIX}/jobs/`.length);
      if (!JOB_ID.test(jobId)) throw fail("家具宣传图任务 ID 无效");
      const snapshot = generationJobs.get(jobId);
      const job = snapshot?.featureMode === FURNITURE_SHOWCASE_FEATURE ? snapshot : pending.has(jobId)
        ? { jobId, featureMode: FURNITURE_SHOWCASE_FEATURE, status: "running", total: 1, completed: 0,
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
      operation = admit(jobId, input, fingerprint);
      pending.set(jobId, { operation, fingerprint });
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
