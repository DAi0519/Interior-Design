/**
 * [INPUT]: 依赖飞书「分析图prompt」版本表、共享 lark-cli 读取与运行时缓存
 * [OUTPUT]: 提供分页模板目录及唯一上架版本的私有正文与 SHA-256，支持强制刷新
 * [POS]: src 的分析图固定 Prompt 资产边界，供配置和任务编排使用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createHash } from "node:crypto";
import { runLarkCli } from "./lark-cli.mjs";
import { createAsyncTtlCache } from "./runtime-cache.mjs";

const PROMPT_CONFIG = Object.freeze({
  baseToken: process.env.LARK_ANALYSIS_DIAGRAM_PROMPT_BASE_TOKEN || "SALobKnnra17iSsGT2ccC52PnHd",
  tableId: process.env.LARK_ANALYSIS_DIAGRAM_PROMPT_TABLE_ID || "tblLPDYlb5YCO4PS",
  cliPath: process.env.LARK_CLI_PATH || "lark-cli",
});
const PROMPT_FIELDS = ["Prompt 编码", "Prompt 名称", "版本", "上架状态", "Prompt 正文"];
const TEMPLATE_CODE = /^analysis-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PAGE_SIZE = 200;

function parsePage(body) {
  const page = body?.data;
  if (body?.ok !== true || !Array.isArray(page?.data) || !Array.isArray(page.fields)
      || !Array.isArray(page.record_id_list) || page.record_id_list.length !== page.data.length
      || typeof page.has_more !== "boolean") {
    throw new Error("飞书分析图 Prompt 表返回格式不正确");
  }
  const indexes = PROMPT_FIELDS.map(field => page.fields.indexOf(field));
  if (indexes.includes(-1)) throw new Error("飞书分析图 Prompt 表缺少必要字段");

  const records = page.data.map((row, index) => {
    if (!Array.isArray(row)) throw new Error("飞书分析图 Prompt 记录格式不正确");
    const [code, label, version, status, prompt] = indexes.map(column => row[column]);
    return {
      code: typeof code === "string" ? code.trim() : "",
      label: typeof label === "string" ? label.trim() : "",
      version: typeof version === "number" || typeof version === "string" ? Number(version) : NaN,
      status: Array.isArray(status) ? status : [],
      prompt: typeof prompt === "string" ? prompt : "",
      recordId: page.record_id_list[index],
    };
  });
  return { records, hasMore: page.has_more };
}

function resolveTemplate([code, records]) {
  const published = records.filter(record => record.status.includes("上架"));
  const label = published.find(record => record.label)?.label
    || records.find(record => record.label)?.label || code;
  if (!published.length) return { code, label, reason: "该分析图模板尚未上架" };
  if (published.length > 1) return { code, label, reason: "该分析图模板存在多个上架版本" };

  const [record] = published;
  if (record.status.length !== 1 || !record.label || !Number.isSafeInteger(record.version)
      || record.version < 1 || !record.recordId || !record.prompt.trim()) {
    return { code, label, reason: "该分析图模板的上架版本或正文不完整" };
  }
  const { version, recordId, prompt } = record;
  return { code, label, version, recordId, prompt, sha256: createHash("sha256").update(prompt).digest("hex") };
}

export function createAnalysisDiagramPromptLibrary({ config = PROMPT_CONFIG, run = runLarkCli } = {}) {
  const cache = createAsyncTtlCache({ maxEntries: 1 });

  async function load() {
    const groups = new Map();
    const seenRecords = new Set();
    const args = ["base", "+record-list", "--as", "user", "--base-token", config.baseToken,
      "--table-id", config.tableId, ...PROMPT_FIELDS.flatMap(field => ["--field-id", field]),
      "--limit", String(PAGE_SIZE), "--format", "json"];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { records, hasMore } = parsePage(await run(config, [...args, "--offset", String(offset)]));
      if (hasMore && records.length !== PAGE_SIZE) throw new Error("飞书分析图 Prompt 分页不完整");
      for (const record of records) {
        if (record.recordId && seenRecords.has(record.recordId)) throw new Error("飞书分析图 Prompt 分页记录重复");
        if (record.recordId) seenRecords.add(record.recordId);
        if (!TEMPLATE_CODE.test(record.code)) continue;
        if (!groups.has(record.code)) groups.set(record.code, []);
        groups.get(record.code).push(record);
      }
      if (!hasMore) break;
    }
    const templates = Array.from(groups, group => Object.freeze(resolveTemplate(group)));
    return Object.freeze({ templates: Object.freeze(templates), loadedAt: new Date().toISOString() });
  }

  return {
    async read({ forceRefresh = false } = {}) {
      try {
        return await cache.get(config.tableId, load, { force: forceRefresh });
      } catch (cause) {
        throw Object.assign(new Error("飞书分析图 Prompt 读取失败，请检查工作台飞书连接和表权限", { cause }), { statusCode: 503 });
      }
    },
  };
}
