/**
 * [INPUT]: 依赖主图上传描述、共享画布工具条和指令挂载点、目标识别与任务提交回调
 * [OUTPUT]: 提供无选中框的标注画布、底部工具栏、逐目标编辑卡、含修改要求的行内引用和可恢复草稿
 * [POS]: public 的二次编辑标注模式，在共享画布和指令栏内编辑，原图字节与模型调用由宿主保管
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { MASK_FILL_ANNOTATION_LIMIT as MAX_MARKS } from "./image-mask-fill-geometry.js";

const MAX_LABEL = 80;
const MAX_DESCRIPTION = 2000;
const MAX_PROMPT = 8000;
const GUTTER = 8;
const CARD_GAP = 10;
const PIN_GAP = 27;
export const MARK_REFERENCE_TOKEN = /\[@mark:#(\d+):[^\]\n]*\]/g;
const clamp = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));
let sequence = 0;

function labelOf(mark) {
  return mark.label.trim() || `目标 ${mark.number}`;
}

function markToken(mark) {
  return `[@mark:#${mark.number}:${labelOf(mark).replace(/[\[\]\r\n]/g, " ")}]`;
}

function normalizedSelection(selection) {
  const { type, x, y, width, height } = selection || {};
  const coordinate = value => Number.isFinite(value) && value >= 0 && value <= 1;
  if (!coordinate(x) || !coordinate(y)) return null;
  if (type === "point") return { type, x, y };
  if (type !== "box" || x === 1 || y === 1 || !(width > 0 && height > 0) || x + width > 1.000001 || y + height > 1.000001) return null;
  return { type, x, y, width: Math.min(width, 1 - x), height: Math.min(height, 1 - y) };
}

function payloadMark(mark) {
  return { number: mark.number, label: labelOf(mark), description: mark.description.trim(), selection: { ...mark.selection } };
}

export function markEditPromptText(prompt) {
  return String(prompt ?? "").replace(MARK_REFERENCE_TOKEN, "#$1");
}

export function markEditChatMessage(draft) {
  if (!draft?.annotations?.length) return "";
  const prompt = draft.prompt?.replace(MARK_REFERENCE_TOKEN, "").trim() ? markEditPromptText(draft.prompt) : "";
  return [prompt, ...draft.annotations.map(mark =>
    `#${mark.number} ${[mark.label, mark.description].filter(Boolean).join(" · ")}`)].filter(Boolean).join("\n");
}

function badgePosition(x, y, width, height, placed) {
  const offsets = [[0, -PIN_GAP], [PIN_GAP, 0], [-PIN_GAP, 0], [0, PIN_GAP],
    [PIN_GAP, PIN_GAP], [-PIN_GAP, -PIN_GAP], [PIN_GAP, -PIN_GAP], [-PIN_GAP, PIN_GAP]];
  const fit = (left, top) => [clamp(left, Math.min(13, width / 2), width - 13), clamp(top, Math.min(13, height / 2), height - 13)];
  const clear = ([left, top]) => placed.every(([px, py]) => Math.hypot(px - left, py - top) >= PIN_GAP);
  const initial = fit(x, y);
  if (clear(initial)) return initial;
  for (let ring = 1; ring <= 6; ring += 1) {
    for (const [dx, dy] of offsets) {
      const candidate = fit(x + dx * ring, y + dy * ring);
      if (clear(candidate)) return candidate;
    }
  }
  return fit(x, y);
}

function cardPosition(anchor, viewport, width, height) {
  const options = [
    { x: anchor.right + CARD_GAP, y: anchor.top - 6, fits: anchor.right + CARD_GAP + width <= viewport.right },
    { x: anchor.left - CARD_GAP - width, y: anchor.top - 6, fits: anchor.left - CARD_GAP - width >= viewport.left },
    { x: anchor.left, y: anchor.bottom + CARD_GAP, fits: anchor.bottom + CARD_GAP + height <= viewport.bottom },
    { x: anchor.left, y: anchor.top - CARD_GAP - height, fits: anchor.top - CARD_GAP - height >= viewport.top },
  ];
  const position = options.find(option => option.fits) || (anchor.top - viewport.top > viewport.bottom - anchor.bottom ? options[3] : options[2]);
  return {
    left: clamp(position.x, viewport.left, viewport.right - width),
    top: clamp(position.y, viewport.top, viewport.bottom - height),
  };
}

function controls(id) {
  return `
    <div class="image-mark-edit-toolbar">
      <span data-mark-count></span>
      <div class="canvas-toolbar" role="group" aria-label="标注工具">
        <div class="canvas-toolbar-group" role="group" aria-label="标注形状">
          <button type="button" class="canvas-toolbar-button canvas-toolbar-icon" data-tool="point" aria-pressed="true" aria-label="点选" title="点选"><svg aria-hidden="true"><use href="/icons/workbench.svg?v=4#canvas-point"></use></svg></button>
          <button type="button" class="canvas-toolbar-button canvas-toolbar-icon" data-tool="box" aria-pressed="false" aria-label="框选" title="框选"><svg aria-hidden="true"><use href="/icons/workbench.svg?v=4#canvas-area"></use></svg></button>
        </div>
      </div>
    </div>
    <p class="image-mark-edit-empty">上传原图后，点选或框选要修改的物件。</p>
    <div class="image-mark-edit-frame" tabindex="0" role="group" aria-label="标注画布" aria-describedby="${id}-help" hidden>
      <img alt="待编辑原图" draggable="false">
      <div class="image-mark-edit-pins"></div>
      <div class="image-mark-edit-endpoints" aria-hidden="true" hidden><span></span><span></span></div>
      <span class="image-mark-edit-cursor" aria-hidden="true" hidden></span>
    </div>
    <p id="${id}-help" class="sr-only">用方向键移动画布光标，Shift 加速。按 Enter 或空格点选。框选时按两次确定两个角，Escape 取消。</p>
    <div class="image-mark-edit-composer">
      <div class="image-mark-edit-input" role="textbox" aria-multiline="true" aria-label="标注改图编辑指令" contenteditable="plaintext-only" data-placeholder="添加标注引用后，写下要怎么改"></div>
      <span data-reference-count></span>
    </div>
    <p class="sr-only" role="status" data-announcement></p>
    <section class="image-mark-edit-card" role="dialog" aria-labelledby="${id}-title" hidden>
      <div class="image-mark-edit-card-heading">
        <h3 id="${id}-title"></h3>
        <button type="button" data-card-action="close" aria-label="关闭标注">×</button>
      </div>
      <div class="image-mark-edit-card-fields">
        <label>目标名称<input type="text" maxlength="${MAX_LABEL}" placeholder="可手动输入" data-mark-name></label>
        <p data-recognition role="status" hidden></p>
        <label>修改要求<textarea rows="3" maxlength="${MAX_DESCRIPTION}" placeholder="例如换成蓝色布艺" data-mark-description></textarea></label>
      </div>
      <div class="image-mark-edit-card-actions">
        <button type="button" data-card-action="delete">删除</button>
        <button type="button" data-card-action="include">添加到对话</button>
        <button type="button" data-card-action="send">发送</button>
      </div>
    </section>`;
}

export function bindImageMarkEdit({ root, toolbarHost, composerHost, revealComposer = () => {}, onChange = () => {}, onSend, recognize, showToast = () => {} }) {
  const doc = root.ownerDocument;
  const view = doc.defaultView;
  const id = `imageMarkEdit${++sequence}`;
  root.classList.add("image-mark-edit");
  root.innerHTML = controls(id);
  const select = selector => root.querySelector(selector);
  const frame = select(".image-mark-edit-frame");
  const sourceElement = frame.querySelector("img");
  const empty = select(".image-mark-edit-empty");
  const pins = select(".image-mark-edit-pins");
  const guide = select(".image-mark-edit-endpoints");
  const crosshair = select(".image-mark-edit-cursor");
  const editor = select(".image-mark-edit-input");
  const toolbar = select(".image-mark-edit-toolbar");
  const composer = select(".image-mark-edit-composer");
  const markCount = toolbar.querySelector("[data-mark-count]");
  const referenceCount = composer.querySelector("[data-reference-count]");
  const card = select(".image-mark-edit-card");
  const name = card.querySelector("[data-mark-name]");
  const description = card.querySelector("[data-mark-description]");
  const recognition = card.querySelector("[data-recognition]");
  const send = card.querySelector('[data-card-action="send"]');
  const include = card.querySelector('[data-card-action="include"]');
  const toolbarButtons = [...toolbar.querySelectorAll("[data-tool]")];
  const nativePopover = typeof card.showPopover === "function";
  const pending = new Map();
  const badgeNodes = new Map();
  let active = false;
  let busy = false;
  let sending = false;
  let tool = "point";
  let source = null;
  let marks = [];
  let openNumber = null;
  let returnFocus = null;
  let savedRange = null;
  let pointer = null;
  let keyboardPoint = { x: .5, y: .5 };
  let keyboardStart = null;
  let positionFrame = null;

  if (nativePopover) card.setAttribute("popover", "manual");
  else doc.body.append(card);
  card.id = `${id}-card`;
  if (toolbarHost) toolbarHost.append(toolbar);
  if (composerHost) composerHost.append(composer);
  root.hidden = toolbar.hidden = composer.hidden = true;

  const announce = message => { select("[data-announcement]").textContent = message; };
  const findMark = number => marks.find(mark => mark.number === Number(number));
  const usable = () => active && Boolean(source) && !busy && !sending;
  const chipNodes = () => [...editor.querySelectorAll("[data-mark-reference]")];
  const referenceChip = number => chipNodes().find(chip => Number(chip.dataset.markReference) === number);

  function updateChip(chip, mark) {
    const locate = chip.querySelector("[data-locate]");
    const note = locate.querySelector("[data-mark-note]");
    const number = String(mark.number);
    const label = labelOf(mark);
    const requirement = mark.description.trim();
    if (locate.children[0].textContent !== number) locate.children[0].textContent = number;
    if (locate.children[1].textContent !== label) locate.children[1].textContent = label;
    if (note.textContent !== requirement) note.textContent = requirement;
    note.hidden = !requirement;
    locate.title = [label, requirement].filter(Boolean).join(" · ");
    locate.setAttribute("aria-label", `定位标注 ${number} ${label}`);
    if (requirement) locate.setAttribute("aria-description", requirement);
    else locate.removeAttribute("aria-description");
    chip.querySelector("[data-remove-reference]").setAttribute("aria-label", `移除引用 ${number} ${label}`);
  }

  function createChip(mark) {
    const chip = doc.createElement("span");
    chip.className = "image-mark-edit-chip";
    chip.contentEditable = "false";
    chip.dataset.markReference = String(mark.number);
    chip.innerHTML = '<button type="button" data-locate><span aria-hidden="true"></span><span></span><span data-mark-note hidden></span></button><button type="button" data-remove-reference>×</button>';
    updateChip(chip, mark);
    return chip;
  }

  function validRange(range) {
    return range && editor.contains(range.startContainer) && editor.contains(range.endContainer) &&
      !range.startContainer.parentElement?.closest("[data-mark-reference]") &&
      !range.endContainer.parentElement?.closest("[data-mark-reference]");
  }

  function saveCaret() {
    const selection = doc.getSelection();
    if (selection?.rangeCount && validRange(selection.getRangeAt(0))) savedRange = selection.getRangeAt(0).cloneRange();
  }

  function insertAtCaret(...nodes) {
    const range = validRange(savedRange) ? savedRange.cloneRange() : doc.createRange();
    if (!validRange(savedRange)) {
      range.selectNodeContents(editor);
      range.collapse(false);
    }
    range.deleteContents();
    const fragment = doc.createDocumentFragment();
    fragment.append(...nodes);
    range.insertNode(fragment);
    range.setStartAfter(nodes.at(-1));
    range.collapse(true);
    return focusComposer(range);
  }

  function focusComposer(range) {
    savedRange = range.cloneRange();
    revealComposer(editor);
    if (!editor.getClientRects().length) return false;
    editor.focus({ preventScroll: true });
    if (doc.activeElement !== editor) return false;
    editor.scrollIntoView({ block: "nearest", inline: "nearest" });
    const selection = doc.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  }

  function readComposer() {
    let prompt = "";
    let prose = "";
    const references = new Map();
    function read(node) {
      if (node.nodeType === 3) {
        const value = node.nodeValue.replace(/[\u00a0\u200b]/g, " ");
        prompt += value;
        prose += value;
      } else if (node.nodeType === 1) {
        const mark = findMark(node.dataset.markReference);
        if (mark) {
          references.set(mark.number, mark);
          prompt += markToken(mark);
        } else if (node.tagName === "BR") {
          prompt += "\n";
        } else {
          if ((node.tagName === "DIV" || node.tagName === "P") && prompt && !prompt.endsWith("\n")) prompt += "\n";
          node.childNodes.forEach(read);
        }
      }
    }
    editor.childNodes.forEach(read);
    return { prompt: prompt.trim(), prose: prose.trim(), references: [...references.values()] };
  }

  function restoreComposer(prompt, numbers) {
    const included = new Set(numbers);
    const used = new Set();
    const nodes = [];
    let end = 0;
    for (const match of prompt.matchAll(MARK_REFERENCE_TOKEN)) {
      nodes.push(doc.createTextNode(prompt.slice(end, match.index)));
      const number = Number(match[1]);
      const mark = findMark(number);
      if (mark && included.has(number)) {
        nodes.push(createChip(mark));
        used.add(number);
      } else nodes.push(doc.createTextNode(match[0]));
      end = match.index + match[0].length;
    }
    nodes.push(doc.createTextNode(prompt.slice(end)));
    for (const number of included) {
      const mark = findMark(number);
      if (mark && !used.has(number)) nodes.push(doc.createTextNode(" "), createChip(mark), doc.createTextNode(" "));
    }
    editor.replaceChildren(...nodes.filter(node => node.nodeType !== 3 || node.nodeValue));
    savedRange = null;
  }

  function showEndpoints(start, end) {
    [start, end].forEach(({ x, y }, index) => {
      Object.assign(guide.children[index].style, { left: `${x * 100}%`, top: `${y * 100}%` });
    });
    guide.hidden = false;
  }

  function paintMarks() {
    const { width, height } = frame.getBoundingClientRect();
    if (!width || !height) return;
    const placed = [];
    for (const mark of marks) {
      const { x, y, width: boxWidth = 0, height: boxHeight = 0 } = mark.selection;
      const [left, top] = badgePosition((x + boxWidth / 2) * width, (y + boxHeight / 2) * height, width, height, placed);
      placed.push([left, top]);
      let badge = badgeNodes.get(mark.number);
      if (!badge) {
        badge = doc.createElement("button");
        badge.type = "button";
        badge.className = "image-mark-edit-pin";
        badge.dataset.markNumber = String(mark.number);
        badge.setAttribute("aria-haspopup", "dialog");
        badge.setAttribute("aria-controls", card.id);
        badge.innerHTML = "<span></span>";
        badge.children[0].textContent = mark.number;
        badgeNodes.set(mark.number, badge);
        pins.append(badge);
      }
      Object.assign(badge.style, { left: `${left}px`, top: `${top}px` });
      badge.setAttribute("aria-label", `标注 ${mark.number} ${labelOf(mark)}`);
      badge.setAttribute("aria-expanded", String(openNumber === mark.number));
      badge.disabled = !usable();
    }
    for (const [number, badge] of badgeNodes) {
      if (!findMark(number)) { badge.remove(); badgeNodes.delete(number); }
    }
  }

  function positionCard() {
    if (card.hidden || !active) return;
    const anchor = badgeNodes.get(openNumber)?.getBoundingClientRect();
    if (!anchor?.width) return;
    const visible = view.visualViewport;
    const left = (visible?.offsetLeft || 0) + GUTTER;
    const top = (visible?.offsetTop || 0) + GUTTER;
    const right = left + Math.max(1, (visible?.width || view.innerWidth) - GUTTER * 2);
    const bottom = top + Math.max(1, (visible?.height || view.innerHeight) - GUTTER * 2);
    card.style.setProperty("--mark-card-width", `${Math.min(292, right - left)}px`);
    card.style.setProperty("--mark-card-height", `${bottom - top}px`);
    const position = cardPosition(anchor, { left, top, right, bottom }, card.offsetWidth, card.offsetHeight);
    card.style.left = `${position.left}px`;
    card.style.top = `${position.top}px`;
  }

  function queuePosition() {
    if (card.hidden || positionFrame !== null) return;
    positionFrame = view.requestAnimationFrame(() => {
      positionFrame = null;
      positionCard();
    });
  }

  function syncCard() {
    const mark = findMark(openNumber);
    if (!mark) return;
    recognition.textContent = mark.pending ? "正在识别目标…" : mark.recognitionNote || "";
    recognition.hidden = !recognition.textContent;
    include.disabled = !usable();
    include.textContent = referenceChip(mark.number) ? "定位到对话" : "添加到对话";
    send.disabled = !usable() || typeof onSend !== "function" || !mark.description.trim();
    name.disabled = description.disabled = !usable();
    card.querySelector('[data-card-action="delete"]').disabled = !usable();
    queuePosition();
  }

  function sync() {
    for (const chip of chipNodes()) {
      const mark = findMark(chip.dataset.markReference);
      if (mark) {
        updateChip(chip, mark);
        for (const button of chip.querySelectorAll("button")) button.disabled = !usable();
      } else chip.remove();
    }
    markCount.textContent = `${marks.length} / ${MAX_MARKS} 处`;
    referenceCount.textContent = `${new Set(chipNodes().map(chip => chip.dataset.markReference)).size} 个引用`;
    const editable = usable() ? "plaintext-only" : "false";
    if (editor.contentEditable !== editable) editor.contentEditable = editable;
    editor.setAttribute("aria-disabled", String(!usable()));
    editor.toggleAttribute("data-empty", !editor.textContent.trim() && !chipNodes().length);
    for (const button of toolbarButtons) {
      button.disabled = !usable();
      button.setAttribute("aria-pressed", String(button.dataset.tool === tool));
    }
    paintMarks();
    syncCard();
  }

  function changed() {
    sync();
    onChange();
  }

  function closeCard({ focus = false } = {}) {
    if (openNumber === null) return;
    const number = openNumber;
    openNumber = null;
    const previous = returnFocus;
    returnFocus = null;
    if (nativePopover && card.matches(":popover-open")) card.hidePopover();
    card.hidden = true;
    badgeNodes.get(number)?.setAttribute("aria-expanded", "false");
    if (focus && active && source) {
      const target = previous?.isConnected && !previous.disabled ? previous : badgeNodes.get(number) || frame;
      target.focus({ preventScroll: true });
    }
  }

  function openCard(mark, { initiator, focus = false } = {}) {
    if (!usable()) return;
    saveCaret();
    if (openNumber !== mark.number) {
      badgeNodes.get(openNumber)?.setAttribute("aria-expanded", "false");
      openNumber = mark.number;
      name.value = mark.label;
      description.value = mark.description;
      card.querySelector("h3").textContent = `标注 ${mark.number}`;
    }
    returnFocus = initiator || badgeNodes.get(mark.number) || frame;
    badgeNodes.get(mark.number)?.setAttribute("aria-expanded", "true");
    card.hidden = false;
    if (nativePopover && !card.matches(":popover-open")) card.showPopover({ source: badgeNodes.get(mark.number) });
    syncCard();
    positionCard();
    if (focus) name.focus({ preventScroll: true });
  }

  function cancelRecognition() {
    for (const controller of pending.values()) controller.abort();
    pending.clear();
  }

  async function recognizeMark(mark) {
    if (typeof recognize !== "function") return;
    const controller = new view.AbortController();
    pending.set(mark.number, controller);
    mark.pending = true;
    syncCard();
    try {
      const result = await recognize(source, { ...mark.selection }, { signal: controller.signal });
      if (findMark(mark.number) !== mark || controller.signal.aborted) return;
      const detected = typeof result?.label === "string" ? result.label.trim().slice(0, MAX_LABEL) : "";
      if (!mark.manual && detected) {
        mark.label = detected;
        if (openNumber === mark.number) name.value = detected;
      }
      if (!detected) mark.recognitionNote = "可手动输入目标名称";
    } catch {
      if (!controller.signal.aborted && findMark(mark.number) === mark) mark.recognitionNote = "识别未完成，可手动输入";
    } finally {
      if (pending.get(mark.number) === controller) pending.delete(mark.number);
      if (!controller.signal.aborted && findMark(mark.number) === mark) {
        mark.pending = false;
        changed();
      }
    }
  }

  function boxFrom(start, end) {
    return { type: "box", x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
      width: Math.abs(start.x - end.x), height: Math.abs(start.y - end.y) };
  }

  function selectAt(start, end, mode, keyboard = false) {
    if (!usable()) return;
    if (marks.length >= MAX_MARKS) { showToast(`最多标注 ${MAX_MARKS} 处，请先删除一个标注`); return; }
    const selection = mode === "point" ? { type: "point", ...start } : boxFrom(start, end);
    const bounds = frame.getBoundingClientRect();
    const originalWidth = sourceElement.naturalWidth || source.width;
    const originalHeight = sourceElement.naturalHeight || source.height;
    if (mode === "box" && (selection.width * bounds.width < 4 || selection.height * bounds.height < 4 ||
      selection.width * originalWidth < 3 || selection.height * originalHeight < 3)) {
      announce("请拖出一个区域");
      return;
    }
    const number = Array.from({ length: MAX_MARKS }, (_, index) => index + 1).find(value => !findMark(value));
    const mark = { number, label: "", description: "", selection };
    marks.push(mark);
    changed();
    openCard(mark, { focus: keyboard });
    announce(`已添加标注 ${number}`);
    void recognizeMark(mark);
  }

  function pointAt(event) {
    const bounds = frame.getBoundingClientRect();
    return { x: clamp((event.clientX - bounds.left) / bounds.width, 0, 1),
      y: clamp((event.clientY - bounds.top) / bounds.height, 0, 1) };
  }

  function clearGesture() {
    pointer = keyboardStart = null;
    guide.hidden = true;
  }

  function handleCanvasKey(event) {
    if (event.target !== frame || !usable() || event.isComposing) return;
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (direction) {
      event.preventDefault();
      const step = event.shiftKey ? .05 : .01;
      keyboardPoint = { x: clamp(keyboardPoint.x + step * direction[0], 0, 1), y: clamp(keyboardPoint.y + step * direction[1], 0, 1) };
      Object.assign(crosshair.style, { left: `${100 * keyboardPoint.x}%`, top: `${100 * keyboardPoint.y}%` });
      crosshair.hidden = false;
      if (keyboardStart) showEndpoints(keyboardStart, keyboardPoint);
    } else if ((event.key === "Enter" || event.key === " ") && !event.repeat) {
      event.preventDefault();
      if (tool === "point") selectAt(keyboardPoint, keyboardPoint, "point", true);
      else if (!keyboardStart) {
        keyboardStart = keyboardPoint;
        showEndpoints(keyboardStart, keyboardPoint);
        announce("已设置起点，移动光标后确认");
      } else {
        const start = keyboardStart;
        clearGesture();
        selectAt(start, keyboardPoint, "box", true);
      }
    }
  }

  function handleEscape(event) {
    if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
    if (pointer || keyboardStart) clearGesture();
    else if (openNumber !== null) closeCard({ focus: true });
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  toolbarButtons.forEach(button => button.addEventListener("click", () => {
    tool = button.dataset.tool;
    clearGesture();
    closeCard();
    sync();
  }));
  frame.addEventListener("keydown", handleCanvasKey);
  frame.addEventListener("focus", () => { crosshair.hidden = !frame.matches(":focus-visible"); });
  frame.addEventListener("blur", () => { crosshair.hidden = true; if (keyboardStart) clearGesture(); });
  frame.addEventListener("pointerdown", event => {
    if (!usable() || !event.isPrimary || event.button !== 0 || event.target.closest("[data-mark-number]")) return;
    event.preventDefault();
    closeCard();
    frame.setPointerCapture(event.pointerId);
    pointer = { id: event.pointerId, start: pointAt(event), tool };
  });
  frame.addEventListener("pointermove", event => {
    if (pointer?.id !== event.pointerId || pointer.tool !== "box") return;
    showEndpoints(pointer.start, pointAt(event));
  });
  frame.addEventListener("pointerup", event => {
    if (pointer?.id !== event.pointerId) return;
    const { start, tool: mode } = pointer;
    clearGesture();
    selectAt(start, pointAt(event), mode);
  });
  for (const type of ["pointercancel", "lostpointercapture"]) {
    frame.addEventListener(type, event => { if (pointer?.id === event.pointerId) clearGesture(); });
  }
  pins.addEventListener("click", event => {
    const button = event.target.closest("[data-mark-number]");
    const mark = findMark(button?.dataset.markNumber);
    if (mark) openCard(mark, { initiator: button, focus: event.detail === 0 });
  });
  editor.addEventListener("pointerdown", event => {
    if (event.target.closest("[data-mark-reference]") && event.pointerType === "mouse") {
      saveCaret();
      event.preventDefault();
    }
  });
  editor.addEventListener("click", event => {
    if (!usable()) return;
    const chip = event.target.closest("[data-mark-reference]");
    const mark = findMark(chip?.dataset.markReference);
    if (!mark) return;
    if (event.target.closest("[data-remove-reference]")) {
      if (openNumber === mark.number) closeCard();
      chip.remove();
      savedRange = null;
      editor.focus({ preventScroll: true });
      changed();
      announce(`已移除引用 ${mark.number}`);
    } else if (event.target.closest("[data-locate]")) {
      badgeNodes.get(mark.number)?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      openCard(mark, { initiator: chip.querySelector("[data-locate]"), focus: event.detail === 0 });
    }
  });
  editor.addEventListener("input", () => { saveCaret(); changed(); });
  editor.addEventListener("keyup", saveCaret);
  editor.addEventListener("mouseup", saveCaret);
  editor.addEventListener("paste", event => {
    if (!usable()) return;
    event.preventDefault();
    const value = event.clipboardData?.getData("text/plain");
    if (value) { saveCaret(); insertAtCaret(doc.createTextNode(value)); changed(); }
  });
  editor.addEventListener("drop", event => { if (event.dataTransfer?.types.includes("Files")) event.preventDefault(); });
  name.addEventListener("input", () => {
    const mark = findMark(openNumber);
    if (mark) { mark.manual = true; mark.label = name.value; changed(); }
  });
  description.addEventListener("input", () => {
    const mark = findMark(openNumber);
    if (mark) { mark.description = description.value; changed(); }
  });
  card.addEventListener("click", async event => {
    const button = event.target.closest("[data-card-action]");
    const mark = findMark(openNumber);
    if (!button || !mark || button.disabled) return;
    switch (button.dataset.cardAction) {
      case "close": closeCard({ focus: true }); break;
      case "delete":
        pending.get(mark.number)?.abort();
        pending.delete(mark.number);
        closeCard();
        marks = marks.filter(item => item !== mark);
        changed();
        frame.focus({ preventScroll: true });
        announce(`已删除标注 ${mark.number}`);
        break;
      case "include": {
        const existing = referenceChip(mark.number);
        closeCard();
        let focused;
        if (existing) {
          const range = doc.createRange();
          range.setStartAfter(existing);
          range.collapse(true);
          focused = focusComposer(range);
        } else {
          if (validRange(savedRange)) savedRange.collapse(false);
          focused = insertAtCaret(createChip(mark), doc.createTextNode("\u00a0"));
          changed();
          announce(`已添加标注 ${mark.number} 到对话`);
        }
        if (!focused) badgeNodes.get(mark.number)?.focus({ preventScroll: true });
        break;
      }
      case "send":
        sending = true;
        closeCard();
        sync();
        try { await onSend({ prompt: "", annotations: [payloadMark(mark)] }); }
        catch (error) { showToast(error.message || "提交标注改图失败"); }
        finally { sending = false; sync(); }
        break;
    }
  });
  root.addEventListener("keydown", handleEscape);
  card.addEventListener("keydown", handleEscape);
  doc.addEventListener("keydown", handleEscape);
  doc.addEventListener("pointerdown", event => {
    if (openNumber !== null && !card.contains(event.target) &&
      !event.target.closest?.("[data-mark-number], [data-locate]")) closeCard();
  });
  view.addEventListener("resize", queuePosition);
  view.addEventListener("scroll", queuePosition, { capture: true, passive: true });
  view.visualViewport?.addEventListener("resize", queuePosition);
  view.visualViewport?.addEventListener("scroll", queuePosition);
  const resize = new view.ResizeObserver(() => { paintMarks(); queuePosition(); });
  resize.observe(frame);
  resize.observe(card);
  sourceElement.addEventListener("load", () => {
    if (sourceElement.naturalWidth && sourceElement.naturalHeight) {
      frame.style.setProperty("--image-mark-edit-ratio", String(sourceElement.naturalWidth / sourceElement.naturalHeight));
    }
    paintMarks();
  });

  return {
    setActive(value) {
      const next = Boolean(value);
      if (active === next) return;
      active = next;
      root.hidden = toolbar.hidden = composer.hidden = !active;
      if (!active) { clearGesture(); closeCard(); }
      sync();
    },
    setBusy(value) {
      const next = Boolean(value);
      if (busy === next) return;
      busy = next;
      if (busy) { clearGesture(); closeCard(); }
      sync();
    },
    setSource(image) {
      const next = image?.dataUrl ? image : null;
      if (source?.dataUrl === next?.dataUrl && source?.id === next?.id) return;
      closeCard();
      clearGesture();
      cancelRecognition();
      source = next;
      marks = [];
      editor.replaceChildren();
      savedRange = null;
      keyboardPoint = { x: .5, y: .5 };
      crosshair.hidden = true;
      frame.hidden = !source;
      empty.hidden = Boolean(source);
      if (source) {
        frame.style.setProperty("--image-mark-edit-ratio", String(source.width && source.height ? source.width / source.height : 1));
        sourceElement.src = source.dataUrl;
      } else sourceElement.removeAttribute("src");
      sync();
    },
    getDraft() {
      if (!source) return { error: "请先上传一张原图" };
      const { prompt, prose, references } = readComposer();
      if (!references.length) return { error: "请将要修改的标注添加到对话" };
      if (!prose && !references.some(mark => mark.description.trim())) return { error: "请填写要怎么修改" };
      if (prompt.length > MAX_PROMPT) return { error: `编辑指令不能超过 ${MAX_PROMPT} 字` };
      return { prompt, annotations: references.map(payloadMark) };
    },
    captureDraft() {
      const { prompt, references } = readComposer();
      return {
        prompt,
        annotations: marks.map(mark => ({ ...payloadMark(mark), label: mark.label })),
        includedNumbers: references.map(mark => mark.number),
      };
    },
    restoreDraft(draft) {
      closeCard();
      clearGesture();
      cancelRecognition();
      const restored = new Map();
      for (const annotation of Array.isArray(draft?.annotations) ? draft.annotations : []) {
        const number = Number(annotation?.number);
        const selection = normalizedSelection(annotation?.selection);
        if (!selection || !Number.isInteger(number) || number < 1 || number > MAX_MARKS || restored.has(number)) continue;
        restored.set(number, { number, selection, label: String(annotation.label || "").slice(0, MAX_LABEL),
          description: String(annotation.description || "").slice(0, MAX_DESCRIPTION), manual: true });
      }
      marks = [...restored.values()];
      const included = Array.isArray(draft?.includedNumbers) ? draft.includedNumbers.map(Number) : marks.map(mark => mark.number);
      restoreComposer(typeof draft?.prompt === "string" ? draft.prompt : "", included);
      changed();
    },
    closeCard,
  };
}
