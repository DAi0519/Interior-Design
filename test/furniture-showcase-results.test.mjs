/**
 * [INPUT]: 依赖家具成片画廊、任务参数、提示词与同步回执及可观测的最小 DOM
 * [OUTPUT]: 验证共享成片原序、无批次规格底栏、图内下载、逐图同步和复用、全部参数和实际生图词及旧回执兼容
 * [POS]: test 的家具成片表现层回归，使用本地回执，不调用生图服务
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { bindFurnitureResultGallery, furnitureOutputs } from "../public/furniture-showcase-results.js";

function resultGalleryFixture() {
  const compared = [];
  const archives = [];
  const reuses = [];
  const doc = { createElement: tag => new Element(tag) };
  class Element {
    className = "";
    children = [];
    attributes = new Map();
    ownerDocument = doc;
    classList = {
      add: name => this.classList.toggle(name, true),
      toggle: (name, present) => {
        const classes = new Set(this.className.split(/\s+/).filter(Boolean));
        if (present) classes.add(name);
        else classes.delete(name);
        this.className = [...classes].join(" ");
      },
    };
    constructor(tag) { this.tag = tag; }
    setAttribute(name, value) { this.attributes.set(name, value); }
    listeners = new Map();
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    click() { this.listeners.get("click")?.(); }
    querySelector(selector) {
      const [first, ...rest] = selector.split(" ");
      const matches = node => first.startsWith(".") ? node.className.split(" ").includes(first.slice(1)) : node.tag === first;
      const descendants = nodes => nodes.flatMap(node => [node, ...descendants(node.children)]);
      const match = descendants(this.children).find(matches);
      return rest.length ? match?.querySelector(rest.join(" ")) ?? null : match ?? null;
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
  }

  const root = doc.createElement("div");
  root.className = "result-gallery";
  const gallery = bindFurnitureResultGallery(root, {
    viewer: { bind: (_media, photo) => compared.push(photo) },
    modelLabel: () => "Banana 2.1",
    onReuse: () => reuses.push("reuse"),
    createSync(elements) {
      const receipts = [];
      archives.push({ ...elements, receipts });
      return { show: sync => receipts.push(sync) };
    },
  });
  return { root, gallery, compared, archives, reuses };
}

test("家具成片按生成位置直接排列，每张成功图有自己的查看和下载入口", () => {
  const { root, gallery, compared, archives, reuses } = resultGalleryFixture();
  const request = { size: "2000x2000", imageCount: 3, outputFormat: "png", ratio: "1:1", sourceKind: "model",
    resolvedScene: "wood_dining_room", view: "front", viewHeight: "eye_level", front: 0, composition: "environment",
    lighting: "warm_light", directorModelLabel: "测试导演", requirements: "用户提交要求" };
  const firstOutput = { metadata: { actualOutputWidth: 2048, actualOutputHeight: 2048 } };
  const thirdOutput = { metadata: { actualOutputWidth: 1920, actualOutputHeight: 1920 } };
  const finalPrompt = "  原样发送的完整提示词 <b>包含相机</b>。\n";
  const firstSync = { generationId: "archive-first", status: "pending" };
  const thirdSync = { generationId: "archive-third", status: "failed" };
  const outputs = furnitureOutputs({ durationMs: 90000, upstream: { metadata: { fileName: "原始家具.png", requestedSize: request.size,
    director: { asset: { version: 6 } } } }, images: [{ index: 3, url: "/third.png", sync: thirdSync, upstream: thirdOutput },
    { index: 1, url: "/first.png", durationMs: 25000, sync: firstSync, upstream: firstOutput }] }, request, url => url);
  gallery.render({ request, outputs, failures: [{ index: 2, error: "请求超时" }], total: 3, prompt: finalPrompt });

  assert.equal(root.className, "result-gallery multiple");
  assert.equal(root.children.length, 3);
  const [first, failed, third] = root.children;
  assert.deepEqual([first.className, failed.className, third.className], ["result-card", "result-card failed", "result-card"]);
  assert.equal(failed.children[1].children[0].textContent, "第 2 张失败");
  assert.deepEqual(compared.map(image => image.src), ["/first.png", "/third.png"]);
  for (const [card, index] of [[first, 1], [third, 3]]) {
    const [media, footer] = card.children;
    assert.equal(footer.tag, "footer");
    assert.match(footer.className, /\bresult-receipt\b/);
    const [photo, save] = media.children;
    assert.equal(photo.className, "result-output-image");
    assert.equal(save.className, "result-image-download");
    assert.equal(save.attributes.get("aria-label"), `下载第 ${index} 张成片`);
    const [summary, disclosure] = footer.children;
    const [identity, actions] = summary.children;
    assert.equal(identity.className, "result-card-title");
    assert.equal(identity.children[0].textContent, `Banana 2.1 · 第 ${index} 张`);
    assert.equal(identity.children[1]?.textContent, index === 1 ? "25.0 秒" : undefined);
    assert.equal(actions.children[0].className, "result-card-sync");
    assert.equal(disclosure.tag, "details");
    assert.equal(disclosure.querySelector("summary").textContent, "全部参数");
    assert.equal(disclosure.querySelector("pre").textContent, finalPrompt);
    const cells = disclosure.querySelector("dl").children.map(child => child.textContent);
    const parameters = Object.fromEntries(cells.filter((_, i) => i % 2 === 0).map((label, i) => [label, cells[i * 2 + 1]]));
    assert.equal(parameters.出图模型, "Banana 2.1");
    assert.equal(parameters.场景, "原木餐厅");
    assert.equal(parameters.镜头, "正面 · 平视");
    assert.equal(parameters.参考图, "原始家具.png");
    assert.equal(parameters.补充要求, "用户提交要求");
    assert.equal(parameters.导演提示词版本, "v6");
    assert.equal(parameters.请求尺寸, "2000 × 2000");
    assert.equal(parameters.画幅, "1:1");
    assert.equal(parameters.格式, "PNG");
    assert.equal(disclosure.querySelector(".result-receipt-specs").textContent, index === 1 ? "2048 × 2048" : "1920 × 1920");
    actions.querySelector(".result-reuse-button").click();
  }
  assert.deepEqual(reuses, ["reuse", "reuse"]);
  assert.deepEqual(archives.map(archive => archive.receipts), [[firstSync], [thirdSync]]);
  assert.deepEqual(archives.map(archive => archive.status.attributes.get("role")), ["status", "status"]);
  assert.deepEqual(archives.map(archive => [archive.link.textContent, archive.retry.textContent]),
    [["飞书记录", "重试同步"], ["飞书记录", "重试同步"]]);

  const single = { size: request.size };
  const legacy = furnitureOutputs({ durationMs: 48000, images: [{ url: "/legacy.png" }] }, single, url => url);
  assert.equal(legacy[0].durationMs, 48000);
  assert.equal(legacy[0].size, undefined);
  gallery.render({ request: single, outputs: legacy, failures: [], total: 1 });
  assert.equal(root.className, "result-gallery");
  assert.equal(root.children.length, 1);
  assert.equal(root.children[0].children[0].children[0].src, "/legacy.png");
  assert.equal(root.querySelector("pre"), null);
  assert.deepEqual(root.querySelector("dl").children.map(child => child.textContent), ["出图模型", "Banana 2.1"]);
  assert.deepEqual(archives.map(archive => archive.receipts), [[firstSync, null], [thirdSync, null]]);
});

test("家具宣传图新任务显示场景选择，旧场景可复用至当前配置", async () => {
  const [page, controller] = await Promise.all([
    readFile(new URL("../public/furniture-showcase.html", import.meta.url), "utf8"),
    readFile(new URL("../public/furniture-showcase.js", import.meta.url), "utf8"),
  ]);
  assert.match(page, /<label\b[^>]*\bfor="furnitureScene"/);
  assert.match(page, /<select\b[^>]*\bid="furnitureScene"/);
  assert.doesNotMatch(page, /自动搭配/);
  assert.match(controller, /\bFURNITURE_ACTIVE_SCENES\b/);
  assert.match(controller, /sceneById\.get\(request\.resolvedScene\) \?\? sceneById\.get\(request\.scene\)/);
});
