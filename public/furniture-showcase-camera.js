/**
 * [INPUT]: 依赖家具机位目录、共享摄影机球及工作区的原图、表单和上传入口
 * [OUTPUT]: 提供照片相对机位、GLB 预设与自定义机位的读写，以及照片取景界面
 * [POS]: public 的家具宣传图相机适配层，照片与 GLB 共用任务参数入口
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { bindCameraSphere, cameraSpherePoseLabel } from "./camera-sphere.js";
import { cameraSphereMarkup, setCameraSpherePhoto } from "./camera-sphere-controls.js";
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

export function bindFurnitureShowcaseCamera({ view, height, front, controls, viewport, input, onPhotoChange }) {
  const markup = cameraSphereMarkup("furniture");
  controls.innerHTML = markup.heading("furniturePhotoCameraTitle") + markup.controls;
  viewport.innerHTML = markup.stage;
  const stage = viewport.querySelector(".cs-stage");
  const photo = stage.querySelector("[data-photo]");
  const sphere = bindCameraSphere(controls, { stage, storageKey: null, light: true, onChange: onPhotoChange });
  photo.addEventListener("click", () => input.click());
  fillSelect(height, toOptions(FURNITURE_VIEW_HEIGHTS), DEFAULT_FURNITURE_HEIGHT);

  function selectModelView(asset, selected) {
    const options = toOptions(FURNITURE_VIEW_ANGLES.filter(({ id }) => id !== "source"));
    if (asset?.freeView) options.push({ value: FURNITURE_CUSTOM_VIEW, label: CUSTOM_VIEW_LABEL });
    fillSelect(view, options, selected);
  }

  function restore(asset, values) {
    const model = asset?.kind === "model";
    sphere.setValue(model ? null : values?.cameraPose);
    setCameraSpherePhoto(photo, model ? null : asset?.image);
    if (model) {
      asset.freeView = values?.freeView;
      selectModelView(asset, values?.view || DEFAULT_FURNITURE_VIEW);
    }
    height.value = values?.viewHeight || DEFAULT_FURNITURE_HEIGHT;
    front.value = String(values?.front ?? 0);
    for (const select of [height, front]) select.dispatchEvent(new Event("change"));
  }

  function value(asset) {
    if (asset?.kind === "model") {
      const modelView = view.value;
      const frontOffset = Number(front.value);
      return modelView === FURNITURE_CUSTOM_VIEW
        ? { view: modelView, viewHeight: null, front: frontOffset, freeView: asset.freeView }
        : { view: modelView, viewHeight: height.value, front: frontOffset };
    }
    const pose = sphere.value();
    return { view: "source", viewHeight: null, ...(!isOriginalPose(pose) ? { cameraPose: pose } : {}) };
  }

  return { value, restore, selectModelView };
}
