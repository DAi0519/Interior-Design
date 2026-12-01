/**
 * [INPUT]: 依赖批量跑图服务、人物宠物适配器、真实 PNG 夹具及内存 OneAPI 与飞书替身
 * [OUTPUT]: 验证场景样本与多模型逐项配对、共用角色参考图、运行图像回执、同步补传和提交状态不明保护
 * [POS]: test 的人物宠物批量跑图跨服务合同，不调用真实模型或飞书
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import sharp from "sharp";
import { createBetaApiHandler, createBetaRunnerService } from "../src/beta-runner.mjs";
import { createBetaSceneCastService } from "../src/beta-scene-cast.mjs";

const featureMode = "sceneCast";
const sampleSetId = "SET-scene-cast";
const sampleIds = ["sample-a", "sample-b"];
const models = {
  gptImage25Sunburst: { id: "gpt-image-2.5-sunburst", label: "GPT Image 2.5 Sunburst" },
  banana21: { id: "gemini-nano-banana-2.1", label: "Banana 2.1" },
  seedream55: { id: "doubao-seedream-5.5", label: "Seedream 5.5" },
};

async function png(name, width, height, background) {
  const bytes = await sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
  return { name, dataUrl: `data:image/png;base64,${bytes.toString("base64")}`, type: "image/png", size: bytes.length };
}

const [sceneA, sceneB, person, pet] = await Promise.all([
  png("scene-a.png", 128, 96, "#bbaacc"),
  png("scene-b.png", 128, 72, "#99aaee"),
  png("person.png", 96, 128, "#ccddee"),
  png("pet.png", 96, 128, "#eeccbb"),
]);
const scenes = new Map([[sampleIds[0], sceneA], [sampleIds[1], sceneB]]);
const upload = ({ name, dataUrl }) => ({ name, dataUrl });

function batch(modelKeys = Object.keys(models)) {
  return {
    batchId: "BETA-scene-cast-test-001", jobId: "beta-scene-cast-test-001", featureMode,
    sampleSetId, testTime: "2026-11-30 12:40:00",
    sceneCast: {
      cast: { people: [{ age: "成年" }, {}], pets: [{}], interaction: "auto" },
      requirements: "人物在原有沙发旁，宠物趴在脚边",
      referenceImages: { people: [null, upload(person)], pet: upload(pet) },
    },
    items: sampleIds.flatMap(sampleId => modelKeys.map(modelKey => ({
      caseId: sampleId, sampleId, runId: `RUN-${sampleId}-${modelKey}`, modelLabel: "前端占位",
      input: { featureMode, modelKey, ratio: "auto", resolution: "2K",
        ...(modelKey === "gptImage25Sunburst" ? { quality: "medium" } : {}) },
    }))),
  };
}

function fixture({ failSyncOnce, failEdit, maxAttempts = 1, allowedModels = Object.values(models) } = {}) {
  const events = { read: [], begin: [], generate: [], sync: [] };
  const baseStore = {
    config: { baseUrl: "https://example.test/beta", tableId: "runs" },
    async verifySchema() {},
    async getSampleSet(setId) {
      assert.equal(setId, sampleSetId);
      return { status: "可用", featureMode: "whiteModel", recordId: "scene-set-record",
        samples: [...scenes].map(([sampleId, { type, size }]) => ({
          sampleId, recordId: `record-${sampleId}`, image: { type, size },
        })) };
    },
    async resolveSample(setId, sampleId, options) {
      assert.equal(setId, sampleSetId);
      assert.equal(options.targetFeatureMode, featureMode);
      assert.equal(options.recordId, `record-${sampleId}`);
      assert.equal(options.sampleSetRecordId, "scene-set-record");
      events.read.push(sampleId);
      return { image: scenes.get(sampleId) };
    },
    async beginRun(value) {
      events.begin.push(value);
      return { recordId: value.item.runId, recordUrl: `https://example.test/${value.item.runId}` };
    },
    async completeRun(recordId, result) {
      events.sync.push({ recordId, result });
      if (failSyncOnce === recordId) {
        failSyncOnce = null;
        throw new Error("飞书附件服务暂不可用");
      }
      return { recordId, recordUrl: `https://example.test/${recordId}` };
    },
    async failRun() {},
  };
  const outputs = new Map();
  async function generate(method, payload, onSubmitted) {
    events.generate.push({ method, payload });
    if (method === "editImageAsync") failEdit?.(onSubmitted);
    const [width, height] = payload.size.split("x").map(Number);
    if (!outputs.has(payload.size)) outputs.set(payload.size, png("result.png", width, height, "#abbaaa"));
    const result = await outputs.get(payload.size);
    return { images: [{ url: result.dataUrl }] };
  }
  const client = {
    async listModels() { return allowedModels; },
    editImageAsync: (payload, { onSubmitted }) => generate("editImageAsync", payload, onSubmitted),
    generateImage: payload => generate("generateImage", payload),
  };
  const service = createBetaRunnerService({
    baseStore, sceneCastService: createBetaSceneCastService({ getClient: () => client }), maxAttempts, sleep: async () => {},
    generationService: { async executeForMode() { assert.fail("人物宠物批跑应复用独立人物宠物服务"); } },
  });
  const api = createBetaApiHandler({ service, readJson: async ({ body }) => body,
    sendJson(response, status, value) { Object.assign(response, { status, value }); },
    getAgentModels() { assert.fail("人物宠物批跑不需要提示词 Agent"); },
  });
  return { events, service, async submit(body) {
    const response = {};
    assert.equal(await api({ method: "POST", body }, response, "/api/beta/jobs"), true);
    return response;
  } };
}

async function waitJob(service, jobId) {
  for (let turn = 0; turn < 400; turn += 1) {
    const job = service.getJob(jobId);
    if (job && job.status !== "running") return job;
    await setTimeout(10);
  }
  assert.fail("内存人物宠物批量任务未结算");
}

test("人物宠物批跑交叉配对场景和三个模型，空角色参考槽位保持编号", async () => {
  const { events, service, submit } = fixture();
  assert.ok((await service.config()).features.includes(featureMode));
  const request = batch();
  const response = await submit(request);
  assert.equal(response.status, 202);
  assert.equal(response.value.job.total, request.items.length);
  const job = await waitJob(service, request.jobId);

  assert.equal(job.status, "success", JSON.stringify(job.result?.warnings));
  assert.deepEqual(job.stages, { generated: 6, synced: 6 });
  assert.deepEqual(job.result.results.map(({ runId, caseId, modelLabel }) => [runId, caseId, modelLabel]),
    request.items.map(({ runId, sampleId, input }) => [runId, sampleId, models[input.modelKey].label]));
  assert.deepEqual(new Set(events.read), new Set(sampleIds));
  assert.equal(events.generate.length, request.items.length);
  assert.equal(events.begin.length, request.items.length);
  assert.equal(events.sync.length, request.items.length);
  for (const { id } of Object.values(models)) {
    assert.equal(new Set(events.generate.filter(({ payload }) => payload.model === id).map(({ payload }) => payload.size)).size, 2);
  }

  for (const { runId, sampleId, input } of request.items) {
    const scene = scenes.get(sampleId);
    const { id: modelId } = models[input.modelKey];
    const run = events.begin.find(event => event.item.runId === runId);
    const { result } = events.sync.find(event => event.recordId === runId);
    const calls = events.generate.filter(({ payload }) => payload.model === modelId && payload.images[0].image_url === scene.dataUrl);
    assert.equal(calls.length, 1);
    const [{ method, payload }] = calls;
    assert.equal(method, input.modelKey === "gptImage25Sunburst" ? "editImageAsync" : "generateImage");
    assert.equal(payload.n, 1);
    assert.equal(payload.quality, input.quality);
    assert.deepEqual(payload.images.map(({ image_url }) => image_url), [scene.dataUrl, person.dataUrl, pet.dataUrl]);
    assert.match(payload.prompt, /人物在原有沙发旁，宠物趴在脚边/);
    assert.equal(run.featureMode, featureMode);
    assert.equal(run.item.input.referenceImages[0].dataUrl, scene.dataUrl);
    assert.deepEqual(run.item.input.sceneCastReferenceImages.map(({ dataUrl }) => dataUrl), [person.dataUrl, pet.dataUrl]);
    assert.equal(result.images.length, 1);
    assert.deepEqual(result.upstream.metadata.referenceImages.map(({ role, imageIndex, subjectIndex }) =>
      [role, imageIndex, subjectIndex]), [["person", 2, 2], ["pet", 3, undefined]]);
    assert.equal(result.upstream.metadata.sourceFileName, scene.name);
  }
});

test("人物宠物批跑仅同步失败时保留原图与已成功项，重试只补飞书回执", async () => {
  const failedRun = "RUN-sample-b-banana21";
  const { events, service } = fixture({ failSyncOnce: failedRun });
  const request = batch(["banana21"]);
  await service.start(request);
  const failed = await waitJob(service, request.jobId);

  assert.equal(failed.status, "failed");
  assert.deepEqual(failed.stages, { generated: 2, synced: 1 });
  assert.deepEqual(failed.result.retryWork, { generate: 0, sync: 1, checkArchive: 0, blocked: 0 });
  const retryId = "beta-scene-cast-retry-001";
  await service.retry(request.jobId, { jobId: retryId });
  const done = await waitJob(service, retryId);

  assert.equal(done.status, "success", JSON.stringify(done.result?.warnings));
  assert.deepEqual(done.stages, { generated: 2, synced: 2 });
  assert.equal(events.generate.length, 2);
  assert.equal(events.begin.length, 2);
  const failedSyncs = events.sync.filter(({ recordId }) => recordId === failedRun);
  assert.equal(failedSyncs.length, 2);
  assert.strictEqual(failedSyncs[0].result, failedSyncs[1].result);
});

test("人物宠物批跑选中模型失权时不读取样本也不生成或建档", async () => {
  const { events, service } = fixture({ allowedModels: [models.banana21] });
  await assert.rejects(() => service.start(batch()), { statusCode: 409 });
  assert.deepEqual(events, { read: [], begin: [], generate: [], sync: [] });
});

test("人物宠物批跑拒绝重复的场景和模型组合及单项参考图", () => {
  const { events, service } = fixture();
  const duplicate = batch(["banana21"]);
  duplicate.items.push({ ...duplicate.items[0], runId: "RUN-duplicate-pair-001" });
  assert.throws(() => service.start(duplicate), { statusCode: 400 });

  const directUpload = batch(["banana21"]);
  directUpload.items[0].input.referenceImages = [upload(sceneA)];
  assert.throws(() => service.start(directUpload), { statusCode: 400 });
  assert.deepEqual(events, { read: [], begin: [], generate: [], sync: [] });
});

test("人物宠物提交状态不明时不自动重发，手动复用任务也不重复扣费", async context => {
  for (const [name, failEdit] of [
    ["已返回任务 ID 后掉线", onSubmitted => {
      onSubmitted({ id: "resp_scene_cast_accepted", status: "in_progress" });
      throw Object.assign(new Error("上游轮询连接中断"), { statusCode: 502 });
    }],
    ["提交响应未确认", () => { throw Object.assign(new Error("提交超时"), { statusCode: 504, code: "timeout" }); }],
  ]) {
    await context.test(name, async () => {
      const { events, service } = fixture({ failEdit, maxAttempts: 3 });
      const request = batch(["gptImage25Sunburst"]);
      request.items.splice(1);
      await service.start(request);
      const failed = await waitJob(service, request.jobId);

      assert.equal(failed.status, "failed");
      assert.deepEqual(failed.result.retryWork, { generate: 0, sync: 0, checkArchive: 0, blocked: 1 });
      assert.deepEqual(failed.result.warnings.map(({ retryable, sceneCastUnconfirmed }) => [retryable, sceneCastUnconfirmed]), [[false, true]]);
      assert.match(failed.result.warnings[0].message, /上游任务可能已提交/);
      assert.equal(events.generate.length, 1);

      const retryId = "beta-scene-cast-retry-001";
      await service.retry(request.jobId, { jobId: retryId });
      const retried = await waitJob(service, retryId);
      assert.equal(retried.status, "failed");
      assert.deepEqual(retried.result.retryWork, failed.result.retryWork);
      assert.deepEqual([events.begin.length, events.generate.length, events.sync.length], [1, 1, 0]);
    });
  }
});

test("人物宠物上游明确返回失败时仍可续下一次 Attempt", async () => {
  let failOnce = true;
  const { events, service } = fixture({ maxAttempts: 3, failEdit(onSubmitted) {
    if (!failOnce) return;
    failOnce = false;
    onSubmitted({ id: "resp_scene_cast_failed", status: "in_progress" });
    throw Object.assign(new Error("上游已明确结束"), { statusCode: 502, code: "async_failed" });
  } });
  const request = batch(["gptImage25Sunburst"]);
  request.items.splice(1);
  await service.start(request);
  const done = await waitJob(service, request.jobId);

  assert.equal(done.status, "success", JSON.stringify(done.result?.warnings));
  assert.deepEqual(events.begin.map(({ item }) => item.attempt), [1, 2]);
  assert.deepEqual([events.generate.length, events.sync.length], [2, 1]);
});
