/**
 * [INPUT]: 依赖家具宣传图公开配置、共享场景模板、Beta 样本 ID、出图模型和表单
 * [OUTPUT]: 管理整批场景、导演及共同出图规格，按样本与场景及模型展开一组一张的任务
 * [POS]: public 的 Beta 家具宣传图配置控制器，只通过样本 ID 引用照片
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { bindFurnitureScenes } from "./furniture-showcase-scenes.js?v=7";
import { createBetaRunId } from "./beta-run-id.js?v=3";

const DEFAULT_RATIO = "1:1";
const DEFAULT_RESOLUTION = "2K";
const REQUIREMENTS_LIMIT = 1000;
const validKey = value => typeof value === "string" && value.length > 0 && value.length <= 200;

export function normalizeBetaFurnitureShowcaseState(input) {
  const ids = Array.isArray(input?.sceneIds) ? input.sceneIds : [];
  return {
    sceneIds: [...new Set(ids.filter(validKey))],
    directorModelKey: validKey(input?.directorModelKey) ? input.directorModelKey : "",
  };
}

export function createBetaFurnitureShowcaseConfiguration({ api, elements, fillSelect, onChange, onMessage, onRefresh }) {
  const { betaFurnitureFields: fields, betaFurnitureScenes: sceneContainer, betaFurnitureDirector: director,
    betaFurnitureRefresh: refreshButton, commonPromptInput, ratioSelect, resolutionSelect, qualityField } = elements;
  let config;
  let settings = normalizeBetaFurnitureShowcaseState();
  let loading = false;
  let problem = "";
  let revision = 0;
  const scenes = bindFurnitureScenes(sceneContainer, { onMessage, onChange() {
    settings.sceneIds = selectedScenes();
    onChange();
  } });
  const models = () => config?.models ?? [];
  const directorModels = () => config?.directorModels ?? [];
  const modelFor = key => models().find(model => model.key === key);
  function selectedScenes() {
    const { scene, scenes: ids } = scenes.request();
    return ids ?? (scene ? [scene] : []);
  }

  function renderDirector() {
    const available = directorModels().filter(model => model.available);
    const defaultKey = available.some(model => model.key === config?.defaultDirectorModelKey)
      ? config.defaultDirectorModelKey : available[0]?.key;
    fillSelect(director, available.map(({ key, label }) => ({ value: key, label })), settings.directorModelKey || defaultKey);
    director.disabled = loading || !available.length;
  }

  function applyDraft() {
    if (config) scenes.restore(settings.sceneIds.length ? { scenes: settings.sceneIds } : { scene: config.defaultScene });
    renderDirector();
  }

  async function refresh() {
    const current = ++revision;
    loading = true;
    refreshButton.disabled = true;
    refreshButton.setAttribute("aria-busy", "true");
    scenes.setLocked(true);
    renderDirector();
    try {
      const result = await api("/api/furniture-showcase/config");
      if (current !== revision) return;
      config = result;
      problem = "";
      scenes.configure(config);
      applyDraft();
    } catch (error) {
      if (current !== revision) return;
      config = null;
      problem = `家具宣传图配置读取失败。 ${error.message}`;
    } finally {
      if (current === revision) {
        loading = false;
        refreshButton.disabled = false;
        refreshButton.setAttribute("aria-busy", "false");
        scenes.setLocked(!config);
        renderDirector();
      }
    }
  }

  refreshButton.addEventListener("click", async () => { await refresh(); onRefresh(); });
  director.addEventListener("change", () => { settings.directorModelKey = director.value; onChange(); });

  function renderOutput(selectedModels) {
    const choices = selectedModels.map(model => modelFor(model.key)).filter(Boolean);
    const tiers = config?.resolutions ?? [DEFAULT_RESOLUTION];
    const supports = (ratio, resolution) => choices.every(model => {
      const ratios = model.ratiosByResolution?.[resolution] ?? (resolution === DEFAULT_RESOLUTION ? model.ratios : []);
      return ratios?.includes(ratio);
    });
    const ratios = choices.length ? (config?.ratios ?? []).filter(ratio => tiers.some(resolution => supports(ratio, resolution))) : [];
    const ratio = ratios.includes(ratioSelect.value) ? ratioSelect.value : ratios.includes(DEFAULT_RATIO) ? DEFAULT_RATIO : ratios[0];
    const resolutions = ratio ? tiers.filter(resolution => supports(ratio, resolution)) : [];
    const preferredResolution = resolutionSelect.value || config?.defaultResolution || DEFAULT_RESOLUTION;
    fillSelect(ratioSelect, ratios.map(value => ({ value, label: value })), ratio);
    fillSelect(resolutionSelect, resolutions.map(value => ({ value, label: value })),
      resolutions.includes(preferredResolution) ? preferredResolution : resolutions.includes(DEFAULT_RESOLUTION) ? DEFAULT_RESOLUTION : resolutions[0]);
    ratioSelect.disabled = !ratios.length;
    qualityField.classList.add("hidden");
  }

  function reason(selectedModels) {
    if (loading) return "正在读取家具宣传图配置";
    if (!config?.available) return problem || config?.reason || "家具宣传图配置不可用，请刷新";
    const sceneIssue = scenes.issue();
    if (sceneIssue) return sceneIssue;
    if (!config.directorAvailable || !director.value) return config.directorReason || "请选择可用的推理模型";
    if (selectedModels.length && (!ratioSelect.value || !resolutionSelect.value)) return "所选模型没有共同出图规格";
    if (commonPromptInput.value.trim().length > REQUIREMENTS_LIMIT) return `补充要求最多 ${REQUIREMENTS_LIMIT} 字`;
    return "";
  }

  return {
    refresh,
    configured: () => config?.available === true,
    candidate: model => modelFor(model.key)?.available === true,
    defaultModelKey: () => config?.defaultModelByResolution?.[DEFAULT_RESOLUTION]?.[DEFAULT_RATIO] ?? config?.defaultModelKey,
    sceneCount: () => config ? selectedScenes().length : 0,
    renderOutput,
    reason,
    setVisible(visible) {
      fields.hidden = !visible;
      if (visible) commonPromptInput.maxLength = REQUIREMENTS_LIMIT;
    },
    restore(draft) { settings = normalizeBetaFurnitureShowcaseState(draft); applyDraft(); },
    snapshot: () => ({ sceneIds: config ? selectedScenes() : settings.sceneIds,
      directorModelKey: director.value || settings.directorModelKey }),
    buildItems(cases, selectedModels, startedAt) {
      const requirements = commonPromptInput.value.trim();
      const ratio = ratioSelect.value, resolution = resolutionSelect.value;
      let sequence = 0;
      return cases.flatMap(sample => selectedScenes().flatMap(scene => selectedModels.map(model => {
        const sceneLabel = config.scenes.find(item => item.id === scene)?.label ?? scene;
        return { attempt: 1, caseId: sample.caseId, sampleId: sample.caseId,
          input: { featureMode: "furnitureShowcase", scene, modelKey: model.key, ratio, resolution,
            directorModelKey: director.value, ...(requirements ? { requirements } : {}) },
          label: `${sample.label} · ${sceneLabel} · ${model.label}`, modelLabel: model.label,
          runId: createBetaRunId({ modelKey: model.key, sequence: ++sequence, startedAt }) };
      })));
    },
  };
}
