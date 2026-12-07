/**
 * [INPUT]: 依赖 Git 工作区、package/lock、Node/npm、发布白名单与项目源码文档契约
 * [OUTPUT]: 对外提供锁定发布提交的 runReleaseChecks、源码契约聚合断言、启动权限、测试、依赖与安全检查
 * [POS]: scripts 的发布准入门，一次汇总全部超长文件与契约缺失，并阻断脏工作区、版本漂移和疑似密钥
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  isReleaseFile,
  releaseArtifactNames,
  selectReleaseFiles,
} from "./release-files.mjs";

export const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
export const MAX_SOURCE_LINES = 800;
// --- 固定第三方构建产物仅豁免行数；路径与原件SHA必须同时匹配。 ---
const VENDORED_SOURCE_SHA256 = Object.freeze({
  "public/vendor/house-plan-designer/engine.js": "83f91e5702fab44a5a5bf52e0e57c7d3c9fcaea843f608129b7b539a6981b47d",
});

export function runCommand(label, command, args, {
  capture = false,
  cwd = projectRoot,
} = {}) {
  if (label) process.stdout.write(`\n→ ${label}\n`);
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: process.env,
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = capture
      ? [result.stdout, result.stderr].filter(Boolean).join("\n").trim()
      : "";
    throw new Error(`${label || command}失败${detail ? `：\n${detail}` : ""}`);
  }
  return capture ? String(result.stdout || "") : "";
}

function wait(milliseconds) {
  return new Promise((resolveWait) => setTimeout(resolveWait, milliseconds));
}

export async function runCommandWithRetries(label, command, args, {
  attempts = 3,
  cwd = projectRoot,
  pause = wait,
  run = runCommand,
} = {}) {
  if (!Number.isInteger(attempts) || attempts < 1) {
    throw new TypeError("attempts 必须是正整数");
  }
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return run(
        attempt === 1 ? label : `${label}（重试 ${attempt}/${attempts}）`,
        command,
        args,
        { cwd },
      );
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await pause(attempt * 1_000);
    }
  }
  throw lastError;
}

function gitOutput(args) {
  return runCommand("", "git", args, { capture: true }).trim();
}

export function assertMacLauncherMode(mode) {
  if (mode !== "100755") {
    throw new Error(`start-macos.command 必须具备 Git 可执行权限，当前为 ${mode || "<missing>"}`);
  }
}

export async function readPackageInfo() {
  const packageInfo = JSON.parse(
    await readFile(resolve(projectRoot, "package.json"), "utf8"),
  );
  const lockInfo = JSON.parse(
    await readFile(resolve(projectRoot, "package-lock.json"), "utf8"),
  );
  releaseArtifactNames(packageInfo.name, packageInfo.version);
  if (lockInfo.name !== packageInfo.name || lockInfo.version !== packageInfo.version) {
    throw new Error("package.json 与 package-lock.json 的名称或版本不一致");
  }
  const nodeMajor = Number.parseInt(process.versions.node.split(".")[0], 10);
  if (nodeMajor < 24) {
    throw new Error(`发布需要 Node.js 24+，当前为 ${process.version}`);
  }
  return packageInfo;
}

function trackedFiles() {
  return gitOutput(["ls-files", "-z"])
    .split("\0")
    .filter(Boolean);
}

function lineCount(text) {
  if (!text) return 0;
  const normalized = text.replaceAll("\r\n", "\n");
  return normalized.endsWith("\n")
    ? normalized.slice(0, -1).split("\n").length
    : normalized.split("\n").length;
}

export function assertSourceContractEntries(entries) {
  const issues = [];
  for (const { file, text } of entries) {
    const count = lineCount(text);
    const vendorDigest = VENDORED_SOURCE_SHA256[file];
    const pinnedVendor = vendorDigest && createHash("sha256").update(text).digest("hex") === vendorDigest;
    if (vendorDigest && !pinnedVendor) issues.push(`${file} 第三方产物SHA不匹配，需复核来源和许可证`);
    if (count > MAX_SOURCE_LINES && !pinnedVendor) {
      issues.push(`${file} 为 ${count} 行，超过 ${MAX_SOURCE_LINES} 行上限`);
    }
    if (![".js", ".mjs"].includes(extname(file))) continue;
    const header = text.split(/\r?\n/, 14).join("\n");
    for (const key of ["INPUT", "OUTPUT", "POS", "PROTOCOL"]) {
      if (!header.includes(`[${key}]`)) {
        issues.push(`${file} 缺少 L3 [${key}] 文件头契约`);
      }
    }
  }
  if (issues.length > 0) {
    throw new Error(`源码契约检查发现 ${issues.length} 项问题：\n- ${issues.join("\n- ")}`);
  }
}

async function assertSourceContracts(files) {
  const codeExtensions = new Set([".css", ".html", ".js", ".mjs"]);
  const sourceFiles = files.filter((file) =>
    (
      isReleaseFile(file) ||
      ["public/", "scripts/", "src/", "test/"].some((prefix) =>
        file.startsWith(prefix))
    ) && codeExtensions.has(extname(file)));
  const entries = await Promise.all(sourceFiles.map(async (file) => ({
    file,
    text: await readFile(resolve(projectRoot, file), "utf8"),
  })));
  assertSourceContractEntries(entries);
}

async function assertNoLikelySecrets(files) {
  const patterns = [
    ["私钥", /-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----/],
    ["GitHub Token", /\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/],
    ["Slack Token", /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/],
    ["疑似 API Key", /\bsk-[A-Za-z0-9_-]{32,}\b/],
  ];
  for (const file of files) {
    const text = await readFile(resolve(projectRoot, file), "utf8");
    for (const [label, pattern] of patterns) {
      if (pattern.test(text)) throw new Error(`${file} 包含${label}，拒绝打包`);
    }
  }
}

export async function runReleaseChecks() {
  process.stdout.write("Canvas Lab 发布检查\n");
  const commit = gitOutput(["rev-parse", "HEAD"]);
  const packageInfo = await readPackageInfo();
  const status = gitOutput(["status", "--porcelain=v1", "--untracked-files=all"]);
  if (status) {
    throw new Error(`工作区必须先提交且保持干净：\n${status}`);
  }
  runCommand("检查 Git 空白与冲突标记", "git", ["diff", "--check"]);
  const allTrackedFiles = trackedFiles();
  const files = selectReleaseFiles(allTrackedFiles);
  const macLauncherMode = gitOutput([
    "ls-files",
    "--stage",
    "--",
    "start-macos.command",
  ]).split(/\s+/, 1)[0];
  assertMacLauncherMode(macLauncherMode);
  await assertSourceContracts(allTrackedFiles);
  await assertNoLikelySecrets(files);
  runCommand("验证 package-lock 可干净安装", npmCommand, [
    "ci",
    "--dry-run",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
  ]);
  runCommand("运行自动化测试", npmCommand, ["test"]);
  await runCommandWithRetries("审计生产依赖", npmCommand, [
    "audit",
    "--omit=dev",
    "--audit-level=moderate",
  ], { attempts: 3 });
  if (gitOutput(["rev-parse", "HEAD"]) !== commit
    || gitOutput(["status", "--porcelain=v1", "--untracked-files=all"])) {
    throw new Error("发布检查期间工作区发生变化，请从固定提交重新检查");
  }
  process.stdout.write(`\n✓ 发布检查通过：${files.length} 个运行文件，提交 ${commit.slice(0, 12)}\n`);
  return { commit, files, packageInfo };
}

const invokedDirectly = process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  runReleaseChecks().catch((error) => {
    process.stderr.write(`\n发布检查失败：${error.message}\n`);
    process.exitCode = 1;
  });
}
