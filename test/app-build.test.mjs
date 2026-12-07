/**
 * [INPUT]: 依赖 node:test/assert、临时运行目录和 app-build.mjs 的身份读取函数
 * [OUTPUT]: 验证发行包标识、源码保护以及旧目录和无效标识的降级
 * [POS]: test 的运行身份文件测试，不启动服务或访问网络
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readAppBuild } from "../src/app-build.mjs";

const version = "1.0.8";
const commit = "a".repeat(40);

async function appRoot(t) {
  const root = await mkdtemp(join(tmpdir(), "canvas-lab-build-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "src"));
  return root;
}

test("打包标识需带有与运行版本一致的版本与完整提交", async (t) => {
  const root = await appRoot(t);
  const marker = join(root, "src", "app-build.json");
  const unknown = { version, channel: "unverified", commit: null };
  assert.deepEqual(await readAppBuild(root, version), unknown);
  for (const content of ["{", "null", JSON.stringify({ version, commit: "a" }), JSON.stringify({ version: "1.0.7", commit })]) {
    await writeFile(marker, content);
    assert.deepEqual(await readAppBuild(root, version), unknown);
  }

  await writeFile(marker, JSON.stringify({ version, commit }));
  assert.deepEqual(await readAppBuild(root, version), { version, channel: "release", commit });
});

test("Git 工作树文件和普通 Git 目录优先于残留的打包标识", async (t) => {
  const root = await appRoot(t);
  const gitEntry = join(root, ".git");
  const development = { version, channel: "development", commit: null };
  await writeFile(join(root, "src", "app-build.json"), JSON.stringify({ version, commit }));
  await writeFile(gitEntry, "gitdir: /test/worktree\n");
  assert.deepEqual(await readAppBuild(root, version), development);
  await rm(gitEntry);
  await mkdir(gitEntry);
  assert.deepEqual(await readAppBuild(root, version), development);
});
