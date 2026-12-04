/**
 * [INPUT]: 依赖 house-plan-annotation 共享标注绘制、共享 API、文件与下拉、归一化标注画布、共享成图卡片与画廊、大图预览、户型布局和归档状态接口
 * [OUTPUT]: 提供户型原图、可移除的空间标注标签、Agent 生图及含实测像素、请求规格与实际送模词的逐图卡片，支持参数复用、预览、下载和归档重试
 * [POS]: public 的户型平面布局控制器，与实验室会话和收费任务隔离
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { drawHousePlanAnnotation } from './house-plan-annotation.js?v=1';
import { api, readFileAsInput, fillSelect } from './workbench-utils.js';
import { bindGenerationSync } from './generation-sync.js?v=1';
import { cancelGenerationReveal, revealGenerationImage } from './generation-feedback.js?v=4';
import { inlineImageBlob } from './generation-results.js?v=27';
import { bindResultImageViewer } from './result-image-viewer.js?v=4';
import { createImageResultCard, resultOutputSpecs, showResultGallery } from './result-receipt.js?v=3';

// --- 缓存节点引用，嵌入时将参数和START交给主工作台原容器管理 ---
const nodes = new Map([...document.querySelectorAll('[id]')].map(node => [node.id, node]));
const $ = id => nodes.get(id);
const viewer = bindResultImageViewer();
if (window.parent !== window) {
  try {
    const parentDoc = window.parent.document;
    const settings = parentDoc.getElementById('housePlanSettingsMount');
    const actions = parentDoc.getElementById('housePlanActionsMount');
    if (settings && actions) {
      const stylesheet = '/house-plan.css?v=22';
      if (!parentDoc.querySelector(`link[href="${stylesheet}"]`)) {
        const link = parentDoc.createElement('link'); link.rel = 'stylesheet'; link.href = stylesheet; parentDoc.head.append(link);
      }
      settings.replaceChildren(document.querySelector('.house-plan-settings-scroll'));
      actions.replaceChildren(document.querySelector('.house-plan-actions'));
      document.querySelector('.house-plan-settings').remove();
      document.body.classList.add('house-plan-integrated');
    }
  } catch { /* 独立打开或不同源时保持完整页面。 */ }
}
void import('./custom-select.js?v=13');
const SESSION = 'canvas-lab:house-plan:v1';
const state = { config: null, source: null, bitmap: null, annotations: [], history: [], mode: '主卧', drag: null,
  sourceReading: false, busy: false, pending: null, batch: null, jobId: null,
  model: 'gptImage25Sunburst', agent: '', promptVersion: null, imageCount: 1, view: 'source' };
