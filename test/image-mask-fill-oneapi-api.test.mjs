/**
 * [INPUT]: 依赖二次编辑合成输入和客户端替身，以及图片工具接口、任务接口和生成服务
 * [OUTPUT]: 复核标注识别、后台任务输入冻结、权限复核及原任务回执
 * [POS]: test 的二次编辑 API 合同测试，全部使用本地替身
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createGenerationJobApiHandler } from "../src/generation-job-api.mjs";
import { createGenerationService } from "../src/generation-service.mjs";
import { createImageToolsApiHandler } from "../src/image-tools-api.mjs";
import { MASK_FILL_ONEAPI_MODEL } from "../src/image-mask-fill-oneapi.mjs";
import { catalog, clientFixture, descriptor, fixture, picture } from "./image-mask-fill-oneapi-fixture.mjs";

test("标注识别POST复用视觉客户端，仅送一张定位图且安全归一候选", async () => {
  const request = { method: "POST" };
  const response = {};
  const source = descriptor(await picture(224, 160, "#204060"));
  const selection = { type: "point", x: 0.3, y: 0.4 };
  let observed, sent, body = { image: source, selection };
  const handler = createImageToolsApiHandler({
    readJson: async () => body,
    sendJson: (target, status, data) => { sent = { target, status, data }; },
    getImageMaskFillAnalysisClient({ signal }) {
      assert.equal(signal.aborted, false);
      return { async analyzeImage(payload) {
        observed = payload;
        return { text: JSON.stringify({ suggestions: [
          { label: " 沙发布面 ", kind: "part", bbox: { x: 0.1, y: 0.2, width: 0.3, height: 0.45 } },
          { label: "沙发布面", kind: "object" },
          { label: "沙发", kind: "object", bbox: { x: 0.8, y: 0.2, width: 0.5, height: 0.3 } },
        ] }) };
      } };
    },
  });
  assert.equal(await handler(request, response, "/api/image-mask-fill/recognize"), true);
  assert.equal(observed.model, "deepseek-v4-flash-vision-exp");
  assert.match(observed.imageUrl, /^data:image\/jpeg;base64,/);
  assert.deepEqual(JSON.parse(observed.userPrompt), selection);
  assert.deepEqual(sent, { target: response, status: 200, data: { suggestions: [
    { label: "沙发布面", kind: "part", bbox: { x: 0.1, y: 0.2, width: 0.3, height: 0.45 } },
    { label: "沙发", kind: "object" },
  ] } });
  observed = null;
  body = { image: source, selection: { type: "point", x: 3, y: 0 } };
  await assert.rejects(handler(request, response, "/api/image-mask-fill/recognize"), { statusCode: 400 });
  assert.equal(observed, null);
});

test("后台入口冻结Sunburst真实身份，异步上游ID/状态进入可查询任务快照且复核权限", async () => {
  const input = await fixture(); delete input.maskImage;
  const client = clientFixture(); let queued, response, archive, snapshot;
  const service = createGenerationService({ imageMaskFillClient: { generateImage() { assert.fail("不能走Flux"); } },
    imageClientForModel(key) { assert.equal(key, "gptImage25Sunburst"); return client; },
    getSessionModelCatalog: async (actualClient, options) => { assert.equal(actualClient, client); assert.equal(options.force, true); return catalog(); },
    verifyMaskFillSyncContract: async () => {}, scheduleGenerationSync(value) { archive = value; return { status: "pending" }; } });
  const body = { jobId: "generation-sunburst-mask-12345", featureMode: "imageMaskFill", sharedInput: input,
    items: [{ key: "forged-flux-key", label: "forged-label", provider: "comfyui", input: {} }] };
  let permitted = true;
  const handler = createGenerationJobApiHandler({ generationJobs: {
    enqueue(id, details, run) { queued = { id, details, run }; snapshot = { jobId: id, ...details }; return { jobId: id }; },
    get(id) { return id === snapshot?.jobId ? snapshot : null; },
  },
    generationService: service, getImageMaskFillConfig: async () => ({ models: [{ key: "gptImage25Sunburst", modes: [{ key: "prompt", available: permitted, label: "Sunburst提示词编辑" }] }] }),
    readJson: async () => structuredClone(body), sendJson: (_, status, value) => { response = { status, ...value }; },
    verifySyncContract: async (_, scope) => { assert.deepEqual(scope, { scope: "imageMaskFill" }); } });
  await handler({ method: "POST" }, {}, "/api/generation-jobs");
  assert.equal(response.status, 202); assert.deepEqual(queued.details.stages, { imageEdit: "submitting" });
  const result = await queued.run(value => Object.assign(snapshot, value));
  assert.equal(result.outcomes[0].status, "fulfilled");
  assert.equal(result.outcomes[0].value.request.provider, "oneapi");
  assert.equal(result.outcomes[0].value.request.outputResolution, "1K");
  assert.equal(archive.workflow.quality, "medium");
  assert.equal(result.outcomes[0].item.key, "gptImage25Sunburst-prompt");
  assert.equal(client.requests.length, 1); assert.equal(archive.modelLabel, MASK_FILL_ONEAPI_MODEL.label);
  assert.equal(client.asyncRequests.length, 1); assert.equal(client.syncRequests.length, 0);
  await handler({ method: "GET" }, {}, `/api/generation-jobs/${body.jobId}`);
  assert.equal(response.status, 200);
  assert.equal(response.job.stages.upstreamResponseId, "resp_mask_synthetic");
  assert.equal(response.job.stages.upstreamStatus, "queued");
  permitted = false; queued = null;
  await handler({ method: "POST" }, {}, "/api/generation-jobs");
  assert.equal(response.status, 409); assert.equal(queued, null); assert.equal(client.requests.length, 1);
});

test("GPT空指令参考任务入队冻结用途/模式/空原文/矩形和多边形，后续共享点对象不改变执行区域", async () => {
  for (const fillReferencePurpose of [undefined, "object", "material"]) for (const editRegion of [{ x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
    { type: "polygon", points: [{ x: 0.25, y: 0.25 }, { x: 0.75, y: 0.25 }, { x: 0.5, y: 0.75 }] }]) {
    const expectedRegion = structuredClone(editRegion);
    const expectedPurpose = fillReferencePurpose || "object";
    const sharedInput = await fixture(96, 64, { editRegion, ...(fillReferencePurpose !== undefined ? { fillReferencePurpose } : {}), maskFillMode: "reference", fillReferenceImage: descriptor(await picture(48, 80, "#6789ab")) });
    delete sharedInput.maskImage; delete sharedInput.prompt;
    const body = { jobId: "generation-sunburst-box-12345", featureMode: "imageMaskFill", sharedInput,
      items: [{ key: "forged-key", provider: "comfyui", input: {} }] };
    let queued, response, executed;
    const handler = createGenerationJobApiHandler({
      generationJobs: { enqueue(id, details, run) { queued = { id, details, run }; return { jobId: id }; } },
      generationService: { async executeForMode(mode, input) { executed = { mode, input }; return { ok: true }; } },
      getImageMaskFillConfig: async () => ({ models: [{ key: "gptImage25Sunburst", modes: [{ key: "reference", available: true, label: "Sunburst参考图编辑" }] }] }),
      readJson: async () => body, sendJson: (_, status, value) => { response = { status, ...value }; }, verifySyncContract: async () => {},
    });
    await handler({ method: "POST" }, {}, "/api/generation-jobs");
    assert.equal(response.status, 202);
    assert.deepEqual(queued.details.stages, { imageEdit: "submitting" });
    assert.equal(body.items[0].provider, "oneapi");
    sharedInput.fillReferencePurpose = expectedPurpose === "object" ? "material" : "object";
    if (editRegion.type === "polygon") editRegion.points[0].x = 0.75;
    else editRegion.x = 0.75;
    const result = await queued.run(() => {});
    assert.equal(result.outcomes[0].status, "fulfilled");
    assert.equal(executed.mode, "imageMaskFill");
    assert.deepEqual(executed.input.editRegion, expectedRegion);
    assert.equal(executed.input.prompt, "");
    assert.equal(executed.input.maskFillMode, "reference");
    assert.equal(executed.input.fillReferencePurpose, expectedPurpose);
    assert.equal(executed.input.fillReferenceImage.dataUrl, sharedInput.fillReferenceImage.dataUrl);
    assert.equal(executed.input.maskFillModel, "gptImage25Sunburst");
    assert.equal(executed.input.maskExpand, 0);
    assert.equal(Object.hasOwn(executed.input, "maskImage"), false);
    assert.equal(result.outcomes[0].item.key, "gptImage25Sunburst-reference");
  }
});
