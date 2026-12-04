/**
 * [INPUT]: 依赖 node:test、sharp、真实任务准入与设计编排、可注入的 Agent/生图/归档边界
 * [OUTPUT]: 校验空房标注图序、多种形状、用途与要求、改动隔离缓存、原图归档、旋转后几何和错误准入
 * [POS]: test 的空房画板服务端合同测试，全部生成调用使用替身
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { emptyRoomAnnotationColor, EMPTY_ROOM_ANNOTATION_STYLE } from "../public/empty-room-annotation.js";
import { appendEmptyRoomAnnotationInstructions, emptyRoomAnnotationAgentInstructions,
  normalizeEmptyRoomAnnotations, prepareEmptyRoomAnnotationGuide } from "../src/empty-room-annotations.mjs";
import { createGenerationJobApiHandler, supportedGenerationFeatureCapabilities } from "../src/generation-job-api.mjs";
import { decodeImageDataUrl, DEFAULT_MAX_IMAGE_BASE64_BYTES } from "../src/image-artifact.mjs";
import { syncGenerationToLark, workbenchArchiveScope } from "../src/lark-sync.mjs";
import { buildPromptGenerationRequest } from "../src/oneapi-client.mjs";
import { normalizeReferenceImages } from "../src/reference-image.mjs";
import { createAsyncTtlCache } from "../src/runtime-cache.mjs";
import { executeWhiteModelWorkflow } from "../src/white-model-workflow.mjs";

const mark = {
  kind: "rectangle",
  points: [{ x: 0.25, y: 0.2 }, { x: 0.8, y: 0.8 }],
  label: "此处靠墙摆放矮柜",
};

async function referenceImage({ orientation, background = "#444444" } = {}) {
  const image = sharp({ create: { width: 96, height: 64, channels: 3, background } });
  if (orientation) image.withMetadata({ orientation });
  const source = await image.jpeg().toBuffer();
  return { name: "room.jpg", type: "image/jpeg", size: source.length,
    dataUrl: `data:image/jpeg;base64,${source.toString("base64")}` };
}

test("有标注的智能默认正确发送双图，说明改动单独刷新缓存，Flux 仍只接收干净底图", async () => {
  const source = await referenceImage();
  const style = await referenceImage({ background: "#eeeeee" });
  const input = {
    featureMode: "emptyRoom", modelKey: "gptImage2", outputFormat: "png", prompt: "自然光照明", promptAgentModelKey: "gemini3pro",
    renderMode: "smart-default", roomType: "客厅", ratio: "4:3", ratioMode: "manual", resolution: "1K",
    referenceImages: [source], emptyRoomAnnotations: [mark],
  };
  const prompts = [];
  const generated = [];
  const archives = [];
  const services = {
    availableModels: [{ id: "gemini-3.1-pro-preview" }],
    client: {
      async generatePrompt(request) {
        buildPromptGenerationRequest(request);
        prompts.push(request);
        return { text: '{"scene_preservation":"位置参考窗侧墙面"}' };
      },
      async generateImage(request) {
        generated.push(request);
        return { images: [{ url: source.dataUrl }] };
      },
    },
    loadAgent: async code => ({ code, name: code, systemPrompt: "Agent 原文", version: 2 }),
    promptResultCache: createAsyncTtlCache({ ttlMs: 60_000 }),
    scheduleSync(value) { archives.push(value); },
  };
  const result = await executeWhiteModelWorkflow(input, services);
  assert.deepEqual(result.emptyRoomAnnotations, [mark]);
  assert.equal(result.request.emptyRoomAnnotationGuide.usedForImageGeneration, true);
  assert.equal(result.request.emptyRoomAnnotationGuide.version, 2);
  assert.equal(result.promptAgent.inputImageCount, 2);
  const [original, guide] = prompts[0].imageUrls;
  assert.equal(original, source.dataUrl);
  assert.notEqual(guide, original);
  assert.deepEqual(generated[0].images.map(image => image.image_url), [original, guide]);
  assert.deepEqual(archives[0].referenceImages.map(image => image.imageUrl), [original, guide]);
  assert.equal(prompts[0].systemPrompt, "Agent 原文");
  assert.match(prompts[0].userPrompt, /^user_requirements:\n自然光照明/);
  const final = JSON.parse(result.finalPrompt);
  assert.equal(Object.keys(final)[0], "user_requirements");
  assert.equal(final.scene_preservation, "位置参考窗侧墙面");
  assert.match(final.layout_annotation_requirements, /Omit all guide strokes/);
  assert.match(final.layout_annotation_requirements, /此处靠墙摆放矮柜/);
  assert.equal(result.finalPrompt, generated[0].prompt);
  assert.equal(result.finalPrompt, archives[0].finalPrompt);

  const named = { ...mark, name: "墙面收纳" };
  const withStyle = { ...input, styleReferenceImages: [style], emptyRoomAnnotations: [named] };
  await executeWhiteModelWorkflow(withStyle, services);
  assert.deepEqual(prompts[1].imageUrls, [guide, style.dataUrl]);
  assert.match(prompts[1].userPrompt, /Image 2 provides style only/);
  assert.deepEqual(generated[1].images.map(image => image.image_url), [original, guide]);
  assert.equal(workbenchArchiveScope(archives[1].workflow), undefined);
  const uploaded = new Map();
  let archivedFields;
  const sync = await syncGenerationToLark(archives[1], {
    baseToken: "base", tableId: "table", baseUrl: "https://example.com/base/test",
    resultFieldId: "result", referenceFieldId: "reference", styleReferenceFieldId: "style",
  }, {
    async run(_config, args, { cwd } = {}) {
      if (args[1] === "+record-batch-create") {
        const { fields, rows } = JSON.parse(args[args.indexOf("--json") + 1]);
        archivedFields = Object.fromEntries(fields.map((field, index) => [field, rows[0][index]]));
        return { record_id_list: ["test-record"] };
      }
      if (args[1] === "+record-upload-attachment") {
        const fieldId = args[args.indexOf("--field-id") + 1];
        const files = args.flatMap((arg, index) => arg === "--file" ? [args[index + 1]] : []);
        uploaded.set(fieldId, await Promise.all(files.map(file => readFile(join(cwd, file)))));
        return {};
      }
      assert.equal(args[1], "+record-upsert");
      return {};
    },
  });
  assert.equal(sync.ok, true);
  assert.deepEqual(uploaded.get("reference"), [original, guide].map(decodeImageDataUrl));
  assert.deepEqual(uploaded.get("style"), [decodeImageDataUrl(style.dataUrl)]);
  assert.deepEqual(JSON.parse(archivedFields["生成参数"]).workflow.emptyRoomAnnotations, [named]);

  const flux = await executeWhiteModelWorkflow({ ...withStyle, modelKey: "aiTextureEnhancement" }, services);
  assert.equal(flux.promptAgent.reused, true);
  assert.equal(flux.request.emptyRoomAnnotationGuide.usedForImageGeneration, false);
  assert.equal(flux.request.referenceImageCount, 1);
  assert.deepEqual(generated[2].images.map(image => image.image_url), [original]);
  assert.deepEqual(archives[2].referenceImages.map(image => image.imageUrl), [original, guide]);
  assert.match(flux.finalPrompt, /此处靠墙摆放矮柜/);

  const updated = await executeWhiteModelWorkflow({ ...withStyle, emptyRoomAnnotations: [{ ...named, label: "此处摆书桌" }] }, services);
  assert.equal(updated.request.emptyRoomAnnotationGuide.sha256, result.request.emptyRoomAnnotationGuide.sha256);
  assert.equal(updated.promptAgent.reused, false);
  assert.equal(prompts.length, 3);
});

test("导引图与已正向处理的原图对齐，保留上传原件给归档", async () => {
  const [source] = normalizeReferenceImages([await referenceImage({ orientation: 6 })]);
  const guide = await prepareEmptyRoomAnnotationGuide(source, [mark]);
  const decode = url => Buffer.from(url.split(",")[1], "base64");
  const sourceSent = await sharp(decode(guide.sourceUrl)).metadata();
  assert.deepEqual([source.width, source.height], [96, 64]);
  assert.deepEqual([sourceSent.width, sourceSent.height], [64, 96]);
  assert.deepEqual([guide.width, guide.height], [64, 96]);
  const [r, g, b] = await sharp(decode(guide.imageUrl)).extract({ left: 16, top: 48, width: 1, height: 1 }).raw().toBuffer();
  assert.ok(r > g + 50 && g > b + 20, `实际标注像素 ${r},${g},${b}`);
});

test("高熵导引图在送模前收敛体积，回执摘要匹配同一导引图", async () => {
  const pixels = { width: 1600, height: 1600, channels: 3 };
  const bytes = await sharp(randomBytes(pixels.width * pixels.height * pixels.channels), { raw: pixels }).png().toBuffer();
  const guide = await prepareEmptyRoomAnnotationGuide({ width: pixels.width, height: pixels.height,
    imageUrl: `data:image/png;base64,${bytes.toString("base64")}` }, [mark]);
  assert.ok(guide.imageUrl.split(",")[1].length <= DEFAULT_MAX_IMAGE_BASE64_BYTES);
  const guideBytes = decodeImageDataUrl(guide.imageUrl);
  assert.equal(guide.sha256, createHash("sha256").update(guideBytes).digest("hex"));
  const { width, height } = await sharp(guideBytes).metadata();
  assert.deepEqual([guide.width, guide.height], [width, height]);
});

test("多边形填充、涂色笔刷和线段各有独立视觉语义，用途与要求分开传入模型", async () => {
  const polygon = { kind: "polygon", points: [{ x: 0.1, y: 0.1 }, { x: 0.45, y: 0.1 }, { x: 0.1, y: 0.45 }],
    name: "会客区", label: "放置低背双人沙发和圆桌，留出通行空间。" };
  const freehand = { kind: "freehand", points: [{ x: 0.2, y: 0.65 }, { x: 0.4, y: 0.65 }, { x: 0.6, y: 0.65 }],
    name: "墙面材质", label: "沿涂色范围使用哑光饰面" };
  const line = { kind: "line", points: [{ x: 0.55, y: 0.85 }, { x: 0.85, y: 0.85 }], name: "隔断" };
  const legacyArrow = { ...mark, kind: "arrow" };
  const asInput = (...marks) => ({ featureMode: "emptyRoom", emptyRoomAnnotations: marks });
  const annotations = normalizeEmptyRoomAnnotations(asInput(polygon, freehand, line, legacyArrow));
  assert.deepEqual(annotations, [polygon, freehand, { ...line, label: "" }, legacyArrow]);
  assert.throws(() => normalizeEmptyRoomAnnotations(asInput({ ...polygon, points: polygon.points.slice(0, 2) })), { statusCode: 400 });
  assert.throws(() => normalizeEmptyRoomAnnotations(asInput({ ...polygon, points: polygon.points.map(point => ({ ...point, y: 0.2 })) })), { statusCode: 400 });
  assert.throws(() => normalizeEmptyRoomAnnotations(asInput({ ...line, points: polygon.points })), { statusCode: 400 });
  assert.throws(() => normalizeEmptyRoomAnnotations(asInput({ ...line, name: "名".repeat(81) })), { statusCode: 400 });
  assert.throws(() => normalizeEmptyRoomAnnotations(asInput({ ...line, label: "详".repeat(301) })), { statusCode: 400 });
  assert.equal(normalizeEmptyRoomAnnotations(asInput({ ...line, label: "详".repeat(300) }))[0].label.length, 300);

  const bytes = await sharp({ create: { width: 320, height: 240, channels: 3, background: "#444444" } }).png().toBuffer();
  const guide = await prepareEmptyRoomAnnotationGuide({ width: 320, height: 240,
    imageUrl: `data:image/png;base64,${bytes.toString("base64")}` }, annotations.slice(0, 3));
  const sample = (left, top) => sharp(decodeImageDataUrl(guide.imageUrl)).extract({ left, top, width: 1, height: 1 }).raw().toBuffer();
  const [area, brush, segment, background] = await Promise.all([sample(68, 49), sample(124, 155), sample(248, 204), sample(248, 220)]);
  const layers = [{ pixel: area, opacity: EMPTY_ROOM_ANNOTATION_STYLE.fillOpacity },
    { pixel: brush, opacity: EMPTY_ROOM_ANNOTATION_STYLE.brushOpacity }, { pixel: segment, opacity: 1 }];
  for (const [index, { pixel, opacity }] of layers.entries()) {
    const color = Buffer.from(emptyRoomAnnotationColor(index).slice(1), "hex");
    const expected = color.map(channel => Math.round(68 * (1 - opacity) + channel * opacity));
    assert.ok(pixel.every((channel, offset) => Math.abs(channel - expected[offset]) < 22), `标注 ${index + 1} 的期望像素 ${expected.toJSON().data}，实际 ${pixel.toJSON().data}`);
  }
  assert.notEqual(emptyRoomAnnotationColor(0), emptyRoomAnnotationColor(1));
  assert.ok(Math.abs(background[0] - background[1]) < 5, `画线以外保持底色 ${background}`);

  const agent = emptyRoomAnnotationAgentInstructions(annotations, { hasStyleReference: false });
  const final = JSON.parse(appendEmptyRoomAnnotationInstructions('{"scene":"original"}', annotations, {}));
  for (const prompt of [agent, final.layout_annotation_requirements]) {
    assert.match(prompt, /Purpose \/ design name: "会客区" \| Design requirements: "放置低背双人沙发和圆桌，留出通行空间。"/);
    assert.match(prompt, /3\. line along the segment between \(55%, 85%\) and \(85%, 85%\)/);
    assert.match(prompt, /4\. arrow from \(25%, 20%\) toward \(80%, 80%\)/);
  }
});

test("其他功能、旧房、无原图和超出原图的标注在生成任务入队前返回 400", async () => {
  assert.deepEqual(supportedGenerationFeatureCapabilities().emptyRoom, { annotations: true, annotationVersion: 2 });
  assert.throws(() => normalizeEmptyRoomAnnotations({ featureMode: "emptyRoom", emptyRoomAnnotations: [{ ...mark, points: [null, {}] }] }), { statusCode: 400 });
  const source = await referenceImage();
  const handler = createGenerationJobApiHandler({
    generationJobs: { enqueue: () => assert.fail("请求不得入队") },
    verifySyncContract: () => assert.fail("请求不得查询飞书"),
    readJson: async request => request.body,
    sendJson(response, status) { response.status = status; },
  });
  for (const [featureMode, sharedInput] of [
    ["whiteModel", { referenceImages: [source] }],
    ["emptyRoom", { designScenario: "room-renovation", referenceImages: [source] }],
    ["emptyRoom", {}],
    ["emptyRoom", { referenceImages: [source], emptyRoomAnnotations: [{ ...mark, points: [{ x: -1, y: 0.2 }, mark.points[1]] }] }],
  ]) {
    const response = {};
    await handler({ method: "POST", body: { featureMode, jobId: "generation-invalid-annotation",
      items: [{ input: { modelKey: "gptImage2" } }], sharedInput: { emptyRoomAnnotations: [mark], ...sharedInput } } }, response, "/api/generation-jobs");
    assert.equal(response.status, 400);
  }
});
