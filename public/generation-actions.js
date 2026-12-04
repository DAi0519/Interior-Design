/**
 * [INPUT]: 依赖生成动作DOM、可选当前功能不可用原因、调用方的设计Prompt输入指纹与生成/强制重新生成回调
 * [OUTPUT]: 提供提示词复用、运行态与配置门禁，分析图与空房设计按钮旁显示拦截原因，保留提交焦点并通知首页重新校验
 * [POS]: public 的生成动作状态层，负责首次单按钮与提示词可复用后的双按钮切换
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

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
  const label = generateButton.querySelector(".button-label span");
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
    label.textContent = view.mainLabel;
    generateButton.setAttribute("aria-label", view.mainAriaLabel);
    generateButton.setAttribute("aria-busy", String(busy));
    root.classList.toggle("has-reusable-prompt", view.hasReusablePrompt);
    root.classList.toggle("is-busy", busy);
    regenerateButton.classList.toggle("hidden", !view.hasReusablePrompt);
    const blocked = busy || Boolean(unavailableReason);
    for (const button of [generateButton, regenerateButton]) {
      button.setAttribute("aria-disabled", String(blocked));
      button.disabled = blocked && !(busy && document.activeElement === button);
    }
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

  for (const [button, action] of [[generateButton, onGenerate], [regenerateButton, onRegenerate]]) {
    button.addEventListener("click", (event) => {
      if (button.getAttribute("aria-disabled") === "true") return;
      action(event);
    });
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
