/**
 * [INPUT]: 依赖共享视图页签、预览节点、带通用上传空态的结果面板、底部工具栏、原图和任务阶段
 * [OUTPUT]: 提供复用同一组底部画布和结果页签的工作区，按功能复用上传空态和保留原任务
 * [POS]: public 的扩图/多角度/二次编辑/打光共享工作区呈现层，由 image-tools 在功能控制器初始化后绑定，不接触几何或生成请求
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindCanvasViewSwitch } from "./design-system/canvas-view-switch.js";

export function bindImageToolWorkspace({ root, onShow = () => {}, onHide = () => {}, now = Date.now, prefix = "imageOutpaint",
  label = "扩图工作区", previewLabel = "构图预览", previewSelector = ".image-outpaint-preview",
  footerSelectors = [".image-outpaint-output", ".image-outpaint-position"], viewToolbarSelector, sharedEmpty = false }) {
  const document = root.ownerDocument;
  const panel = document.querySelector(".result-panel");
  const resultStage = document.querySelector("#resultStage");
  const originalRole = resultStage.getAttribute("role");
  const originalLabel = resultStage.getAttribute("aria-labelledby");
  const create = (tag, className) => {
    const element = document.createElement(tag);
    element.className = className;
    return element;
  };
  const tabs = create("div", viewToolbarSelector
    ? "canvas-toolbar-group image-tool-toolbar-tabs hidden" : "canvas-view-controls image-tool-view-switch hidden");
  const workspace = create("section", "outpaint-workspace hidden");
  workspace.id = `${prefix}Workspace`;
  workspace.setAttribute("role", "tabpanel");
  workspace.setAttribute("aria-labelledby", `${prefix}PreviewTab`);
  const canvas = create("div", "outpaint-workspace-canvas");
  const footer = create("div", viewToolbarSelector
    ? "canvas-toolbar-dock image-tool-view-dock hidden" : "outpaint-workspace-footer canvas-toolbar-dock");
  const previewTools = footerSelectors.map(selector => root.querySelector(selector));
  const resultToolbar = viewToolbarSelector && create("div", "canvas-toolbar");
  canvas.append(root.querySelector(previewSelector));
  footer.append(...previewTools);
  workspace.append(canvas);

  const viewSwitch = bindCanvasViewSwitch(tabs, {
    label,
    toolbar: Boolean(viewToolbarSelector),
    choices: [
      { key: "preview", id: `${prefix}PreviewTab`, icon: "frame", label: previewLabel, controls: workspace.id },
      { key: "result", id: `${prefix}ResultTab`, icon: "result", label: "生成结果", controls: resultStage.id },
    ],
    onSelect(view) { selection = view; render(); },
  });
  if (resultToolbar) {
    footer.id = `${prefix}Toolbar`;
    resultToolbar.append(tabs);
    footer.append(resultToolbar);
    resultStage.before(workspace);
    resultStage.after(footer);
  } else {
    workspace.append(footer);
    resultStage.before(tabs, workspace);
  }
  let active = false;
  let stage = "empty";
  let selection = "preview";
  let sourceKey = null;
  let taskId = null;
  let taskNeedsCheck = false;
  let draft = null;

  const previewAvailable = () => active && (!sharedEmpty || Boolean(sourceKey));
  const sharesResultHost = () => workspace.parentElement === resultStage.parentElement;
  const showPreview = () => previewAvailable() && (selection === "preview" || !sharesResultHost());
  const showViews = () => previewAvailable() && stage !== "empty" && sharesResultHost();

  function renderDock() {
    if (!resultToolbar) return;
    const previewVisible = showPreview();
    const canSwitch = showViews();
    const previewToolbar = previewVisible && (footer.querySelector(viewToolbarSelector) || canvas.querySelector(viewToolbarSelector));
    const host = previewToolbar || resultToolbar;
    const focused = tabs.contains(document.activeElement) ? document.activeElement : null;
    for (const tool of previewTools) tool.classList.toggle("hidden", !previewVisible);
    const resultToolbarVisible = !previewToolbar && canSwitch;
    resultToolbar.classList.toggle("hidden", !resultToolbarVisible);
    footer.classList.toggle("hidden", !resultToolbarVisible && !(previewVisible && previewTools.some(tool => !tool.hidden)));
    if (tabs.parentElement !== host) {
      host.append(tabs);
      if (canSwitch) focused?.focus({ preventScroll: true });
    }
  }

  function render() {
    const needsSource = sharedEmpty && !sourceKey;
    const previewVisible = showPreview();
    const canSwitch = showViews();
    if (!previewVisible) onHide();
    panel.classList.toggle("outpaint-workspace-active", active);
    tabs.classList.toggle("hidden", !canSwitch);
    workspace.classList.toggle("hidden", !previewVisible);
    workspace.setAttribute("role", canSwitch ? "tabpanel" : "region");
    resultStage.classList.toggle("hidden", active && selection !== "result" && !needsSource && sharesResultHost());
    viewSwitch.render(selection, {
      preview: { label: previewLabel },
      result: { label: ["loading", "error"].includes(stage) ? "任务状态" : "生成结果", disabled: stage === "empty" },
    });
    renderDock();
    if (active && (!sharedEmpty || canSwitch)) {
      resultStage.setAttribute("role", "tabpanel");
      resultStage.setAttribute("aria-labelledby", `${prefix}ResultTab`);
    } else {
      for (const [name, value] of [["role", originalRole], ["aria-labelledby", originalLabel]]) {
        if (value === null) resultStage.removeAttribute(name);
        else resultStage.setAttribute(name, value);
      }
    }
    if (previewVisible) onShow();
  }

  render();
  return {
    refreshDock: renderDock,
    showPreview() { if (active) viewSwitch.select("preview"); },
    showTask() { return active && viewSwitch.select("result"); },
    setPreviewLabel(value) {
      if (previewLabel === value) return;
      previewLabel = value;
      render();
    },
    setActive(value) {
      if (active === Boolean(value)) return;
      active = Boolean(value);
      render();
    },
    setSource(source) {
      if (!active) return;
      const valid = typeof source?.dataUrl === "string" && source.dataUrl.length > 0
        && Number.isSafeInteger(source.width) && source.width > 0
        && Number.isSafeInteger(source.height) && source.height > 0;
      const nextKey = valid ? source.id || source.dataUrl : null;
      if (sourceKey === nextKey) return;
      sourceKey = nextKey;
      draft = valid ? { changedAt: now(), previousTaskId: taskId } : null;
      selection = valid || stage === "empty" ? "preview" : "result";
      render();
    },
    setStage(nextStage, task = null, { submitting = false, needsCheck = false } = {}) {
      if (!active) return false;
      const nextTaskId = task?.jobId || null;
      const taskChanged = Boolean(nextTaskId && nextTaskId !== taskId);
      const stageChanged = nextStage !== stage;
      const newSubmission = submitting && nextStage === "loading" && taskChanged;
      const revealTask = newSubmission || (needsCheck && (!taskNeedsCheck || taskChanged));
      const newDraftTask = draft && taskChanged && nextTaskId !== draft.previousTaskId
        && Number.isFinite(task?.createdAt) && task.createdAt >= draft.changedAt;
      const legacyStart = !nextTaskId && stageChanged && nextStage === "loading";
      if (newSubmission || newDraftTask || legacyStart) draft = null;
      stage = nextStage;
      taskId = nextTaskId;
      taskNeedsCheck = needsCheck;
      if (revealTask || ((stageChanged || taskChanged) && !draft)) selection = "result";
      if (stage === "empty") selection = "preview";
      render();
      return revealTask;
    },
  };
}

export function bindImageOutpaintWorkspace(options) { return bindImageToolWorkspace(options); }
