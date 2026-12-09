/**
 * [INPUT]: 依赖 Beta 任务与样本服务及共享 HTTP 响应函数
 * [OUTPUT]: 提供批量跑图配置、原图及逐样本编辑设置读写、状态查询、重试与提示词模型权限校验
 * [POS]: src 的 Beta HTTP 边界，由主服务器组合
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const inputError = message => Object.assign(new Error(message), { statusCode: 400 });

export function assertBetaPromptAgentAccess(batch, agentModels) {
  if (!["whiteModel", "emptyRoom", "roomRenovation", "styleTransfer"].includes(batch?.featureMode)) return;
  const available = new Map(agentModels.map((model) => [model.key, model]));
  const keys = new Set((batch.items || []).map((item) => item?.input?.promptAgentModelKey));
  for (const key of keys) {
    const model = available.get(key);
    if (!model?.selectable) {
      throw inputError(`${model?.label || "所选提示词模型"} 当前未向这个 API Key 开放；请切换可用模型后重新运行`);
    }
  }
}

export function createBetaApiHandler({ getAgentModels, readJson, sendImage, sendJson, service }) {
  return async function handleBetaApi(request, response, pathname) {
    if (request.method === "GET" && pathname === "/api/beta/config") {
      sendJson(response, 200, await service.config());
      return true;
    }
    if (request.method === "GET" && pathname === "/api/beta/floor-plan-camera/config") {
      sendJson(response, 200, await service.getFloorPlanCameraConfig());
      return true;
    }
    if (request.method === "GET" && pathname === "/api/beta/sample-sets") {
      sendJson(response, 200, { sampleSets: await service.listSampleSets() });
      return true;
    }
    if (request.method === "POST" && pathname === "/api/beta/sample-sets") {
      const body = await readJson(request);
      if (body.samples?.length) throw inputError("请先创建样本集，再逐张上传样本");
      sendJson(response, 201, { sampleSet: await service.createSampleSet(body) });
      return true;
    }
    const settingsRoute = pathname.match(/^\/api\/beta\/sample-sets\/([^/]+)\/samples\/([^/]+)\/mask-fill-settings$/);
    if (settingsRoute && ["GET", "PUT"].includes(request.method)) {
      const setId = decodeURIComponent(settingsRoute[1]), sampleId = decodeURIComponent(settingsRoute[2]);
      const result = request.method === "GET" ? await service.getSampleMaskFillSettings(setId, sampleId)
        : await service.putSampleMaskFillSettings(setId, sampleId, await readJson(request));
      sendJson(response, 200, result);
      return true;
    }
    const sampleImageRoute = pathname.match(/^\/api\/beta\/sample-sets\/([^/]+)\/samples\/([^/]+)\/(image|source)$/);
    if (request.method === "GET" && sampleImageRoute) {
      const set = decodeURIComponent(sampleImageRoute[1]);
      const sample = decodeURIComponent(sampleImageRoute[2]);
      const image = sampleImageRoute[3] === "source" ? await service.getSampleSource(set, sample) : await service.getSampleImage(set, sample);
      sendImage(response, image,
        { ifNoneMatch: request.headers?.["if-none-match"] });
      return true;
    }
    const sampleCameraRoute = pathname.match(/^\/api\/beta\/sample-sets\/([^/]+)\/samples\/([^/]+)\/camera-annotation$/);
    if (request.method === "GET" && sampleCameraRoute) {
      sendJson(response, 200, await service.getSampleCameraAnnotation(decodeURIComponent(sampleCameraRoute[1]), decodeURIComponent(sampleCameraRoute[2])));
      return true;
    }
    const sampleUploadRoute = pathname.match(/^\/api\/beta\/sample-sets\/([^/]+)\/samples$/);
    if (request.method === "POST" && sampleUploadRoute) {
      sendJson(response, 201, { sample: await service.addSample(decodeURIComponent(sampleUploadRoute[1]), await readJson(request)) });
      return true;
    }
    const sampleCompleteRoute = pathname.match(/^\/api\/beta\/sample-sets\/([^/]+)\/complete$/);
    if (request.method === "POST" && sampleCompleteRoute) {
      sendJson(response, 200, { sampleSet: await service.completeSampleSet(decodeURIComponent(sampleCompleteRoute[1]), await readJson(request)) });
      return true;
    }
    if (request.method === "GET" && pathname.startsWith("/api/beta/sample-sets/")) {
      const sampleSetId = decodeURIComponent(pathname.slice("/api/beta/sample-sets/".length));
      const sampleSet = await service.getSampleSet(sampleSetId);
      sendJson(
        response,
        sampleSet ? 200 : 404,
        sampleSet ? { sampleSet } : { error: "样本集不存在或已归档" },
      );
      return true;
    }
    const retryRoute = pathname.match(/^\/api\/beta\/jobs\/([^/]+)\/retry$/);
    if (request.method === "POST" && retryRoute) {
      sendJson(response, 202, { job: await service.retry(decodeURIComponent(retryRoute[1]), await readJson(request)) });
      return true;
    }
    if (request.method === "GET" && pathname.startsWith("/api/beta/jobs/")) {
      const jobId = decodeURIComponent(pathname.slice("/api/beta/jobs/".length));
      let job = service.getJob(jobId);
      if (job?.status === "running" && job.result && new URL(request.url || pathname, "http://localhost").searchParams.get("view") === "progress") {
        const { batchId, retryOfJobId, retryScope, warnings } = job.result;
        job = { ...job, result: { batchId, retryOfJobId, warnings, ...(retryScope ? { retryScope } : {}) } };
      }
      sendJson(response, job ? 200 : 404, job ? { job } : { error: "批量跑图任务不存在或已过期" });
      return true;
    }
    if (request.method === "POST" && pathname === "/api/beta/jobs") {
      const body = await readJson(request);
      const jobId = String(body.jobId || "").trim();
      const existing = jobId && jobId !== body.retryOfJobId && service.getJob?.(jobId);
      if (existing) {
        sendJson(response, 202, { job: existing });
        return true;
      }
      if (!(body.retryOfJobId && body.retryScope === "sync")
        && ["whiteModel", "emptyRoom", "roomRenovation", "styleTransfer"].includes(body.featureMode)) {
        assertBetaPromptAgentAccess(body, await getAgentModels());
      }
      sendJson(response, 202, { job: await service.start(body) });
      return true;
    }
    return false;
  };
}
