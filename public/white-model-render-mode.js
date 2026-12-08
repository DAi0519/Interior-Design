/**
 * [INPUT]: 依赖共享 bindSearchableChoice 单选下拉、白模/空房/风格转换设计方式容器、飞书 Style DNA 脱敏目录、独立 Agent 可用性、平台风格临时锁定状态与模式变更回调
 * [OUTPUT]: 提供白模/空房/旧房/风格转换搜索单选、按功能保留风格、互斥和无目标阻断。按成片恢复设计模式与平台风格。
 * [POS]: public 的设计风格选择层，空房和风格转换要求显式选择风格来源
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindSearchableChoice } from "./model-multi-select.js?v=7";

export const SMART_DEFAULT_RENDER_MODE = "smart-default";
export const STYLE_DNA_RENDER_MODE = "style-dna";
export const STYLE_REFERENCE_RENDER_MODE = "style-reference";

function selectableStyles(styles) {
  const seenFamilies = new Set();
  return [...(styles || [])]
    .filter((style) => style.published && style.validDna)
    .sort((left, right) =>
      left.name.localeCompare(right.name) || right.version - left.version)
    .filter((style) => {
      const family = style.familyCode || style.name;
      if (seenFamilies.has(family)) return false;
      seenFamilies.add(family);
      return true;
    });
}

export function whiteModelRenderModeOptions(
  styles,
  {
    smartDefaultAvailable = false,
    smartDefaultDescription = "AI 根据当前空间自动匹配材质、色彩与光线",
    smartDefaultReason = "",
    smartDefaultVersion = null,
    platformStylesAvailable = true,
    platformStylesReason = "",
  } = {},
) {
  return [
    {
      agentVersion: smartDefaultVersion,
      available: smartDefaultAvailable,
      description: smartDefaultDescription,
      label: "智能默认",
      mode: SMART_DEFAULT_RENDER_MODE,
      reason: smartDefaultReason,
      style: null,
      styleCode: null,
    },
    ...selectableStyles(styles).map((style) => ({
      available: platformStylesAvailable,
      description: style.description || `${style.name} Style DNA 已就绪`,
      label: style.name,
      mode: STYLE_DNA_RENDER_MODE,
      reason: platformStylesReason,
      style,
      styleCode: style.code,
    })),
  ];
}

export function normalizeWhiteModelRenderModeSelection(
  selection,
  styles,
  options,
) {
  const choices = whiteModelRenderModeOptions(styles, options);
  const requested = choices.find((choice) =>
    choice.available && choice.mode === selection?.mode
      && (choice.mode === SMART_DEFAULT_RENDER_MODE
        || choice.styleCode === selection?.styleCode));
  return requested || choices[0];
}

function explicitStyleChoices(styles, {
  reference = {}, referenceCount = 0, referenceMode = STYLE_REFERENCE_RENDER_MODE,
  unavailableReason = "风格转换参考图 Agent 暂不可用",
} = {}) {
  return [
    ...(referenceCount > 0 ? [{
      agentVersion: reference.version,
      available: reference.available === true,
      description: reference.description || "提取参考图的材质、色彩与软装风格，保留空间结构与原视角。",
      label: "参考图风格", mode: referenceMode,
      reason: reference.reason || (reference.available ? "" : unavailableReason), style: null, styleCode: null,
    }] : []),
    ...selectableStyles(styles).map((style) => ({
      available: referenceCount === 0,
      description: style.description || `${style.name} Style DNA 已就绪`,
      label: style.name, mode: STYLE_DNA_RENDER_MODE,
      reason: referenceCount ? "已上传风格参考图，当前使用参考图风格" : "",
      style, styleCode: style.code,
    })),
  ];
}

export function styleTransferRenderModeOptions(styles, { reference, referenceCount } = {}) {
  return explicitStyleChoices(styles, { reference, referenceCount });
}

function resolveExplicitStyle(selection, choices) {
  const reference = choices.find((choice) => choice.mode !== STYLE_DNA_RENDER_MODE);
  return reference || choices.find((choice) => choice.available && selection?.mode === STYLE_DNA_RENDER_MODE
    && choice.styleCode === selection?.styleCode) || {
    available: false, description: "请选择一个平台风格，或上传风格参考图。",
    mode: null, reason: "请选择平台风格，或上传风格参考图", style: null, styleCode: null,
  };
}

export function normalizeStyleTransferSelection(selection, styles, options = {}) {
  return resolveExplicitStyle(selection, styleTransferRenderModeOptions(styles, options));
}

function choiceKey(choice) {
  return `${choice.mode}:${choice.styleCode || ""}`;
}

export function bindWhiteModelRenderMode({
  availability,
  note,
  onChange,
  root,
  smartDefaultAvailable = false,
}) {
  let styles = [];
  let smartDefault = {
    available: smartDefaultAvailable,
    description: "AI 根据当前空间自动匹配材质、色彩与光线",
    reason: "",
    version: null,
  };
  let selection = {
    mode: SMART_DEFAULT_RENDER_MODE,
    styleCode: null,
  };
  let platformStyles = { available: true, reason: "" };
  let styleReference = { reference: {}, referenceCount: 0 };
  let activeFeature = "whiteModel";
  let choices = [];
  const selections = new Map();
  const picker = bindSearchableChoice({
    container: root,
    multiple: false,
    label: "设计风格",
    placeholder: "请选择风格",
    searchPlaceholder: "搜索风格名称",
    presentOption: (choice) => ({
      label: choice.label,
      reason: choice.reason,
      selectable: choice.available,
    }),
    onChange(keys) {
      const choice = choices.find((option) => choiceKey(option) === keys[0]);
      if (!choice?.available) return;
      if (activeFeature === "emptyRoom" && styleReference.referenceCount) return;
      selection = { mode: choice.mode, styleCode: choice.styleCode };
      render();
      onChange(current());
    },
  });

  function options() {
    return {
      smartDefaultAvailable: smartDefault.available,
      smartDefaultDescription: smartDefault.description,
      smartDefaultReason: smartDefault.reason,
      smartDefaultVersion: smartDefault.version,
      platformStylesAvailable: platformStyles.available,
      platformStylesReason: platformStyles.reason,
    };
  }

  function explicitStyle() {
    return activeFeature === "emptyRoom" || activeFeature === "styleTransfer";
  }

  function choicesForFeature() {
    if (activeFeature === "emptyRoom") {
      return explicitStyleChoices(styles, {
        referenceCount: styleReference.referenceCount,
        reference: { ...smartDefault, description: "使用参考图的材质、色彩和光线" },
        referenceMode: SMART_DEFAULT_RENDER_MODE,
        unavailableReason: "空房参考图 Agent 暂不可用",
      });
    }
    if (activeFeature === "styleTransfer") return styleTransferRenderModeOptions(styles, styleReference);
    return whiteModelRenderModeOptions(styles, options());
  }

  function current() {
    return explicitStyle() ? resolveExplicitStyle(selection, choicesForFeature())
      : normalizeWhiteModelRenderModeSelection(selection, styles, options());
  }

  function reconcileSelection() {
    if (activeFeature !== "emptyRoom" || !styleReference.referenceCount) selection = current();
  }

  function render() {
    choices = choicesForFeature();
    const active = current();
    picker.render(choices.map((choice) => ({
      ...choice,
      key: choiceKey(choice),
      label: choice.style ? `${choice.label} · v${choice.style.version}` : choice.label,
    })), active.mode ? [choiceKey(active)] : []);
    availability.textContent = `${choices.length} 个风格`;
    availability.classList.toggle(
      "ready",
      choices.some((choice) => choice.available),
    );
    const issue = active.mode && !active.available ? active.reason || "Agent 暂不可用" : "";
    note.textContent = issue;
    note.classList.toggle("error", Boolean(issue));
    note.hidden = !issue;
  }

  render();
  return {
    current,
    unavailableReason() {
      const active = current();
      return active.available ? null : active.reason || "设计风格暂不可用";
    },
    restore({ mode, styleCode }) {
      selection = { mode, styleCode };
      render();
      onChange(current());
    },
    setDesignContext({ featureMode, platformStyles: nextPlatform, reference = {}, referenceCount = 0 }) {
      if (featureMode !== activeFeature) {
        selections.set(activeFeature, selection);
        activeFeature = featureMode;
        selection = selections.get(featureMode) || { mode: explicitStyle() ? null : SMART_DEFAULT_RENDER_MODE, styleCode: null };
      }
      styleReference = { reference, referenceCount };
      platformStyles = nextPlatform || { available: true, reason: "" };
      reconcileSelection();
      render();
    },
    setStyles(nextStyles) {
      styles = nextStyles || [];
      reconcileSelection();
      render();
    },
    setSmartDefault(config) {
      smartDefault = {
        available: config?.available === true,
        description: String(config?.description || "").trim()
          || "AI 根据当前空间自动匹配材质、色彩与光线",
        reason: String(config?.reason || "").trim(),
        version: Number.isInteger(config?.version) ? config.version : null,
      };
      render();
    },
    setPlatformStylesEnabled(available, reason = "") {
      platformStyles = {
        available: available === true,
        reason: available ? "" : String(reason || "").trim(),
      };
      reconcileSelection();
      render();
    },
  };
}
