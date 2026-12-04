/**
 * [INPUT]: 依赖各功能提供的成片媒体、操作节点及逐图参数回执
 * [OUTPUT]: 提供成片卡片与共享画廊，默认收起逐图全部参数，全景与标注编辑显示实际成图尺寸
 * [POS]: public 的共享成片呈现层，不负责生图、结果恢复或归档
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { MASK_FILL_ANNOTATION_MODE } from "./image-mask-fill-geometry.js";

const OUTPUT_FIELDS = ["ratio", "resolution", "size", "format", "quality"];
const receiptSpecs = new WeakMap();

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function submittedImagePrompt(result) {
  const metadata = result?.upstream?.metadata;
  return [result?.finalPrompt, result?.compiledPrompt, metadata?.prompt,
    metadata?.finalPromptCaptured === true ? metadata.finalPrompt : undefined]
    .find(value => typeof value === "string" && value.trim());
}

function outputSize(width, height, fallback) {
  const actual = [Number(width), Number(height)];
  if (actual.every(value => Number.isSafeInteger(value) && value > 0)) return actual.join(" × ");
  return /^\s*(\d+)\s*[x×]\s*(\d+)\s*$/i.exec(fallback || "")?.slice(1).join(" × ");
}

export function resultOutputSpecs(result = {}, { panorama = false } = {}) {
  const { request = {}, actual = {} } = result;
  const metadata = result.upstream?.metadata || {};
  const image = result.image || result.images?.[0] || {};
  const format = (image.type?.startsWith("image/") ? image.type.slice(6) : null)
    || metadata.actualOutputFormat || actual.outputFormat || request.outputFormat
    || /^data:image\/([a-z]+);base64,/i.exec(image.url || "")?.[1];
  const ratio = actual.aspectRatio || result.aspectRatio
    || (panorama ? undefined : request.resolvedRatio || request.ratio || request.aspectRatio);
  const resolution = panorama || request.maskFillMode === MASK_FILL_ANNOTATION_MODE ? undefined
    : actual.outputResolution || metadata.outputResolution || result.resolution || request.resolution;
  const quality = actual.quality || request.quality;
  return {
    ratio: /^\d+:\d+$/.test(ratio || "") ? ratio : undefined,
    resolution: typeof resolution === "string" && /^\d+(?:\.\d+)?K$/i.test(resolution) ? resolution.toUpperCase() : undefined,
    size: outputSize(image.width || metadata.actualOutputWidth || actual.actualOutputWidth,
      image.height || metadata.actualOutputHeight || actual.actualOutputHeight, panorama ? undefined : request.size),
    format: typeof format === "string" ? format.toUpperCase() : undefined,
    quality: typeof quality === "string" && quality !== "auto" ? `画质 ${quality}` : undefined,
  };
}

function formatSpecs(specs, keys) {
  return keys.map(key => specs[key]).filter(Boolean).join(" · ");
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
  const rows = new Map();
  for (const [label, value] of [["出图模型", modelLabel], ["画幅", specs.ratio], ["分辨率", specs.resolution],
    ["成图尺寸", specs.size || (measureImage ? "未读取" : undefined)], ["格式", specs.format], ["生成质量", specs.quality?.replace(/^画质 /, "")], ...parameters]) {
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
        if (measureImage && name === "成图尺寸") {
          const readSize = () => {
            const size = outputSize(measureImage.naturalWidth, measureImage.naturalHeight);
            if (size) cell.textContent = size;
          };
          measureImage.addEventListener("load", readSize, { once: true });
          readSize();
        }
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
  receiptSpecs.set(receipt, { specs, individual });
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
    return value && receipts.every(({ specs }) => specs[key] === value);
  }) : [];
  const individualKeys = OUTPUT_FIELDS.filter(key => !shared.includes(key));
  for (const { specs, individual } of receipts) {
    individual.textContent = formatSpecs(specs, individualKeys);
    individual.hidden = !individual.textContent;
  }
  gallery.replaceChildren(...cards);
  gallery.classList.toggle("multiple", cards.length > 1);
}
