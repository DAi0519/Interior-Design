/**
 * [INPUT]: 依赖飞书的场景名称、编码、分类、封面、提示词、版本、排序与上架状态，以及 lark-cli、缓存和图片预览
 * [OUTPUT]: 读取上架模板的单列场景提示词与原文 SHA-256，按需提供同源封面
 * [POS]: src 的家具宣传图场景数据边界，提示词原文只进入服务端
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createImagePreviewDataUrl, decodeImageDataUrl } from "./image-artifact.mjs";
import { runLarkCli } from "./lark-cli.mjs";
import { REFERENCE_IMAGE_POLICY } from "./reference-image.mjs";
import { createAsyncTtlCache } from "./runtime-cache.mjs";

const config = Object.freeze({
  baseToken: process.env.LARK_FURNITURE_SCENE_BASE_TOKEN || "SALobKnnra17iSsGT2ccC52PnHd",
  tableId: process.env.LARK_FURNITURE_SCENE_TABLE_ID || "tbl5XTpUbMqJiYKC",
  cliPath: process.env.LARK_CLI_PATH || "lark-cli",
});
const PROMPT_FIELD = "场景提示词";
const FIELDS = ["场景名称", "场景编码", "场景分类", "封面图", PROMPT_FIELD, "版本", "排序", "上架状态"];
const GROUPS = new Map([["影棚", "studio"], ["室内", "indoor"], ["户外", "outdoor"]]);
const cache = createAsyncTtlCache();
const covers = createAsyncTtlCache({ maxEntries: 32 });
const digest = value => createHash("sha256").update(value).digest("hex");
const selected = value => Array.isArray(value) ? value[0] : value;
const clean = value => typeof value === "string" ? value.trim() : "";
const fail = (message, statusCode = 409) => Object.assign(new Error(message), { statusCode });
export const isFurnitureSceneCode = value => typeof value === "string" && /^[a-z][a-z0-9_-]{0,63}$/u.test(value);

function readRows(body) {
  const data = body?.data;
  const { fields, data: rows, record_id_list: records } = data ?? {};
  if (body?.ok !== true || !Array.isArray(fields) || !Array.isArray(rows) || !Array.isArray(records)
    || rows.length !== records.length || FIELDS.some(field => !fields.includes(field))) {
    throw fail("飞书家具场景模板字段或记录格式无效");
  }
  return rows.flatMap((row, index) => {
    const get = field => row[fields.indexOf(field)];
    if (selected(get("上架状态")) !== "上架") return [];
    const id = clean(get("场景编码"));
    const label = clean(get("场景名称"));
    const group = GROUPS.get(selected(get("场景分类")));
    const prompt = get(PROMPT_FIELD);
    const version = Number(get("版本"));
    const recordId = records[index];
    const fileToken = clean(get("封面图")?.[0]?.file_token);
    const order = Number(get("排序"));
    if (!isFurnitureSceneCode(id) || id === "auto" || ["natural_outdoors", "semi_outdoor"].includes(id)
      || !label || !group || !Number.isSafeInteger(version) || version < 1
      || !/^rec[a-zA-Z0-9]+$/u.test(recordId) || !Number.isFinite(order)) {
      throw fail(`飞书家具场景模板上架记录不完整：${label || id || recordId}`);
    }
    if (!clean(prompt)) throw fail(`飞书家具场景模板“${label}”缺少${PROMPT_FIELD}`);
    const coverKey = fileToken ? digest(fileToken) : null;
    const previewUrl = coverKey ? `/api/furniture-showcase/scene-cover/${id}?v=${coverKey}` : null;
    return [Object.freeze({ id, label, group, prompt, order, recordId, version, fileToken, previewUrl, coverKey, promptSha256: digest(prompt) })];
  });
}

export function getFurnitureSceneTemplates({ forceRefresh = false, run = runLarkCli } = {}) {
  async function load() {
    const scenes = new Map();
    const versions = new Set();
    const limit = 200;
    for (let offset = 0; ; offset += limit) {
      const body = await run(config, ["base", "+record-list", "--as", "user", "--base-token", config.baseToken,
        "--table-id", config.tableId, ...FIELDS.flatMap(field => ["--field-id", field]),
        "--filter-json", JSON.stringify({ logic: "and", conditions: [["上架状态", "intersects", ["上架"]]] }),
        "--offset", String(offset), "--limit", String(limit), "--format", "json"]);
      for (const scene of readRows(body)) {
        const key = `${scene.id}@${scene.version}`;
        if (versions.has(key)) throw fail(`家具场景模板存在重复上架版本：${key}`);
        versions.add(key);
        if ((scenes.get(scene.id)?.version ?? 0) < scene.version) scenes.set(scene.id, scene);
      }
      if (!body.data.has_more) break;
      if (body.data.data.length !== limit) throw fail("家具场景模板分页返回不完整");
    }
    return Object.freeze([...scenes.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)));
  }
  return run === runLarkCli ? cache.get(config.tableId, load, { force: forceRefresh }) : load();
}

export async function readFurnitureSceneCover(id, coverKey) {
  const scenes = await getFurnitureSceneTemplates();
  const scene = scenes.find(entry => entry.id === id && entry.coverKey === coverKey && entry.fileToken);
  if (!scene) throw fail("家具场景封面已变化或下架", 404);
  return covers.get(scene.coverKey, async () => {
    const directory = await mkdtemp(join(tmpdir(), "canvas-lab-furniture-cover-"));
    const fileName = "cover";
    try {
      await runLarkCli(config, ["base", "+record-download-attachment", "--as", "user", "--base-token", config.baseToken,
        "--table-id", config.tableId, "--record-id", scene.recordId, "--file-token", scene.fileToken,
        "--output", fileName, "--overwrite", "--format", "json"], { cwd: directory });
      const file = join(directory, fileName);
      if ((await stat(file)).size > REFERENCE_IMAGE_POLICY.maxBytesPerImage) throw fail("家具场景封面超过 8MB", 413);
      const dataUrl = await createImagePreviewDataUrl(await readFile(file), { maxDimension: 640, quality: 82 });
      return { bytes: decodeImageDataUrl(dataUrl), contentType: "image/webp", etag: `"${scene.coverKey}"` };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
}
