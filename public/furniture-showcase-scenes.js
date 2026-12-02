/**
 * [INPUT]: 依赖家具场景目录、运行能力与共享多选下拉
 * [OUTPUT]: 按选择顺序提交场景，将退役户外场景映射到景观户外并校验运行能力
 * [POS]: public 的家具宣传图场景控件，主参数与首页快捷项使用同一份选择
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { bindChoiceSelect } from "./choice-select.js?v=4";
import { toggleModelSelection } from "./model-multi-select.js";
import { FURNITURE_ACTIVE_SCENES, FURNITURE_FALLBACK_SCENE, FURNITURE_SCENES,
  FURNITURE_LANDSCAPE_OUTDOOR_SCENE } from "./furniture-showcase-config.js?v=6";

const catalog = FURNITURE_ACTIVE_SCENES.map(({ id, label }) => ({ key: id, label }));
const sceneById = new Map(FURNITURE_SCENES.map(scene => [scene.id, scene]));

function reusableSceneId(id) {
  const scene = sceneById.get(id);
  if (!scene) return FURNITURE_FALLBACK_SCENE;
  if (FURNITURE_ACTIVE_SCENES.includes(scene)) return id;
  return scene.group === "outdoor" ? FURNITURE_LANDSCAPE_OUTDOOR_SCENE : "indoor_life";
}

export function bindFurnitureScenes(container, { onChange, onMessage }) {
  let comparison = false;
  let available = [FURNITURE_FALLBACK_SCENE];
  let preferred;
  const selected = () => preferred ?? [available[0]];
  const picker = bindChoiceSelect({
    container, label: "场景", placeholder: "选择场景", multiple: true, searchable: false, onMessage,
    presentOption: row => ({ label: row.label, reason: available.includes(row.key) ? "" : "不可用", selectable: true }),
    toggleSelection(keys, key, option) {
      if (!comparison && available.includes(key)) return { changed: keys.length !== 1 || keys[0] !== key, values: [key] };
      const result = toggleModelSelection(keys, key, option);
      return result.changed ? result : { ...result, message: "至少保留 1 个场景" };
    },
    onChange(keys) {
      preferred = keys;
      onMessage("");
      onChange();
    },
  });

  function render() {
    const keys = selected();
    picker.render(catalog.filter(row => available.includes(row.key) || keys.includes(row.key)), keys);
  }

  return {
    configure(config) {
      comparison = config?.supportsSceneComparison === true;
      const advertised = new Set(Array.isArray(config?.scenes) ? config.scenes.map(scene => scene?.id) : []);
      const supported = catalog.filter(row => advertised.has(row.key)).map(row => row.key);
      available = supported.length ? supported : [FURNITURE_FALLBACK_SCENE];
      render();
    },
    restore(request) {
      const legacyId = sceneById.has(request.resolvedScene) ? request.resolvedScene : request.scene;
      const ids = Array.isArray(request.scenes) && request.scenes.length ? request.scenes : [legacyId];
      preferred = [...new Set(ids.map(reusableSceneId))];
      render();
    },
    setLocked(locked) { picker.setDisabled(locked || (available.length < 2 && selected().length < 2)); },
    get count() { return selected().length; },
    issue() {
      const ids = selected();
      if (ids.length > 1 && !comparison) return "当前工作台服务需要更新才能一次测试多个场景。";
      const unavailable = ids.find(id => !available.includes(id));
      return unavailable ? `${catalog.find(row => row.key === unavailable).label}不可用，请选择其他场景。` : "";
    },
    request() {
      const ids = selected();
      return ids.length > 1 ? { scenes: ids } : { scene: ids[0] };
    },
  };
}
