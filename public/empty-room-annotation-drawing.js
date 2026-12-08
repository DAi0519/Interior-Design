/**
 * [INPUT]: 依赖归一化标注坐标和 Canvas2D 绘制上下文。
 * [OUTPUT]: 提供标注绘制、共享文字尺度、画笔采样与描边、逐笔命中与视图、限界位移及操作锚点。
 * [POS]: public 空房画板的呈现层，服务端复用画笔曲线、标注样式与限制。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export const EMPTY_ROOM_ANNOTATION_LIMITS = Object.freeze({
  maxAnnotations: 12, maxPoints: 64, maxStrokesPerColor: 12, maxBrushPoints: 32, maxNameLength: 80, maxLabelLength: 300,
});
export const EMPTY_ROOM_ANNOTATION_COLOR = "#f37021";
// 旧笔触未记录宽度时沿用原来的 4.5%。
export const EMPTY_ROOM_BRUSH_WIDTH = Object.freeze({ min: .01, max: .09, step: .005, default: .045 });
export const EMPTY_ROOM_ANNOTATION_STYLE = Object.freeze({
  fillOpacity: .22, brushOpacity: .35, groupedBrushOpacity: .65, strokeToShortSide: .006, brushToShortSide: EMPTY_ROOM_BRUSH_WIDTH.default,
  textBackground: "#ffffff", textForeground: "#202024", textSizeToShortSide: .02, textPaddingX: .5, textPaddingY: .3,
});

export function emptyRoomAnnotationTextFontSize(shortEdge) {
  return Math.max(11, Math.round(shortEdge * EMPTY_ROOM_ANNOTATION_STYLE.textSizeToShortSide));
}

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

export function annotationBounds(mark) {
  const points = mark.points ?? mark.strokes.flat();
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

export function annotationActionAnchor(mark) {
  const { right, top } = annotationBounds(mark);
  if (mark.kind === "rectangle") return { x: right, y: top };
  if (mark.kind === "line" || mark.kind === "arrow") {
    const [first, last] = mark.points;
    return first.x > last.x || first.x === last.x && first.y < last.y ? first : last;
  }
  const points = mark.points ?? mark.strokes.flat();
  const distance = point => (point.x - right) ** 2 + (point.y - top) ** 2;
  return points.reduce((nearest, point) => distance(point) < distance(nearest) ? point : nearest);
}

export function annotationTextAnchor(mark) {
  if (mark.kind === "text") return mark.points[0];
  const { left, right, top, bottom } = annotationBounds(mark);
  const center = { x: (left + right) / 2, y: (top + bottom) / 2 };
  if (mark.kind !== "polygon") return center;

  // --- 凹多边形的外框中心可能落到区域外，沿中线寻找内部跨度 ---
  const crossings = mark.points.flatMap((from, index) => {
    const to = mark.points[(index + 1) % mark.points.length];
    if ((from.y > center.y) === (to.y > center.y)) return [];
    return [from.x + (to.x - from.x) * (center.y - from.y) / (to.y - from.y)];
  }).sort((a, b) => a - b);
  let widest = 0;
  let x = center.x;
  for (let index = 0; index + 1 < crossings.length; index += 2) {
    const [start, end] = [crossings[index], crossings[index + 1]];
    if (center.x >= start && center.x <= end) return center;
    if (end - start > widest) { widest = end - start; x = (start + end) / 2; }
  }
  return { x, y: center.y };
}

export function moveAnnotation(mark, offsetX, offsetY) {
  const { left, right, top, bottom } = annotationBounds(mark);
  const dx = clamp(offsetX, -left, 1 - right);
  const dy = clamp(offsetY, -top, 1 - bottom);
  if (!dx && !dy) return mark;
  const movePoints = points => points.map(point => ({
    x: annotationCoordinate(point.x + dx), y: annotationCoordinate(point.y + dy),
  }));
  return mark.strokes ? { ...mark, strokes: mark.strokes.map(movePoints) }
    : { ...mark, points: movePoints(mark.points) };
}

export function samplePoints(points, limit) {
  if (points.length <= limit) return points;
  return Array.from({ length: limit }, (_, index) => points[Math.round(index * (points.length - 1) / (limit - 1))]);
}

export function sampleBrushPoints(points, limit, width = 1, height = 1) {
  if (points.length <= limit) return points;
  const last = points.length - 1;
  const kept = [0, last];
  const spans = [];

  function consider(first, end) {
    const start = points[first];
    const dx = (points[end].x - start.x) * width;
    const dy = (points[end].y - start.y) * height;
    const lengthSquared = dx ** 2 + dy ** 2;
    let error = 0;
    let split = first;
    for (let index = first + 1; index < end; index += 1) {
      const x = (points[index].x - start.x) * width;
      const y = (points[index].y - start.y) * height;
      const t = lengthSquared ? clamp((x * dx + y * dy) / lengthSquared, 0, 1) : 0;
      const distance = (x - dx * t) ** 2 + (y - dy * t) ** 2;
      if (distance > error) { error = distance; split = index; }
    }
    if (error > 1e-12) spans.push({ first, end, error, split });
  }

  // --- 优先保留离当前线段最远的转折，避免按事件序号跳采 ---
  consider(0, last);
  while (kept.length < limit && spans.length) {
    let best = 0;
    for (let index = 1; index < spans.length; index += 1) {
      if (spans[index].error > spans[best].error) best = index;
    }
    const [{ first, end, split }] = spans.splice(best, 1);
    kept.push(split);
    consider(first, split);
    consider(split, end);
  }
  return kept.sort((a, b) => a - b).map(index => points[index]);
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

export function brushStrokeMark(mark, index) {
  return {
    ...mark,
    strokes: [mark.strokes[index]],
    ...(mark.strokeWidths ? { strokeWidths: [mark.strokeWidths[index]] } : {}),
  };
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

export function traceBrushStroke(path, points, width, height) {
  const [first] = points;
  path.moveTo(first.x * width, first.y * height);
  if (points.length === 1) {
    path.lineTo(first.x * width + .01, first.y * height);
    return;
  }
  const rounding = Math.min(width, height) * .008;
  const trim = (dx, dy) => Math.min(.5, rounding / (Math.hypot(dx, dy) || 1));
  for (let index = 1; index < points.length - 1; index += 1) {
    const point = points[index];
    const x = point.x * width;
    const y = point.y * height;
    const before = points[index - 1];
    const after = points[index + 1];
    const inX = (before.x - point.x) * width;
    const inY = (before.y - point.y) * height;
    const outX = (after.x - point.x) * width;
    const outY = (after.y - point.y) * height;
    const incoming = trim(inX, inY);
    const outgoing = trim(outX, outY);
    path.lineTo(x + inX * incoming, y + inY * incoming);
    path.quadraticCurveTo(x, y, x + outX * outgoing, y + outY * outgoing);
  }
  const last = points.at(-1);
  path.lineTo(last.x * width, last.y * height);
}

function drawBrush(context, mark, width, height, color, selected) {
  const strokes = mark.strokes ?? [mark.points];
  const widths = mark.strokeWidths;
  const variedWidths = widths?.some(ratio => ratio !== widths[0]);
  const layer = variedWidths ? brushLayer(context.canvas) : null;
  const ink = layer ? layer.getContext("2d") : context;
  const opacity = selected ? .96 : mark.color ? EMPTY_ROOM_ANNOTATION_STYLE.groupedBrushOpacity : EMPTY_ROOM_ANNOTATION_STYLE.brushOpacity;
  const shortSide = Math.min(width, height);
  if (selected) {
    context.save();
    context.lineCap = context.lineJoin = "round";
    context.strokeStyle = "#fff";
    context.shadowColor = "rgb(28 28 32 / 60%)";
    context.shadowBlur = 3;
    strokes.forEach((points, index) => {
      context.beginPath();
      traceBrushStroke(context, points, width, height);
      context.lineWidth = emptyRoomBrushPixelWidth(shortSide, widths?.[index]) + 4;
      context.stroke();
    });
    context.restore();
  }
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
      traceBrushStroke(ink, points, width, height);
      ink.lineWidth = emptyRoomBrushPixelWidth(shortSide, widths[index]);
      ink.stroke();
    });
  } else {
    strokes.forEach(points => traceBrushStroke(ink, points, width, height));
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

export function drawMark(context, mark, width, height, { draft = false, hover, color, selected = false }) {
  if (mark.kind === "text") return;
  if (mark.kind === "freehand") return drawBrush(context, mark, width, height, color, selected);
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
    context.lineWidth = strokeWidth + (selected ? 5 : 2);
    if (selected) {
      context.shadowColor = "rgb(28 28 32 / 60%)";
      context.shadowBlur = 3;
    }
    context.stroke();
    context.shadowBlur = 0;
    context.strokeStyle = color;
    context.lineWidth = strokeWidth + (selected ? 1 : 0);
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
  if (mark.kind === "freehand") {
    return mark.strokes ? hitBrushStroke(mark, point, width, height) >= 0
      : hitFreehandPath(mark.points, point, width, height, mark.strokeWidths?.[0]);
  }
  if (mark.kind === "rectangle") {
    const [start, end] = mark.points;
    return point.x >= Math.min(start.x, end.x) && point.x <= Math.max(start.x, end.x)
      && point.y >= Math.min(start.y, end.y) && point.y <= Math.max(start.y, end.y);
  }
  return hitPath(mark.points, point, width, height, mark.kind === "polygon", 8);
}

export function hitBrushStroke(mark, point, width, height) {
  return mark.strokes?.findLastIndex((points, index) =>
    hitFreehandPath(points, point, width, height, mark.strokeWidths?.[index])) ?? -1;
}

function hitFreehandPath(points, point, width, height, strokeWidth) {
  const radius = Math.max(8, emptyRoomBrushPixelWidth(Math.min(width, height), strokeWidth) / 2);
  return hitPath(points, point, width, height, false, radius);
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
