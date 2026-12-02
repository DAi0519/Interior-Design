/**
 * [INPUT]: 依赖家具机位目录、GLB 取景表单和共享历史机位摘要
 * [OUTPUT]: 提供 GLB 预设与自定义机位读写，并格式化历史照片相对机位
 * [POS]: public 的家具宣传图 GLB 取景适配层，由控制器和成片回执共用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { cameraSpherePoseLabel } from "./camera-sphere.js";
import { fillSelect } from "./workbench-utils.js";
import { FURNITURE_CUSTOM_VIEW, FURNITURE_VIEW_ANGLES, FURNITURE_VIEW_HEIGHTS } from "./furniture-showcase-config.js";

export const DEFAULT_FURNITURE_VIEW = "front_left_45";
export const DEFAULT_FURNITURE_HEIGHT = "eye_level";
const CUSTOM_VIEW_LABEL = "自定义视角";
const toOptions = rows => rows.map(({ id, label }) => ({ value: id, label }));
const isOriginalPose = ({ azimuth, elevation, distance }) => azimuth % 360 === 0 && elevation === 0 && distance === 50;

export function furnitureCameraLabel(view, height) {
  if (view === "source") return "原图视角";
  if (view === FURNITURE_CUSTOM_VIEW) return CUSTOM_VIEW_LABEL;
  return [FURNITURE_VIEW_ANGLES.find(row => row.id === view)?.label,
    FURNITURE_VIEW_HEIGHTS.find(row => row.id === height)?.label].filter(Boolean).join(" · ");
}

export function furniturePhotoTargetLabel(pose) {
  return pose && !isOriginalPose(pose) ? `目标机位 · ${cameraSpherePoseLabel(pose)}` : "";
}

export function bindFurnitureShowcaseCamera({ view, height, front }) {
  fillSelect(height, toOptions(FURNITURE_VIEW_HEIGHTS), DEFAULT_FURNITURE_HEIGHT);

  function selectModelView(asset, selected) {
    const options = toOptions(FURNITURE_VIEW_ANGLES.filter(({ id }) => id !== "source"));
    if (asset?.freeView) options.push({ value: FURNITURE_CUSTOM_VIEW, label: CUSTOM_VIEW_LABEL });
    fillSelect(view, options, selected);
  }

  function restore(asset, values) {
    if (asset?.kind !== "model") return;
    asset.freeView = values?.freeView;
    selectModelView(asset, values?.view || DEFAULT_FURNITURE_VIEW);
    height.value = values?.viewHeight || DEFAULT_FURNITURE_HEIGHT;
    front.value = String(values?.front ?? 0);
    for (const select of [height, front]) select.dispatchEvent(new Event("change"));
  }

  function value(asset) {
    if (asset?.kind !== "model") return {};
    const modelView = view.value;
    const frontOffset = Number(front.value);
    return modelView === FURNITURE_CUSTOM_VIEW
      ? { view: modelView, viewHeight: null, front: frontOffset, freeView: asset.freeView }
      : { view: modelView, viewHeight: height.value, front: frontOffset };
  }

  return { value, restore, selectModelView };
}
