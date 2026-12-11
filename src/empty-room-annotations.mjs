/**
 * [INPUT]: 依赖画板的笔迹曲线、标记颜色、文字尺寸、锚点与避让，以及可信原图与 sharp 合成
 * [OUTPUT]: 提供独立文字、形状与笔画准入，以及保留独立文字和几何说明的导引图、Agent 和生图要求
 * [POS]: src 空房设计的可选空间标注处理层，被任务入队和设计工作流消费
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createHash } from "node:crypto";
import sharp from "sharp";
import { annotationTextAnchor, emptyRoomAnnotationColor, emptyRoomAnnotationColorName, emptyRoomAnnotationTextFontSize,
  emptyRoomBrushPixelWidth, traceBrushStroke,
  EMPTY_ROOM_ANNOTATION_LIMITS, EMPTY_ROOM_ANNOTATION_STYLE, EMPTY_ROOM_BRUSH_COLORS,
  EMPTY_ROOM_BRUSH_WIDTH } from "../public/empty-room-annotation-drawing.js";
import { annotationLabelLeader, placeAnnotationLabel } from "../public/empty-room-annotation-layout.js";
import { decodeImageDataUrl, DEFAULT_MAX_IMAGE_BASE64_BYTES, fitImageDataUrlForRequest } from "./image-artifact.mjs";

const MIN_POINTS = new Map([["rectangle", 2], ["polygon", 3], ["freehand", 2], ["line", 2], ["arrow", 2], ["text", 1]]);
const AREA_KINDS = new Set(["rectangle", "polygon"]);
const BRUSH_COLOR_IDS = new Set(EMPTY_ROOM_BRUSH_COLORS.map(({ id }) => id));
const BRUSH_GROUP_INSTRUCTION = "Apply the same-color brush group’s shared design requirement separately at each painted stroke. Preserve the unpainted gaps between its strokes.";
const VARIABLE_BRUSH_INSTRUCTION = "Brush diameters describe how much of the image a stroke covers. Use them to locate the marked area.";
const TEXT_NOTE_INSTRUCTION = "Keep the note’s lettering and background out of the final room image.";
const STANDALONE_NOTE_INSTRUCTION = "Apply each standalone text note as a local design request at its indicated point.";
const SHAPE_NOTE_INSTRUCTION = "A text note attached to a colored mark describes that mark’s region, stroke, or line.";
const TEXT_NOTE_LEADER_INSTRUCTION = "When a text note has a leader line, its dot is the placement anchor. Omit leader lines and anchor dots from the final room image.";
const INVISIBLE_TEXT = /^[\s\p{Default_Ignorable_Code_Point}]*$/u;
const GUIDE_MARKUP_CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ufffe\uffff]/g;
const MAX_INPUT_PIXELS = 64_000_000;
const MAX_GUIDE_DIMENSION = 1600;
const GUIDE_NAME = "empty-room-annotation-guide.jpg";
export const EMPTY_ROOM_ANNOTATION_VERSION = 7;
export const EMPTY_ROOM_ANNOTATION_GUIDE_VERSION = 10;

function annotationError(message) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function normalizeMarkPoints(kind, points, { pointLimit = EMPTY_ROOM_ANNOTATION_LIMITS.maxPoints, allowDab = false } = {}) {
  const minimum = allowDab ? 1 : MIN_POINTS.get(kind);
  const maximum = kind === "polygon" || kind === "freehand" ? pointLimit : minimum;
  if (!minimum || !Array.isArray(points) || points.length < minimum || points.length > maximum) {
    throw annotationError("空房画板标注形状无效");
  }
  const vertices = points.map((point) => {
    const { x, y } = point || {};
    if (![x, y].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
      throw annotationError("空房画板标注超出原图范围");
    }
    return { x: Math.round(x * 10_000) / 10_000, y: Math.round(y * 10_000) / 10_000 };
  });
  if (vertices.length > 1 && !hasVisibleGeometry(kind, vertices)) {
    throw annotationError("空房画板标注需要有效的绘制范围");
  }
  return vertices;
}

function normalizeStrokeWidths(strokeWidths, strokeCount) {
  const { min, max } = EMPTY_ROOM_BRUSH_WIDTH;
  if (!Array.isArray(strokeWidths) || strokeWidths.length !== strokeCount) {
    throw annotationError("空房画板每笔涂色需要对应一项画笔粗细");
  }
  return Array.from(strokeWidths, width => {
    if (!Number.isFinite(width) || width < min || width > max) {
      throw annotationError("空房画板画笔粗细需在原图短边的 1%–9% 内");
    }
    return Math.round(width * 10_000) / 10_000;
  });
}

export function normalizeEmptyRoomAnnotations(input, featureMode = input?.featureMode) {
  const annotations = input?.emptyRoomAnnotations;
  if (annotations === undefined) return [];
  if (featureMode !== "emptyRoom" || input.designScenario !== undefined) {
    throw annotationError("画板标注仅支持空房设计");
  }
  const { maxAnnotations, maxNameLength, maxLabelLength, maxStrokesPerColor, maxBrushPoints } = EMPTY_ROOM_ANNOTATION_LIMITS;
  if (!Array.isArray(annotations) || annotations.length > maxAnnotations) {
    throw annotationError(`空房画板最多支持 ${maxAnnotations} 条标注`);
  }

  const usedBrushColors = new Set();
  return annotations.map((annotation) => {
    const { kind, points, color, lineColor, strokes, strokeWidths, name = "", label = "" } = annotation || {};
    const grouped = color !== undefined || strokes !== undefined;
    let geometry;
    if (grouped) {
      if (kind !== "freehand" || points !== undefined || !BRUSH_COLOR_IDS.has(color)
        || !Array.isArray(strokes) || strokes.length < 1 || strokes.length > maxStrokesPerColor) {
        throw annotationError(`空房画板每种涂色需包含 1–${maxStrokesPerColor} 笔有效笔画`);
      }
      if (usedBrushColors.has(color)) throw annotationError("相同颜色的涂色需使用同一条标注");
      usedBrushColors.add(color);
      geometry = { color, strokes: strokes.map(stroke => normalizeMarkPoints(kind, stroke, { pointLimit: maxBrushPoints, allowDab: true })) };
      if (strokeWidths !== undefined) geometry.strokeWidths = normalizeStrokeWidths(strokeWidths, geometry.strokes.length);
    } else {
      if (strokeWidths !== undefined) throw annotationError("只有按颜色分组的涂色支持画笔粗细");
      geometry = { points: normalizeMarkPoints(kind, points) };
    }
    // --- 独立线色兼容旧服务自动配色，画笔的 color 仍表示分组 ---
    if (lineColor !== undefined) {
      if (kind !== "line" || !BRUSH_COLOR_IDS.has(lineColor)) throw annotationError("空房画板线条颜色无效");
      geometry.lineColor = lineColor;
    }
    if (typeof name !== "string" || name.trim().length > maxNameLength) {
      throw annotationError(`每条标注的用途 / 设计名称最多 ${maxNameLength} 字`);
    }
    if (typeof label !== "string" || label.trim().length > maxLabelLength) {
      throw annotationError(`每条标注的具体设计要求最多 ${maxLabelLength} 字`);
    }
    if (kind === "text" && (INVISIBLE_TEXT.test(label) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(label))) {
      throw annotationError("请输入有效的空房画板标注文字");
    }
    return { kind, ...geometry, ...(name.trim() ? { name: name.trim() } : {}), label: label.trim() };
  });
}

function hasVisibleGeometry(kind, vertices) {
  const [start, end] = vertices;
  if (kind === "rectangle") return start.x !== end.x && start.y !== end.y;
  const direction = vertices.find(point => point.x !== start.x || point.y !== start.y);
  if (!direction) return false;
  if (kind !== "polygon") return true;
  return vertices.some(point => Math.abs(
    (direction.x - start.x) * (point.y - start.y) - (direction.y - start.y) * (point.x - start.x),
  ) > 1e-9);
}

function brushStrokePath(points, width, height) {
  const commands = [];
  traceBrushStroke({
    moveTo: (x, y) => commands.push(`M${x},${y}`),
    lineTo: (x, y) => commands.push(`L${x},${y}`),
    quadraticCurveTo: (cx, cy, x, y) => commands.push(`Q${cx},${cy} ${x},${y}`),
  }, points, width, height);
  return commands.join(" ");
}

function groupedBrushSvg({ strokes, strokeWidths }, width, height, color, opacity) {
  const paths = strokes.map(points => brushStrokePath(points, width, height));
  const shortEdge = Math.min(width, height);
  if (!strokeWidths?.some(value => value !== EMPTY_ROOM_BRUSH_WIDTH.default)) {
    const brushWidth = emptyRoomBrushPixelWidth(shortEdge);
    return `<g fill="none" stroke="${color}" stroke-width="${brushWidth}" stroke-opacity="${opacity}"><path d="${paths.join(" ")}" /></g>`;
  }
  // -------- 同色笔画先合成，再统一应用分组透明度，交叉处不重复叠色 --------
  const shapes = paths.map((path, index) => `<path d="${path}" stroke-width="${emptyRoomBrushPixelWidth(shortEdge, strokeWidths[index])}" />`);
  return `<g fill="none" stroke="${color}" opacity="${opacity}">${shapes.join("")}</g>`;
}

function guideShape({ kind, points }, width, height, strokeWidth) {
  const vertices = points.map(({ x, y }) => [x * width, y * height]);
  const [[x, y], [endX, endY]] = vertices;
  if (kind === "rectangle") {
    const left = Math.min(x, endX);
    const top = Math.min(y, endY);
    return `<rect x="${left}" y="${top}" width="${Math.abs(endX - x)}" height="${Math.abs(endY - y)}" />`;
  }
  const pathPoints = vertices.map(point => point.join(",")).join(" ");
  if (kind === "polygon") return `<polygon points="${pathPoints}" />`;
  const polyline = `<polyline points="${pathPoints}" />`;
  if (kind !== "arrow") return polyline;

  const angle = Math.atan2(endY - y, endX - x);
  const length = Math.min(strokeWidth * 4, Math.hypot(endX - x, endY - y) * 0.35);
  const wings = [angle + Math.PI / 6, angle - Math.PI / 6].map((direction) =>
    `${endX - Math.cos(direction) * length},${endY - Math.sin(direction) * length}`);
  return `${polyline}<polyline points="${wings[0]} ${endX},${endY} ${wings[1]}" />`;
}

function guideLabel(mark) {
  // --- 旧几何的原始说明留给提示词，仅清理 Pango 合成所用的文字 ---
  const label = (mark.label ?? "").replace(GUIDE_MARKUP_CONTROLS, "").trim();
  return INVISIBLE_TEXT.test(label) ? "" : label;
}

async function prepareTextNote(mark, label, { width, height }) {
  const { textBackground, textForeground, textPaddingX, textPaddingY } = EMPTY_ROOM_ANNOTATION_STYLE;
  const fontSize = emptyRoomAnnotationTextFontSize(Math.min(width, height));
  const paddingX = Math.min(Math.floor((width - 1) / 2), Math.round(fontSize * textPaddingX));
  const paddingY = Math.min(Math.floor((height - 1) / 2), Math.round(fontSize * textPaddingY));
  const availableWidth = width - paddingX * 2;
  const availableHeight = height - paddingY * 2;
  const wrapWidth = Math.min(availableWidth, fontSize * 18 - paddingX * 2);
  const text = label.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const glyphs = await sharp({ text: {
    text: `<span foreground="${textForeground}">${text}</span>`, font: `Sans ${fontSize}`,
    width: wrapWidth, wrap: "word-char", rgba: true,
  } }).png().toBuffer({ resolveWithObject: true });
  const scale = Math.min(1, availableWidth / glyphs.info.width, availableHeight / glyphs.info.height);
  const textWidth = glyphs.info.width * scale;
  const textHeight = glyphs.info.height * scale;
  const cardWidth = textWidth + paddingX * 2;
  const cardHeight = textHeight + paddingY * 2;
  const point = annotationTextAnchor(mark);
  const anchor = { x: point.x * width, y: point.y * height };
  const centered = mark.kind !== "text";
  const preferred = {
    x: anchor.x - (centered ? cardWidth / 2 : 0),
    y: anchor.y - (centered ? cardHeight / 2 : 0),
    width: cardWidth,
    height: cardHeight,
  };
  return {
    anchor,
    preferred,
    render: ({ x, y }) => `<rect x="${x}" y="${y}" width="${cardWidth}" height="${cardHeight}" rx="${paddingY * 0.8}" fill="${textBackground}" />`
      + `<image x="${x + paddingX}" y="${y + paddingY}" width="${textWidth}" height="${textHeight}" xlink:href="data:image/png;base64,${glyphs.data.toString("base64")}" />`,
  };
}

function textNoteLeaderSvg(anchor, box, strokeWidth) {
  const edge = annotationLabelLeader(anchor, box);
  if (!edge) return "";
  const { textBackground, textForeground } = EMPTY_ROOM_ANNOTATION_STYLE;
  const path = `M${anchor.x},${anchor.y} L${edge.x},${edge.y}`;
  const stroke = Math.max(1.5, strokeWidth * 0.5);
  return `<path d="${path}" fill="none" stroke="${textBackground}" stroke-width="${stroke + 2}" />`
    + `<path d="${path}" fill="none" stroke="${textForeground}" stroke-width="${stroke}" />`
    + `<circle cx="${anchor.x}" cy="${anchor.y}" r="${stroke + 1}" fill="${textForeground}" stroke="${textBackground}" stroke-width="1" />`;
}

async function overlaySvg(annotations, width, height) {
  const frame = { width, height };
  const shortEdge = Math.min(width, height);
  const { fillOpacity, brushOpacity, groupedBrushOpacity, strokeToShortSide } = EMPTY_ROOM_ANNOTATION_STYLE;
  const strokeWidth = Math.max(2, shortEdge * strokeToShortSide);
  const brushWidth = emptyRoomBrushPixelWidth(shortEdge);
  const painted = [];
  const textNotes = [];
  annotations.forEach((mark, index) => {
    const { kind } = mark;
    const label = guideLabel(mark);
    if (label) textNotes.push(prepareTextNote(mark, label, frame));
    if (kind === "text") return;
    const color = emptyRoomAnnotationColor(index, mark.lineColor ?? mark.color);
    if (mark.strokes) {
      painted.push(groupedBrushSvg(mark, width, height, color, groupedBrushOpacity));
      return;
    }
    if (kind === "freehand") {
      const path = brushStrokePath(mark.points, width, height);
      painted.push(`<g fill="none" stroke="${color}" stroke-width="${brushWidth}" stroke-opacity="${brushOpacity}"><path d="${path}" /></g>`);
      return;
    }
    const shape = guideShape(mark, width, height, strokeWidth);
    const fill = AREA_KINDS.has(kind) ? `<g fill="${color}" fill-opacity="${fillOpacity}">${shape}</g>` : "";
    painted.push(fill + `<g fill="none" stroke="#ffffff" stroke-width="${strokeWidth + 2}">${shape}</g>`
      + `<g fill="none" stroke="${color}" stroke-width="${strokeWidth}">${shape}</g>`);
  });
  // -------- 白底卡片先避让，再将引线绘制在所有文字下方 --------
  const placed = [];
  const notes = [];
  for (const { anchor, preferred, render } of await Promise.all(textNotes)) {
    const box = placeAnnotationLabel(preferred, frame, placed, Math.max(4, Math.round(shortEdge * 0.007)));
    placed.push(box);
    painted.push(textNoteLeaderSvg(anchor, box, strokeWidth));
    notes.push(render(box));
  }
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}"><g stroke-linecap="round" stroke-linejoin="round">${painted.join("")}</g>${notes.join("")}</svg>`);
}

export async function prepareEmptyRoomAnnotationGuide(source, annotations) {
  if (!annotations.length) return null;
  try {
    const image = sharp(decodeImageDataUrl(source.imageUrl), { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS });
    const { orientation } = await image.metadata();
    const resized = await image.clone().autoOrient().resize({
      width: MAX_GUIDE_DIMENSION, height: MAX_GUIDE_DIMENSION, fit: "inside", withoutEnlargement: true,
    }).png().toBuffer({ resolveWithObject: true });
    const { width: draftWidth, height: draftHeight } = resized.info;
    const bytes = await sharp(resized.data).composite([{ input: await overlaySvg(annotations, draftWidth, draftHeight) }])
      .flatten({ background: "#ffffff" }).jpeg({ quality: 90, chromaSubsampling: "4:4:4" }).toBuffer();
    const draft = bytes.toString("base64");
    const imageUrl = `data:image/jpeg;base64,${draft}`;
    const fitsRequest = draft.length <= DEFAULT_MAX_IMAGE_BASE64_BYTES;
    const guideUrl = fitsRequest ? imageUrl : await fitImageDataUrlForRequest(imageUrl);
    const guideBytes = fitsRequest ? bytes : decodeImageDataUrl(guideUrl);
    const { width, height } = fitsRequest ? resized.info : await sharp(guideBytes).metadata();
    const original = orientation > 1 ? await image.autoOrient().flatten({ background: "#ffffff" })
      .jpeg({ quality: 93 }).toBuffer({ resolveWithObject: true }) : null;
    const sourceUrl = original ? `data:image/jpeg;base64,${original.data.toString("base64")}` : source.imageUrl;
    return {
      agentSourceUrl: await fitImageDataUrlForRequest(sourceUrl),
      sourceUrl,
      sourceWidth: original?.info.width ?? source.width,
      sourceHeight: original?.info.height ?? source.height,
      width,
      height,
      imageUrl: guideUrl,
      fileName: GUIDE_NAME,
      mimeType: "image/jpeg",
      sha256: createHash("sha256").update(guideBytes).digest("hex"),
    };
  } catch (cause) {
    throw Object.assign(annotationError("无法从空房图生成标注参考，请更换有效的静态图片"), { cause });
  }
}

const formatCoordinate = ({ x, y }) => `(${Math.round(x * 10_000) / 100}%, ${Math.round(y * 10_000) / 100}%)`;

function annotationBounds(points, separator) {
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);
  return `${formatCoordinate({ x: Math.min(...xs), y: Math.min(...ys) })}${separator}${formatCoordinate({ x: Math.max(...xs), y: Math.max(...ys) })}`;
}

function brushGroupPlacement(strokes, strokeWidths) {
  if (!strokeWidths && !strokes.some(stroke => stroke.length === 1)) {
    return `at separate stroke bounds ${strokes.map(stroke => annotationBounds(stroke, "–")).join(", ")}`;
  }
  const placements = strokes.map((stroke, index) => {
    const position = stroke.length === 1 ? `dab at ${formatCoordinate(stroke[0])}` : `stroke bounds ${annotationBounds(stroke, "–")}`;
    return strokeWidths ? `${position} (brush diameter ${Math.round(strokeWidths[index] * 10_000) / 100}% of image short edge)` : position;
  });
  return `at separate painted locations ${placements.join(", ")}`;
}

function annotationDescriptions(annotations) {
  return annotations.map(({ kind, points, color, lineColor, strokes, strokeWidths, name, label }, index) => {
    if (kind === "text") {
      return [`- Text note at ${formatCoordinate(points[0])}`, ...(name ? [`Purpose / design name: ${JSON.stringify(name)}`] : []),
        `Note: ${JSON.stringify(label)}`].join(" | ");
    }
    const placement = strokes ? brushGroupPlacement(strokes, strokeWidths)
      : kind === "arrow" ? `from ${formatCoordinate(points[0])} toward ${formatCoordinate(points[1])}`
        : kind === "line" ? `along the segment between ${formatCoordinate(points[0])} and ${formatCoordinate(points[1])}`
          : `within ${annotationBounds(points, " to ")}`;
    const type = strokes ? "painted group" : kind === "freehand" ? "painted area" : kind;
    return [
      `- ${emptyRoomAnnotationColorName(index, lineColor ?? color)} ${type} ${placement}`,
      ...(name ? [`Purpose / design name: ${JSON.stringify(name)}`] : []),
      ...(label ? [`Design requirements: ${JSON.stringify(label)}`] : []),
    ].join(" | ");
  });
}

function annotationGuideContents(annotations) {
  if (!annotations.some(guideLabel)) return "colored placement marks";
  const notes = "text notes on white backgrounds";
  return annotations.some(mark => mark.kind !== "text") ? `colored placement marks and ${notes}` : notes;
}

function annotationGuideTextInstructions(annotations) {
  const notes = annotations.filter(guideLabel);
  if (!notes.length) return [];
  return [
    ...(notes.some(mark => mark.kind === "text") ? [STANDALONE_NOTE_INSTRUCTION] : []),
    ...(notes.some(mark => mark.kind !== "text") ? [SHAPE_NOTE_INSTRUCTION] : []),
    TEXT_NOTE_INSTRUCTION,
    TEXT_NOTE_LEADER_INSTRUCTION,
  ];
}

export function emptyRoomAnnotationAgentInstructions(annotations, { hasStyleReference }) {
  const contents = annotationGuideContents(annotations);
  return [
    "layout_annotations:",
    hasStyleReference
      ? `Image 1 shows the empty room with ${contents}. Image 2 provides style only.`
      : `Only one image is provided. Image 1 shows the original empty room with ${contents}.`,
    "Match each description to the mark by its color, shape and position. Interpret rectangles and closed polygons as regions, translucent brush strokes as painted areas, straight lines as edges or paths, and arrows from tail to tip. Use each mark’s name as its purpose and its design requirements as instructions for that location.",
    ...(annotations.some(mark => mark.strokes) ? [BRUSH_GROUP_INSTRUCTION] : []),
    ...(annotations.some(mark => mark.strokeWidths) ? [VARIABLE_BRUSH_INSTRUCTION] : []),
    ...annotationGuideTextInstructions(annotations),
    "The guide colors identify different marks. Choose actual room colors and materials from the user’s requirements and any style reference.",
    "In the generation prompt, express each actionable request as an object, position, direction or treatment relative to visible walls, corners, openings or other fixed features in image 1. Use the original as the authority for camera and construction geometry.",
    "The marks are visual guides. The final room image must omit all annotation strokes, overlays, outlines, arrows and annotation text.",
    "Coordinates are relative to image 1, measured rightward and downward from its top-left corner.",
    ...annotationDescriptions(annotations),
  ].join("\n");
}

export function appendEmptyRoomAnnotationInstructions(agentPrompt, annotations, { usedForImageGeneration }) {
  const contents = annotationGuideContents(annotations);
  const colorGuide = annotations.some(mark => mark.kind !== "text")
    ? " Match each description to its mark by color, shape and position. Use guide colors only to identify marks." : "";
  const instructions = [
    "Image 1 is the original empty room and controls the camera, perspective and actual structure.",
    ...(usedForImageGeneration ? [`Image 2 shows ${contents} over the same room.${colorGuide} Apply the user’s layout and placement requests to image 1.`] : []),
    ...(annotations.some(mark => mark.strokes) ? [BRUSH_GROUP_INSTRUCTION] : []),
    ...(annotations.some(mark => mark.strokeWidths) ? [VARIABLE_BRUSH_INSTRUCTION] : []),
    ...(usedForImageGeneration ? annotationGuideTextInstructions(annotations) : []),
    "Show the resulting room as a natural, unmarked image. Omit all guide strokes, area tints, outlines, arrows and annotation text.",
    "The coordinates below are positions in the original frame, measured rightward and downward from its top-left corner.",
    ...annotationDescriptions(annotations),
  ].join("\n");
  let payload;
  try { payload = JSON.parse(agentPrompt); } catch { /* 自由文本按段追加 */ }
  if (payload && typeof payload === "object") {
    const design = Array.isArray(payload) ? { design: payload } : payload;
    return JSON.stringify({ ...design, layout_annotation_requirements: instructions }, null, 2);
  }
  return `${typeof payload === "string" ? payload : agentPrompt}\n\nlayout_annotation_requirements:\n${instructions}`;
}
