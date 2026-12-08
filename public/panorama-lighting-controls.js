/**
 * [INPUT]: 依赖 design-system/icons.svg 的共享刷新符号；依赖飞书光影库脱敏预设/版本化预览、共享光影卡片样式、DOM与可选轻量草稿存储
 * [OUTPUT]: 提供共享光影选择和光影要求分区、贴标题的刷新和忙碌状态；原光影复位、共享图卡和数量摘要、多选和清空、稳定预览、独立草稿及逐卡准入。按成片恢复光影身份和补充要求。
 * [POS]: public 的Main/Beta共用全景光影输入层，与精模光影状态和双图执行方式隔离
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createRefreshAction, setRefreshButtonBusy } from "./design-system/refresh-action.js";
import { bindTemplateDisclosure, createTemplateCard, templatePickerMarkup } from "./template-picker.js";

export function normalizePanoramaLighting(value) {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some(key => !["presetId", "version", "sha256"].includes(key))
    || !/^rec[a-zA-Z0-9]+$/.test(value.presetId || "")
    || !Number.isInteger(value.version) || value.version < 1
    || !/^[a-f0-9]{64}$/i.test(value.sha256 || "")) throw new TypeError("光影模板身份无效，请重新选择");
  return { presetId: value.presetId, version: value.version, sha256: value.sha256.toLowerCase() };
}

export function panoramaLightingValidation(selection, config = {}) {
  if (!selection) return null;
  return (config.presets || []).some(preset => preset.id === selection.presetId
    && preset.version === selection.version && preset.sha256 === selection.sha256)
    ? null : "全景光影模板已更新或下架，请刷新后重新选择";
}

export function bindPanoramaLightingControls({ root, onChange = () => {}, storage = null, storageKey = null,
  reload = null, showToast = () => {} }) {
  let config = { loading: true, presets: [] }, selections = [], capabilities = {}, expanded = false, busy = false;
  let restored = {};
  if (storage && storageKey) { try { restored = JSON.parse(storage.getItem(storageKey) || "{}");
    const values = restored.selections ?? (restored.selection ? [restored.selection] : []);
    selections = [...new Map(values.map(value => { const entry = normalizePanoramaLighting(value);
      return [entry.presetId, entry]; })).values()]; } catch { selections = []; } }
  root.setAttribute("data-panorama-lighting", "");
  root.innerHTML = `<section aria-labelledby="panoramaLightingTitle"><div class="section-heading">
    <div class="config-heading-label">
      <h2 id="panoramaLightingTitle">光影选择 <span class="optional">可选</span></h2>
      <button data-panorama-refresh class="config-refresh-button config-refresh-button--icon" type="button" aria-label="刷新全景光影库" title="刷新全景光影库">
        <svg class="refresh-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="/design-system/icons.svg#refresh"></use></svg>
      </button>
    </div>
    <div class="section-heading-actions">
      <span data-panorama-availability class="micro-status" aria-live="polite">读取中</span>
      <button data-panorama-clear class="config-refresh-button panorama-lighting-clear" type="button" hidden>清空</button>
    </div>
  </div>
    ${templatePickerMarkup("panorama", "全景光影模板", "保留原光影")}
    <p data-panorama-error class="compact-config-note error" role="status" hidden></p>
    </section>
    <section class="panorama-lighting-prompt" data-parameter-prompt aria-labelledby="panoramaLightingPromptTitle">
      <div class="section-heading"><h2 id="panoramaLightingPromptTitle">光影要求 <span class="optional">可选</span></h2></div>
      <textarea class="form-textarea" data-panorama-prompt maxlength="8000" rows="3" aria-label="全景光影要求" placeholder="例如：改成傍晚暖灯氛围，减弱窗外日光，保留空间与材质颜色。"></textarea>
    </section>`;
  const dom = root.ownerDocument || document;
  const at = name => root.querySelector(`[data-panorama-${name}]`);
  const toggle = at("toggle"), grid = at("grid"), prompt = at("prompt"), refresh = at("refresh");
  const disclosure = bindTemplateDisclosure({ toggle, grid,
    onExpandedChange(value) { expanded = value; render(); },
  });
  const originalCard = dom.createElement("button"), originalPreview = dom.createElement("span");
  originalCard.type = "button"; originalCard.className = "refined-lighting-card";
  originalCard.setAttribute("data-panorama-original", "");
  originalPreview.className = "panorama-lighting-original-preview";
  originalPreview.setAttribute("aria-hidden", "true");
  originalPreview.innerHTML = '<svg viewBox="0 0 32 32"><rect x="4" y="4" width="24" height="24" rx="3"/><circle cx="12" cy="11" r="2"/><path d="m5 23 7-8 6 6 4-4 5 6"/></svg>';
  const originalName = dom.createElement("span"), originalCheck = dom.createElement("span");
  originalName.className = "refined-lighting-card-label"; originalName.textContent = "保留原光影";
  originalCheck.className = "refined-lighting-check"; originalCheck.setAttribute("aria-hidden", "true");
  originalCard.append(originalPreview, originalName, originalCheck);
  originalCard.addEventListener("click", () => {
    if (busy) return;
    selections = []; prompt.value = ""; changed(); originalCard.focus();
  });
  let renderedPresets = null, cardViews = [];
  prompt.value = typeof restored.prompt === "string" ? restored.prompt.slice(0, 8000) : "";
  const persist = () => { if (storage && storageKey) { try {
    storage.setItem(storageKey, JSON.stringify({ selections, prompt: prompt.value }));
  } catch { /* --- 草稿不可写不阻断生成 --- */ } } };
  function changed() { persist(); render(); onChange(); }
  function validation() {
    const stale = selections.map(selection => panoramaLightingValidation(selection, config)).find(Boolean);
    return stale || (selections.length > 1 && capabilities.panoramaEnhancement?.multipleLightingSelections !== true
      ? "当前服务尚未支持多光影对比，请重新启动本机工作台后刷新页面" : null);
  }
  function render() {
    const selectedPresets = selections.map(selection => config.presets.find(entry => entry.id === selection.presetId
      && entry.version === selection.version && entry.sha256 === selection.sha256));
    const preset = selectedPresets.find(Boolean), names = selectedPresets.filter(Boolean).map(entry => entry.name);
    const error = validation();
    at("selected-name").textContent = selections.length > 1 ? `${selections.length} 种光影`
      : preset?.name || (selections.length ? "重新选择光影模板" : prompt.value.trim() ? "自定义光影" : "保留原光影");
    toggle.title = [...names, ...(selectedPresets.some(entry => !entry) ? ["含失效模板，请重新选择"] : [])].join("、");
    const preview = at("selected-preview");
    preview.hidden = !preset?.previewUrl;
    if (preset?.previewUrl) preview.src = preset.previewUrl; else preview.removeAttribute("src");
    at("availability").textContent = busy ? "刷新中" : config.loading ? "读取中" : `${config.presets.length} 个预设`;
    at("clear").hidden = !selections.length;
    at("clear").disabled = busy;
    at("error").textContent = error || (!config.loading && !config.presets.length ? config.reason || "光影库暂不可用，可填写光影要求" : "");
    at("error").hidden = !at("error").textContent;
    disclosure.render(expanded);
    toggle.disabled = busy;
    setRefreshButtonBusy(refresh, busy, { unavailable: !reload });
    const focusedIndex = [...grid.children].indexOf(dom.activeElement);
    if (renderedPresets !== config.presets) {
      renderedPresets = config.presets; cardViews = []; grid.replaceChildren(originalCard);
      for (const preset of config.presets) {
        const card = createTemplateCard(dom);
        const { button, image, name } = card;
        button.disabled = busy;
        button.title = preset.description || preset.name;
        image.src = preset.previewUrl;
        name.textContent = preset.name;
        button.addEventListener("click", () => {
          if (busy) return;
          const index = selections.findIndex(selection => selection.presetId === preset.id);
          if (index >= 0) selections.splice(index, 1);
          else selections.push(normalizePanoramaLighting({ presetId: preset.id, version: preset.version, sha256: preset.sha256 }));
          changed(); button.focus();
        });
        grid.append(button);
        cardViews.push({ ...card, preset });
      }
    }
    const originalSelected = !selections.length && !prompt.value.trim();
    originalCard.disabled = busy; originalCard.setAttribute("aria-pressed", String(originalSelected));
    originalCheck.hidden = !originalSelected;
    for (const { button, setSelected, preset } of cardViews) {
      const selected = selections.some(selection => selection.presetId === preset.id
        && selection.version === preset.version && selection.sha256 === preset.sha256);
      button.disabled = busy;
      setSelected(selected);
    }
    if (focusedIndex >= 0 && expanded) grid.children[focusedIndex]?.focus();
  }
  at("clear").addEventListener("click", () => { if (busy) return; selections = []; changed(); toggle.focus(); });
  prompt.addEventListener("input", () => { persist(); render(); onChange(); });
  const refreshLighting = createRefreshAction(async () => {
    try { const body = await reload(); config = { ...body.refinedLighting, loading: false, presets: body.refinedLighting?.presets || [] }; onChange(); }
    catch (error) { showToast(`光影库刷新失败：${error.message}`); }
  }, value => { busy = value; render(); });
  if (reload) refresh.addEventListener("click", refreshLighting);
  render();
  return {
    configure(value = {}) { config = { ...value, loading: false, presets: value.presets || [] }; render(); },
    restore(values, requirements) {
      selections = values.map(({ presetId, version, sha256 }) => normalizePanoramaLighting({ presetId, version, sha256 }));
      prompt.value = requirements;
      changed();
    },
    setCapabilities(value = {}) { capabilities = value || {}; render(); },
    getSelections() { return selections.map(selection => ({ ...selection,
      presetName: config.presets.find(preset => preset.id === selection.presetId)?.name })); },
    requestFields() { return { panoramaLighting: selections[0] ? { ...selections[0] } : null, prompt: prompt.value.trim() }; },
    requiresOriginalPrompt() { return !selections.length && !prompt.value.trim(); },
    validation,
    setVisible(visible) { root.classList.toggle("hidden", !visible); },
  };
}
