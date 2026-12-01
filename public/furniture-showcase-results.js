/**
 * [INPUT]: 依赖家具成片及飞书归档回执、实际送模图词、共享结果画廊、归档交互、滑动对比和浏览器下载
 * [OUTPUT]: 提供生成张数、共享样式的成片信息行和批次参数详情，每张保留实际耗时、预览、下载、归档和右侧对比
 * [POS]: public 的家具成片显示，由家具工作区传入任务快照与场景、机位和模型文案
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { fillSelect } from "./workbench-utils.js";
import { comparisonMedia, prepareBrowserImageDownload } from "./generation-results.js?v=12";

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
  return images.map((image, index) => {
    const url = readUrl(image.url);
    if (!url) throw new Error("任务结果缺少可展示的成片。");
    const { actualOutputWidth, actualOutputHeight } = image.upstream?.metadata ?? result.upstream?.metadata ?? {};
    const size = actualOutputWidth && actualOutputHeight ? `${actualOutputWidth} × ${actualOutputHeight}`
      : request.size?.replace?.("x", " × ");
    const durationMs = image.durationMs ?? (total === 1 ? result.durationMs : null);
    return { url, index: image.index ?? index + 1, size, durationMs, sync: image.sync };
  });
}

export function bindFurnitureGenerationDetails({ details, parameters, prompt }) {
  const doc = parameters.ownerDocument;
  return (rows, actualPrompt) => {
    parameters.replaceChildren(...rows.filter(([, value]) => value != null && value !== "")
      .map(([label, value]) => {
        const row = doc.createElement("div");
        const term = doc.createElement("dt");
        const description = doc.createElement("dd");
        term.textContent = label;
        description.textContent = String(value);
        row.append(term, description);
        return row;
      }));
    prompt.textContent = typeof actualPrompt === "string" && actualPrompt.trim()
      ? actualPrompt : "本次回执未记录实际生图提示词。";
    details.open = false;
    details.hidden = false;
  };
}

export function bindFurnitureResultGallery(root, { viewer, describe, createSync }) {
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
      const { model } = describe(result.request, output);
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
    const { media, toggle } = comparisonMedia(image, result.comparisonImage, image.alt);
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

    const title = element("strong");
    const meta = element("p", "result-card-meta");
    captions.push({ output, title, meta });
    const caption = element("footer", "result-card-info");
    const summary = element("div", "result-card-summary");
    const identity = element("div", "result-card-title");
    identity.append(title);
    if (Number.isFinite(output.durationMs)) {
      identity.append(element("span", "result-card-duration", `${(output.durationMs / 1000).toFixed(1)} 秒`));
    }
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
    summary.append(identity, actions);
    caption.append(summary, meta, errorNote);
    const card = element("article", "result-card");
    card.append(media, caption);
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

  function refreshMetadata() {
    for (const { output, title, meta } of captions) {
      const { model, metadata } = describe(current.request, output);
      title.textContent = current.total > 1 ? `${model} · ${output.index}/${current.total}` : model;
      meta.textContent = metadata;
      meta.hidden = !metadata;
    }
  }

  function render(result) {
    for (const archive of archives) archive.show(null);
    archives = [];
    current = result;
    captions = [];
    const slots = [...result.outputs, ...result.failures].sort((left, right) => left.index - right.index);
    root.replaceChildren(...slots.map(slot => slot.url ? outputCard(result, slot) : failedCard(slot)));
    root.classList.toggle("multiple", slots.length > 1);
    refreshMetadata();
  }

  return { render, refreshMetadata };
}
