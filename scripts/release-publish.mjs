/**
 * [INPUT]: 依赖 release-pack、release-files、app-version 展示标签、Git/GitHub CLI、package.json 与 dist 发布物
 * [OUTPUT]: 对外提供远端主线、版本与候选验收回执检查、Release 上传校验、发布后本机主线快进及临时分支清理
 * [POS]: scripts 的对外发布边界，在本地发布准入之上增加显式且可验证的 GitHub 写操作
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, rm, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { formatAppVersion } from "../public/app-version.js";
import { projectRoot } from "./release-check.mjs";
import { RELEASE_BROWSER_SMOKE, releaseArtifactNames } from "./release-files.mjs";

const MAIN_REF = "refs/heads/main";

function execute(command, args, { allowFailure = false, inherit = false } = {}) {
  return new Promise((resolveExecute, reject) => {
    const child = spawn(command, args, {
      cwd: projectRoot,
      stdio: inherit ? "inherit" : ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.once("error", reject);
    child.once("close", (code) => {
      const result = { code: code ?? 1, stderr, stdout };
      if (result.code === 0 || allowFailure) {
        resolveExecute(result);
        return;
      }
      const details = stderr.trim() || stdout.trim() || `退出码 ${result.code}`;
      reject(new Error(`${command} ${args.join(" ")} 失败：${details}`));
    });
  });
}

function parseJson(label, value) {
  try {
    return JSON.parse(value);
  } catch (error) {
    throw new Error(`${label} 返回了无效 JSON：${error.message}`);
  }
}

export function assertVersionAvailable({ releases, remoteTagExists, tag }) {
  if (releases.some((release) => release.tagName === tag)) {
    throw new Error(`${tag} 已存在 GitHub Release；请先提升 package.json 版本`);
  }
  if (remoteTagExists) {
    throw new Error(`${tag} 已存在远端 Tag；请先提升 package.json 版本`);
  }
}

export function assertVerifiedArchive({ manifest, checksum, archive, version, commit }) {
  if (manifest?.schemaVersion !== 2 || manifest.browserSmoke !== RELEASE_BROWSER_SMOKE
    || manifest.version !== version || manifest.commit !== commit
    || manifest.archive !== archive.name || manifest.sha256 !== archive.sha256
    || checksum.trim() !== `${archive.sha256}  ${archive.name}`) {
    throw new Error("候选 ZIP、版本或浏览器验收回执不一致，请重新打包验证");
  }
}

export function buildReleaseNotes({ highlights, names, tag }) {
  const changes = Array.isArray(highlights) && highlights.length > 0
    ? ["", "本次更新：", ...highlights.map((item) => `- ${item}`)]
    : [];
  return [
    `Canvas Lab ${formatAppVersion(tag)} 运行包。`,
    ...changes,
    "",
    `使用者只需下载 ${names.archive}；${names.checksum} 和 ${names.manifest} 用于完整性与版本校验。`,
    "请勿使用 GitHub 自动生成的 Source code 压缩包。",
    "解压后在 macOS 双击 start-macos.command，或在 Windows 双击 start-windows.cmd。",
  ].join("\n");
}

export function verifyRemoteRelease({
  artifacts,
  commit,
  expectedDraft,
  release,
  tag,
}) {
  if (release.tagName !== tag) {
    throw new Error(`GitHub Release Tag 不匹配：${release.tagName || "<empty>"}`);
  }
  if (release.targetCommitish !== commit) {
    throw new Error(
      `GitHub Release 提交不匹配：${release.targetCommitish || "<empty>"}`,
    );
  }
  if (release.isDraft !== expectedDraft || release.isPrerelease !== false) {
    throw new Error("GitHub Release 状态不符合正式发布协议");
  }

  const remoteAssets = new Map(
    (release.assets || []).map((asset) => [asset.name, asset]),
  );
  if (remoteAssets.size !== artifacts.length) {
    throw new Error(
      `GitHub Release 附件数量不匹配：期望 ${artifacts.length}，实际 ${remoteAssets.size}`,
    );
  }
  for (const artifact of artifacts) {
    const remote = remoteAssets.get(artifact.name);
    if (!remote) throw new Error(`GitHub Release 缺少附件：${artifact.name}`);
    if (remote.state !== "uploaded") {
      throw new Error(`GitHub Release 附件未完成上传：${artifact.name}`);
    }
    if (remote.size !== artifact.size) {
      throw new Error(`GitHub Release 附件大小不匹配：${artifact.name}`);
    }
    if (remote.digest !== `sha256:${artifact.sha256}`) {
      throw new Error(`GitHub Release 附件摘要不匹配：${artifact.name}`);
    }
  }
  return release.url;
}

function isReleaseBranch(branch, tag) {
  return branch === `codex/canvas-lab-${tag}` || branch === `codex/canvas-lab-agent-${tag}`;
}

async function readOriginRefs(run, ...refs) {
  const remote = await run("git", ["ls-remote", "origin", ...refs]);
  return new Map(remote.stdout.trim().split("\n").filter(Boolean).map((line) => {
    const [sha, ref] = line.split("\t");
    return [ref, sha];
  }));
}

async function fetchOriginMain(run) {
  await run("git", ["fetch", "--no-tags", "--no-write-fetch-head", "origin", MAIN_REF]);
}

async function assertMainContainsCommit(commit, mainTip, run) {
  if (!mainTip) throw new Error("远端 main 不存在");
  if (mainTip === commit) return;
  const merged = await run("git", ["merge-base", "--is-ancestor", commit, mainTip], { allowFailure: true });
  if (merged.code === 1) throw new Error("发布提交尚未合入远端 main");
  if (merged.code !== 0) throw new Error(`无法核对远端 main：${merged.stderr.trim()}`);
}

export async function assertPublishCommitOnMain(commit, run = execute) {
  const mainTip = (await readOriginRefs(run, MAIN_REF)).get(MAIN_REF);
  if (mainTip && mainTip !== commit) await fetchOriginMain(run);
  await assertMainContainsCommit(commit, mainTip, run);
}

export async function syncLocalMain(releaseCommit, run = execute) {
  const local = await run("git", ["rev-parse", "--verify", "--quiet", MAIN_REF], { allowFailure: true });
  if (local.code !== 0) return { status: "skipped", message: "当前仓库找不到本地 main，请检查分支。" };
  const localTip = local.stdout.trim();
  const remoteTip = (await readOriginRefs(run, MAIN_REF)).get(MAIN_REF);
  if (remoteTip) await fetchOriginMain(run);
  await assertMainContainsCommit(releaseCommit, remoteTip, run);
  if (localTip === remoteTip) return { status: "current", commit: remoteTip };

  const counts = await run("git", ["rev-list", "--left-right", "--count", `${localTip}...${remoteTip}`]);
  const [ahead, behind] = counts.stdout.trim().split(/\s+/).map(Number);
  if (ahead > 0) return { status: "skipped", message: `本地 main 有 ${ahead} 个独有提交（落后远端 ${behind} 个），请先整合。` };

  const worktrees = await run("git", ["worktree", "list", "--porcelain", "-z"]);
  const mainWorktree = worktrees.stdout.split("\0\0").map(record => record.split("\0"))
    .find(fields => fields.includes(`branch ${MAIN_REF}`));
  if (mainWorktree) {
    const checkout = mainWorktree[0].slice("worktree ".length);
    const inMain = (...args) => run("git", ["-C", checkout, ...args]);
    const status = await inMain("--no-optional-locks", "status", "--porcelain=v1", "--untracked-files=all", "--ignore-submodules=none");
    if (status.stdout.trim()) return { status: "skipped", message: "本地 main 有未提交的改动，请处理后再同步。" };
    if ((await inMain("symbolic-ref", "HEAD")).stdout.trim() !== MAIN_REF
      || (await inMain("rev-parse", "HEAD")).stdout.trim() !== localTip) {
      return { status: "skipped", message: "本地 main 的工作树在检查期间发生变化，请检查后再同步。" };
    }
    // -------- 只更新已确认的主工作树，交给 Git 保护索引、未跟踪及忽略文件 --------
    await inMain("merge", "--ff-only", "--no-autostash", "--no-overwrite-ignore", remoteTip);
  } else {
    // -------- 无已检出主线时用普通 fetch 快进，Git 仍检查工作树占用和非快进更新 --------
    await run("git", ["fetch", "--no-tags", "--no-write-fetch-head", "origin", `${remoteTip}:${MAIN_REF}`]);
  }

  if ((await run("git", ["rev-parse", "--verify", MAIN_REF])).stdout.trim() !== remoteTip) {
    return { status: "skipped", message: "本地 main 在同步期间发生变化，请核对提交。" };
  }
  return { status: "updated", commit: remoteTip };
}

async function assertBranchWorktreeUse(run, branchRef, allowedCount = 0) {
  const worktrees = await run("git", ["worktree", "list", "--porcelain", "-z"]);
  const checkouts = worktrees.stdout.split("\0").filter((line) => line === `branch ${branchRef}`);
  if (checkouts.length > allowedCount) {
    throw new Error(`分支仍在其他工作树中使用：${branchRef}`);
  }
}

export async function cleanupReleaseBranch({ branch, commit, tag, allowDetached = false }, run = execute) {
  if (!isReleaseBranch(branch, tag)) return false;

  const branchRef = `refs/heads/${branch}`;
  const tagRef = `refs/tags/${tag}`;
  const peeledTagRef = `${tagRef}^{}`;
  await fetchOriginMain(run);
  const refs = await readOriginRefs(run, MAIN_REF, branchRef, tagRef, peeledTagRef);
  if ((refs.get(peeledTagRef) ?? refs.get(tagRef)) !== commit) {
    throw new Error(`${tag} 的远端标签未指向发布提交`);
  }
  if (!refs.has(MAIN_REF)) throw new Error("远端 main 不存在");
  if (refs.has(branchRef) && refs.get(branchRef) !== commit) {
    throw new Error(`远端分支 ${branch} 已指向别的提交`);
  }

  await assertMainContainsCommit(commit, refs.get(MAIN_REF), run);

  const current = await run("git", ["branch", "--show-current"]);
  const currentBranch = current.stdout.trim();
  const head = await run("git", ["rev-parse", "HEAD"]);
  const branchHead = await run("git", ["rev-parse", "--verify", branchRef]);
  const status = await run("git", ["status", "--porcelain", "--untracked-files=all"]);
  const detachedRetry = allowDetached && currentBranch === "";
  if ((!detachedRetry && currentBranch !== branch) ||
      head.stdout.trim() !== commit || branchHead.stdout.trim() !== commit || status.stdout.trim()) {
    throw new Error(`当前工作树已变化，请检查 ${branch} 和未提交文件`);
  }
  await assertBranchWorktreeUse(run, branchRef, detachedRetry ? 0 : 1);

  if (refs.has(branchRef)) {
    const fetchUrl = await run("git", ["remote", "get-url", "origin"]);
    const pushUrls = await run("git", ["remote", "get-url", "--push", "--all", "origin"]);
    if (fetchUrl.stdout.trim() !== pushUrls.stdout.trim()) {
      throw new Error("origin 的读取与推送地址不同，无法确认要清理同一个远端");
    }
    await run("git", ["push", `--force-with-lease=${branchRef}:${commit}`, "origin", `:${branchRef}`]);
  }
  if (!detachedRetry) {
    const latest = await run("git", ["symbolic-ref", "HEAD"]);
    const latestHead = await run("git", ["rev-parse", "HEAD"]);
    if (latest.stdout.trim() !== branchRef || latestHead.stdout.trim() !== commit) {
      throw new Error(`当前工作树已离开发布分支或发布提交：${branch}`);
    }
    await run("git", ["switch", "--detach"]);
    if ((await run("git", ["rev-parse", "HEAD"])).stdout.trim() !== commit) {
      throw new Error(`工作树在分离前已离开发布提交：${branch}`);
    }
  }
  await assertBranchWorktreeUse(run, branchRef);
  await run("git", ["update-ref", "--no-deref", "-d", branchRef, commit]);
  await run("git", ["config", "--remove-section", `branch.${branch}`], { allowFailure: true });
  return true;
}

async function describeArtifact(path) {
  const [bytes, info] = await Promise.all([readFile(path), stat(path)]);
  return {
    name: basename(path),
    path,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    size: info.size,
  };
}

async function readRelease(tag) {
  const result = await execute("gh", [
    "release",
    "view",
    tag,
    "--json",
    "tagName,targetCommitish,isDraft,isPrerelease,url,assets",
  ]);
  return parseJson("gh release view", result.stdout);
}

async function assertPublishPrerequisites(tag) {
  await execute("gh", ["--version"]);
  await execute("gh", ["auth", "status"]);
  const releaseList = await execute("gh", [
    "release",
    "list",
    "--limit",
    "1000",
    "--json",
    "tagName,isDraft,isPrerelease",
  ]);
  const remoteTag = await execute("git", [
    "ls-remote",
    "--exit-code",
    "--tags",
    "origin",
    `refs/tags/${tag}`,
  ], { allowFailure: true });
  if (![0, 2].includes(remoteTag.code)) {
    throw new Error(`无法检查远端 Tag：${remoteTag.stderr.trim() || remoteTag.stdout.trim()}`);
  }
  assertVersionAvailable({
    releases: parseJson("gh release list", releaseList.stdout),
    remoteTagExists: remoteTag.code === 0,
    tag,
  });
}

async function publishRelease({ cleanupOnly = false } = {}) {
  const packageInfo = parseJson(
    "package.json",
    await readFile(join(projectRoot, "package.json"), "utf8"),
  );
  const names = releaseArtifactNames(packageInfo.name, packageInfo.version);
  const tag = `v${packageInfo.version}`;
  let branch = (await execute("git", ["branch", "--show-current"])).stdout.trim();
  const commit = (await execute("git", ["rev-parse", "HEAD"])).stdout.trim();
  if (cleanupOnly) {
    if (!branch) {
      const matches = await execute("git", [
        "branch", "--format=%(refname:short)", "--points-at", commit, "--list",
        `codex/canvas-lab-${tag}`, `codex/canvas-lab-agent-${tag}`,
      ]);
      const candidates = matches.stdout.trim().split("\n");
      if (candidates.length === 1) [branch] = candidates;
    }
    if (!isReleaseBranch(branch, tag)) throw new Error(`请切回 ${tag} 的临时发布分支再清理`);
  } else {
    await assertPublishCommitOnMain(commit);
    await assertPublishPrerequisites(tag);
    process.stdout.write(`\n→ 打包并验证 ${tag}\n`);
    await execute(process.execPath, ["scripts/release-pack.mjs"], { inherit: true });
    if ((await execute("git", ["rev-parse", "HEAD"])).stdout.trim() !== commit) {
      throw new Error("打包期间 HEAD 已变化，请从固定提交重新打包");
    }
  }

  const dist = join(projectRoot, "dist");
  const artifacts = await Promise.all([
    describeArtifact(join(dist, names.archive)),
    describeArtifact(join(dist, names.checksum)),
    describeArtifact(join(dist, names.manifest)),
  ]);

  if (!cleanupOnly) {
    const [archive, checksum, manifest] = artifacts;
    assertVerifiedArchive({
      archive,
      checksum: await readFile(checksum.path, "utf8"),
      manifest: parseJson("发布清单", await readFile(manifest.path, "utf8")),
      version: packageInfo.version,
      commit,
    });
    process.stdout.write(`\n→ 上传 ${tag} 草稿 Release\n`);
    await execute("gh", [
      "release",
      "create",
      tag,
      ...artifacts.map((artifact) => artifact.path),
      "--draft",
      "--target",
      commit,
      "--title",
      `Canvas Lab ${formatAppVersion(tag)}`,
      "--notes",
      buildReleaseNotes({ highlights: packageInfo.releaseNotes, names, tag }),
    ], { inherit: true });

    const draft = await readRelease(tag);
    verifyRemoteRelease({ artifacts, commit, expectedDraft: true, release: draft, tag });
    process.stdout.write("✓ 草稿附件名称、大小与 SHA-256 均通过远端校验\n");

    await execute("gh", ["release", "edit", tag, "--draft=false"]);
  }
  const published = await readRelease(tag);
  const releaseUrl = verifyRemoteRelease({
    artifacts,
    commit,
    expectedDraft: false,
    release: published,
    tag,
  });

  process.stdout.write(`✓ GitHub Release 已正式发布，附件已校验\n  ${releaseUrl}\n`);
  try {
    const sync = await syncLocalMain(commit);
    if (sync.status === "skipped") process.stderr.write(`\n本地 main 未自动同步：${sync.message}\n`);
    else process.stdout.write(`✓ 本地 main ${sync.status === "updated" ? "已快进至" : "已同步至"} ${sync.commit.slice(0, 8)}\n`);
  } catch (error) {
    process.stderr.write(`\n本地 main 未自动同步：${error.message}\n`);
  }
  try {
    if (await cleanupReleaseBranch({ branch, commit, tag, allowDetached: cleanupOnly })) {
      process.stdout.write(`✓ 已回收临时发布分支 ${branch}\n`);
    }
  } catch (error) {
    process.stderr.write(`\n临时发布分支清理未完成：${error.message}\n处理后在原发布工作树执行 npm run release:publish -- --cleanup-branch。\n`);
    process.exitCode = 1;
    return;
  }

  try {
    for (const artifact of artifacts) await rm(artifact.path, { force: true });
    process.stdout.write("✓ 已删除本地发布制品\n");
  } catch (error) {
    process.stderr.write(`\n本地发布制品清理未完成：${error.message}\n请检查 dist/ 中本次发布剩余的制品。\n`);
    process.exitCode = 1;
  }
}

const invokedDirectly = process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const args = process.argv.slice(2);
  const cleanupOnly = args.length === 1 && args[0] === "--cleanup-branch";
  if (args.length > 0 && !cleanupOnly) {
    process.stderr.write("用法：npm run release:publish [-- --cleanup-branch]\n");
    process.exitCode = 1;
  } else {
    publishRelease({ cleanupOnly }).catch((error) => {
      const operation = cleanupOnly ? "发布收尾失败" : "发布上传失败";
      process.stderr.write(`\n${operation}：${error.message}\n`);
      process.exitCode = 1;
    });
  }
}
