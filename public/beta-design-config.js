/**
 * [INPUT]: 依赖白模风格控制器的明确平台/参考图选择纯规则、旧房独立Agent目录、Beta DOM/状态、下拉渲染与已恢复表单状态
 * [OUTPUT]: 对外提供白模/空房/旧房/风格转换配置，空房明确选择平台风格或上传参考图并冻结各自 Agent 版本，隔离其他任务选择与异步回调
 * [POS]: public 的 Beta 设计配置组合层，从 beta-app 分离设计方式、版本、共享参考图和请求投影
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { normalizeStyleTransferSelection, styleTransferRenderModeOptions } from "./white-model-render-mode.js";

const EMPTY_ROOM_STYLE_REQUIRED = "请选择平台风格，或上传风格参考图";
const isPlatformStyle = (style) => style.published && style.validDna;
const emptyRoomReferenceAvailable = (config) => config?.available === true && Number.isInteger(config.version) && config.version > 0;

export function betaStyleTransferSettings({ config = {}, renderMode, promptAgentModelKey,
  promptAgentVersion, reference, styleCode }) {
  if (renderMode === "style-reference" && !reference) throw new Error("请上传风格参考图，或选择平台风格");
  const choice = normalizeStyleTransferSelection({ mode: renderMode, styleCode }, config.styles || [], {
    reference: config.styleTransfer?.reference, referenceCount: reference ? 1 : 0,
  });
  if (!choice.available) throw new Error(choice.reason || "风格转换参考图 Agent 不可用");
  if (choice.mode === "style-reference" && (!Number.isInteger(choice.agentVersion) || choice.agentVersion < 1)) {
    throw new Error("风格转换参考图 Agent 版本不可用");
  }
  const version = Number(promptAgentVersion);
  if (choice.mode === "style-dna"
    && !config.styleTransfer?.promptAgent?.versions?.some((entry) => entry.version === version)) {
    throw new Error("风格转换融合 Agent 版本不可用");
  }
  return {
    renderMode: choice.mode, promptAgentModelKey,
    styleCode: choice.styleCode || undefined,
    styleReferenceImages: choice.mode === "style-reference" ? [reference] : [],
    ...(choice.mode === "style-reference"
      ? { styleTransferReferenceVersion: choice.agentVersion }
      : { styleTransferPromptAgentVersion: version }),
  };
}

export function createBetaDesignConfiguration({ elements, fillSelect, getState, restoredPageState }) {
  const restored = restoredPageState.controls || {};
  const separateDesign = ["styleTransfer", "roomRenovation", "emptyRoom"].includes(restoredPageState.featureMode);
  const restoredEmptyRoom = restoredPageState.featureMode === "emptyRoom" ? restored : {};
  const transferControls = {
    renderMode: restored.styleTransferRenderMode || (restoredPageState.featureMode === "styleTransfer" ? restored.renderMode : ""),
    styleCode: restored.styleTransferStyleCode || (restoredPageState.featureMode === "styleTransfer" ? restored.styleCode : ""),
    promptAgentVersion: restored.styleTransferPromptAgentVersion || "",
  };
  const selections = new Map([[true, transferControls], [false, {
    renderMode: separateDesign ? "smart-default" : restored.renderMode || "smart-default",
    styleCode: separateDesign ? "" : restored.styleCode,
    promptAgentVersion: separateDesign ? "" : restored.promptAgentVersion,
  }], ["renovation", {
    renderMode: restored.roomRenovationRenderMode || "smart-default",
    styleCode: restored.roomRenovationStyleCode || "",
    promptAgentVersion: restored.roomRenovationPromptAgentVersion || "",
  }], ["emptyRoom", {
    styleCode: ["style-dna", "style-reference"].includes(restoredEmptyRoom.renderMode) ? restoredEmptyRoom.styleCode : "",
    promptAgentVersion: restoredEmptyRoom.promptAgentVersion,
  }]]);
  let active = null;

  function readSelection() {
    return { renderMode: elements.renderModeSelect.value, styleCode: elements.styleSelect.value,
      promptAgentVersion: elements.promptAgentVersionSelect.value };
  }

  function renderEmptyRoom(config, values, reference) {
    const promptConfig = config.emptyRoom?.promptAgent;
    const referenceConfig = config.emptyRoom?.smartDefault;
    fillSelect(elements.styleSelect, [{ label: "请选择平台风格", value: "" },
      ...(config.styles || []).filter(isPlatformStyle).map((style) => ({ label: `${style.label || style.name} · v${style.version}`, value: style.code }))], values.styleCode);
    const styleCode = elements.styleSelect.value;
    fillSelect(elements.renderModeSelect, [
      { label: "请选择风格来源", value: "" }, { label: "平台风格", value: "style-dna" }, { label: "参考图风格", value: "style-reference" },
    ], reference ? "style-reference" : styleCode ? "style-dna" : "");
    fillSelect(elements.promptAgentVersionSelect, (promptConfig?.versions || []).map((entry) => ({
      label: `${entry.name} · v${entry.version}`, value: entry.version,
    })), values.promptAgentVersion || promptConfig?.defaultVersion);
    elements.styleSelect.disabled = Boolean(reference);
    elements.styleField.classList.toggle("hidden", false);
    elements.styleReferenceField.classList.toggle("hidden", false);
    elements.promptAgentVersionField.classList.toggle("hidden", Boolean(reference) || !styleCode);
    elements.styleReferenceTitle.textContent = reference ? "参考图风格" : "风格参考图";
    elements.configStatus.textContent = reference ? emptyRoomReferenceAvailable(referenceConfig)
      ? `参考图风格 v${referenceConfig.version}` : "空房参考图风格配置不可用"
      : !styleCode ? EMPTY_ROOM_STYLE_REQUIRED : promptConfig?.versions?.length ? "平台风格已就绪" : "平台风格配置不可用";
  }

  function render() {
    const state = getState();
    if (!["whiteModel", "emptyRoom", "roomRenovation", "styleTransfer"].includes(state.featureMode)) return;
    const config = state.stylesConfig || {};
    const transfer = state.featureMode === "styleTransfer";
    const emptyRoom = state.featureMode === "emptyRoom";
    const selectionKey = emptyRoom ? "emptyRoom" : state.featureMode === "roomRenovation" ? "renovation" : transfer;
    if (active !== null && active !== selectionKey) selections.set(active, readSelection());
    const values = active === selectionKey ? readSelection() : selections.get(selectionKey);
    active = selectionKey;
    if (emptyRoom) {
      renderEmptyRoom(config, values, state.styleReference);
      selections.set(selectionKey, readSelection());
      return;
    }
    const designConfig = state.featureMode === "roomRenovation" ? config.roomRenovation : config;
    const smartConfig = designConfig?.smartDefault;
    const promptConfig = transfer ? config.styleTransfer?.promptAgent
      : designConfig?.promptAgent;
    const reference = transfer && Boolean(state.styleReference);
    const choices = transfer ? styleTransferRenderModeOptions(config.styles || [], {
      reference: config.styleTransfer?.reference, referenceCount: reference ? 1 : 0,
    }).filter((choice) => choice.mode === "style-dna") : (config.styles || []).filter(isPlatformStyle);
    fillSelect(elements.renderModeSelect, transfer ? [
      { label: "请选择风格来源", value: "", disabled: reference },
      { label: "平台风格", value: "style-dna", disabled: reference },
      { label: "参考图风格", value: "style-reference" },
    ] : [{ label: "智能默认", value: "smart-default" }, { label: "平台风格", value: "style-dna" }],
    reference ? "style-reference" : values.renderMode);
    const renderMode = elements.renderModeSelect.value;
    fillSelect(elements.styleSelect, [
      ...(transfer ? [{ label: "请选择平台风格", value: "" }] : []),
      ...choices.map((choice) => ({ label: `${choice.label || choice.name} · v${choice.style?.version || choice.version}`,
        value: choice.styleCode || choice.code, disabled: choice.available === false })),
    ], reference ? "" : values.styleCode);
    elements.styleSelect.disabled = reference;
    fillSelect(elements.promptAgentVersionSelect, (promptConfig?.versions || []).map((entry) => ({
      label: `${entry.name} · v${entry.version}`, value: entry.version,
    })), values.promptAgentVersion || promptConfig?.defaultVersion);
    const styleMode = renderMode === "style-dna";
    elements.styleField.classList.toggle("hidden", transfer ? !styleMode && !reference : !styleMode);
    elements.promptAgentVersionField.classList.toggle("hidden", !styleMode);
    elements.styleReferenceField.classList.toggle("hidden", !transfer && styleMode);
    elements.configStatus.textContent = transfer
      ? reference ? config.styleTransfer?.reference?.available
        ? `参考图风格 v${config.styleTransfer.reference.version}` : "风格转换参考图 Agent 不可用"
        : styleMode && elements.styleSelect.value ? "风格转换平台风格已就绪" : "请选择平台风格，或上传风格参考图"
      : styleMode ? choices.length && promptConfig?.versions?.length ? "平台风格已就绪" : "平台风格配置不可用"
        : smartConfig?.available ? `智能默认 v${smartConfig.version}` : "智能默认配置不可用";
    selections.set(selectionKey, readSelection());
  }

  function emptyRoomSettings(config, reference, promptAgentModelKey) {
    if (reference) {
      const source = config.emptyRoom?.smartDefault;
      if (!emptyRoomReferenceAvailable(source)) throw new Error("空房参考图风格配置不可用，请刷新配置");
      return { renderMode: "smart-default", promptAgentModelKey, styleReferenceImages: [reference], emptyRoomSmartDefaultVersion: source.version };
    }
    const { styleCode, promptAgentVersion } = readSelection();
    if (!styleCode) throw new Error(EMPTY_ROOM_STYLE_REQUIRED);
    if (!config.styles?.some((style) => style.code === styleCode && isPlatformStyle(style))) {
      throw new Error("空房平台风格已下架或不可用，请重新选择");
    }
    const version = Number(promptAgentVersion);
    if (!Number.isInteger(version) || version < 1 || !config.emptyRoom?.promptAgent?.versions?.some((entry) => entry.version === version)) {
      throw new Error("空房平台风格融合 Agent 版本不可用，请刷新配置");
    }
    return { renderMode: "style-dna", promptAgentModelKey, styleCode, styleReferenceImages: [], emptyRoomPromptAgentVersion: version };
  }

  function settings() {
    const state = getState();
    const selectedAgent = state.agentAccess.get(elements.promptAgentModelSelect.value);
    if (!state.agentAccessChecked || !selectedAgent?.selectable) {
      throw new Error("提示词模型当前未向这个 API Key 开放，请选择可用模型");
    }
    const config = state.stylesConfig || {};
    if (state.featureMode === "styleTransfer") return betaStyleTransferSettings({ config,
      ...readSelection(), reference: state.styleReference, promptAgentModelKey: elements.promptAgentModelSelect.value });
    if (state.featureMode === "emptyRoom") return emptyRoomSettings(config, state.styleReference, elements.promptAgentModelSelect.value);
    const renovation = state.featureMode === "roomRenovation";
    const smartDefault = elements.renderModeSelect.value === "smart-default";
    const designConfig = renovation ? config.roomRenovation : config;
    const smartConfig = designConfig?.smartDefault;
    const promptConfig = designConfig?.promptAgent;
    if (smartDefault && !smartConfig?.available) throw new Error("当前智能默认 Agent 不可用");
    if (renovation && (smartDefault ? !Number.isInteger(smartConfig?.version) || smartConfig.version < 1
      : !promptConfig?.versions?.some(entry => entry.version === Number(elements.promptAgentVersionSelect.value)))) {
      throw new Error("旧房改造 Agent 版本不可用，请刷新配置");
    }
    if (renovation && !smartDefault && !config.styles?.some(style => style.code === elements.styleSelect.value
      && style.published && style.validDna)) throw new Error("旧房改造平台风格已下架或不可用，请重新选择");
    if (!smartDefault && (!elements.styleSelect.value || !elements.promptAgentVersionSelect.value)) {
      throw new Error("平台风格或融合 Agent 版本不可用");
    }
    return {
      renderMode: elements.renderModeSelect.value,
      promptAgentModelKey: elements.promptAgentModelSelect.value,
      styleCode: smartDefault ? undefined : elements.styleSelect.value,
      styleReferenceImages: smartDefault && state.styleReference ? [state.styleReference] : [],
      ...(renovation ? { designScenario: "room-renovation", ...(smartDefault
        ? { roomRenovationSmartDefaultVersion: smartConfig.version }
        : { roomRenovationPromptAgentVersion: Number(elements.promptAgentVersionSelect.value) }) }
        : smartDefault ? { smartDefaultAgentVersion: smartConfig.version }
          : { promptAgentVersion: Number(elements.promptAgentVersionSelect.value || promptConfig?.defaultVersion) }),
    };
  }

  return {
    render, settings,
    ready() { try { settings(); return true; } catch { return false; } },
    unavailableReason() { try { settings(); return null; } catch (error) { return error.message; } },
    referenceChanged() {
      if (!getState().styleReference && getState().featureMode !== "emptyRoom") {
        if (getState().featureMode === "styleTransfer") {
          elements.renderModeSelect.value = ""; elements.styleSelect.value = "";
        }
        selections.set(true, { renderMode: "", styleCode: "", promptAgentVersion: elements.promptAgentVersionSelect.value });
      }
      render();
    },
    snapshot() {
      const state = getState();
      const values = active === true ? readSelection() : selections.get(true);
      const renovation = active === "renovation" ? readSelection() : selections.get("renovation");
      return {
        roomRenovationRenderMode: renovation.renderMode || "smart-default",
        roomRenovationStyleCode: renovation.styleCode || "",
        roomRenovationPromptAgentVersion: String(renovation.promptAgentVersion || ""),
        styleTransferRenderMode: values.renderMode || "", styleTransferStyleCode: values.styleCode || "",
        styleTransferReferenceVersion: String(state.stylesConfig?.styleTransfer?.reference?.version || restored.styleTransferReferenceVersion || ""),
        styleTransferPromptAgentVersion: String(values.promptAgentVersion || restored.styleTransferPromptAgentVersion || ""),
      };
    },
  };
}
