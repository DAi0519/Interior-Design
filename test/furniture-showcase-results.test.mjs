/**
 * [INPUT]: 依赖家具成片画廊、任务参数、提示词与同步回执及可观测的最小 DOM
 * [OUTPUT]: 验证成片原序、共享信息行与真实耗时、图内下载、逐图同步控件、单批参数和旧回执兼容
 * [POS]: test 的家具成片表现层回归，使用本地回执，不调用生图服务
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { bindFurnitureGenerationDetails, bindFurnitureResultGallery, furnitureOutputs } from "../public/furniture-showcase-results.js";

function resultGalleryFixture() {
  const compared = [];
  const archives = [];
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
    addEventListener() {}
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
  }

  const root = doc.createElement("div");
  root.className = "result-gallery";
  const gallery = bindFurnitureResultGallery(root, {
    viewer: { bind: (_media, photo) => compared.push(photo) },
    describe: (_request, output) => ({ model: "Banana 2.1", metadata: output.size }),
    createSync(elements) {
      const receipts = [];
      archives.push({ ...elements, receipts });
      return { show: sync => receipts.push(sync) };
    },
  });
  return { doc, root, gallery, compared, archives };
}

test("家具成片按生成位置直接排列，每张成功图有自己的查看和下载入口", () => {
  const { root, gallery, compared, archives } = resultGalleryFixture();
  const request = { size: "2048x2048", imageCount: 3 };
  const firstSync = { generationId: "archive-first", status: "pending" };
  const thirdSync = { generationId: "archive-third", status: "failed" };
  const outputs = furnitureOutputs({ durationMs: 90000, images: [{ index: 3, url: "/third.png", sync: thirdSync },
    { index: 1, url: "/first.png", durationMs: 25000, sync: firstSync }] }, request, url => url);
  gallery.render({ request, outputs, failures: [{ index: 2, error: "请求超时" }], total: 3 });

  assert.equal(root.className, "result-gallery multiple");
  const [first, failed, third] = root.children;
  assert.deepEqual([first.className, failed.className, third.className], ["result-card", "result-card failed", "result-card"]);
  assert.equal(failed.children[1].children[0].textContent, "第 2 张失败");
  assert.deepEqual(compared.map(image => image.src), ["/first.png", "/third.png"]);
  for (const [card, index] of [[first, 1], [third, 3]]) {
    const [media, footer] = card.children;
    const [photo, save] = media.children;
    assert.equal(photo.className, "result-output-image");
    assert.equal(save.className, "result-image-download");
    assert.equal(save.attributes.get("aria-label"), `下载第 ${index} 张成片`);
    const [summary, metadata] = footer.children;
    const [identity, actions] = summary.children;
    assert.equal(identity.className, "result-card-title");
    assert.equal(identity.children[0].textContent, `Banana 2.1 · ${index}/3`);
    assert.equal(identity.children[1]?.textContent, index === 1 ? "25.0 秒" : undefined);
    assert.equal(actions.children[0].className, "result-card-sync");
    assert.equal(metadata.className, "result-card-meta");
  }
  assert.deepEqual(archives.map(archive => archive.receipts), [[firstSync], [thirdSync]]);
  assert.deepEqual(archives.map(archive => archive.status.attributes.get("role")), ["status", "status"]);
  assert.deepEqual(archives.map(archive => [archive.link.textContent, archive.retry.textContent]),
    [["飞书记录", "重试同步"], ["飞书记录", "重试同步"]]);

  const single = { size: request.size };
  const legacy = furnitureOutputs({ durationMs: 48000, images: [{ url: "/legacy.png" }] }, single, url => url);
  assert.equal(legacy[0].durationMs, 48000);
  gallery.render({ request: single, outputs: legacy, failures: [], total: 1 });
  assert.equal(root.className, "result-gallery");
  assert.equal(root.children.length, 1);
  assert.equal(root.children[0].children[0].children[0].src, "/legacy.png");
  assert.deepEqual(archives.map(archive => archive.receipts), [[firstSync, null], [thirdSync, null]]);
});

test("家具宣传图新任务显示场景选择，成片继续读取历史场景标签", async () => {
  const [page, controller] = await Promise.all([
    readFile(new URL("../public/furniture-showcase.html", import.meta.url), "utf8"),
    readFile(new URL("../public/furniture-showcase.js", import.meta.url), "utf8"),
  ]);
  assert.match(page, /<label\b[^>]*\bfor="furnitureScene"/);
  assert.match(page, /<select\b[^>]*\bid="furnitureScene"/);
  assert.doesNotMatch(page, /自动搭配/);
  assert.match(controller, /\bFURNITURE_ACTIVE_SCENES\b/);
  assert.match(controller, /sceneById\.get\(request\.resolvedScene \|\| request\.scene\)/);
});

test("家具生成参数默认折叠，按原样显示生图词并清除上一批数据", () => {
  const { doc } = resultGalleryFixture();
  const details = doc.createElement("details");
  const parameters = doc.createElement("dl");
  const prompt = doc.createElement("pre");
  const show = bindFurnitureGenerationDetails({ details, parameters, prompt });
  const actualPrompt = "  Preserve the original silhouette.\n\n保留缝线 <b>和皮革纹理</b>。\n";
  const parameterTexts = () => parameters.children.flatMap(node => node.children.length ? node.children : [node])
    .map(node => node.textContent);

  details.open = true;
  details.hidden = true;
  show([["场景", "极简影棚"], ["推理模型", undefined], ["画幅", "1:1"], ["补充要求", ""]], actualPrompt);

  assert.equal(details.open, false);
  assert.equal(details.hidden, false);
  assert.deepEqual(parameterTexts(), ["场景", "极简影棚", "画幅", "1:1"]);
  assert.equal(prompt.textContent, actualPrompt);

  details.open = true;
  show([["画幅", "16:9"]], undefined);
  assert.equal(details.open, false);
  assert.deepEqual(parameterTexts(), ["画幅", "16:9"]);
  assert.match(prompt.textContent, /提示词/);
  assert.notEqual(prompt.textContent, actualPrompt);
});

test("家具一批成片只在画廊下方显示一份生成参数", async () => {
  const page = await readFile(new URL("../public/furniture-showcase.html", import.meta.url), "utf8");
  assert.equal(Array.from(page.matchAll(/\bid="furnitureGenerationDetails"/g)).length, 1);
  assert.match(page, /id="furnitureResultGallery"[^>]*><\/div>\s*<details\b[^>]*\bid="furnitureGenerationDetails"[^>]*>[\s\S]*?<summary[^>]*>生成参数<\/summary>[\s\S]*?id="furnitureGenerationParameters"[\s\S]*?id="furnitureActualPrompt"/);
});
