/**
 * [INPUT]: 依赖家具宣传图 HTTP 处理器、内存中的 OneAPI 和飞书替身及 sharp PNG 生成
 * [OUTPUT]: 提供家具宣传图测试客户端、请求与轮询、共享模型标识、图片和摘要夹具
 * [POS]: test 的家具宣传图 API 与分辨率测试共用夹具
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import sharp from "sharp";
import { createFurnitureShowcaseApiHandler } from "../src/furniture-showcase-api.mjs";

export const BANANA = { id: "gemini-nano-banana-2.1" };
export const GPT = { id: "gpt-image-2.6-sunburst" };
export const SEEDREAM_PRO = { id: "doubao-seedream-5.0-pro" };
export const GEMINI = { id: "gemini-3.1-pro-preview" };
export const OUTPUT_RESOLUTIONS = ["512", "1K", "2K", "3K", "4K"];
export const ALL_RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "2:1", "21:9", "9:21", "1:4", "4:1", "1:8", "8:1"];
export const png = (width, height, background = "#395955") => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
export const pngUrl = bytes => `data:image/png;base64,${bytes.toString("base64")}`;
export const hash = bytes => createHash("sha256").update(bytes).digest("hex");
export const captureBytes = await png(816, 1020);
export const sourceImage = { dataUrl: pngUrl(captureBytes), name: "客厅椅.png", type: "image/png", size: captureBytes.length };
export const input = { sourceImage, sourceKind: "model", scene: "garden_courtyard", view: "front_right_45",
  viewHeight: "slight_top_down", front: 90, composition: "product", ratio: "4:5", lighting: "soft_daylight" };

export function harness({ models = [BANANA], listModels = async () => models, generateImage, editImageAsync, generatePrompt,
  getDirectorPrompt, getSceneTemplates, scheduleGenerationSync } = {}) {
  const client = { listModels, generateImage, editImageAsync, generatePrompt };
  const api = createFurnitureShowcaseApiHandler({ getImageClient: () => client, getOneApiModels: listModels, getDirectorPrompt, getSceneTemplates, scheduleGenerationSync,
    readJson: async request => request.body, sendJson(response, status, value) { Object.assign(response, { status, value }); } });
  async function request(method, path, body) {
    const response = {};
    assert.equal(await api({ method, body }, response, `/api/furniture-showcase${path}`), true);
    return response;
  }
  return { api, request };
}

export async function completed(request, jobId) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const { value } = await request("GET", `/jobs/${jobId}`);
    if (value.job?.status !== "running") return value.job;
    await setTimeout(10);
  }
  assert.fail("替身任务未在时限内完成");
}
