/**
 * [INPUT]: 依赖 Beta 样本集 DOM、beta-upload 懒加载和样本卡复用交互、同源 /api/beta/sample-sets 元信息/单样本上传/完成接口，以及外部单图读取、全景 2:1 源图校验与状态回调
 * [OUTPUT]: 提供样本目录预读、按任务保留的草稿和本次房型、样本二次编辑设置版本、图片复用、逐张续传与回读、启动前样本状态；按文件名浏览过滤保留原顺序及批次范围，样本详情等候、错误和重读就地展示，搜索回显全批范围
 * [POS]: public 的 Beta 可复用样本库控制器，把样本资产生命周期与可见飞书同步证据从 beta-app 的运行编排中分离
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindImageDrop, renderImagePreviews } from "./beta-upload.js?v=3";
import { isEmptyRoomDesign } from "./room-renovation.js";

function imageIdentity(image) {
  return `${image.name}:${image.size}:${image.lastModified || 0}`;
}

function isTextSet(sampleSet) {
  return sampleSet.featureMode === "free" && sampleSet.sampleType !== "image";
}

export function createBetaSampleLibrary({
  api,
  elements,
  onChange,
  onError,
  onSelectionChange = () => {},
  readImage,
  validateSourceImage = () => {},
  canSave = () => true,
}) {
  const state = {
    activeSampleSetId: "",
    busy: false,
    catalogLoading: false,
    draftSampleSetId: "",
    featureMode: "",
    mode: "library",
    requestedSampleSetId: "",
    sampleSets: [],
    sourceImages: [],
    textSampleIds: [],
    syncDetail: "",
    syncMessage: "读取飞书中",
    syncState: "syncing",
  };
  let mutationBusy = false;
  let loadRevision = 0;
  let catalogRevision = 0;
  const rememberedSelections = new Map();
  const sampleDrafts = new Map();
  const roomTypeDrafts = new Map();
  const roomFields = new WeakMap();

  function setSyncStatus(message, syncState, detail = "") {
    state.syncDetail = detail;
    state.syncMessage = message;
    state.syncState = syncState;
    elements.sampleSetSyncStatus.title = detail;
    elements.sampleSetSyncStatus.setAttribute(
      "aria-label",
      detail ? `${message}：${detail}` : message,
    );
  }

  function setsForFeature() {
    if (!state.featureMode) return [];
    return state.sampleSets.filter((sampleSet) => state.featureMode === "free" || !isTextSet(sampleSet));
  }

  function preferredSet(preferredSampleSetId = rememberedSelections.get(state.featureMode)) {
    const sampleSets = setsForFeature();
    return sampleSets.find((sampleSet) => sampleSet.sampleSetId === preferredSampleSetId)
      || sampleSets.find((sampleSet) => sampleSet.featureMode === state.featureMode && !isTextSet(sampleSet))
      || sampleSets.find((sampleSet) => !isTextSet(sampleSet))
      || sampleSets[0];
  }

  function sampleCount() {
    return state.sourceImages.length || state.textSampleIds.length;
  }

  function isReady() {
    return Boolean(!state.busy && state.activeSampleSetId && sampleCount());
  }

  function startBlockReason() {
    if (isReady()) return "";
    if (state.syncState === "error" || state.syncState === "syncing") return state.syncMessage;
    if (state.busy) return "正在处理样本";
    if (state.mode === "create") return sampleCount() ? "请先保存样本集" : "请添加样本图片";
    return "请选择样本集";
  }

  function renderCatalog() {
    const sampleSets = setsForFeature();
    elements.sampleSetSelect.replaceChildren(...(sampleSets.length
      ? sampleSets.map((sampleSet) => Object.assign(document.createElement("option"), {
        selected: sampleSet.sampleSetId === (state.requestedSampleSetId || state.activeSampleSetId),
        textContent: `${sampleSet.name} · ${sampleSet.sampleCount} 个${isTextSet(sampleSet) ? " · 历史文本集" : ""}`,
        value: sampleSet.sampleSetId,
      }))
      : [Object.assign(document.createElement("option"), {
        textContent: "暂无可用样本集",
        value: "",
      })]));
    elements.sampleSetSelect.disabled = (state.busy && !state.requestedSampleSetId) || sampleSets.length === 0;
  }

  function rememberRoomType(image) {
    if (state.mode !== "library" || !state.activeSampleSetId) return;
    let draft = roomTypeDrafts.get(state.featureMode);
    if (draft?.sampleSetId !== state.activeSampleSetId) {
      draft = { sampleSetId: state.activeSampleSetId, rooms: new Map() };
      roomTypeDrafts.set(state.featureMode, draft);
    }
    draft.rooms.set(image.sampleId, { roomType: image.roomType, roomTypeDetail: image.roomTypeDetail });
  }

  function filterSampleList() {
    if (!elements.betaSampleSearch) return;
    const query = elements.betaSampleSearch.value.trim().toLocaleLowerCase();
    const showSearch = state.mode === "library" && state.sourceImages.length > 0;
    elements.betaSampleSearch.disabled = state.busy;
    elements.betaSampleSearchField.classList.toggle("hidden", !showSearch);
    let matching = 0;
    [...elements.sampleList.children].forEach((item, index) => {
      const matches = !showSearch || String(state.sourceImages[index].name || "").toLocaleLowerCase().includes(query);
      item.classList.toggle("hidden", !matches);
      if (matches) matching += 1;
    });
    const summary = elements.betaSampleSearchSummary;
    if (summary) {
      summary.classList.toggle("hidden", !showSearch || !query);
      const total = state.sourceImages.length;
      summary.textContent = showSearch && query
        ? `找到 ${matching} / ${total} 个样本。本批仍使用全部 ${total} 个样本。` : "";
    }
  }

  function sampleRoomFields(item, image) {
    if (roomFields.has(item)) return roomFields.get(item);
    const field = document.createElement("label");
    field.className = "field beta-sample-room";
    const label = document.createElement("span");
    const select = document.createElement("select");
    select.append(...[...elements.roomTypeSelect.options].map((option) => option.cloneNode(true)));
    select.value = image.roomType || "";
    select.setAttribute("aria-label", `${image.name} 房间类型`);
    const detail = document.createElement("input");
    detail.placeholder = "具体空间类型，例如：衣帽间";
    detail.maxLength = 40;
    detail.value = image.roomTypeDetail || "";
    detail.setAttribute("aria-label", `${image.name} 具体空间类型`);
    detail.classList.toggle("hidden", select.value !== "其他");
    select.addEventListener("change", () => {
      image.roomType = select.value;
      image.roomTypeDetail = "";
      detail.value = "";
      detail.classList.toggle("hidden", select.value !== "其他");
      rememberRoomType(image);
      onChange();
    });
    detail.addEventListener("input", () => {
      image.roomTypeDetail = detail.value;
      rememberRoomType(image);
      onChange();
    });
    field.append(label, select, detail);
    item.append(field);
    const controls = { label, select, detail };
    roomFields.set(item, controls);
    return controls;
  }

  function renderSamples() {
    elements.sampleCount.textContent = state.requestedSampleSetId ? "" : `${sampleCount()} 个样本`;
    elements.sampleList.classList.toggle("hidden", state.sourceImages.length === 0);
    renderImagePreviews(elements.sampleList, state.sourceImages, {
      canRemove: () => !state.busy && !state.draftSampleSetId,
      reuse: true,
      onRemove: (index) => {
        const [removed] = state.sourceImages.splice(index, 1);
        releasePreview(removed);
        render();
      },
    });
    if (isEmptyRoomDesign(state.featureMode)) {
      [...elements.sampleList.children].forEach((item, index) => {
        const { label, select, detail } = sampleRoomFields(item, state.sourceImages[index]);
        const title = state.mode === "create" ? "房间类型" : "本次房型";
        if (label.textContent !== title) label.textContent = title;
        select.disabled = state.busy || Boolean(state.draftSampleSetId);
        detail.disabled = select.disabled;
      });
    }
    filterSampleList();
  }

  function renderSampleReadState() {
    const { sampleSetReadState, sampleSetReadMessage, sampleSetReadDetail, sampleSetRetryRead } = elements;
    if (!sampleSetReadState) return;
    sampleSetReadState.hidden = !state.requestedSampleSetId;
    if (sampleSetReadState.hidden) return;
    const name = state.sampleSets.find(({ sampleSetId }) => sampleSetId === state.requestedSampleSetId)?.name;
    const label = name ? `「${name}」` : "样本集";
    sampleSetReadMessage.textContent = state.busy ? `正在读取${label}…` : `无法读取${label}`;
    sampleSetReadDetail.textContent = state.busy ? "" : state.syncDetail;
    sampleSetReadDetail.hidden = !sampleSetReadDetail.textContent;
    sampleSetRetryRead.hidden = state.busy;
  }

  function render({ samplesChanged = true } = {}) {
    const creating = state.mode === "create";
    elements.sampleSetLibraryPanel.classList.toggle("hidden", creating);
    elements.sampleSetCreatePanel.classList.toggle("hidden", !creating);
    elements.saveSampleSetButton.disabled = state.busy || !state.sourceImages.length || !canSave(state.featureMode);
    elements.saveSampleSetButton.textContent =
      state.busy && state.syncState === "syncing" ? "同步中"
        : state.draftSampleSetId ? "继续保存" : "保存样本集";
    elements.cancelSampleSetButton.disabled = state.busy;
    elements.newSampleSetButton.disabled = state.busy || !state.featureMode;
    elements.sampleSetNameInput.disabled = state.busy || Boolean(state.draftSampleSetId);
    elements.sourceFilesInput.disabled = state.busy || Boolean(state.draftSampleSetId);
    elements.sampleSetSyncStatus.textContent = state.syncMessage;
    elements.sampleSetSyncStatus.dataset.state = state.syncState;
    renderSampleReadState();
    if (samplesChanged) {
      renderCatalog();
      renderSamples();
    }
    onChange();
  }

  function releasePreview(image) {
    if (image?.file && image.previewUrl) URL.revokeObjectURL(image.previewUrl);
  }

  function clearSamples() {
    state.sourceImages.forEach(releasePreview);
    state.activeSampleSetId = "";
    state.requestedSampleSetId = "";
    state.draftSampleSetId = "";
    state.textSampleIds = [];
    state.sourceImages = [];
    if (elements.betaSampleSearch) elements.betaSampleSearch.value = "";
  }

  function parkSampleDraft() {
    const name = elements.sampleSetNameInput.value;
    if (!name && !state.sourceImages.length) return;
    sampleDrafts.set(state.featureMode, {
      name,
      sourceImages: state.sourceImages,
      sampleSetId: state.draftSampleSetId,
      syncStatus: [state.syncMessage, state.syncState, state.syncDetail],
    });
    state.sourceImages = [];
  }

  function restoreSampleDraft() {
    const draft = sampleDrafts.get(state.featureMode);
    if (!draft) return false;
    sampleDrafts.delete(state.featureMode);
    state.sourceImages = draft.sourceImages;
    state.draftSampleSetId = draft.sampleSetId;
    state.mode = "create";
    elements.sampleSetNameInput.value = draft.name;
    setSyncStatus(...draft.syncStatus);
    return true;
  }

  function assertExistingSamples(sampleSet, targetFeatureMode) {
    const textSet = isTextSet(sampleSet);
    if (textSet && targetFeatureMode !== "free") {
      throw new Error("样本集类型与当前任务不兼容");
    }
    if (!Array.isArray(sampleSet.samples) || !sampleSet.samples.length) {
      throw new Error("样本集没有可用样本");
    }
    sampleSet.samples.forEach((sample, index) => {
      if (!sample.sampleId) throw new Error(`第 ${index + 1} 条样本缺少稳定ID`);
      if (textSet) {
        if (typeof sample.prompt !== "string" || !sample.prompt.trim()) {
          throw new Error(`第 ${index + 1} 条样本缺少提示词，不能用于自由生图`);
        }
        return;
      }
      const image = sample.image;
      if (!image || typeof image !== "object" || Array.isArray(image)
        || !["image/png", "image/jpeg", "image/webp"].includes(image.type)) {
        throw new Error(`第 ${index + 1} 条样本缺少图片或图片类型无效，不能用于当前任务`);
      }
      // 旧集缺尺寸时留待服务端按原件校验，不为预览下载原图。
      if (image.width !== undefined && image.height !== undefined) validateSourceImage(targetFeatureMode, image);
    });
  }

  function applySampleSet(sampleSet) {
    assertExistingSamples(sampleSet, state.featureMode);
    state.sourceImages.forEach(releasePreview);
    state.activeSampleSetId = sampleSet.sampleSetId;
    state.requestedSampleSetId = "";
    state.draftSampleSetId = "";
    const textSet = isTextSet(sampleSet);
    const draft = roomTypeDrafts.get(state.featureMode);
    const roomTypes = draft?.sampleSetId === sampleSet.sampleSetId ? draft.rooms : null;
    state.textSampleIds = textSet ? sampleSet.samples.map((sample) => sample.sampleId) : [];
    state.sourceImages = textSet ? [] : sampleSet.samples.map((sample) => ({
      ...sample.image,
      sampleId: sample.sampleId,
      roomType: sample.roomType,
      roomTypeDetail: sample.roomTypeDetail,
      ...(sample.maskFillSettings ? { maskFillSettings: sample.maskFillSettings } : {}),
      ...roomTypes?.get(sample.sampleId),
    }));
    state.mode = "library";
    rememberedSelections.set(state.featureMode, state.activeSampleSetId);
    onSelectionChange(state.featureMode, state.activeSampleSetId);
  }

  async function loadSampleSet(sampleSetId, { fromRetry = false } = {}) {
    if (!sampleSetId) return;
    const revision = ++loadRevision;
    const targetFeatureMode = state.featureMode;
    clearSamples();
    state.requestedSampleSetId = sampleSetId;
    state.busy = true;
    setSyncStatus("读取飞书中", "syncing");
    render();
    try {
      const { sampleSet } = await api(`/api/beta/sample-sets/${encodeURIComponent(sampleSetId)}`);
      if (revision !== loadRevision || targetFeatureMode !== state.featureMode) return;
      applySampleSet(sampleSet);
      setSyncStatus("已同步飞书", "success");
    } catch (error) {
      if (revision !== loadRevision) return;
      clearSamples();
      state.requestedSampleSetId = sampleSetId;
      setSyncStatus("读取失败", "error", error.message);
      onError(error, { local: Boolean(elements.sampleSetReadState) });
    } finally {
      if (revision === loadRevision) {
        const message = elements.sampleSetReadMessage;
        const restoreFocus = fromRetry && message?.ownerDocument?.activeElement === message;
        state.busy = false;
        render();
        if (restoreFocus) (state.requestedSampleSetId ? elements.sampleSetRetryRead : elements.betaSampleScroll || elements.sampleSetSelect)
          .focus({ preventScroll: true });
      }
    }
  }

  function beginCreate({ focus = false } = {}) {
    if (mutationBusy || !state.featureMode) return;
    loadRevision += 1;
    state.busy = false;
    clearSamples();
    state.mode = "create";
    setSyncStatus("尚未同步", "idle");
    elements.sampleSetNameInput.value = "";
    render();
    if (focus) elements.sampleSetNameInput.focus();
  }

  async function cancelCreate() {
    const first = preferredSet();
    if (!first) {
      beginCreate({ focus: true });
      return;
    }
    clearSamples();
    state.mode = "library";
    elements.sampleSetNameInput.value = "";
    await loadSampleSet(first.sampleSetId);
  }

  async function addSourceFiles(fileList) {
    if (state.mode !== "create" || state.busy || state.draftSampleSetId) return;
    state.busy = true;
    mutationBusy = true;
    render();
    try {
      const files = Array.from(fileList);
      const known = new Set(state.sourceImages.map(imageIdentity));
      for (const file of files) {
        if (known.has(imageIdentity(file))) continue;
        const image = await readImage(file, { previewOnly: true });
        try {
          validateSourceImage(state.featureMode, image);
        } catch (error) {
          releasePreview(image);
          throw error;
        }
        state.sourceImages.push({ ...image, sampleId: `SAMPLE-${crypto.randomUUID()}` });
        known.add(imageIdentity(file));
      }
    } catch (error) {
      onError(error);
    } finally {
      mutationBusy = false;
      state.busy = false;
      render();
    }
  }

  async function saveSampleSet() {
    if (state.busy || !canSave(state.featureMode)) return;
    const name = elements.sampleSetNameInput.value.trim();
    if (!name) {
      elements.sampleSetNameInput.focus();
      throw new Error("请填写样本集名称");
    }
    if (!sampleCount()) throw new Error("请先添加样本");
    assertRoomTypes();
    const featureMode = state.featureMode;
    const samples = state.sourceImages;
    state.busy = true;
    mutationBusy = true;
    setSyncStatus("同步飞书中", "syncing");
    render();
    try {
      if (!state.draftSampleSetId) {
        const { sampleSet } = await api("/api/beta/sample-sets", {
          body: JSON.stringify({ featureMode, name, ...(featureMode === "free" ? { sampleType: "image" } : {}) }),
          method: "POST",
        });
        state.draftSampleSetId = sampleSet.sampleSetId;
      }
      const sampleSetId = state.draftSampleSetId;
      for (const sample of samples) {
        if (sample.uploaded) continue;
        const completed = samples.filter((entry) => entry.uploaded).length;
        setSyncStatus(`上传飞书 ${completed} / ${samples.length}`, "syncing");
        render({ samplesChanged: false });
        const image = sample.file ? await readImage(sample.file) : undefined;
        if (image) validateSourceImage(featureMode, image);
        await api(`/api/beta/sample-sets/${encodeURIComponent(sampleSetId)}/samples`, {
          body: JSON.stringify({ sampleId: sample.sampleId, image,
            roomType: sample.roomType, roomTypeDetail: sample.roomTypeDetail }),
          method: "POST",
        });
        sample.uploaded = true;
        setSyncStatus(`上传飞书 ${completed + 1} / ${samples.length}`, "syncing");
        render({ samplesChanged: false });
      }
      const { sampleSet } = await api(`/api/beta/sample-sets/${encodeURIComponent(sampleSetId)}/complete`, {
        body: JSON.stringify({ sampleIds: samples.map((sample) => sample.sampleId) }),
        method: "POST",
      });
      state.sampleSets = [
        ...state.sampleSets.filter((entry) => entry.sampleSetId !== sampleSet.sampleSetId),
        sampleSet,
      ];
      applySampleSet(sampleSet);
      setSyncStatus("已同步飞书", "success");
    } catch (error) {
      const completed = samples.filter((sample) => sample.uploaded).length;
      setSyncStatus(`同步失败 · ${completed} / ${samples.length}`, "error", error.message);
      throw error;
    } finally {
      mutationBusy = false;
      state.busy = false;
      render();
    }
  }

  async function setFeatureMode(featureMode, preferredSampleSetId = "", { reload = false } = {}) {
    if (mutationBusy) return;
    const sameTarget = state.featureMode === featureMode;
    const previouslyBusy = state.busy;
    loadRevision += 1;
    state.busy = Boolean(featureMode) && state.catalogLoading;
    if (!sameTarget) {
      if (state.mode === "create") parkSampleDraft();
      state.mode = "library";
    }
    state.featureMode = featureMode;
    if (preferredSampleSetId) rememberedSelections.set(featureMode, preferredSampleSetId);
    const next = preferredSet();
    const keepCurrentSet = !reload && sameTarget && !previouslyBusy && !state.catalogLoading
      && next?.sampleSetId === state.activeSampleSetId;
    if ((sameTarget && state.mode === "create") || keepCurrentSet) {
      render();
      return;
    }
    clearSamples();
    elements.sampleSetNameInput.value = "";
    if (restoreSampleDraft()) { render(); return; }
    if (!featureMode || state.catalogLoading) {
      setSyncStatus(featureMode ? "读取飞书中" : "", featureMode ? "syncing" : "idle");
      render();
      return;
    }
    if (next) await loadSampleSet(next.sampleSetId);
    else beginCreate();
  }

  function bind() {
    bindImageDrop({
      dropZone: elements.sourceFilesDropZone,
      input: elements.sourceFilesInput,
      onFiles: addSourceFiles,
    });
    elements.newSampleSetButton.addEventListener("click", () => beginCreate({ focus: true }));
    elements.cancelSampleSetButton.addEventListener("click", () => {
      cancelCreate().catch(onError);
    });
    elements.saveSampleSetButton.addEventListener("click", () => {
      saveSampleSet().catch((error) => {
        onError(error);
      });
    });
    elements.sampleSetSelect.addEventListener("change", () => {
      loadSampleSet(elements.sampleSetSelect.value).catch(onError);
    });
    elements.sampleSetRetryRead?.addEventListener("click", () => {
      if (state.busy || !state.requestedSampleSetId) return;
      elements.sampleSetReadMessage.focus({ preventScroll: true });
      loadSampleSet(state.requestedSampleSetId, { fromRetry: true }).catch(onError);
    });
    elements.betaSampleSearch?.addEventListener("input", filterSampleList);
    elements.betaSampleSearch?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") event.preventDefault();
    });
  }

  async function load(featureMode, preferredSampleSetId = "") {
    if (mutationBusy) return;
    const revision = ++catalogRevision;
    loadRevision += 1;
    state.catalogLoading = true;
    await setFeatureMode(featureMode, preferredSampleSetId);
    try {
      const { sampleSets } = await api("/api/beta/sample-sets");
      if (revision !== catalogRevision) return;
      state.sampleSets = sampleSets || [];
      state.catalogLoading = false;
      state.busy = false;
      if (state.featureMode === featureMode) roomTypeDrafts.delete(featureMode);
      await setFeatureMode(state.featureMode, "", { reload: true });
    } catch (error) {
      if (revision !== catalogRevision) return;
      state.catalogLoading = false;
      state.busy = false;
      setSyncStatus("读取失败", "error", error.message);
      render();
      throw error;
    }
  }

  function assertRoomTypes() {
    if (!isEmptyRoomDesign(state.featureMode)) return;
    state.sourceImages.forEach((image, index) => {
      if (!image.roomType) throw new Error(`请为第 ${index + 1} 张样本选择房间类型`);
      if (image.roomType === "其他" && !image.roomTypeDetail?.trim()) {
        throw new Error(`请为第 ${index + 1} 张样本填写具体空间类型`);
      }
    });
  }

  return {
    assertRoomTypes,
    activeSampleSetId: () => state.activeSampleSetId,
    bind,
    isBusy: () => state.busy,
    isMutating: () => mutationBusy,
    currentCases({ commonPrompt = "", freeReference = null } = {}) {
      if (state.textSampleIds.length) {
        const referenceImages = freeReference ? [freeReference] : [];
        return state.textSampleIds.map((sampleId, index) => ({
          caseId: sampleId,
          label: `样本 ${index + 1}`,
          prompt: commonPrompt,
          referenceImages,
        }));
      }
      return state.sourceImages.map((image) => ({
        caseId: image.sampleId,
        label: image.name,
        roomType: image.roomType,
        roomTypeDetail: image.roomTypeDetail,
        prompt: commonPrompt,
        referenceImages: [],
        ...(state.featureMode === "free" ? { sourceImage: image } : {}),
      }));
    },
    isReady,
    load,
    sampleCount,
    sourceDimensions(freeReference) {
      const images = state.textSampleIds.length && freeReference ? [freeReference] : state.sourceImages;
      return images.map(({ width, height }) => ({ width, height }));
    },
    setFeatureMode,
    sourceImages: () => state.sourceImages,
    startBlockReason,
    usesTextSamples: () => state.textSampleIds.length > 0,
  };
}
