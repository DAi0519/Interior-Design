/**
 * [INPUT]: 依赖文件输入、拖入区、可选预览列表和宿主的素材处理回调
 * [OUTPUT]: 提供文件选择、文件专用拖入与替换、忙碌拒绝及删除后的焦点转移
 * [POS]: 工作台素材控件共享层，格式和容量限制由业务决定
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

function handlesFileDrag(event) {
  const transfer = event.dataTransfer;
  return !event.defaultPrevented && Boolean(transfer?.files?.length || Array.from(transfer?.types ?? []).includes("Files"));
}

export function bindFileDrop({
  input, dropZone, additionalDropZones = [], dropIndicator, list, onFiles, canReplace = () => false,
  isEnabled = () => true, replaceOnPick = () => false,
}) {
  input.addEventListener("change", () => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (isEnabled()) return onFiles(files, { replace: replaceOnPick() });
  });

  for (const target of [dropZone, ...additionalDropZones]) {
    const indicator = dropIndicator ?? target;
    for (const eventName of ["dragenter", "dragover"]) {
      target.addEventListener(eventName, (event) => {
        if (!handlesFileDrag(event)) return;
        event.preventDefault();
        const enabled = isEnabled(target);
        event.dataTransfer.dropEffect = enabled ? "copy" : "none";
        indicator.classList.toggle("dragging", enabled);
      });
    }
    target.addEventListener("dragleave", (event) => {
      if (!target.contains?.(event.relatedTarget)) indicator.classList.remove("dragging");
    });
    target.addEventListener("drop", (event) => {
      indicator.classList.remove("dragging");
      if (!handlesFileDrag(event)) return;
      event.preventDefault();
      if (isEnabled(target)) return onFiles(event.dataTransfer.files, { replace: false });
    });
  }
  if (!list) return;

  for (const eventName of ["dragenter", "dragover"]) {
    list.addEventListener(eventName, (event) => {
      if (!handlesFileDrag(event)) return;
      event.preventDefault();
      const replacing = isEnabled() && canReplace();
      event.dataTransfer.dropEffect = replacing ? "copy" : "none";
      list.classList.toggle("dragging", replacing);
    });
  }
  list.addEventListener("dragleave", (event) => {
    if (!list.contains(event.relatedTarget)) list.classList.remove("dragging");
  });
  list.addEventListener("drop", (event) => {
    list.classList.remove("dragging");
    if (!handlesFileDrag(event)) return;
    event.preventDefault();
    if (isEnabled() && canReplace()) return onFiles(event.dataTransfer.files, { replace: true });
  });
}

export function focusAfterFileRemoval(list, index, fallback) {
  const neighbor = list.children[index] ?? list.lastElementChild;
  const next = neighbor?.querySelector(".reference-remove:not(:disabled)") ?? fallback;
  next?.focus({ preventScroll: true });
}
