/**
 * [INPUT]: 依赖真实内存图片、Beta 附件打包、二次编辑适配、HTTP、批量任务和归档替身
 * [OUTPUT]: 覆盖四种方式、样本×模型、共享草稿和附件、原图与归档准入及逐 Run 重试
 * [POS]: test 的批量二次编辑合同测试；不读写飞书、不调用模型
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import sharp from "sharp";

import { packBatchAssets } from "../public/beta-assets.js";
import {
  assertBetaMaskFillSharedEdits, normalizeBetaMaskFillInput, publicBetaMaskFillConfig,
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
  assert.equal(cfg.models.find(model => model.key === "seedream55").defaultRatio, raw.models.find(model => model.key === "seedream55").defaultRatio);
  assert.equal(cfg.models.find(model => model.key === gpt).defaultQuality, "medium");
  const item = { input: normalizeBetaMaskFillInput({ modelKey: gpt, maskFillMode: "prompt", maskFillOperation: "remove",
    prompt: "去掉桌上的花盆", editRegion: removalBox }) };
  verifyBetaMaskFillBatch({ items: [item] }, raw);
  assert.equal(item.modelLabel, "GPT Image 2.5 Sunburst");
  assert.throws(() => verifyBetaMaskFillBatch({ items: [item] }, { ...raw, removalPromptVersion: undefined }),
    { statusCode: 409, retryable: false, message: /局部消除提示词版本/ });
  const narrowed = { ...raw, models: raw.models.map(model => model.key === gpt ? { ...model, outputResolutions: ["2K"] } : model) };
  assert.throws(() => verifyBetaMaskFillBatch({ items: [item] }, narrowed),
    { statusCode: 409, retryable: false, message: /不支持所选的二次编辑输出档位/ });
  const blocked = { input: normalizeBetaMaskFillInput({ modelKey: "gptImage26Flare", maskFillMode: "annotations",
    prompt: "", annotations: [mark] }) };
  assert.throws(() => verifyBetaMaskFillBatch({ items: [blocked] }, raw), { statusCode: 409, retryable: false });
});

async function batchFixture({ failGenerate, failSync, apiModelIds = ["gpt-image-2.5-sunburst"] } = {}) {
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
    getOneApiModels: async () => apiModelIds.map(id => ({ id })),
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

test("批量二次编辑按样本与模型组合执行，原图、编辑参考和标注共享，规格独立", async () => {
  const { events, http, request, sources } = await batchFixture({
    apiModelIds: ["gpt-image-2.5-sunburst", "gpt-image-2.6-flare", "doubao-seedream-5.5"],
  });
  const [first, second] = request.items;
  const reference = descriptor(await picture(64, 80, "#990066"), "material-reference.png");
  request.assets["edit-a"] = [reference];
  delete first.maskImageAssetKey;
  first.fillReferenceAssetKey = "edit-a";
  Object.assign(first.input, { maskFillMode: "reference", fillReferencePurpose: "material", prompt: "换成参考图材质" });
  const chooseModel = (item, modelKey, outputResolution, quality) => ({
    ...item, runId: `${item.runId}-${modelKey}`,
    input: { ...item.input, modelKey, outputResolution, ...(quality ? { quality } : {}) },
  });
  request.items = [
    chooseModel(first, gpt, "1K", "high"),
    chooseModel(first, "gptImage26Flare", "2K", "medium"),
    chooseModel(second, gpt, "1K", "low"),
    chooseModel(second, "seedream55", "2K"),
    chooseModel(second, "gptImage26Flare", "2K", "medium"),
  ];

  assert.equal((await http("POST", "/api/beta/jobs", { body: request })).status, 202);
  const job = await waitForBatch(http, request.jobId);
  assert.equal(job.status, "success");
  assert.equal(job.total, 5);
  assert.deepEqual(job.result.results.map(item => item.runId), request.items.map(item => item.runId));
  assert.deepEqual(events.resolves.sort(), ["sample-a", "sample-b"]);
  assert.equal(events.starts.length, 5);
  assert.equal(events.executions.length, 5);
  assert.equal(events.finishes.length, 5);
  for (const { item, snapshot, auxiliary } of events.starts) {
    const frozenRequest = request.items.find(run => run.runId === item.runId).input;
    const source = sources.get(item.sampleId);
    const { input } = events.executions.find(run => run.input.maskFillModel === frozenRequest.modelKey
      && run.input.referenceImages[0].name === source.image.name);
    assert.equal(input.referenceImages[0].dataUrl, source.image.dataUrl);
    assert.equal(input.expectedSourceSha256, sha(source.bytes));
    assert.equal(input.outputResolution, frozenRequest.outputResolution);
    assert.equal(input.quality, frozenRequest.quality);
    assert.equal(input.prompt, frozenRequest.prompt);
    assert.equal(snapshot.maskFillModel, frozenRequest.modelKey);
    if (item.sampleId === "sample-a") {
      assert.equal(input.fillReferenceImage.dataUrl, reference.dataUrl);
      assert.deepEqual(snapshot.maskFillAttachmentRoles, ["edit-reference"]);
      assert.deepEqual(auxiliary, [input.fillReferenceImage]);
    } else {
      assert.deepEqual(input.annotations, [mark]);
      assert.deepEqual(snapshot.annotations, [mark]);
      assert.deepEqual(auxiliary, []);
    }
  }
});

test("同一样本的重复模型与不一致的草稿在建档或模型调用前被拒绝", async () => {
  const { events, http, request } = await batchFixture({
    apiModelIds: ["gpt-image-2.5-sunburst", "gpt-image-2.6-flare"],
  });
  const first = request.items[1];
  const copy = { ...structuredClone(first), runId: "RUN-same-scene-secondary" };
  await assert.rejects(http("POST", "/api/beta/jobs", { body: { ...request, items: [first, copy] } }),
    { statusCode: 400, message: /同一编辑模型只能组合一次/ });
  copy.input.modelKey = "gptImage26Flare";
  for (const change of [
    { expectedSourceSha256: "a".repeat(64) }, { prompt: "改成深红" },
    { annotations: [{ ...mark, description: "换成绿色" }] },
  ]) {
    await assert.rejects(http("POST", "/api/beta/jobs", { body: { ...request,
      items: [first, { ...copy, input: { ...copy.input, ...change } }] } }),
    { statusCode: 400, message: /多个模型须共享同一原图摘要和编辑设置/ });
  }
  assert.deepEqual(events.schema, []);
  assert.deepEqual(events.resolves, []);
  assert.deepEqual(events.starts, []);
  assert.deepEqual(events.executions, []);

  const mask = descriptor(await picture(128, 96, "#fff"), "mask.png");
  const reference = descriptor(await picture(80, 80, "#444"), "reference.png");
  const shared = { maskFillMode: "reference", prompt: "替换物件", maskImage: mask, fillReferenceImage: reference };
  const compared = [normalizeBetaMaskFillInput({ ...shared, modelKey: gpt, fillReferencePurpose: "object" }),
    normalizeBetaMaskFillInput({ ...shared, modelKey: "flux2Klein" })].map(input => ({ input, sampleId: "legacy" }));
  assert.doesNotThrow(() => assertBetaMaskFillSharedEdits(compared));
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

test("同一张样本的多模型分别重试出图和同步，保留已成功及上游未确认的 Run", async () => {
  const syncModel = "gptImage25Flare", generationModel = "gptImage26Sunburst", unknownModel = "gptImage26Flare";
  let rejectGeneration = true;
  let rejectSync = true;
  const { events, http, request, sources } = await batchFixture({
    apiModelIds: ["gpt-image-2.5-sunburst", "gpt-image-2.5-flare", "gpt-image-2.6-sunburst", "gpt-image-2.6-flare"],
    failGenerate({ maskFillModel }, { onProgress }) {
      if (maskFillModel === unknownModel) {
        onProgress({ upstreamResponseId: "resp_same_source_edit" });
        throw Object.assign(new Error("等待上游超时"), { statusCode: 504, code: "timeout" });
      }
      if (maskFillModel === generationModel && rejectGeneration) {
        throw Object.assign(new Error("上游已确认任务失败"), { statusCode: 409, code: "async_failed" });
      }
    },
    failSync(recordId) {
      if (recordId.endsWith(syncModel) && rejectSync) throw new Error("同步暂时失败");
    },
  });
  const shared = request.items[0];
  const sharedMask = request.assets[shared.maskImageAssetKey][0];
  const sharedReference = descriptor(await picture(60, 80, "#006688"), "reference.png");
  const runs = [gpt, syncModel, generationModel, unknownModel].map(modelKey => ({
    sampleId: shared.sampleId, caseId: shared.caseId, runId: `${shared.runId}-${modelKey}`,
    input: { ...shared.input, modelKey, maskFillMode: "reference",
      maskImage: sharedMask, fillReferenceImage: sharedReference, fillReferencePurpose: "material" },
  }));
  const [success, sync, generation, unknown] = runs.map(run => run.runId);
  const packed = packBatchAssets(runs, request.featureMode);
  assert.equal(Object.keys(packed.assets).length, 2);
  assert.equal(new Set(packed.items.map(item => item.maskImageAssetKey)).size, 1);
  assert.equal(new Set(packed.items.map(item => item.fillReferenceAssetKey)).size, 1);
  await http("POST", "/api/beta/jobs", { body: { ...request, ...packed } });
  const first = await waitForBatch(http, request.jobId);
  assert.deepEqual(first.result.retryWork, { generate: 1, sync: 1, checkArchive: 0, blocked: 1 });
  assert.deepEqual(first.result.results.map(item => item.runId), [success]);
  assert.deepEqual(events.resolves, [shared.sampleId]);
  assert.equal(events.executions.length, 4);

  rejectGeneration = false;
  const generationRetryId = "beta-mask-fill-sibling-gen";
  await http("POST", `/api/beta/jobs/${request.jobId}/retry`, { body: { jobId: generationRetryId, retryScope: "generation" } });
  const afterGeneration = await waitForBatch(http, generationRetryId);
  const retriedRun = `${generation}-A2`;
  assert.deepEqual(afterGeneration.result.retryWork, { generate: 0, sync: 1, checkArchive: 0, blocked: 1 });
  assert.deepEqual(afterGeneration.result.results.map(item => item.runId), [success, retriedRun]);
  assert.equal(events.executions.length, 5);
  assert.deepEqual(events.resolves, [shared.sampleId, shared.sampleId]);
  const reissued = events.executions.at(-1).input;
  assert.equal(reissued.maskFillModel, generationModel);
  assert.equal(reissued.referenceImages[0].dataUrl, sources.get(shared.sampleId).image.dataUrl);
  assert.equal(reissued.maskImage.dataUrl, sharedMask.dataUrl);
  assert.equal(reissued.fillReferenceImage.dataUrl, sharedReference.dataUrl);

  rejectSync = false;
  const syncRetryId = "beta-mask-fill-sibling-sync";
  await http("POST", `/api/beta/jobs/${generationRetryId}/retry`, { body: { jobId: syncRetryId, retryScope: "sync" } });
  const afterSync = await waitForBatch(http, syncRetryId);
  assert.deepEqual(afterSync.result.retryWork, { generate: 0, sync: 0, checkArchive: 0, blocked: 1 });
  assert.deepEqual(afterSync.result.results.map(item => item.runId), [success, sync, retriedRun]);
  assert.deepEqual(afterSync.result.warnings.map(({ runId, maskFillUnconfirmed }) => [runId, maskFillUnconfirmed]), [[unknown, true]]);
  assert.equal(events.resolves.length, 2);
  assert.equal(events.executions.length, 5);
  assert.deepEqual(events.starts.map(({ item }) => item.runId).sort(), [...runs.map(run => run.runId), retriedRun].sort());
  const syncArchive = events.finishes.filter(({ recordId }) => recordId === sync);
  assert.equal(syncArchive.length, 2);
  assert.strictEqual(syncArchive[0].result, syncArchive[1].result);
});
