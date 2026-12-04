/**
 * [INPUT]: 依赖飞书公开场景卡片、运行能力、历史场景目录及共享多选下拉
 * [OUTPUT]: 渲染带名称和封面的可多选场景模板，按选中顺序提交并复用历史参数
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
  const doc = container.ownerDocument;
  const legacy = doc.createElement("div");
  const cards = doc.createElement("div");
  cards.className = "furniture-scene-cards";
  cards.setAttribute("role", "group");
  cards.setAttribute("aria-label", "场景模板");
  cards.hidden = true;
  container.append(legacy, cards);
  const buttons = new Map();
  let templates = null;
  let sceneReason = "";
  let locked = false;
  let defaultScene = FURNITURE_FALLBACK_SCENE;
  let comparison = false;
  let available = [FURNITURE_FALLBACK_SCENE];
  let preferred;
  const selected = () => preferred ?? (defaultScene ? [defaultScene] : []);
  function update(keys) {
    preferred = keys;
    onMessage("");
    onChange();
  }

  const picker = bindChoiceSelect({
    container: legacy, label: "场景", placeholder: "选择场景", multiple: true, searchable: false, onMessage,
    presentOption: row => ({ label: row.label, reason: available.includes(row.key) ? "" : "不可用", selectable: true }),
    toggleSelection(keys, key, option) {
      if (!comparison && available.includes(key)) return { changed: keys.length !== 1 || keys[0] !== key, values: [key] };
      const result = toggleModelSelection(keys, key, option);
      return result.changed ? result : { ...result, message: "至少保留 1 个场景" };
    },
    onChange: update,
  });

  function selectCard(id) {
    const keys = selected().filter(key => available.includes(key));
    if (!comparison) update([id]);
    else if (keys.length === 1 && keys[0] === id) {
      if (selected().length > 1) update(keys);
      else onMessage("至少保留 1 个场景");
    } else update(keys.includes(id) ? keys.filter(key => key !== id) : [...keys, id]);
    render();
  }

  function fillCards() {
    buttons.clear();
    cards.replaceChildren();
    for (const { id, label, previewUrl } of templates ?? []) {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "furniture-scene-card";
      button.dataset.scene = id;
      button.addEventListener("click", () => selectCard(id));
      const preview = doc.createElement("span");
      preview.className = "furniture-scene-preview";
      if (previewUrl?.startsWith("/api/furniture-showcase/scene-cover/")) {
        const image = doc.createElement("img");
        image.alt = "";
        image.src = previewUrl;
        image.addEventListener("error", () => image.remove(), { once: true });
        preview.append(image);
      }
      const title = doc.createElement("span");
      title.className = "furniture-scene-title";
      title.textContent = label;
      button.append(preview, title);
      buttons.set(id, button);
      cards.append(button);
    }
  }

  function restoreSceneId(id) {
    if (!templates) return reusableSceneId(id);
    if (!id || id === "auto") return defaultScene;
    if (available.includes(id)) return id;
    const oldScene = sceneById.get(id);
    if (!oldScene || FURNITURE_ACTIVE_SCENES.includes(oldScene) && id !== "indoor_life") return id;
    if (oldScene.group === "outdoor") return FURNITURE_LANDSCAPE_OUTDOOR_SCENE;
    return id === "study_corner" ? "reading_corner" : "cream_interior";
  }

  function render() {
    const keys = selected();
    if (templates) {
      for (const [id, button] of buttons) {
        button.setAttribute("aria-pressed", String(keys.includes(id)));
        button.disabled = locked;
      }
      return;
    }
    picker.render(catalog.filter(row => available.includes(row.key) || keys.includes(row.key)), keys);
  }

  return {
    configure(config) {
      comparison = config?.supportsSceneComparison === true;
      const rows = Array.isArray(config?.scenes) ? config.scenes : [];
      const advertised = new Set(rows.map(scene => scene?.id));
      const supported = catalog.filter(row => advertised.has(row.key)).map(row => row.key);
      templates = config?.sceneTemplatesEnabled === true ? rows : null;
      available = templates ? [...advertised] : supported.length ? supported : [FURNITURE_FALLBACK_SCENE];
      defaultScene = available.includes(config?.defaultScene) ? config.defaultScene : available[0];
      sceneReason = config?.sceneReason ?? "";
      if (templates && preferred) preferred = [...new Set(preferred.map(restoreSceneId).filter(Boolean))];
      legacy.hidden = Boolean(templates);
      cards.hidden = !templates || !templates.length;
      fillCards();
      render();
    },
    restore(request) {
      const legacyId = sceneById.has(request.resolvedScene) ? request.resolvedScene : request.scene;
      const scene = templates ? request.resolvedScene ?? request.scene : legacyId;
      const ids = Array.isArray(request.scenes) && request.scenes.length ? request.scenes : [scene];
      preferred = [...new Set(ids.map(restoreSceneId).filter(Boolean))];
      render();
    },
    setLocked(value) {
      locked = value;
      picker.setDisabled(locked || (available.length < 2 && selected().length < 2));
      for (const button of buttons.values()) button.disabled = locked;
    },
    get count() { return selected().length; },
    issue() {
      const ids = selected();
      if (sceneReason) return sceneReason;
      if (!ids.length) return "请至少选择 1 个场景模板。";
      if (ids.length > 1 && !comparison) return "当前工作台服务需要更新才能一次测试多个场景。";
      const unavailable = ids.find(id => !available.includes(id));
      return unavailable ? "选中的场景已下架或不可用，请重新选择场景。" : "";
    },
    request() {
      const ids = selected();
      return ids.length > 1 ? { scenes: ids } : { scene: ids[0] };
    },
  };
}
