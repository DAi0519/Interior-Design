/**
 * [INPUT]: 依赖家具 GLB 读取器、合成的内嵌网格及贴图和离线浏览器替身
 * [OUTPUT]: 验证跨窗口拖入、Base64 内嵌资源、贴图解码回退与错误定位，并断言读取过程中无网络请求
 * [POS]: test 的家具三维素材准入回归，在 WebGL 初始化前验证真实 GLB 解析链
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import test from "node:test";
import { runInNewContext } from "node:vm";
import sharp from "sharp";
import { loadFurnitureModel } from "../public/furniture-model-preview.js";

const PIXEL_PNG = await sharp({ create: { width: 1, height: 1, channels: 3, background: "#eef1ed" } }).png().toBuffer();
const PNG_URI = `data:image/png;base64,${PIXEL_PNG.toString("base64")}`;
const WEBGL_ERROR = /当前浏览器无法用 WebGL 2 预览三维模型/;
const VERTICES = Buffer.alloc(60);
const ATTRIBUTES = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1];
ATTRIBUTES.forEach((value, index) => VERTICES.writeFloatLE(value, index * 4));

function meshFile({ bufferUri = `data:application/octet-stream;base64,${VERTICES.toString("base64")}`, imageUris = [PNG_URI] } = {}) {
  const json = Buffer.from(JSON.stringify({
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 }] }],
    buffers: [{ uri: bufferUri, byteLength: VERTICES.length }],
    bufferViews: [{ buffer: 0, byteLength: 36, target: 34962 }, { buffer: 0, byteOffset: 36, byteLength: 24, target: 34962 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5126, count: 3, type: "VEC2" },
    ],
    images: imageUris.map(uri => ({ uri })),
    textures: imageUris.map((_, source) => ({ source })),
    materials: [{ pbrMetallicRoughness: {
      baseColorTexture: { index: 0 },
      ...(imageUris.length > 1 ? { metallicRoughnessTexture: { index: 1 } } : {}),
    } }],
  }));
  const alignedLength = Math.ceil(json.length / 4) * 4;
  const bytes = Buffer.alloc(20 + alignedLength, 0x20);
  bytes.write("glTF", 0);
  bytes.writeUInt32LE(2, 4);
  bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(alignedLength, 12);
  bytes.write("JSON", 16);
  json.copy(bytes, 20);
  return new File([bytes], "三维家具.glb");
}

function stubGlobal(context, key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  context.after(() => {
    if (original) Object.defineProperty(globalThis, key, original);
    else delete globalThis[key];
  });
}

function stubBrowser(context, { rejectBitmap = false } = {}) {
  const decodedUrls = [];
  const releaseBitmap = context.mock.fn();
  const fetch = context.mock.method(globalThis, "fetch", () => { throw new Error("不允许发起网络请求"); });
  const canvas = context.mock.fn(kind => {
    assert.equal(kind, "canvas");
    return { getContext(type) { assert.equal(type, "webgl2"); return null; } };
  });
  const bitmap = context.mock.fn(async blob => {
    if (rejectBitmap) throw new Error("位图解码器不可用");
    assert.equal(blob.type, "image/png");
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()), PIXEL_PNG);
    return { width: 1, height: 1, close: releaseBitmap };
  });
  stubGlobal(context, "document", { createElement: canvas });
  stubGlobal(context, "createImageBitmap", bitmap);
  stubGlobal(context, "Image", class {
    async decode() {
      decodedUrls.push(this.src);
      const blob = resolveObjectURL(this.src);
      assert.ok(blob);
      assert.equal(blob.type, "image/png");
      assert.deepEqual(Buffer.from(await blob.arrayBuffer()), PIXEL_PNG);
    }
  });
  return { bitmap, releaseBitmap, decodedUrls, fetch, canvas };
}

test("GLB 的 Base64 网格与贴图均在内存解码并进入 WebGL 初始化", async context => {
  const { bitmap, releaseBitmap, decodedUrls, fetch, canvas } = stubBrowser(context);
  await assert.rejects(loadFurnitureModel(meshFile()), WEBGL_ERROR);
  assert.equal(bitmap.mock.callCount(), 1);
  assert.equal(canvas.mock.callCount(), 1);
  assert.equal(releaseBitmap.mock.callCount(), 1);
  assert.deepEqual(decodedUrls, []);
  assert.equal(fetch.mock.callCount(), 0);
});

test("主工作台拖入的跨窗口 GLB 在当前窗口解析", async context => {
  const { bitmap, fetch, canvas } = stubBrowser(context);
  const file = meshFile();
  const source = new Uint8Array(await file.arrayBuffer());
  const foreignBuffer = runInNewContext("Uint8Array.from(source).buffer", { source });
  assert.equal(foreignBuffer instanceof ArrayBuffer, false);
  const dragged = { name: file.name, size: file.size, arrayBuffer: async () => foreignBuffer };
  await assert.rejects(loadFurnitureModel(dragged), WEBGL_ERROR);
  assert.equal(bitmap.mock.callCount(), 1);
  assert.equal(canvas.mock.callCount(), 1);
  assert.equal(fetch.mock.callCount(), 0);
});

test("位图解码失败时用本地图片解码并释放 URL", async context => {
  const { bitmap, decodedUrls, fetch, canvas } = stubBrowser(context, { rejectBitmap: true });
  await assert.rejects(loadFurnitureModel(meshFile()), WEBGL_ERROR);
  assert.equal(bitmap.mock.callCount(), 1);
  assert.equal(canvas.mock.callCount(), 1);
  assert.equal(decodedUrls.length, 1);
  assert.match(decodedUrls[0], /^blob:/);
  assert.equal(resolveObjectURL(decodedUrls[0]), undefined);
  assert.equal(fetch.mock.callCount(), 0);
});

test("贴图解码失败时指出贴图序号并释放已解码资源", async context => {
  const { releaseBitmap, decodedUrls, fetch, canvas } = stubBrowser(context);
  await assert.rejects(loadFurnitureModel(meshFile({ imageUris: [PNG_URI, "data:image/png;base64,AAAA"] })), /第 2 张内嵌贴图无法解码/);
  assert.equal(canvas.mock.callCount(), 0);
  assert.equal(releaseBitmap.mock.callCount(), 1);
  assert.equal(decodedUrls.length, 1);
  assert.equal(resolveObjectURL(decodedUrls[0]), undefined);
  assert.equal(fetch.mock.callCount(), 0);
});

test("阻断外链网格和贴图，并定位内嵌缓冲区损坏", async context => {
  const { fetch, canvas } = stubBrowser(context);
  await assert.rejects(loadFurnitureModel(meshFile({ bufferUri: "mesh.bin" })), /引用了外部或不支持的资源/);
  await assert.rejects(loadFurnitureModel(meshFile({ imageUris: ["textures/chair.png"] })), /引用了外部或不支持的资源/);
  await assert.rejects(loadFurnitureModel(meshFile({ bufferUri: "data:application/octet-stream;base64,AAAA" })), /第 1 个内嵌缓冲区无法读取/);
  assert.equal(canvas.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});
