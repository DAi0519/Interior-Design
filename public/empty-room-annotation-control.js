/**
 * [INPUT]: 依赖空房原图身份、任务阶段、画板、共享结果视图与标注入口图标
 * [OUTPUT]: 驱动右侧空房原图标注、共用底栏结果切换、首页缩略图入口和草稿恢复，校验未完成的标注与服务能力
 * [POS]: public 的空房设计上传与标注画板之间的控制器，由首页和专用工作台共用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createEmptyRoomAnnotationBoard } from "./empty-room-annotation.js?v=32";
import { iconHref } from "./design-system/icons.js";
import { bindImageToolWorkspace } from "./image-outpaint-workspace.js?v=8";

export function emptyRoomAnnotationAvailability(marks, version = 0) {
  if (!marks.length || version >= 6) return null;
  if (marks.some(mark => Array.isArray(mark?.strokes) && Array.isArray(mark.strokeWidths))) {
    return "支持调节粗细的涂色标注需要新版工作台服务，请重启工作台后再试";
  }
  if (version >= 5) return null;
  if (marks.some(mark => mark?.kind === "text")) {
    return "文字标注需要新版工作台服务，请重启工作台后再试";
  }
  if (version >= 4) return null;
  const groups = marks.filter(mark => Array.isArray(mark?.strokes));
  if (groups.some(({ strokes }) => strokes.some(stroke => Array.isArray(stroke) && stroke.length === 1))) {
    return "点状涂色标注需要新版工作台服务，请重启工作台后再试";
  }
  if (groups.length) return version >= 3 ? null : "彩色涂色标注需要新版工作台服务，请重启工作台后再试";
  return version >= 2 ? null : "当前工作台服务尚未支持新版空房标注，请重新启动服务或清除标注再试";
}

export function bindEmptyRoomAnnotationControl({ root = document, getSource, getMode, isWorkspace, getAnnotationVersion, onChange, showToast }) {
  const homeBoard = createEmptyRoomAnnotationBoard();
  const host = root.querySelector("#emptyRoomAnnotationHost");
  let sourceId;
  let annotations = [];
  let inlineSourceId;
  const inlineBoard = createEmptyRoomAnnotationBoard({ host, onChange: save });
  const workspace = bindImageToolWorkspace({ root: host.parentElement, prefix: "emptyRoomAnnotation",
    label: "空房设计工作区", previewLabel: "空房标注", previewSelector: "#emptyRoomAnnotationHost", footerSelectors: [],
    viewToolbarSelector: ".empty-room-annotation-toolbar", sharedEmpty: true,
    onShow: openInline, onHide: closeInline });

  function value() {
    const currentId = getSource()?.id;
    if (currentId !== sourceId) {
      sourceId = currentId;
      annotations = [];
    }
    return getMode() === "emptyRoom" ? annotations : [];
  }

  function updateTrigger(button, count) {
    const label = count ? `编辑空房标注，已有 ${count} 条` : "标注空房图";
    button.ariaLabel = label;
    button.title = label;
    button.querySelector("[data-annotation-count]").textContent = count || "";
  }

  function render() {
    const count = value().length;
    for (const button of root.querySelectorAll(".empty-room-annotation-trigger")) updateTrigger(button, count);
  }

  function save(next) {
    annotations = next;
    render();
    onChange();
  }

  function closeInline() {
    inlineSourceId = undefined;
    inlineBoard.close();
  }

  function openInline() {
    const source = getSource();
    if (!source?.dataUrl || inlineSourceId === source.id) return;
    closeInline();
    inlineSourceId = source.id;
    void inlineBoard.open({ sourceUrl: source.dataUrl, annotations: value() }).catch(error => {
      if (inlineSourceId !== source.id) return;
      workspace.setActive(false);
      showBoardError(error);
    });
  }

  function showBoardError(error) {
    showToast(error.message || "暂时无法打开标注画板");
  }

  async function openHome() {
    const source = getSource();
    if (getMode() !== "emptyRoom" || !source?.dataUrl) return;
    try {
      const result = await homeBoard.open({ sourceUrl: source.dataUrl, annotations: value() });
      if (!result || getMode() !== "emptyRoom" || getSource()?.id !== source.id) return;
      if (JSON.stringify(result.annotations) === JSON.stringify(value())) return;
      save(result.annotations);
    } catch (error) {
      showBoardError(error);
    }
  }

  function decoratePreview(preview) {
    if (getMode() !== "emptyRoom") return preview;
    const button = preview.ownerDocument.createElement("button");
    button.className = "empty-room-annotation-trigger";
    button.type = "button";
    button.setAttribute("aria-haspopup", "dialog");
    button.innerHTML = `<span class="empty-room-annotation-badge" aria-hidden="true">
      <span data-annotation-count></span>
      <svg class="ds-icon" aria-hidden="true"><use href="${iconHref("pencil")}"></use></svg>
    </span>`;
    button.prepend(preview);
    button.addEventListener("click", openHome);
    updateTrigger(button, value().length);
    return button;
  }

  function restore(marks) {
    value();
    annotations = sourceId && Array.isArray(marks) ? marks : [];
    if (inlineSourceId) closeInline();
    workspace.showPreview();
    render();
  }

  function syncWorkspace({ reveal = false } = {}) {
    const active = getMode() === "emptyRoom" && isWorkspace();
    workspace.setActive(active);
    if (!active) return;
    const source = getSource();
    workspace.setSource(source);
    if (reveal && source) {
      workspace.showPreview();
      root.querySelector("#workspacePanelDialog[open]")?.close();
    }
  }

  function setStage(stage, task) {
    if (getMode() !== "emptyRoom" || !isWorkspace()) return;
    syncWorkspace();
    workspace.setStage(stage, task);
  }

  return { decoratePreview, value, restore, syncWorkspace, setStage,
    hideWorkspace: () => workspace.setActive(false),
    validation() {
      return inlineBoard.pendingMessage() || emptyRoomAnnotationAvailability(value(), getAnnotationVersion());
    } };
}
