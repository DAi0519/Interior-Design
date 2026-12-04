/**
 * [INPUT]: 依赖已上传原图的浏览器 URL、归一化标注草稿、可选的工作区容器和实时回调、Canvas2D，以及首页备用的原生 Dialog。
 * [OUTPUT]: 提供 createEmptyRoomAnnotationBoard、底部工具栏、侧边标注检查浮层，以及共享标注上限与绘制色。工作区实时更新草稿，首页弹层支持应用或取消。
 * [POS]: public 的空房设计预处理画板，只绘制透明标注层，不读写上传原图的字节。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export const EMPTY_ROOM_ANNOTATION_LIMITS = Object.freeze({ maxAnnotations: 12, maxPoints: 64, maxNameLength: 80, maxLabelLength: 300 });
export const EMPTY_ROOM_ANNOTATION_COLOR = "#f37021";
export const EMPTY_ROOM_ANNOTATION_STYLE = Object.freeze({ fillOpacity: .22, brushOpacity: .35, strokeToShortSide: .006, brushToShortSide: .045 });

const { maxAnnotations, maxPoints, maxNameLength, maxLabelLength } = EMPTY_ROOM_ANNOTATION_LIMITS;
const MARK_COLORS = [EMPTY_ROOM_ANNOTATION_COLOR, "#4cafa5", "#7497c5", "#d6b855", "#aa87bb", "#83a86b"];
const TOOL_LABELS = Object.freeze({ select: "选择", polygon: "多边形", rectangle: "矩形", freehand: "涂色", line: "画线" });
const CONTROL_ICONS = Object.freeze({
  select: '<path d="m4 3 11 8-5 .8-2.5 4.5z"/>',
  polygon: '<path d="m5 14 1.5-8 8-2.5 2 9-5.5 3.5z"/><path d="M5 14h.01M6.5 6h.01M14.5 3.5h.01M16.5 12.5h.01M11 16h.01" stroke-width="2.8"/>',
  rectangle: '<rect x="4" y="4.5" width="12" height="11" rx="1.2"/>',
  freehand: '<path d="m8.5 11 5.8-6.5a1.6 1.6 0 0 1 2.2 2.2L10 12.5M8.5 11l1.5 1.5c.4 1.6-.2 2.9-1.4 3.5-1.3.6-2.8 0-4.4.5.8-.8.6-2.1 1-3.2.5-1.6 1.8-2.3 3.3-2.3Z"/>',
  line: '<path d="m5.5 14.5 9-9"/><circle cx="4.5" cy="15.5" r="1.4"/><circle cx="15.5" cy="4.5" r="1.4"/>',
  undo: '<path d="m7 5-3.5 3.5L7 12m-3.5-3.5h8a3.5 3.5 0 0 1 0 7H10"/>',
  panel: '<rect x="3.5" y="4" width="13" height="12" rx="1.5"/><path d="M11 4v12m2.9-8H14m-.1 4H14"/>',
});
const LEGACY_ARROW_LABEL = "箭头";
const TOOL_HINTS = Object.freeze({ select: "点选图上的标注，查看或修改设计要求。", rectangle: "拖动框出区域。", polygon: "依次点击顶点，点回起点、双击或选择完成多边形。", freehand: "按住并拖动，为要布置的区域涂色。", line: "拖动绘制直线。" });
const MAX_DRAFT_POINTS = 1024;
const MAX_UNDO_STEPS = 50;
const PANEL_HOVER_GRACE_MS = 140;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
let nextBoardId = 0;

export function emptyRoomAnnotationColor(index) {
  return MARK_COLORS[index % MARK_COLORS.length];
}

function coordinate(value) {
  return Math.round(clamp(value, 0, 1) * 10000) / 10000;
}

function samplePoints(points, limit) {
  if (points.length <= limit) return points;
  return Array.from({ length: limit }, (_, index) => points[Math.round(index * (points.length - 1) / (limit - 1))]);
}

function polygonHasArea(points) {
  const [start, direction] = points;
  return points.length >= 3 && points.some(point => Math.abs(
    (direction.x - start.x) * (point.y - start.y) - (direction.y - start.y) * (point.x - start.x),
  ) > 1e-9);
}

function controlIcon(key) {
  return `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${CONTROL_ICONS[key]}</svg>`;
}

function createEditor(host, live) {
  const inline = Boolean(host);
  const id = `emptyRoomAnnotation${++nextBoardId}`;
  const editor = document.createElement(inline ? "section" : "dialog");
  editor.className = `empty-room-annotation-editor empty-room-annotation-${inline ? "inline" : "dialog"}`;
  if (inline) {
    editor.hidden = true;
    editor.tabIndex = -1;
    editor.setAttribute("aria-label", "空房标注");
    host.classList.add("empty-room-annotation-host");
  } else editor.setAttribute("aria-labelledby", `${id}Title`);
  editor.innerHTML = `
    ${inline ? "" : `<header class="empty-room-annotation-header">
      <h2 id="${id}Title">空房标注</h2>
      <button type="button" data-annotation-close aria-label="关闭画板" title="关闭画板">
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 5l10 10m0-10L5 15"/></svg>
      </button>
    </header>`}
    <div class="empty-room-annotation-body">
      <div class="empty-room-annotation-stage">
        <span data-annotation-loading role="status">正在读取原图…</span>
        <div class="empty-room-annotation-frame" hidden>
          <img alt="空房原图" draggable="false">
          <canvas tabindex="0" aria-label="空房标注画布" aria-describedby="${id}Hint ${id}KeyboardHint"></canvas>
        </div>
      </div>
      <div class="empty-room-annotation-side">
        <button type="button" data-annotation-panel-trigger aria-label="标注列表" aria-controls="${id}Notes" aria-expanded="false" title="标注列表">
          ${controlIcon("panel")}<span data-annotation-panel-count aria-hidden="true">0</span>
        </button>
        <aside class="empty-room-annotation-notes" id="${id}Notes" aria-labelledby="${id}NotesTitle" hidden>
          <div class="empty-room-annotation-notes-header">
            <div class="empty-room-annotation-notes-title">
              <h3 id="${id}NotesTitle">标注</h3>
              <output data-annotation-count aria-label="标注数量" aria-live="off"></output>
            </div>
            <div class="empty-room-annotation-panel-actions" role="group" aria-label="标注显示与清理">
              <button type="button" data-annotation-toggle>隐藏标注</button>
              <button type="button" data-annotation-clear>清空</button>
            </div>
          </div>
          <p data-annotation-empty>绘制区域或线条后，可为标注输入设计要求。</p>
          <ol class="empty-room-annotation-list"></ol>
          <div class="empty-room-annotation-inspector" hidden>
            <label>用途 / 设计名称<input type="text" maxlength="${maxNameLength}" data-annotation-field="name"></label>
            <label>具体设计要求<textarea rows="3" maxlength="${maxLabelLength}" data-annotation-field="label"></textarea></label>
            <button type="button" data-annotation-delete>删除标注</button>
          </div>
        </aside>
      </div>
    </div>
    <footer class="empty-room-annotation-footer">
      <button type="button" data-annotation-finish hidden>完成多边形</button>
      <div class="empty-room-annotation-toolbar">
        <div class="empty-room-annotation-tools" role="group" aria-label="绘制工具">
          ${Object.entries(TOOL_LABELS).map(([tool, label]) => `<button type="button" data-annotation-tool="${tool}" aria-pressed="false" aria-label="${label}">${controlIcon(tool)}<span class="empty-room-annotation-tool-label" aria-hidden="true">${label}</span></button>`).join("")}
        </div>
        <div class="empty-room-annotation-actions" role="group" aria-label="修改标注">
          <button type="button" data-annotation-undo aria-label="撤销" aria-keyshortcuts="Control+Z Meta+Z">${controlIcon("undo")}<span class="empty-room-annotation-tool-label" aria-hidden="true">撤销</span></button>
        </div>
      </div>
      <p id="${id}Hint" data-annotation-hint aria-live="polite"></p>
      <p class="empty-room-annotation-sr-only" id="${id}KeyboardHint">用方向键移动光标，Shift 加速。空格选择标注、开始或结束拖绘，或添加多边形顶点，Enter 完成多边形，Escape 取消正在绘制的标注。</p>
      ${live ? "" : `<div class="empty-room-annotation-actions">
        <button type="button" data-annotation-cancel>取消</button>
        <button type="button" class="empty-room-annotation-apply" data-annotation-apply>应用标注</button>
      </div>`}
    </footer>`;
  (host || document.body).append(editor);
  return editor;
}

// --- Canvas 绘制 ---
function badgePosition(mark, width, height) {
  const [start, end] = mark.points;
  const x = mark.kind === "rectangle" ? Math.min(start.x, end.x) : start.x;
  const y = mark.kind === "rectangle" ? Math.min(start.y, end.y) : start.y;
  return { x: clamp(x * width + 10, 11, width - 11), y: clamp(y * height - 10, 11, height - 11) };
}

function drawMark(context, mark, width, height, { number, selected = false, hover, color }) {
  const points = mark.points.map(({ x, y }) => ({ x: x * width, y: y * height }));
  if (hover) points.push({ x: hover.x * width, y: hover.y * height });
  const [start, end] = points;
  const shorterSide = Math.min(width, height);
  const strokeWidth = Math.max(2, shorterSide * EMPTY_ROOM_ANNOTATION_STYLE.strokeToShortSide);
  const closed = mark.kind === "rectangle" || mark.kind === "polygon" && number;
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
  if (mark.kind === "freehand") {
    context.globalAlpha = EMPTY_ROOM_ANNOTATION_STYLE.brushOpacity;
    context.strokeStyle = color;
    context.lineWidth = Math.max(5, shorterSide * EMPTY_ROOM_ANNOTATION_STYLE.brushToShortSide);
    if (!end) context.lineTo(start.x + .01, start.y);
    context.stroke();
  } else if (end) {
    context.strokeStyle = "#fff";
    context.lineWidth = strokeWidth + 2;
    context.stroke();
    context.strokeStyle = color;
    context.lineWidth = strokeWidth;
    context.stroke();
  }
  if (mark.kind === "polygon" && !number) {
    context.fillStyle = color;
    for (const { x, y } of points.slice(0, mark.points.length)) {
      context.beginPath();
      context.arc(x, y, 3, 0, Math.PI * 2);
      context.fill();
    }
  }
  context.restore();
  if (!number) return;
  const { x, y } = badgePosition(mark, width, height);
  context.beginPath();
  context.arc(x, y, 9, 0, Math.PI * 2);
  context.fillStyle = color;
  context.fill();
  context.strokeStyle = selected ? "#202024" : "#fff";
  context.lineWidth = 1.5;
  context.stroke();
  context.fillStyle = "#202024";
  context.font = "700 11px system-ui, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(String(number), x, y);
}

function drawKeyboardCursor(context, cursor, width, height) {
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

function hitMark(mark, point, width, height) {
  const [start, end] = mark.points;
  const badge = badgePosition(mark, width, height);
  if (Math.hypot(point.x * width - badge.x, point.y * height - badge.y) <= 11) return true;
  if (mark.kind === "rectangle") {
    return point.x >= Math.min(start.x, end.x) && point.x <= Math.max(start.x, end.x)
      && point.y >= Math.min(start.y, end.y) && point.y <= Math.max(start.y, end.y);
  }
  const closed = mark.kind === "polygon";
  let inside = false;
  const radius = mark.kind === "freehand" ? Math.max(8, Math.min(width, height) * EMPTY_ROOM_ANNOTATION_STYLE.brushToShortSide / 2) : 8;
  for (let index = closed ? 0 : 1; index < mark.points.length; index += 1) {
    const from = mark.points[index - 1] || mark.points.at(-1);
    const to = mark.points[index];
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

export function createEmptyRoomAnnotationBoard({ host, onChange } = {}) {
  const live = Boolean(host && onChange);
  const editor = createEditor(host, live);
  const frame = editor.querySelector(".empty-room-annotation-frame");
  const image = frame.querySelector("img");
  const canvas = frame.querySelector("canvas");
  const context = canvas.getContext("2d");
  const loading = editor.querySelector("[data-annotation-loading]");
  const empty = editor.querySelector("[data-annotation-empty]");
  const list = editor.querySelector(".empty-room-annotation-list");
  const count = editor.querySelector("[data-annotation-count]");
  const side = editor.querySelector(".empty-room-annotation-side");
  const panel = side.querySelector(".empty-room-annotation-notes");
  const panelTrigger = side.querySelector("[data-annotation-panel-trigger]");
  const panelCount = side.querySelector("[data-annotation-panel-count]");
  const hint = editor.querySelector("[data-annotation-hint]");
  const undo = editor.querySelector("[data-annotation-undo]");
  const clear = editor.querySelector("[data-annotation-clear]");
  const finishPolygon = editor.querySelector("[data-annotation-finish]");
  const toggle = editor.querySelector("[data-annotation-toggle]");
  const inspector = editor.querySelector(".empty-room-annotation-inspector");
  const fields = [...inspector.querySelectorAll("[data-annotation-field]")];
  const remove = inspector.querySelector("[data-annotation-delete]");
  const apply = editor.querySelector("[data-annotation-apply]");
  const toolButtons = [...editor.querySelectorAll("[data-annotation-tool]")];
  let annotations = [];
  let history = [];
  let tool = "select";
  let draft = null;
  let polygonHover = null;
  let pointerId = null;
  let selected = -1;
  let marksVisible = true;
  let keyboardCursor = null;
  let session = null;
  let ready = false;
  let panelPinned = false;
  let panelHovered = false;
  let panelCloseTimer;

  const snapshot = () => annotations.map(mark => ({ ...mark, ...(mark.name == null ? {} : { name: mark.name.trim() }), label: mark.label.trim() }));
  function notifyChange() {
    if (live) onChange(snapshot());
  }

  function remember() {
    history.push({ annotations, selected });
    if (history.length > MAX_UNDO_STEPS) history.shift();
  }

  // --- 侧边浮层的悬停、固定和键盘焦点 ---
  function setPanelOpen(open) {
    if (panel.hidden === !open) return;
    panel.hidden = !open;
    side.toggleAttribute("data-panel-open", open);
    panelTrigger.setAttribute("aria-expanded", String(open));
  }

  function pinPanel() {
    window.clearTimeout(panelCloseTimer);
    panelPinned = true;
    setPanelOpen(true);
  }

  function dismissPanel(restoreFocus = false) {
    panelPinned = false;
    if (restoreFocus) panelTrigger.focus({ preventScroll: true });
    window.clearTimeout(panelCloseTimer);
    setPanelOpen(false);
  }

  function schedulePanelClose() {
    window.clearTimeout(panelCloseTimer);
    panelCloseTimer = window.setTimeout(() => {
      if (!panelPinned && !panelHovered && !side.contains(document.activeElement)) setPanelOpen(false);
    }, PANEL_HOVER_GRACE_MS);
  }

  function dismissOutsidePanel(event) {
    if (panel.hidden || side.contains(event.target)) return;
    panelPinned = false;
    panelHovered = false;
    if (!side.contains(document.activeElement)) dismissPanel();
  }

  side.addEventListener("pointerenter", event => {
    if (event.pointerType === "touch" || !ready || draft) return;
    panelHovered = true;
    window.clearTimeout(panelCloseTimer);
    setPanelOpen(true);
  });
  side.addEventListener("pointerleave", event => {
    if (event.pointerType === "touch") return;
    panelHovered = false;
    schedulePanelClose();
  });
  panelTrigger.addEventListener("focus", () => {
    if (!panelTrigger.matches(":focus-visible")) return;
    window.clearTimeout(panelCloseTimer);
    setPanelOpen(true);
  });
  panelTrigger.addEventListener("click", () => {
    if (panelPinned) dismissPanel();
    else pinPanel();
  });
  side.addEventListener("focusout", event => {
    if (!side.contains(event.relatedTarget)) schedulePanelClose();
  });

  function repaint() {
    if (!ready) return;
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    context.clearRect(0, 0, width, height);
    if (marksVisible) {
      annotations.forEach((mark, index) => drawMark(context, mark, width, height, {
        number: index + 1, selected: index === selected, color: emptyRoomAnnotationColor(index),
      }));
      if (draft) drawMark(context, draft, width, height, { hover: polygonHover, color: emptyRoomAnnotationColor(annotations.length) });
    }
    if (keyboardCursor && document.activeElement === canvas) drawKeyboardCursor(context, keyboardCursor, width, height);
  }

  function updateControls() {
    undo.disabled = !ready || !(history.length || draft?.kind === "polygon");
    panelTrigger.disabled = !ready;
    clear.disabled = !ready || !annotations.length;
    toggle.disabled = !ready || !annotations.length;
    toggle.textContent = marksVisible ? "隐藏标注" : "显示标注";
    finishPolygon.hidden = draft?.kind !== "polygon";
    finishPolygon.disabled = !draft || !polygonHasArea(draft.points);
    canvas.classList.toggle("annotation-select-mode", tool === "select");
    if (apply) apply.disabled = !ready || draft?.kind === "polygon";
    toolButtons.forEach(button => {
      button.disabled = !ready;
      button.setAttribute("aria-pressed", String(button.dataset.annotationTool === tool));
    });
    const nextPanelCount = String(annotations.length);
    const nextCount = `${nextPanelCount} / ${maxAnnotations}`;
    const nextHint = !ready ? "" : annotations.length >= maxAnnotations
      ? `最多可标注 ${maxAnnotations} 处。删除一处后可继续绘制。` : TOOL_HINTS[tool];
    if (count.textContent !== nextCount) count.textContent = nextCount;
    if (panelCount.textContent !== nextPanelCount) panelCount.textContent = nextPanelCount;
    if (hint.textContent !== nextHint) hint.textContent = nextHint;
  }

  function markTitle(mark) {
    return mark.name?.trim() || TOOL_LABELS[mark.kind] || LEGACY_ARROW_LABEL;
  }

  function renderNotes({ focusList = false } = {}) {
    empty.hidden = Boolean(annotations.length);
    list.replaceChildren(...annotations.map((mark, index) => {
      const number = index + 1;
      const row = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-pressed", String(index === selected));
      button.setAttribute("aria-label", `标注 ${number} ${markTitle(mark)}`);
      const badge = document.createElement("span");
      badge.className = "empty-room-annotation-number";
      badge.textContent = number;
      badge.setAttribute("aria-hidden", "true");
      badge.style.setProperty("--annotation-mark", emptyRoomAnnotationColor(index));
      const title = document.createElement("span");
      title.className = "empty-room-annotation-name";
      title.textContent = markTitle(mark);
      button.addEventListener("click", () => selectMark(index, true));
      button.append(badge, title);
      row.append(button);
      return row;
    }));
    const mark = annotations[selected];
    inspector.hidden = !mark;
    if (mark) fields.forEach(field => { field.value = mark[field.dataset.annotationField] ?? ""; });
    const selectedButton = list.children[selected]?.querySelector("button");
    if (focusList) {
      const target = selectedButton || toolButtons.find(button => button.dataset.annotationTool === tool);
      target.focus({ preventScroll: true });
    }
    if (selectedButton) {
      const top = selectedButton.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (top < 0 || top + selectedButton.offsetHeight > list.clientHeight) list.scrollTop += top;
    }
  }

  function selectMark(index, focusList = false) {
    cancelDraft();
    tool = "select";
    selected = index;
    if (index >= 0) pinPanel();
    renderNotes({ focusList });
    updateControls();
    repaint();
  }

  function save(next, nextSelected, focusList = false) {
    remember();
    annotations = next;
    selected = nextSelected;
    renderNotes({ focusList });
    updateControls();
    repaint();
    notifyChange();
  }

  function undoLastChange() {
    if (draft?.kind === "polygon") {
      draft.points.pop();
      if (!draft.points.length) cancelDraft();
      else { updateControls(); repaint(); }
      return;
    }
    if (!history.length) return;
    cancelDraft();
    ({ annotations, selected } = history.pop());
    renderNotes();
    updateControls();
    repaint();
    notifyChange();
  }

  fields.forEach(field => {
    let editingIndex = -1;
    const key = field.dataset.annotationField;
    field.addEventListener("input", () => {
      if (!annotations[selected]) return;
      if (editingIndex !== selected) remember();
      editingIndex = selected;
      annotations = annotations.map((mark, index) => index === selected ? { ...mark, [key]: field.value } : mark);
      if (key === "name") {
        const button = list.children[selected].querySelector("button");
        const title = markTitle(annotations[selected]);
        button.querySelector(".empty-room-annotation-name").textContent = title;
        button.setAttribute("aria-label", `标注 ${selected + 1} ${title}`);
      }
      updateControls();
      notifyChange();
    });
    field.addEventListener("blur", () => { editingIndex = -1; });
  });
  remove.addEventListener("click", () => {
    if (selected < 0) return;
    const next = annotations.filter((_, index) => index !== selected);
    save(next, Math.min(selected, next.length - 1), true);
  });

  // --- 指针与键盘共享画布坐标与草稿 ---
  function pointAt(event) {
    const { left, top, width, height } = canvas.getBoundingClientRect();
    return { x: coordinate((event.clientX - left) / width), y: coordinate((event.clientY - top) / height) };
  }

  function track(point) {
    const { points, kind } = draft;
    if (kind !== "freehand") points[1] = point;
    else {
      const last = points.at(-1);
      if (last.x !== point.x || last.y !== point.y) points.push(point);
      if (points.length > MAX_DRAFT_POINTS) draft.points = samplePoints(points, MAX_DRAFT_POINTS / 2);
    }
    repaint();
  }

  function cancelDraft() {
    const active = pointerId;
    draft = null;
    polygonHover = null;
    pointerId = null;
    if (active !== null && canvas.hasPointerCapture(active)) canvas.releasePointerCapture(active);
    updateControls();
    repaint();
  }

  function polygonVertex(point) {
    if (!draft) draft = { kind: "polygon", points: [] };
    const { points } = draft;
    const { width, height } = canvas.getBoundingClientRect();
    const distance = from => Math.hypot((point.x - from.x) * width, (point.y - from.y) * height);
    if (points.length >= 3 && distance(points[0]) <= 11) { finishDraft(); return; }
    if (points.length >= maxPoints) return;
    if (!points.length || distance(points.at(-1)) >= 4) points.push(point);
    polygonHover = null;
    if (points.length === maxPoints) finishDraft();
    else { updateControls(); repaint(); }
  }

  function finishDraft() {
    const { kind, points } = draft;
    if (kind === "polygon" && !polygonHasArea(points)) return;
    const { width, height } = canvas.getBoundingClientRect();
    const [start, end] = points;
    cancelDraft();
    if (!end) return;
    const dx = Math.abs(end.x - start.x) * width;
    const dy = Math.abs(end.y - start.y) * height;
    let meaningful;
    if (kind === "polygon") meaningful = true;
    else if (kind === "rectangle") meaningful = dx >= 4 && dy >= 4;
    else if (kind === "line") meaningful = Math.hypot(dx, dy) >= 6;
    else meaningful = points.some(({ x, y }) => Math.hypot((x - start.x) * width, (y - start.y) * height) >= 4);
    if (!meaningful) return;
    tool = "select";
    pinPanel();
    save([...annotations, { kind, points: samplePoints(points, maxPoints), label: "" }], annotations.length);
  }

  function selectAt(point) {
    if (!marksVisible) return;
    const { width, height } = canvas.getBoundingClientRect();
    selectMark(annotations.findLastIndex(mark => hitMark(mark, point, width, height)));
  }

  function canDraw() {
    return ready && annotations.length < maxAnnotations;
  }

  canvas.addEventListener("pointerdown", event => {
    if (!canDraw() || !event.isPrimary || event.button !== 0 || pointerId !== null || tool === "polygon" || tool === "select") return;
    cancelDraft();
    marksVisible = true;
    keyboardCursor = null;
    pointerId = event.pointerId;
    canvas.setPointerCapture(pointerId);
    draft = { kind: tool, points: [pointAt(event)] };
    repaint();
  });
  canvas.addEventListener("pointermove", event => {
    if (event.pointerId === pointerId) track(pointAt(event));
    else if (event.pointerType !== "touch" && draft?.kind === "polygon") {
      polygonHover = pointAt(event);
      repaint();
    }
  });
  canvas.addEventListener("pointerleave", () => {
    if (draft?.kind === "polygon") { polygonHover = null; repaint(); }
  });
  canvas.addEventListener("pointerup", event => {
    if (event.pointerId !== pointerId) return;
    track(pointAt(event));
    finishDraft();
  });
  canvas.addEventListener("click", event => {
    if (!ready || event.button !== 0) return;
    if (tool === "select") selectAt(pointAt(event));
    else if (tool === "polygon" && canDraw()) {
      if (event.detail > 1) {
        if (draft?.points.length >= 3) finishDraft();
        return;
      }
      marksVisible = true;
      keyboardCursor = null;
      polygonVertex(pointAt(event));
    }
  });
  for (const eventName of ["pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(eventName, event => {
      if (event.pointerId === pointerId) cancelDraft();
    });
  }
  canvas.addEventListener("focus", () => {
    if (canvas.matches(":focus-visible")) keyboardCursor ||= { x: .5, y: .5 };
    repaint();
  });
  canvas.addEventListener("blur", () => {
    if (pointerId === null && draft?.kind !== "polygon") cancelDraft();
    else repaint();
  });
  canvas.addEventListener("keydown", event => {
    if (!ready || pointerId !== null) return;
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (direction) {
      event.preventDefault();
      const { x, y } = keyboardCursor || { x: .5, y: .5 };
      const step = event.shiftKey ? .05 : .015;
      keyboardCursor = { x: coordinate(x + direction[0] * step), y: coordinate(y + direction[1] * step) };
      if (draft?.kind === "polygon") polygonHover = keyboardCursor;
      if (draft && draft.kind !== "polygon") track(keyboardCursor);
      else repaint();
    } else if ((event.key === " " || event.key === "Enter") && (tool === "select" || canDraw())) {
      event.preventDefault();
      if (event.repeat) return;
      keyboardCursor ||= { x: .5, y: .5 };
      if (tool === "select") selectAt(keyboardCursor);
      else {
        marksVisible = true;
        if (tool === "polygon") {
          if (event.key === " ") polygonVertex(keyboardCursor);
          else if (draft?.points.length >= 3) finishDraft();
        } else if (draft) finishDraft();
        else draft = { kind: tool, points: [keyboardCursor] };
      }
      repaint();
    } else if (event.key === "Escape" && draft) {
      event.preventDefault();
      cancelDraft();
    }
  });

  toolButtons.forEach(button => button.addEventListener("click", () => {
    cancelDraft();
    tool = button.dataset.annotationTool;
    marksVisible = true;
    updateControls();
    repaint();
  }));
  finishPolygon.addEventListener("click", () => {
    if (draft?.points.length >= 3) { finishDraft(); canvas.focus({ preventScroll: true }); }
  });
  toggle.addEventListener("click", () => {
    marksVisible = !marksVisible;
    if (!marksVisible) cancelDraft();
    updateControls();
    repaint();
  });
  undo.addEventListener("click", undoLastChange);
  clear.addEventListener("click", () => { cancelDraft(); save([], -1); });
  editor.addEventListener("keydown", event => {
    if (event.defaultPrevented) return;
    if (event.key === "Escape" && draft) { event.preventDefault(); cancelDraft(); return; }
    if (event.key === "Escape" && !panel.hidden) {
      event.preventDefault();
      dismissPanel(side.contains(document.activeElement));
      return;
    }
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.key.toLowerCase() !== "z" || event.target.matches("input, textarea")) return;
    event.preventDefault();
    undoLastChange();
  });
  editor.querySelector("[data-annotation-close]")?.addEventListener("click", close);
  editor.querySelector("[data-annotation-cancel]")?.addEventListener("click", close);
  apply?.addEventListener("click", () => complete({ applied: true }));
  if (!host) {
    editor.addEventListener("cancel", event => {
      event.preventDefault();
      close();
    });
    editor.addEventListener("close", () => {
      if (!editor.open) close();
    });
  }
  const resizeObserver = new ResizeObserver(repaint);
  resizeObserver.observe(frame);
  window.addEventListener("resize", repaint);

  function complete({ applied, error } = {}) {
    const closed = session;
    if (!closed) return;
    session = null;
    ready = false;
    cancelDraft();
    document.removeEventListener("pointerdown", dismissOutsidePanel, true);
    dismissPanel();
    panelHovered = false;
    if (host) editor.hidden = true;
    else if (editor.open) editor.close();
    image.removeAttribute("src");
    if (error) closed.reject(error);
    else closed.resolve(applied ? { annotations: snapshot() } : null);
  }

  function close() {
    complete();
  }

  function focus() {
    if (!session) return;
    session.focusRequested = !ready;
    (ready ? canvas : editor).focus({ preventScroll: true });
  }

  function open({ sourceUrl, annotations: existing = [] }) {
    if (session?.sourceUrl === sourceUrl) return session.promise;
    if (!sourceUrl || !context) return Promise.reject(new Error("无法打开画板，请重新上传原图。"));
    close();
    let callbacks;
    const promise = new Promise((resolve, reject) => { callbacks = { resolve, reject }; });
    const current = { ...callbacks, promise, sourceUrl };
    session = current;
    document.addEventListener("pointerdown", dismissOutsidePanel, true);
    annotations = existing.map(mark => ({ ...mark, label: mark.label || "" }));
    history = [];
    selected = annotations.length ? 0 : -1;
    marksVisible = true;
    ready = false;
    tool = "select";
    keyboardCursor = null;
    frame.hidden = true;
    loading.hidden = false;
    renderNotes();
    updateControls();
    if (host) editor.hidden = false;
    else editor.showModal();
    image.src = sourceUrl;
    image.decode().then(() => {
      if (session !== current) return;
      frame.style.setProperty("--annotation-source-ratio", image.naturalWidth / image.naturalHeight);
      frame.hidden = false;
      loading.hidden = true;
      ready = true;
      updateControls();
      repaint();
      if (current.focusRequested) focus();
    }, () => {
      if (session !== current) return;
      complete({ error: new Error("无法读取原图，请重新上传后再标注。") });
    });
    return promise;
  }

  return { open, close, focus, hasPending: () => Boolean(draft?.kind === "polygon" && draft.points.length) };
}
