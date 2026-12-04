/**
 * [INPUT]: 依赖归一化标注坐标和 Canvas2D 绘制上下文。
 * [OUTPUT]: 提供共享标注上限、色板、逐笔宽度、文字样式、几何绘制和命中判断。
 * [POS]: public 空房画板的几何呈现层，服务端复用标注颜色与限制。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export const EMPTY_ROOM_ANNOTATION_LIMITS = Object.freeze({
  maxAnnotations: 12, maxPoints: 64, maxStrokesPerColor: 12, maxBrushPoints: 32, maxNameLength: 80, maxLabelLength: 300,
});
export const EMPTY_ROOM_ANNOTATION_COLOR = "#f37021";
export const EMPTY_ROOM_BRUSH_WIDTH = Object.freeze({ min: .01, max: .09, step: .005, default: .045 });
export const EMPTY_ROOM_ANNOTATION_STYLE = Object.freeze({
  fillOpacity: .22, brushOpacity: .35, groupedBrushOpacity: .65, strokeToShortSide: .006, brushToShortSide: EMPTY_ROOM_BRUSH_WIDTH.default,
  textBackground: "#fff4b8", textForeground: "#202024", textSizeToShortSide: .032,
});
export const EMPTY_ROOM_BRUSH_COLORS = Object.freeze([
  { id: "orange", label: "橙色", hex: "#ff7a18" },
  { id: "teal", label: "青色", hex: "#00d7a7" },
  { id: "blue", label: "蓝色", hex: "#45a8ff" },
  { id: "yellow", label: "黄色", hex: "#ffdb2d" },
  { id: "purple", label: "紫色", hex: "#cd86ff" },
]);

const MARK_COLORS = [
  { id: "orange", hex: EMPTY_ROOM_ANNOTATION_COLOR },
  { id: "teal", hex: "#4cafa5" },
  { id: "slate blue", hex: "#7497c5" },
  { id: "ochre", hex: "#d6b855" },
  { id: "lavender", hex: "#aa87bb" },
  { id: "muted green", hex: "#83a86b" },
];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function annotationCoordinate(value) {
  return Math.round(clamp(value, 0, 1) * 10000) / 10000;
}

export function samplePoints(points, limit) {
  if (points.length <= limit) return points;
  return Array.from({ length: limit }, (_, index) => points[Math.round(index * (points.length - 1) / (limit - 1))]);
}

export function polygonHasArea(points) {
  const [start, direction] = points;
  return points.length >= 3 && points.some(point => Math.abs(
    (direction.x - start.x) * (point.y - start.y) - (direction.y - start.y) * (point.x - start.x),
  ) > 1e-9);
}

function annotationColor(index, color) {
  return EMPTY_ROOM_BRUSH_COLORS.find(({ id }) => id === color) ?? MARK_COLORS[index % MARK_COLORS.length];
}

export function emptyRoomAnnotationColor(index, color) {
  return annotationColor(index, color).hex;
}

export function emptyRoomAnnotationColorName(index, color) {
  return annotationColor(index, color).id;
}

export function emptyRoomBrushPixelWidth(shortSide, ratio = EMPTY_ROOM_BRUSH_WIDTH.default) {
  return Math.max(5, shortSide * EMPTY_ROOM_BRUSH_WIDTH.default) * (ratio / EMPTY_ROOM_BRUSH_WIDTH.default);
}

// --- Canvas 绘制 ---
const brushLayers = new WeakMap();

function brushLayer(canvas) {
  let layer = brushLayers.get(canvas);
  if (!layer) {
    layer = canvas.ownerDocument.createElement("canvas");
    brushLayers.set(canvas, layer);
  }
  if (layer.width !== canvas.width) layer.width = canvas.width;
  if (layer.height !== canvas.height) layer.height = canvas.height;
  return layer;
}

function appendStroke(context, points, width, height) {
  const [first, ...rest] = points;
  context.moveTo(first.x * width, first.y * height);
  for (const { x, y } of rest) context.lineTo(x * width, y * height);
  if (!rest.length) context.lineTo(first.x * width + .01, first.y * height);
}

function drawBrush(context, mark, width, height, color) {
  const strokes = mark.strokes ?? [mark.points];
  const widths = mark.strokeWidths;
  const variedWidths = widths?.some(ratio => ratio !== widths[0]);
  const layer = variedWidths ? brushLayer(context.canvas) : null;
  const ink = layer ? layer.getContext("2d") : context;
  const opacity = mark.color ? EMPTY_ROOM_ANNOTATION_STYLE.groupedBrushOpacity : EMPTY_ROOM_ANNOTATION_STYLE.brushOpacity;
  const shortSide = Math.min(width, height);
  ink.save();
  if (layer) {
    ink.resetTransform();
    ink.clearRect(0, 0, layer.width, layer.height);
    ink.setTransform(layer.width / width, 0, 0, layer.height / height, 0, 0);
  }
  ink.lineCap = "round";
  ink.lineJoin = "round";
  ink.strokeStyle = color;
  ink.globalAlpha = layer ? 1 : opacity;
  ink.beginPath();
  if (layer) {
    strokes.forEach((points, index) => {
      ink.beginPath();
      appendStroke(ink, points, width, height);
      ink.lineWidth = emptyRoomBrushPixelWidth(shortSide, widths[index]);
      ink.stroke();
    });
  } else {
    strokes.forEach(points => appendStroke(ink, points, width, height));
    ink.lineWidth = emptyRoomBrushPixelWidth(shortSide, widths?.[0]);
    ink.stroke();
  }
  ink.restore();
  if (layer) {
    context.save();
    context.globalAlpha = opacity;
    context.drawImage(layer, 0, 0, width, height);
    context.restore();
  }
}

export function drawMark(context, mark, width, height, { draft = false, hover, color }) {
  if (mark.kind === "text") return;
  if (mark.kind === "freehand") return drawBrush(context, mark, width, height, color);
  const points = mark.points.map(({ x, y }) => ({ x: x * width, y: y * height }));
  if (hover) points.push({ x: hover.x * width, y: hover.y * height });
  const [start, end] = points;
  const shorterSide = Math.min(width, height);
  const strokeWidth = Math.max(2, shorterSide * EMPTY_ROOM_ANNOTATION_STYLE.strokeToShortSide);
  const closed = mark.kind === "rectangle" || mark.kind === "polygon" && !draft;
  context.save();
  context.lineCap = "round";
  context.lineJoin = "round";
  context.beginPath();
  if (mark.kind === "rectangle" && end) {
    context.rect(Math.min(start.x, end.x), Math.min(start.y, end.y), Math.abs(end.x - start.x), Math.abs(end.y - start.y));
  } else {
    context.moveTo(start.x, start.y);
    for (const { x, y } of points.slice(1)) context.lineTo(x, y);
    if (mark.kind === "arrow" && end) {
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const head = Math.min(13, Math.hypot(end.x - start.x, end.y - start.y) * .38);
      context.moveTo(end.x - head * Math.cos(angle - Math.PI / 6), end.y - head * Math.sin(angle - Math.PI / 6));
      context.lineTo(end.x, end.y);
      context.lineTo(end.x - head * Math.cos(angle + Math.PI / 6), end.y - head * Math.sin(angle + Math.PI / 6));
    }
  }
  if (closed && end) {
    context.closePath();
    context.fillStyle = color;
    context.globalAlpha = EMPTY_ROOM_ANNOTATION_STYLE.fillOpacity;
    context.fill();
    context.globalAlpha = 1;
  }
  if (end) {
    context.strokeStyle = "#fff";
    context.lineWidth = strokeWidth + 2;
    context.stroke();
    context.strokeStyle = color;
    context.lineWidth = strokeWidth;
    context.stroke();
  }
  if (mark.kind === "polygon" && draft) {
    context.fillStyle = color;
    for (const { x, y } of points.slice(0, mark.points.length)) {
      context.beginPath();
      context.arc(x, y, 3, 0, Math.PI * 2);
      context.fill();
    }
  }
  context.restore();
}

export function drawKeyboardCursor(context, cursor, width, height) {
  const x = cursor.x * width;
  const y = cursor.y * height;
  context.beginPath();
  context.moveTo(x - 7, y);
  context.lineTo(x + 7, y);
  context.moveTo(x, y - 7);
  context.lineTo(x, y + 7);
  context.strokeStyle = "#fff";
  context.lineWidth = 4;
  context.stroke();
  context.strokeStyle = "#202024";
  context.lineWidth = 1.5;
  context.stroke();
}

export function hitMark(mark, point, width, height) {
  if (mark.kind === "text") return false;
  const paths = mark.strokes ?? [mark.points];
  if (mark.kind === "rectangle") {
    const [start, end] = paths[0];
    return point.x >= Math.min(start.x, end.x) && point.x <= Math.max(start.x, end.x)
      && point.y >= Math.min(start.y, end.y) && point.y <= Math.max(start.y, end.y);
  }
  return paths.some((points, index) => {
    const radius = mark.kind === "freehand"
      ? Math.max(8, emptyRoomBrushPixelWidth(Math.min(width, height), mark.strokeWidths?.[index]) / 2)
      : 8;
    return hitPath(points, point, width, height, mark.kind === "polygon", radius);
  });
}

function hitPath(points, point, width, height, closed, radius) {
  if (points.length === 1) {
    const [dot] = points;
    return Math.hypot((point.x - dot.x) * width, (point.y - dot.y) * height) <= radius;
  }
  let inside = false;
  for (let index = closed ? 0 : 1; index < points.length; index += 1) {
    const from = points[index - 1] || points.at(-1);
    const to = points[index];
    if (closed && (from.y > point.y) !== (to.y > point.y)
      && point.x < from.x + (to.x - from.x) * (point.y - from.y) / (to.y - from.y)) inside = !inside;
    const dx = (to.x - from.x) * width;
    const dy = (to.y - from.y) * height;
    const x = (point.x - from.x) * width;
    const y = (point.y - from.y) * height;
    const position = clamp((x * dx + y * dy) / (dx ** 2 + dy ** 2 || 1), 0, 1);
    if (Math.hypot(x - dx * position, y - dy * position) <= radius) return true;
  }
  return inside;
}
