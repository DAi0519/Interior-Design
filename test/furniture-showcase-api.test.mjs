/**
 * [INPUT]: 依赖家具宣传图 HTTP 离线夹具、场景库读取器、OneAPI 和飞书替身
 * [OUTPUT]: 验证场景和模型组合、照片容量与规格拒绝、补充要求置顶与送模归档一致、GLB 取景及逐图回执
 * [POS]: test 的家具宣传图离线验收，隔离真实计费请求
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import test from "node:test";
import sharp from "sharp";
import { getFurnitureSceneTemplates } from "../src/furniture-showcase-scene-library.mjs";
import { FURNITURE_SHOWCASE_DIRECT_PROMPT_CODE } from "../src/furniture-showcase-prompt.mjs";
import { MODEL_CONFIGS } from "../src/model-config.mjs";
import { ALL_RATIOS, BANANA, GEMINI, GPT, OUTPUT_RESOLUTIONS, SEEDREAM_PRO, captureBytes, completed,
  harness, hash, input, png, pngUrl, sourceImage } from "./furniture-showcase-api-fixture.mjs";

test("能力目录公布三个拍摄场景、可选分辨率和兼容的 2K 默认模型", async () => {
  const { request } = harness({ models: [GPT] });
  const { value } = await request("GET", "/config");
  assert.equal(value.available, true);
  assert.equal(value.resolution, "2K");
  assert.equal(value.defaultResolution, "2K");
  assert.deepEqual(value.resolutions, OUTPUT_RESOLUTIONS);
  assert.deepEqual(value.imagePolicy, {
    accept: ["image/png", "image/jpeg", "image/webp"], maxBytesPerImage: null,
    maxTotalBytes: 20 * 1024 * 1024, maxCaptureBytes: 8 * 1024 * 1024,
    maxDimension: 4096, maxPixels: 4096 ** 2,
  });
  assert.equal(value.supportsFreeView, true);
  assert.equal(value.supportsPerspectiveGeometry, true);
  assert.equal(value.supportsImageCameraPose, false);
  assert.equal(value.supportsModelComparison, true);
  assert.equal(value.supportsSceneComparison, true);
  assert.equal(value.maxImagesPerTask, 12);
  assert.deepEqual(value.imageCounts, [1, 2, 3, 4]);
  assert.equal(value.defaultScene, "minimal_studio");
  assert.deepEqual(value.scenes, [
    { id: "minimal_studio", label: "极简影棚", group: "indoor", description: "极致纯粹光影" },
    { id: "indoor_life", label: "室内生活", group: "indoor", description: "富有生活气息" },
    { id: "landscape_outdoor", label: "景观户外", group: "outdoor", description: "经设计的露天景观空间" },
  ]);
  assert.deepEqual(value.ratios, ALL_RATIOS);
  const gptRatios = ["1:1", "2:3", "3:2", "3:4", "4:3", "9:16", "16:9", "21:9", "9:21"];
  assert.deepEqual(value.defaultModelByRatio, Object.fromEntries(ALL_RATIOS.map(ratio =>
    [ratio, gptRatios.includes(ratio) ? "gptImage26Sunburst" : null])));
  assert.deepEqual(value.models.filter(item => item.available).map(item => item.id), [GPT.id]);
});

test("主动刷新直接读取新上架提示词，只返回公开身份且不重读模型目录", async () => {
  let catalogReads = 0;
  let available = true;
  const reads = [];
  const prompt = "飞书摄影母提示词正文";
  const { request } = harness({ listModels: async () => { catalogReads += 1; return [BANANA]; },
    getDirectorPrompt: async ({ forceRefresh }) => {
      reads.push(forceRefresh);
      if (!available) throw new Error("飞书读取失败");
      return { code: "furniture-showcase-director", version: forceRefresh ? 7 : 6, prompt, sha256: hash(prompt) };
    } });

  assert.equal((await request("GET", "/config")).value.directorPrompt.version, 6);
  const { status, value } = await request("POST", "/director-prompt/refresh");
  assert.equal(status, 200);
  assert.deepEqual(value.directorPrompt, { code: "furniture-showcase-director", name: "furniture-showcase-director",
    version: 7, sha256: hash(prompt), source: null, tableUrl: null });

  available = false;
  await assert.rejects(request("POST", "/director-prompt/refresh"), { statusCode: 409 });
  assert.deepEqual(reads, [false, true, true]);
  assert.equal(catalogReads, 1);
});

test("飞书场景模板只公开卡片信息，逐场景发送单列提示词原文并冻结模板版本和摘要", async () => {
  const templates = [
    { id: "cream_interior", label: "奶油风室内", prompt: ["[场景风格与基调]\n暖白精装住宅", "[陈设搭配与空间关系]\n窗边摆亚麻单椅",
      "[用光与场景氛围]\n晨光落在手边的茶杯"].join("\n\n"),
      setting: "窗边的亚麻单椅旁是一张圆桌。", lighting: "晨光照亮茶杯。" },
    { id: "reading_corner", label: "独立阅读角", prompt: "  在简洁窗边壁龛里布置阅读灯。\r\n柔光落在摊开的书页。\n",
      setting: "阅读灯放在扶手旁。", lighting: "柔光照亮书页。" },
  ].map((scene, index) => ({ ...scene, version: 2, recordId: `recScene${index}`, fileToken: `private-cover-token-${index}` }));
  const fields = ["场景名称", "场景编码", "场景分类", "封面图", "场景提示词", "版本", "排序", "上架状态"];
  const openingLine = "沿用商品原图的水平视角。";
  const seedPrompt = `# 生图首句\n\n${openingLine}\n\n# 参考图\n保持商品视角\n\n# 布景设计\n母词自带旧的场景规则\n\n# 摄影\n写明用光手法\n`;
  const image = pngUrl(await png(2048, 2048));
  const directorCalls = [];
  const imageCalls = [];
  const archives = [];
  let published = templates;
  async function run(_config, args) {
    assert.deepEqual(args.flatMap((arg, index) => arg === "--field-id" ? [args[index + 1]] : []), fields);
    return { ok: true, data: { fields, record_id_list: published.map(scene => scene.recordId),
      data: published.map(({ label, id, fileToken, prompt, version }, index) =>
        [label, id, ["室内"], [{ file_token: fileToken }], prompt, version, index, ["上架"]]) } };
  }
  const { request } = harness({
    models: [BANANA, GEMINI], getSceneTemplates: options => getFurnitureSceneTemplates({ ...options, run }),
    getDirectorPrompt: async () => ({ code: "furniture-showcase-director", version: 3, prompt: seedPrompt, sha256: hash(seedPrompt) }),
    async generatePrompt(options) {
      const { scene } = JSON.parse(options.userPrompt);
      directorCalls.push({ scene, options });
      const { setting, lighting } = templates.find(template => template.label === scene.name);
      return { text: JSON.stringify({ 布景: setting, 光影: lighting,
        摄影风格: "Pia Ulin，柔化侧光", 摄影器材: "Sony Alpha 1 + FE 24–70mm" }) };
    },
    async generateImage(options) { imageCalls.push(options); return { images: [{ url: image }] }; },
    scheduleGenerationSync(archive) { archives.push(archive); return { status: "pending" }; },
  });
  const config = (await request("GET", "/config")).value;
  assert.equal(config.sceneTemplatesEnabled, true);
  assert.equal(config.defaultScene, templates[0].id);
  assert.deepEqual(config.scenes, templates.map(({ id, label, version, fileToken }) => ({ id, label, group: "indoor", version,
    previewUrl: `/api/furniture-showcase/scene-cover/${id}?v=${hash(fileToken)}` })));
  assert.doesNotMatch(JSON.stringify(config), /暖白精装住宅|窗边摆亚麻单椅|柔光落在摊开的书页|private-cover-token/);

  const submit = { sourceImage, ratio: "1:1", scenes: ["reading_corner", "cream_interior"], modelKey: "banana21" };
  await request("POST", "/generate", { jobId: "template-library-01", input: submit });
  published = [];
  const job = await completed(request, "template-library-01");
  assert.equal(job.status, "success", job.error);
  assert.deepEqual(job.result.images.map(result => result.scene), submit.scenes);
  assert.deepEqual(directorCalls.map(call => call.scene.name), ["独立阅读角", "奶油风室内"]);
  const submitted = [...templates].reverse();
  assert.deepEqual(directorCalls.map(({ scene }) => scene.template), submitted.map(({ prompt }) => prompt));
  for (const { options } of directorCalls) {
    assert.doesNotMatch(options.systemPrompt, /母词自带旧的场景规则/);
    assert.match(options.systemPrompt, /保持商品视角[\s\S]*按本次场景提示词布景[\s\S]*写明用光手法/);
    assert.match(options.systemPrompt, /\[场景风格与基调\]、\[陈设搭配与空间关系\][^\n]+「布景」[^\n]+\[用光与场景氛围\][^\n]+「光影」/);
    assert.equal(options.imageUrl, sourceImage.dataUrl);
  }
  for (const [index, options] of imageCalls.entries()) {
    assert.equal(options.images.length, 1);
    assert.equal(options.prompt.split("\n")[0], openingLine);
    assert.ok(options.prompt.includes(`布景：${submitted[index].setting}`));
    assert.ok(options.prompt.includes(`光影：${submitted[index].lighting}`));
  }
  assert.deepEqual(archives.map(({ workflow }) => workflow.request.sceneTemplates[workflow.request.scene]),
    submitted.map(({ id, label, version, prompt, recordId }) => ({ id, label, version, promptSha256: hash(prompt), recordId })));
  assert.equal((await request("GET", "/config")).value.defaultScene, null);
  await assert.rejects(request("POST", "/generate", { jobId: "template-library-02", input: submit }), { statusCode: 409 });
  published = [{ ...templates[0], prompt: "\n \t" }];
  await assert.rejects(getFurnitureSceneTemplates({ run }), /缺少场景提示词/);
});

test("工作台回执和飞书归档使用补充要求置顶的实际送模提示词", async () => {
  const output = pngUrl(await png(2048, 2048));
  const requirements = "保持参考图视角不变";
  const directorText = "柔和侧光落在沙发上。";
  const expected = `${requirements}\n\n${directorText}`;
  const motherPrompt = "直接输出中文摄影描述。";
  const archives = [];
  const { request } = harness({ models: [BANANA, GEMINI],
    getDirectorPrompt: async () => ({ code: FURNITURE_SHOWCASE_DIRECT_PROMPT_CODE,
      version: 6, prompt: motherPrompt, sha256: hash(motherPrompt) }),
    async generatePrompt() { return { text: directorText }; },
    async generateImage({ prompt }) {
      assert.equal(prompt, expected);
      return { images: [{ url: output }] };
    },
    scheduleGenerationSync(archive) { archives.push(archive); return { status: "pending" }; },
  });
  const jobId = "requirements-first-01";
  await request("POST", "/generate", { jobId, input: {
    sourceImage, sourceKind: "image", scene: "minimal_studio", ratio: "1:1", requirements, modelKey: "banana21",
  } });
  const job = await completed(request, jobId);
  assert.equal(job.status, "success", job.error);
  assert.equal(job.result.upstream.metadata.prompt, expected);
  assert.equal(archives.length, 1);
  assert.equal(archives[0].sourcePrompt, requirements);
  assert.equal(archives[0].finalPrompt, expected);
  assert.equal(archives[0].workflow.submittedPromptSha256, hash(expected));
});

test("省略场景固定走极简影棚，显式旧自动场景仍保留真实回执", async () => {
  const output = pngUrl(await png(2048, 2048));
  const sent = [];
  const { request } = harness({ async generateImage(body) {
    sent.push(body);
    return { images: [{ url: output }] };
  } });
  const photo = { sourceKind: "image", sourceImage: { ...sourceImage, name: "户外椅.png" }, requirements: "保留户外椅原有的纹理" };
  const studioId = "furniture-default-studio";
  await request("POST", "/jobs", { jobId: studioId, input: photo });
  const studio = await completed(request, studioId);
  assert.equal(studio.status, "success", studio.error);
  assert.equal(studio.result.request.scene, "minimal_studio");
  assert.equal(studio.result.request.resolvedScene, "minimal_studio");
  assert.match(sent[0].prompt, /^布景：.*无缝白幕.*视觉中心对齐画面中心/m);
  assert.doesNotMatch(sent[0].prompt, /\p{Script=Latin}/u);
  assert.doesNotMatch(sent[0].prompt, /极简影棚|Setting type|Selected scene direction/);

  const legacyId = "furniture-explicit-auto";
  await request("POST", "/generate", { jobId: legacyId, input: { ...photo, scene: "auto" } });
  const legacy = await completed(request, legacyId);
  assert.equal(legacy.status, "success", legacy.error);
  assert.equal(legacy.result.request.scene, "auto");
  assert.equal(legacy.result.request.resolvedScene, "garden_courtyard");
  assert.match(sent[1].prompt, /^布景：/m);
  assert.match(sent[1].prompt, /庭院|花园|courtyard|garden/i);
  assert.doesNotMatch(sent[1].prompt, /庭院花园|garden_courtyard|Setting type|Selected scene direction/);
  assert.deepEqual((await request("GET", `/jobs/${legacyId}`)).value.job.result, legacy.result);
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
  assert.doesNotMatch(sent[0].prompt, /front_right_45|slight_top_down|Confirmed input view|庭院花园|garden_courtyard|Setting type/);
  assert.doesNotMatch(sent[0].prompt, /^Camera:/m);
  assert.match(sent[0].prompt, /^商品：[^\n]+\n布景：[^\n]+\n光影：/);
  assert.match(sent[0].prompt, /柔和漫射日光/);
  assert.equal(job.result.request.scene, "garden_courtyard");
  assert.equal(job.result.request.resolvedScene, "garden_courtyard");
  assert.equal(job.result.request.view, "front_right_45");
  assert.equal(job.result.request.viewHeight, "slight_top_down");
  assert.equal(job.result.request.front, 90);
  assert.equal(job.result.request.imageCount, 1);
  assert.deepEqual(job.result.images, [{ url: pngUrl(outputBytes) }]);
  assert.equal(Object.hasOwn(job.result.request, "freeView"), false);
  assert.equal(job.result.request.reviewStatus, "needs_review");
  assert.deepEqual(job.result.comparisonImage, sourceImage);
  assert.equal(job.result.upstream.metadata.originalSha256, hash(captureBytes));
  assert.equal(job.result.upstream.metadata.submittedSha256, hash(captureBytes));
  assert.equal(job.result.upstream.metadata.outputSha256, hash(outputBytes));
  assert.equal(api.hasActiveJobs(), false);
});

test("多张任务按张追踪和归档，最多两路并发，生图或同步失败各自隔离", { timeout: 5000 }, async () => {
  const outputs = await Promise.all([
    png(1856, 2304, "#303030"), png(512, 512), png(1856, 2304, "#707070"), png(1856, 2304, "#909090"),
  ]);
  const admission = Promise.withResolvers(), checking = Promise.withResolvers();
  const started = outputs.map(() => Promise.withResolvers());
  const gates = outputs.map(() => Promise.withResolvers());
  const sent = [];
  const archives = [];
  let active = 0, peak = 0;
  const { request, api } = harness({
    scheduleGenerationSync(archive) {
      archives.push(archive);
      if (archive.workflow.imageIndex === 3) throw new Error("测试同步队列不可用");
      return { generationId: archive.generationId, status: "pending" };
    },
    async listModels() { checking.resolve(); await admission.promise; return [BANANA]; },
    async generateImage(body) {
      const index = sent.length;
      sent.push(body);
      active += 1;
      peak = Math.max(peak, active);
      started[index].resolve();
      await gates[index].promise;
      active -= 1;
      return { images: [{ url: pngUrl(outputs[index]) }], requestId: `mock-image-${index + 1}`, usageCost: { costUsd: index + 1 } };
    },
  });
  const jobId = "furniture-four-images";
  const batch = { ...input, imageCount: 4 };
  const submitted = request("POST", "/generate", { jobId, input: batch });
  const duplicate = request("POST", "/generate", { jobId, input: batch });
  await checking.promise;
  const { value: pending } = await request("GET", `/jobs/${jobId}`);
  assert.equal(pending.job.total, 4);
  assert.equal(pending.job.completed, 0);
  assert.equal(api.hasActiveJobs(), true);
  await assert.rejects(request("POST", "/generate", { jobId, input: { ...batch, imageCount: 3 } }), { statusCode: 409 });
  admission.resolve();
  assert.deepEqual((await Promise.all([submitted, duplicate])).map(response => response.status), [202, 202]);
  await Promise.all(started.slice(0, 2).map(item => item.promise));
  assert.equal(sent.length, 2);
  gates[1].resolve();
  await started[2].promise;
  const { value: running } = await request("GET", `/jobs/${jobId}`);
  assert.equal(running.job.completed, 1);
  assert.equal(running.job.total, 4);
  gates[2].resolve();
  await started[3].promise;
  gates[3].resolve();
  gates[0].resolve();
  const job = await completed(request, jobId);
  assert.equal(peak, 2);
  assert.equal(sent.length, 4);
  assert.ok(sent.every(body => body.n === 1 && body.prompt === sent[0].prompt
    && body.images[0].image_url === sourceImage.dataUrl));
  assert.equal(job.status, "success", job.error);
  assert.equal(job.completed, 4);
  assert.equal(job.result.request.imageCount, 4);
  assert.equal(job.result.request.syncMode, "lark");
  assert.deepEqual(job.result.comparisonImage, sourceImage);
  assert.deepEqual(job.result.images.map(({ index }) => index), [1, 3, 4]);
  assert.deepEqual(job.result.images.map(({ upstream: receipt }) => [receipt.requestId, receipt.usageCost.costUsd, receipt.metadata.outputSha256]),
    [0, 2, 3].map(index => [`mock-image-${index + 1}`, index + 1, hash(outputs[index])]));
  assert.deepEqual(job.result.failures.map(({ index }) => index), [2]);
  assert.match(job.result.failures[0].error, /512×512.*4:5/);
  assert.equal(job.result.upstream.metadata.submittedSha256, hash(captureBytes));
  assert.deepEqual(archives.map(archive => [archive.workflow.imageIndex, archive.resultImage.sha256]),
    [0, 2, 3].map(index => [index + 1, hash(outputs[index])]));
  assert.equal(new Set(archives.map(archive => archive.generationId)).size, 3);
  assert.deepEqual(job.result.images.map(({ sync }) => sync.status), ["pending", "failed", "pending"]);
  assert.equal(job.result.images[1].sync.error, "测试同步队列不可用");
  assert.equal(job.result.images[2].sync.generationId, archives[2].generationId);
  assert.deepEqual((await request("POST", "/generate", { jobId, input: batch })).value.job.result, job.result);
  assert.equal(sent.length, 4);
  assert.equal(archives.length, 3);
});

test("非法张数在读取模型前拒绝，全失败批次不会重复发送", async () => {
  let reads = 0, calls = 0;
  const { request } = harness({
    async listModels() { reads += 1; return [BANANA]; },
    async generateImage() { calls += 1; throw new Error("测试单图失败"); },
  });
  for (const [index, imageCount] of ["2", null, 0, 1.5, 5].entries()) {
    await assert.rejects(request("POST", "/generate", { jobId: `furniture-count-invalid-${index}`, input: { ...input, imageCount } }), /1 至 4 张/);
  }
  assert.equal(reads, 0);
  assert.equal(calls, 0);
  const jobId = "furniture-two-failed-images";
  const batch = { ...input, imageCount: 2 };
  await request("POST", "/generate", { jobId, input: batch });
  const job = await completed(request, jobId);
  assert.equal(job.status, "failed");
  assert.equal(job.completed, 2);
  assert.equal(job.result, null);
  assert.match(job.error, /测试单图失败/);
  await request("POST", "/generate", { jobId, input: batch });
  assert.equal(calls, 2);
});

test("超过 8 MiB 的照片可跨模型生图并归档原件，GLB 取景仍有独立容量限制", { timeout: 5000 }, async () => {
  const width = 1800, height = 1800, channels = 3;
  const original = await sharp(randomBytes(width * height * channels), { raw: { width, height, channels } }).png().toBuffer();
  assert.ok(original.length > 8 * 1024 * 1024);
  const photo = { dataUrl: pngUrl(original), name: "商品图.png", type: "image/png", size: original.length };
  const directorPrompt = "摄影导演母提示词";
  const asset = { code: "furniture-showcase-director", version: 7, prompt: directorPrompt, sha256: hash(directorPrompt) };
  const modelKeys = ["gptImage26Sunburst", "banana21"];
  const batch = { sourceImage: photo, sourceKind: "image", ratio: "21:9", modelKeys, imageCount: 2,
    directorModelKey: "gemini3pro", scene: "semi_outdoor" };
  const calls = [], archives = [];
  let directorCalls = 0, bananaCalls = 0;
  async function generate(body) {
    calls.push(body);
    const [outWidth, outHeight] = body.size.split("x").map(Number);
    return { images: [{ url: pngUrl(await png(outWidth, outHeight)) }], requestId: body.model };
  }
  const { request } = harness({
    models: [BANANA, GPT, GEMINI], getDirectorPrompt: async () => asset,
    async generatePrompt(body) {
      directorCalls += 1;
      const context = JSON.parse(body.userPrompt);
      assert.match(context.scene.direction, /家具周围一两步/);
      assert.equal(Object.hasOwn(context, "camera"), false);
      assert.equal(Object.hasOwn(context, "view_contract"), false);
      assert.equal(body.imageUrl, photo.dataUrl);
      assert.equal(body.model, GEMINI.id);
      return { text: JSON.stringify(["Setting: The furniture stands on natural sandy ground in front of a gentle slope. | Photography style: Irving Penn, use a minimal composition. | Equipment: Nikon Z8 + NIKKOR Z 50mm\nLighting: Warm side light."]) };
    },
    editImageAsync: generate,
    async generateImage(body) {
      bananaCalls += 1;
      if (bananaCalls > 1) throw new Error("第二张 Banana 失败");
      return generate(body);
    },
    scheduleGenerationSync(archive) { archives.push(archive); return { status: "pending", generationId: archive.generationId }; },
  });
  const jobId = "furniture-model-comparison";
  const accepted = await request("POST", "/generate", { jobId, input: batch });
  assert.equal(accepted.value.job.total, 4);
  const job = await completed(request, jobId);
  assert.equal(job.status, "success", job.error);
  assert.equal(job.completed, 4);
  const { result } = job;
  assert.deepEqual(result.request.modelKeys, modelKeys);
  assert.equal(Object.hasOwn(result.request, "cameraPose"), false);
  assert.equal(result.request.imageCount, 2);
  assert.equal(result.request.totalImages, 4);
  assert.equal(directorCalls, 1);
  assert.equal(bananaCalls, 2);
  assert.equal(calls.length, 3);
  assert.ok(calls.every(body => body.n === 1 && body.prompt === result.upstream.metadata.prompt));
  assert.match(result.upstream.metadata.prompt, /^商品：/);
  assert.match(result.upstream.metadata.prompt, /^商品：.*原有轮廓、比例、构件、材质和颜色/m);
  assert.doesNotMatch(result.upstream.metadata.prompt, /^构图：/m);
  assert.doesNotMatch(result.upstream.metadata.prompt, /^Camera:/m);
  const gptCall = calls.find(body => body.model === GPT.id);
  const bananaCall = calls.find(body => body.model === BANANA.id);
  assert.notEqual(gptCall.size, bananaCall.size);
  assert.equal(gptCall.images[0].image_url, photo.dataUrl);
  assert.notEqual(bananaCall.images[0].image_url, photo.dataUrl);
  assert.equal(result.comparisonImage.dataUrl, photo.dataUrl);
  assert.equal(result.comparisonImages.banana21.dataUrl, bananaCall.images[0].image_url);
  assert.deepEqual(result.images.map(image => [image.index, image.modelKey, image.modelLabel, image.upstream.metadata.requestedSize]), [
    [1, modelKeys[0], MODEL_CONFIGS[modelKeys[0]].label, gptCall.size],
    [2, modelKeys[0], MODEL_CONFIGS[modelKeys[0]].label, gptCall.size],
    [3, modelKeys[1], MODEL_CONFIGS[modelKeys[1]].label, bananaCall.size],
  ]);
  assert.deepEqual(result.failures.map(({ index, modelKey, error }) => [index, modelKey, error]), [[4, "banana21", "第二张 Banana 失败"]]);
  assert.deepEqual(archives.map(archive => [archive.workflow.imageIndex, archive.modelLabel, archive.workflow.request.modelKey,
    archive.workflow.request.size, archive.referenceImages.at(-1).imageUrl]), [
    [1, MODEL_CONFIGS[modelKeys[0]].label, modelKeys[0], gptCall.size, photo.dataUrl],
    [2, MODEL_CONFIGS[modelKeys[0]].label, modelKeys[0], gptCall.size, photo.dataUrl],
    [3, MODEL_CONFIGS[modelKeys[1]].label, modelKeys[1], bananaCall.size, bananaCall.images[0].image_url],
  ]);
  assert.equal(new Set(archives.map(archive => archive.generationId)).size, 3);
  assert.ok(archives.every(archive => archive.finalPrompt === calls[0].prompt));
  assert.equal((await request("POST", "/generate", { jobId, input: batch })).value.job.status, "success");
  assert.equal(directorCalls, 1);
  assert.equal(calls.length, 3);
  assert.equal(archives.length, 3);
  await assert.rejects(request("POST", "/generate", {
    jobId: "furniture-large-model-capture", input: { ...input, sourceImage: photo, ratio: "1:1" },
  }), /参考图不能超过 8MB/);
});

test("商品照片沿用 20 MiB 合计限制与最长边校验", async () => {
  const { request } = harness({ generateImage() { assert.fail("超限图片不得提交给模型"); } });
  const tooLarge = await sharp({ create: { width: 2700, height: 2700, channels: 3, background: "#395955" } })
    .png({ compressionLevel: 0 }).toBuffer();
  assert.ok(tooLarge.length > 20 * 1024 * 1024);
  const tooWide = await png(4097, 40);
  const submit = (jobId, bytes) => request("POST", "/generate", {
    jobId, input: { sourceKind: "image", sourceImage: { dataUrl: pngUrl(bytes), name: "商品图.png", type: "image/png", size: bytes.length } },
  });
  await assert.rejects(submit("furniture-photo-over-byte-limit", tooLarge), /参考图合计不能超过 20MB/);
  await assert.rejects(submit("furniture-photo-over-dimension", tooWide), /最长边不超过 4096 px/);
});

test("多模型任务拒绝重复、总数超限和任一模型不支持的规格", async () => {
  const photo = { ...input, sourceKind: "image", view: "source", viewHeight: null, front: 0, directorModelKey: "gemini3pro" };
  let directorReads = 0, paidCalls = 0;
  const { request } = harness({ models: [BANANA, { id: MODEL_CONFIGS.banana2.id }, GPT, SEEDREAM_PRO, GEMINI],
    getDirectorPrompt() { directorReads += 1; },
    generatePrompt() { paidCalls += 1; }, generateImage() { paidCalls += 1; }, editImageAsync() { paidCalls += 1; },
  });
  const cases = [
    [{ modelKeys: [] }, /模型/],
    [{ modelKeys: ["banana21", "banana21"] }, /模型/],
    [{ modelKeys: ["banana21"], modelKey: "banana21" }, /模型/],
    [{ modelKeys: ["banana21", "gptImage26Sunburst", "seedream5Pro", "bananaPro"], imageCount: 4 }, /12/],
    [{ modelKeys: ["banana21", "gptImage26Sunburst"] }, /不支持 4:5/],
    [{ resolution: "8K" }, /分辨率/],
    [{ resolution: "1K", modelKey: "seedream5Pro" }, /Seedream 5\.0 Pro.*4:5/],
    [{ resolution: "4K", ratio: "1:1", modelKeys: ["banana21", "seedream5Pro"] }, /Seedream 5\.0 Pro.*4K/],
    [{ resolution: "512", ratio: "21:9", modelKey: "banana2" }, /Banana 2.*512/],
  ];
  for (const [index, [values, pattern]] of cases.entries()) {
    await assert.rejects(request("POST", "/generate", { jobId: `furniture-multi-invalid-${index}`, input: { ...photo, ...values } }), pattern);
  }
  assert.equal(directorReads, 0);
  assert.equal(paidCalls, 0);
});

test("多场景和多模型一次入队，各场景独立推理和归档，失败保留原组合序号", { timeout: 5000 }, async () => {
  const scenes = ["landscape_outdoor", "minimal_studio", "indoor_life"];
  const modelKeys = ["banana21", "seedream5Pro"];
  const requirements = "保持自然的木色";
  const translatedRequirements = "保留家具天然木色。";
  const batch = { sourceImage, sourceKind: "image", ratio: "1:1", scenes: ["natural_outdoors", ...scenes.slice(1)],
    modelKeys, imageCount: 2, directorModelKey: "gemini3pro", requirements };
  const directorPrompt = "摄影导演母提示词";
  const asset = { code: "furniture-showcase-director", version: 21, prompt: directorPrompt, sha256: hash(directorPrompt) };
  const output = pngUrl(await png(2048, 2048));
  const outputsByScene = { landscape_outdoor: "家具落在草坡前的天然砂地上。", indoor_life: "家具放在餐厅高窗旁。" };
  const directorCalls = [], archiveCalls = [], renderCalls = [];
  let promptReads = 0, running = 0, peak = 0, indoorSeedreamCalls = 0;
  const { request } = harness({
    models: [BANANA, SEEDREAM_PRO, GEMINI],
    async getDirectorPrompt() { promptReads += 1; return asset; },
    async generatePrompt(body) {
      const { scene, user_requirements: text } = JSON.parse(body.userPrompt);
      assert.equal(text, requirements);
      const sceneId = scene.direction.includes("无缝白幕") ? "minimal_studio"
        : scene.direction.includes("家具周围一两步") ? "landscape_outdoor" : "indoor_life";
      directorCalls.push(sceneId);
      assert.equal(body.imageUrl, sourceImage.dataUrl);
      if (sceneId === "minimal_studio") throw Object.assign(new Error("影棚推理输出被截断"), { code: "incomplete_prompt" });
      return { requestId: `director-${sceneId}`, text: JSON.stringify([
        `${outputsByScene[sceneId]} 采用极简构图，从侧面打暖光。${translatedRequirements}`,
      ]) };
    },
    async generateImage(body) {
      const sceneId = body.prompt.includes(outputsByScene.indoor_life) ? "indoor_life" : "landscape_outdoor";
      renderCalls.push([sceneId, body.model, body.prompt]);
      assert.deepEqual(body.images, [{ image_url: sourceImage.dataUrl }]);
      const fails = sceneId === "indoor_life" && body.model === SEEDREAM_PRO.id && ++indoorSeedreamCalls === 1;
      running += 1;
      peak = Math.max(peak, running);
      await setTimeout(5);
      running -= 1;
      if (fails) throw new Error("室内 Seedream 出图失败");
      return { images: [{ url: output }], requestId: `image-${renderCalls.length}` };
    },
    scheduleGenerationSync(archive) {
      archiveCalls.push(archive);
      return { generationId: archive.generationId, status: "pending" };
    },
  });

  const jobId = "furniture-scenes-models-matrix";
  const accepted = await request("POST", "/generate", { jobId, input: batch });
  assert.equal(accepted.value.job.total, 12);
  const job = await completed(request, jobId);
  assert.equal(job.status, "success", job.error);
  assert.equal(job.completed, 12);
  assert.equal(peak, 2);
  assert.equal(promptReads, 1);
  assert.deepEqual([...directorCalls].sort(), [...scenes].sort());
  assert.equal(renderCalls.length, 8);
  const { result } = job;
  assert.deepEqual(result.request.scenes, scenes);
  assert.deepEqual(result.request.modelKeys, modelKeys);
  assert.equal(result.request.totalImages, 12);
  assert.equal(result.request.imageCount, 2);
  assert.equal(result.request.scene, scenes[0]);
  assert.deepEqual(Object.keys(result.sceneReceipts).sort(), [scenes[0], scenes[2]].sort());
  assert.deepEqual(result.images.map(({ index, scene, modelKey }) => [index, scene, modelKey]), [
    [1, scenes[0], modelKeys[0]], [2, scenes[0], modelKeys[0]], [3, scenes[0], modelKeys[1]], [4, scenes[0], modelKeys[1]],
    [9, scenes[2], modelKeys[0]], [10, scenes[2], modelKeys[0]], [12, scenes[2], modelKeys[1]],
  ]);
  assert.deepEqual(result.failures.map(({ index, scene, modelKey }) => [index, scene, modelKey]), [
    [5, scenes[1], modelKeys[0]], [6, scenes[1], modelKeys[0]], [7, scenes[1], modelKeys[1]], [8, scenes[1], modelKeys[1]],
    [11, scenes[2], modelKeys[1]],
  ]);
  assert.notEqual(result.sceneReceipts[scenes[0]].prompt, result.sceneReceipts[scenes[2]].prompt);
  for (const [scene, , prompt] of renderCalls) assert.equal(prompt, result.sceneReceipts[scene].prompt);
  assert.equal(archiveCalls.length, 7);
  assert.equal(new Set(archiveCalls.map(archive => archive.generationId)).size, archiveCalls.length);
  for (const archive of archiveCalls) {
    const image = result.images.find(image => image.index === archive.workflow.imageIndex);
    const receipt = result.sceneReceipts[image.scene];
    assert.equal(archive.workflow.request.scene, image.scene);
    assert.equal(archive.workflow.request.resolvedScene, image.scene);
    assert.equal(archive.workflow.request.modelKey, image.modelKey);
    assert.equal(archive.workflow.total, 12);
    assert.equal(archive.finalPrompt, receipt.prompt);
    assert.equal(archive.sourcePrompt, requirements);
    assert.ok(archive.finalPrompt.includes(translatedRequirements));
    assert.doesNotMatch(archive.finalPrompt, /\p{Script=Latin}/u);
    assert.equal(archive.workflow.submittedPromptSha256, hash(receipt.prompt));
    assert.equal(archive.workflow.receipts.director.requestId, `director-${image.scene}`);
  }
  assert.equal((await request("POST", "/generate", { jobId, input: batch })).value.job.status, "success");
  assert.equal(directorCalls.length, 3);
  assert.equal(renderCalls.length, 8);
  assert.equal(archiveCalls.length, 7);
});

test("场景列表的空项、重复、旧场景、混合字段及组合超上限在目录查询前拒绝", async () => {
  const photo = { sourceImage, sourceKind: "image", ratio: "1:1" };
  const scenes = ["landscape_outdoor", "minimal_studio", "indoor_life"];
  const { request } = harness({ listModels() { assert.fail("非法组合不应查询模型目录"); } });
  const cases = [
    [{ scenes: [] }, /场景/],
    [{ scenes: [scenes[0], scenes[0]] }, /场景/],
    [{ scenes: ["natural_outdoors", scenes[0]] }, /场景/],
    [{ scenes: ["semi_outdoor", scenes[0]] }, /场景/],
    [{ scenes: ["wood_dining_room"] }, /场景/],
    [{ scenes: [scenes[0]], scene: scenes[1] }, /场景/],
    [{ scenes: [scenes[0]], resolvedScene: scenes[1] }, /场景/],
    [{ scenes, modelKeys: ["banana21", "seedream5Pro"], imageCount: 3 }, /12/],
  ];
  for (const [index, [values, pattern]] of cases.entries()) {
    await assert.rejects(request("POST", "/generate", { jobId: `furniture-scenes-invalid-${index}`, input: { ...photo, ...values } }), pattern);
  }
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
  assert.doesNotMatch(submitted.prompt, /custom orbit|yaw -180|elevation 40|Confirmed input view/);
  assert.match(submitted.prompt, /^商品：/);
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

test("旧照片任务沿用商品原图视角，回执不带旧相对机位字段", async () => {
  const outputBytes = await png(1856, 2304);
  const cameraPose = { azimuth: 180, elevation: -30, distance: 100 };
  const photo = { ...input, sourceKind: "image", view: "source", viewHeight: null, front: 0, cameraPose,
    composition: "detail", detailTarget: "wooden leg joint" };
  const sent = [];
  const { request } = harness({ async generateImage(body) {
    sent.push(body);
    return { images: [{ url: pngUrl(outputBytes) }] };
  } });
  const jobId = "furniture-photo-camera";
  await request("POST", "/generate", { jobId, input: photo });
  await assert.rejects(request("POST", "/generate", { jobId, input: { ...photo, cameraPose: { ...cameraPose, azimuth: 90 } } }),
    { statusCode: 409 });
  const job = await completed(request, jobId);
  assert.equal(job.status, "success", job.error);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].images, [{ image_url: sourceImage.dataUrl }]);
  assert.doesNotMatch(sent[0].prompt, /^Camera:/m);
  assert.doesNotMatch(sent[0].prompt, /^构图：/m);
  assert.match(sent[0].prompt, /^补充要求：围绕这个细节取景，清晰呈现纹理与结构："wooden leg joint"/m);
  assert.doesNotMatch(sent[0].prompt, /绕到家具背面|降低机位|拉远机位/);
  assert.equal(job.result.request.view, "source");
  assert.equal(Object.hasOwn(job.result.request, "cameraPose"), false);
  assert.equal(job.result.request.perspective, null);
  assert.deepEqual(job.result.comparisonImage, sourceImage);
});

test("GLB 取景拒绝旧照片的相对机位字段", async () => {
  let calls = 0;
  const { request } = harness({ generateImage() { calls += 1; } });
  const cameraPose = { azimuth: 90, elevation: 0, distance: 50 };
  await assert.rejects(request("POST", "/generate", {
    jobId: "furniture-glb-legacy-photo-camera", input: { ...input, cameraPose },
  }), /GLB 请使用预设机位或自由取景参数/);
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

test("旧泳池场景转换为可见环境描述，无显式光影时不附加覆盖", async () => {
  const outputBytes = await png(1856, 2304);
  let requestPrompt;
  const { request } = harness({ async generateImage(body) {
    requestPrompt = body.prompt;
    return { images: [{ url: pngUrl(outputBytes) }] };
  } });
  const jobId = "furniture-photo-direction";
  await request("POST", "/generate", { jobId, input: { ...input, scene: "poolside", lighting: "scene_default" } });
  assert.equal((await completed(request, jobId)).status, "success");
  assert.match(requestPrompt, /^布景：/m);
  assert.match(requestPrompt, /泳池|pool/i);
  assert.doesNotMatch(requestPrompt, /泳池休闲区|Setting type|Explicit lighting override/);
});

test("旧 GLB 网格字段只用于接收兼容，实际送模和归档只用商品图与取景几何", async () => {
  const guideBytes = await png(408, 510, "#606677");
  const outputBytes = await png(1856, 2304);
  const geometry = { horizonY: -0.03, cameraHeightRatio: 1.2, dimensionsMeters: { width: 0.74, height: 0.8, depth: 0.63 } };
  const perspective = { ...geometry, guideDataUrl: pngUrl(guideBytes), gridStepMeters: 0.5 };
  let submitted, archive;
  const { request } = harness({
    async generateImage(body) { submitted = body; return { images: [{ url: pngUrl(outputBytes) }] }; },
    scheduleGenerationSync(value) { archive = value; return { generationId: value.generationId, status: "pending" }; },
  });
  const jobId = "furniture-perspective-guide";
  await request("POST", "/generate", { jobId, input: { ...input, perspective } });
  const job = await completed(request, jobId);
  assert.equal(job.status, "success", job.error);
  assert.deepEqual(submitted.images, [{ image_url: sourceImage.dataUrl }]);
  assert.match(submitted.prompt, /地平线在画面上方。/);
  assert.doesNotMatch(submitted.prompt, /图 2|网格|3\.0%|0\.96 m|0\.74 × 0\.8/);
  assert.deepEqual(job.result.perspective, geometry);
  assert.deepEqual(job.result.request.perspective, geometry);
  assert.equal(Object.hasOwn(job.result.upstream.metadata, "perspectiveGuideSha256"), false);
  assert.equal(job.result.request.syncMode, "lark");
  assert.deepEqual(job.result.images[0].sync, { generationId: archive.generationId, status: "pending" });
  assert.equal(archive.workflow.jobId, jobId);
  assert.equal(archive.workflow.feature, "furniture-showcase");
  assert.equal(archive.workflow.imageIndex, 1);
  assert.equal(archive.preview.referenceImageCount, 1);
  assert.deepEqual(archive.workflow.referenceRoles, ["original-and-submitted"]);
  assert.deepEqual(archive.referenceImages.map(item => [item.imageUrl, item.sha256]),
    [[sourceImage.dataUrl, hash(captureBytes)]]);
  assert.equal(archive.finalPrompt, submitted.prompt);
  assert.equal(archive.workflow.submittedPromptSha256, hash(submitted.prompt));
  assert.equal(archive.resultImage.sha256, hash(outputBytes));
  assert.doesNotMatch(JSON.stringify(job.result.upstream.metadata), /data:image/);
  assert.doesNotMatch(JSON.stringify(archive.workflow), /data:image/);
});

test("照片不接受 GLB 数值透视，无效的 GLB 地平线和尺寸在提交前拦截", async () => {
  const perspective = { horizonY: 0.5, cameraHeightRatio: 0.5, dimensionsMeters: null };
  let calls = 0;
  const { request } = harness({ generateImage() { calls += 1; } });
  await assert.rejects(request("POST", "/generate", { jobId: "photo-invalid-guide",
    input: { ...input, sourceKind: "image", view: "source", viewHeight: null, front: 0, perspective } }), /必须来自 GLB/);
  await assert.rejects(request("POST", "/generate", { jobId: "model-invalid-horizon",
    input: { ...input, perspective: { ...perspective, horizonY: 4 } } }), /地平线或相机高度数据无效/);
  await assert.rejects(request("POST", "/generate", { jobId: "model-invalid-guide-size",
    input: { ...input, perspective: { ...perspective, dimensionsMeters: { width: 1, height: 200, depth: 1 } } } }), /模型三维尺寸数据无效/);
  assert.equal(calls, 0);
});
