/**
 * [INPUT]: 依赖共享多角度俯仰范围、包含原图数据与尺寸的上传结果
 * [OUTPUT]: cameraSphereMarkup 提供可分开挂载的镜头标题、摄像机球和镜头控件；setCameraSpherePhoto 更新球心原图及比例
 * [POS]: public 的摄影机球界面模板，由多角度及家具宣传图的图片取景共用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { MULTI_ANGLE_ELEVATION_RANGE } from "./image-multi-angle-geometry.js";

const [minElevation, maxElevation] = MULTI_ANGLE_ELEVATION_RANGE;
const icon = body => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const arrow = rotation => icon(`<path d="M12 18V6m-5 5 5-5 5 5" transform="rotate(${rotation} 12 12)"/>`);
const cameraIcon = icon('<rect x="5" y="6" width="14" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>');
const positionButtons = [
  ["315,45", "左上", 135], [`0,${maxElevation}`, "正俯视", 180], ["45,45", "右上", 225],
  ["270,0", "左侧", 90], ["0,0", "正面", null], ["90,0", "右侧", 270],
  [`315,${minElevation}`, "左下", 45], [`0,${minElevation}`, "下方", 0], [`45,${minElevation}`, "右下", 315],
].map(([pose, label, rotation]) => `
  <button type="button" data-preset="${pose}" aria-pressed="false">
    ${rotation === null ? cameraIcon : arrow(rotation)}<span>${label}</span>
  </button>`
).join("");
const frameIcon = size => {
  const offset = 12 - size / 2;
  return icon(`<path d="M7 3H3v4m14-4h4v4M3 17v4h4m14-4v4h-4"/><rect x="${offset}" y="${offset}" width="${size}" height="${size}" rx="1"/>`);
};

const STAGE = `
  <div class="cs-stage" aria-label="拖动球面改变摄影机方位，也可使用镜头设置调整">
    <div class="cs-stage-meta"><span data-pose-summary></span><span class="cs-reference-label">相对于原图</span></div>
    <canvas data-scene role="img" aria-label="立体摄影机围绕球心原图移动，镜头始终指向原图"></canvas>
    <canvas class="cs-camera-front" aria-hidden="true"></canvas>
    <button class="cs-camera-handle" type="button" aria-label="拖动摄影机，或使用方向键调整机位" hidden></button>
    <button class="cs-photo" type="button" data-photo aria-label="选择或更换原图"><span>${icon('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 3-3 6 6"/>')}<span>选择原图</span></span></button>
    <button class="cs-nudge cs-up" type="button" data-nudge="up" aria-label="提高机位">${icon('<path d="m8 14 4-4 4 4"/>')}</button>
    <button class="cs-nudge cs-down" type="button" data-nudge="down" aria-label="降低机位">${icon('<path d="m8 10 4 4 4-4"/>')}</button>
    <button class="cs-nudge cs-left" type="button" data-nudge="left" aria-label="向左旋转摄影机">${icon('<path d="m14 8-4 4 4 4"/>')}</button>
    <button class="cs-nudge cs-right" type="button" data-nudge="right" aria-label="向右旋转摄影机">${icon('<path d="m10 8 4 4-4 4"/>')}</button>
    <span class="cs-stage-label">${icon('<rect x="7" y="2" width="10" height="16" rx="5"/><path d="M12 5v3M3 18l-2 2 2 2m18-4 2 2-2 2M5 20h14"/>')}拖动旋转<span class="cs-key-hint"> · 方向键微调</span></span>
  </div>
`;

export function cameraSphereMarkup(prefix = "") {
  const id = name => prefix ? `${prefix}-${name}` : name;
  const azimuth = id("cs-azimuth");
  const elevation = id("cs-elevation");
  const framing = id("framing-label");
  return {
    stage: STAGE,
    heading: titleId => `
  <div class="section-heading">
    <h2 id="${titleId}">镜头设置</h2>
    <button type="button" class="cs-reset" data-reset title="回到正面、平视和标准景别">
      ${icon('<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/>')}<span>重置</span>
    </button>
  </div>`,
    controls: `
  <div class="cs-controls">
    <div class="cs-label">摄像机方位</div>
    <div class="cs-presets" role="group" aria-label="常用摄影机方位">${positionButtons}</div>
    <div class="cs-slider">
      <div class="cs-slider-head"><label for="${azimuth}">水平旋转</label><output for="${azimuth}" data-az-value>0°</output></div>
      <input id="${azimuth}" data-cs-azimuth type="range" min="0" max="360" step="1" value="0"/>
      <div class="cs-ticks" aria-hidden="true"><span>0°</span><span>90°</span><span>180°</span><span>270°</span><span>360°</span></div>
    </div>
    <div class="cs-slider">
      <div class="cs-slider-head"><label for="${elevation}">俯仰角度</label><output for="${elevation}" data-el-value>0°</output></div>
      <input id="${elevation}" data-cs-elevation type="range" min="${minElevation}" max="${maxElevation}" step="1" value="0"/>
      <div class="cs-ticks" aria-hidden="true"><span>${minElevation}°</span><span>0°</span><span>30°</span><span>60°</span><span>${maxElevation}°</span></div>
    </div>
    <div class="cs-framing-group">
      <div class="cs-label" id="${framing}">景别</div>
      <div class="cs-framing" role="group" aria-labelledby="${framing}">
        <button type="button" data-distance="0" aria-pressed="false" title="镜头靠近，突出局部细节">${frameIcon(13)}<span>特写</span></button>
        <button type="button" data-distance="50" aria-pressed="true" title="保持标准观看距离">${frameIcon(8)}<span>标准</span></button>
        <button type="button" data-distance="100" aria-pressed="false" title="镜头后退，展示更多环境">${frameIcon(4)}<span>远景</span></button>
      </div>
    </div>
  </div>`,
  };
}

function fitPhoto(photo, width, height) {
  const ratio = width / height;
  const known = Number.isFinite(ratio) && ratio > 0;
  photo.style.setProperty("--photo-width", known ? `${Math.min(128, 132 * ratio)}px` : "");
  photo.style.setProperty("--photo-height", known ? `${Math.min(132, 128 / ratio)}px` : "");
}

export function setCameraSpherePhoto(photo, source) {
  let image = photo.querySelector("img");
  photo.classList.toggle("has-image", Boolean(source));
  if (!source) {
    image?.remove();
    fitPhoto(photo);
    return;
  }
  if (!image) {
    image = photo.ownerDocument.createElement("img");
    image.alt = "当前原图";
    image.addEventListener("load", () => fitPhoto(photo, image.naturalWidth, image.naturalHeight));
    photo.append(image);
  }
  if (image.getAttribute("src") !== source.dataUrl) {
    fitPhoto(photo, source.width, source.height);
    image.src = source.dataUrl;
  }
}
