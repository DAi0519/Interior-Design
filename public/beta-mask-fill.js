/**
 * [INPUT]: 依赖 Beta 样本集原图和分方式设置存储、共享二次编辑画布、批次出图选择、Beta 批次和识别 API
 * [OUTPUT]: 左栏统一编辑方式与出图规格，单图按方式保存内容，按本批模型与规格展开独立 Run
 * [POS]: public 的批量二次编辑控制器，将共享单图编辑器接到样本卡与任务提交
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createBetaRunId } from "./beta-run-id.js?v=3";
import { BETA_MASK_FILL_EDIT_MODES, betaMaskFillRunInput, bindBetaMaskFillOutput } from "./beta-mask-fill-output.js?v=2";
import { createBetaMaskFillSettingsStore, suggestedBetaMaskFillMode } from "./beta-mask-fill-settings.js?v=2";
import { readBetaImage } from "./beta-upload.js?v=2";
import { bindImageMaskFill } from "./image-mask-fill.js?v=23";
import { MASK_FILL_IMAGE_POLICY, maskFillImageIssue } from "./image-mask-fill-geometry.js?v=2";
import { bindChoiceGrid } from "./design-system/form-controls.js";
import { mountParameterSection } from "./design-system/parameter-section.js";

const unloadedConfig = { modes: [], reason: "二次编辑配置尚未读取" };
const sampleAction = "[data-beta-mask-fill-sample]";
const conflictNotice = "该样本的编辑设置已更新。关闭后重新打开，再确认是否保存你的修改。";
const persistenceUnavailable = "当前服务尚未加载新版样本编辑设置，请更新工作台服务后刷新";
const MAX_LOCAL_DRAFTS = 16;
const modeStorageKey = "canvas-lab:beta:mask-fill-mode";
const modeKeys = BETA_MASK_FILL_EDIT_MODES.map(({ key }) => key);
const modeLabel = mode => BETA_MASK_FILL_EDIT_MODES.find(({ key }) => key === mode).label;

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

  const composerLabel = doc.createElement("p");
  composerLabel.className = "beta-mask-fill-field-label";
  composerLabel.textContent = "编辑指令";
  root.querySelector("[data-mask-mark-composer]").prepend(composerLabel);

  return () => { root.parentElement.scrollTop = settings.scrollTop = 0; };
}

export function createBetaMaskFillConfiguration({ api, elements, batchSettings, modeSettings, storage, sampleLibrary, getState, onChange, showStatus }) {
  const { betaMaskFillDialog: dialog, betaMaskFillEditor: root, betaMaskFillTitle: title,
    betaMaskFillFileName: fileName, betaMaskFillNotice: notice, betaMaskFillDone: done, betaMaskFillClose: close,
    sampleList } = elements;
  const drafts = new Map();
  const store = createBetaMaskFillSettingsStore({ api, onChange });
  const doc = root.ownerDocument;
  const loading = dialog.querySelector("[data-beta-mask-loading]");
  let config = unloadedConfig;
  let session;
  let restoring = false;
  let editMode = modeKeys[0];
  let preferredMode;
  try {
    const stored = storage.getItem(modeStorageKey);
    if (modeKeys.includes(stored)) preferredMode = editMode = stored;
  } catch { /* 当前会话仍可切换编辑方式 */ }

  const modeOptions = doc.createElement("div");
  modeOptions.className = "beta-mask-fill-mode-options";
  modeOptions.setAttribute("aria-labelledby", "betaMaskFillBatchModeTitle");
  mountParameterSection(modeSettings, { title: "编辑方式", titleId: "betaMaskFillBatchModeTitle", headingTag: "h3", content: [modeOptions] });
  const modePicker = bindChoiceGrid(modeOptions, {
    keyAttribute: "data-beta-mask-mode",
    onSelect(mode) {
      preferredMode = editMode = mode;
      try { storage.setItem(modeStorageKey, mode); } catch { /* 当前会话仍保留选择 */ }
      onChange();
    },
  });
  const output = bindBetaMaskFillOutput({ root: batchSettings, storage, onChange });

  const active = () => getState().featureMode === "imageMaskFill";
  const persistenceReady = () => getState().betaConfig?.maskFillSettingsByMode === true;
  const sampleKey = (sample, setId = sampleLibrary.activeSampleSetId(), mode = editMode) => JSON.stringify([setId, sample.sampleId, mode]);
  const savedFor = sample => store.status(sampleLibrary.activeSampleSetId(), sample);

  function feedback(message = "", { error = false } = {}) {
    notice.textContent = message;
    notice.classList.toggle("error", error);
  }

  function renderEditorState() {
    if (restoring || !session?.image || session.saving) return;
    const issue = editor.validate()?.message;
    const message = session.error || issue || session.reopenNotice || "";
    if (notice.textContent !== message) feedback(message, { error: Boolean(session.error) });
    done.disabled = Boolean(issue || session.conflict);
  }

  function editorChanged() {
    if (!restoring && session?.image) {
      session.dirty = true;
      if (!session.conflict) session.error = "";
    }
    renderEditorState();
  }

  const editor = bindImageMaskFill({
    root, contentOnly: true, externalMode: true,
    getSourceImage: () => session?.image || null,
    onChange: editorChanged,
    showToast: message => feedback(message, { error: true }),
    revealComposer: () => root.querySelector("[data-mask-mark-composer]").scrollIntoView({ block: "nearest" }),
    async recognize({ dataUrl, name, size, type }, selection, { signal } = {}) {
      const result = await api("/api/image-mask-fill/recognize", {
        method: "POST", signal, body: JSON.stringify({ image: { dataUrl, name, size, type }, selection }),
      });
      return { label: result.suggestions?.[0]?.label || "" };
    },
  });
  const resetLayout = mountSampleEditorLayout(root);

  async function openSample(sample, button) {
    if (dialog.open || session || !persistenceReady() || !sampleLibrary.isReady()) return;
    const request = {
      sample, button, mode: editMode, setId: sampleLibrary.activeSampleSetId(), abort: new AbortController(),
      revision: null, error: "", reopenNotice: "",
    };
    session = request;
    title.textContent = modeLabel(request.mode);
    fileName.textContent = sample.name || "样本原图";
    fileName.title = fileName.textContent;
    root.hidden = true;
    done.disabled = true;
    feedback();
    loading.textContent = "正在读取原图…";
    loading.classList.remove("error");
    loading.hidden = false;
    dialog.showModal();
    try {
      const [{ image, sha256 }, saved] = await Promise.all([
        readSampleSource(request, request.abort.signal), store.load(request.setId, sample),
      ]);
      if (session !== request || !dialog.open || request.abort.signal.aborted) return;
      const persisted = saved.byMode[request.mode];
      if (saved.settings && saved.settings.sha256 !== sha256) throw new Error("样本原图已改变，请重新确认样本集");
      Object.assign(request, { image, sha256, revision: saved.revision });
      const key = sampleKey(sample, request.setId, request.mode);
      const local = drafts.get(key);
      const previous = local?.sha256 === sha256 ? local : persisted;
      request.dirty = previous === local && Boolean(local);
      if (local && !request.dirty) drafts.delete(key);
      if (request.dirty && local.revision !== saved.revision) {
        request.reopenNotice = "当前显示未保存的修改。确认后保存会更新该样本的编辑设置。";
      }
      restoring = true;
      try {
        loading.hidden = true;
        root.hidden = false;
        editor.restoreSampleDraft(request.mode, previous?.draft);
      } finally { restoring = false; }
      resetLayout();
      renderEditorState();
    } catch (error) {
      if (session !== request || request.abort.signal.aborted) return;
      loading.textContent = error.message;
      loading.classList.add("error");
      loading.hidden = false;
      root.hidden = true;
    }
  }

  function captureSettings() {
    return { draft: editor.captureDraft(), sha256: session.sha256 };
  }

  function compileSettings() {
    const { draft, sha256 } = captureSettings();
    const { sharedInput, items: [item] } = editor.jobRequest({ image: session.image });
    const { maskImage } = sharedInput;
    return { draft, sha256, modelKeysByMode: { [draft.selectedMode]: [draft.modelKey] },
      inputs: [{ ...item.input, maskFillModel: draft.modelKey, expectedSourceSha256: sha256 }],
      ...(maskImage ? { assets: { maskImage } } : {}) };
  }

  function closeEditor() {
    if (session?.saving) return;
    if (session?.image && session.dirty) {
      const key = sampleKey(session.sample, session.setId, session.mode);
      drafts.delete(key);
      drafts.set(key, { ...captureSettings(), revision: session.revision });
      if (drafts.size > MAX_LOCAL_DRAFTS) drafts.delete(drafts.keys().next().value);
      onChange();
    }
    dialog.close();
  }

  async function saveEditor() {
    if (!session?.image || session.saving || session.conflict) return;
    const { setId, sample, mode, revision } = session;
    session.error = "";
    session.saving = root.inert = close.disabled = done.disabled = true;
    dialog.setAttribute("aria-busy", "true");
    done.textContent = "保存中…";
    feedback("正在保存样本编辑设置…");
    try {
      const settings = compileSettings();
      await store.save(setId, sample, settings, revision);
      drafts.delete(sampleKey(sample, setId, mode));
      session.dirty = false;
      onChange();
      dialog.close();
    } catch (error) {
      session.dirty = true;
      session.conflict = error.statusCode === 409;
      session.error = session.conflict ? conflictNotice : error.message;
      if (session.conflict) void store.load(setId, sample, { refresh: true }).catch(() => {});
    } finally {
      session.saving = root.inert = close.disabled = false;
      dialog.removeAttribute("aria-busy");
      done.textContent = "保存设置";
      renderEditorState();
    }
  }

  close.addEventListener("click", closeEditor);
  done.addEventListener("click", () => void saveEditor());
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    closeEditor();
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

  function sampleIssue(entry) {
    if (entry.phase === "loading") return "正在读取已保存设置";
    if (entry.phase === "error") return entry.error.message;
    if (!entry.byMode?.[editMode]?.input) return `请先设置${modeLabel(editMode)}`;
    return "";
  }

  function decorateSamples() {
    if (!active()) {
      store.activate(null);
      output.render(config, [], { visible: false, disabled: true });
      sampleList.querySelectorAll(sampleAction).forEach(button => button.remove());
      return;
    }
    store.activate(sampleLibrary.activeSampleSetId());
    showStatus(persistenceReady() ? "二次编辑未就绪" : persistenceUnavailable, { ready: config.available && persistenceReady() });
    const { betaConfig, job, taskState } = getState();
    const ready = sampleLibrary.isReady();
    const locked = !betaConfig || !persistenceReady() || sampleLibrary.isBusy() || taskState.submitting || taskState.recovering || job?.status === "running";
    const samples = sampleLibrary.sourceImages();
    const records = persistenceReady() ? samples.map(savedFor) : [];
    if (!session) editMode = preferredMode || suggestedBetaMaskFillMode(records, modeKeys);
    modePicker.render(BETA_MASK_FILL_EDIT_MODES.map(({ key, label }) => ({ value: key, label, disabled: locked })), [editMode]);
    output.render(config, savedSampleInputs(samples, records), { visible: true, disabled: locked, mode: editMode });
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
      const entry = records[index];
      const draft = drafts.get(sampleKey(sample));
      const label = entry?.phase === "loading" ? "正在读取设置…" : entry?.phase === "error" ? "重读编辑设置"
        : draft ? "继续设置 · 有未保存修改" : entry && !sampleIssue(entry) ? "修改编辑设置" : `设置${modeLabel(editMode)}`;
      if (button.textContent !== label) button.textContent = label;
      button.setAttribute("aria-label", `${sample.name}：${label}`);
    });
  }

  function reason() {
    if (!active()) return "";
    if (!persistenceReady()) return persistenceUnavailable;
    if (!config.available) return config.reason || "二次编辑未就绪";
    if (!sampleLibrary.isReady()) return "";
    for (const [index, sample] of sampleLibrary.sourceImages().entries()) {
      const issue = sampleIssue(savedFor(sample));
      if (issue) return `第 ${index + 1} 张样本：${issue}`;
    }
    return output.reason();
  }

  function savedSampleInputs(samples = sampleLibrary.sourceImages(), records = samples.map(savedFor)) {
    return samples.flatMap((sample, index) => {
      const input = records[index]?.byMode?.[editMode]?.input;
      return input ? [{ sample, input }] : [];
    });
  }

  function runCount() {
    return sampleLibrary.sampleCount() * output.selectedModels().length;
  }

  function buildItems(startedAt) {
    const issue = reason() || sampleLibrary.startBlockReason();
    if (issue) throw new Error(issue);
    const models = output.selectedModels();
    const settings = output.settings();
    let sequence = 0;
    return savedSampleInputs().flatMap(({ sample, input }) => models.map(model => ({
      attempt: 1,
      caseId: sample.sampleId,
      sampleId: sample.sampleId,
      label: `${sample.name} · ${model.label}`,
      modelLabel: model.label,
      modelKey: model.key,
      runId: createBetaRunId({ modelKey: model.key, sequence: ++sequence, startedAt }),
      input: betaMaskFillRunInput(input, model, settings),
    })));
  }

  return {
    configure(value) { config = value || unloadedConfig; editor.configure(config); renderEditorState(); },
    renderFeature() {
      const visible = active();
      elements.betaOutputSettings.classList.toggle("hidden", visible);
      return visible;
    },
    decorateSamples, reason, selectedModels: output.selectedModels, runCount, buildItems,
  };
}
