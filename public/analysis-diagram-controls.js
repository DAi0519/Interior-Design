/**
 * [INPUT]: 依赖分析图类型、风格、色板、共享提示词编译器和补充要求输入
 * [OUTPUT]: 提供图类型、风格、12 套命名色板的紧凑选择、提示词预览与历史回填
 * [POS]: AI设计分析图的参数交互控制器，与通用上传和生成编排分工
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import {
  ANALYSIS_DIAGRAM_PALETTES,
  ANALYSIS_DIAGRAM_STYLES,
  ANALYSIS_DIAGRAM_TYPES,
  DEFAULT_ANALYSIS_DIAGRAM,
} from "./analysis-diagram-presets.js";
import { composeAnalysisDiagramPrompt, resolveAnalysisDiagramSelection } from "./analysis-diagram-prompt.js";

function element(document, tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function paintSwatches(strip, colors) {
  const document = strip.ownerDocument;
  strip.replaceChildren(...colors.map((color) => {
    const swatch = document.createElement("span");
    swatch.style.backgroundColor = color;
    swatch.title = color;
    return swatch;
  }));
}

function createSwatches(document) {
  const strip = element(document, "span", "analysis-palette-swatches");
  strip.setAttribute("aria-hidden", "true");
  return strip;
}

function bindPicker(document, field, title, choices, { palettes = false } = {}) {
  const group = element(document, "fieldset", "analysis-diagram-field");
  const legend = element(document, "legend", null, title);
  const picker = element(document, "details", "analysis-palette-picker");
  const summary = element(document, "summary", "analysis-palette-summary");
  const name = element(document, "span", "analysis-diagram-choice-title");
  const preview = palettes ? createSwatches(document) : null;
  if (!palettes) picker.classList.add("analysis-text-picker");
  summary.append(name);
  if (preview) summary.append(preview);
  const panel = element(document, "div", "analysis-picker-panel");
  const inputs = new Map();

  for (const choice of choices) {
    const label = element(document, "label", palettes ? "analysis-palette-choice" : "analysis-text-choice");
    const input = element(document, "input", "analysis-diagram-radio");
    input.type = "radio";
    input.name = field;
    input.value = choice.id;
    const surface = element(document, "span", "analysis-diagram-choice-surface");
    surface.append(element(document, "span", "analysis-diagram-choice-title", choice.label));
    if (palettes) {
      const swatches = createSwatches(document);
      paintSwatches(swatches, choice.colors);
      surface.append(swatches);
    }
    label.append(input, surface);
    panel.append(label);
    inputs.set(choice.id, { input, choice });
  }
  picker.append(summary, panel);
  group.append(legend, picker);

  function update({ input, choice }) {
    input.checked = true;
    name.textContent = choice.label;
    if (preview) paintSwatches(preview, choice.colors);
  }

  function close({ focus = false } = {}) {
    picker.open = false;
    if (focus) summary.focus({ preventScroll: true });
  }

  function commit(input) {
    if (!input.checked) {
      input.checked = true;
      input.dispatchEvent(new document.defaultView.Event("change", { bubbles: true }));
    }
    close({ focus: true });
  }

  panel.addEventListener("change", (event) => {
    if (event.target.matches(".analysis-diagram-radio")) update(inputs.get(event.target.value));
  });
  panel.addEventListener("click", (event) => {
    const input = event.target.closest("label")?.control;
    if (!input || !event.detail) return;
    event.preventDefault();
    commit(input);
  });
  picker.addEventListener("keydown", (event) => {
    if (event.isComposing || !picker.open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close({ focus: true });
    } else if (event.target.matches(".analysis-diagram-radio") && [" ", "Enter"].includes(event.key)) {
      event.preventDefault();
      commit(event.target);
    }
  });

  return {
    group,
    close,
    value: () => panel.querySelector('input[type="radio"]:checked').value,
    restore(id) {
      update(inputs.get(id) ?? inputs.get(DEFAULT_ANALYSIS_DIAGRAM[field]));
      close();
    },
  };
}

export function bindAnalysisDiagramControls({ root, promptInput, showToast }) {
  const { ownerDocument: document } = root;
  const type = bindPicker(document, "analysisType", "分析类型", ANALYSIS_DIAGRAM_TYPES);
  const style = bindPicker(document, "analysisStyleId", "表现风格", ANALYSIS_DIAGRAM_STYLES);
  const palette = bindPicker(document, "analysisPaletteId", "色板", ANALYSIS_DIAGRAM_PALETTES, { palettes: true });

  const prompt = element(document, "details", "analysis-aux-details");
  const promptText = element(document, "textarea", "analysis-prompt-text");
  promptText.rows = 7;
  promptText.readOnly = true;
  promptText.setAttribute("aria-label", "分析图提示词预览");
  const copy = element(document, "button", "analysis-prompt-copy", "复制提示词");
  copy.type = "button";
  prompt.append(element(document, "summary", null, "提示词预览"), promptText, copy);
  root.replaceChildren(type.group, style.group, palette.group, prompt);

  function value() {
    return { analysisType: type.value(), analysisStyleId: style.value(), analysisPaletteId: palette.value() };
  }

  function refreshPrompt() {
    if (!prompt.open) return;
    promptText.value = composeAnalysisDiagramPrompt(resolveAnalysisDiagramSelection(value()), promptInput.value);
  }

  function restore(fields = {}) {
    type.restore(fields.analysisType);
    style.restore(fields.analysisStyleId);
    palette.restore(fields.analysisPaletteId);
    refreshPrompt();
  }

  restore();
  prompt.addEventListener("toggle", refreshPrompt);
  promptInput.addEventListener("input", refreshPrompt);
  root.addEventListener("change", refreshPrompt);
  copy.addEventListener("click", async () => {
    try {
      await document.defaultView.navigator.clipboard.writeText(promptText.value);
      showToast("已复制提示词");
    } catch {
      promptText.select();
      showToast("请复制已选中的提示词");
    }
  });

  return {
    value,
    restore,
    setVisible(visible) {
      root.classList.toggle("hidden", !visible);
      if (visible) return;
      for (const picker of [type, style, palette]) picker.close();
      prompt.open = false;
    },
  };
}