let sourceRevision = 0;
let freshGenerationJob = null;
let submittedDraft = null;
let resultDraft = null;
let resultCards = [];
const generating = () => state.busy && Boolean(state.pending);
function status(text) {
  const feedback = $('generationFeedbackText');
  $('status').textContent = text;
  if (generating() && feedback.textContent !== text) feedback.textContent = text;
}
function error(value) { $('error').textContent = value.message || '操作未完成'; $('error').hidden = false; }
function action(task) { return (...args) => { $('error').hidden = true; Promise.resolve().then(() => task(...args)).catch(error); }; }
function remember() {
  try { sessionStorage.setItem(SESSION, JSON.stringify({ pending: state.pending, jobId: state.jobId, model: state.model,
    agent: state.agent, promptVersion: state.promptVersion, imageCount: state.imageCount })); }
  catch { status('会话存储不可用，请及时下载图片'); }
}
const imageCounts = () => Array.isArray(state.config?.batch?.imageCounts) ? state.config.batch.imageCounts : [1];
function update() {
  const locked = state.busy || Boolean(state.pending);
  const loading = generating();
  const countAvailable = imageCounts().includes(state.imageCount);
  $('generationFeedback').hidden = !loading;
  const archiveReady = state.config?.archive?.required === true && state.config.archive.available === true;
  for (const id of ['upload','sourceInput','spaceType','spaceName','requirements','model','agentModel','promptVersion']) $(id).disabled = locked;
  $('housePlanRemoveSource').hidden = !state.source;
  $('housePlanRemoveSource').disabled = locked;
  $('housePlanImageCount').disabled = locked;
  $('generate').disabled = locked || !countAvailable || state.sourceReading || !state.source || !state.annotations.some(item => item.label === '主卧') || !state.config?.available || !archiveReady || !selectedPrompt()
    || !state.config.layoutModels.some(model => model.key === state.model && model.available)
    || !state.config.agentModels.some(model => model.key === state.agent);
  $('model').disabled ||= !state.config; $('agentModel').disabled ||= !state.config;
  $('showResult').disabled = !state.batch;
  $('refresh').disabled = state.busy; $('refreshLabel').textContent = state.pending ? '检查任务' : '刷新';
  $('generate').setAttribute('aria-busy', String(locked));
  $('generate').setAttribute('aria-label', state.imageCount === 1 ? '生成户型布局' : `生成 ${state.imageCount} 张户型布局`);
  $('generateLabel').textContent = state.busy ? '生成中…' : 'START';
  $('sourceView').hidden = loading || state.view !== 'source' || !state.source;
  $('empty').hidden = loading || Boolean(state.source) || state.view === 'result';
  const showResults = !loading && state.view === 'result' && Boolean(state.batch);
  $('resultView').hidden = !showResults;
  $('showSource').setAttribute('aria-pressed', String(state.view === 'source'));
  $('showResult').setAttribute('aria-pressed', String(state.view === 'result'));
  $('viewActions').hidden = loading || !state.batch;
  for (const { archive, receipt, reuse } of resultCards) {
    archive.show(showResults ? receipt : null);
    if (reuse) reuse.disabled = locked || state.sourceReading || !supportsDraftPrompt(resultDraft);
  }
  $('drawingTools').hidden = loading || state.view !== 'source' || !state.source;
  $('undo').disabled = locked || !state.history.length;
  $('clear').disabled = locked || !state.annotations.length;
  $('spaceType').disabled = locked || !state.source;
  $('spaceName').disabled = locked || !state.source;
  $('sourceCount').textContent = state.source ? '1 / 1' : '0 / 1';
  if (!locked && state.config?.available && !state.batch) status(!state.source ? '上传户型图开始' : state.annotations.some(item => item.label === '主卧') ? `已标注 ${state.annotations.length} 个空间，可以开始生成` : '请先在画布上框选主卧');
  $('status').hidden = loading || !locked;
  renderAnnotations();
}
function renderAnnotations() {
  $('annotations').replaceChildren(...state.annotations.map((item, index) => {
    const li = document.createElement('li'), label = document.createElement('span'), remove = document.createElement('button');
    label.textContent = item.label;
    remove.type = 'button'; remove.disabled = state.busy || Boolean(state.pending);
    remove.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="m2 2 8 8m0-8-8 8"/></svg>';
    remove.setAttribute('aria-label', `删除${item.label}标注`);
    remove.addEventListener('click', () => { saveAnnotations(); state.annotations.splice(index, 1); update(); draw(); });
    li.append(label, remove); return li;
  }));
}
// --- 标注操作保留有限撤销历史，不改变已提交任务 ---
function saveAnnotations() { state.history.push(structuredClone(state.annotations)); if (state.history.length > 30) state.history.shift(); }
function rect(from, to) { return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(to.x-from.x), height: Math.abs(to.y-from.y) }; }
function draw() {
  if (!state.bitmap) return;
  const canvas = $('canvas');
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const pixelRatio = Math.min(window.devicePixelRatio, 1600 / Math.max(width, height));
  const rasterWidth = Math.max(1, Math.round(width * pixelRatio));
  const rasterHeight = Math.max(1, Math.round(height * pixelRatio));
  if (canvas.width !== rasterWidth) canvas.width = rasterWidth;
  if (canvas.height !== rasterHeight) canvas.height = rasterHeight;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(state.bitmap, 0, 0, canvas.width, canvas.height);
  const boxes = [...state.annotations, ...(state.drag ? [{ label: state.mode, ...rect(state.drag.start, state.drag.end) }] : [])];
  const scale = canvas.width / width;
  for (const item of boxes) {
    drawHousePlanAnnotation(ctx, item, canvas, scale);
  }
}
function point(event) { const box = $('canvas').getBoundingClientRect(); return { x: Math.max(0,Math.min(1,(event.clientX-box.left)/box.width)), y: Math.max(0,Math.min(1,(event.clientY-box.top)/box.height)) }; }
$('canvas').addEventListener('pointerdown', event => {
  if (!state.bitmap || state.busy || state.pending || state.drag || event.button !== 0) return;
  if (!state.mode) { error(new Error('请填写空间名称')); return; }
  if (state.mode !== '主卧' && !state.annotations.some(item => item.label === '主卧')) { error(new Error('请先框选主卧')); return; }
  $('canvas').setPointerCapture(event.pointerId); state.drag = { id: event.pointerId, start: point(event), end: point(event) }; draw();
});
$('canvas').addEventListener('pointermove', event => { if (state.drag?.id === event.pointerId) { state.drag.end = point(event); draw(); } });
$('canvas').addEventListener('pointerup', event => {
  if (state.drag?.id !== event.pointerId) return;
  const box = rect(state.drag.start, point(event)); state.drag = null;
  if (box.width >= .005 && box.height >= .005) {
    saveAnnotations();
    if (state.mode === '主卧') state.annotations = [{ label: '主卧', ...box }, ...state.annotations.filter(item => item.label !== '主卧')];
    else if (state.annotations.length < 20) state.annotations.push({ label: state.mode, ...box });
    else error(new Error('最多标注20个空间'));
  }
  update(); draw();
});
for (const name of ['pointercancel', 'lostpointercapture']) $('canvas').addEventListener(name, () => { state.drag = null; draw(); });
$('canvas').addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !state.drag) return;
  event.preventDefault(); state.drag = null; draw();
});
new ResizeObserver(draw).observe($('canvas'));
function selectedPrompt() { return state.config?.promptVersions?.find(item => item.version === state.promptVersion); }
function supportsDraftPrompt(draft) {
  return draft && state.config?.promptVersions?.some(item => item.version === draft.promptVersion && item.sha256 === draft.promptSha256);
}
function populateSettings() {
  const models = state.config.layoutModels || [], agents = state.config.agentModels || [];
  if (!state.agent) state.agent = state.config.defaultAgentModel || '';
  const populate = (id, items, selected) => {
    const list = [...items]; if (selected && !list.some(item => item.key === selected)) list.push({ key: selected, label: `${selected}（不可用）`, available: false });
    fillSelect($(id), list.map(item => ({ value: item.key, label: `${item.label}${item.available === false ? '（不可用）' : ''}` })), selected);
    for (const option of $(id).options) option.disabled = list.find(item => item.key === option.value)?.available === false;
  };
  populate('model', models, state.model); populate('agentModel', agents, state.agent);
  const counts = imageCounts();
  const countOptions = counts.map(count => ({ value: String(count), label: `${count} 张` }));
  if (!counts.includes(state.imageCount)) countOptions.push({ value: String(state.imageCount), label: `${state.imageCount} 张（不可用）` });
  fillSelect($('housePlanImageCount'), countOptions, String(state.imageCount));
  for (const option of $('housePlanImageCount').options) option.disabled = !counts.includes(Number(option.value));
  $('housePlanImageCountField').hidden = counts.length === 1 && counts.includes(state.imageCount);
  const versions = state.config.promptVersions || [];
  if (state.promptVersion === null) state.promptVersion = state.config.prompt?.version ?? null;
  const versionOptions = versions.map(item => ({ value: String(item.version), label: `v${item.version} · ${item.name}` }));
  if (state.promptVersion !== null && !selectedPrompt()) versionOptions.push({ value: String(state.promptVersion), label: `v${state.promptVersion}（已下架或不可用）` });
  fillSelect($('promptVersion'), versionOptions, String(state.promptVersion ?? ''));
  for (const option of $('promptVersion').options) option.disabled = !versions.some(item => String(item.version) === option.value);
  $('promptAvailability').textContent = selectedPrompt() ? '已上架' : '不可用';
  $('promptLink').hidden = !state.config.prompt?.tableUrl;
  if (state.config.prompt?.tableUrl) $('promptLink').href = state.config.prompt.tableUrl;
}
async function loadConfig() {
  state.config = await api('/api/house-plan/config?refresh=1');
  if (state.config.workflowVersion !== '2026-11-09.house-plan.2') throw new Error('当前服务尚未加载带标注图的户型平面布局，请更新服务并刷新工作台');
  if (!state.config.promptVersionSelection) throw new Error('当前服务未加载Prompt版本选择，请重载服务');
  if (state.config.archive?.required !== true) throw new Error('当前服务尚未接入飞书生成记录，请重载工作台');
  populateSettings();
  status(state.config.available ? '上传户型图并框选主卧，即可生成' : state.config.reason); update();
}
function cancelResultReveal() {
  for (const { image } of resultCards) cancelGenerationReveal(image);
}
function layoutResultParameters(result, imageCount) {
  const { source, agent, prompt, annotations, userRequirements, actual = {}, request = {} } = result;
  const sourceFile = [source?.fileName, source?.submittedWidth > 0 && source?.submittedHeight > 0
    ? `${source.submittedWidth} × ${source.submittedHeight}` : null].filter(Boolean).join(' · ');
  const spaces = (Array.isArray(annotations) ? annotations : []).map(({ label, x, y, width, height }) => {
    const box = [x, y, width, height];
    return label && box.every(Number.isFinite) ? `${label} · ${box.join(', ')}` : label;
  }).filter(Boolean).join('\n');
  const originalSize = source?.width > 0 && source?.height > 0 ? `${source.width} × ${source.height}` : undefined;
  const requestedSize = /^\s*(\d+)\s*[x×]\s*(\d+)\s*$/i.exec(actual.requestedSize || request.size || '')?.slice(1).join(' × ');
  return [['参考图', sourceFile], ['原图尺寸', originalSize], ['空间标注（x, y, 宽, 高）', spaces], ['布局分析模型', agent?.label || agent?.id],
    ['请求尺寸', requestedSize], ['请求档位', request.resolution ?? actual.outputResolution],
    ['请求格式', (request.outputFormat ?? actual.outputFormat)?.toUpperCase()], ['请求质量', request.quality ?? actual.quality],
    ['布局提示词版本', prompt?.version != null ? `v${prompt.version}` : undefined], ['补充要求', userRequirements], ['生成张数', imageCount]];
}

