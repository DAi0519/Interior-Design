/**
 * [INPUT]: 依赖宿主媒体、名称、元数据和共用叉号图标
 * [OUTPUT]: 提供独立缩略图、附件名称与说明、移除键及可组合的附件卡
 * [POS]: design-system 的便携附件呈现层，由工作台与独立项目组合
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createIcon } from "./icons.js";

const observers = new WeakMap();

function updateNameOverflow(title) {
  if (title.ariaExpanded === "true") return;
  title.disabled = !title.clientWidth || title.scrollWidth <= title.clientWidth;
}

function observeOverflow(doc, title) {
  const Observer = doc.defaultView?.ResizeObserver;
  if (!Observer) return () => {};
  if (!observers.has(doc)) {
    observers.set(doc, new Observer(entries => {
      for (const { target } of entries) updateNameOverflow(target);
    }));
  }
  const observer = observers.get(doc);
  title.disabled = true;
  observer.observe(title);
  return () => observer.unobserve(title);
}

export function createMediaThumbnail(doc, { src, alt = "", loading } = {}) {
  const thumbnail = doc.createElement("img");
  thumbnail.className = "media-thumbnail";
  thumbnail.alt = alt;
  if (loading) thumbnail.loading = loading;
  if (src) thumbnail.src = src;
  return thumbnail;
}

export function createMediaCaption(doc, { name, metadata, hint, expandable = false }) {
  const caption = doc.createElement("div");
  const title = doc.createElement(expandable ? "button" : "strong");
  const meta = doc.createElement("span");
  const note = doc.createElement("span");
  caption.className = "media-caption";
  title.textContent = title.title = name;
  meta.textContent = Array.isArray(metadata) ? metadata.filter(Boolean).join(" · ") : metadata || "";
  meta.hidden = !meta.textContent;
  note.className = "reference-replace-hint";
  note.textContent = hint || "";
  note.hidden = !hint;
  caption.append(title, meta, note);

  let destroy = () => {};
  if (expandable) {
    title.type = "button";
    title.className = "reference-name";
    title.ariaExpanded = "false";
    destroy = observeOverflow(doc, title);
    title.addEventListener("click", () => {
      title.ariaExpanded = String(title.ariaExpanded !== "true");
      if (observers.has(doc)) updateNameOverflow(title);
    });
    title.addEventListener("keydown", event => {
      if (event.key !== "Escape" || title.ariaExpanded !== "true") return;
      event.stopPropagation();
      title.ariaExpanded = "false";
      if (observers.has(doc)) updateNameOverflow(title);
    });
  }
  return { caption, name: title, metadata: meta, hint: note, destroy };
}

export function createMediaRemoveButton(doc, { name, onRemove }) {
  const remove = doc.createElement("button");
  remove.type = "button";
  remove.className = "reference-remove";
  remove.ariaLabel = `移除 ${name}`;
  remove.append(createIcon(doc, "close"));
  remove.addEventListener("click", onRemove);
  return remove;
}

export function createMediaAttachment(doc, {
  src, alt, name, metadata, hint, expandable, loading, onRemove,
  preview = createMediaThumbnail(doc, { src, alt, loading }),
}) {
  const item = doc.createElement("article");
  item.className = "reference-item media-attachment";
  const details = createMediaCaption(doc, { name, metadata, hint, expandable });
  const remove = onRemove ? createMediaRemoveButton(doc, { name, onRemove }) : null;
  item.append(preview, details.caption);
  if (remove) item.append(remove);
  return { item, preview, ...details, remove };
}
