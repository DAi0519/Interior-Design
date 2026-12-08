/**
 * [INPUT]: 依赖各功能提供的成片媒体、下载与复用动作、同步状态、逐图参数回执及共享图标
 * [OUTPUT]: 提供成片与失败卡、下载与复用、原位呈现归档状态及失败原因，并逐图显示实际规格和完整参数
 * [POS]: public 的共享成片呈现层，接收宿主的业务动作和归档状态
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { sourceAspectLabel } from "./image-ratio.js";
import { createIcon } from "./design-system/icons.js";

const OUTPUT_FIELDS = ["ratio", "size", "format"];
const PNG_SIGNATURE = "\x89PNG\r\n\x1a\n";
const MEASURED_OUTPUT_FIELDS = ["ratio", "size"];
const receiptSpecs = new WeakMap();

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function createFailedResultCard(doc, { title, message = "生成失败" }) {
  const card = element(doc, "article", "result-card");
  card.classList.add("failed");
  const icon = element(doc, "div", "result-card-error");
  icon.setAttribute("aria-hidden", "true");
  icon.append(createIcon(doc, "alert"));
  const copy = element(doc, "div");
  copy.append(element(doc, "strong", "", title), element(doc, "p", "workspace-inline-error", message));
  card.append(icon, copy);
  return card;
}

export function mountResultDownload(media, { title = "下载图片", label = title, href, fileName, onDownload }) {
  const doc = media.ownerDocument;
  const control = element(doc, onDownload ? "button" : "a", "result-image-download");
  control.title = title;
  control.setAttribute("aria-label", label);
  control.append(createIcon(doc, "download"));
  if (onDownload) {
    control.type = "button";
    control.addEventListener("click", () => onDownload(control));
  } else {
    control.href = href;
    control.download = fileName;
  }
  media.classList.add("result-image-download-surface");
  media.append(control);
  return control;
}

export function startResultDownload(doc, { href, fileName }) {
  const link = doc.createElement("a");
  link.href = href;
  link.download = fileName;
  doc.body?.append(link);
  link.click();
  link.remove?.();
}

export async function downloadPreparedResult(control, prepare, { onStart, onSuccess, onError }) {
  if (control.hasAttribute("aria-busy")) return;
  control.setAttribute("aria-busy", "true");
  try {
    onStart?.();
    const { objectUrl, fileName } = await prepare();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    startResultDownload(control.ownerDocument, { href: objectUrl, fileName });
    onSuccess?.();
  } catch (error) {
    onError?.(error);
  } finally {
    control.removeAttribute("aria-busy");
  }
}

export function createResultReuseAction(doc, { label = "复用参数", onReuse }) {
  const button = element(doc, "button", "result-download-button result-reuse-button");
  button.type = "button";
  button.title = "复用参数";
  button.setAttribute("aria-label", label);
  button.append(createIcon(doc, "reuse"));
  button.addEventListener("click", onReuse);
  return button;
}

export function createResultSyncActions(doc, { action = "重试同步", actionLabel = action, onAction } = {}) {
  const container = element(doc, "div", "result-card-sync");
  const status = element(doc, "span");
  status.dataset.resultSyncStatus = "";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.tabIndex = -1;
  const link = element(doc, "a", "result-record-link", "飞书记录");
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.dataset.recordLink = "";
  link.hidden = true;
  const retry = element(doc, "button", "result-download-button", action);
  retry.type = "button";
  retry.dataset.syncRetry = "";
  retry.setAttribute("aria-label", actionLabel);
  retry.hidden = true;
  if (onAction) retry.addEventListener("click", () => onAction(retry));
  container.append(status, link, retry);
  return { container, status, link, retry };
}

function setResultActionVisible(node, visible) {
  node.hidden = !visible;
  node.classList.toggle("hidden", !visible);
}

export function updateResultSyncActions({ container, status, link, retry }, {
  state = "", message = "", error, href, synced = false, action = "", actionLabel = action, busy, blocked, visible = true,
} = {}) {
  const retryFocused = retry.ownerDocument.activeElement === retry;
  container.hidden = !visible;
  if (container.dataset.state !== state) container.dataset.state = state;
  const reason = (state === "failed" || state === "unavailable") && error && !message.includes(error) ? error : "";
  const copy = [message, reason].filter(Boolean).join("：");
  if (status.textContent !== copy) status.textContent = copy;
  status.classList.toggle("workspace-inline-error", state === "failed");
  setResultActionVisible(link, Boolean(href));
  if (href) link.href = href;
  else link.removeAttribute("href");
  container.classList.toggle("has-record", Boolean(href) && synced);
  setResultActionVisible(retry, Boolean(action));
  if (action && retry.textContent !== action) retry.textContent = action;
  if (actionLabel) retry.setAttribute("aria-label", actionLabel);
  if (busy !== undefined || blocked !== undefined) {
    retry.disabled = !action || Boolean(busy || blocked) && !retryFocused;
    if (busy) retry.setAttribute("aria-busy", "true");
    else retry.removeAttribute("aria-busy");
    if (busy || blocked) retry.setAttribute("aria-disabled", "true");
    else retry.removeAttribute("aria-disabled");
  }
  if (retryFocused && !action && visible && message) status.focus({ preventScroll: true });
}

export function submittedImagePrompt(result) {
  const metadata = result?.upstream?.metadata;
  const submittedSha = metadata?.submittedPromptSha256 || metadata?.promptSha256;
  return [result?.finalPrompt, result?.compiledPrompt,
    metadata?.finalPromptCaptured === true ? metadata.finalPrompt : undefined,
    /^[a-f0-9]{64}$/i.test(submittedSha || "") ? metadata.prompt : undefined]
    .find(value => typeof value === "string" && value.trim());
}

function validDimensions(image) {
  return [image?.width, image?.height].every(value => Number.isSafeInteger(value) && value > 0);
}

export function inlineResultFormat(url) {
  const dataStart = /^data:image\/(?:png|jpe?g|webp);base64,/i.exec(url || "")?.[0].length;
  if (!dataStart) return undefined;
  const prefix = url.slice(dataStart, dataStart + 64).replace(/\s+/g, "").slice(0, 16);
  if (!/^[a-z0-9+/]{16}$/i.test(prefix)) return undefined;
  const header = atob(prefix);
  if (header.startsWith(PNG_SIGNATURE)) return "png";
  if (header.startsWith("\xff\xd8\xff")) return "jpeg";
  if (header.startsWith("RIFF") && header.slice(8) === "WEBP") return "webp";
  return undefined;
}

export function resultOutputSpecs(result = {}) {
  const { actual = {} } = result;
  const metadata = result.upstream?.metadata || {};
  const image = result.image || result.images?.[0] || {};
  const dimensions = [image, { width: metadata.actualOutputWidth, height: metadata.actualOutputHeight },
    { width: actual.actualOutputWidth, height: actual.actualOutputHeight }].find(validDimensions);
  const format = image.url?.startsWith("data:") ? inlineResultFormat(image.url)
    : /^image\/(png|jpeg|webp)$/i.exec(image.type || "")?.[1] || metadata.actualOutputFormat;
  return {
    ratio: dimensions ? sourceAspectLabel(dimensions) : undefined,
    size: dimensions ? `${dimensions.width} × ${dimensions.height}` : undefined,
    format: /^(png|jpeg|webp)$/i.test(format || "") ? format.toUpperCase() : undefined,
  };
}

function formatSpecs(specs, keys) {
  return keys.map(key => specs[key]).filter(Boolean).join(" · ");
}

function renderIndividualSpecs({ individual, keys, specs }) {
  individual.textContent = formatSpecs(specs, keys);
  individual.hidden = !individual.textContent;
}

function createResultReceipt(doc, { title, modelLabel = title, duration, actions, prompt, specs = {}, parameters = [], measureImage }) {
  const receipt = element(doc, "footer", "result-card-info result-receipt");
  const summary = element(doc, "div", "result-card-summary");
  const identity = element(doc, "div", "result-card-title");
  identity.append(element(doc, "strong", "", title));
  if (duration) identity.append(element(doc, "span", "result-card-duration", duration));
  summary.append(identity);
  if (actions) summary.append(actions);

  const promptAvailable = typeof prompt === "string" && Boolean(prompt.trim());
  const individual = element(doc, "span", "result-receipt-specs");
  individual.hidden = true;
  receipt.append(summary);
  const measuredValue = measureImage ? "未读取" : undefined;
  const state = { specs: { ...specs }, individual, keys: OUTPUT_FIELDS, measuresImage: Boolean(measureImage) };
  const cells = new Map();
  const rows = new Map();
  for (const [label, value] of [["请求模型", modelLabel], ["画幅", measureImage ? measuredValue : specs.ratio],
    ["成图尺寸", measureImage ? measuredValue : specs.size], ["格式", specs.format], ...parameters]) {
    if (label && !rows.has(label) && (typeof value === "string" && value.trim() || Number.isFinite(value) || typeof value === "boolean")) {
      rows.set(label, typeof value === "boolean" ? (value ? "是" : "否") : String(value));
    }
  }
  if (rows.size || promptAvailable) {
    const details = element(doc, "details", "result-card-details result-receipt-details");
    const label = element(doc, "summary", "", "全部参数");
    label.append(individual);
    const body = element(doc, "div", "result-receipt-detail-body");
    if (rows.size) {
      const list = element(doc, "dl", "result-receipt-parameters");
      for (const [name, value] of rows) {
        const cell = element(doc, "dd", "", value);
        list.append(element(doc, "dt", "", name), cell);
        if (measureImage && (name === "成图尺寸" || name === "画幅")) cells.set(name, cell);
      }
      body.append(list);
    }
    if (promptAvailable) {
      const heading = element(doc, "h3", "result-receipt-prompt-title", "最终提示词");
      const promptText = element(doc, "pre", "result-final-prompt", prompt);
      promptText.tabIndex = 0;
      promptText.setAttribute("aria-label", "最终提示词正文");
      body.append(heading, promptText);
    }
    details.append(label, body);
    receipt.append(details);
  } else {
    individual.className += " result-receipt-specs-standalone";
    receipt.append(individual);
  }
  receiptSpecs.set(receipt, state);
  if (measureImage) {
    // ---- 摘要与展开参数从同一张成品图读取 ----
    for (const key of MEASURED_OUTPUT_FIELDS) delete state.specs[key];
    const readSize = () => {
      const { naturalWidth: width, naturalHeight: height } = measureImage;
      if (!validDimensions({ width, height })) return;
      const size = `${width} × ${height}`;
      const ratio = sourceAspectLabel({ width, height });
      Object.assign(state.specs, { size, ratio });
      cells.get("成图尺寸").textContent = size;
      cells.get("画幅").textContent = ratio;
      renderIndividualSpecs(state);
    };
    measureImage.addEventListener("load", readSize);
    measureImage.addEventListener("error", () => {
      for (const key of MEASURED_OUTPUT_FIELDS) delete state.specs[key];
      for (const cell of cells.values()) cell.textContent = "读取失败";
      renderIndividualSpecs(state);
    });
    readSize();
  }
  return receipt;
}

export function createImageResultCard(doc, { media, ...receiptOptions }) {
  const card = element(doc, "article", "result-card");
  card.append(media, createResultReceipt(doc, receiptOptions));
  return card;
}

export function showResultGallery(gallery, cards) {
  const receipts = cards.map(card => receiptSpecs.get(card.querySelector(".result-receipt"))).filter(Boolean);
  const shared = receipts.length > 1 ? OUTPUT_FIELDS.filter(key => {
    const value = receipts[0].specs[key];
    return value && receipts.every(({ specs, measuresImage }) =>
      !(measuresImage && MEASURED_OUTPUT_FIELDS.includes(key)) && specs[key] === value);
  }) : [];
  const individualKeys = OUTPUT_FIELDS.filter(key => !shared.includes(key));
  for (const receipt of receipts) {
    receipt.keys = individualKeys;
    renderIndividualSpecs(receipt);
  }
  gallery.replaceChildren(...cards);
  gallery.classList.toggle("multiple", cards.length > 1);
}
