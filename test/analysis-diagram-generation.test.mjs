/**
 * [INPUT]: 依赖共享分析图预设、生成任务 API、模型请求编排、飞书既有字段投影及 node:test/assert
 * [OUTPUT]: 验证单张真实尺寸底图、风格和命名色板准入、旧任务默认风格、提示词/逐图回执/归档一致
 * [POS]: test 的分析图生成链路回归测试，使用内存模型与飞书替身
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import { ANALYSIS_DIAGRAM_MODE, ANALYSIS_DIAGRAM_PALETTES, findAnalysisDiagramPalette } from "../public/analysis-diagram-presets.js";
import {
  ANALYSIS_DIAGRAM_PRESET_CATALOG_VERSION,
  composeAnalysisDiagramPrompt,
  resolveAnalysisDiagramSelection,
} from "../public/analysis-diagram-prompt.js";
import { createAnalysisDiagramRequest } from "../src/analysis-diagram.mjs";
import { createGenerationJobApiHandler, supportedGenerationFeatureCapabilities, supportedGenerationFeatureModes } from "../src/generation-job-api.mjs";
import { createGenerationJobRegistry } from "../src/generation-jobs.mjs";
import { createGenerationService } from "../src/generation-service.mjs";
import { buildRecordFields } from "../src/lark-sync.mjs";
import { publicModelCatalog } from "../src/model-config.mjs";

const source = {
  dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z7JkAAAAASUVORK5CYII=",
  name: "户型图.png",
  type: "image/png",
};
const input = {
  analysisType: "functional-zoning",
  analysisPaletteId: "jingsai",
  modelKey: "gptImage2",
  outputFormat: "png",
  ratio: "4:3",
  resolution: "1K",
  referenceImages: [source],
};

function requestBody(input, featureMode = ANALYSIS_DIAGRAM_MODE) {
  const { modelKey, ...sharedInput } = input;
  return { featureMode, jobId: "generation-analysis-diagram-test", sharedInput,
    items: [{ input: { modelKey }, key: modelKey, label: modelKey }] };
}

async function post(handler, body) {
  const response = {};
  assert.equal(await handler({ method: "POST", body }, response, "/api/generation-jobs"), true);
  return response;
}

function handlerOptions() {
  return {
    readJson: async request => request.body,
    sendJson(response, status, body) { Object.assign(response, { status, ...body }); },
  };
}

test("分析图在模型和飞书请求前检查底图、类型、风格、色板和功能身份", async () => {
  const handler = createGenerationJobApiHandler({
    ...handlerOptions(),
    generationJobs: { enqueue() { assert.fail("非法任务不能入队"); } },
    verifySyncContract() { assert.fail("非法任务不能访问归档服务"); },
  });
  const invalid = [
    [{ analysisType: "unknown" }, /有效的分析图类型/],
    [{ analysisPaletteId: "#FA8072" }, /有效的分析图色板/],
    [{ analysisPaletteId: "numbered-71" }, /有效的分析图色板/],
    [{ analysisStyleId: "unknown" }, /有效的表现风格/],
    [{ analysisStyleId: "" }, /有效的表现风格/],
    [{ referenceImages: [] }, /只允许 1 张/],
    [{ referenceImages: [source, source] }, /只允许 1 张/],
    [{ referenceImages: [{ ...source, dataUrl: "data:image/png;base64,YQ==" }] }, /真实尺寸/],
    [{ prompt: "长".repeat(8001) }, /不能超过/],
    [{ modelKey: "text-model" }, /模型/],
  ];
  for (const [override, error] of invalid) {
    const response = await post(handler, requestBody({ ...input, ...override }));
    assert.equal(response.status, 400);
    assert.match(response.error, error);
  }
  const wrongMode = await post(handler, requestBody(input, "free"));
  assert.equal(wrongMode.status, 400);
  assert.match(wrongMode.error, /仅适用于分析图/);
  const styleOnFreeMode = await post(handler, requestBody({
    ...input, analysisType: undefined, analysisPaletteId: undefined, analysisStyleId: "watercolor",
  }, "free"));
  assert.equal(styleOnFreeMode.status, 400);
  assert.match(styleOnFreeMode.error, /仅适用于分析图/);
});

test("普通图生图目录保留旧任务默认风格，马卡龙五色与文字辅助色同时送模", () => {
  const palette = findAnalysisDiagramPalette("makalong");
  assert.ok(supportedGenerationFeatureModes().includes(ANALYSIS_DIAGRAM_MODE));
  assert.equal(supportedGenerationFeatureCapabilities().analysisDiagram.presetCatalogVersion, ANALYSIS_DIAGRAM_PRESET_CATALOG_VERSION);
  for (const model of publicModelCatalog()) {
    const generation = createAnalysisDiagramRequest({ ...input,
      modelKey: model.key, outputFormat: model.defaultFormat, ratio: model.defaultRatio, resolution: model.defaultResolution,
      analysisType: "circulation", analysisPaletteId: palette.id });
    assert.equal(generation.request.images.length, 1);
    for (const color of [...palette.colors, palette.roles.text]) assert.ok(generation.request.prompt.includes(color));
    assert.match(generation.request.prompt, /室内动线.*色板/);
    assert.match(generation.request.prompt, /主路径用实线箭头，次路径用虚线箭头/);
    assert.equal(generation.preview.analysisStyleId, "flat-vector");
    assert.equal(generation.preview.analysisStyleLabel, "扁平矢量");
    assert.deepEqual(generation.preview.analysisColors, palette.colors);
  }
  const upscaled = createAnalysisDiagramRequest({ ...input, modelKey: "aiTextureEnhancement", resolution: "4K" });
  assert.equal(upscaled.request.upscale_resolution, "4K");
  assert.match(upscaled.request.negative_prompt, /arrows crossing walls/);
  assert.doesNotMatch(upscaled.request.negative_prompt, /alter material colors/);
  const custom = createAnalysisDiagramRequest({ ...input, modelKey: "aiTextureEnhancement", resolution: "1K",
    negativePrompt: "no backdrop textures" });
  assert.equal(custom.request.negative_prompt, "no backdrop textures");
});

test("12 套命名预设均可送模，表现风格与预览编译一致", () => {
  assert.equal(ANALYSIS_DIAGRAM_PALETTES.length, 12);
  assert.equal(new Set(ANALYSIS_DIAGRAM_PALETTES.map(palette => palette.id)).size, 12);
  for (const palette of ANALYSIS_DIAGRAM_PALETTES) {
    const settings = { ...input, analysisType: "exploded-axonometric", analysisStyleId: "watercolor", analysisPaletteId: palette.id,
      prompt: "保留已知的楼板和结构关系" };
    const selection = resolveAnalysisDiagramSelection(settings);
    const generation = createAnalysisDiagramRequest(settings);
    const targetColors = new Set(generation.request.prompt.match(/#[\dA-F]{6}/g));
    assert.equal(palette.colors.length, 5);
    assert.deepEqual(targetColors, new Set([...palette.colors, ...Object.values(palette.roles)]));
    assert.equal(generation.request.prompt, composeAnalysisDiagramPrompt(selection, settings.prompt));
    assert.match(generation.request.prompt, /爆炸分析图.*水彩/);
    assert.ok(generation.request.prompt.includes(selection.style.prompt));
    assert.deepEqual(generation.preview.analysisColors, palette.colors);
  }
});

test("真实任务编排保存分析类型、表现风格与命名色板快照，复用飞书既有字段", async () => {
  const palette = findAnalysisDiagramPalette("jingsai");
  const jobs = createGenerationJobRegistry();
  const requests = [];
  const archives = [];
  const service = createGenerationService({
    imageClientForModel(model) {
      assert.equal(model, input.modelKey);
      return { async generateImage(request) {
        requests.push(request);
        return { images: [{ url: source.dataUrl }], outputFormat: "png" };
      } };
    },
    scheduleGenerationSync(archive) {
      archives.push(archive);
      return { generationId: "analysis-archive", status: "pending" };
    },
  });
  const handler = createGenerationJobApiHandler({ ...handlerOptions(), generationJobs: jobs, generationService: service });
  const supplemental = "保留玄关的功能标注";
  const body = requestBody({ ...input, analysisPaletteId: palette.id, analysisStyleId: "collage", prompt: supplemental });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await post(handler, body);
    assert.equal(response.status, 202);
  }
  for (let turn = 0; turn < 50 && jobs.hasActiveJobs(); turn += 1) await new Promise(setImmediate);
  const job = jobs.get(body.jobId);
  assert.equal(job.status, "success");
  assert.equal(job.featureMode, ANALYSIS_DIAGRAM_MODE);
  assert.equal(requests.length, 1);
  assert.equal(archives.length, 1);
  assert.equal(requests[0].images[0].image_url, source.dataUrl);
  assert.match(requests[0].prompt, /功能分区.*拼贴风/);
  assert.ok(requests[0].prompt.includes(`主分析图层 ${palette.roles.primary}，重点 ${palette.roles.accent}`));
  assert.ok(requests[0].prompt.endsWith(supplemental));
  const result = job.result.outcomes[0].value;
  assert.equal(result.request.analysisPaletteId, palette.id);
  assert.equal(result.request.analysisStyleId, "collage");
  assert.equal(result.request.analysisStyleLabel, "拼贴风");
  assert.deepEqual(result.request.analysisColors, palette.colors);
  const archive = archives[0];
  assert.equal(result.finalPrompt, requests[0].prompt);
  assert.equal(archive.finalPrompt, requests[0].prompt);
  assert.equal(archive.sourcePrompt, supplemental);
  assert.equal(archive.workflow.feature, "analysis-diagram");
  assert.deepEqual(archive.workflow.analysisRoles, palette.roles);
  const fields = buildRecordFields({ ...archive, actualSize: "1024x768" });
  assert.equal(fields["标题"], `分析图 · 功能分区 · ${palette.label}`);
  assert.equal(fields["功能"], undefined);
  assert.equal(fields["风格选择"], "拼贴风");
  const { workflow } = JSON.parse(fields["生成参数"]);
  assert.equal(workflow.analysisStyleId, "collage");
  assert.deepEqual(workflow.analysisColors, palette.colors);
  assert.equal(buildRecordFields({ ...archive, actualSize: "1024x768", featureOptions: ["自由生图", "分析图"] })["功能"], "分析图");
});
