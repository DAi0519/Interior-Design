/**
 * [INPUT]: 依赖冻结参数与任务回执、设计系统任务反馈与图标、共享成片卡片与归档查询、原图和预览器
 * [OUTPUT]: 切换空闲、任务进度、异常和画廊，提供恢复动作、逐图参数、下载、独立飞书同步、对比和复用
 * [POS]: public 的生成结果呈现层，承接单模型最多四张或任意数量模型的成功与部分失败结果，隔离下载传输并按功能限定滑动对比与沉浸式预览
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { resultSyncLabel, secureImageUrl } from "./workbench-utils.js";
import { bindActionButton } from "./design-system/action-button.js";
import { createIcon } from "./design-system/icons.js";
import { renderTaskFeedbackRegion } from "./design-system/task-feedback.js";
import {
  createFailedResultCard, createImageResultCard, createResultReuseAction, createResultSyncActions, downloadPreparedResult,
  inlineResultFormat, mountResultDownload, resultOutputSpecs, showResultGallery, submittedImagePrompt, updateResultSyncActions,
} from "./result-receipt.js?v=4";
import { generationResultParameters } from "./result-parameters.js?v=13";
import { readResultSync, resolveResultSync, syncReceiptFeedback } from "./generation-sync.js?v=2";
import { bindResultImageViewer } from "./result-image-viewer.js?v=4";
import { cancelGenerationReveal, revealGenerationImage } from "./generation-feedback.js?v=4";
import {
  bindPanoramaViewer,
  isPanoramaPreviewFeature,
} from "./panorama-viewer.js?v=4";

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
  const format = inlineResultFormat(value);
  return new BlobType(chunks, { type: format ? `image/${format}` : match[1].toLowerCase() });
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
    const format = inlineResultFormat(imageUrl);
    if (!format) throw new Error("无法从成品读取可下载的图片格式");
    return {
      fileName: generatedClientImageFileName(modelLabel, format, now),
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
  reasons.className = "workspace-inline-error";
  for (const reason of new Set(failed.map(outcome => `${outcome.item.label} · ${failureReason(outcome)}`))) {
    const item = document.createElement("li");
    item.textContent = reason;
    reasons.append(item);
  }
  details.append(summary, reasons);
  return details;
}

export function comparisonMedia(resultImage, comparisonImage, modelLabel, startComparing = false, iconOnly = false) {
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
  const copy = iconOnly ? null : doc.createElement("span");
  toggle.append(createIcon(doc, "compare"));
  if (copy) toggle.append(copy);
  function renderToggle(active) {
    const label = active ? "只看结果" : "滑动对比";
    toggle.ariaPressed = String(active);
    toggle.title = label;
    toggle.setAttribute("aria-label", label);
    if (copy) copy.textContent = label;
  }
  media.classList.toggle("comparison-active", startComparing);
  renderToggle(startComparing);
  toggle.addEventListener("click", () => {
    const active = media.classList.toggle("comparison-active");
    renderToggle(active);
    if (active) range.focus({ preventScroll: true });
  });
  return { media, toggle };
}

export function bindGenerationResults({
  api, showToast, omitFailedCards = () => false, canReuse = () => false, onReuse,
  resultInput = () => undefined, onCheckTask = () => {}, onEmpty = () => {},
  elements = {
    empty: document.querySelector("#emptyState"),
    error: document.querySelector("#errorState"),
    errorIcon: document.querySelector("#errorState .error-icon"),
    errorTitle: document.querySelector("#errorState h3"),
    errorMessage: document.querySelector("#errorMessage"),
    errorAction: document.querySelector("#retryButton"),
    gallery: document.querySelector("#resultGallery"),
    summary: document.querySelector("#resultTaskSummary"),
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
  const syncActionsByCard = new WeakMap();
  const summaryCopy = elements.summary?.querySelector("p");
  const summaryAction = elements.summary?.querySelector("button");
  const loadingPreview = elements.loading.querySelector(".generation-feedback-preview");
  const taskActions = new Map([
    [summaryAction, onCheckTask], [elements.errorAction, undefined],
  ].filter(([button]) => button).map(([button, onActivate]) => [button, bindActionButton(button, { onActivate })]));

  function updateAction(button, label, checking = false) {
    if (!button) return;
    button.hidden = !label;
    button.classList.toggle("hidden", !label);
    taskActions.get(button).update({ state: checking ? "running" : "ready", text: label });
  }

  function setStage(stage, active = elements.gallery.ownerDocument.activeElement) {
    const focusRemoved = active && (active === elements.errorAction || active === summaryAction) &&
      (active.hidden || (stage !== "error" && active === elements.errorAction) || (stage !== "gallery" && active === summaryAction));
    if (stage !== "gallery") renderedResults = undefined;
    for (const [name, element] of Object.entries({
      empty: elements.empty,
      error: elements.error,
      gallery: elements.gallery,
      loading: elements.loading,
    })) {
      element.classList.toggle("hidden", name !== stage);
    }
    if (stage !== "gallery") elements.summary?.classList.add("hidden");
    if (focusRemoved) ({ error: elements.errorTitle, gallery: summaryCopy, loading: elements.loadingLabel })[stage]?.focus({ preventScroll: true });
  }

  function showError(message, { feedback, checking, retry } = {}) {
    const active = elements.gallery.ownerDocument.activeElement;
    renderId += 1;
    const kind = ["unconfirmed", "expired"].includes(feedback?.kind) ? feedback.kind : "error";
    renderTaskFeedbackRegion({ region: elements.error, heading: elements.errorTitle, message: elements.errorMessage, icon: elements.errorIcon },
      { kind, title: feedback?.title || "生成没有完成", detail: message, alertOnError: true });
    updateAction(elements.errorAction, feedback?.actionLabel || (retry ? "重新生成" : ""), checking);
    setStage("error", active);
  }

  function renderSummary(feedback, checking) {
    if (!summaryCopy) return;
    const message = [feedback?.title, feedback?.generationLabel, feedback?.detail].filter(Boolean).join(" · ");
    renderTaskFeedbackRegion({ region: elements.summary, message: summaryCopy }, { kind: feedback?.kind, detail: message });
    updateAction(summaryAction, feedback?.actionLabel || "", checking);
    elements.summary.classList.toggle("hidden", !message);
  }

  function currentSync(result) {
    return knownSync.get(result) || result.sync;
  }

  function updateCardSummary(card, result, label, sync = currentSync(result)) {
    const feedback = syncReceiptFeedback(sync?.status);
    const action = sync?.generationId && (sync.status === "unavailable" || sync.retryable === true) ? feedback.syncActionLabel : "";
    updateResultSyncActions(syncActionsByCard.get(card), {
      state: sync?.status, message: feedback.syncLabel || resultSyncLabel(result, sync), error: sync?.error,
      href: sync?.recordUrl, synced: sync?.status === "success", action,
      actionLabel: action ? `${action} ${label} 生成结果` : "",
    });
  }

  function ownCard(card, currentRenderId) {
    return archivedCards.has(card) ? card.isConnected : renderId === currentRenderId;
  }

  function showSyncReceipt(card, result, label, sync) {
    knownSync.set(result, sync);
    updateCardSummary(card, result, label, sync);
  }

  async function followSync(card, result, label, currentRenderId) {
    const receipt = currentSync(result);
    const generationId = receipt?.generationId;
    if (!generationId || receipt.status !== "pending" || pollingCards.has(card)) return;
    pollingCards.add(card);
    try {
      for (let attempt = 0; attempt < syncPollLimit; attempt += 1) {
        await wait(syncPollIntervalMs);
        if (!ownCard(card, currentRenderId)) return;
        try {
          const sync = await readResultSync(api, generationId);
          if (!ownCard(card, currentRenderId)) return;
          showSyncReceipt(card, result, label, sync);
          if (sync.status !== "pending") return;
        } catch (error) {
          if (!ownCard(card, currentRenderId)) return;
          if (error.statusCode === 404) {
            showSyncReceipt(card, result, label, { ...currentSync(result), status: "unavailable", error: "同步状态已过保留时间" });
            return;
          }
        }
      }
      showSyncReceipt(card, result, label, { ...currentSync(result), status: "unavailable", error: "同步状态暂未确认" });
    } finally {
      pollingCards.delete(card);
    }
  }

  async function resolveSync(card, result, label, button) {
    const receipt = currentSync(result);
    if (button.classList.contains("hidden") || button.hasAttribute("aria-busy") || !receipt?.generationId) return;
    const retry = receipt.status === "failed" && receipt.retryable === true;
    const currentRenderId = renderId;
    button.setAttribute("aria-busy", "true");
    button.setAttribute("aria-disabled", "true");
    try {
      const sync = await resolveResultSync(api, receipt, { retry });
      if (!ownCard(card, currentRenderId)) return;
      showSyncReceipt(card, result, label, sync);
      void followSync(card, result, label, currentRenderId);
    } finally {
      button.removeAttribute("aria-busy");
      button.removeAttribute("aria-disabled");
    }
  }

  function reuseButton(doc, context) {
    if (!onReuse || !canReuse(context)) return null;
    return createResultReuseAction(doc, { async onReuse() {
      if (!canReuse(context)) return;
      try {
        await onReuse(context);
      } catch (error) {
        showToast(error.message);
      }
    } });
  }

  function resultCard(outcome, { comparisonImage, featureMode, jobId }) {
    comparisonImage = outcome.comparisonImage || comparisonImage;
    const doc = elements.gallery.ownerDocument || document;
    if (outcome.status === "rejected") {
      return createFailedResultCard(doc, { title: outcome.item.label, message: failureReason(outcome) });
    }

    const result = outcome.value;
    const panoramaResult = featureMode === "panoramaEnhancement" || result.featureMode === "panoramaEnhancement"
      || Boolean(result.request?.panoramaLighting) || result.request?.sizeMode === "panorama-source";
    const resultFeatureMode = panoramaResult ? "panoramaEnhancement" : featureMode;
    const image = doc.createElement("img");
    image.alt = `${outcome.item.label} 生成结果`;
    image.src = secureImageUrl(result.images[0].url);
    const comparison = comparisonMedia(image, comparisonImage, outcome.item.label, false, true);
    imageViewer.bind(comparison.media, image, {
      renderComparison: comparison.toggle && (preview => comparisonMedia(
        preview, comparisonImage, outcome.item.label, comparison.media.classList.contains("comparison-active"),
      )),
    });
    const actions = doc.createElement("div");
    actions.className = "result-card-actions";
    const sync = createResultSyncActions(doc, { onAction: retry => resolveSync(card, result, outcome.item.label, retry) });
    actions.append(sync.container);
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
          outputFormat: result.request?.outputFormat,
        });
      });
      actions.append(preview);
    }
    const context = { outcome, featureMode, jobId };
    const reuse = reuseButton(doc, context);
    if (reuse) actions.append(reuse);
    const specs = resultOutputSpecs(result);
    const card = createImageResultCard(doc, {
      media: comparison.media,
      title: outcome.item.label,
      duration: Number.isFinite(result.durationMs) ? `${(result.durationMs / 1000).toFixed(1)} 秒` : "",
      actions,
      prompt: submittedImagePrompt(result),
      specs,
      measureImage: image,
      parameters: generationResultParameters(result, resultInput(context), resultFeatureMode),
    });
    syncActionsByCard.set(card, sync);
    mountResultDownload(comparison.media, {
      label: `下载 ${outcome.item.label} 生成结果`,
      onDownload: button => downloadPreparedResult(button, () => prepareBrowserImageDownload({
        imageUrl: result.images[0].url, modelLabel: outcome.item.label, outputFormat: result.request?.outputFormat,
      }), { onSuccess: () => showToast("图片已开始下载"), onError: error => showToast(`下载失败：${error.message}`) }),
    });
    updateCardSummary(card, result, outcome.item.label);
    return card;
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
        if (!reused) void followSync(card, successes[index].value, successes[index].item.label);
      }
      showResultGallery(gallery, cards);
    },
    showEmpty() {
      renderId += 1;
      onEmpty();
      setStage("empty");
    },
    showError,
    showLoading(message, feedback) {
      renderId += 1;
      const title = feedback?.title;
      const copy = title && !message?.startsWith(title) ? [title, message].filter(Boolean).join(" · ") : message;
      renderTaskFeedbackRegion({ region: elements.loading, message: elements.loadingLabel, preview: loadingPreview },
        { kind: "running", detail: copy });
      setStage("loading");
    },
    showResults(outcomes, { comparisonImage = null, featureMode, feedback, checking, jobId, reveal = false } = {}) {
      const active = elements.gallery.ownerDocument.activeElement;
      renderSummary(feedback, checking);
      // -------- 同一回执保留画廊节点与正在进行的图片揭示 --------
      const omitFailed = omitFailedCards();
      if (jobId && renderedResults?.jobId === jobId && renderedResults.outcomes === outcomes
        && renderedResults.comparisonImage === comparisonImage && renderedResults.featureMode === featureMode
        && renderedResults.omitFailed === omitFailed) { setStage("gallery", active); return; }
      const visible = omitFailed ? outcomes.filter(outcome => outcome.status === "fulfilled") : outcomes;
      const failed = omitFailed ? outcomes.filter(outcome => outcome.status === "rejected") : [];
      if (omitFailed && !visible.length) {
        showError([...new Set(failed.map(failureReason))].join("\n") || "本轮未生成图片", { feedback });
        return;
      }
      renderId += 1;
      const currentRenderId = renderId;
      const cards = visible.map((outcome) => resultCard(outcome, {
        comparisonImage,
        featureMode,
        jobId,
      }));
      showResultGallery(elements.gallery, cards);
      if (failed.length) elements.gallery.append(failureDisclosure(failed));
      if (reveal) elements.loadingLabel.textContent = "正在加载结果图…";
      setStage("gallery", active);
      renderedResults = { comparisonImage, featureMode, jobId, outcomes, omitFailed };
      visible.forEach((outcome, index) => {
        if (outcome.status === "fulfilled") {
          if (reveal) revealGenerationImage(cards[index].querySelector(".result-output-image"));
          void followSync(cards[index], outcome.value, outcome.item.label, currentRenderId);
        }
      });
    },
  };
}
