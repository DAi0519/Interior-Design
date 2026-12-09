/**
 * [INPUT]: 依赖共享文件拖放和附件卡、文件读取、图片像素解码、格式识别及图片策略
 * [OUTPUT]: 提供分功能的原图读取状态、上传与替换、对话附件角标、含容量和像素上限的文件要求，以及已验证任务原图恢复
 * [POS]: public 的参考图上传交互层，供独立上传位与首页同一主参考图数据复用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindFileDrop, focusAfterFileRemoval } from "./design-system/file-drop.js";
import { createMediaAttachment } from "./design-system/media-attachment.js";
import { loadImage } from "./image-ratio.js";
import { referenceImageMime } from "./reference-image-format.js";
import { formatBytes, readFileAsDataUrl } from "./workbench-utils.js";

export function referenceUploadHint(policy, singleImage) {
  const formats = policy?.normalizeFormats ? "PNG / JPEG / WebP 等" : "PNG / JPEG / WebP";
  const details = [formats];
  const perImage = policy?.maxBytesPerImage;
  const total = policy?.maxTotalBytes;
  const limit = singleImage ? Math.min(perImage ?? Infinity, total ?? Infinity) : perImage ?? total;
  const scope = singleImage || perImage != null ? "单张" : "合计";
  if (Number.isFinite(limit)) details.push(`${scope} ${Math.floor(limit / 1024 / 1024)}MB`);
  if (Number.isSafeInteger(policy?.maxInputEdge) && policy.maxInputEdge > 0) details.push(`单边${policy.maxInputEdge}px`);
  return details.join(" · ");
}

async function readReferenceFile(file, normalizeFormats) {
  let dataUrl = await readFileAsDataUrl(file);
  let type = file.type;
  let size = file.size;
  let requiresConversion = false;
  if (normalizeFormats) {
    const comma = dataUrl.indexOf(",");
    const signature = atob(dataUrl.slice(comma + 1, comma + 17));
    const actualType = referenceImageMime(Uint8Array.from(signature, char => char.charCodeAt(0)));
    requiresConversion = !actualType;
    if (actualType) {
      type = actualType;
      dataUrl = `data:${type};base64,${dataUrl.slice(comma + 1)}`;
    }
  }

  const image = await loadImage(dataUrl, file.name);
  const { naturalWidth: width, naturalHeight: height } = image;
  if (requiresConversion) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error(`无法转换 ${file.name}`);
    context.drawImage(image, 0, 0);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.95));
    if (!blob) throw new Error(`无法转换 ${file.name}`);
    dataUrl = await readFileAsDataUrl(blob);
    type = blob.type;
    size = blob.size;
  }
  return { dataUrl, width, height, id: crypto.randomUUID(), name: file.name, size, type };
}

export function bindReferenceUpload({
  count,
  dropZone,
  getLimit,
  getPolicy,
  getSubject,
  input,
  list,
  getScope = () => null,
  isEnabled = () => true,
  onChange = () => {},
  onReadState = () => {},
  showToast,
}) {
  list.setAttribute("data-chat-attachment-list", "");
  const drafts = new Map();
  function draftFor(scope) {
    if (!drafts.has(scope)) drafts.set(scope, { images: [], epoch: 0, reads: new Set() });
    return drafts.get(scope);
  }

  function render() {
    const draft = draftFor(getScope());
    const { images } = draft;
    const enabled = isEnabled();
    input.disabled = !enabled;
    const policy = getPolicy();
    if (policy) input.accept = policy.normalizeFormats ? "" : policy.accept.join(",");
    if (!enabled) {
      draft.epoch += 1;
      dropZone.classList.remove("dragging");
    }
    const limit = getLimit();
    const replaceEnabled = canReplaceImage();
    count.textContent = `${images.length} / ${limit}`;
    dropZone.classList.toggle("hidden", images.length >= limit);
    list.classList.toggle("replace-enabled", replaceEnabled);
    if (!replaceEnabled) list.classList.remove("dragging");
    list.replaceChildren(...images.map((image, index) => {
      const card = createMediaAttachment(list.ownerDocument ?? document, {
        src: image.dataUrl, name: image.name,
        metadata: [formatBytes(image.size), image.width && image.height && `${image.width} × ${image.height}`],
        hint: replaceEnabled ? "拖入新图可直接替换" : "",
        onRemove() {
          remove(image.id);
          focusAfterFileRemoval(list, index, input);
        },
      });
      card.item.setAttribute("data-chat-attachment", "");
      card.remove.setAttribute("data-chat-attachment-remove", "");
      return card.item;
    }));
  }

  function remove(id) {
    const draft = draftFor(getScope());
    if (!draft.images.some(image => image.id === id)) return;
    draft.epoch += 1;
    const previousImages = draft.images;
    draft.images = previousImages.filter(image => image.id !== id);
    render();
    onChange({ images: draft.images.slice(), previousImages });
  }

  async function addFiles(fileList, { replace = false } = {}) {
    if (!isEnabled()) return;
    const policy = getPolicy();
    if (!policy) return;
    const limit = getLimit();
    const subject = getSubject();
    const scope = getScope();
    const draft = draftFor(scope);
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;
    const baseImages = replace ? [] : draft.images;
    const remaining = limit - baseImages.length;
    if (remaining <= 0) {
      showToast(`最多添加 ${limit} 张${subject}`);
      return;
    }
    const accepted = incoming.slice(0, remaining);
    if (incoming.length > remaining) {
      showToast(replace
        ? `本次只使用第一张${subject}替换旧图`
        : `本次只添加前 ${remaining} 张，最多支持 ${limit} 张${subject}`);
    }
    for (const file of accepted) {
      if (!policy.normalizeFormats && !policy.accept.includes(file.type)) {
        showToast(`${file.name} 不是 PNG、JPEG 或 WebP`);
        return;
      }
      if (policy.maxBytesPerImage != null && file.size > policy.maxBytesPerImage) {
        showToast(`${file.name} 超过单张 ${Math.floor(policy.maxBytesPerImage / 1024 / 1024)}MB 限制`);
        return;
      }
    }
    const currentBytes = baseImages.reduce((total, image) => total + image.size, 0);
    const incomingBytes = accepted.reduce((total, file) => total + file.size, 0);
    if (currentBytes + incomingBytes > policy.maxTotalBytes) {
      showToast(`${subject}合计不能超过 ${Math.floor(policy.maxTotalBytes / 1024 / 1024)}MB`);
      return;
    }

    // --- 单图仅在同步校验通过后取消旧读取，非法文件与取消不影响在途有效图片 ---
    const readEpoch = limit === 1 ? ++draft.epoch : draft.epoch;
    const read = { epoch: readEpoch };
    draft.reads.add(read);
    onReadState();
    try {
      let nextImages;
      try {
        nextImages = await Promise.all(accepted.map(file => readReferenceFile(file, policy.normalizeFormats)));
      } catch (error) {
        if (scope === getScope() && readEpoch === draft.epoch && isEnabled()) showToast(error.message);
        return;
      }
      // --- 清图或重选使旧读取失效。有效替换在此处一次提交。 ---
      const current = scope === getScope();
      if (readEpoch !== draft.epoch || (current && !isEnabled())) return;
      const next = replace ? nextImages : [...draft.images, ...nextImages];
      if (next.length > limit) {
        if (current) showToast(`最多添加 ${limit} 张${subject}`);
        return;
      }
      if (next.reduce((total, image) => total + image.size, 0) > policy.maxTotalBytes) {
        if (current) showToast(`${subject}合计不能超过 ${Math.floor(policy.maxTotalBytes / 1024 / 1024)}MB`);
        return;
      }
      const previousImages = draft.images;
      draft.images = next;
      if (!current) return;
      draft.reads.delete(read);
      render();
      onChange({ images: next.slice(), previousImages });
    } finally {
      draft.reads.delete(read);
      if (scope === getScope()) onReadState();
    }
  }

  function canReplaceImage() {
    return isEnabled() && getLimit() === 1 && draftFor(getScope()).images.length === 1;
  }

  bindFileDrop({ input, dropZone, list, canReplace: canReplaceImage,
    isEnabled, replaceOnPick: canReplaceImage, onFiles: addFiles });

  function clear({ notify = true } = {}) {
    const draft = draftFor(getScope());
    draft.epoch += 1;
    const previousImages = draft.images;
    draft.images = [];
    input.value = "";
    render();
    onReadState();
    if (notify) onChange({ images: [], previousImages });
  }

  const imagesForScope = scope => drafts.get(scope)?.images.slice() || [];
  function restore(images, { notify = true } = {}) {
    const draft = draftFor(getScope());
    const previousImages = draft.images;
    draft.epoch += 1;
    draft.images = [...images];
    input.value = "";
    render();
    onReadState();
    if (notify) onChange({ images: [...images], previousImages });
  }
  function isReading() {
    const draft = draftFor(getScope());
    return isEnabled() && Array.from(draft.reads).some(read => read.epoch === draft.epoch);
  }
  return { images: () => imagesForScope(getScope()), imagesForScope, isReading, addFiles, remove, render, clear, restore };
}
