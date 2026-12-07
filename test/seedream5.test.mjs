/**
 * [INPUT]: 依赖 node:test/assert、模型目录与请求构造、浏览器尺寸控件解释器
 * [OUTPUT]: 验证 Seedream 5.0 与 5.0 Pro 独立尺寸、原图画幅、全景模式和送模请求
 * [POS]: test 的 Seedream 5.0 参数回归，不访问模型网关
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import { sizeControlState, sizeSummary } from "../public/model-capabilities.js";
import { MODEL_CONFIGS, createGenerationRequest, publicModelCatalog } from "../src/model-config.mjs";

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
