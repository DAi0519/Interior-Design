/**
 * [INPUT]: 依赖结果图片、共享关闭图标、对比渲染器、浮层关闭与归焦及预览样式
 * [OUTPUT]: 提供可交互的大图与滑动对比、可选原图操作，以及明确的关闭按钮、背景点击和归焦
 * [POS]: public 的二维结果大图交互层，由 generation-results 挂接，不新增卡片按钮
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindOverlayDismiss, restoreOverlayFocus } from "./design-system/overlay.js";
import { createIcon } from "./design-system/icons.js";

const DRAG_THRESHOLD = 6;

export function bindResultImageViewer({ action } = {}) {
  let dialog;
  let preview;
  let status;
  let header;
  let caption;
  let trigger;
  let focusBeforeOpen;
  let actionButton;
  let comparison;

  function clearComparison() {
    if (!comparison) return;
    preview.classList.remove("result-output-image");
    header.after(preview);
    comparison.media.remove();
    comparison.toggle.remove();
    comparison = null;
  }

  function createDialog(document) {
    dialog = document.createElement("dialog");
    dialog.className = "result-image-viewer ds-modal-surface ds-modal-scrim";
    dialog.tabIndex = -1;
    preview = document.createElement("img");
    preview.draggable = false;
    status = document.createElement("p");
    status.className = "result-image-viewer-status";
    status.setAttribute("role", "status");
    header = document.createElement("header");
    header.className = "result-image-viewer-header";
    caption = document.createElement("p");
    caption.className = "result-image-viewer-caption";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "result-image-viewer-close";
    close.setAttribute("aria-label", "关闭大图预览");
    close.append(createIcon(document, "close"));
    close.addEventListener("click", () => dialog.close());
    header.append(caption, close);
    dialog.append(header, preview, status);
    if (action) {
      actionButton = document.createElement("button");
      actionButton.type = "button";
      actionButton.className = "ghost-button result-image-viewer-action";
      actionButton.textContent = action.label;
      actionButton.addEventListener("click", event => {
        event.stopPropagation();
        dialog.close();
        action.run();
      });
      dialog.append(actionButton);
    }
    document.body.append(dialog);
    preview.addEventListener("load", event => {
      if (event.currentTarget === preview) status.hidden = true;
    });
    preview.addEventListener("error", event => {
      if (event.currentTarget !== preview || !preview.hasAttribute("src")) return;
      status.hidden = false;
      status.textContent = "图片加载失败，请关闭后重试";
    });
    bindOverlayDismiss(dialog);
    dialog.addEventListener("close", event => {
      if (event.currentTarget !== dialog || dialog.open) return;
      clearComparison();
      preview.removeAttribute("src");
      restoreOverlayFocus([trigger], { overlay: dialog, previous: focusBeforeOpen });
      trigger = null;
      focusBeforeOpen = null;
    });
  }

  function open(image, opener = image, renderComparison) {
    const doc = opener.ownerDocument || document;
    clearComparison();
    if (dialog?.ownerDocument !== doc) {
      dialog?.remove();
      createDialog(doc);
    }
    trigger = opener;
    focusBeforeOpen = doc.activeElement;
    status.textContent = "正在加载图片…";
    status.hidden = false;
    caption.textContent = image.alt;
    caption.title = image.alt;
    if (actionButton) actionButton.disabled = Boolean(action.disabled?.());
    dialog.setAttribute("aria-label", `${image.alt} · 大图预览`);
    preview.alt = image.alt;
    comparison = renderComparison?.(preview);
    if (comparison) {
      comparison.toggle.classList.add("result-image-viewer-compare");
      header.after(comparison.media);
      dialog.append(comparison.toggle);
    }
    preview.src = image.src;
    dialog.showModal();
    dialog.focus({ preventScroll: true });
  }

  return {
    open,
    bind(media, image, { renderComparison } = {}) {
      let gesture = null;
      const openImage = () => open(image, image, renderComparison);
      image.tabIndex = 0;
      image.setAttribute("role", "button");
      image.setAttribute("aria-haspopup", "dialog");
      image.setAttribute("aria-label", `查看大图：${image.alt}`);
      image.title = "点击查看大图";
      image.draggable = false;
      media.addEventListener("pointerdown", (event) => {
        gesture = { x: event.clientX, y: event.clientY, moved: false };
      });
      media.addEventListener("pointermove", (event) => {
        if (gesture && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > DRAG_THRESHOLD) {
          gesture.moved = true;
        }
      });
      media.addEventListener("pointercancel", () => {
        if (gesture) gesture.moved = true;
      });
      media.addEventListener("click", (event) => {
        const moved = gesture?.moved;
        gesture = null;
        if (moved || event.button > 0) return;
        if (event.target !== image && !event.target.classList.contains("result-comparison-range")) return;
        openImage();
      });
      image.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        if (!event.repeat) openImage();
      });
    },
  };
}
