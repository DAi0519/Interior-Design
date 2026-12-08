/**
 * [INPUT]: 依赖真实内存图片、Beta 二次编辑适配、HTTP、批量任务和归档替身
 * [OUTPUT]: 覆盖四种方式、逐样本原图准入、归档投影、原件接口及未确认提交和仅同步重试
 * [POS]: test 的批量二次编辑合同测试；不读写飞书、不调用模型
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import sharp from "sharp";

import {
  normalizeBetaMaskFillInput, publicBetaMaskFillConfig,
  validateBetaMaskFillItem, verifyBetaMaskFillBatch,
} from "../src/beta-mask-fill.mjs";
import { readImageMaskFillConfig } from "../src/image-mask-fill-service.mjs";
import { createBetaApiHandler, createBetaRunnerService } from "../src/beta-runner.mjs";
import { maskFillArchiveReferences, maskFillArchiveSnapshot } from "../src/beta-mask-fill-archive.mjs";

const gpt = "gptImage25Sunburst";
const removalBox = { x: 0.15, y: 0.2, width: 0.2, height: 0.3 };
const mark = { number: 3, label: "茶几", description: "换成黑色", selection: { type: "point", x: 0.2, y: 0.4 } };
const picture = (width, height, background) => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
const descriptor = (bytes, name = "sample.png", type = "image/png") => ({
  dataUrl: `data:${type};base64,${bytes.toString("base64")}`, name, size: bytes.length, type,
});
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

test("Beta二次编辑按每个样本保留原始指令、参考图、消除选区或编号标注", async () => {
  const original = await picture(240, 160, "#68747b");
  const reference = descriptor(await picture(60, 80, "#ea9988"), "reference.png");
  const mask = descriptor(await picture(240, 160, "#fff"), "mask.png");
  const items = [
    { modelKey: gpt, maskFillMode: "prompt", prompt: " 单独改灯具 ", quality: "high" },
    { modelKey: gpt, maskFillMode: "reference", prompt: "", fillReferencePurpose: "material", fillReferenceImage: reference },
    { modelKey: gpt, maskFillMode: "prompt", maskFillOperation: "remove", prompt: "移除左侧物品", editRegion: { ...removalBox } },
    { modelKey: "seedream55", maskFillMode: "annotations", prompt: "[@mark:#3:茶几]", annotations: [structuredClone(mark)] },
    { modelKey: "flux2Klein", maskFillMode: "prompt", prompt: "替换地毯", maskImage: mask, inferenceTier: "4k", maskExpand: 24 },
  ];
  const normalized = items.map(input => normalizeBetaMaskFillInput({ ...input, expectedSourceSha256: sha(original) }));
  items[2].editRegion.x = 0.65;
  items[3].annotations[0].selection.x = 0.9;
  assert.deepEqual(normalized.map(item => item.prompt), ["单独改灯具", "", "移除左侧物品", "[@mark:#3:茶几]", "替换地毯"]);
  assert.equal(normalized[0].quality, "high");
  assert.equal(normalized[0].outputResolution, "1K");
  assert.equal(normalized[1].fillReferenceImage.dataUrl, reference.dataUrl);
  assert.equal(normalized[2].editRegion.x, removalBox.x);
  assert.deepEqual(normalized[3].annotations, [mark]);
  assert.equal(normalized[3].quality, undefined);
  assert.equal(normalized[4].maskImage.dataUrl, mask.dataUrl);
  assert.equal(normalized[4].maskExpand, 24);
  assert.ok(normalized.every(({ featureMode, modelKey, maskFillModel, referenceImages }) =>
    featureMode === "imageMaskFill" && modelKey === maskFillModel && !referenceImages));

  const validated = await Promise.all(normalized.map(input => validateBetaMaskFillItem({ ...input, referenceImages: [descriptor(original)] })));
  assert.deepEqual(validated.map(item => item.mode), ["prompt", "reference", "prompt", "annotations", "prompt"]);
  assert.ok(validated.every(item => item.source.originalSha256 === sha(original)));
  assert.equal(validated[2].maskFillOperation, "remove");
  assert.deepEqual(validated[3].annotations, [mark]);
});

test("Beta二次编辑冻结预览原文件摘要，并在执行前拒绝换图与真实遮罩尺寸错配", async () => {
  const original = await picture(160, 96, "#57453f");
  const replacement = await picture(160, 96, "#cc3400");
  const sample = { modelKey: gpt, maskFillMode: "prompt", prompt: "改为白色", expectedSourceSha256: sha(original) };
  const input = normalizeBetaMaskFillInput(sample);
  assert.equal(await validateBetaMaskFillItem({ ...input, referenceImages: [descriptor(original)] })
    .then(result => result.source.originalSha256), sha(original));
  await assert.rejects(validateBetaMaskFillItem({ ...input, referenceImages: [descriptor(replacement)] }),
    { statusCode: 409, retryable: false, message: /样本原图已改变/ });
  const noDigest = normalizeBetaMaskFillInput({ ...sample, expectedSourceSha256: undefined });
  await validateBetaMaskFillItem({ ...noDigest, referenceImages: [descriptor(original)] });
  const rotated = await sharp(original).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const rotatedInput = normalizeBetaMaskFillInput({ ...sample, expectedSourceSha256: sha(rotated) });
  const { source } = await validateBetaMaskFillItem({ ...rotatedInput,
    referenceImages: [descriptor(rotated, "portrait.jpg", "image/jpeg")] });
  assert.equal(source.originalSha256, sha(rotated));
  assert.notEqual(source.sha256, source.originalSha256);
  assert.deepEqual([source.width, source.height], [96, 160]);
  const wrongMask = normalizeBetaMaskFillInput({ ...sample, maskImage: descriptor(await picture(159, 96, "#fff")) });
  await assert.rejects(validateBetaMaskFillItem({ ...wrongMask, referenceImages: [descriptor(original)] }),
    { statusCode: 400, retryable: false, message: /遮罩尺寸/ });
});

test("非法模式组合、模型冲突和直传主图于Beta二次编辑入队前拒绝", async () => {
  const image = descriptor(await picture(180, 120, "#fff"));
  const input = { modelKey: gpt, maskFillMode: "prompt", prompt: "替换为白色" };
  for (const invalid of [
    { maskFillModel: "gptImage26Flare" }, { referenceImages: [image] }, { styleReferenceImages: [image] },
    { lightingReferenceImages: [image] }, { expectedSourceSha256: "NOT-SHA256" }, { prompt: "  " },
    { modelKey: "seedream55" }, { maskFillOperation: "remove" }, { maskFillMode: "reference" },
    { maskImage: image, editRegion: removalBox }, { fillReferenceImage: image }, { annotations: [mark] },
    { maskFillMode: "annotations", prompt: "", annotations: [mark, mark] },
    { maskFillMode: "annotations", annotations: [mark], maskImage: image },
    { modelKey: "seedream55", maskFillMode: "annotations", annotations: [mark], quality: "high" },
  ]) {
    assert.throws(() => normalizeBetaMaskFillInput({ ...input, ...invalid }), { statusCode: 400, retryable: false });
  }
});

test("Beta目录只公开支持路径，严格检查选中模型和编辑能力，不自动替代", async () => {
  const raw = await readImageMaskFillConfig(null, { getOneApiModels: async () => [
    { id: "gpt-image-2.5-sunburst" }, { id: "doubao-seedream-5.5" },
  ] });
  const cfg = publicBetaMaskFillConfig(raw);
  assert.equal(cfg.maxAnnotations, 16);
  assert.equal(cfg.imagePolicy.maxBytesPerImage, 6 * 1024 * 1024);
  assert.equal(cfg.imagePolicy.maxEdge, 4096);
  assert.equal(cfg.models.some(model => Object.hasOwn(model, "id")), false);
  assert.deepEqual(cfg.models.find(model => model.key === "seedream55").modes.map(mode => mode.key), ["annotations"]);
  assert.equal(cfg.models.find(model => model.key === gpt).defaultQuality, "medium");
  const item = { input: normalizeBetaMaskFillInput({ modelKey: gpt, maskFillMode: "prompt", maskFillOperation: "remove",
    prompt: "去掉桌上的花盆", editRegion: removalBox }) };
  verifyBetaMaskFillBatch({ items: [item] }, raw);
  assert.equal(item.modelLabel, "GPT Image 2.5 Sunburst");
  assert.throws(() => verifyBetaMaskFillBatch({ items: [item] }, { ...raw, removalPromptVersion: undefined }),
    { statusCode: 409, retryable: false, message: /局部消除提示词版本/ });
  const blocked = { input: normalizeBetaMaskFillInput({ modelKey: "gptImage26Flare", maskFillMode: "annotations",
    prompt: "", annotations: [mark] }) };
  assert.throws(() => verifyBetaMaskFillBatch({ items: [blocked] }, raw), { statusCode: 409, retryable: false });
});

async function batchFixture({ failGenerate, failSync } = {}) {
  const featureMode = "imageMaskFill";
  const sampleSetId = "set-edit-fixture";
  const setRecordId = "set-record";
  const sources = new Map(await Promise.all([
    ["sample-a", 180, 120, "#547857"],
    ["sample-b", 224, 144, "#264961"],
  ].map(async ([sampleId, width, height, color]) => {
    const bytes = await picture(width, height, color);
    return [sampleId, { bytes, image: descriptor(bytes, `${sampleId}.png`) }];
  })));
  const mask = descriptor(await picture(180, 120, "#fff"), "sample-a-mask.png");
  const events = { schema: [], sets: [], resolves: [], sourceRequests: [], starts: [], executions: [], finishes: [], failures: [] };
  const baseStore = {
    config: { baseUrl: "https://beta.example.test", tableId: "run-table" },
    verifySchema(options) { events.schema.push(options); },
    async getSampleSet(id) {
      assert.equal(id, sampleSetId);
      events.sets.push(id);
      return { featureMode, recordId: setRecordId, status: "可用",
        samples: [...sources].map(([sampleId, { image }]) => ({
          sampleId, recordId: `src-${sampleId}`, image: { type: image.type, size: image.size },
        })) };
    },
    async resolveSample(id, sampleId, options) {
      assert.equal(id, sampleSetId);
      assert.deepEqual(options, { recordId: `src-${sampleId}`, sampleSetRecordId: setRecordId, targetFeatureMode: featureMode });
      events.resolves.push(sampleId);
      return { image: sources.get(sampleId).image };
    },
    async getSampleSource(id, sampleId) {
      events.sourceRequests.push([id, sampleId]);
      const { bytes, image } = sources.get(sampleId);
      return { bytes, contentType: image.type, etag: `"${sha(bytes)}"` };
    },
    async beginRun({ item, ...run }) {
      const { input } = item;
      events.starts.push({ item, ...run, snapshot: maskFillArchiveSnapshot(input), auxiliary: maskFillArchiveReferences(input) });
      return { recordId: item.runId, recordUrl: `https://beta.example.test/${item.runId}` };
    },
    async completeRun(recordId, result) {
      events.finishes.push({ recordId, result });
      failSync?.(recordId);
      return { recordId, recordUrl: `https://beta.example.test/${recordId}`, previewUrl: result.images[0].url };
    },
    async failRun(recordId, error, options) { events.failures.push({ recordId, error, ...options }); },
  };
  const rawConfig = await readImageMaskFillConfig(null, {
    getOneApiModels: async () => [{ id: "gpt-image-2.5-sunburst" }],
  });
  const service = createBetaRunnerService({
    baseStore, getMaskFillConfig: async () => rawConfig,
    generationService: {
      async executeForMode(mode, input, options) {
        events.executions.push({ mode, input });
        failGenerate?.(input, options);
        return { images: [{ url: input.referenceImages[0].dataUrl }],
          request: { maskFillMode: input.maskFillMode, ...(input.annotations ? { annotations: input.annotations } : {}) } };
      },
    },
    sleep: async () => { throw new Error("二次编辑不应进入付费自动重试"); },
  });
  const handler = createBetaApiHandler({
    service, readJson: async ({ body }) => body,
    sendJson(res, status, body) { Object.assign(res, { status, body }); },
    sendImage(res, image, options) { Object.assign(res, { image, options }); },
    getAgentModels: async () => { throw new Error("二次编辑不应读取提示词 Agent 权限"); },
  });
  async function http(method, path, { body, headers } = {}) {
    const response = {};
    assert.equal(await handler({ method, body, headers }, response, path), true);
    return response;
  }
  const request = {
    featureMode, sampleSetId, testTime: "2026-12-07 10:00:00", jobId: "beta-mask-fill-fixture-01", batchId: "BETA-mask-fill-fixture-01",
    assets: { "mask-a": [mask] },
    items: [...sources].map(([sampleId, { bytes }], index) => ({
      sampleId, caseId: sampleId, runId: `RUN-${sampleId}-mask-fill`, modelLabel: "忽略客户端标签",
      ...(index === 0 ? { maskImageAssetKey: "mask-a" } : {}),
      input: { modelKey: gpt, expectedSourceSha256: sha(bytes),
        ...(index === 0 ? { maskFillMode: "prompt", prompt: "换成米白" } : {
          maskFillMode: "annotations", prompt: "处理[@mark:#3:茶几]", annotations: [structuredClone(mark)],
        }),
      },
    })),
  };
  return { events, http, request, sources };
}

async function waitForBatch(http, jobId) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const { status, body } = await http("GET", `/api/beta/jobs/${jobId}`);
    assert.equal(status, 200);
    if (body.job.status !== "running") return body.job;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error("内存 Beta 任务未进入终态");
}

test("批量二次编辑HTTP逐张使用真实原图，遮罩资产和标记只进入各自Run与归档", async () => {
  const { events, http, request, sources } = await batchFixture();
  const config = await http("GET", "/api/beta/config");
  assert.equal(config.body.features.includes("imageMaskFill"), true);
  assert.equal(config.body.maskFill.supportsMarkEdit, true);

  const sourceResponse = await http("GET", `/api/beta/sample-sets/${request.sampleSetId}/samples/sample%2Db/source`,
    { headers: { "if-none-match": '"existing-etag"' } });
  assert.deepEqual(events.sourceRequests, [[request.sampleSetId, "sample-b"]]);
  assert.equal(sourceResponse.image.contentType, "image/png");
  assert.equal(sourceResponse.image.etag, `"${sha(sources.get("sample-b").bytes)}"`);
  assert.deepEqual(sourceResponse.image.bytes, sources.get("sample-b").bytes);
  assert.deepEqual(sourceResponse.options, { ifNoneMatch: '"existing-etag"' });

  assert.equal((await http("POST", "/api/beta/jobs", { body: request })).status, 202);
  assert.equal((await http("POST", "/api/beta/jobs", { body: request })).status, 202);
  const job = await waitForBatch(http, request.jobId);
  assert.equal(job.status, "success");
  assert.deepEqual(job.result.results.map(item => item.caseId), ["sample-a", "sample-b"]);
  assert.deepEqual(events.schema, [{ featureMode: "imageMaskFill" }]);
  assert.deepEqual(events.resolves.sort(), ["sample-a", "sample-b"]);
  assert.equal(events.executions.length, 2);
  assert.equal(events.finishes.length, 2);
  for (const { item, snapshot, auxiliary } of events.starts) {
    const source = sources.get(item.sampleId);
    const execution = events.executions.find(({ input }) => input.referenceImages[0].name === source.image.name);
    assert.equal(execution.mode, "imageMaskFill");
    assert.equal(execution.input.referenceImages[0].dataUrl, source.image.dataUrl);
    assert.equal(item.modelLabel, "GPT Image 2.5 Sunburst");
    assert.equal(snapshot.expectedSourceSha256, sha(source.bytes));
    assert.doesNotMatch(JSON.stringify(snapshot), /data:image/);
    if (item.sampleId === "sample-a") {
      assert.equal(execution.input.maskFillMode, "prompt");
      assert.equal(execution.input.prompt, "换成米白");
      assert.equal(execution.input.maskImage.dataUrl, request.assets["mask-a"][0].dataUrl);
      assert.deepEqual(snapshot.maskFillAttachmentRoles, ["drawn-mask"]);
      assert.deepEqual(auxiliary, [execution.input.maskImage]);
      assert.equal(snapshot.annotations, undefined);
    } else {
      assert.equal(execution.input.maskFillMode, "annotations");
      assert.equal(execution.input.prompt, "处理[@mark:#3:茶几]");
      assert.deepEqual(execution.input.annotations, [mark]);
      assert.deepEqual(snapshot.annotations, [mark]);
      assert.deepEqual(auxiliary, []);
    }
  }
  assert.equal(events.starts.length, 2);
});

test("批量二次编辑确认已提交后超时不再出图，归档失败只复用原成片", async () => {
  let syncFailures = 1;
  const { events, http, request } = await batchFixture({
    failGenerate(input, { onProgress }) {
      if (input.referenceImages[0].name !== "sample-a.png") return;
      onProgress({ upstreamResponseId: "resp_original_mask_a" });
      throw Object.assign(new Error("等待上游超时"), { statusCode: 504, code: "timeout" });
    },
    failSync() { if (syncFailures-- > 0) throw new Error("归档连接暂时中断"); },
  });
  const endpoint = `/api/beta/jobs/${request.jobId}/retry`;
  await http("POST", "/api/beta/jobs", { body: request });
  const job = await waitForBatch(http, request.jobId);
  assert.equal(job.status, "failed");
  assert.deepEqual(job.result.retryWork, { generate: 0, sync: 1, checkArchive: 0, blocked: 1 });
  const uncertain = job.result.warnings.find(warning => warning.caseId === "sample-a");
  assert.equal(uncertain.maskFillUnconfirmed, true);
  assert.equal(uncertain.retryable, false);
  assert.match(uncertain.message, /请先核对原二次编辑任务（resp_original_mask_a）/);
  await assert.rejects(http("POST", endpoint, { body: { jobId: "beta-mask-fill-retry-gen", retryScope: "generation" } }), { statusCode: 409 });
  const retryId = "beta-mask-fill-retry-sync";
  assert.equal((await http("POST", endpoint, { body: { jobId: retryId, retryScope: "sync" } })).status, 202);
  const retry = await waitForBatch(http, retryId);
  assert.equal(retry.status, "failed");
  assert.deepEqual(retry.result.retryWork, { generate: 0, sync: 0, checkArchive: 0, blocked: 1 });
  assert.deepEqual(retry.result.results.map(item => item.caseId), ["sample-b"]);
  assert.deepEqual(events.failures.map(({ recordId, retainArchive }) => [recordId, retainArchive]).sort(), [
    ["RUN-sample-a-mask-fill", false], ["RUN-sample-b-mask-fill", true],
  ]);
  assert.equal(events.sets.length, 1);
  assert.equal(events.resolves.length, 2);
  assert.equal(events.starts.length, 2);
  assert.equal(events.executions.length, 2);
  assert.equal(events.finishes.length, 2);
  assert.equal(events.finishes[0].recordId, events.finishes[1].recordId);
  assert.strictEqual(events.finishes[0].result, events.finishes[1].result);
});
