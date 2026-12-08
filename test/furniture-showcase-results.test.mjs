/**
 * [INPUT]: 依赖家具成片画廊、任务参数、提示词与同步回执及可观测的最小 DOM
 * [OUTPUT]: 验证 GLB 视角选择与历史机位复用、多场景和多模型的成片与失败原序、逐图规格、下载、同步及旧提示词回执
 * [POS]: test 的家具成片表现层回归，使用本地回执，不调用生图服务
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { bindFurnitureShowcaseCamera } from "../public/furniture-showcase-camera.js";
import { bindFurnitureResultGallery, furnitureOutputs } from "../public/furniture-showcase-results.js";

function resultGalleryFixture() {
  const compared = [];
  const archives = [];
  const reuses = [];
  const doc = {
    createElement: tag => new Element(tag),
    createElementNS: (namespaceURI, tag) => Object.assign(new Element(tag), { namespaceURI }),
  };
  class Element {
    className = "";
    children = [];
    attributes = new Map();
    dataset = {};
    ownerDocument = doc;
    style = { setProperty() {} };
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

function loadResultImage(card, naturalWidth, naturalHeight) {
  const image = card.querySelector(".result-output-image");
  Object.assign(image, { naturalWidth, naturalHeight });
  image.listeners.get("load")();
}

test("家具成片按生成位置直接排列，每张成功图有自己的查看和下载入口", () => {
  const { root, gallery, compared, archives, reuses } = resultGalleryFixture();
  const request = { size: "2000x2000", imageCount: 3, outputFormat: "png", ratio: "1:1", sourceKind: "model",
    resolvedScene: "wood_dining_room", view: "front", viewHeight: "eye_level", front: 0,
    composition: "detail", detailTarget: "旧任务的扶手细节",
    lighting: "warm_light", directorModelLabel: "测试导演", requirements: "用户提交要求" };
  const firstOutput = { metadata: { actualOutputWidth: 2048, actualOutputHeight: 2048 } };
  const thirdOutput = { metadata: { actualOutputWidth: 1920, actualOutputHeight: 1920 } };
  const finalPrompt = "  原样发送的完整提示词 <b>包含相机</b>。\n";
  const firstSync = { generationId: "archive-first", status: "pending" };
  const thirdSync = { generationId: "archive-third", status: "failed" };
  const outputs = furnitureOutputs({ durationMs: 90000, upstream: { metadata: { fileName: "原始家具.png", requestedSize: request.size,
    originalWidth: 1472, originalHeight: 896,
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
    loadResultImage(card, index === 1 ? 2048 : 1920, index === 1 ? 2048 : 1920);
    assert.equal(disclosure.querySelector("pre").textContent, finalPrompt);
    const cells = disclosure.querySelector("dl").children.map(child => child.textContent);
    const parameters = Object.fromEntries(cells.filter((_, i) => i % 2 === 0).map((label, i) => [label, cells[i * 2 + 1]]));
    assert.equal(parameters.请求模型, "Banana 2.1");
    assert.equal(parameters.场景, "原木餐厅");
    assert.equal(parameters.镜头, "正面 · 平视");
    assert.equal(parameters.构图, undefined);
    assert.equal(parameters.细节目标, undefined);
    assert.equal(parameters.参考图, "原始家具.png");
    assert.equal(parameters.原图尺寸, "1472 × 896");
    assert.equal(parameters.补充要求, "用户提交要求");
    assert.equal(parameters.导演提示词版本, "v6");
    assert.equal(parameters.请求尺寸, "2000 × 2000");
    assert.equal(parameters.画幅, "1:1");
    assert.equal(parameters.请求格式, "PNG");
    assert.equal(parameters.格式, undefined, "旧的远端回执没有确认实际格式");
    assert.equal(disclosure.querySelector(".result-receipt-specs").textContent, index === 1 ? "1:1 · 2048 × 2048" : "1:1 · 1920 × 1920");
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
  assert.deepEqual(root.querySelector("dl").children.map(child => child.textContent),
    ["请求模型", "Banana 2.1", "画幅", "未读取", "成图尺寸", "未读取", "请求尺寸", "2000 × 2000"]);
  assert.deepEqual(archives.map(archive => archive.receipts), [[firstSync, null], [thirdSync, null]]);
});

test("家具宣传图新任务显示场景选择，旧场景可复用至当前配置", async () => {
  const [page, controller, scenes] = await Promise.all([
    readFile(new URL("../public/furniture-showcase.html", import.meta.url), "utf8"),
    readFile(new URL("../public/furniture-showcase.js", import.meta.url), "utf8"),
    readFile(new URL("../public/furniture-showcase-scenes.js", import.meta.url), "utf8"),
  ]);
  assert.match(page, /<div\b[^>]*\bid="furnitureScene"/);
  assert.doesNotMatch(page, /自动搭配/);
  assert.doesNotMatch(page, /景别|细节目标/);
  assert.match(page, /id="furnitureView"/);
  assert.doesNotMatch(page, /furnitureViewHeight|furnitureFront|机位高度|模型正面校正/);
  assert.match(page, /PNG \/ JPEG \/ WebP ≤ 20 MiB/);
  assert.doesNotMatch(page, /\b8\s*M(?:i)?B\b/);
  assert.match(controller, /scenePicker\.restore\(request\)/);
  assert.doesNotMatch(controller, /\b(?:frozenComposition|composition|detailTarget)\b/);
  assert.match(scenes, /\bFURNITURE_ACTIVE_SCENES\b/);
  assert.match(scenes, /sceneById\.has\(request\.resolvedScene\) \? request\.resolvedScene : request\.scene/);
});

test("GLB 只通过视角选择器设置机位，复用时能恢复旧的高度与朝向", context => {
  const document = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { createElement: () => ({}) } });
  context.after(() => {
    if (document) Object.defineProperty(globalThis, "document", document);
    else delete globalThis.document;
  });
  const view = {
    replaceChildren(...options) { this.value = (options.find(option => option.selected) ?? options[0]).value; },
  };
  const camera = bindFurnitureShowcaseCamera({ view });
  const asset = { kind: "model" };
  camera.restore(asset);
  assert.deepEqual(camera.value(asset), { view: "front_left_45", viewHeight: "eye_level", front: 0 });
  camera.restore(asset, { view: "front_right_45", viewHeight: "slight_top_down", front: 180 });
  assert.deepEqual(camera.value(asset), { view: "front_right_45", viewHeight: "slight_top_down", front: 180 });
  const freeView = { yaw: 60, pitch: 25 };
  camera.restore(asset, { view: "custom", front: 90, freeView });
  assert.deepEqual(camera.value(asset), { view: "custom", viewHeight: null, front: 90, freeView });
});

test("家具成片回执区分 512 档与实际像素尺寸", () => {
  const { root, gallery } = resultGalleryFixture();
  const request = { modelKey: "banana2", ratio: "16:9", resolution: "512", size: "688x384", outputFormat: "png" };
  const imageUrl = "data:image/png;base64,iVBORw0KGgoAAAAN";
  const outputs = furnitureOutputs({ images: [{ url: imageUrl, modelLabel: "Banana 2" }],
    upstream: { metadata: { actualOutputWidth: 688, actualOutputHeight: 384, requestedSize: request.size } } }, request, url => url);
  gallery.render({ request, outputs, failures: [], total: 1 });
  assert.equal(root.querySelector(".result-receipt-specs").textContent, "PNG");
  loadResultImage(root.children[0], 640, 360);
  assert.equal(root.querySelector(".result-receipt-specs").textContent, "16:9 · 640 × 360 · PNG");
  const cells = root.querySelector("dl").children.map(child => child.textContent);
  assert.deepEqual(cells, ["请求模型", "Banana 2", "画幅", "16:9", "成图尺寸", "640 × 360", "格式", "PNG",
    "请求尺寸", "688 × 384", "请求档位", "512", "请求格式", "PNG"]);
});

test("家具多模型按原序展示，成功和失败使用各自的模型与规格", () => {
  const { root, gallery, archives } = resultGalleryFixture();
  const request = { modelKeys: ["gptImage26Flare", "seedream55", "banana21"], imageCount: 1,
    totalImages: 3, ratio: "1:1", quality: "high", size: "2048x2048", outputFormat: "png" };
  const firstSync = { generationId: "flare", status: "pending" };
  const lastSync = { generationId: "banana", status: "success" };
  const failures = [{ index: 2, modelKey: "seedream55", modelLabel: "Seedream 5.5", error: "请求超时" }];
  const outputs = furnitureOutputs({ durationMs: 100000, failures, images: [
    { index: 3, modelKey: "banana21", modelLabel: "Banana 2.1", quality: null, url: "/banana.png", sync: lastSync,
      upstream: { metadata: { actualOutputWidth: 2100, actualOutputHeight: 2100, requestedSize: "2048x2048" } } },
    { index: 1, modelKey: "gptImage26Flare", modelLabel: "GPT Image 2.6 Flare", quality: "high", url: "/flare.png", sync: firstSync,
      upstream: { metadata: { actualOutputWidth: 2048, actualOutputHeight: 2048, requestedSize: "2048x2048" } } },
  ], comparisonImages: { banana21: { dataUrl: "/banana-reference.png" } } }, request, url => url);
  assert.ok(outputs.every(output => output.durationMs === null));
  gallery.render({ request, outputs, failures, total: request.totalImages, prompt: "共享提示词",
    comparisonImage: { dataUrl: "/flare-reference.png" } });
  const [first, failed, last] = root.children;
  assert.equal(first.querySelector(".result-card-title strong").textContent, "GPT Image 2.6 Flare · 第 1 张");
  assert.equal(failed.querySelector("strong").textContent, "Seedream 5.5 · 第 2 张失败");
  assert.equal(failed.querySelector("p").textContent, "请求超时");
  assert.equal(last.querySelector(".result-card-title strong").textContent, "Banana 2.1 · 第 3 张");
  assert.equal(first.querySelector(".result-before-image").src, "/flare-reference.png");
  assert.equal(last.querySelector(".result-before-image").src, "/banana-reference.png");
  loadResultImage(first, 2048, 2048);
  loadResultImage(last, 2100, 2100);
  assert.equal(first.querySelector(".result-receipt-specs").textContent, "1:1 · 2048 × 2048");
  assert.equal(last.querySelector(".result-receipt-specs").textContent, "1:1 · 2100 × 2100");
  for (const [card, model] of [[first, "GPT Image 2.6 Flare"], [last, "Banana 2.1"]]) {
    const cells = card.querySelector("dl").children.map(child => child.textContent);
    assert.deepEqual(cells.slice(0, 2), ["请求模型", model]);
    assert.equal(cells.includes("high"), card === first);
    assert.ok(cells.includes("每模型张数"));
    assert.equal(card.querySelector("pre").textContent, "共享提示词");
  }
  assert.deepEqual(archives.map(archive => archive.receipts), [[firstSync], [lastSync]]);
});

test("多场景逐图展示对应场景、最终提示词和飞书回执", () => {
  const { root, gallery, archives } = resultGalleryFixture();
  const request = { scenes: ["minimal_studio", "natural_outdoors"], scene: "minimal_studio", resolvedScene: "minimal_studio",
    modelKeys: ["banana21", "seedream5Pro"], imageCount: 1, totalImages: 4, directorModelLabel: "已选推理" };
  const studio = { scene: "minimal_studio", resolvedScene: "minimal_studio" };
  const outdoors = { scene: "natural_outdoors", resolvedScene: "natural_outdoors" };
  const banana = { modelKey: "banana21", modelLabel: "Banana 2.1" };
  const seedream = { modelKey: "seedream5Pro", modelLabel: "Seedream 5.0 Pro" };
  const failures = [{ ...outdoors, ...banana, index: 3, error: "请求超时" }];
  const studioSync = { generationId: "studio-ban", status: "success" };
  const outdoorSync = { generationId: "outdoor-seed", status: "pending" };
  const result = { images: [
    { ...outdoors, ...seedream, index: 4, url: "/outdoor-seed.png", sync: outdoorSync },
    { ...studio, ...seedream, index: 2, url: "/studio-seed.png" },
    { ...studio, ...banana, index: 1, url: "/studio-ban.png", sync: studioSync },
  ], failures, sceneReceipts: {
    minimal_studio: { prompt: "影棚最终词", director: { model: { label: "影棚推理" }, asset: { version: 9 } } },
    natural_outdoors: { prompt: "户外最终词", director: { model: { label: "户外推理" }, asset: { version: 10 } } },
  } };
  const outputs = furnitureOutputs(result, request, url => url);
  gallery.render({ request, outputs, failures, total: request.totalImages, prompt: "旧批次词" });
  const [first, second, failed, last] = root.children;
  assert.equal(first.querySelector("strong").textContent, "极简影棚 · Banana 2.1 · 第 1 张");
  assert.equal(second.querySelector("strong").textContent, "极简影棚 · Seedream 5.0 Pro · 第 2 张");
  assert.equal(failed.querySelector("strong").textContent, "自然户外 · Banana 2.1 · 第 3 张失败");
  assert.equal(last.querySelector("strong").textContent, "自然户外 · Seedream 5.0 Pro · 第 4 张");
  for (const [card, scene, prompt, director, version] of [
    [first, "极简影棚", "影棚最终词", "影棚推理", "v9"],
    [second, "极简影棚", "影棚最终词", "影棚推理", "v9"],
    [last, "自然户外", "户外最终词", "户外推理", "v10"],
  ]) {
    const cells = card.querySelector("dl").children.map(child => child.textContent);
    const parameters = Object.fromEntries(cells.filter((_, i) => i % 2 === 0).map((label, i) => [label, cells[i * 2 + 1]]));
    assert.equal(parameters.场景, scene);
    assert.equal(parameters.每组张数, "1");
    assert.equal(parameters.推理模型, director);
    assert.equal(parameters.导演提示词版本, version);
    assert.equal(card.querySelector("pre").textContent, prompt);
  }
  assert.deepEqual(archives.map(archive => archive.receipts), [[studioSync], [outdoorSync]]);
  const incomplete = { ...result, sceneReceipts: { minimal_studio: result.sceneReceipts.minimal_studio } };
  const missingPrompt = furnitureOutputs(incomplete, request, url => url);
  gallery.render({ request, outputs: missingPrompt, failures, total: request.totalImages, prompt: "影棚最终词" });
  assert.equal(root.children[3].querySelector("pre"), null);
});
