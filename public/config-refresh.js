/**
 * [INPUT]: 依赖共享刷新符号、环境效果组件、飞书配置 API、精模与设计目录和提示回调
 * [OUTPUT]: 提供独立 Prompt 配置分派和共享刷新，把氛围转换配置及错误回传给环境效果组件
 * [POS]: public 的配置刷新交互控制器，与 app.js 的生图状态和上传流程隔离
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createRefreshAction, setRefreshButtonBusy } from "./design-system/refresh-action.js";

export function effectEnhancementPromptStatus(config = {}) {
  if (config.available && Number.isInteger(config.version) && config.version > 0) {
    return {
      availability: `Prompt v${config.version} · 已上架`,
      note: "",
      ready: true,
    };
  }
  return {
    availability: "Prompt 未配置",
    note: `未读取到可用的上架 Prompt：${config.reason || "请检查飞书配置并刷新"}。`,
    ready: false,
  };
}

export function effectBeautificationPromptStatus(config = {}) {
  const status = effectEnhancementPromptStatus(config);
  if (status.ready) status.note = "";
  return status;
}

export function bindConfigRefresh({
  api,
  environmentEffect,
  onEffectEnhancementPrompt = () => {},
  onEffectBeautificationPrompt = () => {},
  onTextureEnhancementPrompt = () => {},
  onLightingTransferPrompt = () => {},
  onEmptyRoom,
  onRoomRenovation = () => {},
  onStyleTransfer = () => {},
  onPromptAgentVersions,
  onRefinedPromptVersions,
  onRefinedLighting = () => {},
  onSmartDefault,
  onStyles,
  showToast,
}) {
  const textureSection = document.querySelector("#textureEnhancementSection");
  if (textureSection) textureSection.innerHTML = `
    <div class="section-heading">
      <div class="config-heading-label">
        <h2>固定提示词</h2>
        <button class="config-refresh-button config-refresh-button--icon" data-config-refresh type="button" aria-label="刷新质感增强 Prompt 版本" title="读取飞书中当前上架的质感增强 Prompt">
          <svg class="refresh-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="/design-system/icons.svg#refresh"></use></svg>
          <span data-refresh-label>刷新</span>
        </button>
      </div>
      <div class="section-heading-actions"><span id="texturePromptAvailability" class="micro-status" aria-live="polite">读取中</span></div>
    </div><p id="texturePromptNote" class="compact-config-note" hidden></p>`;
  const buttons = Array.from(document.querySelectorAll("[data-config-refresh]"));
  const styleAvailability = document.querySelector("#styleAvailability");
  const styleNote = document.querySelector("#styleNote");
  const beautificationAvailability = document.querySelector("#effectBeautificationPromptAvailability");
  const beautificationNote = document.querySelector("#effectBeautificationPromptNote");
  const textureAvailability = document.querySelector("#texturePromptAvailability");
  const textureNote = document.querySelector("#texturePromptNote");
  let effectStatus = { availability: "读取中", note: "", ready: false };
  const unavailableEmptyRoom = (reason) => ({
    promptAgent: { defaultVersion: null, reason, versions: [] },
    smartDefault: { available: false, reason, version: null },
  });
  const unavailableStyleTransfer = (reason) => ({
    promptAgent: { defaultVersion: null, reason, versions: [] },
    reference: { available: false, reason, version: null },
  });
  const unavailableEffectPrompt = (reason) => ({ available: false, reason, version: null });

  function renderEffectPrompt(config) {
    onEffectEnhancementPrompt(config);
    effectStatus = effectEnhancementPromptStatus(config);
    environmentEffect?.setPromptStatus(effectStatus);
  }

  function apply(body) {
    styleNote.textContent = "";
    styleNote.classList.toggle("error", false);
    styleNote.hidden = true;
    renderEffectPrompt(body.effectEnhancementPrompt || unavailableEffectPrompt(
      "当前服务尚未提供效果图氛围转换 Prompt 状态，请重启工作台",
    ));
    renderBeautificationPrompt(body.effectBeautificationPrompt || unavailableEffectPrompt(
      "当前服务尚未提供效果图美化 Prompt 状态，请重启工作台",
    ));
    renderTexturePrompt(body.textureEnhancementPrompt || unavailableEffectPrompt(
      "当前服务尚未提供质感增强 Prompt 配置，请重启工作台",
    ));
    onEmptyRoom(body.emptyRoom || unavailableEmptyRoom(
      "当前服务尚未提供空房双模式配置，请重启工作台",
    ));
    onRoomRenovation(body.roomRenovation || unavailableEmptyRoom(
      "当前服务尚未提供旧房独立提示词配置，请重启工作台",
    ));
    onStyleTransfer(body.styleTransfer || unavailableStyleTransfer(
      "当前服务尚未提供风格转换配置，请重启工作台",
    ));
    onStyles(body.styles);
    onSmartDefault(body.smartDefault);
    onPromptAgentVersions(body.promptAgent);
    onRefinedPromptVersions(body.refinedPrompt);
    onRefinedLighting(body.refinedLighting || { available: false, referenceAvailable: false, reason: "当前服务尚未提供光影库，请重启工作台", presets: [] });
    onLightingTransferPrompt(body.lightingTransferPrompt || unavailableEffectPrompt("当前服务尚未提供光影转换，请重启工作台"));
  }

  function renderBeautificationPrompt(config) {
    onEffectBeautificationPrompt(config);
    const status = effectBeautificationPromptStatus(config);
    beautificationAvailability.textContent = status.availability;
    beautificationAvailability.classList.toggle("ready", status.ready);
    beautificationNote.textContent = status.note;
    beautificationNote.classList.toggle("error", !status.ready);
    beautificationNote.hidden = !status.note;
  }

  function renderTexturePrompt(config) {
    onTextureEnhancementPrompt(config);
    const status = effectEnhancementPromptStatus(config);
    if (textureAvailability) {
      textureAvailability.textContent = status.availability;
      textureAvailability.classList.toggle("ready", status.ready);
    }
    if (textureNote) {
      textureNote.textContent = status.note;
      textureNote.classList.toggle("error", !status.ready);
      textureNote.hidden = status.ready;
    }
  }

  async function load() {
    styleAvailability.textContent = "读取中";
    try {
      apply(await api("/api/styles"));
    } catch (error) {
      onEmptyRoom(unavailableEmptyRoom(error.message));
      onRoomRenovation(unavailableEmptyRoom(error.message));
      onStyleTransfer(unavailableStyleTransfer(error.message));
      renderEffectPrompt(unavailableEffectPrompt(error.message));
      renderBeautificationPrompt(unavailableEffectPrompt(error.message));
      renderTexturePrompt(unavailableEffectPrompt(error.message));
      onStyles([]);
      onSmartDefault({ available: false, reason: error.message, version: null });
      onPromptAgentVersions({ defaultVersion: null, versions: [] });
      onRefinedPromptVersions({ defaultVersion: null, versions: [] });
      onRefinedLighting({ available: false, referenceAvailable: false, reason: error.message, presets: [] });
      onLightingTransferPrompt(unavailableEffectPrompt(error.message));
      styleAvailability.textContent = "读取失败";
      styleAvailability.classList.remove("ready");
      styleNote.textContent = error.message;
      styleNote.classList.toggle("error", true);
      styleNote.hidden = false;
    }
  }

  function setPending(value) {
    environmentEffect?.setRefreshing(value);
    for (const button of buttons) {
      if (button === environmentEffect?.refresh) continue;
      setRefreshButtonBusy(button, value);
      button.querySelector("[data-refresh-label]").textContent = value
        ? "刷新中"
        : "刷新";
    }
  }

  const refresh = createRefreshAction(async (event) => {
    const fromEnvironment = environmentEffect && event?.currentTarget === environmentEffect.refresh;

    try {
      const body = await api("/api/config/refresh", { method: "POST" });
      apply(body);
      const emptyRoom = body.emptyRoom || unavailableEmptyRoom("不可用");
      const emptyRoomReference = emptyRoom.smartDefault;
      const emptyRoomReferenceCopy = emptyRoomReference.available
        ? `${emptyRoomReference.name || "空房参考图"} v${emptyRoomReference.version}` : "空房参考图不可用";
      const renovation = body.roomRenovation || unavailableEmptyRoom("不可用");
      const styleTransfer = body.styleTransfer || unavailableStyleTransfer("不可用");
      const effectPrompt = body.effectEnhancementPrompt || unavailableEffectPrompt("不可用");
      const beautyPrompt = body.effectBeautificationPrompt || unavailableEffectPrompt("不可用");
      const texturePrompt = body.textureEnhancementPrompt || unavailableEffectPrompt("不可用");
      showToast(
        `配置已更新 · 质感增强 Prompt ${texturePrompt.available ? `v${texturePrompt.version}` : "不可用"} · 美化 Prompt ${beautyPrompt.available ? `v${beautyPrompt.version}` : "不可用"} · 氛围转换 Prompt ${effectPrompt.available ? `v${effectPrompt.version}` : "不可用"} · 白模 ${body.smartDefault.available ? `v${body.smartDefault.version}` : "不可用"} · ${emptyRoomReferenceCopy} · 空房融合 ${emptyRoom.promptAgent.versions.length} 个版本 · 旧房智能默认 ${renovation.smartDefault.available ? `v${renovation.smartDefault.version}` : "不可用"} / 融合 ${renovation.promptAgent.versions.length} 个版本 · 风格转换参考图 ${styleTransfer.reference.available ? `v${styleTransfer.reference.version}` : "不可用"} / 融合 ${styleTransfer.promptAgent.versions.length} 个版本 · Style DNA ${body.styles.length} 条 · 白模融合 ${body.promptAgent.versions.length} 个版本 · 精模 Prompt ${body.refinedPrompt.versions.length} 个版本`,
      );
    } catch (error) {
      if (fromEnvironment) {
        environmentEffect.setPromptStatus({ ...effectStatus, note: `配置刷新失败：${error.message}` });
      }
      showToast(`配置刷新失败：${error.message}`);
    }
  }, setPending);

  for (const button of buttons) {
    button.addEventListener("click", refresh);
  }

  return load;
}
