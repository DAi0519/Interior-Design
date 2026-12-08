/**
 * [INPUT]: 依赖 GPT 光照模板/可选光源编辑与遮罩画布控制器、共享摄影机球、多角度/超分/扩图控制器、共享大画布、同源 API、单图和任务状态回调
 * [OUTPUT]: 提供图片工具控制器、底栏与空态组装、能力刷新、标注识别及任务和浮层控制
 * [POS]: public 的图片工具组合层，从主 app 编排器隔离控制器初始化细节
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindImageMultiAngle } from "./image-multi-angle.js?v=14";
import { bindImageMaskFill } from "./image-mask-fill.js?v=18";
import { bindWorkspacePanel } from "./workspace-panel.js?v=18";
import { bindImageRelight } from "./image-relight.js?v=7";
import { bindImageUpscale } from "./image-upscale.js?v=4";
import { bindImageOutpaint } from "./image-outpaint.js?v=4";
import { bindImageOutpaintWorkspace, bindImageToolWorkspace } from "./image-outpaint-workspace.js?v=8";

export async function refreshImageOutpaintConfig(api, controller) {
  try {
    controller.configure(await api("/api/image-outpaint/config"));
  } catch {
    controller.configure({ available: false, reason: "扩图配置读取失败，请检查连接后重试", workflow: null });
  }
}

export function bindImageTools({ api, elements, getSourceImage, onChange, showToast }) {
  let activeMode;
  const shared = mode => ({
    emptyModel: elements.emptyModel,
    emptySize: elements.emptySize,
    exactSize: elements.exactSize,
    getSourceImage: () => getSourceImage(mode),
    isActive: () => activeMode === mode,
    onChange,
  });
  let angleConfigVersion = 0;
  let maskConfigVersion = 0;
  let relightConfigVersion = 0;
  let angleWorkspace = null;
  const multiAngle = bindImageMultiAngle({ ...shared("imageMultiAngle"), root: elements.imageMultiAngleSection,
    uploadInput: elements.referenceInput, onSourceChange: source => angleWorkspace?.setSource(source) });
  angleWorkspace = bindImageToolWorkspace({ root: elements.imageMultiAngleSection, prefix: "imageMultiAngle",
    label: "多角度工作区", previewLabel: "机位预览", previewSelector: ".cs-stage", footerSelectors: [],
    viewToolbarSelector: ".cs-toolbar-dock .canvas-toolbar" });
  const upscale = bindImageUpscale({
    ...shared("imageUpscale"),
    availability: elements.imageUpscaleAvailability,
    inputNoiseInput: elements.imageUpscaleInputNoiseScale,
    latentNoiseInput: elements.imageUpscaleLatentNoiseScale,
    note: elements.imageUpscaleNote,
    resolutionSelect: elements.resolutionSelect,
    workflowList: elements.imageUpscaleWorkflowList,
  });
  let workspace = null;
  const outpaint = bindImageOutpaint({ ...shared("imageOutpaint"), root: elements.imageOutpaintSection,
    onSourceChange: source => workspace?.setSource(source), onToolbarChange: () => workspace?.refreshDock() });
  workspace = bindImageOutpaintWorkspace({ root: elements.imageOutpaintSection, onHide: outpaint.closeSettings, sharedEmpty: true,
    footerSelectors: ["#imageOutpaintCanvasHint", ".image-outpaint-output", ".image-outpaint-position"],
    viewToolbarSelector: ".image-outpaint-position:not([hidden])" });
  let maskWorkspace = null;
  const maskFill = bindImageMaskFill({ ...shared("imageMaskFill"), root: elements.imageMaskFillSection, showToast,
    revealComposer(editor) {
      if (!editor.closest("#configurationPanel")) return;
      const panel = bindWorkspacePanel();
      const state = panel?.state();
      if (state && (state.mobile ? !state.drawerOpen : state.parametersClipping)) panel.open();
    },
    onMarkModeChange(active) {
      maskWorkspace?.setPreviewLabel(active ? "标注画布" : "绘制遮罩");
      if (active) maskWorkspace?.showPreview();
    },
    async recognize({ dataUrl, name, size, type }, selection, { signal } = {}) {
      const result = await api("/api/image-mask-fill/recognize", { method: "POST", signal,
        body: JSON.stringify({ image: { dataUrl, name, size, type }, selection }) });
      return { label: result.suggestions?.[0]?.label || "" };
    },
    onSourceChange: source => maskWorkspace?.setSource(source) });
  maskWorkspace = bindImageToolWorkspace({ root: elements.imageMaskFillSection, prefix: "imageMaskFill", onHide: maskFill.closeOverlays,
    label: "二次编辑工作区", previewLabel: "绘制遮罩", previewSelector: ".mask-fill-preview", footerSelectors: [".mask-fill-toolbar"], sharedEmpty: true,
    viewToolbarSelector: '.mask-fill-toolbar[data-mark-edit="true"] [data-mask-mark-toolbar] .canvas-toolbar, .mask-fill-toolbar:not([data-mark-edit="true"]) .mask-fill-drawing-actions' });
  let relightWorkspace = null;
  const relight = bindImageRelight({ ...shared("imageRelight"), root: elements.imageRelightSection, showToast,
    onRefresh: options => refreshRelight(options),
    onToolbarChange: () => relightWorkspace?.refreshDock(),
    onSourceChange: source => relightWorkspace?.setSource(source) });
  relightWorkspace = bindImageToolWorkspace({ root: elements.imageRelightSection, prefix: "imageRelight",
    label: "打光工作区", previewLabel: "原图", previewSelector: ".relight-preview", footerSelectors: [".relight-toolbar"], sharedEmpty: true,
    viewToolbarSelector: ".relight-toolbar:not([hidden]) .relight-drawing-actions" });
  async function refreshRelight({ forceRefresh = false } = {}) {
    const version = ++relightConfigVersion;
    relight.configure({ available: false, loading: true, reason: "读取打光配置中…" }); onChange();
    let config;
    try { config = await api(`/api/image-relight/config${forceRefresh ? "?forceRefresh=1" : ""}`); }
    catch { config = { available: false, reason: "打光配置读取失败，请检查连接后重试" }; }
    if (version !== relightConfigVersion) return;
    relight.configure(config); onChange();
    return config;
  }
  const forMode = (mode) => mode === "imageRelight" ? relight : mode === "imageMaskFill" ? maskFill : mode === "imageMultiAngle" ? multiAngle : mode === "imageUpscale" ? upscale : mode === "imageOutpaint" ? outpaint : null;
  function closeParameterDrawer() {
    const panel = bindWorkspacePanel();
    if (panel?.state().drawerOpen) panel.close();
  }
  return {
    forMode,
    showMaskTask() { if (maskWorkspace.showTask()) closeParameterDrawer(); },
    showPreview(mode) {
      const previews = { imageOutpaint: workspace, imageMultiAngle: angleWorkspace,
        imageMaskFill: maskWorkspace, imageRelight: relightWorkspace };
      previews[mode]?.showPreview();
    },
    outpaint, multiAngle, maskFill, relight,
    refreshOutpaint: () => refreshImageOutpaintConfig(api, outpaint),
    refreshRelight,
    async refreshMaskFill() {
      const version = ++maskConfigVersion;
      maskFill.configure({ available: false, reason: "读取模型权限中…", modes: [] }); onChange();
      let config;
      try { config = await api("/api/image-mask-fill/config"); }
      catch { config = { available: false, reason: "二次编辑模型读取失败，请检查连接后重试", modes: [] }; }
      if (version !== maskConfigVersion) return;
      maskFill.configure(config); onChange();
    },
    async refreshMultiAngle() {
      const version = ++angleConfigVersion;
      multiAngle.configure({ available: false, loading: true, reason: "读取模型权限中…", models: [] });
      onChange();
      let config;
      try { config = await api("/api/image-multi-angle/config"); }
      catch { config = { available: false, reason: "多角度模型读取失败，请检查连接后重试", models: [] }; }
      if (version !== angleConfigVersion) return;
      multiAngle.configure(config); onChange();
    },
    setFeatureMode(mode) {
      activeMode = mode;
      if (mode !== "imageOutpaint") workspace.setActive(false);
      if (mode !== "imageMultiAngle") angleWorkspace.setActive(false);
      if (mode !== "imageMaskFill") { maskWorkspace.setActive(false); maskFill.closeOverlays(); }
      if (mode !== "imageRelight") relightWorkspace.setActive(false);
      if (mode === "imageOutpaint") workspace.setActive(true);
      if (mode === "imageMultiAngle") { angleWorkspace.setActive(true); angleWorkspace.setSource(getSourceImage(mode)); }
      if (mode === "imageOutpaint") workspace.setSource(getSourceImage(mode));
      if (mode === "imageMaskFill") { maskWorkspace.setActive(true); maskWorkspace.setSource(getSourceImage(mode)); }
      if (mode === "imageRelight") { relightWorkspace.setActive(true); relightWorkspace.setSource(getSourceImage(mode)); }
      return forMode(mode);
    },
    setStage: (stage, task, maskStatus) => {
      workspace.setStage(stage, task); angleWorkspace.setStage(stage, task);
      if (maskWorkspace.setStage(stage, task, maskStatus)) closeParameterDrawer();
      relightWorkspace.setStage(stage, task); upscale.setStage(stage);
      maskFill.setBusy(activeMode === "imageMaskFill" && stage === "loading");
    },
    upscale,
  };
}
