/**
 * [INPUT]: 依赖机位渲染状态、原生成资格校验、逐图任务回执和元数据、共享结果卡样式、图片预览和归档控制器
 * [OUTPUT]: 发布上传预览与会话状态，更新机位读数，提供共用生成阻断原因、批次共用摘要与逐图差异、逐图下载与归档操作
 * [POS]: public 的平面图机位呈现桥接，共用工作台和首页输入区的生成门槛
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { CAMERA_DEFAULT_FOV, CAMERA_FOV_LIMITS, equivalentFocalLengthMm } from './floor-plan-camera-geometry.js?v=12';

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

export function describeCameraResult(result, { direct, referenceRole }) {
  const { camera, styleTemplate, agent, durationMs } = result;
  const focalLength = result.actual?.fullFrameEquivalentFocalLengthMm;
  const visibility = result.actual?.visibilityMode;
  let referenceLabel, styleLabel;
  if (result.actual?.generationMode === 'text-to-image') referenceLabel = '文生图';
  else if (result.actual?.generationMode === 'image-to-image' && result.actual.referenceImageRole === referenceRole) referenceLabel = '机位图参考';
  if (styleTemplate?.name) styleLabel = `${styleTemplate.name} · v${styleTemplate.version}`;
  else if (!direct && agent?.label) styleLabel = '智能默认';
  const complexity = CAMERA_COMPLEXITY_LABELS[result.requestedComplexity];
  return { summary: [
    ['图像规格', `${result.image.width} × ${result.image.height} · PNG`],
    direct ? ['生成模式', '提示词直出'] : ['空间推理', agent?.label],
    ['风格', styleLabel],
  ], duration: Number.isFinite(durationMs) ? `${(durationMs / 1000).toFixed(1)} 秒` : null, details: [
    ['平面原图', result.source?.fileName || '平面图'], ['参考方式', referenceLabel],
    ['机位', camera ? `${Math.round(camera.x * 100)}%, ${Math.round(camera.y * 100)}%` : '已生成机位'],
    ['朝向', camera && `${Math.round(camera.heading)}°`], ['水平视野', camera && `${camera.fov}°`],
    ['等效焦距', Number.isFinite(focalLength) && focalLength > 0 ? `${focalLength} mm` : null],
    ['生图思考强度', complexity && `${complexity}（已请求）`],
    ['前景裁切', Number.isFinite(result.foregroundCrop) ? `${result.foregroundCrop}%` : null],
    ['可见范围', visibility === 'estimated-wall-occlusion' ? '墙体遮挡估算' : visibility === 'angle-only' ? '镜头开角' : null],
  ] };
}

function cameraResultIcon(doc, name) {
  const icon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('aria-hidden', 'true');
  const mark = doc.createElementNS('http://www.w3.org/2000/svg', 'use');
  mark.setAttribute('href', `/icons/workbench.svg?v=2#${name}`);
  icon.append(mark);
  return icon;
}

function sharedCameraFields(fieldLists) {
  const [first = [], ...others] = fieldLists;
  return first.filter(([label, value]) => value && others.every(fields =>
    fields.some(([otherLabel, otherValue]) => otherLabel === label && otherValue === value)));
}

export function renderCameraResultCards(gallery, items, {
  batchSummary, batchDetails, batchDetailsContent, describe, bindImageViewer, createSync, canReuse, onReuse, onImageError,
}) {
  const doc = gallery.ownerDocument;
  const element = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  function renderFields(fields, list = element('dl', 'plan-camera-result-fields')) {
    const nodes = [];
    for (const [label, value] of fields) {
      if (!value) continue;
      const item = element('div');
      item.append(element('dt', '', label), element('dd', '', value));
      nodes.push(item);
    }
    list.replaceChildren(...nodes);
    return list;
  }

  const multiple = items.length > 1;
  const descriptions = items.map(({ status, result }) =>
    status === 'success' && hasCameraResultImage(result) ? describe(result) : null);
  const successful = descriptions.filter(Boolean);
  const sharedSummary = multiple ? sharedCameraFields(successful.map(({ summary }) => summary)) : [];
  const sharedDetails = multiple ? sharedCameraFields(successful.map(({ details }) => details)) : [];
  const sharedLabels = new Set([...sharedSummary, ...sharedDetails].map(([label]) => label));
  const detailSections = sharedDetails.length ? [renderFields(sharedDetails)] : [];

  const cards = items.map((item, position) => {
    const { model, result, index } = item;
    const modelLabel = model?.label || result?.model?.label || '室内效果';
    const label = index ? `${modelLabel} · 第 ${index} 张` : modelLabel;
    const card = element('article', 'result-card');
    const title = element('strong', '', label);
    const description = descriptions[position];
    if (!description) {
      card.classList.add('failed');
      const copy = element('div');
      copy.append(title, element('p', '', item.error || '未返回完整图片'));
      card.append(element('div', 'result-card-error', '!'), copy);
      return { card };
    }

    const media = element('div', 'result-media result-image-download-surface');
    const image = element('img', 'result-output-image');
    image.alt = `${label} 生成结果`;
    image.addEventListener('error', onImageError);
    image.src = result.image.url;
    const download = element('a', 'result-image-download');
    const safeModel = modelLabel.replace(/[\\/:*?"<>|]/g, '-');
    download.href = result.image.url;
    download.download = index ? `平面图相机-${safeModel}-${index}.png` : '平面图相机-室内效果.png';
    download.title = '下载图片';
    download.setAttribute('aria-label', `下载 ${label} 生成结果`);
    download.append(cameraResultIcon(doc, 'download'));
    media.append(image, download);
    bindImageViewer(media, image);

    const footer = element('footer', 'result-card-info plan-camera-result-info');
    const heading = element('header', 'plan-camera-result-heading');
    const actions = element('div', 'result-card-actions plan-camera-result-actions');
    const { summary, details, duration } = description;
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
      const container = element('div', 'plan-camera-result-sync');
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
    if (multiple) {
      const caption = element('div', 'plan-camera-result-caption');
      caption.append(title);
      if (duration) caption.append(element('span', 'plan-camera-result-duration', duration));
      heading.append(caption, actions);
      footer.append(heading);

      const differences = [...summary, ...details].filter(([name, value]) => value && !sharedLabels.has(name));
      if (differences.length || reuse) {
        const section = element('div', 'plan-camera-result-image-details');
        const header = element('header', 'plan-camera-result-heading');
        header.append(element('strong', '', label));
        if (reuse) {
          const detailActions = element('div', 'result-card-actions plan-camera-result-actions');
          detailActions.append(reuse);
          header.append(detailActions);
        }
        section.append(header);
        if (differences.length) section.append(renderFields(differences));
        detailSections.push(section);
      }
    } else {
      if (reuse) actions.append(reuse);
      heading.append(title, actions);
      const disclosure = element('details', 'result-card-details plan-camera-result-details');
      disclosure.append(element('summary', '', '生成详情'), renderFields(details));
      footer.append(heading, renderFields([...summary, ['耗时', duration]]), disclosure);
    }
    card.append(media, footer);
    return { card, image, archive, receipt: result.sync, reuse };
  });
  gallery.replaceChildren(...cards.map(({ card }) => card));
  gallery.classList.toggle('multiple', multiple);
  renderFields(sharedSummary, batchSummary);
  batchSummary.hidden = !sharedSummary.length;
  batchDetailsContent.replaceChildren(...detailSections);
  batchDetails.hidden = !detailSections.length;
  batchDetails.open = false;
  return cards;
}
