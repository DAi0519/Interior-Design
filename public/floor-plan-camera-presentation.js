/**
 * [INPUT]: 依赖机位渲染状态、原生成资格校验、逐图任务回执、共享成图卡片与画廊、图片预览和归档控制器
 * [OUTPUT]: 发布上传预览和机位读数，提供生成阻断原因及含机位、推理、实测像素、请求规格和实际送模词的逐图卡片，支持下载、归档和复用
 * [POS]: public 的平面图机位呈现桥接，共用工作台和首页输入区的生成门槛
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { CAMERA_DEFAULT_FOV, CAMERA_FOV_LIMITS, equivalentFocalLengthMm } from './floor-plan-camera-geometry.js?v=14';
import { createImageResultCard, resultOutputSpecs, showResultGallery, submittedImagePrompt } from './result-receipt.js?v=3';

export const CAMERA_COMPLEXITY_LABELS = { low: '低', medium: '中', high: '高' };

export function bindCameraInputs(get, state) {
  const updateFocalLength = () => {
    const fov = Number(get('fov').value);
    const { min, max } = CAMERA_FOV_LIMITS;
    get('focalLength').textContent = fov >= min && fov <= max
      ? `≈${equivalentFocalLengthMm(fov).toFixed(1)} mm` : '— mm';
  };
  const cameraAt = point => ({
    ...point,
    heading: state.config?.cameraDefaults?.heading ?? 0,
    fov: state.config?.cameraDefaults?.fov ?? CAMERA_DEFAULT_FOV,
  });
  return {
    updateFocalLength, cameraAt,
    cameraInputs() {
      const defaults = cameraAt({});
      get('heading').value = state.camera?.heading ?? defaults.heading;
      get('fov').value = state.camera?.fov ?? defaults.fov;
      updateFocalLength();
    },
  };
}

export function presentCameraSource(get, source) {
  const thumbnail = get('sourceThumbnail');
  if (source) thumbnail.src = source.dataUrl;
  else thumbnail.removeAttribute('src');
  thumbnail.hidden = get('removeSource').hidden = !source;
  if (source) get('uploadIcon').setAttribute('hidden', '');
  else get('uploadIcon').removeAttribute('hidden');
  get('sourceName').textContent = source?.name ?? '添加或拖入平面图';
  get('sourceHint').textContent = source ? '点击或拖入新图替换' : 'PNG / JPEG / WebP · 单张 8MB';
  get('sourceInput').setAttribute('aria-label', source ? '替换平面图' : '添加平面图');
}

export function showCameraVisibility(get, visible) {
  get('visibilityKey').hidden = !visible;
  const note = visible ? '三角内按墙线估算，请核对门窗' : '暂无法估算墙体遮挡';
  if (get('visibilityNote').textContent !== note) get('visibilityNote').textContent = note;
}

export function updateCameraPresentation(settings, state, {
  cameraValid, modeIssue, selectionIssue, directPromptMissing,
}) {
  let blocked = '';
  if (state.restoring) blocked = '正在恢复图片任务…';
  else if (state.uploading) blocked = '正在读取平面图…';
  else if (state.busy) blocked = '正在处理图片任务…';
  else if (state.pending) blocked = '任务状态待确认';
  else if (!state.source) blocked = '请上传平面图';
  else if (state.drag) blocked = '请完成当前机位调整';
  else if (state.cameraError) blocked = state.cameraError;
  else if (!cameraValid) blocked = '请在平面图上放置相机';
  else blocked = modeIssue || selectionIssue() || (directPromptMissing ? '请填写直出提示词' : '');

  const attributes = {
    'data-camera-source': state.source ? 'ready' : 'empty',
    'data-camera-canvas': state.source || state.pending || state.resultStatus ? 'ready' : 'empty',
    'data-camera-busy': String(state.busy),
    'data-camera-pending': String(Boolean(state.pending)),
    'data-camera-blocked': blocked,
  };
  for (const [name, value] of Object.entries(attributes)) {
    if (settings.getAttribute(name) !== value) settings.setAttribute(name, value);
  }
  return blocked;
}

export function hasCameraResultImage(result) {
  return Boolean(result?.image?.url && result.image.width && result.image.height);
}

function cameraResultIcon(doc, name) {
  const icon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('aria-hidden', 'true');
  const mark = doc.createElementNS('http://www.w3.org/2000/svg', 'use');
  mark.setAttribute('href', `/icons/workbench.svg?v=2#${name}`);
  icon.append(mark);
  return icon;
}

function cameraResultParameters(result, batch, prompt) {
  const { actual = {}, request = {}, source = batch.source } = result;
  const camera = result.camera || actual.camera || batch.camera;
  const agent = result.agent || batch.agent;
  const style = result.styleTemplate || batch.styleTemplate;
  const direct = (result.generationMode || batch.generationMode) === 'direct';
  const requestedSize = /^\s*(\d+)\s*[x×]\s*(\d+)\s*$/i.exec(actual.requestedSize || request.size || '')?.slice(1).join(' × ');
  const angle = value => Number.isFinite(value) ? `${Math.round(value)}°` : undefined;
  const option = value => typeof value === 'boolean' ? (value ? '开启' : '关闭') : undefined;
  const reference = actual.referenceImageRole === 'camera-annotated-plan' ? '机位图参考'
    : actual.generationMode === 'text-to-image' ? '文生图' : undefined;
  const visibility = { 'estimated-wall-occlusion': '墙体遮挡估算', 'angle-only': '镜头开角' }[actual.visibilityMode];
  const requirements = result.userRequirements ?? batch.userRequirements;
  return [
    ['平面原图', source?.fileName], ['原图尺寸', source?.width > 0 && source?.height > 0 ? `${source.width} × ${source.height}` : undefined],
    ['生成模式', direct ? '提示词直出' : agent && '空间推理'],
    ['空间推理', agent?.label], ['风格', style?.name ?? (!direct && agent?.label ? '智能默认' : undefined)],
    ['风格版本', style?.version], ['参考方式', reference],
    ['机位', Number.isFinite(camera?.x) && Number.isFinite(camera?.y) ? `${Math.round(camera.x * 100)}%, ${Math.round(camera.y * 100)}%` : undefined],
    ['朝向', angle(camera?.heading)], ['水平视野', angle(camera?.fov)],
    ['相机高度', Number.isFinite(camera?.height) ? `${camera.height} m` : undefined],
    ['等效焦距', Number.isFinite(actual.fullFrameEquivalentFocalLengthMm) ? `${actual.fullFrameEquivalentFocalLengthMm} mm` : undefined],
    ['取景深度（平面图短边）', Number.isFinite(camera?.guideDepth) ? `${Math.round(camera.guideDepth * 100)}%` : undefined],
    ['取景外框', option(camera?.showFrame)], ['按机位裁切', option(camera?.cropToView)],
    ['前景裁切', Number.isFinite(result.foregroundCrop) ? `${result.foregroundCrop}%` : undefined],
    ['可见范围', visibility], ['生图思考强度', CAMERA_COMPLEXITY_LABELS[result.requestedComplexity]],
    ['请求尺寸', requestedSize], ['请求档位', request.resolution ?? actual.outputResolution],
    ['请求格式', (request.outputFormat ?? actual.outputFormat)?.toUpperCase()], ['请求质量', request.quality ?? actual.quality],
    ['出图张数', batch.imageCount], ['提示词版本', result.prompt?.version ?? batch.prompt?.version],
    ['空间要求', requirements !== prompt ? requirements : undefined],
    ['模型理解的镜头内容', result.viewSummary ?? batch.viewSummary],
  ];
}

export function renderCameraResultCards(gallery, items, {
  batchResult = {}, bindImageViewer, createSync, canReuse, onReuse, onImageError,
}) {
  const doc = gallery.ownerDocument;
  const element = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const cards = items.map(item => {
    const { model, result, index } = item;
    const modelLabel = model?.label || result?.model?.label || result?.model?.id || null;
    const title = modelLabel || '室内效果';
    const label = index ? `${title} · 第 ${index} 张` : title;
    if (item.status !== 'success' || !hasCameraResultImage(result)) {
      const card = element('article', 'result-card');
      card.classList.add('failed');
      const copy = element('div');
      copy.append(element('strong', '', label), element('p', '', item.error || '未返回完整图片'));
      card.append(element('div', 'result-card-error', '!'), copy);
      return { card };
    }

    const media = element('div', 'result-media result-image-download-surface');
    const image = element('img', 'result-output-image');
    image.alt = `${label} 生成结果`;
    image.addEventListener('error', onImageError);
    image.src = result.image.url;
    const download = element('a', 'result-image-download');
    const safeModel = title.replace(/[\\/:*?"<>|]/g, '-');
    download.href = result.image.url;
    download.download = index ? `平面图相机-${safeModel}-${index}.png` : '平面图相机-室内效果.png';
    download.title = '下载图片';
    download.setAttribute('aria-label', `下载 ${label} 生成结果`);
    download.append(cameraResultIcon(doc, 'download'));
    media.append(image, download);
    bindImageViewer(media, image);

    const actions = element('div', 'result-card-actions');
    let reuse;
    if (canReuse(model || result.model)) {
      reuse = element('button', 'result-download-button result-reuse-button');
      reuse.type = 'button';
      reuse.title = '复用参数';
      reuse.setAttribute('aria-label', `复用参数 · ${label}`);
      reuse.append(cameraResultIcon(doc, 'reuse'));
      reuse.addEventListener('click', () => onReuse(model || result.model));
    }

    let archive;
    if (result.sync) {
      const container = element('div', 'result-card-sync');
      container.hidden = true;
      const status = element('span');
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');
      const link = element('a', 'result-record-link', '飞书记录');
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const retry = element('button', 'result-download-button', '仅重试飞书同步');
      retry.type = 'button';
      container.append(status, link, retry);
      actions.append(container);
      archive = createSync({ container, status, link, retry });
    }
    if (reuse) actions.append(reuse);
    const prompt = submittedImagePrompt(result) ?? submittedImagePrompt(batchResult);
    const duration = Number.isFinite(result.durationMs) ? `${(result.durationMs / 1000).toFixed(1)} 秒` : null;
    const specs = resultOutputSpecs(result);
    const card = createImageResultCard(doc, { media, title: label, modelLabel, duration, actions, prompt, specs, measureImage: image,
      parameters: cameraResultParameters(result, batchResult, prompt) });
    return { card, image, archive, receipt: result.sync, reuse };
  });
  showResultGallery(gallery, cards.map(({ card }) => card));
  return cards;
}
