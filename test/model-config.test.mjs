/**
 * [INPUT]: 依赖 node:test/assert、src/model-config.mjs 请求构造器，以及浏览器出图模型目录与 Provider 能力解释器
 * [OUTPUT]: 验证十一个 OneAPI 模型和 Flux 工作流的目录、Seedream 5.5 独立身份、Banana Pro preview 与尺寸准入、GPT 质量、思考强度和 Sunburst 专属全景档、Seedream Pro 全景自定义像素标签、单图工作流与数量提示及 KS 后置超分尺寸合同
 * [POS]: test 的模型参数契约测试，不触发任何真实图片生成或公司额度消耗
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  MODEL_CONFIGS,
  createGenerationRequest,
  fitSourceDimensionsToPixelArea,
  publicModelCatalog,
} from "../src/model-config.mjs";
import {
  describeFinalModelOption,
  finalModelCatalogStatus,
} from "../public/final-model-availability.js";
import {
  referenceCapability,
  singleReferenceValidation,
  sizeControlState,
  sizeSummary,
} from "../public/model-capabilities.js";

test("目录暴露十一个 OneAPI 模型和一个 ComfyUI 工作流", () => {
  assert.deepEqual(
    publicModelCatalog().map(({ id, key }) => ({ id, key })),
    [
      { id: "gemini-3.1-flash-image-preview", key: "banana2" },
      { id: "gemini-nano-banana-2.1", key: "banana21" },
      { id: "gemini-3-pro-image-preview", key: "bananaPro" },
      { id: "gpt-image-2", key: "gptImage2" },
      { id: "gpt-image-2.5-sunburst", key: "gptImage25Sunburst" },
      { id: "gpt-image-2.5-flare", key: "gptImage25Flare" },
      { id: "gpt-image-2.6-sunburst", key: "gptImage26Sunburst" },
      { id: "gpt-image-2.6-flare", key: "gptImage26Flare" },
      { id: "comfyui:ai-texture-enhancement", key: "aiTextureEnhancement" },
      { id: "doubao-seedream-5.0", key: "seedream5" },
      { id: "doubao-seedream-5.0-pro", key: "seedream5Pro" },
      { id: "doubao-seedream-5.5", key: "seedream55" },
    ],
  );
});

test("Banana Pro 使用 preview ID 和网关的 1K/2K/4K 尺寸，拒绝 512 与 2:1", () => {
  const model = publicModelCatalog().find(({ key }) => key === "bananaPro");
  assert.equal(model.defaultResolution, "1K");
  assert.equal(Object.keys(model.sizes).length, 10);
  const input = { modelKey: "bananaPro", prompt: "保留原图结构", outputFormat: "png" };
  for (const [ratio, resolution, size] of [
    ["16:9", "1K", "1376x768"], ["9:16", "2K", "1536x2752"], ["21:9", "4K", "6336x2688"],
  ]) {
    const { request } = createGenerationRequest({ ...input, ratio, resolution });
    assert.equal(request.model, "gemini-3-pro-image-preview");
    assert.equal(request.size, size);
  }
  assert.throws(() => createGenerationRequest({ ...input, ratio: "1:1", resolution: "512" }), /不支持这个分辨率/);
  assert.throws(() => createGenerationRequest({ ...input, ratio: "2:1", resolution: "1K" }), /不支持这个画幅/);
});

test("出图模型统一可选且不向使用者暴露内部目录状态", () => {
  assert.deepEqual(
    describeFinalModelOption({ label: "GPT Image 2" }, false),
    {
      label: "GPT Image 2",
      selectable: true,
    },
  );
  assert.equal(
    finalModelCatalogStatus([
      { available: false },
      { available: false },
      { available: true },
      { available: true },
      { available: true },
      { available: true },
      { available: true },
      { available: true },
    ]),
    "8 个模型可选",
  );
});

test("白模在模型合法集合中选择最接近原图的比例", () => {
  const generation = createGenerationRequest(
    {
      modelKey: "banana2",
      outputFormat: "png",
      prompt: "保持白模构图，只映射材质与灯光",
      ratio: "4:3",
      resolution: "2K",
    },
    {
      preferSourceAspect: true,
      sourceDimensions: { height: 900, width: 1600 },
    },
  );

  assert.equal(generation.request.size, "2752x1536");
  assert.equal(generation.preview.ratio, "16:9");
  assert.equal(generation.preview.resolution, "2K");
  assert.equal(generation.preview.sizeMode, "source-nearest");
});

test("精模、效果图美化/氛围转换/全景美化、白模与空房设计都强制单张业务输入", () => {
  const model = publicModelCatalog().find((entry) => entry.key === "seedream5");
  assert.deepEqual(
    referenceCapability({ featureMode: "effectBeautification", model, policy: { maxCount: 4 } }),
    {
      ariaLabel: "添加待美化效果图",
      dropLabel: "添加或拖入待美化效果图",
      limit: 1,
      multiple: false,
      optionalLabel: "必填 · 1张",
      title: "待美化效果图",
    },
  );
  assert.deepEqual(
    referenceCapability({ featureMode: "panoramaEnhancement", model, policy: { maxCount: 4 } }),
    {
      ariaLabel: "添加待美化全景图",
      dropLabel: "添加或拖入待美化全景图",
      limit: 1,
      multiple: false,
      optionalLabel: "必填 · 1张",
      title: "待美化全景图",
    },
  );
  assert.deepEqual(
    referenceCapability({ featureMode: "refinedModel", model, policy: { maxCount: 4 } }),
    {
      ariaLabel: "添加精模图",
      dropLabel: "添加或拖入精模图",
      limit: 1,
      multiple: false,
      optionalLabel: "必填 · 1张",
      title: "精模图",
    },
  );
  assert.deepEqual(
    referenceCapability({ featureMode: "emptyRoom", model, policy: { maxCount: 4 } }),
    {
      ariaLabel: "添加空房图",
      dropLabel: "添加或拖入空房图",
      limit: 1,
      multiple: false,
      optionalLabel: "必填 · 1张",
      title: "空房图",
    },
  );
});

test("空房设计的单图提示区分缺图、已满足和上传过多", () => {
  assert.equal(singleReferenceValidation("emptyRoom", 0), "请添加 1 张空房图");
  assert.equal(singleReferenceValidation("emptyRoom", 1), null);
  assert.equal(singleReferenceValidation("emptyRoom", 2), "已添加 2 张图，请只保留 1 张空房图");
});

test("自由生图按首张参考图可信宽高选择最近合法比例", () => {
  const wideJpeg = Buffer.from([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x02,
    0xff, 0xc0, 0x00, 0x0b, 0x08,
    0x04, 0x38,
    0x07, 0x80,
    0x01, 0x01, 0x11, 0x00,
    0xff, 0xd9,
  ]);
  const squarePng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z7JkAAAAASUVORK5CYII=",
    "base64",
  );
  const generation = createGenerationRequest(
    {
      modelKey: "gptImage2",
      outputFormat: "png",
      prompt: "保持首张参考图构图，生成现代住宅客厅",
      ratio: "1:1",
      referenceImages: [
        {
          dataUrl: `data:image/jpeg;base64,${wideJpeg.toString("base64")}`,
          name: "wide-reference.jpg",
          size: wideJpeg.length,
          type: "image/jpeg",
        },
        {
          dataUrl: `data:image/png;base64,${squarePng.toString("base64")}`,
          name: "square-reference.png",
          size: squarePng.length,
          type: "image/png",
        },
      ],
      resolution: "2K",
    },
    { preferSourceAspect: true },
  );

  assert.equal(generation.preview.ratio, "16:9");
  assert.equal(generation.request.size, "2048x1152");
  assert.equal(generation.preview.referenceImageCount, 2);
  assert.equal(generation.preview.sizeMode, "source-nearest");
});

test("OneAPI 模型统一适配合法比例并拒绝缺失原图尺寸", () => {
  const gptGeneration = createGenerationRequest(
    {
      modelKey: "gptImage2",
      outputFormat: "png",
      prompt: "保持白模构图，只映射材质与灯光",
      ratio: "4:3",
      resolution: "2K",
    },
    {
      preferSourceAspect: true,
      sourceDimensions: { height: 900, width: 1600 },
    },
  );
  assert.equal(gptGeneration.preview.ratio, "16:9");
  assert.equal(gptGeneration.request.size, "2048x1152");

  assert.throws(
    () =>
      createGenerationRequest(
        {
          modelKey: "banana2",
          outputFormat: "png",
          prompt: "保持白模构图，只映射材质与灯光",
          ratio: "4:3",
          resolution: "2K",
        },
        { preferSourceAspect: true },
      ),
    /无法读取参考图画幅比例/,
  );
});

test("Banana 2 使用公司文档的 512 到 4K 极端画幅矩阵", () => {
  const generation = createGenerationRequest({
    modelKey: "banana2",
    outputFormat: "jpeg",
    prompt: "横向超宽室内空间概念图",
    ratio: "8:1",
    resolution: "512",
  });
  assert.equal(generation.request.model, "gemini-3.1-flash-image-preview");
  assert.equal(generation.request.size, "1536x192");
  assert.equal(generation.request.output_format, "jpeg");
  assert.deepEqual(Object.keys(MODEL_CONFIGS.banana2.sizes["1:1"]), [
    "512",
    "1K",
    "2K",
    "4K",
  ]);
});

test("GPT Image 2 保留质量参数与 WebP", () => {
  const generation = createGenerationRequest({
    modelKey: "gptImage2",
    outputFormat: "webp",
    prompt: "现代简约客厅，柔和自然光",
    quality: "high",
    ratio: "16:9",
    resolution: "4K",
  });
  assert.equal(generation.request.size, "3840x2160");
  assert.equal(generation.request.quality, "high");
  assert.equal(generation.request.output_format, "webp");
});

test("GPT Image 2 未指定质量时默认使用中等质量", () => {
  const generation = createGenerationRequest({
    modelKey: "gptImage2",
    outputFormat: "png",
    prompt: "现代简约客厅，柔和自然光",
    ratio: "4:3",
    resolution: "2K",
  });

  assert.equal(MODEL_CONFIGS.gptImage2.defaultQuality, "medium");
  assert.equal(generation.request.quality, "medium");
  assert.equal(generation.preview.quality, "medium");
});

test("GPT Image 2.5 双模型按公司模板使用九种比例和新增质量档", () => {
  for (const key of ["gptImage25Sunburst", "gptImage25Flare"]) {
    const model = MODEL_CONFIGS[key];
    assert.equal(Object.keys(model.sizes).length, 9);
    assert.equal(model.sizes["2:1"], undefined);
    assert.deepEqual(model.qualityOptions, ["low", "medium", "high", "xhigh", "max"]);
    const generation = createGenerationRequest({
      modelKey: key,
      outputFormat: "webp",
      prompt: "现代简约客厅，柔和自然光",
      quality: "max",
      ratio: "16:9",
      resolution: "4K",
    });
    assert.equal(generation.request.model, model.id);
    assert.equal(generation.request.size, "3840x2160");
    assert.equal(generation.request.quality, "max");
    assert.equal(generation.request.output_format, "webp");
    assert.throws(() => createGenerationRequest({
      featureMode: "panoramaEnhancement",
      modelKey: key,
      outputFormat: "png",
      prompt: "保持全景空间结构",
      ratio: "16:9",
      resolution: "1K",
    }), /不支持全景图所需的 2:1 画幅/);
  }
});

test("GPT Image 2.6 Sunburst 仅在全景图美化新增固定 2:1 档", () => {
  const model = publicModelCatalog().find((entry) => entry.key === "gptImage26Sunburst");
  const featureMode = "panoramaEnhancement";
  const options = { featureMode, model, currentRatio: "4:3", currentResolution: "4K", preserveResolution: true };
  const controls = sizeControlState({ ...options, ratioMode: "manual" });
  assert.equal(model.sizes["2:1"], undefined);
  assert.equal(controls.ratio, "2:1");
  assert.equal(controls.ratioDisabled, true);
  assert.deepEqual(controls.ratioOptions, [{ label: "2:1", value: "2:1" }]);
  assert.equal(sizeControlState({ ...options, ratioMode: "auto" }).ratio, "2:1");
  const input = { featureMode, modelKey: model.key, prompt: "保持全景空间结构", ratio: "2:1", resolution: "4K", outputFormat: "png" };
  for (const [resolution, size] of [["1K", "1536x768"], ["2K", "2880x1440"], ["4K", "3840x1920"]]) {
    assert.equal(sizeSummary({ featureMode, model, ratio: "2:1", resolution }).exactSize, size);
    const generation = createGenerationRequest({ ...input, resolution }, {
      preferSourceAspect: true,
      sourceDimensions: { width: 2880, height: 1440 },
    });
    assert.equal(generation.request.model, "gpt-image-2.6-sunburst");
    assert.equal(generation.request.size, size);
  }
  assert.throws(() => createGenerationRequest({ ...input, ratio: "16:9" }), /不支持这个画幅比例/);
  assert.throws(() => createGenerationRequest({ ...input, featureMode: "free" }), /不支持这个画幅比例/);
  assert.throws(() => createGenerationRequest({ ...input, modelKey: "gptImage26Flare" }), /不支持全景图所需的 2:1/);
});

test("GPT Image 2/2.5 所有公开档位和实际请求都满足接口尺寸边界", () => {
  const models = publicModelCatalog().filter(({ key }) => key.startsWith("gptImage"));
  assert.equal(models.length, 5);
  for (const model of models) {
    for (const [ratio, resolutions] of Object.entries(model.sizes)) {
      const [ratioWidth, ratioHeight] = ratio.split(":").map(Number);
      for (const [resolution, size] of Object.entries(resolutions)) {
        const label = `${model.key} ${ratio} ${resolution}: ${size}`;
        const [width, height] = size.split("x").map(Number);
        assert.equal(width % 16, 0, label);
        assert.equal(height % 16, 0, label);
        assert.ok(Math.max(width, height) <= 3840, label);
        assert.ok(width * height >= 655360 && width * height <= 8294400, label);
        assert.ok(Math.max(width, height) / Math.min(width, height) <= 3, label);
        assert.equal(width * ratioHeight, height * ratioWidth, label);
        const generation = createGenerationRequest({
          modelKey: model.key, outputFormat: "png", prompt: "保持空间比例并映射真实材质",
          ratio, resolution,
        });
        assert.equal(generation.request.size, size, label);
        assert.equal(generation.preview.size, size, label);
        assert.equal(sizeSummary({
          model, ratio, ratioMode: "manual", resolution,
        }).exactSize, size, label);
      }
    }
  }
});

test("GPT 的 1K 16:9 原图适配、浏览器摘要和请求都使用 1536x864", () => {
  const sourceImage = { height: 710, width: 1314 };
  for (const model of publicModelCatalog().filter(({ key }) => key.startsWith("gptImage"))) {
    const generation = createGenerationRequest({
      modelKey: model.key, outputFormat: "png", prompt: "保持精模构图并提高真实感",
      ratio: "1:1", resolution: "1K",
    }, { preferSourceAspect: true, sourceDimensions: sourceImage });
    assert.equal(generation.preview.ratio, "16:9");
    assert.equal(generation.preview.resolution, "1K");
    assert.equal(generation.request.size, "1536x864");
    assert.equal(generation.preview.size, "1536x864");
    assert.equal(sizeSummary({
      model, ratio: generation.preview.ratio, ratioMode: "auto", resolution: "1K", sourceImage,
    }).exactSize, "1.85:1 → 16:9 · 1536x864");
  }
});

test("同一 1K 16:9 仍按 Banana 2 与 Seedream 5.0 Pro 各自接口映射", () => {
  for (const [modelKey, size] of [["banana2", "1376x768"], ["seedream5Pro", "1424x800"]]) {
    const generation = createGenerationRequest({
      modelKey, outputFormat: "png", prompt: "现代简约客厅，柔和自然光",
      ratio: "16:9", resolution: "1K",
    });
    assert.equal(generation.request.size, size);
    assert.equal(generation.preview.size, size);
  }
});

test("多张参考图转换为公司接口的 images[].image_url", () => {
  const pngDataUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z7JkAAAAASUVORK5CYII=";
  const bytes = Buffer.from(pngDataUrl.split(",")[1], "base64").length;
  const generation = createGenerationRequest({
    modelKey: "banana2",
    outputFormat: "png",
    prompt: "保持参考图布局，改为现代简约风格",
    ratio: "4:3",
    referenceImages: [
      {
        dataUrl: pngDataUrl,
        name: "reference-a.png",
        size: bytes,
        type: "image/png",
      },
      {
        dataUrl: pngDataUrl,
        name: "reference-b.png",
        size: bytes,
        type: "image/png",
      },
    ],
    resolution: "2K",
  });

  assert.deepEqual(
    generation.request.images.map((image) => image.image_url),
    [pngDataUrl, pngDataUrl],
  );
  assert.equal(generation.preview.referenceImageCount, 2);
  assert.deepEqual(
    generation.preview.referenceImages.map((image) => image.fileName),
    ["reference-a.png", "reference-b.png"],
  );
});

test("Flux2 Klein 走 ComfyUI、允许空补充要求并按原图比例输出 1K/2K", () => {
  const pngDataUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z7JkAAAAASUVORK5CYII=";
  const bytes = Buffer.from(pngDataUrl.split(",")[1], "base64").length;
  const generation = createGenerationRequest({
    modelKey: "aiTextureEnhancement",
    outputFormat: "png",
    prompt: "",
    ratio: "source",
    referenceImages: [{
      dataUrl: pngDataUrl,
      name: "source.png",
      size: bytes,
      type: "image/png",
    }],
    resolution: "1K",
  }, { sourceDimensions: { height: 900, width: 1600 } });

  assert.equal(generation.provider, "comfyui");
  assert.equal(generation.request.model, "comfyui:ai-texture-enhancement");
  assert.equal(MODEL_CONFIGS.aiTextureEnhancement.label, "Flux2 Klein");
  assert.equal(generation.request.images[0].fileName, "source.png");
  assert.equal(generation.preview.resolution, "1K");
  assert.equal(generation.preview.size, "1360x768");
  assert.equal(generation.preview.sizeMode, "source-tier");
  assert.equal(generation.request.width, 1360);
  assert.equal(generation.request.height, 768);
  assert.equal("workflow_profile" in generation.request, false);
  assert.equal("workflowProfileLabel" in generation.preview, false);

  const defaults = createGenerationRequest({
    modelKey: "aiTextureEnhancement",
    outputFormat: "png",
    prompt: "",
    ratio: "source",
    referenceImages: [{
      dataUrl: pngDataUrl,
      name: "source.png",
      size: bytes,
      type: "image/png",
    }],
    resolution: "2K",
    workflowProfile: "fast",
  }, { sourceDimensions: { height: 900, width: 1600 } });
  assert.equal("workflow_profile" in defaults.request, false);
  assert.equal(defaults.request.size, "2720x1536");
  assert.equal("workflowProfileLabel" in defaults.preview, false);

  const longPrompt = "完整正向提示词".repeat(1200);
  const longPromptGeneration = createGenerationRequest({
    modelKey: "aiTextureEnhancement",
    outputFormat: "png",
    prompt: longPrompt,
    ratio: "source",
    referenceImages: [{
      dataUrl: pngDataUrl,
      name: "source.png",
      size: bytes,
      type: "image/png",
    }],
    resolution: "2K",
  }, { sourceDimensions: { height: 900, width: 1600 } });
  assert.ok(longPrompt.length > 8000);
  assert.equal(longPromptGeneration.request.prompt, longPrompt);
});

test("Flux2 Klein 4K/6K 固定先做 2K 推理再在同一工作流接KS直入超分", () => {
  const pngDataUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z7JkAAAAASUVORK5CYII=";
  const input = {
    modelKey: "aiTextureEnhancement",
    outputFormat: "png",
    prompt: "保持空间结构",
    ratio: "source",
    referenceImages: [{
      dataUrl: pngDataUrl,
      name: "source.png",
      size: Buffer.from(pngDataUrl.split(",")[1], "base64").length,
      type: "image/png",
    }],
  };
  const fourK = createGenerationRequest(
    { ...input, resolution: "4K" },
    { sourceDimensions: { height: 900, width: 1600 } },
  );
  const sixK = createGenerationRequest(
    { ...input, resolution: "6K" },
    { sourceDimensions: { height: 900, width: 1600 } },
  );

  assert.equal(fourK.request.width, 2720);
  assert.equal(fourK.request.height, 1536);
  assert.equal(fourK.request.upscale_width, 4096);
  assert.equal(fourK.request.upscale_height, 2314);
  assert.equal(fourK.request.upscale_resolution, "4K");
  assert.equal(fourK.request.upscale_workflow_key, "ks_seedvr2_2x_direct");
  assert.equal(fourK.request.upscale_workflow_version, "2026-10-27.1");
  assert.equal(fourK.request.upscale_source_width, 2720);
  assert.equal(fourK.request.upscale_source_height, 1536);
  assert.equal(fourK.preview.inferenceResolution, "2K");
  assert.equal(fourK.preview.inferenceSize, "2720x1536");
  assert.equal(fourK.preview.size, "4096x2314");
  assert.equal(fourK.preview.sizeMode, "source-tier-upscale");
  assert.equal(sixK.request.width, 2720);
  assert.equal(sixK.request.height, 1536);
  assert.equal(sixK.request.upscale_width, 6144);
  assert.equal(sixK.request.upscale_height, 3470);
});

test("Flux2 Klein 分辨率按约 1MP/4MP 像素面积计算并对齐 16 像素网格", () => {
  assert.deepEqual(
    fitSourceDimensionsToPixelArea({ height: 1600, width: 900 }, 1024 ** 2),
    { height: 1360, width: 768 },
  );
  assert.deepEqual(
    fitSourceDimensionsToPixelArea({ height: 1000, width: 1500 }, 2048 ** 2),
    { height: 1664, width: 2496 },
  );
  assert.deepEqual(
    fitSourceDimensionsToPixelArea({ height: 1000, width: 2000 }, 2048 ** 2),
    { height: 1440, width: 2880 },
  );
});

test("Flux2 Klein 拒绝缺图和多图", () => {
  const pngDataUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z7JkAAAAASUVORK5CYII=";
  const image = {
    dataUrl: pngDataUrl,
    name: "source.png",
    size: Buffer.from(pngDataUrl.split(",")[1], "base64").length,
    type: "image/png",
  };
  const base = {
    modelKey: "aiTextureEnhancement",
    outputFormat: "png",
    prompt: "",
    ratio: "source",
    resolution: "2K",
  };

  assert.throws(
    () => createGenerationRequest({ ...base, referenceImages: [] }),
    /需要且只允许 1 张参考图/,
  );
  assert.throws(
    () => createGenerationRequest({ ...base, referenceImages: [image, image] }),
    /需要且只允许 1 张参考图/,
  );
});

test("Flux2 Klein 前端能力锁定原图比例并开放原生 1K/2K 与同图超分 4K/6K", () => {
  const model = publicModelCatalog().find(
    (entry) => entry.key === "aiTextureEnhancement",
  );
  const reference = referenceCapability({
    featureMode: "free",
    model,
    policy: { maxCount: 4 },
  });
  const controls = sizeControlState({
    currentRatio: "4:3",
    currentResolution: "2K",
    model,
    preserveResolution: false,
    ratioMode: "manual",
    sourceImage: { height: 900, width: 1600 },
  });
  const summary = sizeSummary({
    model,
    ratio: controls.ratio,
    ratioMode: "auto",
    resolution: controls.resolution,
    sourceImage: { height: 900, width: 1600 },
  });

  assert.equal(reference.limit, 1);
  assert.equal(reference.multiple, false);
  assert.equal(reference.optionalLabel, "必填 · 1张");
  assert.equal(controls.ratio, "source");
  assert.equal(controls.ratioDisabled, true);
  assert.equal(controls.resolution, "2K");
  assert.equal(controls.resolutionDisabled, false);
  assert.deepEqual(controls.resolutionOptions, [
    { label: "1K", value: "1K" },
    { label: "2K", value: "2K" },
    { label: "4K · 2K→KS直入 · 7B", value: "4K" },
    { label: "6K · 2K→KS直入 · 7B", value: "6K" },
  ]);
  assert.equal("workflowProfiles" in model, false);
  assert.equal("defaultWorkflowProfile" in model, false);
  assert.equal(summary.exactSize, "2720 × 1536");

  const upscaleSummary = sizeSummary({
    model,
    ratio: controls.ratio,
    ratioMode: "auto",
    resolution: "6K",
    sourceImage: { height: 900, width: 1600 },
  });
  assert.equal(upscaleSummary.exactSize, "6144 × 3470");
});

test("Seedream 5.0 不暴露 1K，并保持横竖比例一致", () => {
  assert.deepEqual(Object.keys(MODEL_CONFIGS.seedream5.sizes["1:1"]), [
    "2K",
    "3K",
    "4K",
  ]);
  assert.equal(MODEL_CONFIGS.seedream5.sizes["3:2"]["4K"], "4992x3328");
  assert.equal(MODEL_CONFIGS.seedream5.sizes["2:3"]["4K"], "3328x4992");
});

test("Seedream 5.0 支持 2:1 画幅并按原图自动命中", () => {
  assert.deepEqual(MODEL_CONFIGS.seedream5.sizes["2:1"], {
    "2K": "2880x1440",
    "3K": "4352x2176",
    "4K": "5760x2880",
  });

  const generation = createGenerationRequest(
    {
      modelKey: "seedream5",
      outputFormat: "png",
      prompt: "保持室内效果图构图并提升真实感",
      ratio: "16:9",
      resolution: "2K",
    },
    {
      preferSourceAspect: true,
      sourceDimensions: { height: 1000, width: 2000 },
    },
  );

  assert.equal(generation.preview.ratio, "2:1");
  assert.equal(generation.preview.size, "2880x1440");
  assert.equal(generation.request.size, "2880x1440");
});

test("Seedream 5.0 Pro 使用独立 ID 与 1K/2K 像素合同", () => {
  assert.equal(MODEL_CONFIGS.seedream5Pro.id, "doubao-seedream-5.0-pro");
  assert.deepEqual(Object.keys(MODEL_CONFIGS.seedream5Pro.sizes["1:1"]), [
    "1K",
    "2K",
  ]);
  assert.deepEqual(MODEL_CONFIGS.seedream5Pro.sizes["2:1"], {
    "1K": "1440x720",
    "2K": "2880x1440",
  });

  for (const sizes of Object.values(MODEL_CONFIGS.seedream5Pro.sizes)) {
    for (const size of Object.values(sizes)) {
      const [width, height] = size.split("x").map(Number);
      assert.ok(width * height >= 921_600);
      assert.ok(width * height <= 4_624_220);
    }
  }

  const generation = createGenerationRequest(
    {
      modelKey: "seedream5Pro",
      outputFormat: "png",
      prompt: "保持室内效果图构图并提升真实感",
      ratio: "4:3",
      resolution: "1K",
    },
    {
      preferSourceAspect: true,
      sourceDimensions: { height: 1000, width: 2000 },
    },
  );

  assert.equal(generation.preview.model, "doubao-seedream-5.0-pro");
  assert.equal(generation.preview.ratio, "2:1");
  assert.equal(generation.preview.size, "1440x720");
  assert.equal(generation.request.model, "doubao-seedream-5.0-pro");
  assert.equal(generation.request.size, "1440x720");
});

test("Seedream 5.0 Pro 仅在全景图美化开放 3040x1520 并显示实际请求规格", () => {
  const model = publicModelCatalog().find((entry) => entry.key === "seedream5Pro");
  const controls = sizeControlState({
    currentRatio: "2:1",
    currentResolution: "2K",
    featureMode: "panoramaEnhancement",
    model,
    preserveResolution: false,
    ratioMode: "auto",
    sourceImage: { height: 1000, width: 2000 },
  });
  assert.deepEqual(controls.resolutionOptions, [
    { label: "1440×720", value: "1K" },
    { label: "2880×1440", value: "2K" },
    { label: "3040×1520", value: "4K" },
  ]);
  assert.equal(sizeSummary({
    featureMode: "panoramaEnhancement",
    model,
    ratio: "2:1",
    ratioMode: "auto",
    resolution: "4K",
    sourceImage: { height: 1000, width: 2000 },
  }).exactSize, "2:1 → 2:1 · 3040x1520");

  const generation = createGenerationRequest({
    featureMode: "panoramaEnhancement",
    modelKey: "seedream5Pro",
    outputFormat: "png",
    prompt: "保持全景构图并提升真实感",
    ratio: "2:1",
    resolution: "4K",
  });
  assert.equal(generation.preview.size, "3040x1520");
  assert.equal(generation.request.size, "3040x1520");

  assert.throws(
    () => createGenerationRequest({
      featureMode: "effectEnhancement",
      modelKey: "seedream5Pro",
      outputFormat: "png",
      prompt: "保持效果图构图并提升真实感",
      ratio: "2:1",
      resolution: "4K",
    }),
    /不支持这个分辨率档位/,
  );
});

test("Banana 2 与 GPT Image 2 的 2:1 尺寸按各自接口映射", () => {
  assert.deepEqual(MODEL_CONFIGS.banana2.sizes["2:1"], {
    "512": "720x360",
    "1K": "1440x720",
    "2K": "2880x1440",
    "4K": "5760x2880",
  });
  assert.deepEqual(MODEL_CONFIGS.gptImage2.sizes["2:1"], {
    "1K": "1536x768",
    "2K": "2048x1024",
    "4K": "3840x1920",
  });
});

test("拒绝模型不支持的参数组合", () => {
  assert.throws(
    () =>
      createGenerationRequest({
        modelKey: "seedream5",
        outputFormat: "webp",
        prompt: "现代简约客厅，柔和自然光",
        ratio: "1:1",
        resolution: "1K",
      }),
    /不支持这个分辨率档位/,
  );
});

test("拒绝空提示词与未知模型", () => {
  assert.throws(
    () =>
      createGenerationRequest({
        modelKey: "banana2",
        outputFormat: "png",
        prompt: " ",
        ratio: "1:1",
        resolution: "1K",
      }),
    /提示词长度/,
  );
  assert.throws(
    () =>
      createGenerationRequest({
        modelKey: "unknown",
        outputFormat: "png",
        prompt: "有效提示词",
        ratio: "1:1",
        resolution: "1K",
      }),
    /不支持的模型/,
  );
});
