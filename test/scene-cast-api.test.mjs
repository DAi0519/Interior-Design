/**
 * [INPUT]: 依赖AI模特HTTP处理器、OneAPI客户端及内存HTTP替身、真实图片和可控会话
 * [OUTPUT]: 验证GPT/Banana/Seedream送模、编号参考及原图对照、每模型张数和总量、逐图进度、飞书归档及部分失败
 * [POS]: test 的AI模特API离线验收，不调用真实模型、不写外部服务
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import test from "node:test";
import sharp from "sharp";
import { decodeImageDataUrl, DEFAULT_MAX_IMAGE_BASE64_BYTES } from "../src/image-artifact.mjs";
import { createOneApiClient } from "../src/oneapi-client.mjs";
import { createSceneCastApiHandler } from "../src/scene-cast-api.mjs";
import { prepareSceneCastInput } from "../src/scene-cast-service.mjs";
import { buildAsyncImageEditRequest } from "../src/oneapi-image-async.mjs";
import { staticSecurityHeaders } from "../src/http-security.mjs";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const png = (width, height, background) => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
const [sourceBytes, referenceBytes, resultBytes] = await Promise.all([
  png(256, 192, "#808080"), png(100, 200, "#183450"), png(2048, 1536, "#909188"),
]);
const url = (bytes, mimeType = "image/png") => `data:${mimeType};base64,${bytes.toString("base64")}`;
const model = { id: "gpt-image-2.5-sunburst" };
const modelIds = {
  gptImage25Sunburst: model.id, gptImage26Sunburst: "gpt-image-2.6-sunburst", gptImage26Flare: "gpt-image-2.6-flare",
  banana2: "gemini-3.1-flash-image-preview", banana21: "gemini-nano-banana-2.1", bananaPro: "gemini-3-pro-image-preview",
  seedream5: "doubao-seedream-5.0", seedream5Pro: "doubao-seedream-5.0-pro", seedream55: "doubao-seedream-5.5",
};
const input = {
  sourceImage: { name: "原效果图.png", dataUrl: url(sourceBytes) },
  referenceImage: { name: "人物参考.png", dataUrl: url(referenceBytes) },
  referenceSubject: "person",
  cast: { people: [{ age: "成年", gender: "女", region: "亚洲", build: "中等", hairColor: "黑色", description: "浅灰上衣" }],
    pets: [{ species: "狗", breed: "柯基", description: "等人抚摸" }], interaction: "yes" },
  position: "画面右侧", action: "人物蹲下，轻轻抚摸狗", resolution: "2K", quality: "medium", ratio: "auto",
  sourceRender: { model: "different-source-model", size: "256x192", resolution: "1K", outputSha256: sha(sourceBytes),
    actualPrompt: "真实原渲染提示词", parameters: { renderStyle: "cinematic", lights: [{ action: "keep" }] } },
};

function harness({ listModels = async () => [model], editImageAsync, client = { listModels, editImageAsync }, scheduleGenerationSync } = {}) {
  const api = createSceneCastApiHandler({ getImageClient: () => client, getOneApiModels: () => client.listModels(),
    scheduleGenerationSync,
    readJson: async request => request.body, sendJson(response, status, value) { Object.assign(response, { status, value }); } });
  async function request(method, path, body) {
    const response = {};
    await api({ method, body }, response, `/api/scene-cast${path}`);
    return response;
  }
  return { api, request };
}

async function until(check) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const value = await check();
    if (value) return value;
    await setTimeout(10);
  }
  assert.fail("AI模特替身任务未进入预期阶段");
}

test("配置只开放有权限的模型，分辨率和质量沿用各模型目录", async () => {
  const access = [{ id: "gpt-image-2.6-flare" }];
  const { request } = harness({ listModels: async () => access });
  const { value } = await request("GET", "/config");
  assert.equal(value.available, true);
  assert.equal(value.defaultModelKey, "gptImage26Flare");
  assert.deepEqual(value.models.filter(entry => entry.available).map(entry => entry.id), [access[0].id]);
  assert.equal(value.maxSubjects, 4);
  assert.deepEqual(value.referenceRoles, ["person", "pet"]);
  assert.equal(value.supportsIndexedReferences, true);
  assert.equal(value.supportsMultipleModels, true);
  assert.deepEqual(value.imageCounts, [1, 2, 3, 4]);
  assert.equal(value.maxImages, 12);
  assert.equal(value.imagePolicy.maxTotalBytes, 20 * 1024 * 1024);
  assert.equal(value.workflow.version, "2026-11-30.scene-cast.9");
  assert.deepEqual(Object.fromEntries(value.models.map(({ key, id }) => [key, id])), modelIds);
  const directory = Object.fromEntries(value.models.map(entry => [entry.key, entry]));
  assert.deepEqual(directory.banana2.outputResolutions, ["512", "1K", "2K", "4K"]);
  assert.deepEqual(directory.seedream5.outputResolutions, ["2K", "3K", "4K"]);
  assert.deepEqual(directory.seedream5Pro.outputResolutions, ["1K", "2K"]);
  assert.deepEqual(directory.seedream55.outputResolutions, ["1K", "2K"]);
  assert.deepEqual(directory.seedream55.qualityOptions, []);
  assert.equal(directory.seedream55.defaultQuality, null);
  assert.equal(staticSecurityHeaders("/scene-cast.html")["X-Frame-Options"], "SAMEORIGIN");
  assert.equal(staticSecurityHeaders("/api/scene-cast/config")["X-Frame-Options"], "DENY");
});

test("三系列模型走真实客户端构造的离线HTTP，五张图按角色送出并记录实测字节尺寸", async context => {
  const original = await sharp({ create: { width: 1400, height: 1050, channels: 3, background: "#8899aa" } })
    .png({ compressionLevel: 0 }).toBuffer();
  const sourceImage = { name: "大场景图.png", dataUrl: url(original) };
  assert.ok(sourceImage.dataUrl.split(",")[1].length > DEFAULT_MAX_IMAGE_BASE64_BYTES);
  const refs = await Promise.all(["#ee1111", "#11ee11", "#1111ee", "#ccddee"].map(async (color, index) => ({
    name: `参考图${index + 1}.png`, dataUrl: url(await png(100, 200, color)),
  })));
  const native = await sharp(referenceBytes).jpeg().toBuffer();
  const modelKeys = Object.keys(modelIds);
  const accepted = Object.values(modelIds).map(id => ({ id }));
  const sent = new Map();
  context.mock.method(globalThis, "fetch", async (address, options) => {
    const pathname = new URL(address).pathname;
    if (pathname === "/v1/models" && options.method === "GET") return Response.json({ data: accepted });
    assert.equal(pathname, "/v1/responses");
    assert.equal(options.method, "POST");
    const body = JSON.parse(options.body);
    assert.ok(accepted.some(({ id }) => id === body.model));
    assert.equal(sent.has(body.model), false, `${body.model} 应只提交一次`);
    sent.set(body.model, body);
    const gpt = body.model.startsWith("gpt-image-");
    return Response.json({ id: `resp_model_${sent.size}`, status: "completed", output: [
      { type: "image_generation_call", result: gpt ? url(resultBytes) : url(native, "image/jpeg") },
    ] });
  });
  const { request } = harness({ client: createOneApiClient("test-offline-scene-cast", { diagnosticSink: () => {} }) });
  const jobId = "cast-all-families-01";
  const post = await request("POST", "/jobs", { jobId, input: { sourceImage, modelKeys, quality: "high",
    cast: { people: [{}, {}, {}], pets: [{}] }, referenceImages: { people: refs.slice(0, 3), pet: refs[3] } } });
  assert.equal(post.status, 202);
  const { result } = await until(async () => {
    const { value: { job } } = await request("GET", `/jobs/${jobId}`);
    return job.status === "success" ? job : null;
  });
  assert.equal(sent.size, 9);
  assert.deepEqual(result.outputs.map(({ modelKey }) => modelKey), modelKeys);
  assert.deepEqual(result.comparisonImage, { dataUrl: sourceImage.dataUrl });
  const sizes = ["2048x1536", "2048x1536", "2048x1536", "2400x1792", "2400x1792", "2400x1792", "2304x1728", "2304x1728", "2368x1776"];
  for (const [index, output] of result.outputs.entries()) {
    const { model: id, result: response } = output;
    assert.equal(output.status, "success", output.error);
    const raw = sent.get(id);
    const [text, scene, ...roleImages] = raw.input[0].content;
    const gpt = id.startsWith("gpt-image-");
    assert.equal(raw.background, gpt);
    assert.equal(raw.tools[0].quality, gpt ? "high" : undefined);
    assert.equal(raw.tools[0].size, sizes[index]);
    assert.equal(response.request.resolution, "2K");
    assert.equal(response.request.quality, gpt ? "high" : null);
    assert.equal(response.upstream.transport, gpt ? "responses-background" : "responses");
    assert.deepEqual(roleImages.map(image => image.image_url), refs.map(image => image.dataUrl));
    assert.match(text.text, /image 5 only as the identity reference for pet 1/);
    const { metadata } = response.upstream;
    const submitted = decodeImageDataUrl(scene.image_url);
    assert.equal(metadata.submittedSourceSha256, sha(submitted));
    assert.equal(metadata.sourceSha256, sha(original));
    assert.equal(metadata.submittedSourceSizeBytes, submitted.length);
    assert.equal(metadata.submittedSourceMimeType, gpt ? "image/png" : "image/jpeg");
    const submittedInfo = await sharp(submitted).metadata();
    assert.equal(metadata.submittedSourceWidth, submittedInfo.width);
    assert.equal(metadata.submittedSourceHeight, submittedInfo.height);
    assert.equal(metadata.nativeFormat, gpt ? "png" : "jpeg");
    assert.equal(metadata.nativeSha256, sha(gpt ? resultBytes : native));
    assert.equal(metadata.outputConverted, !gpt);
    assert.equal(metadata.sizeMatched, gpt);
    assert.equal(metadata.requestedSize, sizes[index]);
    const delivered = decodeImageDataUrl(response.images[0].url);
    const image = await sharp(delivered).metadata();
    assert.equal(image.format, "png");
    assert.equal(metadata.outputSha256, sha(delivered));
    assert.deepEqual([metadata.actualOutputWidth, metadata.actualOutputHeight], [image.width, image.height]);
  }
});

test("Banana 2 的 512 与 4K 长幅、Seedream Lite 的 3K 沿用完整目录", async () => {
  const sourceImage = input.sourceImage;
  const [low, high] = await Promise.all([
    prepareSceneCastInput({ sourceImage, modelKey: "banana2", resolution: "512" }),
    prepareSceneCastInput({ sourceImage, modelKey: "seedream5", resolution: "3K" }),
  ]);
  assert.equal(low.size, "600x448");
  assert.equal(high.size, "3456x2592");
  await assert.rejects(prepareSceneCastInput({ sourceImage, modelKey: "seedream5", resolution: "1K" }), /不支持该分辨率档/);

  const width = 1536, height = 12288;
  const output = await sharp({ create: { width, height, channels: 3, background: "#998877" } }).jpeg().toBuffer();
  const { request } = harness({ client: {
    async listModels() { return [{ id: modelIds.banana2 }]; },
    async generateImage(payload) {
      assert.equal(payload.size, `${width}x${height}`);
      return { images: [{ url: url(output, "image/jpeg") }] };
    },
  } });
  const jobId = "cast-extreme-4k-001";
  await request("POST", "/jobs", { jobId, sourceImage, modelKey: "banana2", resolution: "4K", ratio: "1:8" });
  const done = await until(async () => {
    const { value: { job } } = await request("GET", `/jobs/${jobId}`);
    return job.status === "running" ? null : job;
  });
  assert.equal(done.status, "success", done.error);
  const { actualOutputWidth, actualOutputHeight, sizeMatched, outputConverted } = done.result.upstream.metadata;
  assert.deepEqual([actualOutputWidth, actualOutputHeight], [width, height]);
  assert.equal(sizeMatched, true);
  assert.equal(outputConverted, true);
});

test("旧单参考在人物宠物同场时保持图序和摘要，重复提交只编辑一次", async () => {
  const result = Promise.withResolvers();
  const calls = [];
  const { api, request } = harness({ async editImageAsync(payload, { onSubmitted }) {
    calls.push(payload);
    onSubmitted({ id: "resp_cast_test", status: "in_progress" });
    return result.promise;
  } });
  const jobId = "cast-fixture-001";
  const get = () => request("GET", `/jobs/${jobId}`);
  const [first, second] = await Promise.all([request("POST", "/jobs", { jobId, ...input }), request("POST", "/jobs", { jobId, input })]);
  assert.equal(first.status, 202);
  assert.equal(second.value.job.jobId, jobId);
  await assert.rejects(request("POST", "/jobs", { jobId, ...input, position: "左侧" }), error => error.statusCode === 409);
  const active = await get();
  assert.equal(active.value.job.stages.upstreamResponseId, "resp_cast_test");
  assert.equal(api.hasActiveJobs(), true);
  assert.equal(calls.length, 1);
  const [sent] = calls;
  assert.deepEqual(sent.images, [{ image_url: input.sourceImage.dataUrl }, { image_url: input.referenceImage.dataUrl }]);
  assert.equal(sent.size, "2048x1536");
  assert.equal(sent.model, model.id);
  assert.equal(sent.n, 1);
  assert.ok(sent.prompt.indexOf(input.action) < sent.prompt.indexOf("Person 1"));
  assert.match(sent.prompt, /Add 1 person and 1 pet/);
  for (const phrase of ["Person 1", "Pet 1", "柯基", input.position, "interact naturally", "identity reference for person 1"]) {
    assert.ok(sent.prompt.includes(phrase));
  }
  assert.ok(!sent.prompt.includes(input.sourceRender.actualPrompt));
  const usageCost = { currency: "CNY", payableAmount: 0.125 };
  result.resolve({ requestId: "req-cast-test", usageCost, images: [{ url: url(resultBytes) }] });
  const job = await until(async () => {
    const { value } = await get();
    return value.job.status === "success" ? value.job : null;
  });
  assert.equal(api.hasActiveJobs(), false);
  assert.deepEqual(job.result.images, [{ url: url(resultBytes) }]);
  assert.deepEqual(job.result.request.sourceRender, input.sourceRender);
  assert.deepEqual(job.result.request.cast, input.cast);
  assert.equal(Object.hasOwn(job.result, "outputs"), false);
  assert.deepEqual(job.result.comparisonImage, { dataUrl: input.sourceImage.dataUrl });
  assert.equal(job.result.request.referenceSubject, "person");
  assert.deepEqual(job.result.request.referenceSubjects, ["person"]);
  assert.deepEqual(job.result.upstream.usageCost, usageCost);
  assert.equal(job.result.upstream.metadata.prompt, sent.prompt);
  assert.equal(job.result.upstream.metadata.referenceSha256, sha(referenceBytes));
  assert.equal(job.result.upstream.metadata.outputSha256, sha(resultBytes));
  assert.equal((await request("POST", "/jobs", { jobId, input })).value.job.status, "success");
  assert.equal(calls.length, 1);
});

test("多模型比较为每个模型独立送图，进度计入失败，结果按选择顺序恢复", async () => {
  const modelKeys = ["gptImage26Flare", "gptImage25Sunburst", "gptImage26Sunburst"];
  const ids = ["gpt-image-2.6-flare", "gpt-image-2.5-sunburst", "gpt-image-2.6-sunburst"];
  const labels = ["GPT Image 2.6 Flare", "GPT Image 2.5 Sunburst", "GPT Image 2.6 Sunburst"];
  const first = Promise.withResolvers();
  const calls = [];
  let catalogReads = 0;
  const { api, request } = harness({
    listModels: async () => { catalogReads += 1; return ids.map(id => ({ id })); },
    async editImageAsync(payload) {
      const { model: id } = payload;
      calls.push(payload);
      if (id === ids[0]) await first.promise;
      if (id === ids[1]) throw new Error("编辑服务暂不可用");
      return { requestId: `req-${id}`, images: [{ url: url(resultBytes) }] };
    },
  });
  const jobId = "cast-compare-001";
  const body = { jobId, input: { ...input, modelKeys } };
  const [post, repeat] = await Promise.all([request("POST", "/jobs", body), request("POST", "/jobs", body)]);
  assert.equal(post.status, 202);
  assert.equal(post.value.job.total, 3);
  assert.equal(repeat.value.job.jobId, jobId);
  const get = async () => (await request("GET", `/jobs/${jobId}`)).value.job;
  try {
    const partial = await until(async () => {
      const job = await get();
      return job.completed === 2 ? job : null;
    });
    assert.equal(partial.status, "running");
    assert.equal(api.hasActiveJobs(), true);
  } finally {
    first.resolve();
  }
  const done = await until(async () => {
    const job = await get();
    return job.status === "success" ? job : null;
  });
  assert.equal(done.completed, 3);
  assert.equal(api.hasActiveJobs(), false);
  assert.equal(catalogReads, 1);
  assert.deepEqual(calls.map(({ model: id }) => id), ids);
  for (const { images, prompt, size, quality } of calls) {
    assert.deepEqual(images, calls[0].images);
    assert.equal(prompt, calls[0].prompt);
    assert.equal(size, "2048x1536");
    assert.equal(quality, "medium");
  }
  const { outputs } = done.result;
  assert.deepEqual(done.result.comparisonImage, { dataUrl: input.sourceImage.dataUrl });
  assert.deepEqual(outputs.map(entry => [entry.modelKey, entry.model, entry.modelLabel, entry.status]),
    modelKeys.map((key, index) => [key, ids[index], labels[index], index === 1 ? "failed" : "success"]));
  assert.equal(outputs[1].error, "编辑服务暂不可用");
  for (const entry of [outputs[0], outputs[2]]) {
    assert.equal(Object.hasOwn(entry.result, "comparisonImage"), false);
    assert.equal(entry.result.request.model, entry.model);
    assert.equal(entry.result.upstream.requestId, `req-${entry.model}`);
    assert.deepEqual(entry.result.images, [{ url: url(resultBytes) }]);
  }
});

test("多模型比较拒绝非法选择和未授权模型，所有失败仍保留逐模型回执", async () => {
  const modelKey = "gptImage25Sunburst";
  let calls = 0;
  const { request } = harness({ async editImageAsync() { calls += 1; throw new Error("本模型连接失败"); } });
  const submit = overrides => request("POST", "/jobs", { jobId: "cast-invalid-models-01", ...input, ...overrides });
  for (const overrides of [
    { modelKeys: [] }, { modelKeys: [modelKey, modelKey] }, { modelKeys: ["unknown"] }, { modelKeys: [null] },
    { modelKey, modelKeys: [modelKey] },
  ]) {
    await assert.rejects(submit(overrides), error => error.statusCode === 400);
  }
  await assert.rejects(submit({ modelKeys: [modelKey, "gptImage26Sunburst"] }),
    error => error.statusCode === 409 && error.message.includes("GPT Image 2.6 Sunburst"));
  assert.equal(calls, 0);
  await submit({ modelKeys: [modelKey] });
  const done = await until(async () => {
    const { value: { job } } = await request("GET", "/jobs/cast-invalid-models-01");
    return job.status === "success" ? job : null;
  });
  assert.deepEqual(done.result.outputs, [{ modelKey, model: model.id, modelLabel: "GPT Image 2.5 Sunburst",
    status: "failed", error: "本模型连接失败" }]);
  assert.equal(calls, 1);
});

test("多个模型各出两张，最多两路并发并逐张归档成功成片", async () => {
  const keys = ["gptImage25Sunburst", "gptImage26Flare"];
  const calls = [], archives = [];
  const orientedReference = url(await sharp(referenceBytes).jpeg().withMetadata({ orientation: 6 }).toBuffer(), "image/jpeg");
  let catalogReads = 0, active = 0, peak = 0;
  const { request } = harness({
    async listModels() { catalogReads += 1; return keys.map(key => ({ id: modelIds[key] })); },
    scheduleGenerationSync(syncInput) {
      archives.push(syncInput);
      return { generationId: syncInput.generationId, status: "pending" };
    },
    async editImageAsync(payload) {
      calls.push(payload);
      const index = calls.length;
      active += 1;
      peak = Math.max(peak, active);
      await setTimeout(index === 1 ? 40 : 5);
      active -= 1;
      if (index === 2) throw new Error("第二张合成失败");
      return { requestId: `cast-upstream-${index}`, images: [{ url: url(resultBytes) }] };
    },
  });
  const jobId = "cast-multiple-per-model";
  const requirements = "两位角色自然互动";
  const batch = { jobId, input: { ...input, requirements, modelKeys: keys, imageCount: 2,
    referenceImage: { name: "原角色.jpg", dataUrl: orientedReference } } };
  const [post, duplicate] = await Promise.all([request("POST", "/jobs", batch), request("POST", "/jobs", batch)]);
  assert.equal(post.value.job.total, 4);
  assert.equal(duplicate.value.job.jobId, jobId);
  await assert.rejects(request("POST", "/jobs", { ...batch, input: { ...batch.input, imageCount: 3 } }), { statusCode: 409 });
  const job = await until(async () => {
    const { value } = await request("GET", `/jobs/${jobId}`);
    return value.job.status === "success" ? value.job : null;
  });
  assert.equal(job.completed, 4);
  assert.equal(catalogReads, 1);
  assert.equal(peak, 2);
  assert.equal(calls.length, 4);
  assert.ok(calls.every(({ n, images, prompt }) => n === 1 && images[0].image_url === input.sourceImage.dataUrl && prompt === calls[0].prompt));
  assert.equal(job.result.imageCount, 2);
  assert.deepEqual(job.result.comparisonImage, { dataUrl: input.sourceImage.dataUrl });
  assert.deepEqual(job.result.outputs.map(({ modelKey, index, status, result, error }) => [modelKey, index, status, result?.upstream.requestId, error]), [
    [keys[0], 1, "success", "cast-upstream-1", undefined], [keys[0], 2, "failed", undefined, "第二张合成失败"],
    [keys[1], 1, "success", "cast-upstream-3", undefined], [keys[1], 2, "success", "cast-upstream-4", undefined],
  ]);
  await request("POST", "/jobs", batch);
  await request("GET", `/jobs/${jobId}`);
  assert.equal((await request("GET", "/config")).value.archiveMode, "lark");
  assert.notEqual(calls[0].images[1].image_url, orientedReference);
  assert.equal(archives.length, 3);
  assert.equal(new Set(archives.map(archive => archive.generationId)).size, 3);
  const successful = job.result.outputs.filter(output => output.status === "success");
  for (const [index, archive] of archives.entries()) {
    const output = successful[index];
    assert.equal(output.result.request.syncMode, "lark");
    assert.deepEqual(output.result.sync, { generationId: archive.generationId, status: "pending" });
    assert.equal(archive.workflow.feature, "scene-cast");
    assert.equal(archive.workflow.sceneCastJobId, jobId);
    assert.equal(archive.workflow.modelKey, output.modelKey);
    assert.equal(archive.workflow.imageIndex, output.index);
    assert.equal(archive.workflow.imageCount, 2);
    assert.equal(archive.workflow.referenceImages[0].role, "person");
    assert.equal(archive.workflow.outputSha256, sha(resultBytes));
    assert.equal(archive.preview.referenceImageCount, 2);
    assert.equal(archive.finalPrompt, output.result.upstream.metadata.prompt);
    assert.equal(archive.sourcePrompt, [requirements, input.position, input.action].join("\n"));
    assert.equal(archive.referenceImages[0].imageUrl, input.sourceImage.dataUrl);
    assert.equal(archive.styleReferenceImages[0].imageUrl, orientedReference);
    assert.deepEqual(archive.resultImage, { url: url(resultBytes) });
    assert.equal(JSON.stringify(output.result).includes(orientedReference), false);
  }
});

test("单张成片遇到同步调度错误仍可查询并下载", async () => {
  const { request } = harness({
    async editImageAsync() { return { images: [{ url: url(resultBytes) }] }; },
    scheduleGenerationSync() { throw new Error("测试注入：同步无法入队"); },
  });
  const jobId = "cast-single-sync-error";
  await request("POST", "/jobs", { jobId, input });
  const job = await until(async () => {
    const { value: { job } } = await request("GET", `/jobs/${jobId}`);
    return job.status === "success" ? job : null;
  });
  assert.deepEqual(job.result.images, [{ url: url(resultBytes) }]);
  assert.deepEqual(job.result.sync, { status: "failed", error: "未能启动飞书同步" });
  assert.equal(job.result.request.syncMode, "lark");
});

test("单模型可选多张，非法张数及超过 12 张在模型查询前拒绝", async () => {
  let modelReads = 0, calls = 0;
  const one = "gptImage25Sunburst";
  const { request } = harness({
    async listModels() { modelReads += 1; return [model]; },
    async editImageAsync() { calls += 1; return { images: [{ url: url(resultBytes) }] }; },
  });
  const jobId = "cast-single-model-multi";
  for (const overrides of [{ imageCount: 0 }, { imageCount: "2" }, { imageCount: null }, { imageCount: 5 },
    { imageCount: 4, modelKeys: Object.keys(modelIds).slice(0, 4) }]) {
    await assert.rejects(request("POST", "/jobs", { jobId, ...input, ...overrides }), /1 至 4 张|最多生成 12 张/);
  }
  assert.equal(modelReads, 0);
  await request("POST", "/jobs", { jobId, ...input, modelKey: one, imageCount: 2 });
  const job = await until(async () => {
    const { value } = await request("GET", `/jobs/${jobId}`);
    return value.job.status === "success" ? value.job : null;
  });
  assert.equal(calls, 2);
  assert.deepEqual(job.result.outputs.map(({ modelKey, index }) => [modelKey, index]), [[one, 1], [one, 2]]);
});

test("补充要求与自动互动、双参考身份共同送模，回执保留实际要求和图片摘要", async () => {
  const petBytes = await sharp(referenceBytes).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const { referenceImage, referenceSubject: unusedSubject, action: unusedAction, cast, ...common } = input;
  const requirements = "人物穿深色外套，站在原有沙发旁";
  let sent;
  const { request } = harness({ async editImageAsync(payload) {
    sent = buildAsyncImageEditRequest(payload);
    return { requestId: "req-dual", images: [{ url: url(resultBytes) }] };
  } });
  // -------- 上传对象键按宠物优先排列，送模仍必须场景、人物、宠物 --------
  const jobId = "cast-dual-test-001";
  const response = await request("POST", "/jobs", { jobId, ...common, cast: { ...cast, interaction: "auto" },
    requirements: ` ${requirements} `, referenceImages: {
      pet: { name: "宠物参考.jpg", dataUrl: url(petBytes, "image/jpeg") }, person: referenceImage,
    } });
  assert.equal(response.status, 202);
  const job = await until(async () => {
    const { value } = await request("GET", `/jobs/${jobId}`);
    assert.notEqual(value.job.status, "failed", value.job.error);
    return value.job.status === "success" ? value.job : null;
  });
  const [text, scene, person, pet] = sent.input[0].content;
  assert.ok(text.text.includes(`Added-subject requirements for appearance, placement and actions: "${requirements}".`));
  assert.match(text.text, /interact naturally in the scene where their behavior is unspecified/);
  assert.match(text.text, /image 2 only as the identity reference for person 1/);
  assert.match(text.text, /image 3 only as the identity reference for pet 1/);
  assert.match(text.text, /identity reference conflict about that subject's appearance, follow the reference/);
  assert.match(text.text, /Preserve the original room design, camera angle and lighting/);
  assert.equal(scene.image_url, input.sourceImage.dataUrl);
  assert.equal(person.image_url, referenceImage.dataUrl);
  const petSubmitted = Buffer.from(pet.image_url.split(",")[1], "base64");
  const { request: receipt, upstream: { metadata } } = job.result;
  assert.equal(receipt.requirements, requirements);
  assert.equal(receipt.action, "");
  assert.deepEqual(receipt.referenceSubjects, ["person", "pet"]);
  assert.equal(receipt.referenceSubject, null);
  assert.doesNotMatch(JSON.stringify(receipt), /data:image\//);
  assert.equal(metadata.referenceSha256, null);
  assert.equal(metadata.referenceImageCount, 3);
  assert.deepEqual(metadata.referenceImages, [
    { role: "person", imageIndex: 2, mimeType: "image/png", fileName: "人物参考.png", width: 100, height: 200,
      originalWidth: 100, originalHeight: 200, originalSizeBytes: referenceBytes.length, submittedSizeBytes: referenceBytes.length,
      originalSha256: sha(referenceBytes), submittedSha256: sha(referenceBytes) },
    { role: "pet", imageIndex: 3, mimeType: "image/jpeg", fileName: "宠物参考.jpg", width: 200, height: 100,
      originalWidth: 100, originalHeight: 200, originalSizeBytes: petBytes.length, submittedSizeBytes: petSubmitted.length,
      originalSha256: sha(petBytes), submittedSha256: sha(petSubmitted) },
  ]);
  assert.notEqual(sha(petBytes), sha(petSubmitted));
});

test("角色参考图不能用于未启用角色或混用旧字段，仅有宠物参考时使用图2", async () => {
  const { sourceImage, referenceImage } = input;
  await assert.rejects(prepareSceneCastInput({ sourceImage, referenceImage, referenceImages: { person: referenceImage } }), /不能混用/);
  await assert.rejects(prepareSceneCastInput({ sourceImage, referenceImages: { pet: referenceImage } }), /需要先启用/);
  await assert.rejects(prepareSceneCastInput({ sourceImage, referenceImages: { extra: referenceImage } }), /未知字段/);
  await assert.rejects(prepareSceneCastInput({ sourceImage, referenceImages: { person: null } }), /请上传人物参考图/);
  await assert.rejects(prepareSceneCastInput({ sourceImage, referenceImages: { person: referenceImage, people: [referenceImage] } }), /不能混用/);
  await assert.rejects(prepareSceneCastInput({ sourceImage, referenceImages: { people: referenceImage } }), /列表格式/);
  await assert.rejects(prepareSceneCastInput({ sourceImage, referenceImages: { people: [null, referenceImage] } }), /超出已启用人物数/);
  const prepared = await prepareSceneCastInput({ sourceImage, cast: input.cast, referenceImages: { pet: referenceImage } });
  assert.match(prepared.prompt, /image 2 only as the identity reference for pet 1/);
  assert.doesNotMatch(prepared.prompt, /image 3/i);
});

test("编号人物参考保持角色身份，四张参考图与场景一起进入Responses", async () => {
  const refs = await Promise.all(["#ee1111", "#11ee11", "#1111ee", "#ccddee"].map(async (color, index) => ({
    name: `参考图${index + 1}.png`, dataUrl: url(await png(100, 200, color)),
  })));
  const people = refs.slice(0, 3), pet = refs[3];
  const common = { sourceImage: input.sourceImage, cast: { people: [{}, {}, {}], pets: [{}] }, resolution: "2K" };
  const sparse = await prepareSceneCastInput({ ...common, referenceImages: { people: [null, people[1]], pet } });
  assert.match(sparse.prompt, /image 2 only as the identity reference for person 2/);
  assert.match(sparse.prompt, /image 3 only as the identity reference for pet 1/);
  assert.doesNotMatch(sparse.prompt, /reference for person [13]/);

  let sent;
  const { request } = harness({ async editImageAsync(payload) {
    sent = buildAsyncImageEditRequest(payload);
    return { requestId: "req-indexed", images: [{ url: url(resultBytes) }] };
  } });
  const jobId = "cast-indexed-001";
  const response = await request("POST", "/jobs", { jobId, ...common, referenceImages: { pet, people } });
  assert.equal(response.status, 202);
  const job = await until(async () => {
    const { value: { job } } = await request("GET", `/jobs/${jobId}`);
    assert.notEqual(job.status, "failed", job.error);
    return job.status === "success" ? job : null;
  });
  const [text, ...images] = sent.input[0].content;
  assert.deepEqual(images.map(image => image.image_url), [input.sourceImage, ...refs].map(image => image.dataUrl));
  for (const [index, role] of ["person 1", "person 2", "person 3", "pet 1"].entries()) {
    assert.ok(text.text.includes(`Use image ${index + 2} only as the identity reference for ${role}.`));
  }
  assert.deepEqual(job.result.request.referenceSubjects, ["person", "person", "person", "pet"]);
  assert.equal(job.result.request.referenceSubject, null);
  assert.equal(job.result.upstream.metadata.referenceImageCount, 5);
  assert.deepEqual(job.result.upstream.metadata.referenceImages.map(({ role, subjectIndex, imageIndex }) => [role, subjectIndex, imageIndex]), [
    ["person", 1, 2], ["person", 2, 3], ["person", 3, 4], ["pet", undefined, 5],
  ]);
});

test("图片来源摘要错误、歧义、超限或失权均在收费编辑前阻断", async () => {
  let calls = 0;
  const { request } = harness({ listModels: async () => [], editImageAsync() { calls += 1; } });
  const jobId = "cast-fixture-002";
  const submit = overrides => request("POST", "/jobs", { jobId, ...input, ...overrides });
  await assert.rejects(submit({ referenceSubject: undefined }), /参考图对应/);
  await assert.rejects(submit({ sourceRender: { outputSha256: "a".repeat(64) } }), /产物摘要/);
  await assert.rejects(submit({ cast: { people: [{}, {}, {}, {}], pets: [{}] } }), /1–4位/);
  await assert.rejects(submit({ sourceRender: { parameters: { image: input.sourceImage.dataUrl } } }), /不能包含图片/);
  for (const requirements of [null, "长".repeat(1001)]) {
    await assert.rejects(submit({ requirements }), error => error.statusCode === 400 && /补充要求必须是1000字符以内的文本/.test(error.message));
  }
  await assert.rejects(submit({}), error => error.statusCode === 409 && /权限/.test(error.message));
  assert.equal((await request("GET", `/jobs/${jobId}`)).status, 404);
  assert.equal(calls, 0);
});

test("只有一位模特仍可选择与原场景互动，分别支持自动和指定画幅", async () => {
  const common = { sourceImage: input.sourceImage, cast: { people: [{ age: "青年" }], interaction: "yes" }, action: "坐在原有沙发上" };
  const [automatic, specified] = await Promise.all([prepareSceneCastInput(common), prepareSceneCastInput({ ...common, ratio: "16:9" })]);
  assert.equal(automatic.size, "1024x768");
  assert.equal(specified.size, "1536x864");
  assert.match(automatic.prompt, /natural interaction with the scene/);
  assert.match(automatic.prompt, /坐在原有沙发上/);
  assert.doesNotMatch(automatic.prompt, /image 2|pet 1/i);
});

test("同场自动互动的默认词适用于不同底图，显式各自活动覆盖默认互动", async () => {
  const cast = { people: [{}], pets: [{}] };
  const referenceImages = { person: input.referenceImage, pet: input.referenceImage };
  const anotherScene = await png(320, 180, "#523827");
  const common = { sourceImage: input.sourceImage, cast, referenceImages };
  const [first, second, independent, withAction, blankRequirements] = await Promise.all([
    prepareSceneCastInput(common),
    prepareSceneCastInput({ ...common, sourceImage: { name: "另一张.png", dataUrl: url(anotherScene) } }),
    prepareSceneCastInput({ ...common, cast: { ...cast, interaction: "no" } }),
    prepareSceneCastInput({ ...common, action: "两个角色分别看向镜头" }),
    prepareSceneCastInput({ ...common, requirements: "  " }),
  ]);
  assert.equal(first.prompt, second.prompt);
  assert.equal(first.prompt, blankRequirements.prompt);
  assert.match(first.prompt, /Add 1 person and 1 pet/);
  assert.match(first.prompt, /interact naturally in the scene/);
  assert.doesNotMatch(first.prompt, /Position:|Action:|Person 1:|Pet 1:/);
  assert.match(independent.prompt, /without deliberate interaction/);
  assert.doesNotMatch(independent.prompt, /interact naturally/);
  assert.match(withAction.prompt, /Action: 两个角色分别看向镜头/);
  assert.doesNotMatch(withAction.prompt, /interact naturally/);
});
