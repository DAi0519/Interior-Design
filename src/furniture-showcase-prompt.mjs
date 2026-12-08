/**
 * [INPUT]: 依赖飞书「产品图prompt」表及 refined-model-prompt 的版本化记录读取
 * [OUTPUT]: 提供最新上架的产品摄影直出母词及其版本和摘要
 * [POS]: src 的家具宣传图母提示词边界，由独立任务请求冻结，正文仅供服务端推理
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import { listRefinedModelPrompts } from "./refined-model-prompt.mjs";

export const FURNITURE_SHOWCASE_DIRECT_PROMPT_CODE = "furniture-showcase-director-direct";
export const FURNITURE_SHOWCASE_PROMPT_CONFIG = Object.freeze({
  baseToken: process.env.LARK_FURNITURE_SHOWCASE_PROMPT_BASE_TOKEN || "SALobKnnra17iSsGT2ccC52PnHd",
  tableId: process.env.LARK_FURNITURE_SHOWCASE_PROMPT_TABLE_ID || "tbloD0L5LUVudS6E",
  cliPath: process.env.LARK_CLI_PATH || "lark-cli",
});

const fail = message => Object.assign(new Error(message), { statusCode: 409 });

export async function getFurnitureShowcaseDirectorPrompt({ forceRefresh = false, config = FURNITURE_SHOWCASE_PROMPT_CONFIG, run } = {}) {
  let records;
  try {
    records = await listRefinedModelPrompts({ config, forceRefresh, run, label: "产品图prompt", includeRefinedModules: false });
  } catch {
    throw fail("飞书「产品图prompt」读取失败，请检查工作台飞书连接和表权限");
  }

  const candidates = records.filter(record => record.code === FURNITURE_SHOWCASE_DIRECT_PROMPT_CODE && record.published);
  const versions = new Set();
  for (const record of candidates) {
    if (!record.validPrompt || !Number.isSafeInteger(record.version) || record.version < 1
        || record.prompt.length > 16000 || /\{\{|\}\}|\$\{/.test(record.prompt)) {
      throw fail("飞书家具宣传图已上架的摄影导演正文或版本不完整");
    }
    if (versions.has(record.version)) throw fail("飞书家具宣传图摄影导演存在重复上架版本");
    versions.add(record.version);
  }
  const record = candidates.sort((a, b) => b.version - a.version)[0];
  if (!record) throw fail("飞书「产品图prompt」缺少已上架的产品摄影直出母词");

  const { code, name, prompt, version } = record;
  return Object.freeze({ code, name, prompt, version,
    sha256: createHash("sha256").update(prompt).digest("hex"),
    source: `feishu:${config.tableId}:${code}@v${version}`,
    tableUrl: config.tableUrl || `https://lq9n5lvfn2i.feishu.cn/base/${encodeURIComponent(config.baseToken)}?table=${encodeURIComponent(config.tableId)}`,
  });
}
