/**
 * [INPUT]: 依赖根项目锁定的 lucide-static 包和设计系统语义图标目录
 * [OUTPUT]: 同步同源 SVG 图集及完整上游许可证，可检查提交产物是否一致
 * [POS]: scripts 的设计系统资产构建入口，浏览器只加载生成后的本地图集
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { iconCatalog } from "../public/design-system/icon-catalog.js";

const require = createRequire(import.meta.url);
const manifestPath = require.resolve("lucide-static/package.json");
const source = dirname(manifestPath);
const { version } = JSON.parse(await readFile(manifestPath, "utf8"));
const target = new URL("../public/design-system/", import.meta.url);
const checking = process.argv.includes("--check");
const ids = new Set();

const symbols = await Promise.all(iconCatalog.map(async ([id, name]) => {
  if (!/^[a-z][a-z0-9-]*$/.test(id) || !/^[a-z][a-z0-9-]*$/.test(name) || ids.has(id)) {
    throw new Error(`图标命名无效或重复：${id} / ${name}`);
  }
  ids.add(id);
  const sourceSvg = await readFile(join(source, "icons", `${name}.svg`), "utf8");
  const svg = sourceSvg.match(/<svg\b[^>]*\bviewBox="(0 0 24 24)"[^>]*>([\s\S]*?)<\/svg>/);
  if (!svg) throw new Error(`Lucide 图标缺少 24px 视盒：${name}`);
  const [, viewBox, content] = svg;
  return `  <symbol id="${id}" viewBox="${viewBox}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${content}  </symbol>`;
}));

const sprite = `<!--
  [INPUT]: 依赖 lucide-static ${version} 的 SVG 图元与 icon-catalog.js 的语义 ID
  [OUTPUT]: 提供导航、参数、图面和画布操作的同源 SVG 符号
  [POS]: design-system 的可移植图集，由 npm run icons:sync 生成
  [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
  许可见 lucide-LICENSE.txt
-->
<svg xmlns="http://www.w3.org/2000/svg">
${symbols.join("\n")}
</svg>
`;

const license = await readFile(join(source, "LICENSE"), "utf8");
for (const [name, content] of [["icons.svg", sprite], ["lucide-LICENSE.txt", license]]) {
  const path = new URL(name, target);
  if (checking) {
    if (await readFile(path, "utf8") !== content) throw new Error(`图标资产需要同步：${name}`);
  } else {
    await writeFile(path, content);
  }
}
