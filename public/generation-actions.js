/**
 * [INPUT]: 依赖共享执行按钮、生成动作DOM、可选当前功能不可用原因、调用方的设计Prompt输入指纹与生成/强制重新生成回调
 * [OUTPUT]: 提供提示词复用、运行态与配置门禁，分析图与空房设计按钮旁显示拦截原因，保留提交焦点并通知首页重新校验
 * [POS]: public 的生成动作状态层，负责首次单按钮与提示词可复用后的双按钮切换
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindActionButton } from "./design-system/action-button.js";

export function generationActionState({
  busy = false,
  currentIdentity = "",
  featureMode,
  reusableIdentity = null,
}) {
  const designPromptFlow = ["whiteModel", "emptyRoom", "roomRenovation", "styleTransfer"].includes(featureMode);
  const hasReusablePrompt = designPromptFlow
    && Boolean(reusableIdentity)
    && currentIdentity === reusableIdentity;
  return {
    hasReusablePrompt,
    mainLabel: busy ? "RUNNING…" : "START",
    mainAriaLabel: busy
      ? "生成中"
      : designPromptFlow
        ? featureMode === "styleTransfer"
          ? hasReusablePrompt ? "再次转换风格" : "开始转换风格"
          : hasReusablePrompt ? "再次渲染" : "开始渲染"
        : featureMode === "imageMultiAngle" ? "开始多角度编辑"
        : featureMode === "imageOutpaint" ? "开始扩图"
        : featureMode === "imageMaskFill" ? "开始二次编辑"
        : featureMode === "imageRelight" ? "开始打光"
          : featureMode === "imageUpscale" ? "开始超分" : "开始生成",
  };
}

export function bindGenerationActions({
  getPromptIdentity,
  getUnavailableReason = () => null,
  onGenerate,
  onRegenerate,
  onStateChange = () => {},
}) {
  const root = document.querySelector("#generationActions");
  const generateButton = document.querySelector("#generateButton");
  const regenerateButton = document.querySelector("#regeneratePromptButton");
  const blockReason = document.querySelector("#generationBlockReason");
  const generate = bindActionButton(generateButton, {
    label: generateButton.querySelector(".button-label span"),
    onActivate: onGenerate,
  });
  const regenerate = bindActionButton(regenerateButton, { onActivate: onRegenerate });
  let busy = false;
  let featureMode = "whiteModel";
  let reusableIdentity = null;

  function currentIdentity() {
    return getPromptIdentity();
  }

  function render() {
    const unavailableReason = getUnavailableReason();
    const view = generationActionState({
      busy,
      currentIdentity: currentIdentity(),
      featureMode,
      reusableIdentity,
    });
    const actionState = busy ? "running" : unavailableReason ? "blocked" : "ready";
    generate.update({ state: actionState, text: view.mainLabel, accessibleName: view.mainAriaLabel });
    regenerate.update({ state: actionState });
    root.classList.toggle("has-reusable-prompt", view.hasReusablePrompt);
    root.classList.toggle("is-busy", busy);
    regenerateButton.classList.toggle("hidden", !view.hasReusablePrompt);
    generateButton.title = unavailableReason || "";
    if (blockReason) {
      const message = ["analysisDiagram", "emptyRoom"].includes(featureMode) && !busy ? unavailableReason || "" : "";
      if (blockReason.textContent !== message) blockReason.textContent = message;
      if (blockReason.hidden !== !message) blockReason.hidden = !message;
      if (message) generateButton.setAttribute("aria-describedby", blockReason.id);
      else generateButton.removeAttribute("aria-describedby");
    }
    onStateChange();
  }

  return {
    clearReusable() {
      reusableIdentity = null;
      render();
    },
    currentIdentity,
    markReusable(identity = currentIdentity()) {
      reusableIdentity = identity;
      render();
    },
    refresh: render,
    setBusy(value) {
      busy = Boolean(value);
      render();
    },
    setFeatureMode(value) {
      featureMode = value;
      render();
    },
  };
}