function layoutResultCard({ index, status, result, error }, batch) {
  const order = index ? `第 ${index} 张` : '';
  const label = order || '布局结果';
  if (status !== 'success' || !result?.image?.url) {
    const card = $('housePlanResultError').content.firstElementChild.cloneNode(true);
    card.querySelector('[data-result-title]').textContent = `${label} · 失败`;
    card.querySelector('[data-result-reason]').textContent = error || '未返回完整图片';
    return card;
  }
  const title = [result.model?.label, order].filter(Boolean).join(' · ') || label;
  const duration = Number.isFinite(result.durationMs) ? `${(result.durationMs / 1000).toFixed(1)} 秒` : null;
  const parts = $('housePlanResultCard').content.cloneNode(true);
  const media = parts.querySelector('.result-media'), image = media.querySelector('img'), download = media.querySelector('.result-image-download');
  image.alt = index ? `第 ${index} 张户型布局图` : 'AI生成的户型平面布局图';
  image.decoding = 'async'; image.src = result.image.url;
  viewer.bind(media, image);
  download.title = index ? `下载第 ${index} 张布局图` : '下载户型布局图';
  download.setAttribute('aria-label', download.title);
  download.href = result.image.url;
  download.download = index ? `户型平面布局-${index}.png` : '户型平面布局.png';
  const controls = parts.querySelector('[data-result-archive]');
  const archive = bindGenerationSync({ api, container: controls, status: controls.querySelector('[data-result-sync-status]'),
    link: controls.querySelector('a'), retry: controls.querySelector('button') });
  const actions = controls.parentElement;
  const reuse = actions.querySelector('[data-result-reuse]');
  reuse.hidden = !resultDraft;
  reuse.addEventListener('click', action(reuseResult));
  const card = createImageResultCard($('housePlanResults').ownerDocument, { media, title, modelLabel: result.model?.label, duration, actions,
    prompt: result.compiledPrompt ?? batch.compiledPrompt, specs: resultOutputSpecs(result), measureImage: image,
    parameters: layoutResultParameters(result, batch.imageCount) });
  resultCards.push({ image, archive, receipt: result.sync, reuse });
  return card;
}
function renderResultGallery(items, batch) {
  cancelResultReveal();
  for (const { archive } of resultCards) archive.show(null);
  resultCards = [];
  showResultGallery($('housePlanResults'), items.map(item => layoutResultCard(item, batch)));
}
function showResult(result, id) {
  const items = Array.isArray(result?.items) ? result.items : [];
  if (result?.featureMode !== 'housePlanLayout' || (!result.image?.url && !items.length)) throw new Error('任务结果不完整，请检查原任务');
  resultDraft = submittedDraft?.jobId === id ? submittedDraft : null;
  submittedDraft = null;
  state.batch = result; state.jobId = id; state.view = 'result';
  renderResultGallery(items.length ? items : [{ status: 'success', result }], result);
  if (freshGenerationJob === id) {
    freshGenerationJob = null;
    for (const { image } of resultCards) revealGenerationImage(image);
  }
}
async function poll() {
  if (!state.pending || state.busy) return;
  state.busy = true; status('正在读取图片任务状态…'); update();
  try {
    for (;;) {
      const { job } = await api(`/api/house-plan/jobs/${encodeURIComponent(state.pending)}`);
      if (job.status === 'success') { showResult(job.result, state.pending); state.pending = null; remember(); return; }
      if (job.status === 'failed') { state.pending = null; submittedDraft = null; remember(); throw new Error(job.error || '生成失败，未自动重试'); }
      status(job.total > 1 && job.completed > 0 ? `已处理 ${job.completed} / ${job.total} 张` : job.message || '正在生成…');
      await new Promise(resolve => setTimeout(resolve, 1400));
    }
  } catch (error) {
    if (error.statusCode === 404) { state.pending = null; submittedDraft = null; remember(); status('原任务已过期或服务已重启，未重新提交'); }
    else if (state.pending) status('任务状态尚未确认，请点击“检查现有任务”');
    throw error;
  } finally { state.busy = false; update(); }
}
async function generate() {
  if ($('generate').disabled) return;
  const prompt = selectedPrompt();
  state.pending = freshGenerationJob = crypto.randomUUID(); state.busy = true;
  submittedDraft = { jobId: state.pending, action: 'layout', referenceImage: state.source,
    annotations: structuredClone(state.annotations), userRequirements: $('requirements').value,
    modelKey: state.model, agentModelKey: state.agent, promptVersion: prompt.version, promptSha256: prompt.sha256,
    ...(state.imageCount > 1 ? { imageCount: state.imageCount } : {}) };
  remember(); status('正在提交图片任务…'); update();
  try {
    await api('/api/house-plan/jobs', { method: 'POST', body: JSON.stringify(submittedDraft) });
  } catch (error) {
    if ([400,401,403,404,409,413,415,422,429].includes(error.statusCode)) { state.pending = null; submittedDraft = null; remember(); }
    state.busy = false;
    status(state.pending ? '提交状态未知，请检查现有任务；不会重复提交' : '请求未接受，请检查输入或刷新配置'); update(); throw error;
  }
  state.busy = false;
  await poll();
}
$('upload').addEventListener('click', () => $('sourceInput').click());
function setSource(source, bitmap) {
  if (state.bitmap !== bitmap) state.bitmap?.close();
  state.bitmap = bitmap; state.source = source;
  state.annotations = []; state.history = []; state.drag = null; state.mode = '主卧';
  state.view = !source && state.batch ? 'result' : 'source';
  cancelResultReveal();
  const preview = $('sourceThumbnail');
  preview.hidden = !source;
  $('uploadIcon').toggleAttribute('hidden', Boolean(source));
  $('sourceName').textContent = source?.name || '添加或拖入户型原图';
  const canvas = $('canvas');
  if (source) {
    preview.src = source.dataUrl;
    canvas.style.setProperty('--house-plan-aspect', bitmap.width / bitmap.height);
  } else {
    canvas.style.removeProperty('--house-plan-aspect');
    preview.removeAttribute('src'); canvas.width = canvas.height = 0;
  }
  remember();
  $('spaceType').value = '主卧'; $('spaceType').dispatchEvent(new Event('change'));
}
async function reuseResult() {
  const draft = resultDraft;
  if (!draft || state.view !== 'result' || state.busy || state.pending || state.sourceReading || !supportsDraftPrompt(draft)) return;
  const revision = ++sourceRevision;
  state.sourceReading = true; update();
  let decoded;
  try {
    const bitmap = state.source?.dataUrl === draft.referenceImage.dataUrl && state.bitmap
      ? state.bitmap : (decoded = await createImageBitmap(inlineImageBlob(draft.referenceImage.dataUrl)));
    if (sourceRevision !== revision) return;
    if (!supportsDraftPrompt(draft)) throw new Error('上次布局使用的 Prompt 版本已变更');
    state.model = draft.modelKey; state.agent = draft.agentModelKey; state.promptVersion = draft.promptVersion; state.imageCount = draft.imageCount ?? 1;
    $('requirements').value = draft.userRequirements;
    $('requirements').dispatchEvent(new Event('input', { bubbles: true }));
    populateSettings();
    for (const id of ['model', 'agentModel', 'promptVersion']) {
      $(id).dispatchEvent(new Event('change'));
    }
    setSource(draft.referenceImage, bitmap);
    decoded = null;
    state.annotations = structuredClone(draft.annotations);
  } finally {
    decoded?.close();
    if (sourceRevision === revision) { state.sourceReading = false; update(); draw(); }
  }
  $('showSource').focus({ preventScroll: true });
}
async function selectSource(file) {
  if (!file || state.busy || state.pending) return;
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) throw new Error('请上传8MB以内PNG、JPEG或WebP');
  const revision = ++sourceRevision;
  state.sourceReading = true; update();
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    if (revision !== sourceRevision) return;
    if (Math.max(bitmap.width, bitmap.height) > 4096 || bitmap.width * bitmap.height > 16777216) {
      throw new Error('图片单边不超过4096px，总像素不超过16MP');
    }
    const source = await readFileAsInput(file);
    if (revision !== sourceRevision) return;
    setSource(source, bitmap);
    bitmap = null;
    status('请在原图框选主卧');
  } catch (value) {
    if (revision === sourceRevision) throw value;
  } finally {
    bitmap?.close();
    if (revision === sourceRevision) { state.sourceReading = false; update(); }
  }
}
$('housePlanRemoveSource').addEventListener('click', () => {
  if (!state.source || state.busy || state.pending) return;
  const focused = $('housePlanRemoveSource').ownerDocument.activeElement === $('housePlanRemoveSource');
  sourceRevision += 1; state.sourceReading = false;
  $('sourceInput').value = ''; $('error').hidden = true;
  setSource(null, null);
  if (focused) $('upload').focus({ preventScroll: true });
});
$('sourceInput').addEventListener('change', action(async () => { const file = $('sourceInput').files[0]; $('sourceInput').value = ''; await selectSource(file); }));
// --- 上传与画布均接受拖入图片，复用同一准入和换图清理 ---
for (const target of [$('upload'), $('empty')]) {
  for (const type of ['dragenter','dragover']) target.addEventListener(type, event => { event.preventDefault(); $('upload').classList.add('is-dragging'); });
  target.addEventListener('dragleave', () => $('upload').classList.remove('is-dragging'));
  target.addEventListener('drop', event => { event.preventDefault(); $('upload').classList.remove('is-dragging'); action(() => selectSource(event.dataTransfer.files[0]))(); });
}
$('spaceType').addEventListener('change', () => {
  state.drag = null; const custom = $('spaceType').value === 'custom'; $('spaceName').hidden = !custom;
  state.mode = custom ? $('spaceName').value.trim() : $('spaceType').value;
  update(); draw(); if (custom) $('spaceName').focus();
});
$('spaceName').addEventListener('input', () => { state.mode = $('spaceName').value.trim(); update(); });
$('undo').addEventListener('click', () => { if (state.busy || state.pending || !state.history.length) return; state.annotations = state.history.pop(); state.drag = null; update(); draw(); });
$('clear').addEventListener('click', () => { if (state.busy || state.pending || !state.annotations.length) return; saveAnnotations(); state.annotations = []; state.drag = null; update(); draw(); });
$('requirements').addEventListener('input', update);
$('promptVersion').addEventListener('change', () => { state.promptVersion = Number($('promptVersion').value); $('promptAvailability').textContent = selectedPrompt() ? '已上架' : '不可用'; remember(); update(); });
for (const [id, key] of [['model','model'],['agentModel','agent']]) $(id).addEventListener('change', () => { state[key] = $(id).value; remember(); update(); });
$('housePlanImageCount').addEventListener('change', () => {
  const count = Number($('housePlanImageCount').value);
  if (state.busy || state.pending || !imageCounts().includes(count)) return;
  state.imageCount = count;
  $('housePlanImageCountField').hidden = imageCounts().length === 1;
  remember(); update();
});
$('showSource').addEventListener('click', () => { cancelResultReveal(); state.view = 'source'; update(); draw(); });
$('showResult').addEventListener('click', () => { state.view = 'result'; update(); });
$('generate').addEventListener('click', action(generate));
$('refresh').addEventListener('click', action(() => state.pending ? poll() : loadConfig()));
async function start() {
  let saved; try { saved = JSON.parse(sessionStorage.getItem(SESSION) || 'null'); } catch { /* 损坏草稿不恢复。 */ }
  if (saved && typeof saved === 'object') {
    if (Number.isSafeInteger(saved.promptVersion) && saved.promptVersion > 0) state.promptVersion = saved.promptVersion;
    if (typeof saved.model === 'string') state.model = saved.model;
    if (typeof saved.agent === 'string') state.agent = saved.agent;
    if (Number.isSafeInteger(saved.imageCount) && saved.imageCount >= 1 && saved.imageCount <= 4) state.imageCount = saved.imageCount;
    if (typeof saved.pending === 'string' && /^[\w-]{8,160}$/.test(saved.pending)) state.pending = saved.pending;
    if (typeof saved.jobId === 'string' && /^[\w-]{8,160}$/.test(saved.jobId)) {
      const revision = sourceRevision;
      try {
        const { job } = await api(`/api/house-plan/jobs/${encodeURIComponent(saved.jobId)}`);
        if (job.status === 'success' && revision === sourceRevision) showResult(job.result, saved.jobId);
      } catch { /* 原任务过期不创建新任务。 */ }
    }
  }
  update(); try { await loadConfig(); } catch (value) { error(value); }
  if (state.pending) await poll();
}
update(); action(start)();
