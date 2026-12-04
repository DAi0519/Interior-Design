/**
 * [INPUT]: 依赖前端画板几何与文本上限、标记颜色与样式、可信原图及 sharp 图片解码和合成
 * [OUTPUT]: 提供多边形/矩形/涂色/画线及旧箭头准入、编号导引图与用途和设计要求分开的 Agent / 生图输入约定
 * [POS]: src 空房设计的可选空间标注处理层，被任务入队和设计工作流消费
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createHash } from "node:crypto";
import sharp from "sharp";
import { emptyRoomAnnotationColor, EMPTY_ROOM_ANNOTATION_LIMITS, EMPTY_ROOM_ANNOTATION_STYLE } from "../public/empty-room-annotation.js";
import { decodeImageDataUrl, DEFAULT_MAX_IMAGE_BASE64_BYTES, fitImageDataUrlForRequest } from "./image-artifact.mjs";

const MIN_POINTS = new Map([["rectangle", 2], ["polygon", 3], ["freehand", 2], ["line", 2], ["arrow", 2]]);
const AREA_KINDS = new Set(["rectangle", "polygon"]);
const MAX_INPUT_PIXELS = 64_000_000;
const MAX_GUIDE_DIMENSION = 1600;
const GUIDE_NAME = "empty-room-annotation-guide.jpg";
export const EMPTY_ROOM_ANNOTATION_VERSION = 2;

function annotationError(message) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

export function normalizeEmptyRoomAnnotations(input, featureMode = input?.featureMode) {
  const annotations = input?.emptyRoomAnnotations;
  if (annotations === undefined) return [];
  if (featureMode !== "emptyRoom" || input.designScenario !== undefined) {
    throw annotationError("画板标注仅支持空房设计");
  }
  const { maxAnnotations, maxPoints, maxNameLength, maxLabelLength } = EMPTY_ROOM_ANNOTATION_LIMITS;
  if (!Array.isArray(annotations) || annotations.length > maxAnnotations) {
    throw annotationError(`空房画板最多支持 ${maxAnnotations} 条标注`);
  }

  return annotations.map((annotation) => {
    const { kind, points, name = "", label = "" } = annotation || {};
    const minimum = MIN_POINTS.get(kind);
    const maximum = kind === "polygon" || kind === "freehand" ? maxPoints : minimum;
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
    if (!hasVisibleGeometry(kind, vertices)) throw annotationError("空房画板标注需要有效的绘制范围");
    if (typeof name !== "string" || name.trim().length > maxNameLength) {
      throw annotationError(`每条标注的用途 / 设计名称最多 ${maxNameLength} 字`);
    }
    if (typeof label !== "string" || label.trim().length > maxLabelLength) {
      throw annotationError(`每条标注的具体设计要求最多 ${maxLabelLength} 字`);
    }
    return { kind, points: vertices, ...(name.trim() ? { name: name.trim() } : {}), label: label.trim() };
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

function guideGeometry({ kind, points }, width, height, strokeWidth) {
  const vertices = points.map(({ x, y }) => [x * width, y * height]);
  const [[x, y], [endX, endY]] = vertices;
  if (kind === "rectangle") {
    const left = Math.min(x, endX);
    const top = Math.min(y, endY);
    return { kind, x: left, y: top, shape: `<rect x="${left}" y="${top}" width="${Math.abs(endX - x)}" height="${Math.abs(endY - y)}" />` };
  }
  const pathPoints = vertices.map(point => point.join(",")).join(" ");
  if (kind === "polygon") return { kind, x, y, shape: `<polygon points="${pathPoints}" />` };
  const polyline = `<polyline points="${pathPoints}" />`;
  if (kind !== "arrow") return { kind, x, y, shape: polyline };

  const angle = Math.atan2(endY - y, endX - x);
  const length = Math.min(strokeWidth * 4, Math.hypot(endX - x, endY - y) * 0.35);
  const wings = [angle + Math.PI / 6, angle - Math.PI / 6].map((direction) =>
    `${endX - Math.cos(direction) * length},${endY - Math.sin(direction) * length}`);
  return { kind, x, y, shape: `${polyline}<polyline points="${wings[0]} ${endX},${endY} ${wings[1]}" />` };
}

function overlaySvg(annotations, width, height) {
  const shortEdge = Math.min(width, height);
  const { fillOpacity, brushOpacity, strokeToShortSide, brushToShortSide } = EMPTY_ROOM_ANNOTATION_STYLE;
  const strokeWidth = Math.max(2, shortEdge * strokeToShortSide);
  const brushWidth = Math.max(5, shortEdge * brushToShortSide);
  const radius = Math.min(shortEdge / 3, Math.max(8, shortEdge / 55));
  const shapes = annotations.map(mark => guideGeometry(mark, width, height, strokeWidth));
  const painted = shapes.map(({ shape, kind }, index) => {
    const color = emptyRoomAnnotationColor(index);
    if (kind === "freehand") {
      return `<g fill="none" stroke="${color}" stroke-width="${brushWidth}" stroke-opacity="${brushOpacity}">${shape}</g>`;
    }
    const fill = AREA_KINDS.has(kind) ? `<g fill="${color}" fill-opacity="${fillOpacity}">${shape}</g>` : "";
    return fill + `<g fill="none" stroke="#ffffff" stroke-width="${strokeWidth + 2}">${shape}</g>`
      + `<g fill="none" stroke="${color}" stroke-width="${strokeWidth}">${shape}</g>`;
  }).join("");
  const badges = shapes.map(({ x, y }, index) => {
    const color = emptyRoomAnnotationColor(index);
    const cx = Math.max(radius + 1, Math.min(width - radius - 1, x + radius));
    const cy = Math.max(radius + 1, Math.min(height - radius - 1, y - radius));
    return `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${color}" stroke="#ffffff" stroke-width="${strokeWidth / 2}" />`
      + `<text x="${cx}" y="${cy + radius * 0.38}" text-anchor="middle" font-family="sans-serif" font-size="${radius * 1.15}" font-weight="700" fill="#1a1a1a">${index + 1}</text>`;
  }).join("");
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><g stroke-linecap="round" stroke-linejoin="round">${painted}</g>${badges}</svg>`);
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
    const bytes = await sharp(resized.data).composite([{ input: overlaySvg(annotations, draftWidth, draftHeight) }])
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

function annotationDescriptions(annotations) {
  return annotations.map(({ kind, points, name, label }, index) => {
    const format = ({ x, y }) => `(${Math.round(x * 100)}%, ${Math.round(y * 100)}%)`;
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    const placement = kind === "arrow" ? `from ${format(points[0])} toward ${format(points[1])}`
      : kind === "line" ? `along the segment between ${format(points[0])} and ${format(points[1])}`
        : `within ${format({ x: Math.min(...xs), y: Math.min(...ys) })} to ${format({ x: Math.max(...xs), y: Math.max(...ys) })}`;
    const type = kind === "freehand" ? "painted area" : kind;
    return [
      `${index + 1}. ${type} ${placement}`,
      ...(name ? [`Purpose / design name: ${JSON.stringify(name)}`] : []),
      ...(label ? [`Design requirements: ${JSON.stringify(label)}`] : []),
    ].join(" | ");
  });
}

export function emptyRoomAnnotationAgentInstructions(annotations, { hasStyleReference }) {
  return [
    "layout_annotations:",
    hasStyleReference
      ? "Image 1 shows the empty room with numbered user marks. Image 2 provides style only."
      : "Image 1 is the original empty room. Image 2 is the same room with numbered user marks.",
    "Interpret rectangles and closed polygons as regions, translucent brush strokes as painted areas, straight lines as edges or paths, and arrows from tail to tip. Use each mark’s name as its purpose and its design requirements as instructions for that location.",
    "The guide colors identify different marks. Choose actual room colors and materials from the user’s requirements and any style reference.",
    "In the generation prompt, express each actionable request as an object, position, direction or treatment relative to visible walls, corners, openings or other fixed features in image 1. Use the original as the authority for camera and construction geometry.",
    "The marks are visual guides. The final room image must omit all annotation strokes, overlays, outlines, arrows, badges, numbers and annotation text.",
    "Coordinates are relative to image 1, measured rightward and downward from its top-left corner.",
    ...annotationDescriptions(annotations),
  ].join("\n");
}

export function appendEmptyRoomAnnotationInstructions(agentPrompt, annotations, { usedForImageGeneration }) {
  const instructions = [
    "Image 1 is the original empty room and controls the camera, perspective and actual structure.",
    ...(usedForImageGeneration ? ["Image 2 shows numbered, color-coded placement guides over the same room. The colors identify marks. Apply the user’s layout and placement requests to image 1."] : []),
    "Show the resulting room as a natural, unmarked image. Omit all guide strokes, area tints, outlines, arrows, badges, numbers and annotation text.",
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
