/**
 * [INPUT]: 依赖便携媒体原子、批量预览复用及内存 DOM
 * [OUTPUT]: 验证独立渲染、文件名键盘操作及批量预览节点和移除行为
 * [POS]: test 的附件组件回归，不读取本地媒体或访问网络
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import { renderImagePreviews } from "../public/beta-upload.js";
import { createMediaAttachment, createMediaCaption, createMediaRemoveButton, createMediaThumbnail } from "../public/design-system/media-attachment.js";
import { FixtureElement } from "./choice-element-fixture.mjs";

function mediaDocument() {
  const observed = new Set();
  let update;
  const doc = {
    createElement: tag => new FixtureElement(tag, doc),
    createElementNS: (_namespace, tag) => new FixtureElement(tag, doc),
    defaultView: { ResizeObserver: class {
      constructor(callback) { update = callback; }
      observe(target) { observed.add(target); }
      unobserve(target) { observed.delete(target); }
    } },
  };
  return { doc, observed, resize: target => update([{ target }]) };
}

test("缩略图、附件说明和移除键可独立组装，文件名按溢出决定是否可展开", () => {
  const { doc, observed, resize } = mediaDocument();
  const thumbnail = createMediaThumbnail(doc, { src: "/样例.webp", alt: "样例空间", loading: "lazy" });
  assert.equal(thumbnail.alt, "样例空间");
  assert.equal(thumbnail.loading, "lazy");
  assert.equal(thumbnail.src, "/样例.webp");
  let removed = 0;
  const remove = createMediaRemoveButton(doc, { name: "样例.webp", onRemove: () => ++removed });
  assert.equal(remove.ariaLabel, "移除 样例.webp");
  assert.match(remove.children[0].children[0].getAttribute("href"), /icons\.svg#close$/);
  remove.click();
  assert.equal(removed, 1);
  const details = createMediaCaption(doc, { name: "样例.webp", metadata: ["8 KB", "512 × 512"], expandable: true });
  assert.equal(details.metadata.textContent, "8 KB · 512 × 512");
  assert.equal(details.hint.hidden, true);
  details.name.clientWidth = 100;
  details.name.scrollWidth = 50;
  resize(details.name);
  assert.equal(details.name.disabled, true);
  details.name.scrollWidth = 128;
  resize(details.name);
  details.name.click();
  assert.equal(details.name.ariaExpanded, "true");
  assert.equal(details.name.emit("keydown", { key: "Escape" }).stopped, true);
  assert.equal(details.name.ariaExpanded, "false");
  assert.equal(doc.activeElement, details.name);
  details.destroy();
  assert.equal(observed.size, 0);

  const preview = doc.createElement("span");
  const card = createMediaAttachment(doc, { preview, name: "样例.pdf", metadata: "PDF · 4 KB" });
  assert.deepEqual(card.item.children, [preview, card.caption]);
  assert.equal(card.remove, null);
});

test("批量样本同图复用 DOM，替换提示随状态更新并释放已删除的名称观察", () => {
  const { doc, observed } = mediaDocument();
  const list = doc.createElement("div");
  list.removeChild = node => node.remove();
  list.insertBefore = (node, anchor) => {
    const index = list.children.indexOf(anchor);
    if (index === -1) list.append(node);
    else {
      node.remove();
      list.children.splice(list.children.indexOf(anchor), 0, node);
      node.parentNode = list;
    }
  };
  const first = { name: "a.png", size: 8, previewUrl: "blob:first" };
  const second = { name: "b.png", size: 12, dataUrl: "data:image/png;base64,AAAA" };
  const positions = [];
  const options = { reuse: true, onRemove: index => positions.push(index) };
  renderImagePreviews(list, [first, second], options);
  const [firstCard, secondCard] = list.children;
  const [thumb, text, remove] = secondCard.children;
  assert.equal(thumb.src, second.dataUrl);
  assert.equal(text.children[2].hidden, true);
  assert.equal(observed.size, 2);
  renderImagePreviews(list, [second], { ...options, replaceEnabled: true });
  assert.equal(list.children[0], secondCard);
  assert.equal(text.children[2].hidden, false);
  assert.equal(observed.has(firstCard.children[1].children[0]), false);
  remove.click();
  assert.deepEqual(positions, [0]);
});
