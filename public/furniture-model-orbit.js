/**
 * [INPUT]: 依赖家具取景器的机位和实时绘制能力、预览图及 Pointer Events
 * [OUTPUT]: 提供 bindFurnitureModelOrbit，处理平滑跟手、视口尺寸同步、短收尾、键盘微调及取消并提交最终机位
 * [POS]: public 的家具三维取景手势，由家具工作区管理实际送图
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const KEY_DELTAS = Object.freeze({ ArrowLeft: [5, 0], ArrowRight: [-5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] });
const DRAG_THRESHOLD = { mouse: 2, touch: 8, pen: 5 };
const FOLLOW_TIME_MS = 17;
const MAX_SETTLE_MS = 80;
const REST_TOLERANCE_DEGREES = 0.12;

export function bindFurnitureModelOrbit({ frame, image, getView, onDragState, onCommit, onError }) {
  const window = frame.ownerDocument.defaultView;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let gesture = null;
  let animation = null;
  let suppressClick = false;

  // --- 网格视口跟随指针，收尾只追到松手的机位 ---
  function finish(commit) {
    const current = gesture;
    gesture = null;
    if (!current?.target) return;
    if (animation !== null) window.cancelAnimationFrame(animation);
    animation = null;
    frame.classList.remove("is-orbiting");
    try {
      if (commit) onCommit(current.renderer.normalizeOrbit(current.target));
    } finally {
      onDragState(false);
    }
  }

  function draw(timestamp) {
    animation = null;
    const current = gesture;
    if (!current?.target) return;
    const { renderer, settings, shown, target, releasedAt } = current;
    const dyaw = target.yaw - shown.yaw;
    const dpitch = target.pitch - shown.pitch;
    const atTarget = reducedMotion.matches || Math.hypot(dyaw, dpitch) <= REST_TOLERANCE_DEGREES
      || (releasedAt !== null && timestamp - releasedAt >= MAX_SETTLE_MS);
    const elapsed = current.lastFrame === null ? FOLLOW_TIME_MS : Math.min(32, timestamp - current.lastFrame);
    const progress = 1 - Math.exp(-elapsed / FOLLOW_TIME_MS);
    current.shown = atTarget ? target : { yaw: shown.yaw + dyaw * progress, pitch: shown.pitch + dpitch * progress };
    current.lastFrame = timestamp;
    try {
      renderer.renderPreview({ ...settings, freeView: current.shown });
    } catch (error) {
      finish(false);
      onError(error);
      return;
    }
    if (!atTarget) animation = window.requestAnimationFrame(draw);
    else if (releasedAt !== null) finish(true);
    else current.lastFrame = null;
  }

  function updateTarget(event, current) {
    const { start, renderer, sensitivity, x, y } = current;
    const yaw = start.yaw - (event.clientX - x) * sensitivity;
    const pitch = start.pitch + (event.clientY - y) * sensitivity / 2;
    // --- 插值保留连续水平角，渲染和提交时再折回一圈 ---
    current.target = { yaw, pitch: renderer.normalizeOrbit({ yaw, pitch }).pitch };
    animation ??= window.requestAnimationFrame(draw);
  }

  frame.addEventListener("pointerdown", event => {
    if (gesture?.id != null || !event.isPrimary || event.button !== 0) return;
    const settling = gesture?.releasedAt != null;
    suppressClick = settling;
    const view = getView();
    if (!view) return;
    const start = settling ? gesture.shown : view.renderer.getOrbit(view.settings);
    if (settling) frame.setPointerCapture(event.pointerId);
    gesture = {
      ...view, id: event.pointerId, x: event.clientX, y: event.clientY, start,
      shown: start, target: settling ? start : null, releasedAt: null, lastFrame: null,
      sensitivity: 180 / Math.max(300, Math.min(frame.clientWidth, frame.clientHeight)),
    };
  });

  frame.addEventListener("pointermove", event => {
    const current = gesture;
    if (event.pointerId !== current?.id) return;
    if (!current.target) {
      const dx = event.clientX - current.x;
      const dy = event.clientY - current.y;
      const distance = Math.hypot(dx, dy);
      const threshold = DRAG_THRESHOLD[event.pointerType] ?? DRAG_THRESHOLD.mouse;
      if (distance < threshold) return;
      current.x += dx * threshold / distance;
      current.y += dy * threshold / distance;
      frame.setPointerCapture(event.pointerId);
      suppressClick = true;
      frame.classList.add("is-orbiting");
      onDragState(true);
    }
    updateTarget(event, current);
  });

  frame.addEventListener("pointerup", event => {
    const current = gesture;
    if (event.pointerId !== current?.id) return;
    if (!current.target) {
      finish(false);
      return;
    }
    updateTarget(event, current);
    current.id = null;
    current.releasedAt = window.performance.now();
    if (reducedMotion.matches) finish(true);
  });
  frame.addEventListener("pointercancel", event => {
    if (event.pointerId === gesture?.id) finish(false);
  });
  frame.addEventListener("lostpointercapture", event => {
    if (event.target === frame && event.pointerId === gesture?.id) finish(false);
  });
  frame.addEventListener("pointerleave", event => {
    if (event.pointerId === gesture?.id && !gesture.target) finish(false);
  });
  window.addEventListener("blur", () => finish(gesture?.releasedAt != null));

  // --- 单击仍打开放大图，方向键可精调同一个送图机位 ---
  frame.addEventListener("click", event => {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true });
  image.addEventListener("keydown", event => {
    if (event.key === "Escape" && gesture?.target) {
      event.preventDefault();
      finish(false);
      return;
    }
    if (!Object.hasOwn(KEY_DELTAS, event.key) || gesture) return;
    const view = getView();
    if (!view) return;
    event.preventDefault();
    if (event.repeat) return;
    const { renderer, settings } = view;
    const { yaw, pitch } = renderer.getOrbit(settings);
    const [dx, dy] = KEY_DELTAS[event.key];
    const orbit = renderer.normalizeOrbit({ yaw: yaw + dx, pitch: pitch + dy });
    if (orbit.yaw !== yaw || orbit.pitch !== pitch) onCommit(orbit);
  });

  return {
    resize(viewport) {
      if (!gesture) return;
      gesture.settings.viewport = viewport;
      if (gesture.target) animation ??= window.requestAnimationFrame(draw);
    },
  };
}
