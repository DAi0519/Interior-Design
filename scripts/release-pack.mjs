/**
 * [INPUT]: 依赖 release-check 的固定提交、Git archive、安装器解压校验、npm 与浏览器冒烟脚本
 * [OUTPUT]: 用同一份 ZIP 验证运行身份和空房设计拖动，输出通过验证的 ZIP、SHA-256 和清单
 * [POS]: scripts 的发布编排器，待验证与待上传制品使用同一份 ZIP 字节
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { delimiter, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

import { unpackAppReleaseArchive } from "../src/app-installer.mjs";
import {
  npmCommand,
  projectRoot,
  runCommand,
  runCommandWithRetries,
  runReleaseChecks,
} from "./release-check.mjs";
import { RELEASE_BROWSER_SMOKE, releaseArtifactNames } from "./release-files.mjs";

const BUILD_MARKER_FILE = "src/app-build.json";

function archiveCommit({ commit, files, output, prefix, version }) {
  if (files.includes(BUILD_MARKER_FILE)) {
    throw new Error(`${BUILD_MARKER_FILE} 由打包器生成，不能作为源码提交`);
  }
  const buildMarker = JSON.stringify({ version, commit });
  runCommand("生成固定提交的 ZIP", "git", [
    "archive",
    "--format=zip",
    `--prefix=${prefix}`,
    `--add-virtual-file=${prefix}${BUILD_MARKER_FILE}:${buildMarker}\n`,
    `--output=${output}`,
    commit,
    "--",
    ...files,
  ]);
}

async function availablePort() {
  const server = createServer();
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : null;
  await new Promise((resolveClose, reject) =>
    server.close((error) => error ? reject(error) : resolveClose()));
  if (!port) throw new Error("无法分配发布冒烟端口");
  return port;
}

function wait(milliseconds) {
  return new Promise((resolveWait) => setTimeout(resolveWait, milliseconds));
}

async function smokeServer(stageRoot, { commit, version }) {
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const output = [];
  const child = spawn(
    process.execPath,
    ["--env-file-if-exists=.env.local", "server.mjs"],
    {
      cwd: stageRoot,
      env: {
        ...process.env,
        ONEAPI_API_KEY: "",
        PATH: `${join(stageRoot, "node_modules", ".bin")}${delimiter}${process.env.PATH || ""}`,
        PORT: String(port),
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const capture = (chunk) => {
    output.push(String(chunk));
    if (output.join("").length > 20_000) output.shift();
  };
  child.stdout.on("data", capture);
  child.stderr.on("data", capture);

  try {
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (child.exitCode !== null || child.signalCode !== null) break;
      try {
        const response = await fetch(baseUrl, { signal: AbortSignal.timeout(1_000) });
        const html = await response.text();
        if (response.ok && html.includes("Canvas Lab")) {
          const catalogResponse = await fetch(`${baseUrl}/api/catalog`, { signal: AbortSignal.timeout(1_000) });
          const catalog = await catalogResponse.json();
          if (catalogResponse.ok && Array.isArray(catalog.models)) {
            ready = true;
            break;
          }
        }
      } catch {
        // 服务尚未监听，继续短轮询。
      }
      await wait(100);
    }
    if (!ready) {
      throw new Error(`发布包服务未通过冒烟：\n${output.join("").trim()}`);
    }
    const buildResponse = await fetch(`${baseUrl}/api/app-build`, { signal: AbortSignal.timeout(2_000) });
    if (!buildResponse.ok) throw new Error(`候选 ZIP 无法读取运行身份，HTTP ${buildResponse.status}`);
    const build = await buildResponse.json();
    if (build?.channel !== "release" || build.version !== version || build.commit !== commit) {
      throw new Error(`运行身份与候选包不一致。期望发行包 ${version} (${commit})，实际 ${JSON.stringify(build)}`);
    }
    process.stdout.write(`✓ 运行身份已核验 ${version} (${commit})\n`);
    const browser = spawn(process.execPath, ["scripts/release-browser-smoke.mjs", baseUrl], {
      cwd: projectRoot,
      stdio: "inherit",
    });
    const [code] = await once(browser, "exit");
    if (code !== 0) throw new Error("候选 ZIP 的浏览器验收未通过");
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await Promise.race([exited, wait(2_000)]);
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
        await exited;
      }
    }
  }
}

async function buildVerifiedArchive({ commit, files, names, version }) {
  const temporaryRoot = await mkdtemp(join(tmpdir(), "canvas-lab-release-"));
  try {
    const archivePath = join(temporaryRoot, names.archive);
    archiveCommit({ commit, files, output: archivePath, prefix: names.prefix, version });
    const archiveBytes = await readFile(archivePath);
    const stageRoot = await unpackAppReleaseArchive(archiveBytes, version, join(temporaryRoot, "extracted"));
    await runCommandWithRetries("在候选 ZIP 中安装运行依赖", npmCommand, [
      "ci",
      "--omit=dev",
      "--no-audit",
      "--no-fund",
    ], { attempts: 2, cwd: stageRoot });
    process.stdout.write("\n→ 启动候选 ZIP，验证页面、模型目录、运行身份和空房设计拖动\n");
    await smokeServer(stageRoot, { commit, version });
    process.stdout.write("✓ 候选 ZIP 的干净安装、启动和浏览器验收通过\n");
    return archiveBytes;
  } finally {
    await rm(temporaryRoot, { force: true, recursive: true });
  }
}

async function atomicWrite(target, content) {
  const temporary = `${target}.tmp-${process.pid}`;
  await writeFile(temporary, content);
  await rm(target, { force: true });
  await rename(temporary, target);
}

async function packRelease() {
  const { commit, files, packageInfo } = await runReleaseChecks();
  const names = releaseArtifactNames(packageInfo.name, packageInfo.version);
  const archiveBytes = await buildVerifiedArchive({ commit, files, names, version: packageInfo.version });

  const dist = resolve(projectRoot, "dist");
  await mkdir(dist, { recursive: true });
  const sha256 = createHash("sha256").update(archiveBytes).digest("hex");
  const archiveFiles = [...files, BUILD_MARKER_FILE].sort();
  const manifest = {
    schemaVersion: 2,
    name: packageInfo.name,
    version: packageInfo.version,
    commit,
    node: packageInfo.engines?.node || null,
    archive: names.archive,
    sha256,
    fileCount: archiveFiles.length,
    files: archiveFiles,
    browserSmoke: RELEASE_BROWSER_SMOKE,
  };
  await atomicWrite(join(dist, names.archive), archiveBytes);
  await atomicWrite(join(dist, names.checksum), `${sha256}  ${names.archive}\n`);
  await atomicWrite(
    join(dist, names.manifest),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );

  process.stdout.write([
    "",
    "✓ 可重复发布包已生成",
    `  ZIP: dist/${names.archive}`,
    `  SHA-256: dist/${names.checksum}`,
    `  清单: dist/${names.manifest}`,
    `  提交: ${commit}`,
    "",
  ].join("\n"));
}

const invokedDirectly = process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  packRelease().catch((error) => {
    process.stderr.write(`\n发布打包失败：${error.message}\n`);
    process.exitCode = 1;
  });
}
