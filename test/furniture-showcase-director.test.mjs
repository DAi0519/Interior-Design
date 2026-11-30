/**
 * [INPUT]: 依赖家具宣传图服务及可检查的飞书资产、视觉推理和图像模型替身
 * [OUTPUT]: 验证默认 DeepSeek、飞书资产冻结、两阶段顺序、透视约束和坏输出零生图
 * [POS]: test 的家具摄影导演合同，所有上游均为离线替身
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { executeFurnitureShowcase, prepareFurnitureShowcaseInput, readFurnitureShowcaseConfig } from "../src/furniture-showcase-service.mjs";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const png = (size, background) => sharp({ create: { width: size, height: size, channels: 3, background } }).png().toBuffer();
const pngUrl = bytes => `data:image/png;base64,${bytes.toString("base64")}`;
const banana = { id: "gemini-nano-banana-2.1" };
const deepSeek = { id: "deepseek-v4-flash-vision-exp" };
const catalog = [banana, deepSeek, { id: "deepseek-v4-pro" }];
const sourceImage = { dataUrl: pngUrl(await png(440, "#573900")), name: "扶手椅.png", type: "image/png" };
const guide = pngUrl(await png(240, "#747777"));
const outputImage = pngUrl(await png(2048, "#252a2a"));
const geometry = { horizonY: 0.5, cameraHeightRatio: 0.5, dimensionsMeters: { width: 0.83, height: 0.69, depth: 0.72 }, gridStepMeters: 0.25 };
const input = { sourceImage, sourceKind: "model", view: "front_right_45", scene: "wood_dining_room", directorModelKey: "deepseekFlashVisionExp",
  perspective: { guideDataUrl: guide, ...geometry } };
const originalMotherPrompt = "以商品身份、共同透视和场景艺术指导为核心，输出一条摄影提示词。";
const asset = { code: "furniture-photo-director", name: "工业产品摄影导演", version: 3, source: "feishu",
  tableUrl: "https://example.test/base?table=directors", prompt: originalMotherPrompt, sha256: sha256(originalMotherPrompt) };

test("能力为视觉版 DeepSeek 默认，并只展示飞书资产身份", async () => {
  const options = [];
  const config = await readFurnitureShowcaseConfig({ getOneApiModels: async () => catalog, getDirectorPrompt: async query => {
    options.push(query);
    return asset;
  } });
  assert.equal(config.directorEnabled, true);
  assert.equal(config.directorAvailable, true);
  assert.equal(config.defaultDirectorModelKey, "deepseekFlashVisionExp");
  assert.equal(config.directorModels.find(model => model.key === config.defaultDirectorModelKey)?.available, true);
  assert.equal(config.directorModels.some(model => model.id === "deepseek-v4-pro"), false);
  assert.deepEqual(config.directorPrompt, Object.fromEntries(Object.entries(asset).filter(([field]) => field !== "prompt")));
  assert.ok(!JSON.stringify(config).includes(originalMotherPrompt));
  assert.deepEqual(options, [{ forceRefresh: false }]);
});

test("按当前飞书版本冻结母提示词，同一取景先分析再出图并保留原有几何约束", async () => {
  const options = [];
  const liveAsset = { ...asset };
  const prepared = await prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt: async query => {
    options.push(query);
    return liveAsset;
  } });
  liveAsset.prompt = "由其他任务修改的系统词";
  const calls = [], progress = [];
  const generatedPrompt = "低位暖阳侧透白纱，木板纵缝沿真实消失方向收束，保留藤椅原有结构。";
  const result = await executeFurnitureShowcase(prepared, {
    onProgress: step => progress.push(step.phase),
    client: {
      async generatePrompt(request) {
        calls.push("director");
        assert.equal(request.model, deepSeek.id);
        assert.equal(request.imageUrl, sourceImage.dataUrl);
        assert.equal(request.imageUrls, undefined);
        assert.equal(request.systemPrompt, originalMotherPrompt);
        assert.equal(request.requireCompleteOutput, true);
        const context = JSON.parse(request.userPrompt);
        assert.equal(context.camera.view, "front_right_45");
        assert.deepEqual(context.camera.perspective, geometry);
        assert.equal(context.scene.label, "原木餐厅");
        assert.ok(context.scene.photography_reference_direction);
        return { text: JSON.stringify([generatedPrompt]), requestId: "reasoning-001", usageCost: 1 };
      },
      async generateImage(request) {
        calls.push("image");
        assert.equal(request.model, banana.id);
        assert.deepEqual(request.images, [{ image_url: sourceImage.dataUrl }, { image_url: guide }]);
        assert.ok(request.prompt.indexOf("Image 1 is the sole, authoritative identity AND camera-view reference") < request.prompt.indexOf(generatedPrompt));
        assert.match(request.prompt, /A horizontal surface above the camera eye height cannot show its top face/);
        assert.match(request.prompt, /Image 2 is a construction guide/);
        assert.ok(!request.prompt.includes(originalMotherPrompt));
        return { images: [{ url: outputImage }], requestId: "image-002" };
      },
    },
  });
  assert.deepEqual(options, [{ forceRefresh: true }]);
  assert.deepEqual(calls, ["director", "image"]);
  assert.deepEqual(progress, ["directing", "executing"]);
  assert.equal(result.request.directorModelKey, input.directorModelKey);
  assert.equal(result.request.directorModelLabel, "DeepSeek V4 Flash Vision Exp");
  assert.equal(result.upstream.requestId, "image-002");
  assert.equal(result.upstream.metadata.director.requestId, "reasoning-001");
  assert.equal(result.upstream.metadata.director.asset.version, asset.version);
  assert.equal(result.upstream.metadata.director.asset.sha256, asset.sha256);
  assert.equal(result.upstream.metadata.director.prompt, generatedPrompt);
  assert.ok(!JSON.stringify(result).includes(originalMotherPrompt));
});

test("坏格式、截断与多条输出均不会发出付费生图", async () => {
  const prepared = await prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt: async () => asset });
  let generated = 0;
  for (const bad of ["不是数组", '["  "]', '["第一条","第二条"]', '[{"prompt":"错误对象"}]', '```json\n["摄影方案"]\n```']) {
    await assert.rejects(executeFurnitureShowcase(prepared,
      { client: { async generatePrompt() { return { text: bad }; }, async generateImage() { generated += 1; } } }), /仅含一条完整提示词/);
  }
  await assert.rejects(executeFurnitureShowcase(prepared, { client: {
    async generatePrompt() { throw Object.assign(new Error(originalMotherPrompt), { code: "incomplete_prompt" }); },
    async generateImage() { generated += 1; },
  } }), /输出被截断/);
  assert.equal(generated, 0);
});

test("飞书资产坏摘要、无模型权限、旧接口直出各自保持边界", async () => {
  const invalid = async () => ({ ...asset, sha256: "bad-sha" });
  await assert.rejects(prepareFurnitureShowcaseInput(input, [banana], { getDirectorPrompt: async () => asset }), /未开放 DeepSeek/);
  await assert.rejects(prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt: invalid }), /无法读取已启用的飞书摄影母提示词/);
  const config = await readFurnitureShowcaseConfig({ getOneApiModels: async () => catalog, getDirectorPrompt: invalid });
  assert.equal(config.directorAvailable, false);
  assert.equal(config.directorPrompt, null);
  assert.equal(config.available, true);
  const { directorModelKey, ...legacy } = input;
  const prepared = await prepareFurnitureShowcaseInput(legacy, catalog, { getDirectorPrompt: async () => assert.fail("不应读取飞书") });
  assert.equal(prepared.director, null);
  assert.match(prepared.prompt, /Scene-specific photographic direction/);
});
