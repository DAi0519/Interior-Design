/**
 * [INPUT]: 依赖宿主提供的原图要求、正在读取状态、已接受文件数量和单张预览
 * [OUTPUT]: 提供空闲状态、纯文字首图读取与可贴在原图上的换图提示
 * [POS]: design-system 的工作区空闲状态，任务状态继续由 task-feedback 提供
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

function readLabel({ sourceCount = 0, sourceLabel = "原图", replacementLabel = "新图" }) {
  return `正在读取${sourceCount ? replacementLabel : sourceLabel}`;
}

export function bindWorkspaceReadNotice(host) {
  const notice = host.ownerDocument.createElement("p");
  notice.className = "workspace-read-notice ds-type-caption";
  notice.setAttribute("role", "status");
  notice.hidden = true;
  host.prepend(notice);
  return ({ reading, centered = false, ...source }) => {
    const label = reading ? readLabel(source) : "";
    notice.setAttribute("data-placement", centered ? "center" : "top");
    notice.hidden = !label;
    if (notice.textContent !== label) notice.textContent = label;
  };
}

export function workspaceIdleState({ requiredSources = 0, sourceCount = 0, sourceLabel = "原图", reading = false } = {}) {
  if (reading) return { kind: "reading-source", title: readLabel({ sourceCount, sourceLabel }), actionLabel: "" };
  if (sourceCount < requiredSources) {
    return {
      kind: "awaiting-source",
      title: sourceCount ? `已添加 ${sourceCount} / ${requiredSources} 张` : `等待上传${sourceLabel}`,
      actionLabel: sourceCount ? "继续上传" : `上传${sourceLabel}`,
    };
  }
  if (sourceCount) return { kind: "source-ready", title: "原图预览", actionLabel: "" };
  return { kind: "ready", title: "等待生成", actionLabel: "" };
}

export function bindWorkspaceIdle(root, { onUpload, readNotice, previewReadNotice }) {
  const heading = root.querySelector("[data-workspace-idle-title]");
  const icon = root.querySelector("[data-workspace-idle-icon]");
  const image = root.querySelector("[data-workspace-idle-image]");
  const upload = root.querySelector("[data-workspace-idle-upload]");
  upload.addEventListener("click", onUpload);

  return function update({ source, canUpload, ...state }) {
    const settled = workspaceIdleState({ ...state, reading: false });
    const keepPreview = state.reading && source?.src && settled.kind === "source-ready";
    const { kind, title, actionLabel } = keepPreview ? settled : workspaceIdleState(state);
    if (heading.textContent !== title) heading.textContent = title;
    readNotice?.(state);
    previewReadNotice?.({ ...state, reading: Boolean(keepPreview) });
    root.dataset.workspaceIdle = kind;
    const src = kind === "source-ready" ? source?.src : null;
    image.hidden = !src;
    icon.hidden = kind !== "awaiting-source";
    if (src) {
      if (image.getAttribute("src") !== src) image.setAttribute("src", src);
      image.alt = source.alt || "已上传原图";
    } else {
      image.removeAttribute("src");
    }
    const uploadHadFocus = upload.ownerDocument.activeElement === upload;
    upload.hidden = !actionLabel || !canUpload;
    upload.textContent = actionLabel;
    if (upload.hidden && uploadHadFocus) heading.focus({ preventScroll: true });
  };
}
