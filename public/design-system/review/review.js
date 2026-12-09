/**
 * [INPUT]: 依赖组件目录、逐功能验收、共享输入与反馈和工作台单图上传策略
 * [OUTPUT]: 提供实时排版读数、共享参数与上传验收、行内错误、工作区证据、图内读图提示和共用状态样例
 * [POS]: review 的浏览器脚本，独立于工作台任务和配置请求
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindActionButton, bindCanvasViewSwitch, bindChoiceGrid, bindChoiceSelect, bindConditionalField, bindModalKeyboard, bindOverlayDismiss, bindToast,
  canvasToolbarButtonMarkup, canvasToolbarGroupMarkup, createIcon, createIndexedChip, createMediaAttachment, createProgressBar,
  iconHref, observeNativeSelects, renderIndexedChip, renderProgress, renderStatusText, renderTaskFeedbackRegion,
  restoreOverlayFocus, taskFeedback, updateCanvasToolbarButton } from "../index.js";
import { createParameterField, mountOutputParameters } from "../parameter-section.js";
import { bindWorkspaceReadNotice, workspaceIdleState } from "../workspace-idle.js";
import { mountEnvironmentEffect } from "../../environment-effect.js";
import { MASK_FILL_IMAGE_POLICY, maskFillImageIssue } from "../../image-mask-fill-geometry.js";
import { bindReferenceUpload, referenceUploadHint } from "../../reference-upload.js";
import { benchmarkJobFeedback } from "../../benchmark-job-ui.js";
import { groups, owners } from "./inventory.js";
import { bindWorkspaceAudit } from "./workspace-audit.js";
import { iconCatalog } from "../icon-catalog.js";

const byId = id => document.getElementById(id);

function element(name, className, text) {
  const node = document.createElement(name);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function addOptions(select, options) {
  for (const [value, text] of options) select.add(new Option(text, value));
}

function inventoryRow([name, status, description, refs, specimen]) {
  const row = element("li", "inventory-row");
  const title = element("div", "inventory-row-title");
  title.append(element("strong", "", name));
  const labels = element("div", "inventory-row-labels");
  const badge = element("span", "inventory-badge ds-type-caption", owners[status]);
  badge.dataset.owner = status;
  labels.append(badge, element("span", "inventory-scope ds-type-caption", refs.some(ref => ref.startsWith("../../"))
    ? refs.some(ref => !ref.startsWith("../../")) ? "设计系统与项目" : "项目内" : "设计系统内"));
  title.append(labels);

  const details = element("div", "inventory-row-details");
  details.append(element("p", "", description));
  const sources = element("div", "inventory-sources");
  for (const ref of refs) {
    const link = element("a", "ds-text-link ds-type-mono", ref.split("/").at(-1));
    link.href = ref;
    link.target = "_blank";
    link.rel = "noopener";
    sources.append(link);
  }
  if (specimen) {
    const link = element("a", "ds-text-link ds-type-caption specimen-link", "检查样例");
    link.href = `#${specimen}`;
    sources.append(link);
  }
  details.append(sources);
  row.append(title, details);
  return { row, status, searchable: [name, description, owners[status], ...refs].join(" ").toLocaleLowerCase() };
}

function bindInventory() {
  const filter = byId("inventory-filter");
  const search = byId("inventory-search");
  const count = byId("inventory-count");
  const empty = byId("inventory-empty");
  addOptions(filter, Object.entries(owners));
  const sections = groups.map(({ title, items }) => {
    const group = element("section", "inventory-group");
    const heading = element("h3", "ds-type-section", title);
    const list = element("ul", "inventory-rows");
    const rows = items.map(inventoryRow);
    list.append(...rows.map(({ row }) => row));
    group.append(heading, list);
    return { group, rows };
  });
  byId("inventory-list").append(...sections.map(({ group }) => group));
  const total = sections.reduce((sum, { rows }) => sum + rows.length, 0);
  const hasGaps = sections.some(({ rows }) => rows.some(({ status }) => status === "gap"));
  function render() {
    const terms = search.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const { group, rows } of sections) {
      let groupCount = 0;
      for (const { row, status, searchable } of rows) {
        const isMatch = (filter.value === "all" || status === filter.value) && terms.every(term => searchable.includes(term));
        row.hidden = !isMatch;
        if (isMatch) groupCount += 1;
      }
      group.hidden = groupCount === 0;
      shown += groupCount;
    }
    count.value = `${shown} / ${total} 项`;
    empty.textContent = filter.value === "gap" && !hasGaps
      ? "当前清单没有待补的共享状态。"
      : "没有匹配的组件。清除搜索内容或切换实现归属。";
    empty.hidden = shown !== 0;
  }
  search.addEventListener("input", render);
  filter.addEventListener("change", render);
  render();
  observeNativeSelects(byId("inventory"));
}

function bindActionSpecimen() {
  const button = byId("action-button");
  const field = byId("action-state");
  const status = byId("action-status");
  const properties = byId("action-properties");
  const views = {
    ready: ["运行样例", "可运行，按下后保留当前焦点。"],
    blocked: ["运行样例", "缺少样例输入，此时无法运行。"],
    running: ["正在运行…", "已接收一次操作，重复激活不会再次触发。"],
  };
  let attempts = 0;
  const action = bindActionButton(button, { onActivate() { attempts += 1; setState("running"); } });

  function setState(state) {
    if (field.value !== state) {
      field.value = state;
      field.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
    const [text, detail] = views[state];
    action.update({ state, text, accessibleName: text });
    status.textContent = detail;
    properties.value = `已触发 ${attempts} 次 · aria-busy ${button.getAttribute("aria-busy")}`;
  }
  field.addEventListener("change", () => setState(field.value));
  byId("action-reset").addEventListener("click", () => setState("ready"));
  setState(field.value);
}

function bindChoiceSpecimen() {
  const single = byId("single-choice");
  const output = byId("choice-value");
  const catalog = [
    { key: "one", label: "基准候选" },
    { key: "two", label: "用于检查窄屏换行和完整名称的较长候选" },
    { key: "three", label: "新参数候选" },
    { key: "disabled", label: "暂不可用候选", reason: "样例标记为不可选" },
  ];
  const picker = bindChoiceSelect({
    container: byId("multi-choice"), label: "验收候选", multiple: true, fitMenuContent: true,
    presentOption: option => ({ ...option, selectable: !option.reason }), onChange: render,
  });
  function render() {
    const names = picker.values().map(key => catalog.find(option => option.key === key).label);
    output.value = `单选：${single.selectedOptions[0].textContent}。多选：${names.join("、") || "未选"}。`;
  }
  picker.render(catalog, ["one"]);
  single.addEventListener("change", render);
  render();
}

function bindParameterSpecimen() {
  const fields = [
    ["ratio", "比例", ["原图", "4:3", "16:9"]],
    ["resolution", "分辨率", ["2K", "1K"]],
  ].map(([key, label, options]) => {
    const control = element("select");
    control.dataset.choiceSelect = "";
    addOptions(control, options.map((text, index) => [String(index), text]));
    const { field } = createParameterField(document, { key, label, control });
    return field;
  });
  const environment = mountEnvironmentEffect(byId("environment-effect"), { headingTag: "h5" });
  mountOutputParameters(byId("output-parameters"), { fields, headingTag: "h4", content: [environment.root] });
  const environmentState = byId("environment-state");
  let environmentVersion = 1;
  let refreshTimer;
  function renderEnvironment(state) {
    environment.setRefreshing(state === "reading");
    const availability = state === "long" ? "Prompt v1234567890123456 · 已上架" : `样例 v${environmentVersion}`;
    const note = state === "failed" ? "读取配置失败，保留上次可用版本。请重试刷新。" : "";
    environment.setPromptStatus(state === "reading" ? undefined : { availability, note, ready: !note });
  }
  environmentState.addEventListener("change", () => {
    clearTimeout(refreshTimer);
    renderEnvironment(environmentState.value);
  });
  renderEnvironment(environmentState.value);
  environment.time.dataset.choiceSelect = "";
  environment.weather.dataset.choiceSelect = "";
  environment.refresh.removeAttribute("data-config-refresh");
  environment.refresh.title = "刷新本地样例版本";
  environment.refresh.setAttribute("aria-label", environment.refresh.title);
  environment.refresh.addEventListener("click", () => {
    if (environment.refresh.getAttribute("aria-busy") === "true") return;
    renderEnvironment("reading");
    refreshTimer = setTimeout(() => {
      environmentVersion += 1;
      environmentState.value = "ready";
      environmentState.dispatchEvent(new Event("change", { bubbles: true }));
    }, 300);
  });
  byId("narrow-parameters").addEventListener("change", event => {
    byId("specimen-parameters").classList.toggle("is-narrow", event.target.checked);
  });
}

function bindTypographyParameterSpecimen() {
  const root = byId("type-parameter-preview");
  mountOutputParameters(root, { fieldContainer: byId("type-parameter-fields"), headingTag: "h4" });
  const options = ["原图", "4:3", "16:9"].map(value => ({ value, label: value }));
  const ratio = bindChoiceGrid(byId("type-ratio"), { onSelect: value => ratio.render(options, [value]) });
  ratio.render(options, ["原图"]);
  observeNativeSelects(root);

  const count = byId("type-image-count");
  const error = byId("type-image-count-error");
  count.addEventListener("input", () => {
    const invalid = !count.validity.valid;
    count.setAttribute("aria-invalid", String(invalid));
    error.hidden = !invalid;
  });
}

const feedbackStates = [
  ["idle", "待运行", {}],
  ["submitting", "正在提交", { status: "submitting", total: 3 }],
  ["running", "出图中", { status: "running", total: 3, generated: 1, syncStatus: "syncing", synced: 0 }],
  ["unconfirmed", "任务待确认", { status: "unconfirmed", total: 3, generated: 1 }],
  ["failed", "出图失败", { status: "failed", total: 3, detail: "未生成可查看的图片。" }],
  ["partial", "部分出图与归档失败", { status: "finished", total: 3, generated: 2, syncStatus: "failed", synced: 1 }],
  ["syncing", "出图完成，正在同步", { status: "finished", total: 3, generated: 3, syncStatus: "syncing", synced: 1 }],
  ["sync-failed", "出图完成，同步失败", { status: "finished", total: 3, generated: 3, syncStatus: "failed", synced: 2 }],
  ["sync-unconfirmed", "出图完成，同步待确认", { status: "finished", total: 3, generated: 3, syncStatus: "unconfirmed", synced: 2 }],
  ["synced", "出图与同步完成", { status: "finished", total: 3, generated: 3, syncStatus: "synced", synced: 3 }],
  ["benchmark-stopping", "横评正在停止", { benchmarkJob: { kind: "generation", status: "cancelling", phase: "generation" } }],
  ["benchmark-stopped", "横评已停止", { benchmarkJob: { kind: "generation", status: "cancelled", phase: "generation", message: "已完成结果已保留。" } }],
  ["benchmark-review", "横评正在评分", { benchmarkJob: { kind: "review", status: "running", phase: "review" } }],
  ["benchmark-review-failed", "横评评分未完成", { benchmarkJob: { kind: "review", status: "failed", phase: "review" } }],
];

function bindFeedbackSpecimen() {
  const state = byId("feedback-state");
  const preview = byId("feedback-preview");
  const heading = byId("feedback-title");
  const message = byId("feedback-detail");
  const check = byId("feedback-check");
  const retry = byId("feedback-retry");
  const samples = new Map(feedbackStates.map(([key, , data]) => [key, data]));
  let changes = {};
  addOptions(state, feedbackStates.map(([key, label]) => [key, label]));

  function render() {
    const sample = samples.get(state.value);
    const feedback = sample.benchmarkJob ? benchmarkJobFeedback(sample.benchmarkJob) : taskFeedback({ ...sample, ...changes });
    renderTaskFeedbackRegion({ region: preview, heading, message }, feedback);
    message.hidden = !feedback.detail;
    for (const [id, text] of [["count", feedback.generationLabel],
      ["sync", [feedback.syncLabel, feedback.syncCount].filter(Boolean).join(" · ")]]) {
      const node = byId(`feedback-${id}`);
      node.textContent = text || "";
      node.hidden = !text;
    }
    check.textContent = feedback.actionLabel || "";
    check.hidden = !feedback.actionLabel;
    check.setAttribute("aria-disabled", String(Boolean(changes.checking)));
    retry.textContent = feedback.syncActionLabel || "";
    retry.hidden = !feedback.syncActionLabel;
  }
  state.addEventListener("change", () => { changes = {}; render(); });
  check.addEventListener("click", () => {
    if (changes.checking) return;
    changes = { ...changes, checking: true };
    render();
  });
  retry.addEventListener("click", () => {
    const sample = samples.get(state.value);
    const status = changes.syncStatus || sample.syncStatus;
    changes = status === "failed" ? { syncStatus: "unconfirmed" } : { syncStatus: "synced", synced: sample.generated };
    render();
    if (changes.syncStatus === "synced") byId("feedback-sync").focus({ preventScroll: true });
  });
  render();
}

function bindWorkspaceSpecimen() {
  const inputStates = [
    ["awaiting-source", "待上传原图", { idle: { requiredSources: 1 } }],
    ["reading-source", "读取原图", { idle: { requiredSources: 1, reading: true } }],
    ["reading-replacement", "读取新图", { idle: { requiredSources: 1, sourceCount: 1, reading: true } }],
    ["source-ready", "已上传原图", { idle: { requiredSources: 1, sourceCount: 1 } }],
    ["text-ready", "纯文本等待生成", { idle: {} }],
    ["annotation-pending", "原图待标注", { idle: { requiredSources: 1, sourceCount: 1 } }],
  ];
  const options = [...inputStates, ...feedbackStates.filter(([key, , data]) => key !== "idle" && !data.benchmarkJob)];
  const samples = new Map(options.map(([key, , data]) => [key, data]));
  const state = byId("workspace-sample-state");
  const stage = byId("workspace-sample-stage");
  const heading = byId("workspace-sample-title");
  const detail = byId("workspace-sample-detail");
  const notice = byId("workspace-sample-notice");
  const actions = byId("workspace-sample-actions");
  const action = byId("workspace-sample-action");
  const syncAction = byId("workspace-sample-sync-action");
  const source = byId("workspace-sample-source");
  const readNotice = bindWorkspaceReadNotice(byId("workspace-sample-source-preview"));
  const guidance = byId("workspace-sample-guidance");
  const results = byId("workspace-sample-results");
  const progressRegion = byId("workspace-sample-progress");
  const progress = createProgressBar(document, { label: "样例出图进度" });
  const icon = byId("workspace-sample-icon");
  let timer;
  let operation = "";
  let syncOverride = {};

  progressRegion.append(progress.element);
  icon.append(createIcon(document, "image"));
  addOptions(state, options.map(([key, label]) => [key, label]));
  [
    ["wood_dining_room", "木质餐厅"], ["quiet_bedroom", "静谧卧室"], ["modern_apartment", "现代公寓"],
  ].forEach(([file, alt], index) => {
    const figure = element("figure");
    const image = element("img");
    image.src = `/furniture-showcase-scenes/${file}.jpg`;
    image.alt = alt;
    image.loading = "lazy";
    figure.append(image, element("figcaption", "ds-type-caption", `成片 ${index + 1}`));
    figure.hidden = true;
    results.append(figure);
  });

  function render() {
    const sample = samples.get(state.value);
    const feedback = sample.idle ? workspaceIdleState(sample.idle)
      : taskFeedback({ ...sample, ...syncOverride, checking: operation === "check" });
    const generated = sample.generated ?? 0;
    const message = sample.detail || feedback.detail || "";
    const hasSource = Boolean(sample.idle?.sourceCount);
    icon.hidden = feedback.kind !== "awaiting-source";
    notice.hidden = hasSource;
    stage.dataset.state = feedback.kind;
    renderTaskFeedbackRegion({ region: notice, heading }, feedback);
    renderStatusText(detail, message, { tone: feedback.kind === "error" ? "error" : "neutral", hidden: !message });
    renderStatusText(byId("workspace-sample-count"), feedback.generationLabel || "", { hidden: !feedback.generationLabel });
    const synchronization = [feedback.syncLabel, feedback.syncCount].filter(Boolean).join(" · ");
    renderStatusText(byId("workspace-sample-sync"), synchronization, { hidden: !synchronization,
      tone: (syncOverride.syncStatus ?? sample.syncStatus) === "failed" ? "error" : "neutral" });
    progressRegion.hidden = feedback.kind !== "running";
    if (!progressRegion.hidden) renderProgress(progress.element, { fill: progress.fill, value: generated, total: sample.total });
    source.hidden = !hasSource;
    readNotice({ reading: hasSource && sample.idle?.reading, sourceCount: sample.idle?.sourceCount });
    guidance.hidden = state.value !== "annotation-pending";
    results.hidden = generated === 0;
    [...results.children].forEach((figure, index) => { figure.hidden = index >= generated; });

    const syncLabel = feedback.syncActionLabel || (operation === "sync" ? "同步中…" : "");
    action.textContent = feedback.actionLabel || "";
    action.hidden = !feedback.actionLabel;
    action.setAttribute("aria-disabled", String(operation === "check"));
    syncAction.textContent = syncLabel;
    syncAction.hidden = !syncLabel;
    syncAction.setAttribute("aria-disabled", String(operation === "sync"));
    actions.hidden = action.hidden && syncAction.hidden;
  }

  function selectSample(key) {
    state.value = key;
    state.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function completeAction(button, update) {
    timer = setTimeout(() => {
      const hadFocus = document.activeElement === button;
      update();
      if (hadFocus && button.hidden) heading.focus({ preventScroll: true });
    }, 400);
  }

  state.addEventListener("change", () => {
    clearTimeout(timer);
    operation = "";
    syncOverride = {};
    render();
  });
  action.addEventListener("click", () => {
    if (operation) return;
    if (state.value === "awaiting-source") {
      selectSample("source-ready");
      source.focus({ preventScroll: true });
    } else if (state.value === "unconfirmed") {
      operation = "check";
      render();
      completeAction(action, () => selectSample("running"));
    }
  });
  syncAction.addEventListener("click", () => {
    if (operation) return;
    const sample = samples.get(state.value);
    operation = "sync";
    if (sample.syncStatus === "failed") syncOverride = { syncStatus: "syncing" };
    render();
    completeAction(syncAction, () => {
      operation = "";
      syncOverride = { syncStatus: "synced", synced: sample.generated };
      render();
    });
  });
  render();
  observeNativeSelects(byId("workspace-patterns"));
}

function bindViewSpecimen() {
  const choices = [
    ["painted", "摆放相机", "camera"],
    ["input", "送模预览", "frame"],
    ["result", "室内效果", "result"],
  ].map(([key, label, icon]) => ({ key, label, icon, id: `sample-tab-${key}`, controls: `sample-view-${key}` }));
  const view = bindCanvasViewSwitch(byId("sample-views"), { choices, onSelect: render });
  function render(key) {
    view.render(key);
    for (const choice of choices) {
      const panel = byId(choice.controls);
      panel.hidden = key !== choice.key;
      panel.setAttribute("aria-labelledby", choice.id);
    }
  }
  render("painted");
}

function bindOverlaySpecimen() {
  const dialog = byId("sample-overlay");
  const open = byId("sample-open-overlay");
  bindOverlayDismiss(dialog);
  open.addEventListener("click", () => dialog.showModal());
  byId("sample-close-overlay").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => restoreOverlayFocus([open], { overlay: dialog, previous: open }));
}

function bindUploadSpecimen() {
  const input = byId("entry-upload-file"), list = byId("entry-upload-files"), lock = byId("entry-upload-lock");
  const state = byId("entry-upload-state");
  const showToast = bindToast(byId("entry-upload-toast"), { host: byId("entry-upload") });
  const upload = bindReferenceUpload({
    input, list, count: byId("entry-upload-count"), dropZone: byId("entry-upload-zone"),
    isEnabled: () => !lock.checked,
    getLimit: () => 1,
    getPolicy: () => MASK_FILL_IMAGE_POLICY,
    getSubject: () => "待编辑原图",
    showToast,
    onChange({ images: [source] }) {
      showToast("");
      const issue = source ? maskFillImageIssue(source) : "";
      renderStatusText(state, issue, { tone: "error", hidden: !issue });
    },
  });
  byId("entry-upload-policy").textContent = referenceUploadHint(MASK_FILL_IMAGE_POLICY, true);
  function updateLock() {
    upload.render();
    for (const button of list.querySelectorAll("[data-chat-attachment-remove]")) button.disabled = lock.checked;
  }
  lock.addEventListener("change", updateLock);
  updateLock();
}

function bindTextSpecimen() {
  const name = byId("entry-text-name"), state = byId("entry-text-state");
  name.addEventListener("invalid", event => {
    event.preventDefault();
    name.setAttribute("aria-invalid", "true");
    renderStatusText(state, "请填写样本名称。", { tone: "error", hidden: false });
    name.focus();
  });
  name.addEventListener("input", () => {
    if (!name.validity.valid) return;
    name.removeAttribute("aria-invalid");
    renderStatusText(state, "", { hidden: true });
  });
  byId("entry-text-form").addEventListener("submit", event => {
    event.preventDefault();
    renderStatusText(state, "输入有效。", { tone: "ready", hidden: false });
  });
}

function renderIconSpecimen() {
  const iconList = byId("entry-icon-list");
  for (const [id, upstream, label] of iconCatalog) {
    const item = element("li");
    item.title = upstream;
    item.append(createIcon(document, id), element("span", "ds-type-caption", label));
    iconList.append(item);
  }
}

function bindAtomExamples() {
  const showExtra = bindConditionalField(byId("atom-extra-field"), byId("atom-extra-input"), { required: true });
  const rooms = [{ value: "living", label: "客厅" }, { value: "other", label: "其他" }];
  const fields = bindChoiceGrid(byId("atom-field-mode"), { onSelect: renderRoom });
  function renderRoom(value) {
    fields.render(rooms, [value]);
    showExtra(value === "other");
  }
  renderRoom("living");

  const tools = byId("atom-tools");
  const labels = ["画笔", "橡皮"];
  tools.innerHTML = canvasToolbarGroupMarkup("标注工具", labels.map((label, index) => canvasToolbarButtonMarkup({
    label, hint: label, pressed: index === 0, iconHref: iconHref(index === 0 ? "canvas-brush" : "canvas-eraser"),
  })).join(""));
  const buttons = [...tools.querySelectorAll("button")];
  function selectTool(index) {
    buttons.forEach((button, position) => updateCanvasToolbarButton(button, { pressed: position === index }));
    renderStatusText(byId("atom-tool-status"), `当前工具 · ${labels[index]}`);
  }
  buttons.forEach((button, index) => button.addEventListener("click", () => selectTool(index)));
  selectTool(0);

  const progress = createProgressBar(document, { label: "样例处理进度" });
  const range = byId("atom-progress-value");
  range.classList.add("form-range");
  byId("atom-progress-track").append(progress.element);
  function updateProgress() {
    const value = Number(range.value);
    renderProgress(progress.element, { fill: progress.fill, value });
    renderStatusText(byId("atom-progress-status"), value === 100 ? "处理完成" : `处理中 · ${value}%`,
      { tone: value === 100 ? "ready" : "neutral" });
  }
  range.addEventListener("input", updateProgress);
  updateProgress();

  const preview = byId("atom-media-preview"), add = byId("atom-media-add");
  function mountMedia() {
    const media = createMediaAttachment(document, {
      src: "/furniture-showcase-scenes/sunlit_living_room.jpg", alt: "有日光的客厅",
      name: "客厅参考图.jpg", metadata: "JPEG", onRemove() {
        media.destroy();
        media.item.remove();
        add.hidden = false;
        add.focus({ preventScroll: true });
      },
    });
    preview.append(media.item);
    if (!add.hidden) media.remove.focus({ preventScroll: true });
    add.hidden = true;
  }
  add.addEventListener("click", mountMedia);
  mountMedia();

  const message = byId("atom-chip-status");
  const readOnly = createIndexedChip(document);
  const editable = createIndexedChip(document, { interactive: true, removable: true });
  renderIndexedChip(readOnly, { index: 1, label: "墙面" });
  renderIndexedChip(editable, { index: 2, label: "沙发", note: "调整材质",
    labelAction: "定位标注 2 沙发", removeAction: "移除标注引用 2 沙发" });
  editable.children[0].addEventListener("click", () => renderStatusText(message, "已定位标注 2"));
  editable.children[1].addEventListener("click", () => {
    editable.remove();
    renderStatusText(message, "已移除引用 2");
    message.focus({ preventScroll: true });
  });
  byId("atom-chip-row").append(readOnly, editable);
}

function bindModalExample() {
  const backdrop = byId("atom-modal-backdrop"), panel = byId("atom-modal");
  const open = byId("atom-focus-open"), close = byId("atom-modal-close");
  function dismiss() {
    backdrop.hidden = true;
    restoreOverlayFocus([open], { overlay: backdrop, previous: open });
  }
  bindModalKeyboard(panel, { isActive: () => !backdrop.hidden, dismiss });
  bindOverlayDismiss(backdrop, { dismiss, isBackdrop: event => event.target === backdrop });
  open.addEventListener("click", () => {
    backdrop.hidden = false;
    close.focus({ preventScroll: true });
  });
  close.addEventListener("click", dismiss);
  byId("atom-modal-confirm").addEventListener("click", dismiss);
}

bindTypographyParameterSpecimen();

const foundationStyles = getComputedStyle(document.documentElement);
for (const values of document.querySelectorAll("[data-tokens]")) {
  values.textContent = values.dataset.tokens.split(" ")
    .map(token => {
      const value = foundationStyles.getPropertyValue(`--ds-${token}`).trim();
      return values.hasAttribute("data-token-px") && value.endsWith("rem")
        ? `${parseFloat(value) * parseFloat(foundationStyles.fontSize)}px` : value;
    })
    .join(" · ");
}
for (const sample of document.querySelectorAll("[data-type-sample], [data-type-target]")) {
  const type = getComputedStyle(sample.dataset.typeTarget ? byId(sample.dataset.typeTarget) : sample);
  const metrics = ["fontSize", "lineHeight", "fontWeight"];
  sample.closest("tr").append(...metrics.map(metric => {
    const cell = element("td", "ds-type-mono", type[metric]);
    cell.dataset.typeMetric = metric;
    return cell;
  }));
}

bindInventory();
bindActionSpecimen();
bindChoiceSpecimen();
bindParameterSpecimen();
bindFeedbackSpecimen();
bindWorkspaceAudit(byId("workspace-states"));
bindWorkspaceSpecimen();
bindViewSpecimen();
bindOverlaySpecimen();
bindUploadSpecimen();
bindTextSpecimen();
renderIconSpecimen();
bindAtomExamples();
bindModalExample();
observeNativeSelects(byId("specimen-controls"));
