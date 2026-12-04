/**
 * [INPUT]: 依赖飞书公开场景卡片、运行能力、历史场景目录及共享折叠图卡和多选下拉
 * [OUTPUT]: 渲染带当前选择摘要的可展开场景卡片，按选中顺序提交并复用历史参数
 * [POS]: public 的家具宣传图场景控件，主参数与首页快捷项使用同一份选择
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { bindChoiceSelect } from "./choice-select.js?v=6";
import { toggleModelSelection } from "./model-multi-select.js";
import { bindTemplateDisclosure, createTemplateCard, templatePickerMarkup } from "./template-picker.js";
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
  const templatePicker = doc.createElement("div");
  templatePicker.className = "furniture-scene-picker";
  templatePicker.innerHTML = templatePickerMarkup("scene", "场景模板", "选择场景模板");
  templatePicker.hidden = true;
  container.append(legacy, templatePicker);
  const toggle = templatePicker.querySelector("[data-scene-toggle]");
  const grid = templatePicker.querySelector("[data-scene-grid]");
  const selectedName = templatePicker.querySelector("[data-scene-selected-name]");
  const selectedPreview = templatePicker.querySelector("[data-scene-selected-preview]");
  selectedPreview.addEventListener("error", () => selectedPreview.classList.add("is-unavailable"));
  grid.id = `${container.id}-templates`;
  toggle.setAttribute("aria-controls", grid.id);
  let expanded = false;
  const disclosure = bindTemplateDisclosure({ toggle, grid, onExpandedChange(value) { expanded = value; render(); } });
  const cards = new Map();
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
    if (!comparison) {
      expanded = false;
      update([id]);
      toggle.focus({ preventScroll: true });
    } else if (keys.length === 1 && keys[0] === id) {
      if (selected().length > 1) update(keys);
      else onMessage("至少保留 1 个场景");
    } else update(keys.includes(id) ? keys.filter(key => key !== id) : [...keys, id]);
    render();
  }

  function coverUrl(template) {
    return template?.previewUrl?.startsWith("/api/furniture-showcase/scene-cover/") ? template.previewUrl : "";
  }

  function fillCards() {
    cards.clear();
    grid.replaceChildren();
    for (const template of templates ?? []) {
      const { id, label } = template;
      const card = createTemplateCard(doc);
      card.name.textContent = label;
      card.button.dataset.scene = id;
      card.button.addEventListener("click", () => selectCard(id));
      const url = coverUrl(template);
      if (url) card.image.src = url;
      else card.image.classList.add("is-unavailable");
      card.image.addEventListener("error", () => card.image.classList.add("is-unavailable"), { once: true });
      cards.set(id, card);
      grid.append(card.button);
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
      disclosure.render(expanded);
      toggle.disabled = locked || !templates.length;
      const entries = keys.map(id => templates.find(item => item.id === id));
      const active = keys.length === 1 ? entries[0] : null;
      selectedName.textContent = keys.length > 1 ? `已选 ${keys.length} 个场景`
        : active?.label ?? (keys.length ? "重新选择场景模板" : "选择场景模板");
      toggle.title = entries.map(item => item?.label ?? "已下架场景").join("、");
      const url = coverUrl(active);
      selectedPreview.hidden = !url;
      if (url && selectedPreview.getAttribute("src") !== url) {
        selectedPreview.classList.remove("is-unavailable");
        selectedPreview.src = url;
      } else if (!url) selectedPreview.removeAttribute("src");
      for (const [id, card] of cards) {
        card.setSelected(keys.includes(id));
        card.button.disabled = locked;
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
      templatePicker.hidden = !templates || !templates.length;
      if (templatePicker.hidden) expanded = false;
      fillCards();
      render();
    },
    restore(request) {
      const legacyId = sceneById.has(request.resolvedScene) ? request.resolvedScene : request.scene;
      const scene = templates ? request.resolvedScene ?? request.scene : legacyId;
      const ids = Array.isArray(request.scenes) && request.scenes.length ? request.scenes : [scene];
      preferred = [...new Set(ids.map(restoreSceneId).filter(Boolean))];
      expanded = false;
      render();
    },
    setLocked(value) {
      locked = value;
      picker.setDisabled(locked || (available.length < 2 && selected().length < 2));
      toggle.disabled = locked || !templates?.length;
      for (const card of cards.values()) card.button.disabled = locked;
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
