/**
 * [INPUT]: 依赖家具任务的冻结参数、飞书归档回执、共享成图卡片与画廊、家具场景和机位合同
 * [OUTPUT]: 提供按序成片卡片、逐图提交参数和实际提示词，支持预览、下载、归档、对比和复用
 * [POS]: public 的家具成片显示，由家具工作区传入任务快照与场景、机位和模型文案
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { fillSelect } from "./workbench-utils.js";
import { comparisonMedia, prepareBrowserImageDownload } from "./generation-results.js?v=15";
import { createImageResultCard, resultOutputSpecs, showResultGallery } from "./result-receipt.js";
import { furnitureCameraLabel, furniturePhotoTargetLabel } from "./furniture-showcase-camera.js";
import { FURNITURE_COMPOSITIONS, FURNITURE_LIGHTING, FURNITURE_SCENES } from "./furniture-showcase-config.js";

export function bindFurnitureCount(field, select) {
  let allowed = [];
  let selected = 1;
  function render() {
    field.hidden = !allowed.length;
    fillSelect(select, allowed.map(count => ({ value: String(count), label: `${count} 张` })), String(selected));
  }
  select.addEventListener("change", () => { selected = Number(select.value); });
  return {
    configure(counts) { allowed = counts ?? []; render(); },
    restore(value) { selected = value ?? 1; render(); },
    lock(locked) { select.disabled = locked || !allowed.length; },
    request: () => allowed.includes(selected) ? { imageCount: selected } : {},
  };
}

export function furnitureOutputs(result, request, readUrl) {
  const images = result?.images ?? [];
  const total = request.imageCount ?? images.length + (result?.failures?.length ?? 0);
  const batchMetadata = result?.upstream?.metadata;
  return images.map((image, index) => {
    const url = readUrl(image.url);
    if (!url) throw new Error("任务结果缺少可展示的成片。");
    const { actualOutputWidth, actualOutputHeight, requestedSize } = image.upstream?.metadata ?? batchMetadata ?? {};
    const size = actualOutputWidth > 0 && actualOutputHeight > 0 ? `${actualOutputWidth} × ${actualOutputHeight}` : undefined;
    const durationMs = image.durationMs ?? (total === 1 ? result.durationMs : null);
    return { url, index: image.index ?? index + 1, size, durationMs, sync: image.sync,
      requestedSize: requestedSize ?? batchMetadata?.requestedSize, sourceFileName: batchMetadata?.fileName,
      directorPromptVersion: batchMetadata?.director?.asset?.version };
  });
}

function furnitureReceiptParameters(request, output) {
  const optionLabel = (options, id) => options.find(option => option.id === id)?.label;
  const scene = optionLabel(FURNITURE_SCENES, request.resolvedScene) || optionLabel(FURNITURE_SCENES, request.scene);
  const camera = furniturePhotoTargetLabel(request.cameraPose) || furnitureCameraLabel(request.view, request.viewHeight);
  const sourceKind = { image: "图片", model: "GLB 模型" }[request.sourceKind];
  const requestedSize = output.requestedSize?.replace("x", " × ");
  return [["素材来源", sourceKind], ["参考图", output.sourceFileName], ["场景", scene], ["镜头", camera],
    ["正面偏移", sourceKind === "GLB 模型" && Number.isFinite(request.front) ? `${request.front}°` : undefined],
    ["构图", optionLabel(FURNITURE_COMPOSITIONS, request.composition)], ["细节目标", request.detailTarget],
    ["光照", optionLabel(FURNITURE_LIGHTING, request.lighting)], ["生成张数", request.imageCount],
    ["推理模型", request.directorModelLabel || request.directorModelKey],
    ["导演提示词版本", output.directorPromptVersion != null ? `v${output.directorPromptVersion}` : undefined],
    ["补充要求", request.requirements], ["请求尺寸", requestedSize !== output.size ? requestedSize : undefined]];
}

export function bindFurnitureResultGallery(root, { viewer, modelLabel, createSync, onReuse }) {
  const doc = root.ownerDocument;
  let current;
  let captions = [];
  let archives = [];

  function element(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  async function download(button, errorNote, result, output) {
    if (button.hasAttribute("aria-busy")) return;
    button.setAttribute("aria-busy", "true");
    errorNote.hidden = true;
    try {
      const model = modelLabel(result.request);
      const { objectUrl, fileName } = await prepareBrowserImageDownload({
        imageUrl: output.url, modelLabel: result.total > 1 ? `${model}-${output.index}` : model,
        outputFormat: result.request.outputFormat || "png",
      });
      const link = element("a");
      link.href = objectUrl;
      link.download = fileName;
      doc.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (error) {
      errorNote.textContent = `下载失败：${error.message}`;
      errorNote.hidden = false;
    } finally {
      button.removeAttribute("aria-busy");
    }
  }

  function outputCard(result, output) {
    const image = element("img");
    image.alt = result.total > 1 ? `第 ${output.index} 张家具宣传图` : "生成的家具宣传图";
    image.src = output.url;
    const { media, toggle } = comparisonMedia(image, result.comparisonImage, image.alt, false, true);
    media.classList.add("result-image-download-surface");
    viewer.bind(media, image, { renderComparison: preview => comparisonMedia(
      preview, result.comparisonImage, image.alt, media.classList.contains("comparison-active"),
    ) });
    const save = element("button", "result-image-download");
    const errorNote = element("p", "studio-error");
    errorNote.setAttribute("role", "alert");
    errorNote.hidden = true;
    save.type = "button";
    save.title = result.total > 1 ? `下载第 ${output.index} 张成片` : "下载成片";
    save.setAttribute("aria-label", save.title);
    save.innerHTML = '<svg aria-hidden="true"><use href="/icons/workbench.svg?v=2#download"></use></svg>';
    save.addEventListener("click", () => void download(save, errorNote, result, output));
    media.append(save);

    const actions = element("div", "result-card-actions");
    if (output.sync) {
      const container = element("div", "result-card-sync");
      const status = element("span");
      const link = element("a", "result-record-link", "飞书记录");
      const retry = element("button", "result-download-button", "重试同步");
      status.setAttribute("role", "status");
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      retry.type = "button";
      container.append(status, link, retry);
      actions.append(container);
      const archive = createSync({ container, status, link, retry });
      archive.show(output.sync);
      archives.push(archive);
    }
    if (toggle) actions.append(toggle);
    const reuse = element("button", "result-download-button result-reuse-button");
    reuse.type = "button";
    reuse.title = "复用参数";
    reuse.setAttribute("aria-label", `复用第 ${output.index} 张参数`);
    reuse.innerHTML = '<svg aria-hidden="true"><use href="/icons/workbench.svg?v=2#reuse"></use></svg>';
    reuse.addEventListener("click", onReuse);
    actions.append(reuse);
    const duration = Number.isFinite(output.durationMs) ? `${(output.durationMs / 1000).toFixed(1)} 秒` : null;
    const specs = resultOutputSpecs({ request: result.request, image: { url: output.url } });
    specs.size = output.size;
    const card = createImageResultCard(doc, { media, title: cardTitle(result, output), modelLabel: modelLabel(result.request), duration, actions, prompt: result.prompt,
      specs, parameters: furnitureReceiptParameters(result.request, output) });
    const caption = card.querySelector(".result-receipt");
    captions.push({ output, title: caption.querySelector(".result-card-title strong") });
    caption.append(errorNote);
    return card;
  }

  function failedCard({ index, error }) {
    const card = element("article", "result-card failed");
    const icon = element("div", "result-card-error", "!");
    icon.setAttribute("aria-hidden", "true");
    const copy = element("div");
    copy.append(element("strong", "", `第 ${index} 张失败`), element("p", "", error));
    card.append(icon, copy);
    return card;
  }

  function cardTitle(result, output) {
    const model = modelLabel(result.request);
    return result.total > 1 ? `${model} · 第 ${output.index} 张` : model;
  }

  function refreshMetadata() {
    for (const { output, title } of captions) title.textContent = cardTitle(current, output);
  }

  function render(result) {
    for (const archive of archives) archive.show(null);
    archives = [];
    current = result;
    captions = [];
    const slots = [...result.outputs, ...result.failures].sort((left, right) => left.index - right.index);
    showResultGallery(root, slots.map(slot => slot.url ? outputCard(result, slot) : failedCard(slot)));
  }

  return { render, refreshMetadata };
}
