/**
 * [INPUT]: 依赖编号、名称、可选说明、共享图标和可访问动作名称
 * [OUTPUT]: 创建共享视觉结构的只读或可定位标签及可选移除
 * [POS]: design-system 的行内引用原子，宿主管理引用数据和动作
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createIcon } from "./icons.js";

export function createIndexedChip(doc, { interactive = false, removable = false } = {}) {
  const chip = doc.createElement("span");
  const body = doc.createElement(interactive ? "button" : "span");
  const index = doc.createElement("span");
  const title = doc.createElement("span");
  const note = doc.createElement("span");
  chip.className = "ds-indexed-chip";
  body.className = "ds-indexed-chip-body";
  index.className = "ds-indexed-chip-index";
  title.className = "ds-indexed-chip-label";
  note.className = "ds-indexed-chip-note";
  note.hidden = true;
  if (interactive) {
    body.type = "button";
    index.setAttribute("aria-hidden", "true");
  }
  body.append(index, title, note);
  chip.append(body);
  if (removable) {
    const remove = doc.createElement("button");
    remove.type = "button";
    remove.className = "ds-indexed-chip-remove";
    remove.append(createIcon(doc, "close"));
    chip.append(remove);
  }
  return chip;
}

export function renderIndexedChip(chip, { index, label, note = "", labelAction, removeAction }) {
  const [body, remove] = chip.children;
  const [number, title, description] = body.children;
  const interactive = body.tagName === "BUTTON";
  for (const [node, text] of [[number, String(index)], [title, interactive ? label : ` ${label}`], [description, note]]) {
    if (node.textContent !== text) node.textContent = text;
  }
  description.hidden = !note;
  body.title = [label, note].filter(Boolean).join(" · ");
  if (interactive) {
    body.setAttribute("aria-label", labelAction || `${index} ${label}`);
    if (note) body.setAttribute("aria-description", note);
    else body.removeAttribute("aria-description");
  }
  if (remove) remove.setAttribute("aria-label", removeAction || `移除 ${label}`);
}
