/**
 * [INPUT]: 依赖启动时的 package.json 版本、运行目录的 .git 和打包生成的 src/app-build.json
 * [OUTPUT]: 提供 readAppBuild，返回当前进程的版本、来源和发行提交
 * [POS]: src 的运行身份读取器，由服务启动时调用，与远端版本查询和安装策略独立
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";

const COMMIT_SHA = /^[0-9a-f]{40}$/;

export async function readAppBuild(root, version) {
  const unverified = { version, channel: "unverified", commit: null };
  try {
    await lstat(join(root, ".git"));
    return { version, channel: "development", commit: null };
  } catch (error) {
    if (error.code !== "ENOENT") return unverified;
  }
  try {
    const marker = JSON.parse(await readFile(join(root, "src", "app-build.json"), "utf8"));
    if (marker?.version === version && typeof marker.commit === "string" && COMMIT_SHA.test(marker.commit)) {
      return { version, channel: "release", commit: marker.commit };
    }
  } catch {
    // --- 缺失或损坏的标识不能证明运行目录来自发行包 ---
  }
  return unverified;
}
