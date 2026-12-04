/**
 * [INPUT]: 依赖家具宣传图 HTTP 离线夹具、共享模型尺寸和分辨率目录
 * [OUTPUT]: 验证模型与画幅能力、分辨率默认值、实际送模尺寸、逐图归档和出图像素门槛
 * [POS]: test 的家具宣传图分辨率合同，纯离线运行
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from "node:assert/strict";
import test from "node:test";
import { MODEL_CONFIGS } from "../src/model-config.mjs";
import { ALL_RATIOS, BANANA, GPT, OUTPUT_RESOLUTIONS, SEEDREAM_PRO, completed, harness, hash, input,
  png, pngUrl, sourceImage } from "./furniture-showcase-api-fixture.mjs";

test("各模型的分辨率与画幅来自共享矩阵，2K 兼容字段保持", async () => {
  const models = Object.values(MODEL_CONFIGS).map(({ id }) => ({ id }));
  const { request } = harness({ models });
  const { value } = await request("GET", "/config");
  assert.equal(value.defaultModelKey, "seedream5Pro");
  const seedreamRatios = ["1:1", "2:3", "3:2", "3:4", "4:3", "9:16", "16:9", "2:1", "21:9"];
  for (const ratio of seedreamRatios) assert.equal(value.defaultModelByRatio[ratio], "seedream5Pro", ratio);
  assert.equal(value.defaultModelByRatio["4:5"], "banana21");
  assert.equal(value.defaultModelByRatio["1:8"], "banana21");
  assert.equal(value.defaultModelByRatio["9:21"], "gptImage26Sunburst");
  assert.deepEqual(value.models.find(({ key }) => key === "seedream5Pro").ratios, seedreamRatios);
  assert.deepEqual(value.defaultModelByResolution["2K"], value.defaultModelByRatio);
  assert.deepEqual(OUTPUT_RESOLUTIONS.map(resolution => value.defaultModelByResolution[resolution]["1:1"]),
    ["banana2", "seedream5Pro", "seedream5Pro", "seedream5", "banana21"]);
  const banana2Unsupported = { "512": ["21:9", "2:1"], "2K": ["2:1"], "4K": ["2:1"] };
  for (const { key, ratios, ratiosByResolution } of value.models) {
    assert.deepEqual(ratios, ratiosByResolution["2K"], key);
    for (const resolution of OUTPUT_RESOLUTIONS) {
      const excluded = key === "banana2" ? banana2Unsupported[resolution] ?? [] : [];
      assert.deepEqual(ratiosByResolution[resolution],
        ALL_RATIOS.filter(ratio => MODEL_CONFIGS[key].sizes[ratio]?.[resolution] && !excluded.includes(ratio)), `${key} ${resolution}`);
    }
  }
  assert.deepEqual(new Set(value.models.flatMap(({ ratios }) => ratios)), new Set(ALL_RATIOS));
});

test("宽幅 GLB 按分辨率选择可用模型，沿用取景 PNG 并回执各档原生尺寸", async () => {
  const wideSource = await png(1050, 450);
  const wideInput = { ...input, ratio: "21:9", sourceImage: { ...sourceImage, dataUrl: pngUrl(wideSource), size: wideSource.length },
    perspective: { horizonY: 0.5, cameraHeightRatio: 1, dimensionsMeters: null } };
  const sent = [], archives = [];
  const models = [BANANA, SEEDREAM_PRO, { id: MODEL_CONFIGS.seedream5.id }];
  const { request } = harness({ models,
    async generateImage(body) {
      sent.push(body);
      const [width, height] = body.size.split("x").map(Number);
      return { images: [{ url: pngUrl(await png(width, height)) }] };
    },
    scheduleGenerationSync(archive) { archives.push(archive); return { status: "pending" }; },
  });
  const cases = [
    ["furniture-wide-seedream", {}, "seedream5Pro", "3136x1344"],
    ["furniture-wide-banana", { modelKey: "banana21" }, "banana21", "3168x1344"],
    ["furniture-wide-1k", { resolution: "1K" }, "seedream5Pro", "1568x672"],
    ["furniture-wide-3k", { resolution: "3K" }, "seedream5", "4704x2016"],
    ["furniture-wide-4k", { resolution: "4K" }, "banana21", "6336x2688"],
  ];
  for (const [jobId, options, modelKey, size] of cases) {
    const jobInput = { ...wideInput, ...options };
    const resolution = options.resolution ?? "2K";
    const modelId = MODEL_CONFIGS[modelKey].id;
    assert.equal((await request("POST", "/generate", { jobId, input: jobInput })).status, 202);
    const job = await completed(request, jobId);
    assert.equal(job.status, "success", job.error);
    assert.equal(job.result.request.ratio, "21:9");
    assert.equal(job.result.request.model, modelId);
    assert.equal(job.result.request.resolution, resolution);
    assert.equal(job.result.request.size, size);
    const requestBody = sent.at(-1);
    assert.deepEqual(requestBody.images, [{ image_url: pngUrl(wideSource) }]);
    assert.deepEqual([requestBody.model, requestBody.size], [modelId, size]);
    assert.doesNotMatch(requestBody.prompt, /21:9|Output framing/);
    assert.ok(!requestBody.prompt.includes(size));
    assert.equal(job.result.upstream.metadata.prompt, requestBody.prompt);
    assert.equal(job.result.upstream.metadata.submittedPromptSha256, hash(requestBody.prompt));
    assert.deepEqual([job.result.upstream.metadata.actualOutputWidth, job.result.upstream.metadata.actualOutputHeight],
      size.split("x").map(Number));
    const archive = archives.at(-1);
    assert.equal(archive.preview.resolution, resolution);
    assert.equal(archive.workflow.request.resolution, resolution);
    assert.equal(archive.workflow.receipts.image.requestedSize, size);
    assert.equal(archive.referenceImages[0].imageUrl, pngUrl(wideSource));
  }
  assert.equal(sent.length, cases.length);
  assert.equal(archives.length, cases.length);
});

test("GPT 异步编辑接受不同分辨率的模型原生尺寸，沿用独立回执", async () => {
  const wideOutput = pngUrl(await png(864, 2016));
  const squareOutput = pngUrl(await png(2880, 2880));
  const photo = { sourceKind: "image", sourceImage, scene: "minimal_studio", modelKey: "gptImage26Sunburst", ratio: "9:21", imageCount: 2 };
  const sent = [];
  const { request } = harness({ models: [GPT], async editImageAsync(body, { onSubmitted }) {
    sent.push(body);
    const id = `gpt-background-${sent.length}`;
    onSubmitted({ id, status: "queued" });
    return { images: [{ url: body.size === "2880x2880" ? squareOutput : wideOutput }],
      requestId: id, transport: "responses-background" };
  } });
  const jobId = "furniture-gpt-two-photos";
  await request("POST", "/jobs", { jobId, input: photo });
  const job = await completed(request, jobId);
  assert.equal(job.status, "success", job.error);
  assert.equal(job.result.request.ratio, "9:21");
  assert.equal(job.result.request.size, "864x2016");
  assert.deepEqual(sent.map(body => [body.n, body.size, body.quality]), [[1, "864x2016", "medium"], [1, "864x2016", "medium"]]);
  for (const body of sent) assert.doesNotMatch(body.prompt, /9:21|864x2016|Output framing/);
  assert.deepEqual(job.result.images.map(({ upstream }) => [upstream.requestId, upstream.transport]),
    [["gpt-background-1", "responses-background"], ["gpt-background-2", "responses-background"]]);
  const squareJobId = "furniture-gpt-square-4k";
  await request("POST", "/jobs", { jobId: squareJobId, input: { ...photo, resolution: "4K", ratio: "1:1", imageCount: 1 } });
  const squareJob = await completed(request, squareJobId);
  assert.equal(squareJob.status, "success", squareJob.error);
  assert.equal(sent.at(-1).size, "2880x2880");
  assert.equal(squareJob.result.request.resolution, "4K");
  assert.equal(squareJob.result.upstream.metadata.sizeMatched, true);
});

test("符合画幅但低于所选分辨率的结果不会通过商品图规格检查", async () => {
  const outputs = [pngUrl(await png(816, 1020)), pngUrl(await png(1856, 2304))];
  const { request } = harness({ async generateImage() { return { images: [{ url: outputs.shift() }] }; } });
  const cases = [
    ["furniture-small-result", input, /816×1020.*低于 2K/],
    ["furniture-small-4k", { ...input, resolution: "4K" }, /1856×2304.*低于 4K/],
  ];
  for (const [jobId, jobInput, pattern] of cases) {
    await request("POST", "/generate", { jobId, input: jobInput });
    const job = await completed(request, jobId);
    assert.equal(job.status, "failed");
    assert.match(job.error, pattern);
  }
});
