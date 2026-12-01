/**
 * [INPUT]: 依赖实际结果图像的 decode、加载与错误事件
 * [OUTPUT]: 在新图解码期间延续等待状态，结束后直接显示清晰新图，支持取消旧任务等待
 * [POS]: public 的共享生图反馈，仅由已知任务完成的显示层调用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const pendingImages = new WeakMap();
const decodingClass = "generation-feedback-decoding";

export function cancelGenerationReveal(image) {
  pendingImages.get(image)?.finish();
}

export function revealGenerationImage(image) {
  const source = image?.src;
  const current = pendingImages.get(image);
  if (current?.source === source) return;
  current?.finish();
  if (!source) return;

  const listener = new AbortController();
  const pending = { source, finish };
  function finish() {
    listener.abort();
    if (pendingImages.get(image) !== pending) return;
    pendingImages.delete(image);
    image.classList.remove(decodingClass);
  }

  pendingImages.set(image, pending);
  image.classList.add(decodingClass);
  if (typeof image.decode === "function") image.decode().then(finish, finish);
  else if (image.complete) finish();
  else {
    image.addEventListener("load", finish, { once: true, signal: listener.signal });
    image.addEventListener("error", finish, { once: true, signal: listener.signal });
  }
}
