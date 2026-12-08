/**
 * [INPUT]: 依赖家具任务的冻结参数、逐图场景和模型、各场景送模回执及共享成图卡片与画廊
 * [OUTPUT]: 提供按提交顺序的成片、失败卡片和图片读取提示，以及逐图参数、实测像素和实际送模词
 * [POS]: public 的家具成片显示，由家具工作区传入任务快照与场景、机位和模型文案
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { fillSelect } from "./workbench-utils.js";
import { comparisonMedia, prepareBrowserImageDownload } from "./generation-results.js?v=27";
import {
  createFailedResultCard, createImageResultCard, createResultReuseAction, createResultSyncActions,
  downloadPreparedResult, mountResultDownload, resultOutputSpecs, showResultGallery,
} from "./result-receipt.js?v=4";
import { furnitureCameraLabel, furniturePhotoTargetLabel } from "./furniture-showcase-camera.js";
import { FURNITURE_LIGHTING, FURNITURE_SCENES } from "./furniture-showcase-config.js";

const hasMultipleScenes = request => request.scenes?.length > 1;
const optionLabel = (options, id) => options.find(option => option.id === id)?.label;
const sceneLabel = ({ scene, resolvedScene }, request) =>
  request.sceneTemplates?.[resolvedScene ?? scene]?.label ??
  optionLabel(FURNITURE_SCENES, resolvedScene) ?? optionLabel(FURNITURE_SCENES, scene);

export function bindFurnitureCount(field, select) {
  let allowed = [];
  let selected = 1;
  function render() {
    field.hidden = !allowed.length;
    if (allowed.length && !allowed.includes(selected)) selected = allowed[0];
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
  const total = request.totalImages ?? request.imageCount ?? images.length + (result?.failures?.length ?? 0);
  const batchMetadata = result?.upstream?.metadata;
  const multiScene = hasMultipleScenes(request);
  const singleModel = (request.modelKeys?.length ?? 1) === 1;
  return images.map((image, index) => {
    const url = readUrl(image.url);
    if (!url) throw new Error("任务结果缺少可展示的成片。");
    const { modelKey, model, modelLabel, quality, scene, resolvedScene } = image;
    const sceneReceipt = result?.sceneReceipts?.[resolvedScene ?? scene];
    const director = multiScene || sceneReceipt ? sceneReceipt?.director : batchMetadata?.director;
    const requestedSize = image.upstream?.metadata?.requestedSize ?? (singleModel ? batchMetadata?.requestedSize ?? request.size : undefined);
    const durationMs = image.durationMs ?? (total === 1 ? result.durationMs : null);
    const comparisonSource = result?.comparisonImages?.[modelKey]?.dataUrl;
    const comparisonUrl = comparisonSource && readUrl(comparisonSource);
    const { originalWidth, originalHeight } = batchMetadata ?? {};
    const originalSize = originalWidth > 0 && originalHeight > 0 ? `${originalWidth} × ${originalHeight}` : undefined;
    return { url, index: image.index ?? index + 1, durationMs, sync: image.sync, originalSize,
      scene, resolvedScene, modelKey, model, modelLabel, quality: quality === undefined && singleModel ? request.quality : quality,
      comparisonImage: comparisonUrl ? { dataUrl: comparisonUrl } : undefined,
      requestedSize, sourceFileName: batchMetadata?.fileName,
      prompt: multiScene ? sceneReceipt?.prompt : sceneReceipt?.prompt ?? batchMetadata?.prompt,
      directorModelLabel: director?.model?.label, directorPromptVersion: director?.asset?.version };
  });
}

function furnitureReceiptParameters(request, output) {
  const scene = sceneLabel(output, request) ?? (!hasMultipleScenes(request) ? sceneLabel(request, request) : undefined);
  const template = request.sceneTemplates?.[output.resolvedScene ?? output.scene ?? request.resolvedScene];
  const camera = furniturePhotoTargetLabel(request.cameraPose) || furnitureCameraLabel(request.view, request.viewHeight);
  const sourceKind = { image: "图片", model: "GLB 模型" }[request.sourceKind];
  const requestedSize = output.requestedSize?.replace("x", " × ");
  const multiScene = hasMultipleScenes(request);
  const multiModel = request.modelKeys?.length > 1;
  const countLabel = multiScene && multiModel ? "每组张数" : multiScene ? "每场景张数" : multiModel ? "每模型张数" : "生成张数";
  return [["素材来源", sourceKind], ["参考图", output.sourceFileName], ["原图尺寸", output.originalSize], ["场景", scene], ["镜头", camera],
    ["场景模板版本", template ? `v${template.version}` : undefined],
    ["正面偏移", sourceKind === "GLB 模型" && Number.isFinite(request.front) ? `${request.front}°` : undefined],
    ["光照", optionLabel(FURNITURE_LIGHTING, request.lighting)],
    [countLabel, request.imageCount],
    ["推理模型", output.directorModelLabel || request.directorModelLabel || request.directorModelKey],
    ["导演提示词版本", output.directorPromptVersion != null ? `v${output.directorPromptVersion}` : undefined],
    ["补充要求", request.requirements], ["请求尺寸", requestedSize], ["请求档位", request.resolution],
    ["请求格式", request.outputFormat?.toUpperCase()], ["请求质量", output.quality]];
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

  function resultModelLabel(request, output) {
    return output.modelLabel || modelLabel(output.modelKey || output.model ? output : request);
  }

  function cardIdentity(request, output) {
    const scene = hasMultipleScenes(request) ? sceneLabel(output, request) : undefined;
    return [scene, resultModelLabel(request, output)].filter(Boolean);
  }

  function outputCard(result, output) {
    const image = element("img");
    const title = cardTitle(result, output);
    image.alt = hasMultipleScenes(result.request) ? title
      : result.total > 1 ? `第 ${output.index} 张家具宣传图` : "生成的家具宣传图";
    image.src = output.url;
    const comparison = output.comparisonImage ?? result.comparisonImage;
    const { media, toggle } = comparisonMedia(image, comparison, image.alt, false, true);
    viewer.bind(media, image, { renderComparison: preview => comparisonMedia(
      preview, comparison, image.alt, media.classList.contains("comparison-active"),
    ) });
    const errorNote = element("p", "workspace-inline-error");
    errorNote.setAttribute("role", "alert");
    errorNote.hidden = true;
    mountResultDownload(media, {
      title: result.total > 1 ? `下载第 ${output.index} 张成片` : "下载成片",
      onDownload: button => downloadPreparedResult(button, () => {
        const identity = cardIdentity(result.request, output);
        if (result.total > 1) identity.push(output.index);
        return prepareBrowserImageDownload({ imageUrl: output.url, modelLabel: identity.join("-"),
          outputFormat: result.request.outputFormat || "png" });
      }, {
        onStart: () => { errorNote.hidden = true; },
        onError(error) { errorNote.textContent = `下载失败：${error.message}`; errorNote.hidden = false; },
      }),
    });

    const actions = element("div", "result-card-actions");
    if (output.sync) {
      const sync = createResultSyncActions(doc);
      actions.append(sync.container);
      const archive = createSync(sync);
      archive.show(output.sync);
      archives.push(archive);
    }
    if (toggle) actions.append(toggle);
    actions.append(createResultReuseAction(doc, { label: `复用第 ${output.index} 张参数`, onReuse }));
    const duration = Number.isFinite(output.durationMs) ? `${(output.durationMs / 1000).toFixed(1)} 秒` : null;
    const request = result.request;
    const specs = resultOutputSpecs({ image: { url: output.url } });
    const prompt = hasMultipleScenes(request) ? output.prompt : output.prompt ?? result.prompt;
    const card = createImageResultCard(doc, { media, title, modelLabel: resultModelLabel(request, output),
      duration, actions, prompt, specs, measureImage: image, parameters: furnitureReceiptParameters(request, output) });
    const caption = card.querySelector(".result-receipt");
    captions.push({ output, title: caption.querySelector(".result-card-title strong") });
    caption.append(errorNote);
    return card;
  }

  function failedTitle(result, failure) {
    const title = `第 ${failure.index} 张失败`;
    if (!(hasMultipleScenes(result.request) || failure.modelLabel || failure.modelKey || failure.model)) return title;
    return [...cardIdentity(result.request, failure), title].join(" · ");
  }

  function cardTitle(result, output) {
    const identity = cardIdentity(result.request, output);
    if (result.total > 1) identity.push(`第 ${output.index} 张`);
    return identity.join(" · ");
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
    showResultGallery(root, slots.map(slot => slot.url ? outputCard(result, slot)
      : createFailedResultCard(doc, { title: failedTitle(result, slot), message: slot.error })));
  }

  return { render, refreshMetadata };
}
