/**
 * [INPUT]: 依赖 node:test、sharp、真实任务准入与设计编排、可注入的 Agent/生图/归档边界
 * [OUTPUT]: 校验空房说明锚点、导引文字尺寸和区域正文像素、位移、逐笔命中、文字避让、图序、参考图提示词、缓存、归档和错误准入
 * [POS]: test 的空房画板服务端合同测试，全部生成调用使用替身
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { annotationActionAnchor, annotationTextAnchor, brushStrokeMark, emptyRoomAnnotationColor, hitBrushStroke, hitMark, moveAnnotation,
  sampleBrushPoints, traceBrushStroke, EMPTY_ROOM_ANNOTATION_LIMITS,
  EMPTY_ROOM_ANNOTATION_STYLE, EMPTY_ROOM_BRUSH_COLORS, EMPTY_ROOM_BRUSH_WIDTH } from "../public/empty-room-annotation-drawing.js";
import { appendEmptyRoomAnnotationInstructions, emptyRoomAnnotationAgentInstructions,
  normalizeEmptyRoomAnnotations, prepareEmptyRoomAnnotationGuide } from "../src/empty-room-annotations.mjs";
import { createGenerationJobApiHandler, supportedGenerationFeatureCapabilities } from "../src/generation-job-api.mjs";
import { decodeImageDataUrl, DEFAULT_MAX_IMAGE_BASE64_BYTES } from "../src/image-artifact.mjs";
import { buildRecordFields, syncGenerationToLark, workbenchArchiveScope } from "../src/lark-sync.mjs";
import { buildPromptGenerationRequest } from "../src/oneapi-client.mjs";
import { normalizeReferenceImages } from "../src/reference-image.mjs";
import { createAsyncTtlCache } from "../src/runtime-cache.mjs";
import { executeWhiteModelWorkflow } from "../src/white-model-workflow.mjs";

const mark = {
  kind: "rectangle",
  points: [{ x: 0.25, y: 0.2 }, { x: 0.8, y: 0.8 }],
  label: "此处靠墙摆放矮柜",
};
const brushGroup = {
  kind: "freehand", color: "blue", name: "窗两侧的墙面", label: "使用耐擦洗的米白涂料",
  strokes: [
    [{ x: 0.12, y: 0.22 }, { x: 0.26, y: 0.22 }],
    [{ x: 0.65, y: 0.78 }, { x: 0.85, y: 0.78 }],
  ],
};
const brushDab = { x: 0.5, y: 0.45 };
const variedBrushGroup = { ...brushGroup, strokeWidths: [EMPTY_ROOM_BRUSH_WIDTH.min, EMPTY_ROOM_BRUSH_WIDTH.max] };
const textNote = { kind: "text", points: [{ x: 0.2535, y: 0.24 }], label: "窗边放 <矮柜> & 只保留一盏台灯\n台面用胡桃木" };

test("区域说明跟随整个笔画组，拖到边界仍保留相对位置与文字", () => {
  const moved = moveAnnotation(variedBrushGroup, .5, -.4);
  assert.deepEqual(moved.strokes, [
    [{ x: .27, y: 0 }, { x: .41, y: 0 }],
    [{ x: .8, y: .56 }, { x: 1, y: .56 }],
  ]);
  assert.equal(moved.label, variedBrushGroup.label);
  assert.equal(moved.strokeWidths, variedBrushGroup.strokeWidths);
  assert.deepEqual(annotationTextAnchor(moved), { x: .635, y: .28 });
  assert.equal(moveAnnotation(moved, .5, -.4), moved);
  assert.deepEqual(annotationTextAnchor(textNote), textNote.points[0]);
});

test("同色画笔逐笔命中，重叠处选择最后画到的一笔", () => {
  const strokes = [
    [{ x: .2, y: .4 }, { x: .8, y: .4 }],
    [{ x: .4, y: .425 }, { x: .8, y: .425 }],
    [{ x: .91, y: .15 }],
  ];
  const group = { ...brushGroup, strokes, strokeWidths: [.01, .09, .01] };
  const hit = (x, y) => hitBrushStroke(group, { x, y }, 1000, 600);
  assert.equal(hit(.25, .4), 0);
  assert.equal(hit(.5, .4), 1);
  assert.equal(hit(.7, .464), 1);
  assert.equal(hit(.25, .416), -1);
  assert.equal(hit(.91, .15), 2);
  assert.equal(hitMark(group, { x: .7, y: .464 }, 1000, 600), true);
  assert.equal(hitMark({ kind: "freehand", points: strokes[0] }, { x: .25, y: .416 }, 1000, 600), true);
});

test("单笔视图保留颜色和自己的粗细，位移按该笔边界限制", () => {
  const view = brushStrokeMark(variedBrushGroup, 0);
  assert.equal(view.color, variedBrushGroup.color);
  assert.equal(view.strokes[0], variedBrushGroup.strokes[0]);
  assert.deepEqual(view.strokeWidths, [EMPTY_ROOM_BRUSH_WIDTH.min]);
  const moved = moveAnnotation(view, .5, -.4);
  assert.deepEqual(moved.strokes, [[{ x: .62, y: 0 }, { x: .76, y: 0 }]]);
  assert.equal(moved.strokeWidths, view.strokeWidths);
  assert.equal(brushStrokeMark(brushGroup, 1).strokeWidths, undefined);
});

test("凹多边形的区域说明落在实际选区内", () => {
  const shape = { kind: "polygon", points: [
    { x: .1, y: .1 }, { x: .9, y: .1 }, { x: .9, y: .9 }, { x: .7, y: .9 },
    { x: .7, y: .3 }, { x: .3, y: .3 }, { x: .3, y: .9 }, { x: .1, y: .9 },
  ] };
  const anchor = annotationTextAnchor(shape);
  assert.equal(anchor.y, .5);
  assert.ok(anchor.x < .3 || anchor.x > .7);
  assert.ok(hitMark(shape, anchor, 800, 600));
});

test("标注操作锚点跟随形状角落和线条的端点", () => {
  assert.deepEqual(annotationActionAnchor(mark), { x: .8, y: .2 });
  const line = { kind: "line", points: [{ x: .2, y: .3 }, { x: .7, y: .6 }] };
  assert.deepEqual(annotationActionAnchor(line), { x: .7, y: .6 });
  assert.deepEqual(annotationActionAnchor(moveAnnotation(line, .1, -.1)), { x: .8, y: .5 });
  assert.ok(variedBrushGroup.strokes.flat().includes(annotationActionAnchor(variedBrushGroup)));
});

test("画笔保存时优先保留短促的转折，并以圆滑路径描绘", () => {
  const points = Array.from({ length: 100 }, (_, index) => ({ x: index / 100, y: index === 52 ? .75 : .25 }));
  const stroke = sampleBrushPoints(points, EMPTY_ROOM_ANNOTATION_LIMITS.maxBrushPoints, 200, 200);
  assert.ok(stroke.length <= EMPTY_ROOM_ANNOTATION_LIMITS.maxBrushPoints);
  assert.equal(stroke[0], points[0]);
  assert.equal(stroke.at(-1), points.at(-1));
  assert.deepEqual(stroke.slice(1, -1), points.slice(51, 54));

  const commands = [];
  traceBrushStroke({
    moveTo: (...args) => commands.push(["move", ...args]),
    lineTo: (...args) => commands.push(["line", ...args]),
    quadraticCurveTo: (...args) => commands.push(["curve", ...args]),
  }, stroke, 200, 200);
  assert.deepEqual(commands[0], ["move", 0, 50]);
  assert.deepEqual(commands.at(-1), ["line", 198, 50]);
  const turn = commands.find(command => command[0] === "curve" && command[2] === 150);
  assert.deepEqual(turn?.slice(0, 3), ["curve", 104, 150]);
  assert.ok(turn[3] > 104 && turn[4] < 150 && turn[4] > 148);
});

async function referenceImage({ orientation, background = "#444444" } = {}) {
  const image = sharp({ create: { width: 96, height: 64, channels: 3, background } });
  if (orientation) image.withMetadata({ orientation });
  const source = await image.jpeg().toBuffer();
  return { name: "room.jpg", type: "image/jpeg", size: source.length,
    dataUrl: `data:image/jpeg;base64,${source.toString("base64")}` };
}

test("有标注时 Agent 优先收导引图，出图按模型传原图和可用导引，说明改动刷新缓存", async () => {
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
  assert.equal(result.request.emptyRoomAnnotationGuide.version, 10);
  assert.equal(result.promptAgent.inputImageCount, 1);
  const original = source.dataUrl;
  const guide = prompts[0].imageUrl;
  const agentImages = buildPromptGenerationRequest(prompts[0]).input[0].content
    .filter(part => part.type === "input_image").map(part => part.image_url);
  assert.deepEqual(agentImages, [guide]);
  assert.match(prompts[0].userPrompt, /Only one image is provided\. Image 1 shows the original empty room with/);
  assert.doesNotMatch(prompts[0].userPrompt, /Image 2/);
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
  assert.doesNotMatch(prompts[1].userPrompt, /智能默认设计任务|room_type_detail|style_reference_present|Image 1 is the original empty room/);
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
  assert.notEqual(updated.request.emptyRoomAnnotationGuide.sha256, result.request.emptyRoomAnnotationGuide.sha256);
  assert.equal(updated.promptAgent.reused, false);
  assert.equal(prompts.length, 3);

  const groupedInput = { ...input, emptyRoomAnnotations: [brushGroup] };
  const grouped = await executeWhiteModelWorkflow(groupedInput, services);
  assert.deepEqual(grouped.emptyRoomAnnotations, [brushGroup]);
  assert.deepEqual(archives.at(-1).workflow.emptyRoomAnnotations, [brushGroup]);
  assert.match(prompts.at(-1).userPrompt, /^- blue painted group at separate stroke bounds/m);
  assert.equal((await executeWhiteModelWorkflow(groupedInput, services)).promptAgent.reused, true);
  const recolored = await executeWhiteModelWorkflow({ ...groupedInput,
    emptyRoomAnnotations: [{ ...brushGroup, color: "teal" }] }, services);
  assert.equal(recolored.promptAgent.reused, false);
  assert.notEqual(recolored.request.emptyRoomAnnotationGuide.sha256, grouped.request.emptyRoomAnnotationGuide.sha256);

  const variedInput = { ...groupedInput, emptyRoomAnnotations: [variedBrushGroup] };
  const varied = await executeWhiteModelWorkflow({ ...variedInput, modelKey: "aiTextureEnhancement" }, services);
  const variedArchive = buildRecordFields({ ...archives.at(-1), actualSize: "96x64", actualOutputFormat: "png" });
  assert.equal(varied.promptAgent.reused, false);
  assert.notEqual(varied.request.emptyRoomAnnotationGuide.sha256, grouped.request.emptyRoomAnnotationGuide.sha256);
  assert.deepEqual(varied.emptyRoomAnnotations, [variedBrushGroup]);
  assert.deepEqual(JSON.parse(variedArchive["生成参数"]).workflow.emptyRoomAnnotations, [variedBrushGroup]);
  for (const prompt of [prompts.at(-1).userPrompt, varied.finalPrompt, variedArchive["最终 Prompt"]]) {
    assert.match(prompt, /\(26%, 22%\) \(brush diameter 1% of image short edge\)/);
    assert.match(prompt, /\(85%, 78%\) \(brush diameter 9% of image short edge\)/);
    assert.match(prompt, /使用耐擦洗的米白涂料/);
  }

  const dottedMark = { ...brushGroup, strokes: [[brushDab], ...brushGroup.strokes] };
  const dotted = await executeWhiteModelWorkflow({ ...groupedInput, emptyRoomAnnotations: [dottedMark] }, services);
  const dottedArchive = buildRecordFields({ ...archives.at(-1), actualSize: "96x64", actualOutputFormat: "png" });
  assert.deepEqual(dotted.emptyRoomAnnotations, [dottedMark]);
  assert.deepEqual(JSON.parse(dottedArchive["生成参数"]).workflow.emptyRoomAnnotations, [dottedMark]);
  for (const prompt of [prompts.at(-1).userPrompt, dotted.finalPrompt, dottedArchive["最终 Prompt"]]) {
    assert.match(prompt, /dab at \(50%, 45%\), stroke bounds \(12%, 22%\)–\(26%, 22%\)/);
  }

  const withText = await executeWhiteModelWorkflow({ ...input, emptyRoomAnnotations: [textNote, mark] }, services);
  assert.deepEqual(withText.emptyRoomAnnotations, [textNote, mark]);
  assert.deepEqual(archives.at(-1).workflow.emptyRoomAnnotations, [textNote, mark]);
  assert.deepEqual(generated.at(-1).images.map(image => image.image_url), [original, prompts.at(-1).imageUrl]);
  const textPrompt = JSON.parse(withText.finalPrompt).layout_annotation_requirements;
  for (const prompt of [prompts.at(-1).userPrompt, textPrompt]) {
    assert.match(prompt, /text notes on white backgrounds/);
    assert.match(prompt, /^- Text note at \(25\.35%, 24%\)/m);
    assert.ok(prompt.includes(JSON.stringify(textNote.label)));
    assert.match(prompt, /^- teal rectangle within \(25%, 20%\) to \(80%, 80%\)/m);
    assert.doesNotMatch(prompt, /numbered|^\d+\. /m);
    assert.match(prompt, /standalone text note as a local design request/);
    assert.match(prompt, /text note attached to a colored mark describes that mark/);
    assert.match(prompt, /Keep the note’s lettering and background out of the final room image/);
    assert.match(prompt, /leader line, its dot is the placement anchor/);
    assert.match(prompt, /Omit leader lines and anchor dots/);
  }
  const textFlux = await executeWhiteModelWorkflow({ ...input, modelKey: "aiTextureEnhancement", emptyRoomAnnotations: [textNote] }, services);
  assert.equal(textFlux.request.emptyRoomAnnotationGuide.version, 10);
  assert.deepEqual(generated.at(-1).images.map(image => image.image_url), [source.dataUrl]);
  assert.match(JSON.parse(textFlux.finalPrompt).layout_annotation_requirements, /^- Text note at \(25\.35%, 24%\)/m);
  assert.doesNotMatch(JSON.parse(textFlux.finalPrompt).layout_annotation_requirements, /leader line/);
});

test("导引图与已正向处理的原图对齐，保留上传原件给归档", async () => {
  const [source] = normalizeReferenceImages([await referenceImage({ orientation: 6 })]);
  const guide = await prepareEmptyRoomAnnotationGuide(source, [{ ...mark, label: "" }]);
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

test("独立文字按原图左上锚点绘制白底深字，边缘文字全部放进图内", async () => {
  const width = 360;
  const height = 240;
  const bytes = await sharp({ create: { width, height, channels: 3, background: "#444444" } }).png().toBuffer();
  const source = { width, height, imageUrl: `data:image/png;base64,${bytes.toString("base64")}` };
  const first = { ...textNote, points: [{ x: 0.25, y: 0.25 }] };
  const edge = { kind: "text", points: [{ x: 1, y: 1 }], label: "靠窗" };
  const guide = await prepareEmptyRoomAnnotationGuide(source, [first, edge]);
  assert.equal(guide.sourceUrl, source.imageUrl);
  assert.deepEqual([guide.width, guide.height], [width, height]);
  const pixels = await sharp(decodeImageDataUrl(guide.imageUrl)).raw().toBuffer();
  const sample = (x, y) => pixels.subarray((y * width + x) * 3, (y * width + x) * 3 + 3);
  const isWhite = point => sample(...point).every(channel => channel >= 245);
  assert.ok(isWhite([101, 62]), `纯白底从原图锚点向右下方绘制：${sample(101, 62)}`);
  assert.ok(isWhite([353, 237]), `右下角锚点的白底标签留在图内：${sample(353, 237)}`);
  assert.ok(sample(83, 65).every(channel => Math.abs(channel - 68) < 7), "左上锚点外仍是底图");
  let glyphCount = 0;
  for (let y = 65; y < 95; y += 1) {
    for (let x = 97; x < 200; x += 1) {
      if (sample(x, y)[0] < 145) glyphCount += 1;
    }
  }
  assert.ok(glyphCount > 100 && glyphCount < 1000, `标签中实际绘制深色字形 ${glyphCount} 像素`);
});

test("同锚点的独立文字在导引图中避让并保留两条正文和原位置", async () => {
  const width = 448;
  const height = 610;
  const bytes = await sharp({ create: { width, height, channels: 3, background: "#a99d8c" } }).png().toBuffer();
  const source = { width, height, imageUrl: `data:image/png;base64,${bytes.toString("base64")}` };
  const first = { kind: "text", points: [{ x: 0.2, y: 0.45 }], label: "II" };
  const second = { ...first, label: "WWWWWW" };
  const grayscale = async (notes) => {
    const { imageUrl } = await prepareEmptyRoomAnnotationGuide(source, notes);
    return sharp(decodeImageDataUrl(imageUrl)).greyscale().raw().toBuffer();
  };
  const [firstOnly, secondOnly, combined] = await Promise.all([
    grayscale([first]), grayscale([second]), grayscale([first, second]),
  ]);
  const isInk = pixel => pixel < 120;
  const uniqueFirstInk = firstOnly.reduce((positions, pixel, index) => {
    if (isInk(pixel) && secondOnly[index] >= 145) positions.push(index);
    return positions;
  }, []);
  assert.ok(uniqueFirstInk.length > 0);
  assert.ok(uniqueFirstInk.every(index => isInk(combined[index])), "第一张卡片的字形仍然可见");
  const countInk = image => image.reduce((count, pixel) => count + Number(isInk(pixel)), 0);
  assert.ok(countInk(combined) >= (countInk(firstOnly) + countInk(secondOnly)) * 0.9, "两张卡片都有可见字形");
  const prompt = emptyRoomAnnotationAgentInstructions([first, second], { hasStyleReference: false });
  assert.match(prompt, /^- Text note at \(20%, 45%\) \| Note: "II"$/m);
  assert.match(prompt, /^- Text note at \(20%, 45%\) \| Note: "WWWWWW"$/m);
});

test("区域正文在导引图中显示，独立文字随原图短边紧凑排版", async () => {
  const width = 1000;
  const height = 600;
  const bytes = await sharp({ create: { width, height, channels: 3, background: "#444444" } }).png().toBuffer();
  const source = { width, height, imageUrl: `data:image/png;base64,${bytes.toString("base64")}` };
  const rectangle = { kind: "rectangle", points: [{ x: .12, y: .15 }, { x: .42, y: .45 }], label: "靠窗" };
  const polygon = { kind: "polygon", points: [{ x: .58, y: .15 }, { x: .85, y: .22 }, { x: .78, y: .45 }, { x: .61, y: .41 }], label: "书桌" };
  const note = { kind: "text", points: [{ x: .27, y: .7 }], label: "沙发" };
  const empty = [rectangle, polygon].map(mark => ({ ...mark, label: "" }));
  const [annotated, plain, invisible, cleaned] = await Promise.all([
    prepareEmptyRoomAnnotationGuide(source, [rectangle, polygon, note]),
    prepareEmptyRoomAnnotationGuide(source, empty),
    prepareEmptyRoomAnnotationGuide(source, [{ ...rectangle, label: "\u0000\u200b" }, empty[1]]),
    prepareEmptyRoomAnnotationGuide(source, [{ ...rectangle, label: "靠\u0000窗" }, polygon, note]),
  ]);
  assert.equal(invisible.sha256, plain.sha256, "旧几何中不可见的字符不会改变图像");
  assert.equal(cleaned.sha256, annotated.sha256, "旧几何的控制字符只从可见卡片清理");

  const [withText, withoutText] = await Promise.all([annotated, plain].map(guide => sharp(decodeImageDataUrl(guide.imageUrl)).raw().toBuffer()));
  const boxPixels = (pixels, left, top, boxWidth, boxHeight) => {
    const white = [];
    let dark = 0;
    for (let y = top; y < top + boxHeight; y += 1) {
      for (let x = left; x < left + boxWidth; x += 1) {
        const pixel = pixels.subarray((y * width + x) * 3, (y * width + x) * 3 + 3);
        if (pixel.every(channel => channel >= 245)) white.push(x);
        if (pixel.every(channel => channel < 62)) dark += 1;
      }
    }
    return { white, dark };
  };
  for (const region of [rectangle, polygon]) {
    const anchor = annotationTextAnchor(region);
    const area = [Math.round(anchor.x * width) - 32, Math.round(anchor.y * height) - 12, 64, 24];
    assert.equal(boxPixels(withoutText, ...area).white.length, 0, "空说明只显示几何");
    const { white, dark } = boxPixels(withText, ...area);
    assert.ok(white.length > 90 && dark > 0, `有说明的区域中心可见白底和正文，白底 ${white.length} 像素、深色 ${dark} 像素`);
  }
  const standalone = boxPixels(withText, 270, 420, 100, 40).white;
  assert.ok(standalone.length > 90);
  const widthInPixels = Math.max(...standalone) - Math.min(...standalone) + 1;
  assert.ok(widthInPixels >= 25 && widthInPixels <= 43, `600 像素短边上两字卡片宽 ${widthInPixels} 像素`);
  const regionPrompt = emptyRoomAnnotationAgentInstructions([rectangle, polygon], { hasStyleReference: false });
  assert.match(regionPrompt, /colored placement marks and text notes on white backgrounds/);
  assert.match(regionPrompt, /text note attached to a colored mark describes that mark/);
  assert.match(regionPrompt, /Design requirements: "靠窗"/);
  assert.doesNotMatch(regionPrompt, /standalone text note/);
});

test("独立文字只接收一个有效原图锚点和非空文字，保留正文内部换行", () => {
  const normalize = (...emptyRoomAnnotations) => normalizeEmptyRoomAnnotations({ featureMode: "emptyRoom", emptyRoomAnnotations });
  assert.deepEqual(normalize({ ...textNote, label: ` ${textNote.label} ` }, mark), [textNote, mark]);
  assert.equal(normalize({ ...textNote, label: "字".repeat(EMPTY_ROOM_ANNOTATION_LIMITS.maxLabelLength) })[0].label.length, 300);
  for (const note of [
    { ...textNote, points: [] }, { ...textNote, points: mark.points }, { ...textNote, points: [{ x: 1.1, y: 0 }] },
    { ...textNote, label: "  " }, { ...textNote, label: "\u200b" }, { ...textNote, label: "\u0000文字" },
    { ...textNote, label: "字".repeat(EMPTY_ROOM_ANNOTATION_LIMITS.maxLabelLength + 1) },
    { ...textNote, color: "orange" },
  ]) assert.throws(() => normalize(note), { statusCode: 400 });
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
    imageUrl: `data:image/png;base64,${bytes.toString("base64")}` }, annotations.slice(0, 3).map(mark => ({ ...mark, label: "" })));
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
    assert.doesNotMatch(prompt, /separate stroke bounds/);
    assert.match(prompt, /Purpose \/ design name: "会客区" \| Design requirements: "放置低背双人沙发和圆桌，留出通行空间。"/);
    assert.match(prompt, /^- slate blue line along the segment between \(55%, 85%\) and \(85%, 85%\)/m);
    assert.match(prompt, /^- ochre arrow from \(25%, 20%\) toward \(80%, 80%\)/m);
  }
});

test("线条独立保存选色，并在导引图和送模说明使用同一颜色", async () => {
  const line = (y, lineColor) => ({ kind: "line", points: [{ x: .15, y }, { x: .85, y }], lineColor, label: "隔断线" });
  const lines = [line(.2, "blue"), line(.4, "blue"), line(.7, "orange")];
  const normalize = (...emptyRoomAnnotations) => normalizeEmptyRoomAnnotations({ featureMode: "emptyRoom", emptyRoomAnnotations });
  assert.deepEqual(normalize(...lines, brushGroup), [...lines, brushGroup]);
  assert.throws(() => normalize(line(.2, "#ffffff")), { statusCode: 400 });
  assert.throws(() => normalize({ ...mark, lineColor: "blue" }), { statusCode: 400 });

  const frame = { width: 320, height: 240 };
  const bytes = await sharp({ create: { ...frame, channels: 3, background: "#444444" } }).png().toBuffer();
  const annotations = normalize(...lines);
  const guide = await prepareEmptyRoomAnnotationGuide({ ...frame, imageUrl: `data:image/png;base64,${bytes.toString("base64")}` }, annotations);
  for (const [index, mark] of lines.entries()) {
    const pixel = await sharp(decodeImageDataUrl(guide.imageUrl))
      .extract({ left: 95, top: Math.round(mark.points[0].y * frame.height), width: 1, height: 1 }).raw().toBuffer();
    const expected = Buffer.from(emptyRoomAnnotationColor(index, mark.lineColor).slice(1), "hex");
    assert.ok(pixel.every((channel, offset) => Math.abs(channel - expected[offset]) < 22), `${mark.lineColor} 期望 ${[...expected]}，实际 ${[...pixel]}`);
  }
  const prompt = emptyRoomAnnotationAgentInstructions(annotations, { hasStyleReference: false });
  assert.equal(prompt.match(/^- blue line /gm)?.length, 2);
  assert.match(prompt, /^- orange line /m);
});

test("同色多笔共用一条要求，导引图无编号且不补绘笔画之间的空隙", async () => {
  const annotations = normalizeEmptyRoomAnnotations({ featureMode: "emptyRoom", emptyRoomAnnotations: [brushGroup] });
  assert.deepEqual(annotations, [brushGroup]);
  const frame = { width: 320, height: 240 };
  const bytes = await sharp({ create: { ...frame, channels: 3, background: "#444444" } }).png().toBuffer();
  const guide = await prepareEmptyRoomAnnotationGuide({ ...frame, imageUrl: `data:image/png;base64,${bytes.toString("base64")}` }, [{ ...brushGroup, label: "" }]);
  const sample = (left, top) => sharp(decodeImageDataUrl(guide.imageUrl)).extract({ left, top, width: 1, height: 1 }).raw().toBuffer();
  const [firstStroke, secondStroke, formerBadgePosition, gap, secondStrokeStartOutside] = await Promise.all([
    sample(64, 53), sample(240, 187), sample(42, 43), sample(146, 119), sample(213, 175),
  ]);
  const color = Buffer.from(emptyRoomAnnotationColor(0, brushGroup.color).slice(1), "hex");
  const opacity = EMPTY_ROOM_ANNOTATION_STYLE.groupedBrushOpacity;
  const expectedStroke = color.map(channel => Math.round(68 * (1 - opacity) + channel * opacity));
  for (const stroke of [firstStroke, secondStroke]) {
    assert.ok(stroke.every((channel, index) => Math.abs(channel - expectedStroke[index]) < 16), `笔画像素 ${stroke}`);
  }
  for (const unpainted of [formerBadgePosition, gap, secondStrokeStartOutside]) {
    assert.ok(unpainted.every(channel => Math.abs(channel - 68) < 8), `底图像素 ${unpainted}`);
  }

  const agent = emptyRoomAnnotationAgentInstructions(annotations, { hasStyleReference: false });
  const final = JSON.parse(appendEmptyRoomAnnotationInstructions('{"scene":"original"}', annotations, {}));
  for (const prompt of [agent, final.layout_annotation_requirements]) {
    assert.match(prompt, /^- blue painted group at separate stroke bounds \(12%, 22%\)–\(26%, 22%\), \(65%, 78%\)–\(85%, 78%\)/m);
    assert.doesNotMatch(prompt, /numbered|^\d+\. /m);
    assert.match(prompt, /Preserve the unpainted gaps/);
    assert.equal(prompt.split(brushGroup.label).length, 2);
  }
});

test("显式颜料的单点笔画可合成圆形点涂，旧笔画仍要求两个不同点", async () => {
  const dab = { ...brushGroup, color: "orange", strokes: [[brushDab]] };
  const normalize = (...emptyRoomAnnotations) => normalizeEmptyRoomAnnotations({ featureMode: "emptyRoom", emptyRoomAnnotations });
  assert.deepEqual(normalize(dab), [dab]);
  assert.throws(() => normalize({ kind: "freehand", points: [brushDab], label: "" }), { statusCode: 400 });
  assert.throws(() => normalize({ ...dab, strokes: [[brushDab, brushDab]] }), { statusCode: 400 });
  const frame = { width: 320, height: 240 };
  const secondDab = { x: 0.8, y: 0.8 };
  const disjointDabs = { ...dab, strokes: [[brushDab], [secondDab]] };
  assert.equal(hitMark(disjointDabs, secondDab, frame.width, frame.height), true);
  assert.equal(hitMark(disjointDabs, { x: 0.65, y: 0.625 }, frame.width, frame.height), false);
  const bytes = await sharp({ create: { ...frame, channels: 3, background: "#444444" } }).png().toBuffer();
  const guide = await prepareEmptyRoomAnnotationGuide({ ...frame, imageUrl: `data:image/png;base64,${bytes.toString("base64")}` }, [{ ...dab, label: "" }]);
  const sample = (left, top) => sharp(decodeImageDataUrl(guide.imageUrl)).extract({ left, top, width: 1, height: 1 }).raw().toBuffer();
  const [dot, outside] = await Promise.all([sample(157, 109), sample(146, 108)]);
  const opacity = EMPTY_ROOM_ANNOTATION_STYLE.groupedBrushOpacity;
  const color = Buffer.from(emptyRoomAnnotationColor(0, dab.color).slice(1), "hex");
  const expected = color.map(channel => Math.round(68 * (1 - opacity) + channel * opacity));
  assert.ok(dot.every((channel, index) => Math.abs(channel - expected[index]) < 18), `点涂像素 ${dot}`);
  assert.ok(outside.every(channel => Math.abs(channel - 68) < 8), `点涂以外保持底图 ${outside}`);
});

test("逐笔粗细应用于描边和单点，交叠处只合成一次透明度", async () => {
  const { min, max, default: defaultWidth } = EMPTY_ROOM_BRUSH_WIDTH;
  const strokes = [
    [{ x: 0.15, y: 0.5 }, { x: 0.85, y: 0.5 }],
    [{ x: 0.5, y: 0.25 }, { x: 0.5, y: 0.75 }],
    [{ x: 0.8, y: 0.8 }],
  ];
  const base = { ...brushGroup, strokes, label: "" };
  const frame = { width: 320, height: 240 };
  const bytes = await sharp({ create: { ...frame, channels: 3, background: "#444444" } }).png().toBuffer();
  const source = { ...frame, imageUrl: `data:image/png;base64,${bytes.toString("base64")}` };
  const [legacy, defaults, varied] = await Promise.all([
    prepareEmptyRoomAnnotationGuide(source, [base]),
    prepareEmptyRoomAnnotationGuide(source, [{ ...base, strokeWidths: Array(strokes.length).fill(defaultWidth) }]),
    prepareEmptyRoomAnnotationGuide(source, [{ ...base, strokeWidths: [min, max, max] }]),
  ]);
  assert.equal(defaults.sha256, legacy.sha256);
  assert.notEqual(varied.sha256, legacy.sha256);
  const pixels = await sharp(decodeImageDataUrl(varied.imageUrl)).raw().toBuffer();
  const sample = (x, y) => pixels.subarray((y * frame.width + x) * 3, (y * frame.width + x) * 3 + 3);
  const color = Buffer.from(emptyRoomAnnotationColor(0, base.color).slice(1), "hex");
  const opacity = EMPTY_ROOM_ANNOTATION_STYLE.groupedBrushOpacity;
  const paint = color.map(channel => Math.round(68 * (1 - opacity) + channel * opacity));
  for (const pixel of [sample(68, 120), sample(166, 72), sample(160, 120), sample(264, 192)]) {
    assert.ok(pixel.every((channel, index) => Math.abs(channel - paint[index]) < 20), `粗细笔画和交叠均按单层合成 ${pixel}`);
  }
  for (const pixel of [sample(68, 124), sample(172, 72), sample(272, 192), sample(216, 160)]) {
    assert.ok(pixel.every(channel => Math.abs(channel - 68) < 8), `笔画宽度和间隙以外保持底图 ${pixel}`);
  }
});

test("只有同色多笔能逐笔提交有限粗细，数值保存四位精度", () => {
  const normalize = (...emptyRoomAnnotations) => normalizeEmptyRoomAnnotations({ featureMode: "emptyRoom", emptyRoomAnnotations });
  assert.deepEqual(normalize(variedBrushGroup), [variedBrushGroup]);
  assert.deepEqual(normalize({ ...brushGroup, strokeWidths: [0.04555, 0.03995] })[0].strokeWidths, [0.0456, 0.04]);
  const { min, max } = EMPTY_ROOM_BRUSH_WIDTH;
  for (const strokeWidths of [[], [min], [min, max, min], [min, max + 0.00001], [min - 0.00001, max],
    [min, Infinity], [min, NaN], [String(min), max], [null, min], null, { 0: min, 1: max }]) {
    assert.throws(() => normalize({ ...brushGroup, strokeWidths }), { statusCode: 400 });
  }
  assert.throws(() => normalize({ ...mark, strokeWidths: [min] }), { statusCode: 400 });
  assert.throws(() => normalize({ kind: "freehand", points: mark.points, strokeWidths: [min] }), { statusCode: 400 });
});

test("同色分组拒绝重复颜色、非法映射、无有效笔画和新旧几何混传", () => {
  const validStroke = brushGroup.strokes[0];
  const invalid = [
    [{ ...brushGroup, color: "#7497c5" }], [brushGroup, { ...brushGroup }],
    [{ ...brushGroup, strokes: [] }], [{ ...brushGroup, strokes: [[validStroke[0], validStroke[0]]] }],
    [{ ...brushGroup, points: validStroke }], [{ ...brushGroup, kind: "line" }],
    [{ ...brushGroup, strokes: Array.from({ length: EMPTY_ROOM_ANNOTATION_LIMITS.maxStrokesPerColor + 1 }, () => validStroke) }],
    [{ ...brushGroup, strokes: [Array.from({ length: EMPTY_ROOM_ANNOTATION_LIMITS.maxBrushPoints + 1 }, () => validStroke[0])] }],
  ];
  for (const emptyRoomAnnotations of invalid) {
    assert.throws(() => normalizeEmptyRoomAnnotations({ featureMode: "emptyRoom", emptyRoomAnnotations }), { statusCode: 400 });
  }
});

test("涂色分组最大常规提交保留全部坐标和粗细于飞书生成参数", () => {
  const { maxAnnotations, maxStrokesPerColor, maxBrushPoints, maxPoints, maxNameLength, maxLabelLength } = EMPTY_ROOM_ANNOTATION_LIMITS;
  const createPoints = count => Array.from({ length: count }, (_, index) => ({
    x: (1001 + 10 * index) / 10_000,
    y: (2003 + 10 * (index ** 2 % 61)) / 10_000,
  }));
  const details = { name: "名".repeat(maxNameLength), label: "详".repeat(maxLabelLength) };
  const annotations = [
    ...EMPTY_ROOM_BRUSH_COLORS.map(({ id }) => ({ kind: "freehand", color: id,
      strokes: Array.from({ length: maxStrokesPerColor }, () => createPoints(maxBrushPoints)),
      strokeWidths: Array.from({ length: maxStrokesPerColor }, (_, index) => index % 2 ? EMPTY_ROOM_BRUSH_WIDTH.min : EMPTY_ROOM_BRUSH_WIDTH.max), ...details })),
    ...Array.from({ length: maxAnnotations - EMPTY_ROOM_BRUSH_COLORS.length }, () => ({ kind: "freehand", points: createPoints(maxPoints), ...details })),
  ];
  const emptyRoomAnnotations = normalizeEmptyRoomAnnotations({ featureMode: "emptyRoom", emptyRoomAnnotations: annotations });
  const record = buildRecordFields({ actualSize: "1408x1056", actualOutputFormat: "png", durationMs: 100, modelLabel: "Flux2 Klein",
    preview: { outputFormat: "png", ratio: "4:3", referenceImageCount: 1, size: "1408x1056", resolution: "2K", transport: "comfyui" },
    finalPrompt: "完整设计要求",
    workflow: { feature: "empty-room-design", emptyRoomAnnotations, negativePrompt: "负".repeat(8000) },
  });
  assert.deepEqual(emptyRoomAnnotations, annotations);
  assert.deepEqual(JSON.parse(record["生成参数"]).workflow.emptyRoomAnnotations, annotations);
  assert.ok(Buffer.byteLength(record["生成参数"], "utf8") < 100_000);
});

test("其他功能、旧房、无原图和超出原图的标注在生成任务入队前返回 400", async () => {
  assert.deepEqual(supportedGenerationFeatureCapabilities().emptyRoom, { annotations: true, annotationVersion: 7 });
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
    ["emptyRoom", { referenceImages: [source], emptyRoomAnnotations: [brushGroup, brushGroup] }],
    ["emptyRoom", { referenceImages: [source], emptyRoomAnnotations: [{ ...brushGroup, strokeWidths: [0.045] }] }],
    ["emptyRoom", { referenceImages: [source], emptyRoomAnnotations: [{ ...textNote, label: " " }] }],
    ["emptyRoom", { referenceImages: [source], emptyRoomAnnotations: [{ ...mark, points: [{ x: -1, y: 0.2 }, mark.points[1]] }] }],
  ]) {
    const response = {};
    await handler({ method: "POST", body: { featureMode, jobId: "generation-invalid-annotation",
      items: [{ input: { modelKey: "gptImage2" } }], sharedInput: { emptyRoomAnnotations: [mark], ...sharedInput } } }, response, "/api/generation-jobs");
    assert.equal(response.status, 400);
  }
});

test("空房后台任务把逐笔粗细、独立文字和已有图形透传至实际生成服务", async () => {
  const source = await referenceImage();
  let executeJob;
  let received;
  const handler = createGenerationJobApiHandler({
    generationJobs: { enqueue(jobId, meta, execute) { executeJob = execute; return { jobId, ...meta }; } },
    generationService: { executeForMode(featureMode, input) { received = { featureMode, input }; return {}; } },
    readJson: async request => request.body,
    sendJson(response, status) { response.status = status; },
  });
  const response = {};
  await handler({ method: "POST", body: { featureMode: "emptyRoom", jobId: "generation-text-annotation",
    items: [{ input: { modelKey: "gptImage2" } }],
    sharedInput: { referenceImages: [source], emptyRoomAnnotations: [textNote, mark, variedBrushGroup] } } }, response, "/api/generation-jobs");
  assert.equal(response.status, 202);
  await executeJob(() => {});
  assert.equal(received.featureMode, "emptyRoom");
  assert.deepEqual(received.input.emptyRoomAnnotations, [textNote, mark, variedBrushGroup]);
});
