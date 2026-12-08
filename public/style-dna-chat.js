/**
 * [INPUT]: 依赖 Style DNA 反推 DOM、共享上传、文件读取及附件卡、本地 API 与服务端模型和附件策略
 * [OUTPUT]: 提供按需读取的 Prompt 版本、附件读取与校验、分析轮次状态、原位置重试、草稿展示
 * [POS]: public 的 Style DNA 反推浏览器控制器，以服务端附件能力为上传单一真源并与生成控制器隔离
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindFileDrop, focusAfterFileRemoval } from "./design-system/file-drop.js";
import { createMediaAttachment } from "./design-system/media-attachment.js";
import { formatBytes, readFileAsDataUrl } from "./workbench-utils.js";

const FALLBACK_ATTACHMENT_POLICY = Object.freeze({
  accept: Object.freeze([
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "application/pdf",
  ]),
  maxBytesPerAttachment: 8 * 1024 * 1024,
  maxCount: null,
  maxTotalBytes: 20 * 1024 * 1024,
});
const PROMPT_VERSION_STORAGE_KEY = "canvas-lab-style-dna-prompt-version";

function normalizedAttachmentPolicy(input) {
  const policy = input && typeof input === "object" ? input : {};
  return {
    accept:
      Array.isArray(policy.accept) && policy.accept.length > 0
        ? [...policy.accept]
        : [...FALLBACK_ATTACHMENT_POLICY.accept],
    maxBytesPerAttachment:
      Number.isInteger(policy.maxBytesPerAttachment) &&
      policy.maxBytesPerAttachment > 0
        ? policy.maxBytesPerAttachment
        : FALLBACK_ATTACHMENT_POLICY.maxBytesPerAttachment,
    maxCount:
      Number.isInteger(policy.maxCount) && policy.maxCount > 0
        ? policy.maxCount
        : null,
    maxTotalBytes:
      Number.isInteger(policy.maxTotalBytes) && policy.maxTotalBytes > 0
        ? policy.maxTotalBytes
        : FALLBACK_ATTACHMENT_POLICY.maxTotalBytes,
  };
}

function formatAcceptedTypes(accept) {
  const labels = {
    "application/pdf": "PDF",
    "image/gif": "GIF",
    "image/jpeg": "JPEG",
    "image/png": "PNG",
    "image/webp": "WebP",
  };
  return accept.map((type) => labels[type] || type).join("、");
}

function messageElement({ content, role, error = false }) {
  const article = document.createElement("article");
  const avatar = document.createElement("div");
  const body = document.createElement("div");
  const author = document.createElement("strong");
  const copy = document.createElement("p");
  article.className = `chat-message ${role}-message`;
  avatar.className = "message-avatar";
  avatar.ariaHidden = "true";
  avatar.textContent = role === "assistant" ? "DNA" : "YOU";
  body.className = "message-body";
  author.textContent = role === "assistant" ? "反推 Agent" : "你";
  copy.textContent = content;
  if (error) {
    copy.className = "workspace-inline-error";
    copy.setAttribute("role", "alert");
  }
  body.append(author, copy);
  article.append(avatar, body);
  return article;
}

function thinkingElement() {
  const article = messageElement({ content: "正在分析风格", role: "assistant" });
  article.querySelector(".message-body > p").setAttribute("role", "status");
  return article;
}

function draftField(label, value) {
  const field = document.createElement("div");
  const title = document.createElement("span");
  const copy = document.createElement("p");
  field.className = "dna-draft-field";
  title.textContent = label;
  copy.textContent = value;
  field.append(title, copy);
  return field;
}

function draftElement(result, onCopy) {
  const dna = result.styleDna.style_dna;
  const article = messageElement({
    content: "已生成一版可迁移的 Style DNA 草稿。你可以继续指出要强化、删减或重新判断的部分。",
    role: "assistant",
  });
  const body = article.querySelector(".message-body");
  const card = document.createElement("section");
  const header = document.createElement("header");
  const title = document.createElement("strong");
  const status = document.createElement("span");
  const grid = document.createElement("div");
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  const pre = document.createElement("pre");
  const actions = document.createElement("footer");
  const metadata = document.createElement("span");
  const copyButton = document.createElement("button");
  const json = JSON.stringify(result.styleDna, null, 2);

  card.className = "dna-draft-card";
  header.className = "dna-draft-header";
  title.textContent = "Style DNA 草稿";
  status.className = "dna-draft-status";
  status.textContent = "UNPUBLISHED";
  header.append(title, status);

  grid.className = "dna-draft-grid";
  grid.append(
    draftField("整体风格", dna.overall_style),
    draftField(
      "形态与空间",
      `${dna.form_and_space.language}；${dna.form_and_space.composition}`,
    ),
    draftField(
      "材质与色彩",
      `${dna.material_and_color.materials.join("、")}；${dna.material_and_color.palette}`,
    ),
    draftField(
      "家具与细节",
      `${dna.furniture_and_details.furniture_language}；${dna.furniture_and_details.details}`,
    ),
    draftField(
      "灯光",
      `${dna.lighting.daylight}；${dna.lighting.artificial}`,
    ),
  );

  details.className = "dna-json-details";
  summary.textContent = "查看完整 JSON";
  pre.textContent = json;
  details.append(summary, pre);

  actions.className = "dna-draft-actions";
  metadata.textContent = `${result.model.label} · Prompt v${result.agent.version} · ${(result.durationMs / 1000).toFixed(1)}s · ${result.referenceAttachmentCount} 个附件`;
  copyButton.className = "copy-dna-button";
  copyButton.type = "button";
  copyButton.textContent = "复制 JSON";
  copyButton.addEventListener("click", () => onCopy(json, copyButton));
  actions.append(metadata, copyButton);

  card.append(header, grid, details, actions);
  body.append(card);
  return article;
}

export function bindStyleDnaChat({ api, onConnectionRequired, showToast }) {
  const elements = {
    chat: document.querySelector("#styleDnaChat"),
    controls: document.querySelector("#styleDnaControls"),
    dropZone: document.querySelector("#styleDnaReferenceDropZone"),
    input: document.querySelector("#styleDnaMessageInput"),
    modelAvailability: document.querySelector("#styleDnaModelAvailability"),
    modelSelect: document.querySelector("#styleDnaModelSelect"),
    promptRefreshButton: document.querySelector("#styleDnaPromptRefreshButton"),
    promptVersionNote: document.querySelector("#styleDnaPromptVersionNote"),
    promptVersionSelect: document.querySelector("#styleDnaPromptVersionSelect"),
    referenceCount: document.querySelector("#styleDnaReferenceCount"),
    referenceInput: document.querySelector("#styleDnaReferenceInput"),
    referenceList: document.querySelector("#styleDnaReferenceList"),
    resetButton: document.querySelector("#styleDnaResetButton"),
    sendButton: document.querySelector("#styleDnaSendButton"),
    thread: document.querySelector("#styleDnaThread"),
    uploadButton: document.querySelector("#styleDnaUploadButton"),
  };
  const state = {
    availability: new Map(),
    catalog: [],
    connected: false,
    attachments: [],
    messages: [],
    modelKey: "gemini3pro",
    promptVersion: Number(sessionStorage.getItem(PROMPT_VERSION_STORAGE_KEY)) || null,
    promptVersions: [],
    attachmentPolicy: normalizedAttachmentPolicy(),
    attachmentReading: false,
    attachmentIssue: "",
    retryTurn: null,
    sending: false,
    home: false,
  };
  const sendStatus = elements.chat.ownerDocument.createElement("p");
  sendStatus.id = "styleDnaSendStatus";
  sendStatus.className = "style-dna-send-status ds-type-caption";
  sendStatus.setAttribute("role", "status");
  sendStatus.hidden = true;
  elements.input.before(sendStatus);
  const followupPlaceholder = elements.input.placeholder;
  elements.promptVersionNote.setAttribute("role", "status");
  let runtimeConfigState = "idle";

  function setPromptVersion(version) {
    state.promptVersion = Number.isInteger(version) && version > 0
      ? version
      : null;
    if (state.promptVersion) {
      sessionStorage.setItem(
        PROMPT_VERSION_STORAGE_KEY,
        String(state.promptVersion),
      );
    } else {
      sessionStorage.removeItem(PROMPT_VERSION_STORAGE_KEY);
    }
  }

  function renderPromptVersions(defaultVersion = null) {
    const versions = [...state.promptVersions].sort(
      (left, right) => right.version - left.version,
    );
    if (!versions.some((entry) => entry.version === state.promptVersion)) {
      setPromptVersion(
        versions.find((entry) => entry.version === defaultVersion)?.version ||
        versions[0]?.version ||
        null,
      );
    }
    elements.promptVersionSelect.replaceChildren(
      ...versions.map((entry) => {
        const option = document.createElement("option");
        option.value = String(entry.version);
        option.selected = entry.version === state.promptVersion;
        option.textContent = `${entry.name} · v${entry.version}`;
        return option;
      }),
    );
    elements.promptVersionSelect.disabled = versions.length === 0;
    elements.promptVersionNote.textContent =
      versions.length > 0
        ? ""
        : "飞书中没有可测试的已上架 Prompt 版本。";
    elements.promptVersionNote.classList.toggle("error", versions.length === 0);
    elements.promptVersionNote.hidden = versions.length > 0;
    syncSendState();
  }

  function setPromptRefreshPending(pending) {
    elements.promptRefreshButton.disabled = pending;
    elements.promptRefreshButton.toggleAttribute("aria-busy", pending);
    elements.promptRefreshButton.querySelector("[data-refresh-label]").textContent =
      pending ? "刷新中" : "刷新";
  }

  async function loadRuntimeConfig({ forceRefresh = false } = {}) {
    if (runtimeConfigState === "loading") return;
    runtimeConfigState = "loading";
    setPromptRefreshPending(true);
    try {
      const config = await api(
        forceRefresh
          ? "/api/style-dna-reverse/config/refresh"
          : "/api/style-dna-reverse/config",
        forceRefresh ? { method: "POST" } : undefined,
      );
      state.attachmentPolicy = normalizedAttachmentPolicy(
        config.referenceAttachment,
      );
      state.promptVersions = Array.isArray(config.promptAgent?.versions)
        ? config.promptAgent.versions
        : [];
      elements.referenceInput.accept = state.attachmentPolicy.accept.join(",");
      renderPromptVersions(config.promptAgent?.defaultVersion);
      renderAttachments();
      if (forceRefresh) {
        showToast(`Prompt 版本已更新 · ${state.promptVersions.length} 个可选`);
      }
    } catch (error) {
      state.promptVersions = [];
      renderPromptVersions();
      elements.promptVersionNote.textContent = `反推配置读取失败：${error.message}`;
    } finally {
      runtimeConfigState = "checked";
      setPromptRefreshPending(false);
    }
  }

  function selectedModel() {
    return state.catalog.find((model) => model.key === state.modelKey);
  }

  function renderModels() {
    const options = state.catalog.map((model) => {
      const live = state.availability.get(model.id);
      const selectable = live ? live.selectable : model.imageInput;
      const option = document.createElement("option");
      option.value = model.key;
      option.disabled = !selectable;
      option.selected = model.key === state.modelKey;
      option.textContent = `${model.shortLabel}${live?.reason ? ` · ${live.reason}` : ""}`;
      return option;
    });
    elements.modelSelect.replaceChildren(...options);
    syncSendState();
  }

  function renderAttachments() {
    const { maxCount } = state.attachmentPolicy;
    elements.referenceCount.textContent =
      maxCount === null
        ? `${state.attachments.length} 个附件`
        : `${state.attachments.length} / ${maxCount}`;
    elements.uploadButton.classList.toggle(
      "hidden",
      maxCount !== null && state.attachments.length >= maxCount,
    );
    elements.referenceList.replaceChildren(
      ...state.attachments.map((attachment, index) => {
        const doc = elements.referenceList.ownerDocument;
        const isImage = attachment.type.startsWith("image/");
        let preview;
        if (!isImage) {
          preview = doc.createElement("span");
          preview.className = "reference-file-icon";
          preview.textContent = "PDF";
          preview.ariaHidden = "true";
        }
        const card = createMediaAttachment(doc, {
          preview, src: attachment.dataUrl, name: attachment.name,
          metadata: [isImage ? "" : "PDF", formatBytes(attachment.size)],
          onRemove() {
            state.attachments = state.attachments.filter(entry => entry.id !== attachment.id);
            renderAttachments();
            focusAfterFileRemoval(elements.referenceList, index, elements.referenceInput);
          },
        });
        if (isImage) {
          card.item.dataset.chatAttachment = "";
          card.remove.dataset.chatAttachmentRemove = "";
        }
        return card.item;
      }),
    );
    syncSendState();
  }

  function rejectAttachment(message) {
    state.attachmentIssue = message;
    syncSendState();
  }

  async function addFiles(fileList) {
    const incoming = Array.from(fileList);
    const { accept, maxBytesPerAttachment, maxCount, maxTotalBytes } =
      state.attachmentPolicy;
    const remaining =
      maxCount === null
        ? incoming.length
        : maxCount - state.attachments.length;
    if (maxCount !== null && remaining <= 0) {
      rejectAttachment(`最多添加 ${maxCount} 个参考附件`);
      return;
    }
    const accepted = incoming.slice(0, remaining);
    if (maxCount !== null && incoming.length > remaining) {
      showToast(
        `本次只添加前 ${remaining} 个，当前接口最多支持 ${maxCount} 个附件`,
      );
    }
    const acceptedTypes = new Set(accept);
    for (const file of accepted) {
      if (!acceptedTypes.has(file.type)) {
        rejectAttachment(
          `${file.name} 格式不支持。请选择 ${formatAcceptedTypes(accept)} 文件。`,
        );
        return;
      }
      if (file.size > maxBytesPerAttachment) {
        rejectAttachment(
          `${file.name} 超过单文件 ${formatBytes(maxBytesPerAttachment)} 限制。`,
        );
        return;
      }
    }
    const totalBytes = [...state.attachments, ...accepted].reduce(
      (total, file) => total + file.size,
      0,
    );
    if (totalBytes > maxTotalBytes) {
      rejectAttachment(
        `附件合计不能超过 ${formatBytes(maxTotalBytes)}。`,
      );
      return;
    }
    state.attachmentReading = true;
    state.attachmentIssue = "";
    syncSendState();
    try {
      const attachments = await Promise.all(
        accepted.map(async (file) => ({
          dataUrl: await readFileAsDataUrl(file),
          id: crypto.randomUUID(),
          name: file.name,
          size: file.size,
          type: file.type,
        })),
      );
      state.attachments.push(...attachments);
      renderAttachments();
    } catch (error) {
      state.attachmentIssue = error.message;
    } finally {
      state.attachmentReading = false;
      syncSendState();
    }
  }

  function scrollToLatest() {
    window.requestAnimationFrame(() => {
      elements.thread.scrollTop = elements.thread.scrollHeight;
    });
  }

  function resizeComposerInput() {
    const styles = window.getComputedStyle(elements.input);
    const minHeight = Number.parseFloat(styles.minHeight) || 36;
    const maxHeight = Number.parseFloat(styles.maxHeight) || 160;
    if (!elements.input.value) {
      elements.input.style.height = `${minHeight}px`;
      elements.input.style.overflowY = "hidden";
      return;
    }
    elements.input.style.height = "auto";
    const naturalHeight = elements.input.scrollHeight;
    const nextHeight = Math.min(
      Math.max(naturalHeight, minHeight),
      maxHeight,
    );
    elements.input.style.height = `${nextHeight}px`;
    elements.input.style.overflowY =
      naturalHeight > maxHeight ? "auto" : "hidden";
  }

  async function copyJson(json, button) {
    await navigator.clipboard.writeText(json);
    button.textContent = "已复制";
    window.setTimeout(() => {
      button.textContent = "复制 JSON";
    }, 1600);
  }

  function sendIssue() {
    if (!state.connected) return "请先连接公司 API";
    if (!Number.isInteger(state.promptVersion)) return "请先选择已上架的 Prompt 版本";
    const hasDraftContext = state.messages.some(
      (message) => message.role === "assistant",
    );
    if (!state.attachments.length && !hasDraftContext) return "请先添加风格参考附件";
    if (!state.attachments.length && !elements.input.value.trim()) return "请输入要继续调整的内容";
    const model = selectedModel();
    const live = model && state.availability.get(model.id);
    if (!model || (live && !live.selectable)) return "请选择可用的多模态模型";
    return "";
  }

  function syncSendState() {
    const busy = state.sending || state.attachmentReading;
    const hasInput = state.attachments.length > 0 || Boolean(elements.input.value.trim());
    const { maxCount } = state.attachmentPolicy;
    const issue = busy ? "" : sendIssue();
    const inputIssue = state.attachmentIssue || (hasInput ? issue : "");
    const feedback = state.attachmentReading
      ? "正在读取参考附件"
      : inputIssue;
    elements.input.placeholder = !state.attachments.length && !state.messages.length
      ? "先添加风格参考附件" : followupPlaceholder;
    elements.sendButton.disabled = busy || !hasInput || (state.home && Boolean(issue));
    elements.referenceInput.disabled = busy || (maxCount !== null && state.attachments.length >= maxCount);
    elements.resetButton.hidden = !hasInput && !state.messages.length && !state.retryTurn && !state.sending;
    elements.resetButton.disabled = busy;
    elements.referenceList.querySelectorAll(".reference-remove").forEach(button => { button.disabled = busy; });
    elements.referenceList.setAttribute("aria-busy", String(state.attachmentReading));
    elements.sendButton.setAttribute("aria-label", state.sending ? "分析中" : "发送");
    elements.sendButton.setAttribute("aria-busy", String(state.sending));
    sendStatus.hidden = !feedback;
    sendStatus.classList.toggle("workspace-inline-error", Boolean(!state.attachmentReading && inputIssue));
    if (sendStatus.textContent !== feedback) sendStatus.textContent = feedback;
    if (sendStatus.hidden) elements.sendButton.removeAttribute("aria-describedby");
    else elements.sendButton.setAttribute("aria-describedby", sendStatus.id);
  }

  async function send() {
    if (state.sending || state.attachmentReading) return;
    if (!state.connected) {
      onConnectionRequired();
      return;
    }
    const issue = sendIssue();
    if (issue) {
      syncSendState();
      return;
    }

    const content = elements.input.value.trim();
    const messageContent =
      content || `已上传 ${state.attachments.length} 个风格参考附件`;
    const userMessage = { content: messageContent, role: "user" };
    const signature = JSON.stringify([content, ...state.attachments.map(({ id }) => id)]);
    const requestMessages = [...state.messages, userMessage].slice(-19);
    const pending = thinkingElement();
    state.sending = true;
    state.attachmentIssue = "";
    syncSendState();
    elements.input.value = "";
    resizeComposerInput();
    if (state.retryTurn?.signature === signature) state.retryTurn.feedback.replaceWith(pending);
    else elements.thread.append(messageElement(userMessage), pending);
    state.retryTurn = null;
    scrollToLatest();

    try {
      const result = await api("/api/style-dna-reverse", {
        body: JSON.stringify({
          messages: requestMessages,
          modelKey: state.modelKey,
          promptVersion: state.promptVersion,
          referenceAttachments: state.attachments.map(
            ({ dataUrl, name, size, type }) => ({ dataUrl, name, size, type }),
          ),
        }),
        method: "POST",
      });
      state.messages = [
        ...requestMessages,
        { content: JSON.stringify(result.styleDna), role: "assistant" },
      ].slice(-20);
      state.attachments = [];
      renderAttachments();
      pending.replaceWith(draftElement(result, copyJson));
      scrollToLatest();
    } catch (error) {
      const feedback = messageElement({
        content: `这次没有完成。${error.message}`,
        role: "assistant", error: true,
      });
      pending.replaceWith(feedback);
      state.retryTurn = { signature, feedback };
      if (!elements.input.value) elements.input.value = content;
      resizeComposerInput();
    } finally {
      state.sending = false;
      syncSendState();
    }
  }

  function reset() {
    state.messages = [];
    state.attachments = [];
    state.attachmentIssue = "";
    state.retryTurn = null;
    renderAttachments();
    elements.thread.replaceChildren();
    elements.input.value = "";
    resizeComposerInput();
    syncSendState();
    elements.input.focus();
  }

  elements.modelSelect.addEventListener("change", (event) => {
    state.modelKey = event.target.value;
    renderModels();
  });
  elements.promptVersionSelect.addEventListener("change", (event) => {
    setPromptVersion(Number(event.target.value));
    syncSendState();
  });
  elements.promptRefreshButton.addEventListener("click", () => {
    void loadRuntimeConfig({ forceRefresh: true });
  });
  bindFileDrop({ input: elements.referenceInput, dropZone: elements.dropZone, onFiles: addFiles,
    isEnabled: () => !state.attachmentReading && !state.sending });
  elements.resetButton.addEventListener("click", reset);
  elements.sendButton.addEventListener("click", send);
  elements.input.addEventListener("input", () => {
    resizeComposerInput();
    syncSendState();
  });
  elements.input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      void send();
    }
  });
  return {
    setAvailability(models) {
      state.availability = new Map(models.map((model) => [model.id, model]));
      const selected = selectedModel();
      if (!state.availability.get(selected?.id)?.selectable) {
        const fallback = models.find((model) => model.selectable);
        if (fallback) state.modelKey = fallback.key;
      }
      const availableCount = models.filter((model) => model.selectable).length;
      elements.modelAvailability.textContent = state.connected
        ? `${availableCount} / ${models.length} 可选`
        : "等待连接";
      elements.modelAvailability.classList.toggle(
        "ready",
        state.connected && availableCount > 0,
      );
      renderModels();
    },
    setCatalog(models) {
      state.catalog = models;
      if (!state.catalog.some((model) => model.key === state.modelKey)) {
        state.modelKey = state.catalog.find((model) => model.imageInput)?.key || "";
      }
      renderModels();
    },
    setConnected(connected) {
      state.connected = connected;
      elements.modelAvailability.textContent = connected
        ? "检查模型中"
        : "等待连接";
      elements.modelAvailability.classList.toggle("ready", connected);
      syncSendState();
    },
    setVisible(visible, { home = false } = {}) {
      state.home = home && visible;
      elements.controls.classList.toggle("hidden", !visible);
      elements.chat.classList.toggle("hidden", !visible);
      syncSendState();
      if (visible) {
        if (runtimeConfigState === "idle") void loadRuntimeConfig();
        resizeComposerInput();
        scrollToLatest();
      }
    },
  };
}
