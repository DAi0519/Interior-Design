/**
 * [INPUT]: 依赖同源参数挂载、上传及下拉、共享读图状态、执行与工具栏按钮、任务回执、视图页签、墙线几何和结果卡
 * [OUTPUT]: 提供等比原图、机位工具及悬浮指引、直出及推理、送模预览、成片画廊与原任务逐图回执
 * [POS]: public 的平面图相机工作区控制器；编辑草稿与已生成机位独立，不自动重新收费
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { api, readFileAsInput, fillSelect } from './workbench-utils.js';
import { bindActionButton } from './design-system/action-button.js';
import { bindCanvasViewSwitch } from './design-system/canvas-view-switch.js';
import { updateCanvasToolbarButton } from './design-system/canvas-toolbar.js';
import { confirmTaskSnapshot, isTaskSubmissionRejected, watchTask } from './design-system/task-monitor.js';
import { clamp, normalizeHeading, imagePoint, headingToPoint, cameraGuide, cameraGuideDepthAt, cameraToolAt, limitEditableCameraDepth, CAMERA_FOV_LIMITS } from './floor-plan-camera-geometry.js?v=14';
import { cameraVisibility } from './floor-plan-camera-visibility.js?v=3';
import { drawCameraAnnotation, drawCameraDepthHandle } from './floor-plan-camera-annotation.js?v=16';
import { bindModelMultiSelect } from './model-multi-select.js';
import { bindFloorPlanCameraStyle } from './floor-plan-camera-style.js';
import { bindGenerationSync } from './generation-sync.js?v=2';
import { cancelGenerationReveal, revealGenerationImage } from './generation-feedback.js?v=4';
import { bindResultImageViewer } from './result-image-viewer.js?v=4';
import { mountWorkspaceControls } from './ai-render-studio-host.js?v=4';
import { bindFileDrop } from './design-system/file-drop.js';
import { bindWorkspaceReadNotice } from './design-system/workspace-idle.js';
import { bindWorkspaceTaskNotice, workspaceTaskError } from './design-system/task-feedback.js';
import { bindCameraInputs, CAMERA_COMPLEXITY_LABELS as COMPLEXITY_LABELS, hasCameraResultImage, presentCameraSource, renderCameraResultCards,
  presentCameraSourceError, showCameraVisibility, updateCameraPresentation } from './floor-plan-camera-presentation.js?v=15';

// --- 挂载后参数在父文档，机位画布继续保活在本页 ---
const nodes = new Map([...document.querySelectorAll('[id]')].map(node => [node.id, node]));
const $ = id => nodes.get(`camera-${id}`) || nodes.get(id);
const workspace = document.querySelector('.plan-camera-workspace');
const readNotice = bindWorkspaceReadNotice(workspace);
const taskNotice = bindWorkspaceTaskNotice(workspace);
if (mountWorkspaceControls('floorPlanCamera', $('settings'), $('actions'))) {
  $('sidebar').remove();
  document.body.classList.add('plan-camera-integrated');
} else {
  void import('./custom-select.js?v=13');
}
const SESSION = 'canvas-lab:floor-plan-camera:v1';
const API = '/api/floor-plan-camera';
const CAMERA_REFERENCE_ROLE = 'camera-annotated-plan';
const { min: FOV_MIN, max: FOV_MAX } = CAMERA_FOV_LIMITS;
const AIM_HANDLE_PX = 76;
const HANDLE_INTENT_THRESHOLD_PX = 5;
const complexityControls = new Map();
const state = { config: null, source: null, sourceFile: null, bitmap: null, walls: null, camera: null, drag: null, uploading: false,
  busy: false, restoring: false, cameraError: '', operationError: '', pending: null, resultStatus: '', jobId: null,
  models: null, imageCount: 1, generationMode: 'agent', agentModel: '', styleCode: '', resolution: '2K', aspectRatio: '16:9', complexities: {}, showFrame: true, cropToView: false, previewBusy: false, view: 'source' };
let previewRequest = 0, pendingDraft = null, resultDraft = null;
let resultCards = [];
const { cameraAt, cameraInputs, updateFocalLength } = bindCameraInputs($, state);
const generating = () => state.busy && Boolean(state.pending);
function status(text) {
  const feedback = $('generationFeedbackText');
  $('status').textContent = text; $('status').hidden = generating() || !text;
  if (generating() && feedback.textContent !== text) feedback.textContent = text;
}
const locked = () => state.busy || state.uploading || state.restoring || Boolean(state.pending);
const directMode = () => state.generationMode === 'direct';
const supportsDirect = () => Array.isArray(state.config?.generationModes) && state.config.generationModes.includes('direct');
const supportsGuideDepth = () => Array.isArray(state.config?.cameraLimits?.guideDepth);
const supportsFrameToggle = () => state.config?.cameraLimits?.showFrame === true;
const supportsViewCrop = () => state.config?.cameraLimits?.cropToView === true;
const cameraWithFrame = () => state.showFrame ? state.camera : { ...state.camera, showFrame: false };
const imageViewer = bindResultImageViewer();
const modelPicker = bindModelMultiSelect({ container: $('model'),
  presentOption: model => ({ label: model.label, reason: model.available ? '' : '不可用',
    selectable: model.available || Boolean(state.models?.includes(model.key)) }),
  onChange: keys => {
    if (locked()) return;
    state.models = keys;
    const notice = renderModels({ resetUnsupported: true });
    remember(); update(); cameraStatus();
    if (notice && !selectionIssue()) status(notice);
  },
  onMessage: status });
const stylePicker = bindFloorPlanCameraStyle($('style'), code => {
  if (locked() || directMode()) return;
  if (state.operationError === stylePicker.issue(state.styleCode)) state.operationError = '';
  state.styleCode = code; stylePicker.render(state.config.styles, code); remember(); update(); cameraStatus();
});
function renderError() {
  $('error').textContent = [state.cameraError, state.operationError].filter(Boolean).join('；');
  $('error').hidden = !$('error').textContent;
}
function showError(error) { state.operationError = error.message || '操作未完成，请重试'; renderError(); }
function action(task) { return (...args) => { state.operationError = ''; renderError(); Promise.resolve().then(() => task(...args)).catch(showError); }; }
// --- 参数错误单独维护，修正参数不清除网络/任务错误 ---
function validateCameraInputs() {
  const errors = [];
  for (const [id, min, max, message] of [
    ['heading', 0, 359, '朝向请输入 0–359°'], ['fov', FOV_MIN, FOV_MAX, '水平视野请输入 35–100°'],
  ]) {
    const raw = $(id).value, value = Number(raw);
    const invalid = Boolean(state.source) && (raw === '' || !Number.isFinite(value) || value < min || value > max);
    $(id).setAttribute('aria-invalid', String(invalid));
    if (invalid) errors.push(message);
  }
  state.cameraError = errors.join('；'); renderError();
}
function cameraStatus() {
  status(state.cameraError ? '请修正相机参数' : state.operationError ? '相机参数已更新，请处理错误提示'
    : generationModeIssue() || selectionIssue() || (!state.source || !state.camera ? ''
      : directMode() && !$('directPrompt').value.trim() ? '请填写用于直出的提示词' : '机位已设置，可以生成'));
}
function remember() {
  // --- 图片留在原任务中，只保存任务身份与普通设置 ---
  try { sessionStorage.setItem(SESSION, JSON.stringify({ pending: state.pending, jobId: state.jobId, models: state.models, imageCount: state.imageCount,
    generationMode: state.generationMode, agentModel: state.agentModel, styleCode: state.styleCode, resolution: state.resolution, showFrame: state.showFrame, cropToView: state.cropToView,
    aspectRatio: state.aspectRatio, complexities: state.complexities, requirements: $('requirements').value, directPrompt: $('directPrompt').value })); }
  catch { status('会话存储不可用，请及时下载图片'); }
}
function selectedModels() {
  return (state.models || []).map(key => state.config?.models?.find(model => model.key === key) || { key, label: key, available: false });
}
function selectedAgent() { return state.config?.agentModels?.find(model => model.key === state.agentModel); }
function agentAvailable(model) { return Boolean(model) && model.available !== false && model.selectable !== false; }
function generationModeIssue() {
  const config = state.config;
  if (!config) return '正在读取生成配置';
  if (!state.showFrame && !supportsFrameToggle()) return '本机服务尚未加载取景框开关，请重载后刷新配置';
  if (state.cropToView && !supportsViewCrop()) return '本机服务尚未加载视野裁剪，请重载后刷新配置';
  if (directMode()) {
    if (!supportsDirect()) return '本机服务尚未加载提示词直出，请重载后刷新配置';
    if (config.archive?.required !== true || config.archive.available !== true) return config.archive?.reason || '飞书生成记录归档未就绪，请刷新配置';
    return config.models?.some(model => model.available) ? '' : '没有可用的生图模型';
  }
  if (!config.available) return config.reason || '平面图相机当前不可用';
  return agentAvailable(selectedAgent()) ? stylePicker.issue(state.styleCode) : selectedAgent()?.reason || '所选空间推理模型不可用，请重新选择';
}
function supportsOutput(model, ratio, resolution) {
  return Boolean(model.sizes?.[ratio]?.[resolution]);
}
function supportsComplexity(model) {
  const value = complexityOf(model.key);
  return !value || Boolean(model.complexityOptions?.includes(value));
}
function complexityOf(key) { return Object.hasOwn(state.complexities, key) ? state.complexities[key] : ''; }
function batchTotal() { return (state.models?.length || 0) * state.imageCount; }
function selectionIssue() {
  const models = selectedModels();
  if (!models.length) return '请至少选择一个生图模型';
  if (models.some(model => !model.available)) return '有生图模型不可用，请调整选择';
  if (models.some(model => !supportsComplexity(model))) return '所选思考强度已不可用，请重新选择';
  if (models.some(model => !supportsOutput(model, state.aspectRatio, state.resolution))) return '请选择所有模型共同支持的画幅和分辨率';
  if (!state.config?.batch?.imageCounts?.includes(state.imageCount)) return '请选择每个模型的出图张数';
  if (batchTotal() > state.config.batch.maxImages) return `每批最多生成 ${state.config.batch.maxImages} 张`;
  return '';
}
function validCamera() {
  return state.camera && Number.isFinite(state.camera.heading) && state.camera.heading >= 0 && state.camera.heading < 360
    && Number.isFinite(state.camera.fov) && state.camera.fov >= FOV_MIN && state.camera.fov <= FOV_MAX;
}
function cameraGuideRequest() {
  return { referenceImage: state.source, camera: { ...cameraWithFrame(), height: state.config.cameraDefaults?.height ?? 1.5,
    ...(state.cropToView && supportsViewCrop() ? { cropToView: true } : {}) } };
}
// --- 仅按需读取实际送模图；离开预览或改变机位后丢弃过时响应 ---
async function previewInput() {
  if ($('showInputPreview').disabled || state.previewBusy) return;
  const request = ++previewRequest, body = cameraGuideRequest(), cameraKey = JSON.stringify(body.camera);
  const promptVersion = directMode() ? null : state.config.prompt?.version;
  if (Number.isSafeInteger(promptVersion)) body.promptVersion = promptVersion;
  const current = () => request === previewRequest && state.view === 'preview' && state.source === body.referenceImage
    && JSON.stringify(cameraGuideRequest().camera) === cameraKey && (directMode() ? null : state.config.prompt?.version) === promptVersion;
  state.view = 'preview'; state.previewBusy = true;
  $('inputPreview').hidden = true; $('previewMeta').textContent = '正在准备送模图…'; update();
  try {
    const preview = await api(`${API}/preview`, { method: 'POST', body: JSON.stringify(body) });
    if (!current()) return;
    if (!/^data:image\/(png|jpeg|webp);base64,/.test(preview.imageUrl || '') || !(preview.width > 0 && preview.height > 0)) throw new Error('送模预览未返回完整图片，请重试');
    $('inputPreview').src = preview.imageUrl; $('inputPreview').hidden = false;
    const cropLabel = preview.crop?.mode === 'view-rays-bounds' ? '按射线交集的外接矩形裁剪，保留矩形内全部图纸'
      : '仅保留两侧射线到图片边界之间的图纸，角域外留白';
    $('previewMeta').textContent = `${preview.width} × ${preview.height} · ${body.camera.cropToView ? cropLabel : '完整平面图与机位标注'}`;
  } catch (error) {
    if (current()) { $('previewMeta').textContent = '送模预览未完成，请重新点击预览'; throw error; }
  } finally {
    if (request === previewRequest) {
      state.previewBusy = false;
      if (!current() && state.view === 'preview') $('previewMeta').textContent = '机位或生成模式已改变，请重新点击预览';
      update();
    }
  }
}
function update() {
  validateCameraInputs();
  readNotice({ reading: state.uploading, sourceCount: state.source ? 1 : 0, sourceLabel: '平面图', centered: !state.source && !state.resultStatus && !state.pending });
  const loading = generating();
  $('generationFeedback').hidden = !loading;
  $('status').hidden = loading || !$('status').textContent;
  for (const id of ['emptyUpload','sourceInput','removeSource','resolution','aspectRatio','imageCount']) $(id).disabled = locked();
  const sourceCount = `${state.source ? 1 : 0} / 1`;
  if ($('sourceCount').textContent !== sourceCount) $('sourceCount').textContent = sourceCount;
  const direct = directMode();
  $('generationMode').disabled = locked() || !state.config;
  $('agentModelField').hidden = direct;
  $('agentModel').disabled = locked() || !state.config || direct;
  $('styleField').hidden = direct;
  stylePicker.setDisabled(locked() || !state.config || direct);
  $('directPromptField').hidden = !direct;
  $('directPrompt').disabled = locked() || !direct;
  $('requirementsField').hidden = direct;
  $('requirements').disabled = locked() || direct;
  const editing = Boolean(state.drag);
  $('canvas').setAttribute('data-dragging', String(editing));
  $('cameraTools').hidden = loading || !state.source || state.view !== 'source';
  $('cameraTools').setAttribute('data-camera-placed', String(Boolean(state.camera)));
  updateCanvasToolbarButton($('placeCenter'), { disabled: locked() || editing || !state.source });
  for (const id of ['heading','fov']) $(id).disabled = locked() || editing || !state.camera;
  $('showFrame').checked = state.showFrame;
  $('showFrame').disabled = locked() || editing || !supportsFrameToggle();
  $('cropToView').checked = state.cropToView;
  $('cropToView').disabled = locked() || editing || !supportsViewCrop();
  modelPicker.setDisabled(locked() || !state.config);
  const modeIssue = generationModeIssue();
  $('imageCount').disabled ||= Boolean(modeIssue);
  const total = batchTotal();
  const limit = state.config?.batch?.maxImages;
  $('batchTotal').textContent = state.models?.length > 1 || total > limit
    ? `${state.models.length} 个模型 × ${state.imageCount} 张，共 ${total} 张${total > limit ? `（每批最多 ${limit} 张）` : ''}`
    : '';
  const blocked = updateCameraPresentation($('settings'), state, {
    cameraValid: validCamera(), modeIssue, selectionIssue, directPromptMissing: direct && !$('directPrompt').value.trim(),
  });
  $('generationActions').classList.toggle('is-busy', state.busy);
  generateAction.update({ state: state.busy ? 'running' : blocked ? 'blocked' : 'ready',
    text: state.busy ? 'RUNNING…' : 'START', accessibleName: state.busy ? '正在生成室内效果图'
      : state.pending ? '等待任务确认' : total > 1 ? `生成 ${total} 张室内效果图` : '生成室内效果图' });
  for (const control of complexityControls.values()) control.disabled = locked();
  $('refresh').disabled = state.busy || state.uploading || state.restoring;
  $('refreshLabel').textContent = state.pending ? '检查现有任务' : '刷新配置';
  $('refresh').setAttribute('aria-label', state.pending ? '检查现有任务' : '刷新机位渲染配置');
  $('showResult').hidden = $('showResult').disabled = !state.resultStatus;
  $('showInputPreview').hidden = !state.camera || !supportsViewCrop();
  $('showInputPreview').disabled = locked() || editing || !state.source || !validCamera() || Boolean(state.cameraError)
    || !supportsViewCrop();
  if (!editing) $('viewActions').hidden = loading || !state.source || ($('showResult').hidden && $('showInputPreview').hidden);
  const showSourceView = !loading && Boolean(state.source) && state.view === 'source';
  $('sourceView').hidden = !showSourceView;
  $('canvasFooter').hidden = !showSourceView;
  $('inputPreviewView').hidden = loading || state.view !== 'preview';
  $('inputPreviewView').setAttribute('aria-busy', String(state.previewBusy));
  $('empty').hidden = loading || state.uploading || Boolean(state.source) || state.view === 'result';
  $('resultView').hidden = loading || !state.resultStatus || state.view !== 'result';
  for (const { image, archive, receipt, reuse } of resultCards) {
    if (image && $('resultView').hidden) cancelGenerationReveal(image);
    archive?.show($('resultView').hidden ? null : receipt);
    if (reuse) reuse.disabled = locked();
  }
  const showVisibilityLegend = showSourceView && validCamera();
  $('visibilityLegend').hidden = !showVisibilityLegend;
  $('frameKey').hidden = !state.showFrame;
  $('canvas').setAttribute('aria-describedby', showVisibilityLegend ? 'drawingHint visibilityLegend' : 'drawingHint');
  viewSwitch.render(state.view);
  const lockHint = locked() ? '正在处理当前任务，机位已锁定' : '';
  $('placementGuide').hidden = !showSourceView || state.uploading || locked() || Boolean(state.camera);
  $('drawingStatus').hidden = !showSourceView || state.uploading || !lockHint;
  const depthHint = state.showFrame ? '可拖取景框远边或短柄调远近' : '可拖三角远边的短柄调远近';
  $('drawingHint').textContent = lockHint || (!state.camera ? '点击图面放置相机，按住拖动可同时设定朝向，也可使用相机居中按钮。'
    : `拖动蓝点移动相机，白色圆柄调节朝向和开角，菱形柄调整开角。方向键移动，Shift 加方向键转向，加减键调整开角。${supportsGuideDepth() ? `${depthHint}，也可用 Page Up 和 Page Down 调整。` : ''}`);
}
async function readWalls(referenceImage, bitmap) {
  const { width, height, walls } = await api(`${API}/annotation`, { method: 'POST', body: JSON.stringify({ referenceImage }) });
  if (width !== bitmap.width || height !== bitmap.height) throw new Error('平面图尺寸识别不一致，请重新导出后上传');
  if (walls === null) return null;
  if (typeof walls?.mask !== 'string') throw new Error('墙线数据不完整，请重新上传平面图');
  const mask = Uint8Array.from(atob(walls.mask), byte => byte.charCodeAt(0));
  if (mask.length !== walls.width * walls.height) throw new Error('墙线数据不完整，请重新上传平面图');
  return { ...walls, mask };
}
// --- 以实际图像比例计算朝向，保持宽图/长图相同角度语义 ---
function draw() {
  if (!state.bitmap || state.view !== 'source' || generating()) return;
  const canvas = $('canvas'), context = canvas.getContext('2d');
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(state.bitmap, 0, 0, canvas.width, canvas.height);
  if (!validCamera()) return;
  const scale = canvas.width / Math.max(1, canvas.getBoundingClientRect().width);
  const camera = cameraWithFrame();
  const guide = cameraGuide(camera, canvas.width, canvas.height, AIM_HANDLE_PX * scale);
  const visiblePolygon = cameraVisibility(camera, state.walls);
  // --- 和送模一样按原图尺寸绘制标注，再缩放到画布 ---
  const { width, height } = state.bitmap;
  context.save(); context.scale(canvas.width / width, canvas.height / height);
  drawCameraAnnotation(context, camera, width, height, visiblePolygon);
  context.restore();
  showCameraVisibility($, Boolean(visiblePolygon));
  // --- 编辑手柄与送模标注分层 ---
  if (supportsGuideDepth()) drawCameraDepthHandle(context, guide, scale);
  context.save(); context.strokeStyle = '#475569'; context.fillStyle = '#fff';
  context.lineWidth = (canvas.matches?.(':focus-visible') ? 2.25 : 1.5) * scale;
  context.beginPath(); context.arc(guide.target.x, guide.target.y, 6 * scale, 0, Math.PI * 2); context.fill(); context.stroke();
  for (const side of [guide.left, guide.right]) {
    context.save(); context.translate(side.x, side.y); context.rotate(Math.PI / 4);
    context.beginPath(); context.rect(-4 * scale, -4 * scale, 8 * scale, 8 * scale); context.fill(); context.stroke(); context.restore();
  }
  context.restore();
}
async function selectSource(file) {
  if (!file || locked()) return;
  state.operationError = ''; renderError(); presentCameraSourceError($);
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) throw new Error('请上传 8MB 以内的 PNG、JPEG 或 WebP 图片');
  taskNotice();
  state.uploading = true; update(); let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    if (Math.max(bitmap.width, bitmap.height) > 4096 || bitmap.width * bitmap.height > 16777216) throw new Error('图片单边不超过 4096px，总像素不超过 16MP');
    const source = await readFileAsInput(file);
    const walls = await readWalls(source, bitmap);
    // --- 两项读取都成功后才切换来源，失败保留原图及原机位 ---
    setSource({ source, sourceFile: file, bitmap, walls }); bitmap = null;
  } finally { bitmap?.close(); state.uploading = false; update(); draw(); }
}
function setSource({ source = null, sourceFile = null, bitmap = null, walls = null } = {}) {
  taskNotice();
  const pointerId = state.drag?.pointerId;
  state.bitmap?.close();
  Object.assign(state, { source, sourceFile, bitmap, walls, camera: null, drag: null, previewBusy: false });
  if (pointerId != null && canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
  state.view = !source && state.resultStatus ? 'result' : 'source';
  ++previewRequest;
  $('inputPreview').hidden = true; $('inputPreview').removeAttribute('src'); $('previewMeta').textContent = '';
  const ratio = bitmap ? Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height)) : 0;
  canvas.width = Math.round((bitmap?.width ?? 0) * ratio);
  canvas.height = Math.round((bitmap?.height ?? 0) * ratio);
  $('sourceFrame').style.setProperty('--plan-camera-photo-width', `min(${canvas.width}px, 100cqh * ${canvas.width / (canvas.height || 1)})`);
  presentCameraSource($, source);
  cameraInputs(); status('');
}
function renderModels({ resetUnsupported = false } = {}) {
  const models = [...(state.config?.models || [])];
  if (state.models === null) state.models = state.config?.defaultModel ? [state.config.defaultModel] : [];
  for (const model of selectedModels()) if (!models.some(option => option.key === model.key)) models.push(model);
  modelPicker.render(models, state.models);
  const notice = renderOutputOptions({ resetUnsupported });
  renderComplexityOptions();
  return notice;
}
// --- 推理模型单独选择；失权后保留选择并阻断，不隐式切换到其他Agent ---
function renderAgentModels() {
  const models = [...(state.config?.agentModels || [])];
  const selected = state.agentModel || state.config?.defaultAgentModel || '';
  if (selected && !models.some(model => model.key === selected)) models.push({ key: selected, label: selected, available: false });
  fillSelect($('agentModel'), models.map(model => ({ value: model.key, label: `${model.label}${agentAvailable(model) ? '' : '（不可用）'}` })), selected);
  for (const option of $('agentModel').options) option.disabled = !agentAvailable(models.find(model => model.key === option.value));
  state.agentModel = selected; $('agentModel').value = selected;
}
// --- 按模型记忆显式选择；能力刷新失效时保留并阻断，不悄悄改用默认 ---
function renderComplexityOptions() {
  const models = selectedModels().filter(model => model.complexityOptions?.length || complexityOf(model.key));
  const field = $('complexityField'), doc = field.ownerDocument || document;
  complexityControls.clear();
  field.replaceChildren(...models.map(model => {
    const label = doc.createElement('label');
    label.className = 'plan-camera-field';
    const title = doc.createElement('span');
    title.textContent = `${model.label} 思考强度`;
    const select = doc.createElement('select');
    select.id = `camera-complexity-${model.key}`;
    const values = model.complexityOptions || [], selected = complexityOf(model.key);
    const options = [{ value: '', label: '模型默认' }, ...values.map(value => ({ value, label: COMPLEXITY_LABELS[value] || value }))];
    if (selected && !values.includes(selected)) options.push({ value: selected, label: `${COMPLEXITY_LABELS[selected]}（不可用）` });
    fillSelect(select, options, selected);
    for (const option of select.options) option.disabled = Boolean(option.value) && !values.includes(option.value);
    select.value = selected;
    select.setAttribute('aria-invalid', String(!supportsComplexity(model)));
    select.addEventListener('change', () => {
      if (locked() || (select.value && !values.includes(select.value))) return;
      state.complexities[model.key] = select.value;
      select.setAttribute('aria-invalid', 'false');
      if (!select.value && !values.length) renderComplexityOptions();
      remember(); update(); cameraStatus();
    });
    complexityControls.set(model.key, select);
    label.append(title, select);
    return label;
  }));
  field.hidden = !models.length;
}
// --- 只在用户切换模型/画幅时采用兼容默认档；配置刷新不静默改写历史选择 ---
function renderOutputOptions({ resetUnsupported = false } = {}) {
  const models = selectedModels(), changes = [];
  const commonResolutions = ratio => state.config.resolutions.filter(resolution => models.every(model => supportsOutput(model, ratio, resolution)));
  const ratios = state.config.aspectRatios.filter(ratio => commonResolutions(ratio).length);
  function render(id, values, preferred) {
    const previous = state[id];
    if (resetUnsupported && !values.includes(previous)) {
      state[id] = values.includes(preferred) ? preferred : values[0] || '';
      if (previous && state[id]) changes.push(`${previous} → ${state[id]}`);
    }
    const stale = state[id] && !values.includes(state[id]);
    const options = stale ? [...values, { value: state[id], label: `${state[id]}（不可用）` }] : values;
    fillSelect($(id), options, state[id]); $(id).value = state[id];
    for (const option of $(id).options) option.disabled = !values.includes(option.value);
  }
  render('aspectRatio', ratios, models[0]?.defaults?.aspectRatio || state.config.defaultAspectRatio || '16:9');
  render('resolution', commonResolutions(state.aspectRatio), models[0]?.defaults?.resolution || state.config.defaultResolution || '2K');
  return changes.length ? `已适配所选模型：${changes.join('，')}` : '';
}
function renderImageCounts() {
  const counts = Array.isArray(state.config.batch?.imageCounts) ? state.config.batch.imageCounts : [];
  const options = counts.map(value => ({ value: String(value), label: `${value} 张` }));
  if (counts.length && !counts.includes(state.imageCount)) options.push({ value: String(state.imageCount), label: `${state.imageCount} 张（不可用）` });
  fillSelect($('imageCount'), options, String(state.imageCount));
  for (const option of $('imageCount').options) option.disabled = !counts.includes(Number(option.value));
}
function renderGenerationModes() {
  const directAvailable = supportsDirect();
  fillSelect($('generationMode'), [
    { value: 'agent', label: '空间推理' },
    { value: 'direct', label: directAvailable ? '提示词直出' : '提示词直出（不可用）' },
  ], state.generationMode);
  for (const option of $('generationMode').options) option.disabled = option.value === 'direct' && !directAvailable;
}
async function loadConfig() {
  taskNotice();
  let loaded = false;
  try {
    state.config = await api(`${API}/config?refresh=1`); loaded = true;
    const prompt = state.config.prompt;
    const expectedPromptCode = prompt?.version >= 9 ? 'floor-plan-camera-frame-agent' : 'floor-plan-camera-agent';
    if (state.config.featureMode !== 'floorPlanCamera' || state.config.workflowVersion !== '2026-11-07.floor-plan-camera.9'
      || state.config.pipeline !== 'camera-view-agent-to-image-reference'
      || state.config.imageGeneration?.mode !== 'image-to-image' || state.config.imageGeneration?.referenceImageCount !== 1
      || state.config.imageGeneration?.referenceImageRole !== CAMERA_REFERENCE_ROLE
      || state.config.input?.referenceImageCount !== 1 || state.config.input?.referenceImageRole !== CAMERA_REFERENCE_ROLE
      || !Array.isArray(state.config.batch?.imageCounts) || state.config.batch.imageCounts.join(',') !== '1,2,3,4'
      || !Number.isSafeInteger(state.config.batch.maxImages) || state.config.batch.maxImages < 4) {
      state.config.generationModes = [];
      state.config.available = false; state.config.reason = '本机服务尚未加载平面图相机，请重载服务后刷新配置';
    } else if (state.config.archive?.required !== true || state.config.archive.available !== true) {
      state.config.available = false;
      state.config.reason = state.config.archive?.reason || state.config.reason || '飞书生成记录归档未就绪，请刷新配置';
    } else if (prompt?.code !== expectedPromptCode || !Number.isSafeInteger(prompt?.version) || prompt.version < 2 || !prompt.sha256) {
      state.config.available = false;
      state.config.reason ||= '空间推理提示词配置不可用，请刷新配置';
    }
    renderGenerationModes(); renderModels(); renderAgentModels(); renderImageCounts(); stylePicker.render(state.config.styles, state.styleCode);
    const issue = generationModeIssue();
    if (issue) throw new Error(issue);
    if (!state.pending) cameraStatus();
  } catch (error) {
    if (!loaded && state.config) {
      state.config.available = false;
      state.config.generationModes = [];
      renderGenerationModes();
    }
    throw error;
  }
  finally { update(); draw(); }
}
function reusableResultModel(resultModel) {
  if (!resultDraft?.sourceFile) return null;
  const models = resultDraft.request.modelSelections;
  const key = resultModel?.key || (models.length === 1 ? models[0].key : null);
  return models.find(model => model.key === key);
}
async function reuseResult(resultModel) {
  const model = reusableResultModel(resultModel);
  if (!model || locked() || state.view !== 'result') return;
  const { request, sourceFile, walls, agentModel, requirements, directPrompt } = resultDraft;
  const { showFrame = true, cropToView = false, height: _height, ...camera } = request.camera;
  state.uploading = true;
  update();
  try {
    const bitmap = await createImageBitmap(sourceFile);
    setSource({ source: request.referenceImage, sourceFile, bitmap, walls });
    Object.assign(state, { camera: limitEditableCameraDepth(camera), showFrame, cropToView, agentModel,
      generationMode: request.generationMode || 'agent', styleCode: request.generationMode === 'direct' ? state.styleCode : request.styleCode || '', models: [model.key],
      resolution: request.resolution, aspectRatio: request.aspectRatio, imageCount: request.imageCount,
      complexities: { ...state.complexities, [model.key]: model.complexity || '' } });
    for (const [id, value] of [['requirements', requirements], ['directPrompt', directPrompt]]) {
      const field = $(id);
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    cameraInputs(); validateCameraInputs();
    renderGenerationModes(); renderAgentModels(); renderModels(); renderImageCounts(); stylePicker.render(state.config.styles, state.styleCode);
    remember(); cameraStatus();
  } finally { state.uploading = false; update(); draw(); }
  $('showSource').focus({ preventScroll: true });
}
function acceptResult(result, jobId) {
  const items = Array.isArray(result?.items) ? result.items : null;
  if (result?.action !== 'render' || (items ? !items.length : !hasCameraResultImage(result))) throw new Error('原任务未返回完整结果，请保留任务编号检查');
  const outcomes = items || [{ status: 'success', result }];
  const successful = outcomes.filter(item => item.status === 'success' && hasCameraResultImage(item.result));
  const failures = outcomes.length - successful.length;
  for (const { image, archive } of resultCards) {
    if (image) cancelGenerationReveal(image);
    archive?.show(null);
  }
  resultDraft = pendingDraft?.request.jobId === jobId ? pendingDraft : null;
  resultCards = renderCameraResultCards($('resultGallery'), outcomes, {
    batchResult: result, bindImageViewer: imageViewer.bind,
    createSync: elements => bindGenerationSync({ api, ...elements }),
    canReuse: reusableResultModel, onReuse: action(reuseResult),
    onImageError: () => showError(new Error('结果图片读取失败，请检查现有任务；不会自动重新生成')),
  });
  if (resultDraft) for (const { image } of resultCards) if (image) revealGenerationImage(image);
  state.jobId = jobId; state.view = 'result';
  state.resultStatus = items
    ? `批次完成，成功 ${successful.length}/${items.length} 张${failures ? `，失败 ${failures} 张` : ''}`
    : '效果图已生成，请下载保存';
  status(state.resultStatus);
}
async function poll() {
  if (!state.pending || state.busy) return;
  const jobId = state.pending;
  taskNotice();
  state.busy = true; status('正在读取图片任务状态…'); update();
  try {
    const job = await watchTask({
      async read() {
        const { job } = await api(`${API}/jobs/${encodeURIComponent(jobId)}`);
        return confirmTaskSnapshot(job, jobId);
      },
      onSnapshot(job) {
        if (job.status === 'running') status(job.completed > 0 && job.total > 1
          ? `已处理 ${job.completed}/${job.total} 张` : job.message || '正在生成室内效果图…');
      },
      wait: () => new Promise(resolve => setTimeout(resolve, 1400)),
    });
    if (job.status === 'success') { acceptResult(job.result, jobId); state.pending = null; remember(); return; }
    state.pending = null;
    remember();
    const code = job.result?.diagnostic?.code;
    if (code === 'camera_agent_output_invalid') {
      taskNotice({ title: '取景说明不完整', detail: '本次未开始生图。可重试或更换推理模型。' }); status(''); return;
    }
    if (code === 'camera_view_unresolved') {
      taskNotice({ title: '该机位的可见范围未确认', detail: '请调整机位或补充空间说明后再生成。' }); status(''); return;
    }
    throw new Error(job.error || '生成失败，未自动重试');
  } catch (error) {
    if (error.statusCode === 404) { state.pending = null; remember(); }
    taskNotice(workspaceTaskError(error, { pending: state.pending }));
    status('');
  } finally {
    if (!state.pending) pendingDraft = null;
    state.busy = false; update();
  }
}
async function generate() {
  if ($('generate').disabled) return;
  taskNotice();
  if (!state.resolution || !state.aspectRatio) throw new Error('请选择分辨率和画幅');
  const mode = directMode() ? { generationMode: 'direct' } : {
    agentModelKey: state.agentModel, promptVersion: state.config.prompt.version, promptSha256: state.config.prompt.sha256,
    ...(state.styleCode ? { styleCode: state.styleCode } : {}),
  };
  state.pending = crypto.randomUUID(); state.busy = true;
  const request = { jobId: state.pending, action: 'render', workflowVersion: state.config.workflowVersion, ...cameraGuideRequest(), ...mode,
    resolution: state.resolution, aspectRatio: state.aspectRatio, modelSelections: state.models.map(key => {
      const complexity = complexityOf(key);
      return complexity ? { key, complexity } : { key };
    }), imageCount: state.imageCount, userRequirements: $(directMode() ? 'directPrompt' : 'requirements').value };
  pendingDraft = { request, sourceFile: state.sourceFile, walls: state.walls, agentModel: state.agentModel,
    requirements: $('requirements').value, directPrompt: $('directPrompt').value };
  remember(); status('正在提交图片任务…'); update();
  try {
    await api(`${API}/jobs`, { method: 'POST', body: JSON.stringify(request) });
  } catch (error) {
    if (isTaskSubmissionRejected(error, [404, 409, 429])) { state.pending = pendingDraft = null; remember(); }
    state.busy = false;
    taskNotice(workspaceTaskError(error, { pending: state.pending, submitted: false }));
    status(''); update();
    return;
  }
  state.busy = false;
  await poll();
}
// --- 图像交互只改本地草稿，不触发模型请求 ---
const canvas = $('canvas');
function toolAt(event, bounds) {
  if (!validCamera()) return 'place';
  const guide = cameraGuide(cameraWithFrame(), bounds.width, bounds.height, AIM_HANDLE_PX);
  const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  return cameraToolAt(guide, point, event.pointerType === 'touch' ? 22 : 15,
    { resizeDepth: supportsGuideDepth(), showFrame: state.showFrame });
}
function showTool(tool) {
  canvas.setAttribute('data-tool', tool === 'left' || tool === 'right' ? 'fov' : tool);
}
function cameraPointerRadius(camera, point, bounds) {
  return Math.hypot((point.x - camera.x) * bounds.width, (point.y - camera.y) * bounds.height);
}
const cameraCanvasPoint = (point, bounds) => ({ x: point.x * bounds.width, y: point.y * bounds.height });
canvas.addEventListener('pointerdown', event => {
  if (locked() || state.drag || !state.source || event.button !== 0) return;
  event.preventDefault(); canvas.focus({ preventScroll: true });
  const bounds = canvas.getBoundingClientRect(), point = imagePoint(event.clientX, event.clientY, bounds);
  const tool = toolAt(event, bounds);
  if (tool === 'place') state.camera = validCamera() ? { ...state.camera, ...point } : cameraAt(point);
  state.drag = { pointerId: event.pointerId, tool, start: point, camera: { ...state.camera },
    angle: headingToPoint(state.camera, point, bounds.width, bounds.height) };
  if (tool === 'heading') {
    const { zoomSpan } = cameraGuide(state.camera, bounds.width, bounds.height, AIM_HANDLE_PX);
    state.drag.zoomRadius = cameraPointerRadius(state.camera, point, bounds) / zoomSpan;
  }
  if (tool === 'depth') state.drag.depthGuide = cameraGuide(cameraWithFrame(), bounds.width, bounds.height, AIM_HANDLE_PX);
  showTool(tool);
  canvas.setPointerCapture(event.pointerId); cameraInputs(); update(); draw(); cameraStatus();
});
canvas.addEventListener('pointermove', event => {
  if (locked() || !state.source) return;
  const bounds = canvas.getBoundingClientRect(), drag = state.drag;
  if (!drag) { showTool(toolAt(event, bounds)); return; }
  if (drag.pointerId !== event.pointerId) return;
  const point = imagePoint(event.clientX, event.clientY, bounds, false), camera = state.camera;
  if (drag.tool === 'move') {
    camera.x = clamp(drag.camera.x + point.x - drag.start.x, 0, 1);
    camera.y = clamp(drag.camera.y + point.y - drag.start.y, 0, 1);
  } else if (drag.tool === 'depth') {
    const { width, height } = bounds;
    const depth = cameraGuideDepthAt(drag.depthGuide, cameraCanvasPoint(drag.start, bounds), cameraCanvasPoint(point, bounds), width, height);
    if (drag.camera.guideDepth == null && Math.abs(depth - drag.depthGuide.depth) < .003) delete camera.guideDepth;
    else camera.guideDepth = depth;
  } else {
    const radius = cameraPointerRadius(camera, point, bounds);
    if (radius < 7) return;
    const angle = headingToPoint(camera, point, bounds.width, bounds.height);
    const change = normalizeHeading(angle - drag.angle + 180) - 180;
    if (drag.tool === 'place') camera.heading = normalizeHeading(Math.round(angle));
    else if (drag.tool === 'heading') {
      const { zoomSpan } = cameraGuide(camera, bounds.width, bounds.height, AIM_HANDLE_PX);
      const startRadius = drag.zoomRadius * zoomSpan;
      const radialDelta = radius - startRadius;
      // --- 先判断起手方向，避免短半径下横向转动顺带改变焦距 ---
      if (!drag.intent) {
        const radial = Math.abs(radialDelta);
        const tangent = Math.abs(change) * Math.PI / 180 * startRadius;
        if (Math.hypot(radial, tangent) < HANDLE_INTENT_THRESHOLD_PX) return;
        drag.intent = radial > 1.5 * tangent ? 'zoom' : tangent > 1.5 * radial ? 'rotate' : 'both';
      }
      if (drag.intent !== 'zoom') camera.heading = normalizeHeading(Math.round(drag.camera.heading + change));
      if (drag.intent !== 'rotate') {
        camera.fov = clamp(Math.round(drag.camera.fov - radialDelta / zoomSpan * (FOV_MAX - FOV_MIN)), FOV_MIN, FOV_MAX);
      }
    } else {
      const side = drag.tool === 'left' ? -1 : 1;
      camera.fov = clamp(Math.round(drag.camera.fov + side * change * 2), FOV_MIN, FOV_MAX);
    }
  }
  cameraInputs(); draw();
});
function endDrag(event) {
  if (state.drag?.pointerId !== event.pointerId) return;
  state.drag = null;
  showTool(toolAt(event, canvas.getBoundingClientRect()));
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  update();
}
for (const event of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(event, endDrag);
canvas.addEventListener('pointerleave', () => { if (!state.drag) showTool('place'); });
for (const event of ['focus', 'blur']) canvas.addEventListener(event, draw);
canvas.addEventListener('keydown', event => {
  if (locked() || state.drag || !validCamera()) return;
  const arrows = ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
  const fovKey = ['+','=','-'].includes(event.key);
  const depthKey = supportsGuideDepth() && ['PageUp','PageDown'].includes(event.key);
  if (!fovKey && !depthKey && !arrows.includes(event.key)) return;
  event.preventDefault();
  if (depthKey) {
    const { width, height } = canvas;
    const guide = cameraGuide(state.camera, width, height);
    const distance = Math.min(width, height) * (event.key === 'PageUp' ? .05 : -.05);
    const point = { x: guide.direction.x * distance, y: guide.direction.y * distance };
    state.camera.guideDepth = cameraGuideDepthAt(guide, { x: 0, y: 0 }, point, width, height);
  } else if (fovKey) {
    state.camera.fov = clamp(state.camera.fov + (event.key === '-' ? -5 : 5), FOV_MIN, FOV_MAX);
  } else if (event.shiftKey) {
    state.camera.heading = normalizeHeading(state.camera.heading + (['ArrowLeft','ArrowUp'].includes(event.key) ? -5 : 5));
  } else {
    const distance = Math.min(canvas.width, canvas.height) * .01;
    if (event.key === 'ArrowLeft') state.camera.x = clamp(state.camera.x - distance / canvas.width, 0, 1);
    if (event.key === 'ArrowRight') state.camera.x = clamp(state.camera.x + distance / canvas.width, 0, 1);
    if (event.key === 'ArrowUp') state.camera.y = clamp(state.camera.y - distance / canvas.height, 0, 1);
    if (event.key === 'ArrowDown') state.camera.y = clamp(state.camera.y + distance / canvas.height, 0, 1);
  }
  cameraInputs(); draw();
});
$('placeCenter').addEventListener('click', () => {
  if (locked() || state.drag || !state.source) return;
  const point = { x: .5, y: .5 };
  state.camera = validCamera() ? { ...state.camera, ...point } : cameraAt(point);
  cameraInputs(); update(); draw(); canvas.focus({ preventScroll: true }); cameraStatus();
});
$('showFrame').addEventListener('change', event => {
  if (locked() || state.drag || !supportsFrameToggle()) return;
  state.showFrame = event.target.checked;
  remember(); update(); draw(); cameraStatus();
});
$('cropToView').addEventListener('change', event => {
  if (locked() || state.drag || !supportsViewCrop()) return;
  state.cropToView = event.target.checked;
  remember(); update(); cameraStatus();
});
for (const id of ['heading','fov']) $(id).addEventListener('input', () => {
  if (locked() || state.drag || !state.camera) return;
  const value = $(id).value === '' ? NaN : Number($(id).value);
  state.camera[id] = value;
  if (id === 'fov') updateFocalLength();
  update(); draw(); cameraStatus();
});
for (const id of ['resolution','aspectRatio','imageCount']) $(id).addEventListener('change', () => {
  if (locked()) return;
  state[id] = id === 'imageCount' ? Number($(id).value) : $(id).value;
  const notice = id === 'aspectRatio' ? renderOutputOptions({ resetUnsupported: true }) : '';
  remember(); update(); cameraStatus(); if (notice && !selectionIssue()) status(notice);
});
$('generationMode').addEventListener('change', () => {
  const nextMode = $('generationMode').value;
  if (locked() || (nextMode !== 'agent' && !(nextMode === 'direct' && supportsDirect()))) {
    renderGenerationModes();
    return;
  }
  const previousIssue = generationModeIssue();
  state.generationMode = nextMode;
  if (state.operationError === previousIssue) state.operationError = '';
  remember(); update(); cameraStatus();
});
$('agentModel').addEventListener('change', () => {
  if (locked()) return;
  const previousError = selectedAgent()?.reason || '所选空间推理模型不可用，请重新选择';
  state.agentModel = $('agentModel').value;
  if (agentAvailable(selectedAgent()) && state.operationError === previousError) { state.operationError = ''; renderError(); }
  remember(); update(); cameraStatus();
});
$('requirements').addEventListener('input', () => {
  if (!locked()) remember();
});
$('directPrompt').addEventListener('input', () => {
  if (locked()) return;
  remember(); update(); cameraStatus();
});
$('emptyUpload').addEventListener('click', () => $('sourceInput').click());
bindFileDrop({
  input: $('sourceInput'), dropZone: $('upload'), additionalDropZones: [$('empty'), $('sourceView')],
  dropIndicator: $('upload'), isEnabled: () => !locked(),
  onFiles: files => selectSource(files[0]).catch(error => presentCameraSourceError($, error)),
});
$('removeSource').addEventListener('click', () => {
  if (!state.source || locked()) return;
  state.operationError = '';
  $('sourceInput').value = '';
  setSource(); presentCameraSourceError($); update();
  $('sourceInput').focus({ preventScroll: true });
});
const openInputPreview = action(previewInput);
const viewSwitch = bindCanvasViewSwitch($('viewActions'), {
  activation: 'manual',
  choices: [
    { key: 'source', button: $('showSource'), label: '摆放相机', icon: 'camera', controls: 'sourceView' },
    { key: 'preview', button: $('showInputPreview'), label: '送模预览', icon: 'frame', controls: 'inputPreviewView' },
    { key: 'result', button: $('showResult'), label: '室内效果', icon: 'result', controls: 'resultView' },
  ],
  onSelect(view) {
    if (view === 'preview') { openInputPreview(); return; }
    ++previewRequest;
    state.previewBusy = false;
    state.view = view;
    update();
    if (view === 'source') draw();
  },
});
const generateAction = bindActionButton($('generate'), { label: $('generateLabel'), onActivate: action(generate) });
$('refresh').addEventListener('click', action(() => state.pending ? poll() : loadConfig()));
new ResizeObserver(draw).observe(canvas);
async function start() {
  let saved; try { saved = JSON.parse(sessionStorage.getItem(SESSION) || 'null'); } catch { /* 损坏草稿不恢复。 */ }
  if (saved && typeof saved === 'object') {
    state.showFrame = saved.showFrame !== false;
    state.cropToView = saved.cropToView === true;
    if (saved.generationMode === 'direct') state.generationMode = 'direct';
    for (const id of ['agentModel','styleCode','resolution','aspectRatio']) if (typeof saved[id] === 'string') state[id] = saved[id];
    if (Array.isArray(saved.models)) state.models = [...new Set(saved.models.filter(key => typeof key === 'string' && key))];
    else if (typeof saved.model === 'string' && saved.model) state.models = [saved.model];
    if (Number.isSafeInteger(saved.imageCount) && saved.imageCount >= 1 && saved.imageCount <= 4) state.imageCount = saved.imageCount;
    if (saved.complexities && typeof saved.complexities === 'object' && !Array.isArray(saved.complexities)) {
      state.complexities = Object.fromEntries(Object.entries(saved.complexities).filter(([, value]) => typeof value === 'string' && (!value || Object.hasOwn(COMPLEXITY_LABELS, value))));
    }
    const legacyDirectPrompt = directMode() && typeof saved.directPrompt !== 'string';
    if (typeof saved.requirements === 'string') $(legacyDirectPrompt ? 'directPrompt' : 'requirements').value = saved.requirements.slice(0, 4000);
    if (typeof saved.directPrompt === 'string') $('directPrompt').value = saved.directPrompt.slice(0, 4000);
    if (typeof saved.pending === 'string') state.pending = saved.pending;
    if (typeof saved.jobId === 'string') state.jobId = saved.jobId;
  }
  state.restoring = Boolean(state.pending || state.jobId); update();
  try { await loadConfig(); } catch (error) { showError(error); }
  if (state.jobId && state.jobId !== state.pending) {
    try { const { job } = await api(`${API}/jobs/${encodeURIComponent(state.jobId)}`); if (job.status === 'success') acceptResult(job.result, state.jobId); }
    catch (error) { status('历史图片未能恢复，请使用此前下载的图片'); showError(error); }
  }
  state.restoring = false; update();
  if (state.pending) await poll();
}
void action(start)();
