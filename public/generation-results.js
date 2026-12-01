/**
 * [INPUT]: 依赖统一 API、技术摘要和同步状态、安全图片 URL、当前任务标识及原图、成片解码、浏览器下载、二维大图和全景预览器
 * [OUTPUT]: 提供当前与历史结果画廊、同一行的模型耗时及操作、图片右上角下载、飞书文字右侧的对比和复用
 * [POS]: public 的生成结果呈现层，承接单模型最多四张或任意数量模型的成功与部分失败结果，隔离下载传输并按功能限定滑动对比与沉浸式预览
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { resultMetadata, resultSyncLabel, secureImageUrl } from "./workbench-utils.js";
import { bindResultImageViewer } from "./result-image-viewer.js?v=4";
import { cancelGenerationReveal, revealGenerationImage } from "./generation-feedback.js?v=4";
import {
  bindPanoramaViewer,
  isPanoramaPreviewFeature,
} from "./panorama-viewer.js?v=2";

const DOWNLOAD_EXTENSIONS = Object.freeze({
  jpeg: "jpg",
  png: "png",
  webp: "webp",
});
const syncPollIntervalMs = 1500;
const syncPollLimit = 160;

export function normalizeComparisonSplit(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 50;
  return Math.max(0, Math.min(100, Math.round(number)));
}

export function comparisonValueText(value) {
  return `原图显示 ${normalizeComparisonSplit(value)}%`;
}

function wait(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function resultActionIcon(doc, href) {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  const icon = doc.createElementNS(svg.namespaceURI, "use");
  icon.setAttribute("href", href);
  svg.append(icon);
  return svg;
}

export function downloadFileNameFromHeader(value) {
  const match = String(value || "").match(/filename\*=UTF-8''([^;]+)/i);
  if (!match) return "生成结果.png";
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return "生成结果.png";
  }
}

export function generatedClientImageFileName(
  modelLabel,
  outputFormat,
  now = new Date(),
) {
  const format = String(outputFormat || "").toLowerCase();
  if (!DOWNLOAD_EXTENSIONS[format]) throw new Error("不支持下载这个图片格式");
  const model = String(modelLabel || "生成结果")
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "生成结果";
  const timestamp = now.toISOString().replace(/\.\d{3}Z$/, "Z").replace(/[:]/g, "-");
  return `${model}-${timestamp}.${DOWNLOAD_EXTENSIONS[format]}`;
}

export function isInlineImageUrl(value) {
  return /^data:image\/(?:png|jpe?g|webp);base64,/i.test(String(value || ""));
}

export function inlineImageBlob(
  value,
  {
    BlobType = Blob,
    decodeBase64 = (chunk) => atob(chunk),
  } = {},
) {
  const match = String(value || "").match(
    /^data:(image\/(?:png|jpe?g|webp));base64,([a-z0-9+/=\s]+)$/i,
  );
  if (!match) throw new Error("浏览器中的图片数据无效");
  const base64 = match[2].replace(/\s/g, "");
  const chunks = [];
  const base64ChunkSize = 4 * 1024 * 1024;
  for (let offset = 0; offset < base64.length; offset += base64ChunkSize) {
    const decoded = decodeBase64(base64.slice(offset, offset + base64ChunkSize));
    const bytes = new Uint8Array(decoded.length);
    for (let index = 0; index < decoded.length; index += 1) {
      bytes[index] = decoded.charCodeAt(index);
    }
    chunks.push(bytes);
  }
  return new BlobType(chunks, { type: match[1].toLowerCase() });
}

export async function prepareBrowserImageDownload(
  { imageUrl, modelLabel, outputFormat },
  {
    createObjectUrl = (blob) => URL.createObjectURL(blob),
    createInlineBlob = (value) => inlineImageBlob(value),
    fetchImpl = (...args) => fetch(...args),
    now = new Date(),
  } = {},
) {
  if (isInlineImageUrl(imageUrl)) {
    return {
      fileName: generatedClientImageFileName(modelLabel, outputFormat, now),
      objectUrl: createObjectUrl(createInlineBlob(imageUrl)),
      transport: "inline",
    };
  }

  const response = await fetchImpl("/api/image-download", {
    body: JSON.stringify({ imageUrl, modelLabel, outputFormat }),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `下载失败（${response.status}）`);
  }
  return {
    fileName: downloadFileNameFromHeader(response.headers.get("Content-Disposition")),
    objectUrl: createObjectUrl(await response.blob()),
    transport: "proxy",
  };
}

function failureReason(outcome) {
  return outcome.reason?.message || "生成失败";
}

function failureDisclosure(failed) {
  const details = document.createElement("details");
  details.className = "result-failure-note";
  const summary = document.createElement("summary");
  summary.textContent = `${failed.length} 张未生成`;
  const reasons = document.createElement("ul");
  for (const reason of new Set(failed.map(outcome => `${outcome.item.label} · ${failureReason(outcome)}`))) {
    const item = document.createElement("li");
    item.textContent = reason;
    reasons.append(item);
  }
  details.append(summary, reasons);
  return details;
}

export function comparisonMedia(resultImage, comparisonImage, modelLabel, startComparing = false) {
  const doc = resultImage.ownerDocument || document;
  const media = doc.createElement("div");
  media.className = "result-media";
  resultImage.className = "result-output-image";
  media.append(resultImage);
  if (!comparisonImage?.dataUrl) return { media, toggle: null };

  media.style.setProperty("--comparison-split", "50%");
  const before = doc.createElement("img");
  before.className = "result-before-image";
  before.src = secureImageUrl(comparisonImage.dataUrl);
  before.alt = `${modelLabel} 原图`;
  const divider = doc.createElement("div");
  divider.className = "result-comparison-divider";
  divider.ariaHidden = "true";
  const handle = doc.createElement("span");
  divider.append(handle);
  const beforeLabel = doc.createElement("span");
  beforeLabel.className = "result-comparison-label result-before-label";
  beforeLabel.textContent = "原图";
  const afterLabel = doc.createElement("span");
  afterLabel.className = "result-comparison-label result-after-label";
  afterLabel.textContent = "结果";
  const range = doc.createElement("input");
  range.className = "result-comparison-range";
  range.type = "range";
  range.min = "0";
  range.max = "100";
  range.value = "50";
  range.ariaLabel = `${modelLabel} 原图与生成结果对比分界`;
  range.setAttribute("aria-valuetext", comparisonValueText(50));
  range.addEventListener("input", () => {
    const split = normalizeComparisonSplit(range.value);
    media.style.setProperty("--comparison-split", `${split}%`);
    range.setAttribute("aria-valuetext", comparisonValueText(split));
  });
  range.addEventListener("pointerdown", (event) => {
    media.classList.add("comparison-dragging");
    range.setPointerCapture?.(event.pointerId);
  });
  const stopDragging = () => media.classList.remove("comparison-dragging");
  range.addEventListener("pointercancel", stopDragging);
  range.addEventListener("pointerup", stopDragging);
  media.append(before, divider, beforeLabel, afterLabel, range);

  const toggle = doc.createElement("button");
  toggle.type = "button";
  toggle.className = "result-download-button result-compare-button";
  toggle.textContent = "滑动对比";
  toggle.ariaPressed = "false";
  if (startComparing) {
    media.classList.toggle("comparison-active", true);
    toggle.ariaPressed = "true";
    toggle.textContent = "只看结果";
  }
  toggle.addEventListener("click", () => {
    const active = media.classList.toggle("comparison-active");
    toggle.ariaPressed = String(active);
    toggle.textContent = active ? "只看结果" : "滑动对比";
    if (active) range.focus();
  });
  return { media, toggle };
}

export function bindGenerationResults({
  api, showToast, omitFailedCards = () => false, renderDetails, canReuse = () => false, onReuse,
  elements = {
    empty: document.querySelector("#emptyState"),
    error: document.querySelector("#errorState"),
    errorMessage: document.querySelector("#errorMessage"),
    gallery: document.querySelector("#resultGallery"),
    loading: document.querySelector("#loadingState"),
    loadingLabel: document.querySelector("#loadingLabel"),
  },
}) {
  const imageViewer = bindResultImageViewer();
  let panorama;
  let renderId = 0;
  let renderedResults;
  const archivedCards = new WeakSet();
  const pollingCards = new WeakSet();
  const knownSync = new WeakMap();

  function setStage(stage) {
    if (stage !== "gallery") renderedResults = undefined;
    for (const [name, element] of Object.entries({
      empty: elements.empty,
      error: elements.error,
      gallery: elements.gallery,
      loading: elements.loading,
    })) {
      element.classList.toggle("hidden", name !== stage);
    }
  }

  function showError(message) {
    renderId += 1;
    elements.errorMessage.textContent = message;
    setStage("error");
  }

  function currentSync(result) {
    return knownSync.get(result) || result.sync;
  }

  function canRetrySync(sync) {
    return sync?.status === "failed" && Boolean(sync.generationId) && sync.retryable === true;
  }

  function updateCardSummary(card, result, sync = currentSync(result)) {
    const status = card.querySelector("[data-result-sync-status]");
    status.textContent = resultSyncLabel(result, sync);
    if (sync?.error) status.title = sync.error;
    else status.removeAttribute("title");
    const link = card.querySelector("[data-record-link]");
    link.classList.toggle("hidden", !sync?.recordUrl);
    if (sync?.recordUrl) link.href = sync.recordUrl;
    else link.removeAttribute("href");
    card.querySelector("[data-sync-retry]").classList.toggle("hidden", !canRetrySync(sync));
  }

  function ownCard(card, currentRenderId) {
    return archivedCards.has(card) ? card.isConnected : renderId === currentRenderId;
  }

  async function readSync(generationId, retry = false) {
    const route = `/api/sync-jobs/${encodeURIComponent(generationId)}`;
    const { sync } = retry ? await api(`${route}/retry`, { method: "POST", body: "{}" }) : await api(route);
    if (sync?.generationId !== generationId || !["pending", "success", "failed"].includes(sync.status)) {
      throw new Error("同步状态暂未确认");
    }
    return sync;
  }

  function showSyncReceipt(card, result, sync) {
    if (sync.status !== "unavailable") knownSync.set(result, sync);
    updateCardSummary(card, result, sync);
  }

  async function followSync(card, result, currentRenderId) {
    const receipt = currentSync(result);
    const generationId = receipt?.generationId;
    if (!generationId || receipt.status !== "pending" || pollingCards.has(card)) return;
    pollingCards.add(card);
    try {
      for (let attempt = 0; attempt < syncPollLimit; attempt += 1) {
        await wait(syncPollIntervalMs);
        if (!ownCard(card, currentRenderId)) return;
        try {
          const sync = await readSync(generationId);
          if (!ownCard(card, currentRenderId)) return;
          showSyncReceipt(card, result, sync);
          if (sync.status === "failed") showToast(sync.error ? `飞书同步失败：${sync.error}` : "飞书同步失败");
          if (sync.status !== "pending") return;
        } catch (error) {
          if (!ownCard(card, currentRenderId)) return;
          if (error.statusCode === 404) {
            showSyncReceipt(card, result, { ...currentSync(result), status: "unavailable", error: "同步状态已过保留时间" });
            return;
          }
        }
      }
      showSyncReceipt(card, result, { ...currentSync(result), status: "unavailable", error: "同步状态暂未确认" });
    } finally {
      pollingCards.delete(card);
    }
  }

  async function retrySync(card, result, button) {
    const receipt = currentSync(result);
    if (button.disabled || button.classList.contains("hidden") || !canRetrySync(receipt)) return;
    const currentRenderId = renderId;
    let failure;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    try {
      const sync = await readSync(receipt.generationId, true).catch(error => {
        failure = error;
        // -------- 请求返回不明时只读取原任务状态 --------
        return readSync(receipt.generationId).catch(checkError => checkError.statusCode === 404
          ? { ...receipt, status: "unavailable", error: "同步状态已过保留时间" } : null);
      });
      if (!ownCard(card, currentRenderId)) return;
      if (sync) {
        showSyncReceipt(card, result, sync);
        void followSync(card, result, currentRenderId);
      }
      if (failure && (!sync || sync.status === "failed")) showToast(`同步重试未确认：${failure.message}`);
    } finally {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }

  async function downloadImage(button, result, modelLabel) {
    if (button.hasAttribute("aria-busy")) return;
    button.setAttribute("aria-busy", "true");
    try {
      const download = await prepareBrowserImageDownload({
        imageUrl: result.images[0].url,
        modelLabel,
        outputFormat: result.request.outputFormat,
      });
      const link = (button.ownerDocument || document).createElement("a");
      link.download = download.fileName;
      link.href = download.objectUrl;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(download.objectUrl), 1000);
      showToast("图片已开始下载");
    } catch (error) {
      showToast(`下载失败：${error.message}`);
    } finally {
      button.removeAttribute("aria-busy");
    }
  }

  function reuseButton(doc, context) {
    if (!onReuse || !canReuse(context)) return null;
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "result-download-button result-reuse-button";
    button.title = "复用参数";
    button.setAttribute("aria-label", button.title);
    button.append(resultActionIcon(doc, "/icons/workbench.svg#reuse"));
    button.addEventListener("click", async () => {
      if (!canReuse(context)) return;
      try {
        await onReuse(context);
      } catch (error) {
        showToast(error.message);
      }
    });
    return button;
  }

  function resultCard(outcome, { comparisonImage, featureMode, jobId }) {
    const doc = elements.gallery.ownerDocument || document;
    const card = doc.createElement("article");
    card.className = "result-card";
    if (outcome.status === "rejected") {
      card.classList.add("failed");
      const icon = doc.createElement("div");
      icon.className = "result-card-error";
      icon.textContent = "!";
      const copy = doc.createElement("div");
      const model = doc.createElement("strong");
      const message = doc.createElement("p");
      model.textContent = outcome.item.label;
      message.textContent = failureReason(outcome);
      copy.append(model, message);
      card.append(icon, copy);
      return card;
    }

    const result = outcome.value;
    const image = doc.createElement("img");
    image.alt = `${outcome.item.label} 生成结果`;
    image.src = secureImageUrl(result.images[0].url);
    const comparison = comparisonMedia(image, comparisonImage, outcome.item.label);
    comparison.media.classList.add("result-image-download-surface");
    imageViewer.bind(comparison.media, image, {
      renderComparison: comparison.toggle && (preview => comparisonMedia(
        preview, comparisonImage, outcome.item.label, comparison.media.classList.contains("comparison-active"),
      )),
    });
    const caption = doc.createElement("footer");
    caption.className = "result-card-info";
    const summary = doc.createElement("div");
    summary.className = "result-card-summary";
    const copy = doc.createElement("div");
    const model = doc.createElement("strong");
    const meta = doc.createElement("span");
    const actions = doc.createElement("div");
    const duration = doc.createElement("span");
    const record = doc.createElement("a");
    const retry = doc.createElement("button");
    model.textContent = outcome.item.label;
    meta.dataset.resultMeta = "";
    actions.className = "result-card-actions";
    record.dataset.recordLink = "";
    record.className = "result-record-link hidden";
    record.target = "_blank";
    record.rel = "noreferrer";
    record.textContent = "飞书记录";
    retry.dataset.syncRetry = "";
    retry.className = "result-download-button hidden";
    retry.type = "button";
    retry.textContent = "重试同步";
    retry.setAttribute("aria-label", `重试同步 ${outcome.item.label} 生成结果`);
    retry.addEventListener("click", () => retrySync(card, result, retry));
    copy.className = "result-card-title";
    copy.append(model);
    if (Number.isFinite(result.durationMs)) {
      duration.className = "result-card-duration";
      duration.textContent = `${(result.durationMs / 1000).toFixed(1)} 秒`;
      copy.append(duration);
    }
    const sync = doc.createElement("div");
    const status = doc.createElement("span");
    sync.className = "result-card-sync";
    status.dataset.resultSyncStatus = "";
    status.setAttribute("role", "status");
    sync.append(status, retry, record);
    actions.append(sync);
    if (comparison.toggle) actions.append(comparison.toggle);
    if (isPanoramaPreviewFeature(featureMode)) {
      const preview = doc.createElement("button");
      preview.type = "button";
      preview.className = "result-download-button panorama-preview-button";
      preview.textContent = "360°预览";
      preview.ariaLabel = `360°预览 ${outcome.item.label} 生成结果`;
      preview.addEventListener("click", () => {
        panorama ??= bindPanoramaViewer({ prepareImage: prepareBrowserImageDownload, showToast });
        void panorama.open({
          imageUrl: result.images[0].url,
          modelLabel: outcome.item.label,
          outputFormat: result.request.outputFormat,
        });
      });
      actions.append(preview);
    }
    const reuse = reuseButton(doc, { outcome, featureMode, jobId });
    if (reuse) actions.append(reuse);
    summary.append(copy, actions);
    meta.className = "result-card-meta";
    meta.textContent = resultMetadata(result, undefined, { includeSync: false });
    caption.append(summary, meta);
    const details = renderDetails?.(doc, result, outcome.item.label);
    if (details) {
      details.classList.add("result-card-details");
      caption.append(details);
    }
    const download = doc.createElement("button");
    download.type = "button";
    download.className = "result-image-download";
    download.title = "下载图片";
    download.setAttribute("aria-label", `下载 ${outcome.item.label} 生成结果`);
    download.append(resultActionIcon(doc, "/icons/workbench.svg?v=2#download"));
    download.addEventListener("click", () => {
      void downloadImage(download, result, outcome.item.label);
    });
    comparison.media.append(download);
    card.append(comparison.media, caption);
    updateCardSummary(card, result);
    return card;
  }

  function renderGallery(gallery, cards) {
    const metadata = cards.map(card => card.querySelector("[data-result-meta]")).filter(Boolean);
    const common = metadata[0]?.textContent;
    const shared = Boolean(common && metadata.length > 1 && metadata.every(element => element.textContent === common));
    for (const element of metadata) element.hidden = shared;
    gallery.replaceChildren(...cards);
    gallery.classList.toggle("multiple", cards.length > 1);
    if (shared) {
      const note = gallery.ownerDocument.createElement("p");
      note.className = "result-card-meta result-batch-meta";
      note.textContent = common;
      gallery.append(note);
    }
  }

  return {
    showArchive(gallery, { outcomes = [], comparisonImage, featureMode }, jobId) {
      const successes = outcomes.filter(outcome => outcome.status === "fulfilled" && outcome.value?.images?.[0]?.url);
      if (!successes.length) return;
      // -------- 移动已有卡片保留对比状态、预览事件及正在进行的归档轮询 --------
      const existing = jobId && renderedResults?.jobId === jobId && renderedResults.outcomes === outcomes
        ? [...elements.gallery.querySelectorAll(".result-card:not(.failed)")]
        : [];
      const reused = existing.length === successes.length;
      const cards = reused ? existing : successes.map(outcome => resultCard(outcome, { comparisonImage, featureMode, jobId }));
      for (const [index, card] of cards.entries()) {
        const image = card.querySelector(".result-output-image");
        cancelGenerationReveal(image);
        image.loading = "lazy";
        archivedCards.add(card);
        if (!reused) void followSync(card, successes[index].value);
      }
      renderGallery(gallery, cards);
    },
    showEmpty() {
      renderId += 1;
      setStage("empty");
    },
    showError,
    showLoading(message) {
      renderId += 1;
      if (elements.loadingLabel.textContent !== message) elements.loadingLabel.textContent = message;
      setStage("loading");
    },
    showResults(outcomes, { comparisonImage = null, featureMode, jobId, reveal = false } = {}) {
      // -------- 同一回执保留画廊节点与正在进行的图片揭示 --------
      const omitFailed = omitFailedCards();
      if (jobId && renderedResults?.jobId === jobId && renderedResults.outcomes === outcomes
        && renderedResults.comparisonImage === comparisonImage && renderedResults.featureMode === featureMode
        && renderedResults.omitFailed === omitFailed) return;
      const visible = omitFailed ? outcomes.filter(outcome => outcome.status === "fulfilled") : outcomes;
      const failed = omitFailed ? outcomes.filter(outcome => outcome.status === "rejected") : [];
      if (omitFailed && !visible.length) {
        showError([...new Set(failed.map(failureReason))].join("\n") || "本轮未生成图片");
        return;
      }
      renderId += 1;
      const currentRenderId = renderId;
      const cards = visible.map((outcome) => resultCard(outcome, {
        comparisonImage,
        featureMode,
        jobId,
      }));
      renderGallery(elements.gallery, cards);
      if (failed.length) elements.gallery.append(failureDisclosure(failed));
      if (reveal) elements.loadingLabel.textContent = "正在加载结果图…";
      setStage("gallery");
      renderedResults = { comparisonImage, featureMode, jobId, outcomes, omitFailed };
      visible.forEach((outcome, index) => {
        if (outcome.status === "fulfilled") {
          if (reveal) revealGenerationImage(cards[index].querySelector(".result-output-image"));
          void followSync(cards[index], outcome.value, currentRenderId);
        }
      });
    },
  };
}
