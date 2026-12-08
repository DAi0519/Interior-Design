/**
 * [INPUT]: 依赖原图尺寸、文字标签的像素尺寸、首选位置及已占用标签框。
 * [OUTPUT]: 提供原图内的标签避让和引线端点计算，保留原始标注锚点。
 * [POS]: public 空房文字排版的纯几何层，由画板和服务端导引图共用。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

function fit(value, size, extent) {
  return Math.max(0, Math.min(value, extent - size));
}

const POSITION_EPSILON = 0.000001;

function overlapArea(box, occupied, gap) {
  let area = 0;
  for (const other of occupied) {
    const width = Math.min(box.x + box.width, other.x + other.width + gap) - Math.max(box.x, other.x - gap);
    const height = Math.min(box.y + box.height, other.y + other.height + gap) - Math.max(box.y, other.y - gap);
    if (width > POSITION_EPSILON && height > POSITION_EPSILON) area += width * height;
  }
  return area;
}

export function placeAnnotationLabel(box, bounds, occupied, gap = 6) {
  const { width, height } = box;
  const fitX = x => fit(x, width, bounds.width);
  const fitY = y => fit(y, height, bounds.height);
  const preferred = { x: fitX(box.x), y: fitY(box.y), width, height };
  let best = preferred;
  let bestOverlap = overlapArea(preferred, occupied, gap);
  if (!bestOverlap) return best;

  // --- 检查其他标签的四侧及画幅边缘。重叠面积相同时优先靠近原锚点 ---
  const xs = new Set([preferred.x, 0, fitX(bounds.width)]);
  const ys = new Set([preferred.y, 0, fitY(bounds.height)]);
  for (const other of occupied) {
    xs.add(fitX(other.x - width - gap));
    xs.add(fitX(other.x + other.width + gap));
    ys.add(fitY(other.y - height - gap));
    ys.add(fitY(other.y + other.height + gap));
  }
  let bestDistance = 0;
  for (const x of xs) {
    for (const y of ys) {
      const candidate = { x, y, width, height };
      const overlap = overlapArea(candidate, occupied, gap);
      const distance = (x - preferred.x) ** 2 + (y - preferred.y) ** 2;
      if (overlap < bestOverlap || overlap === bestOverlap && distance < bestDistance) {
        best = candidate;
        bestOverlap = overlap;
        bestDistance = distance;
      }
    }
  }
  if (gap && bestOverlap && overlapArea(best, occupied, 0)) return placeAnnotationLabel(box, bounds, occupied, 0);
  return best;
}

export function annotationLabelLeader(anchor, box) {
  const x = box.x + fit(anchor.x - box.x, 0, box.width);
  const y = box.y + fit(anchor.y - box.y, 0, box.height);
  return Math.hypot(x - anchor.x, y - anchor.y) > 1 ? { x, y } : null;
}
