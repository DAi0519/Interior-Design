/**
 * [INPUT]: 依赖共享浮层退出、焦点控制和状态文字、连接界面、额度和同源 Setup/Session API
 * [OUTPUT]: 提供侧栏与弹层共用的当前 Key 额度、侧栏手动刷新与焦点保留、OneAPI 本机记忆及飞书授权状态
 * [POS]: public 的运营首次运行控制器，统一连接状态与焦点秩序并与 app.js 生成状态分责
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { describeMissingLarkScopes } from "./lark-permission-labels.js";
import { mountConnectionCenterMarkup } from "./connection-center-markup.js";
import { bindSidebarQuota } from "./sidebar-quota.js?v=3";
import { bindModalKeyboard, bindOverlayDismiss, restoreOverlayFocus } from "./design-system/overlay.js";
import { renderStatusText } from "./design-system/status-text.js";

function emptySetup(error = null) {
  return {
    base: { error, readable: false },
    cli: { configured: false, installed: false, version: null },
    ready: false,
    user: {
      loggedIn: false,
      missingScopes: [],
      tokenValid: false,
      userName: "",
    },
  };
}

function pendingButton(button, pending, idleLabel, pendingLabel) {
  button.disabled = pending;
  button.textContent = pending ? pendingLabel : idleLabel;
}

export function bindConnectionCenter({
  api,
  onApiConnected,
  onApiDisconnected,
  onApiStateChange,
  onLarkReady = () => {},
  onLarkStateChange = () => {},
  showToast,
}) {
  const connectionDialog = mountConnectionCenterMarkup(document);
  const elements = {
    apiKeyInput: document.querySelector("#apiKeyInput"),
    apiNote: document.querySelector("#apiConnectionNote"),
    apiStatus: document.querySelector("#apiConnectionStatus"),
    closeButton: document.querySelector("#closeDialogButton"),
    connectionButton: document.querySelector("#connectionButton"),
    connectionDialog,
    connectionError: document.querySelector("#connectionError"),
    connectionQuotaRow: document.querySelector("#connectionQuotaRow"),
    connectionQuotaValue: document.querySelector("#connectionQuotaValue"),
    disconnectButton: document.querySelector("#disconnectButton"),
    larkAuthPanel: document.querySelector("#larkAuthPanel"),
    larkBaseState: document.querySelector("#larkBaseState"),
    larkCliState: document.querySelector("#larkCliState"),
    larkCompleteButton: document.querySelector("#larkCompleteButton"),
    larkConfigHint: document.querySelector("#larkConfigHint"),
    larkConfigState: document.querySelector("#larkConfigState"),
    larkError: document.querySelector("#larkSetupError"),
    larkInitCopyButton: document.querySelector("#larkInitCopyButton"),
    larkLoginButton: document.querySelector("#larkLoginButton"),
    larkQrCode: document.querySelector("#larkQrCode"),
    larkRefreshButton: document.querySelector("#larkRefreshButton"),
    larkStatus: document.querySelector("#larkConnectionStatus"),
    larkUserState: document.querySelector("#larkUserState"),
    rememberApiKey: document.querySelector("#rememberApiKey"),
    saveConnectionButton: document.querySelector("#saveConnectionButton"),
    verificationLink: document.querySelector("#larkVerificationLink"),
  };

  let loginId = null;
  let lastFocusedElement = null;
  let session = { connected: false, persisted: false, source: "none" };
  let setup = emptySetup();
  let updatingApiSession = false;
  const updateSidebarQuota = bindSidebarQuota({ api, onDisplay(value, connected) {
    elements.connectionQuotaValue.textContent = value;
    elements.connectionQuotaRow.hidden = !connected;
    renderOverall();
  } });

  function isOpen() {
    return !elements.connectionDialog.classList.contains("hidden");
  }

  function open({ focusApi = false } = {}) {
    const wasOpen = isOpen();
    if (!wasOpen) {
      lastFocusedElement =
        document.activeElement instanceof HTMLElement &&
        document.activeElement !== document.body
          ? document.activeElement
          : elements.connectionButton;
    }
    elements.connectionDialog.classList.remove("hidden");
    elements.connectionDialog.setAttribute("aria-hidden", "false");
    window.setTimeout(() => {
      const focusTarget =
        focusApi && !session.connected
          ? elements.apiKeyInput
          : elements.closeButton;
      focusTarget.focus();
    }, 0);
  }

  function close() {
    if (!isOpen()) return;
    elements.connectionDialog.classList.add("hidden");
    elements.connectionDialog.setAttribute("aria-hidden", "true");
    const previous = lastFocusedElement;
    lastFocusedElement = null;
    window.requestAnimationFrame(() => restoreOverlayFocus([
      previous, elements.connectionButton, document.getElementById("productSidebarOpen"),
    ], { overlay: elements.connectionDialog, previous }));
  }

  function renderOverall() {
    const ready = session.connected && setup.ready;
    const partial = session.connected || setup.ready;
    elements.connectionButton.classList.toggle("connected", ready);
    elements.connectionButton.classList.toggle("partial", !ready && partial);
    const status = ready
      ? "连接已就绪"
      : partial
        ? "连接待完善"
        : "尚未连接";
    const label = `打开连接中心，${status}`;
    elements.connectionButton.setAttribute("aria-label", label);
  }

  function renderApi(nextSession) {
    session = {
      connected: Boolean(nextSession?.connected),
      persisted: Boolean(nextSession?.persisted),
      source: nextSession?.source || "none",
    };
    renderStatusText(elements.apiStatus, session.connected ? "已连接" : "未连接", { tone: session.connected ? "ready" : "neutral" });
    elements.apiStatus.classList.toggle("ready", session.connected);
    elements.rememberApiKey.checked = session.persisted;
    elements.disconnectButton.classList.toggle("hidden", !session.connected);
    elements.apiNote.textContent = session.connected
      ? session.persisted
        ? "Key 已验证并保存在这台电脑，重启后会自动恢复。"
        : session.source === "environment"
          ? "Key 由启动环境提供，页面不会回显完整内容。"
          : "Key 已验证，仅保存在当前 Node 进程内存中。"
      : "Key 只发送到本机服务；是否跨重启保存由你决定。";
    onApiStateChange(session);
    renderOverall();
  }

  function renderSetup(nextSetup) {
    setup = nextSetup || emptySetup("飞书状态不可用");
    onLarkStateChange(setup);
    const { base, cli, user } = setup;
    renderStatusText(elements.larkStatus, setup.ready ? "已就绪" : "待完善", { tone: setup.ready ? "ready" : "warning" });
    elements.larkStatus.classList.toggle("ready", setup.ready);
    elements.larkCliState.textContent = cli.installed
      ? `已安装 · v${cli.version || "未知"}`
      : "未安装 · 请运行 npm install";
    elements.larkConfigState.textContent = cli.configured
      ? "已完成"
      : cli.installed
        ? "待初始化"
        : "等待安装";
    elements.larkUserState.textContent = user.loggedIn
      ? user.missingScopes.length > 0
        ? `${user.userName || "当前用户"} · 需要补充 ${user.missingScopes.length} 项授权`
        : `${user.userName || "当前用户"} · 登录有效`
      : user.error || "尚未登录";
    elements.larkBaseState.textContent = base.readable
      ? "共享配置可读取"
      : base.error || (user.loggedIn ? "等待权限完整" : "等待登录");
    elements.larkConfigHint.classList.toggle(
      "hidden",
      !cli.installed || cli.configured,
    );
    const canLogin = cli.installed && cli.configured;
    elements.larkLoginButton.disabled = !canLogin;
    elements.larkLoginButton.textContent = larkLoginLabel();

    const missingPermissions = describeMissingLarkScopes(user.missingScopes);
    const errors = [
      user.error,
      base.error,
      missingPermissions.length > 0
        ? `需要补充授权：${missingPermissions.join("、")}`
        : null,
    ].filter(Boolean);
    showInlineError(elements.larkError, errors.join("；"));
    renderOverall();
  }

  function showInlineError(element, text = "") {
    renderStatusText(element, text, { tone: "error", hidden: !text });
  }

  function larkLoginLabel() {
    if (!setup.user.loggedIn) return "登录飞书";
    return setup.user.missingScopes.length > 0 ? "补充授权" : "重新登录";
  }

  async function loadSetup() {
    try {
      const body = await api("/api/setup/status");
      renderSetup(body);
      return body;
    } catch (error) {
      const unavailable = emptySetup(error.message);
      renderSetup(unavailable);
      return unavailable;
    }
  }

  async function load({ autoOpen = true } = {}) {
    const previousSession = session;
    const [, setupBody] = await Promise.all([
      api("/api/session").then((body) => {
        if (session === previousSession) {
          renderApi(body);
          void updateSidebarQuota(session);
        }
      }),
      loadSetup(),
    ]);
    renderSetup(setupBody);
    const url = new URL(window.location.href);
    const apiDeepLink = url.searchParams.get("connect") === "api";
    if (apiDeepLink) {
      url.searchParams.delete("connect");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
    if (apiDeepLink || (autoOpen && (!session.connected || !setup.ready))) {
      open({ focusApi: !session.connected });
    }
    return session;
  }

  async function updateApiSession(options) {
    updatingApiSession = true;
    void updateSidebarQuota(session, { updating: true });
    try {
      const body = await api("/api/session", options);
      renderApi(body);
      return body;
    } finally {
      updatingApiSession = false;
      void updateSidebarQuota(session);
    }
  }

  async function connectApi() {
    if (updatingApiSession || elements.saveConnectionButton.disabled) return;
    const apiKey = elements.apiKeyInput.value.trim();
    showInlineError(elements.connectionError);
    pendingButton(
      elements.saveConnectionButton,
      true,
      "验证并连接",
      "正在验证…",
    );

    try {
      const body = await updateApiSession({
        body: JSON.stringify({
          apiKey,
          remember: elements.rememberApiKey.checked,
        }),
        method: "POST",
      });
      elements.apiKeyInput.value = "";
      showToast(body.warning || "API 已连接");
      await onApiConnected();
      if (setup.ready) close();
    } catch (error) {
      showInlineError(elements.connectionError, error.message);
    } finally {
      pendingButton(
        elements.saveConnectionButton,
        false,
        "验证并连接",
        "正在验证…",
      );
    }
  }

  async function disconnectApi() {
    if (updatingApiSession) return;
    showInlineError(elements.connectionError);
    try {
      const body = await updateApiSession({ method: "DELETE" });
      onApiDisconnected();
      showToast(body.warning || "已断开 API 连接");
    } catch (error) {
      showInlineError(elements.connectionError, error.message);
    }
  }

  async function startLarkLogin() {
    showInlineError(elements.larkError);
    pendingButton(
      elements.larkLoginButton,
      true,
      "登录飞书",
      "正在发起…",
    );
    try {
      const body = await api("/api/setup/lark-login", { method: "POST" });
      loginId = body.loginId;
      elements.verificationLink.href = body.verificationUrl;
      elements.verificationLink.textContent = body.verificationUrl;
      elements.larkQrCode.src = body.qrCodeDataUrl;
      elements.larkAuthPanel.classList.remove("hidden");
    } catch (error) {
      showInlineError(elements.larkError, error.message);
    } finally {
      elements.larkLoginButton.disabled =
        !setup.cli.installed || !setup.cli.configured;
      elements.larkLoginButton.textContent = larkLoginLabel();
    }
  }

  async function completeLarkLogin() {
    if (!loginId) return;
    pendingButton(
      elements.larkCompleteButton,
      true,
      "我已完成授权",
      "正在确认…",
    );
    try {
      const body = await api("/api/setup/lark-login/complete", {
        body: JSON.stringify({ loginId }),
        method: "POST",
      });
      loginId = null;
      elements.larkAuthPanel.classList.add("hidden");
      renderSetup(body);
      showToast(body.ready ? "飞书连接已就绪" : "飞书已登录，请检查权限");
      await onLarkReady();
      if (session.connected && body.ready) close();
    } catch (error) {
      showInlineError(elements.larkError, error.message);
    } finally {
      pendingButton(
        elements.larkCompleteButton,
        false,
        "我已完成授权",
        "正在确认…",
      );
    }
  }

  async function refreshLark() {
    pendingButton(
      elements.larkRefreshButton,
      true,
      "重新检测",
      "检测中…",
    );
    const body = await loadSetup();
    showToast(body.ready ? "飞书连接正常" : "飞书连接仍有未完成项");
    pendingButton(
      elements.larkRefreshButton,
      false,
      "重新检测",
      "检测中…",
    );
  }

  async function copyInitCommand() {
    try {
      await navigator.clipboard.writeText("npm run lark:init");
      showToast("已复制：npm run lark:init");
    } catch {
      showToast("请在终端运行：npm run lark:init");
    }
  }

  elements.connectionButton.addEventListener("click", () =>
    open({ focusApi: !session.connected }),
  );
  elements.closeButton.addEventListener("click", close);
  elements.saveConnectionButton.addEventListener("click", connectApi);
  elements.disconnectButton.addEventListener("click", disconnectApi);
  elements.larkLoginButton.addEventListener("click", startLarkLogin);
  elements.larkCompleteButton.addEventListener("click", completeLarkLogin);
  elements.larkRefreshButton.addEventListener("click", refreshLark);
  elements.larkInitCopyButton.addEventListener("click", copyInitCommand);
  elements.apiKeyInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") connectApi();
  });
  bindOverlayDismiss(elements.connectionDialog, {
    dismiss: close,
    isBackdrop: event => event.target === elements.connectionDialog,
  });
  bindModalKeyboard(document.querySelector("#connectionDialog [role=dialog]"), {
    isActive: () => isOpen() && !document.querySelector("dialog[open]"),
    dismiss: close,
  });

  return {
    close,
    load,
    loadSetup,
    open,
  };
}
