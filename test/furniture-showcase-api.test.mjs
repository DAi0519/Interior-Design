/**
 * [INPUT]: 依赖家具宣传图 HTTP 处理器、可检查的 OneAPI 替身和真实 PNG 字节
 * [OUTPUT]: 验证模型权限、画幅、预设与自定义三维取景、同机位透视导向图、摄影词、回执及重复提交幂等
 * [POS]: test 的家具宣传图离线验收，隔离真实计费请求
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import test from "node:test";
import sharp from "sharp";
import { createFurnitureShowcaseApiHandler } from "../src/furniture-showcase-api.mjs";

const BANANA = { id: "gemini-nano-banana-2.1" };
const GPT = { id: "gpt-image-2.6-sunburst" };
const png = (width, height, background = "#395955") => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
const pngUrl = bytes => `data:image/png;base64,${bytes.toString("base64")}`;
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const captureBytes = await png(816, 1020);
const sourceImage = { dataUrl: pngUrl(captureBytes), name: "客厅椅.png", type: "image/png", size: captureBytes.length };
const input = { sourceImage, sourceKind: "model", scene: "garden_courtyard", view: "front_right_45",
  viewHeight: "slight_top_down", front: 90, composition: "product", ratio: "4:5", lighting: "soft_daylight" };

function harness({ models = [BANANA], generateImage, editImageAsync } = {}) {
  const listModels = async () => models;
  const client = { listModels, generateImage, editImageAsync };
  const api = createFurnitureShowcaseApiHandler({ getImageClient: () => client, getOneApiModels: listModels,
    readJson: async request => request.body, sendJson(response, status, value) { Object.assign(response, { status, value }); } });
  async function request(method, path, body) {
    const response = {};
    assert.equal(await api({ method, body }, response, `/api/furniture-showcase${path}`), true);
    return response;
  }
  return { api, request };
}

async function completed(request, jobId) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const { value } = await request("GET", `/jobs/${jobId}`);
    if (value.job?.status !== "running") return value.job;
    await setTimeout(10);
  }
  assert.fail("替身任务未在时限内完成");
}

test("能力目录按画幅提供已授权的 2K 模型", async () => {
  const { request } = harness({ models: [GPT] });
  const { value } = await request("GET", "/config");
  assert.equal(value.available, true);
  assert.equal(value.resolution, "2K");
  assert.equal(value.supportsFreeView, true);
  assert.deepEqual(value.defaultModelByRatio, { "1:1": "gptImage26Sunburst", "4:5": null, "16:9": "gptImage26Sunburst" });
  assert.deepEqual(value.models.filter(item => item.available).map(item => item.id), [GPT.id]);
});

test("冻结 GLB 取景原始 PNG 和角度，同一任务并发只发一次", async () => {
  const outputBytes = await png(1856, 2304);
  const { resolve: unblock, promise: inFlight } = Promise.withResolvers();
  const sent = [];
  const { api, request } = harness({ async generateImage(body) {
    sent.push(body);
    await inFlight;
    return { images: [{ url: pngUrl(outputBytes) }], requestId: "mock-furniture-request" };
  } });
  const jobId = "furniture-camera-01";
  const pair = await Promise.all([request("POST", "/generate", { jobId, input }), request("POST", "/generate", { jobId, input })]);
  assert.deepEqual(pair.map(response => response.status), [202, 202]);
  assert.equal(api.hasActiveJobs(), true);
  await assert.rejects(request("POST", "/generate", { jobId, input: { ...input, front: 180 } }), { statusCode: 409 });
  unblock();
  const job = await completed(request, jobId);
  assert.equal(job.status, "success", job.error);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].size, "1856x2304");
  assert.deepEqual(sent[0].images, [{ image_url: sourceImage.dataUrl }]);
  assert.match(sent[0].prompt, /front_right_45 \/ slight_top_down/);
  assert.match(sent[0].prompt, /Preserve exactly the apparent camera angle/);
  assert.match(sent[0].prompt, /庭院花园/);
  assert.match(sent[0].prompt, /Scene-specific photographic direction: Shoot in the softly shaded enclosure/);
  assert.match(sent[0].prompt, /Explicit lighting override .*Use soft, diffused daylight/);
  assert.match(sent[0].prompt, /single-product still-life hierarchy/);
  assert.equal(job.result.request.front, 90);
  assert.equal(Object.hasOwn(job.result.request, "freeView"), false);
  assert.equal(job.result.request.reviewStatus, "needs_review");
  assert.deepEqual(job.result.comparisonImage, sourceImage);
  assert.equal(job.result.upstream.metadata.originalSha256, hash(captureBytes));
  assert.equal(job.result.upstream.metadata.submittedSha256, hash(captureBytes));
  assert.equal(job.result.upstream.metadata.outputSha256, hash(outputBytes));
  assert.equal(api.hasActiveJobs(), false);
});

test("自定义视角冻结实际 PNG、水平角和俯仰角，回查保留机位", async () => {
  const outputBytes = await png(1856, 2304);
  const freeView = { yaw: -180, pitch: 40 };
  const custom = { ...input, view: "custom", viewHeight: null, freeView };
  let submitted;
  const { request } = harness({ async generateImage(body) {
    submitted = body;
    return { images: [{ url: pngUrl(outputBytes) }] };
  } });
  const jobId = "furniture-free-view";
  const response = await request("POST", "/generate", { jobId, input: custom });
  assert.equal(response.status, 202);
  await assert.rejects(request("POST", "/generate", { jobId, input: { ...custom, freeView: { ...freeView, yaw: 179 } } }),
    { statusCode: 409 });
  const job = await completed(request, jobId);
  assert.equal(job.status, "success", job.error);
  assert.deepEqual(submitted.images, [{ image_url: sourceImage.dataUrl }]);
  assert.match(submitted.prompt, /yaw -180\.0° relative to the calibrated product front, elevation 40\.0°/);
  assert.match(submitted.prompt, /Image 1 is the sole, authoritative identity AND camera-view reference/);
  assert.equal(job.result.request.view, "custom");
  assert.equal(job.result.request.viewHeight, null);
  assert.equal(job.result.request.front, 90);
  assert.deepEqual(job.result.request.freeView, freeView);
  assert.deepEqual(job.result.comparisonImage, sourceImage);
});

test("自定义机位仅接受 GLB 的有效角度，照片和预设角度不能携带自由视角", async () => {
  let calls = 0;
  const { request } = harness({ generateImage() { calls += 1; } });
  const freeView = { yaw: -27.2, pitch: -10 };
  const custom = { ...input, view: "custom", viewHeight: null, freeView };
  const cases = [
    [{ ...custom, freeView: undefined }, /自定义视角/],
    [{ ...custom, freeView: { yaw: 180, pitch: 0 } }, /水平角或俯仰角无效/],
    [{ ...custom, freeView: { yaw: -180.1, pitch: 0 } }, /水平角或俯仰角无效/],
    [{ ...custom, freeView: { yaw: 0, pitch: 40.1 } }, /水平角或俯仰角无效/],
    [{ ...custom, freeView: { yaw: 0, pitch: -10.1 } }, /水平角或俯仰角无效/],
    [{ ...custom, freeView: { ...freeView, yaw: "0" } }, /水平角或俯仰角无效/],
    [{ ...custom, freeView: { ...freeView, extra: 0 } }, /未知字段/],
    [{ ...custom, viewHeight: "eye_level" }, /拖动确定的俯仰角/],
    [{ ...custom, sourceKind: "image", front: 0 }, /原图视角/],
    [{ ...input, freeView }, /仅适用于三维家具的自由取景/],
  ];
  for (const [index, [invalid, pattern]] of cases.entries()) {
    await assert.rejects(request("POST", "/generate", { jobId: `furniture-free-view-invalid-${index}`, input: invalid }), pattern);
  }
  assert.equal(calls, 0);
});

test("错误机位、缺少细节证据或模型不支持画幅均不发出生成", async () => {
  let calls = 0;
  const { request } = harness({ models: [BANANA, GPT], generateImage() { calls += 1; }, editImageAsync() { calls += 1; } });
  const cases = [
    [{ ...input, sourceKind: "image" }, /原图视角/],
    [{ ...input, composition: "detail" }, /近景细节/],
    [{ ...input, ratio: "1:1" }, /一致的 PNG 取景/],
    [{ ...input, modelKey: "gptImage26Sunburst" }, /不支持 4:5/],
    [{ ...input, lighting: "studio_soft" }, /室外布景/],
    [{ ...input, modelKey: "comfy-unknown" }, /图像模型/],
  ];
  for (const [index, [invalid, pattern]] of cases.entries()) {
    await assert.rejects(request("POST", "/generate", { jobId: `furniture-invalid-${index}`, input: invalid }), pattern);
  }
  assert.equal(calls, 0);
});

test("实际输出画幅错误时停在失败，重复请求沿用同一结果", async () => {
  const outputBytes = await png(640, 640);
  let calls = 0;
  const { request } = harness({ async generateImage() { calls += 1; return { images: [{ url: pngUrl(outputBytes) }] }; } });
  const jobId = "furniture-ratio-fail";
  await request("POST", "/generate", { jobId, input });
  const job = await completed(request, jobId);
  assert.equal(job.status, "failed");
  assert.match(job.error, /640×640.*4:5/);
  assert.equal((await request("POST", "/generate", { jobId, input })).value.job.status, "failed");
  assert.equal(calls, 1);
});

test("符合画幅但低于 2K 的结果不会通过商品图规格检查", async () => {
  const outputBytes = await png(816, 1020);
  const { request } = harness({ async generateImage() { return { images: [{ url: pngUrl(outputBytes) }] }; } });
  const jobId = "furniture-small-result";
  await request("POST", "/generate", { jobId, input });
  const job = await completed(request, jobId);
  assert.equal(job.status, "failed");
  assert.match(job.error, /816×1020.*低于 2K/);
});

test("随场景使用实拍反推光影，泳池保留冷灰和近黑倒影且没有额外光影覆盖", async () => {
  const outputBytes = await png(1856, 2304);
  let requestPrompt;
  const { request } = harness({ async generateImage(body) {
    requestPrompt = body.prompt;
    return { images: [{ url: pngUrl(outputBytes) }] };
  } });
  const jobId = "furniture-photo-direction";
  await request("POST", "/generate", { jobId, input: { ...input, scene: "poolside", lighting: "scene_default" } });
  assert.equal((await completed(request, jobId)).status, "success");
  assert.match(requestPrompt, /charcoal water, weathered silver-gray timber/);
  assert.doesNotMatch(requestPrompt, /Explicit lighting override/);
});

test("GLB 透视图作为第二张原样送模，回执保留地平线和实际摄像机高度", async () => {
  const guideBytes = await png(408, 510, "#606677");
  const outputBytes = await png(1856, 2304);
  const geometry = { horizonY: -0.03, cameraHeightRatio: 1.2, dimensionsMeters: { width: 0.74, height: 0.8, depth: 0.63 }, gridStepMeters: 0.5 };
  const perspective = { ...geometry, guideDataUrl: pngUrl(guideBytes) };
  let submitted;
  const { request } = harness({ async generateImage(body) { submitted = body; return { images: [{ url: pngUrl(outputBytes) }] }; } });
  const jobId = "furniture-perspective-guide";
  await request("POST", "/generate", { jobId, input: { ...input, perspective } });
  const job = await completed(request, jobId);
  assert.equal(job.status, "success", job.error);
  assert.deepEqual(submitted.images, [{ image_url: sourceImage.dataUrl }, { image_url: perspective.guideDataUrl }]);
  assert.match(submitted.prompt, /Image 2 is a construction guide/);
  assert.match(submitted.prompt, /3\.0% of frame height above the top/);
  assert.match(submitted.prompt, /approximately 0\.96 m/);
  assert.match(submitted.prompt, /A horizontal surface above the camera eye height cannot show its top face/);
  assert.deepEqual(job.result.perspective, perspective);
  assert.deepEqual(job.result.request.perspective, geometry);
  assert.equal(job.result.upstream.metadata.perspectiveGuideSha256, hash(guideBytes));
});

test("照片不能伪装有 GLB 导向图，错误导向画幅和尺寸被挡在提交前", async () => {
  const guideDataUrl = pngUrl(await png(408, 510));
  const perspective = { horizonY: 0.5, cameraHeightRatio: 0.5, dimensionsMeters: null, gridStepMeters: null, guideDataUrl };
  let calls = 0;
  const { request } = harness({ generateImage() { calls += 1; } });
  await assert.rejects(request("POST", "/generate", { jobId: "photo-invalid-guide",
    input: { ...input, sourceKind: "image", view: "source", viewHeight: null, front: 0, perspective } }), /必须来自 GLB/);
  await assert.rejects(request("POST", "/generate", { jobId: "model-invalid-guide-ratio",
    input: { ...input, perspective: { ...perspective, guideDataUrl: pngUrl(await png(408, 408)) } } }), /一致的 PNG 取景/);
  await assert.rejects(request("POST", "/generate", { jobId: "model-invalid-guide-size",
    input: { ...input, perspective: { ...perspective, dimensionsMeters: { width: 1, height: 200, depth: 1 } } } }), /模型三维尺寸数据无效/);
  assert.equal(calls, 0);
});
