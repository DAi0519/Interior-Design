/**
 * [INPUT]: 依赖 Beta 样本集原图、共享二次编辑画布与尺寸规则、Beta 批次和识别 API
 * [OUTPUT]: 逐样本画布、可展开的出图参数摘要，以及按原图身份保存的草稿和批次设置
 * [POS]: public 的批量二次编辑控制器，将共享单图编辑器接到样本卡与任务提交
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createBetaRunId } from "./beta-run-id.js?v=3";
import { readBetaImage } from "./beta-upload.js?v=2";
import { bindImageMaskFill } from "./image-mask-fill.js";
import { MASK_FILL_IMAGE_POLICY, maskFillImageIssue, maskFillModel } from "./image-mask-fill-geometry.js?v=2";

const unloadedConfig = { modes: [], reason: "二次编辑配置尚未读取" };
const sampleAction = "[data-beta-mask-fill-sample]";

async function readSampleSource({ setId, sample }, signal) {
  const url = `/api/beta/sample-sets/${encodeURIComponent(setId)}/samples/${encodeURIComponent(sample.sampleId)}/source`;
  const response = await fetch(url, { signal, cache: "no-store" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `原图读取失败（${response.status}）`);
  }
  const blob = await response.blob();
  if (blob.size > MASK_FILL_IMAGE_POLICY.maxBytesPerImage) throw new Error("原图不能超过6MB");
  const [image, digest] = await Promise.all([
    readBetaImage(new File([blob], sample.name, { type: blob.type || sample.type })),
    blob.arrayBuffer().then(bytes => crypto.subtle.digest("SHA-256", bytes)),
  ]);
  const issue = maskFillImageIssue(image);
  if (issue) throw new Error(issue);
  const sha256 = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
  return { image, sha256 };
}

function mountSampleEditorLayout(root) {
  const doc = root.ownerDocument;
  const settings = root.querySelector(".mask-fill-settings");
  const toolbar = root.querySelector(".mask-fill-toolbar");
  const stage = doc.createElement("div");
  stage.className = "beta-mask-fill-stage";
  stage.append(root.querySelector(".mask-fill-preview"), toolbar);
  root.prepend(stage);

  const hint = doc.createElement("p");
  hint.className = "beta-mask-fill-mark-hint";
  hint.textContent = "点击图中要修改的位置";
  toolbar.append(hint);

  const composerLabel = doc.createElement("p");
  composerLabel.className = "beta-mask-fill-field-label";
  composerLabel.textContent = "编辑指令";
  root.querySelector("[data-mask-mark-composer]").prepend(composerLabel);
  root.querySelector(".mask-fill-setup > .section-heading").classList.add("visually-hidden");

  const parameters = doc.createElement("details");
  parameters.className = "beta-mask-fill-parameters";
  parameters.innerHTML = `
    <summary>
      <span>出图参数</span>
      <span data-beta-parameter-summary></span>
      <svg class="ds-icon" aria-hidden="true"><use href="/design-system/icons.svg#chevron-down"></use></svg>
    </summary>`;
  const outputFields = settings.querySelector(".output-parameters");
  outputFields.querySelector(".section-heading").classList.add("visually-hidden");
  parameters.append(outputFields, settings.querySelector("[data-mask-parameters]"));
  settings.append(parameters);
  const summary = parameters.querySelector("[data-beta-parameter-summary]");
  const selections = [...outputFields.querySelectorAll("select")];

  return {
    reset() {
      parameters.open = false;
      root.parentElement.scrollTop = settings.scrollTop = 0;
    },
    renderParameters() {
      const value = selections.filter(select => !select.closest("[hidden]"))
        .map(select => select.selectedOptions[0]?.label).filter(Boolean).join(" · ");
      if (summary.textContent !== value) summary.textContent = value;
    },
  };
}

export function createBetaMaskFillConfiguration({ api, elements, sampleLibrary, getState, onChange, showStatus }) {
  const { betaMaskFillDialog: dialog, betaMaskFillEditor: root, betaMaskFillTitle: title,
    betaMaskFillFileName: fileName, betaMaskFillNotice: notice, betaMaskFillDone: done, betaMaskFillClose: close,
    betaMaskFillOutputSize: outputSize, sampleList } = elements;
  const drafts = new Map();
  const doc = root.ownerDocument;
  const loading = dialog.querySelector("[data-beta-mask-loading]");
  let config = unloadedConfig;
  let session;
  let restoring = false;

  const active = () => getState().featureMode === "imageMaskFill";
  const sampleKey = (sample, setId = sampleLibrary.activeSampleSetId()) => JSON.stringify([setId, sample.sampleId]);
  const entryFor = sample => {
    const entry = drafts.get(sampleKey(sample));
    return entry?.previewUrl === sample.previewUrl ? entry : undefined;
  };

  function feedback(message = "", { error = false } = {}) {
    notice.textContent = message;
    notice.classList.toggle("error", error);
  }

  function renderEditorState() {
    if (restoring || !session?.image) return;
    layout.renderParameters();
    const issue = editor.validate()?.message || "";
    if (notice.textContent !== issue) feedback(issue);
    done.disabled = Boolean(issue);
  }

  const editor = bindImageMaskFill({
    root,
    getSourceImage: () => session?.image || null,
    emptyModel: doc.createElement("span"),
    emptySize: doc.createElement("span"),
    exactSize: outputSize,
    isActive: () => dialog.open && Boolean(session?.image),
    onChange: renderEditorState,
    showToast: message => feedback(message, { error: true }),
    revealComposer: () => root.querySelector("[data-mask-mark-composer]").scrollIntoView({ block: "nearest" }),
    async recognize({ dataUrl, name, size, type }, selection, { signal } = {}) {
      const result = await api("/api/image-mask-fill/recognize", {
        method: "POST", signal, body: JSON.stringify({ image: { dataUrl, name, size, type }, selection }),
      });
      return { label: result.suggestions?.[0]?.label || "" };
    },
  });
  const layout = mountSampleEditorLayout(root);
  const emptyDraft = editor.captureDraft();

  async function openSample(sample, button) {
    if (dialog.open || session || !sampleLibrary.isReady()) return;
    const request = {
      sample, button, setId: sampleLibrary.activeSampleSetId(), abort: new AbortController(),
    };
    session = request;
    title.textContent = "二次编辑";
    fileName.textContent = sample.name || "样本原图";
    fileName.title = fileName.textContent;
    outputSize.textContent = "";
    root.hidden = true;
    done.disabled = true;
    feedback();
    loading.textContent = "正在读取原图…";
    loading.classList.remove("error");
    loading.hidden = false;
    dialog.showModal();
    try {
      const { image, sha256 } = await readSampleSource(request, request.abort.signal);
      if (session !== request || !dialog.open || request.abort.signal.aborted) return;
      Object.assign(request, { image, sha256 });
      const key = sampleKey(sample, request.setId);
      const previous = drafts.get(key);
      restoring = true;
      try {
        loading.hidden = true;
        root.hidden = false;
        editor.renderSummary();
        editor.restoreDraft(previous?.sha256 === sha256 ? previous.draft : emptyDraft);
      } finally { restoring = false; }
      layout.reset();
      if (previous && previous.sha256 !== sha256) {
        drafts.delete(key);
        onChange();
      }
      renderEditorState();
    } catch (error) {
      if (session !== request || request.abort.signal.aborted) return;
      loading.textContent = error.message;
      loading.classList.add("error");
      loading.hidden = false;
      root.hidden = true;
    }
  }

  function saveDraft({ requireReady = false } = {}) {
    if (!session?.image) return false;
    const { sample, setId, image, sha256 } = session;
    const draft = editor.captureDraft();
    let issue = editor.validate()?.message || "";
    let input;
    if (!issue) {
      try {
        const { sharedInput, items: [item] } = editor.jobRequest({ image });
        const { maskImage, fillReferenceImage } = sharedInput;
        input = {
          ...item.input,
          ...(maskImage ? { maskImage } : {}),
          ...(fillReferenceImage ? { fillReferenceImage } : {}),
          maskFillModel: draft.modelKey,
          expectedSourceSha256: sha256,
        };
      } catch (error) { issue = error.message; }
    }
    drafts.set(sampleKey(sample, setId), { draft, input, issue, previewUrl: sample.previewUrl, sha256 });
    onChange();
    if (requireReady && issue) {
      feedback(issue, { error: true });
      return false;
    }
    return true;
  }

  function finish(requireReady = false) {
    if (session?.image && !saveDraft({ requireReady }) && requireReady) return;
    dialog.close();
  }

  close.addEventListener("click", () => finish());
  done.addEventListener("click", () => finish(true));
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    finish();
  });
  dialog.addEventListener("close", () => {
    const closed = session;
    closed?.abort.abort();
    editor.closeOverlays();
    session = undefined;
    editor.renderSummary();
    root.hidden = true;
    if (closed?.button.isConnected) closed.button.focus({ preventScroll: true });
  });

  sampleList.addEventListener("click", event => {
    const button = event.target.closest(sampleAction);
    if (!button || button.disabled || !active()) return;
    const sample = sampleLibrary.sourceImages().find(entry => entry.sampleId === button.dataset.betaMaskFillSample);
    if (sample) void openSample(sample, button);
  });

  function sampleIssue(sample) {
    const entry = entryFor(sample);
    if (!entry?.input) return entry?.issue || "请先设置二次编辑";
    const { maskFillMode, maskFillModel: key } = entry.input;
    const model = config.models?.find(candidate => candidate.key === key);
    const mode = (model?.modes || (key === "flux2Klein" ? config.modes : []))?.find(item => item.key === maskFillMode);
    return mode?.available ? "" : mode?.reason || "所选编辑模型或方式不可用，请重新选择";
  }

  function decorateSamples() {
    if (!active()) {
      sampleList.querySelectorAll(sampleAction).forEach(button => button.remove());
      return;
    }
    showStatus("二次编辑未就绪", { ready: Boolean(config.available) });
    const { job, taskState } = getState();
    const ready = sampleLibrary.isReady();
    const locked = sampleLibrary.isBusy() || taskState.submitting || taskState.recovering || job?.status === "running";
    const samples = sampleLibrary.sourceImages();
    [...sampleList.children].forEach((item, index) => {
      const sample = samples[index];
      let button = item.querySelector(sampleAction);
      if (!ready || !sample) { button?.remove(); return; }
      if (!button) {
        button = doc.createElement("button");
        button.type = "button";
        button.className = "quiet-button";
        button.setAttribute("aria-haspopup", "dialog");
        button.setAttribute("aria-controls", dialog.id);
        item.append(button);
      }
      button.dataset.betaMaskFillSample = sample.sampleId;
      button.disabled = Boolean(locked);
      const entry = entryFor(sample);
      const label = !sampleIssue(sample) ? "修改编辑设置" : entry ? "继续设置" : "设置二次编辑";
      if (button.textContent !== label) button.textContent = label;
      button.setAttribute("aria-label", `${sample.name}：${label}`);
    });
  }

  function reason() {
    if (!active()) return "";
    if (!config.available) return config.reason || "二次编辑未就绪";
    if (!sampleLibrary.isReady()) return "";
    for (const [index, sample] of sampleLibrary.sourceImages().entries()) {
      const issue = sampleIssue(sample);
      if (issue) return `第 ${index + 1} 张样本：${issue}`;
    }
    return "";
  }

  function selectedModels() {
    const keys = new Set(sampleLibrary.sourceImages().map(sample => entryFor(sample)?.input?.maskFillModel));
    return [...keys].filter(Boolean).map(maskFillModel);
  }

  function buildItems(startedAt) {
    const issue = reason() || sampleLibrary.startBlockReason();
    if (issue) throw new Error(issue);
    return sampleLibrary.sourceImages().map((sample, index) => {
      const { input } = entryFor(sample);
      const model = maskFillModel(input.maskFillModel);
      return {
        attempt: 1,
        caseId: sample.sampleId,
        sampleId: sample.sampleId,
        label: `${sample.name} · ${model.label}`,
        modelLabel: model.label,
        modelKey: model.key,
        runId: createBetaRunId({ modelKey: model.key, sequence: index + 1, startedAt }),
        input: { ...input, modelKey: model.key },
      };
    });
  }

  return {
    configure(value) { config = value || unloadedConfig; editor.configure(config); renderEditorState(); },
    renderFeature() {
      const visible = active();
      elements.betaOutputSettings.classList.toggle("hidden", visible);
      if (visible) elements.sourceFilesHint.textContent = "PNG / JPEG / WebP · 单张 6MB · 单边 4096px";
      return visible;
    },
    decorateSamples, reason, selectedModels, buildItems,
  };
}
