/**
 * [INPUT]: 依赖共享拖放和附件卡、字节格式化、文件读取及图像尺寸
 * [OUTPUT]: 提供 8MB 图片读取、可复用的 Blob/飞书预览卡、样本长文件名展开、可选删除、多图拖放与单图参考图渲染及原位替换
 * [POS]: public 的 Beta跑图上传层，保持批量状态归 beta-app.js 管理
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindFileDrop, focusAfterFileRemoval } from "./design-system/file-drop.js";
import { createMediaAttachment } from "./design-system/media-attachment.js";
import { readImageDimensions } from "./image-ratio.js";
import { formatBytes, readFileAsInput } from "./workbench-utils.js";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const previewLists = new WeakMap();

export async function readBetaImage(file, { previewOnly = false } = {}) {
  if (!file || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error(`${file?.name || "文件"} 不是 PNG、JPEG 或 WebP`);
  }
  if (file.size > MAX_IMAGE_BYTES) throw new Error(`${file.name} 超过 8MB`);
  if (previewOnly) {
    const previewUrl = URL.createObjectURL(file);
    try {
      return { file, name: file.name, size: file.size, type: file.type, previewUrl,
        ...await readImageDimensions(previewUrl, file.name), lastModified: file.lastModified };
    } catch (error) {
      URL.revokeObjectURL(previewUrl);
      throw error;
    }
  }
  const input = await readFileAsInput(file);
  return {
    ...input,
    ...await readImageDimensions(input.dataUrl, file.name),
    lastModified: file.lastModified,
  };
}

function createImagePreview(doc, image, expandable) {
  const card = createMediaAttachment(doc, {
    src: image.previewUrl || image.dataUrl, name: image.name, loading: "lazy", expandable,
    metadata: [formatBytes(image.size), image.width && image.height && `${image.width} × ${image.height}`],
    hint: "拖入新图可直接替换",
    onRemove: () => card.onRemove?.(card.index),
  });
  return card;
}

export function renderImagePreviews(list, images, { onRemove, replaceEnabled = false, canRemove = () => true, reuse = false } = {}) {
  list.classList.toggle("replace-enabled", replaceEnabled);
  if (!replaceEnabled) list.classList.remove("dragging");
  const previous = previewLists.get(list);
  const next = reuse ? new Map() : null;
  const cards = images.map((image, index) => {
    const card = (reuse && previous?.get(image)) || createImagePreview(list.ownerDocument ?? document, image, reuse);
    card.hint.hidden = !replaceEnabled;
    card.remove.disabled = !canRemove(image);
    card.onRemove = onRemove;
    card.index = index;
    next?.set(image, card);
    return card.item;
  });
  if (!previous || !reuse) {
    previous?.forEach(card => card.destroy());
    list.replaceChildren(...cards);
  } else {
    for (const [image, card] of previous) {
      if (!next.has(image)) {
        card.destroy();
        list.removeChild(card.item);
      }
    }
    cards.forEach((card, index) => {
      if (list.children[index] !== card) list.insertBefore(card, list.children[index] || null);
    });
  }
  if (reuse) previewLists.set(list, next);
  else previewLists.delete(list);
}

export function renderBetaSingleReference({ list, dropZone, image, onRemove }) {
  const images = image ? [image] : [];
  renderImagePreviews(list, images, {
    replaceEnabled: Boolean(image), reuse: true,
    onRemove(index) {
      const input = dropZone.querySelector?.("input[type=file]");
      onRemove(index);
      if (input) focusAfterFileRemoval(list, index, input);
    },
  });
  dropZone.classList.toggle("hidden", Boolean(image));
}

export { bindFileDrop as bindImageDrop };
