/**
 * [INPUT]: 依赖结果图片与媒体容器、可选的共享对比渲染器、浏览器原生 dialog 和 result.css 的共享预览样式
 * [OUTPUT]: 提供可交互的大图与滑动对比、可选原图操作，以及明确的关闭按钮、背景点击和归焦
 * [POS]: public 的二维结果大图交互层，由 generation-results 挂接，不新增卡片按钮
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const DRAG_THRESHOLD = 6;
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

export function bindResultImageViewer({ action, comparisonView = false } = {}) {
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
    dialog.className = comparisonView ? "result-image-viewer result-image-viewer-with-comparison" : "result-image-viewer";
    dialog.tabIndex = -1;
    preview = document.createElement("img");
    preview.draggable = false;
    status = document.createElement("p");
    status.className = "result-image-viewer-status";
    status.setAttribute("role", "status");
    caption = document.createElement("p");
    caption.className = "result-image-viewer-caption";
    if (comparisonView) {
      header = document.createElement("header");
      header.className = "result-image-viewer-header";
      const close = document.createElement("button");
      close.type = "button";
      close.className = "result-image-viewer-close";
      close.setAttribute("aria-label", "关闭大图预览");
      const icon = document.createElementNS(SVG_NAMESPACE, "svg");
      icon.setAttribute("viewBox", "0 0 20 20");
      icon.setAttribute("aria-hidden", "true");
      const path = document.createElementNS(SVG_NAMESPACE, "path");
      path.setAttribute("d", "m6 6 8 8m0-8-8 8");
      icon.append(path);
      close.append(icon);
      close.addEventListener("click", () => dialog.close());
      header.append(caption, close);
      dialog.append(header, preview, status);
    } else dialog.append(preview, status, caption);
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
    if (!comparisonView) {
      const hint = document.createElement("span");
      hint.className = "result-image-viewer-hint";
      hint.textContent = action ? "点击图片或按 Esc 关闭" : "点击任意位置或按 Esc 关闭";
      dialog.append(hint);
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
    function onBackdrop(event) {
      if (event.target !== dialog) return false;
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
    }
    let backdropPress = false;
    dialog.addEventListener("pointerdown", (event) => {
      if (event.isPrimary !== false && event.button === 0) backdropPress = !event.ctrlKey && onBackdrop(event);
    });
    dialog.addEventListener("pointercancel", () => { backdropPress = false; });
    dialog.addEventListener("click", (event) => {
      if (!comparisonView || (!event.defaultPrevented && backdropPress && onBackdrop(event))) dialog.close();
      backdropPress = false;
    });
    dialog.addEventListener("close", event => {
      if (event.currentTarget !== dialog || dialog.open) return;
      backdropPress = false;
      clearComparison();
      preview.removeAttribute("src");
      const active = document.activeElement;
      if (trigger?.isConnected && (!comparisonView || active === focusBeforeOpen || active === document.body || dialog.contains(active))) {
        trigger.focus({ preventScroll: true });
      }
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
    comparison = comparisonView ? renderComparison?.(preview) : null;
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
