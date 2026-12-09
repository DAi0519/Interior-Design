/**
 * [INPUT]: 依赖 node:test/assert、本机 Git、临时仓库与 release-publish 的发布校验、主线同步和分支收尾函数
 * [OUTPUT]: 验证发布准入、附件一致性、主线快进和用户改动保护，以及临时发布分支回收
 * [POS]: scripts 的 GitHub 发布规则测试，只操作临时本地仓库，不调用 GitHub
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  assertPublishCommitOnMain,
  assertVerifiedArchive,
  assertVersionAvailable,
  buildReleaseNotes,
  cleanupReleaseBranch,
  syncLocalMain,
  verifyRemoteRelease,
} from "./release-publish.mjs";
import { RELEASE_BROWSER_SMOKE } from "./release-files.mjs";

const artifact = {
  name: "canvas-lab-v0.2.0.zip",
  sha256: "abc123",
  size: 42,
};
const release = {
  assets: [{
    digest: "sha256:abc123",
    name: artifact.name,
    size: artifact.size,
    state: "uploaded",
  }],
  isDraft: true,
  isPrerelease: false,
  tagName: "v0.2.0",
  targetCommitish: "commit-123",
  url: "https://github.test/releases/v0.2.0",
};

test("未占用的版本允许进入 GitHub 发布流程", () => {
  assert.doesNotThrow(() => assertVersionAvailable({
    releases: [{ tagName: "v0.1.0" }],
    remoteTagExists: false,
    tag: "v0.2.0",
  }));
});

test("已有 Release 或远端 Tag 会阻断重复发布", () => {
  assert.throws(
    () => assertVersionAvailable({
      releases: [{ tagName: "v0.2.0" }],
      remoteTagExists: false,
      tag: "v0.2.0",
    }),
    /已存在 GitHub Release/,
  );
  assert.throws(
    () => assertVersionAvailable({
      releases: [],
      remoteTagExists: true,
      tag: "v0.2.0",
    }),
    /已存在远端 Tag/,
  );
});

test("发布只接收与候选提交和浏览器验收回执一致的 ZIP", () => {
  const manifest = {
    schemaVersion: 2,
    version: "0.2.0",
    commit: release.targetCommitish,
    archive: artifact.name,
    sha256: artifact.sha256,
    browserSmoke: RELEASE_BROWSER_SMOKE,
  };
  const expected = {
    manifest,
    archive: artifact,
    checksum: `${artifact.sha256}  ${artifact.name}\n`,
    version: manifest.version,
    commit: manifest.commit,
  };
  assert.doesNotThrow(() => assertVerifiedArchive(expected));
  for (const difference of [
    { manifest: { ...manifest, browserSmoke: undefined } },
    { commit: "other-commit" },
    { archive: { ...artifact, sha256: "other-digest" } },
    { checksum: "other-digest" },
  ]) {
    assert.throws(() => assertVerifiedArchive({ ...expected, ...difference }), /候选 ZIP/);
  }
});

test("Release 文案包含版本亮点且不写内部使用者称谓", () => {
  const notes = buildReleaseNotes({
    highlights: ["四个出图模型统一可选", "飞书支持增量补充授权"],
    names: {
      archive: "canvas-lab-v0.2.0.zip",
      checksum: "canvas-lab-v0.2.0.sha256",
      manifest: "canvas-lab-v0.2.0.manifest.json",
    },
    tag: "v0.2.0",
  });
  assert.match(notes, /四个出图模型统一可选/);
  assert.match(notes, /飞书支持增量补充授权/);
  assert.doesNotMatch(notes, /实习生/);
});

test("远端 Release 必须匹配提交、状态、大小与摘要", () => {
  assert.equal(verifyRemoteRelease({
    artifacts: [artifact],
    commit: "commit-123",
    expectedDraft: true,
    release,
    tag: "v0.2.0",
  }), release.url);

  assert.throws(
    () => verifyRemoteRelease({
      artifacts: [artifact],
      commit: "commit-123",
      expectedDraft: true,
      release: {
        ...release,
        assets: [{ ...release.assets[0], digest: "sha256:wrong" }],
      },
      tag: "v0.2.0",
    }),
    /摘要不匹配/,
  );
});

async function makeReleaseRepository(t, {
  merged = true,
  matchingTag = true,
  publishedBranch = true,
  branch = "codex/canvas-lab-v0.2.0",
} = {}) {
  const root = await mkdtemp(join(tmpdir(), "canvas-lab-release-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const worktree = join(root, "source");
  const origin = join(root, "origin.git");
  const tag = "v0.2.0";
  await mkdir(worktree);
  const run = (command, args, { allowFailure = false } = {}) => {
    const { status: code, stdout, stderr, error } = spawnSync(command, args, {
      cwd: worktree,
      encoding: "utf8",
    });
    if (error) throw error;
    if (code !== 0 && !allowFailure) throw new Error(stderr.trim());
    return { code, stdout, stderr };
  };
  const git = (...args) => run("git", args).stdout.trim();
  git("init", "--bare", "--initial-branch=main", origin);
  git("init", "--initial-branch=main");
  git("config", "user.name", "Canvas Lab Test");
  git("config", "user.email", "canvas-lab-test@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("config", "tag.gpgSign", "false");
  git("remote", "add", "origin", origin);
  await writeFile(join(worktree, ".gitignore"), "dist/\n");
  git("add", ".gitignore");
  git("commit", "-m", "Base");
  const base = git("rev-parse", "HEAD");
  git("switch", "-c", branch);
  git("commit", "--allow-empty", "-m", "Release");
  const commit = git("rev-parse", "HEAD");
  git("tag", "-a", tag, "-m", "Published release", matchingTag ? commit : base);
  const refs = [`${merged ? commit : base}:refs/heads/main`, `refs/tags/${tag}`];
  if (publishedBranch) refs.push(`refs/heads/${branch}`);
  git("push", "origin", ...refs);
  await mkdir(join(worktree, "dist"));
  await writeFile(join(worktree, "dist", "worktree-evidence"), "kept");
  return { base, branch, commit, git, origin, run, tag, worktree };
}

test("发布前以实际远端 main 为准，提交只在远端发布分支时拒绝", async (t) => {
  const { base, branch, commit, git, run } = await makeReleaseRepository(t, { merged: false });
  assert.equal(git("ls-remote", "origin", `refs/heads/${branch}`), `${commit}\trefs/heads/${branch}`);
  git("switch", "--detach", commit);
  git("update-ref", "refs/remotes/origin/main", commit);
  await assert.rejects(assertPublishCommitOnMain(commit, run), /尚未合入远端 main/);

  git("push", "origin", `${commit}:refs/heads/main`);
  git("update-ref", "refs/remotes/origin/main", base);
  await assert.doesNotReject(assertPublishCommitOnMain(commit, run));

  git("commit", "--allow-empty", "-m", "Advance main");
  git("push", "origin", "HEAD:refs/heads/main");
  git("switch", "--detach", commit);
  await assert.doesNotReject(assertPublishCommitOnMain(commit, run));
});

test("发布收尾快进另一个工作树的 main，保留发布工作树与远端标签", async (t) => {
  const { branch, commit, git, run, tag, worktree } = await makeReleaseRepository(t);
  const checkout = join(worktree, "..", "main with spaces");
  git("worktree", "add", checkout, "main");
  await writeFile(join(worktree, "published.txt"), "remote main\n");
  git("add", "published.txt");
  git("commit", "-m", "Advance remote main after release");
  const latest = git("rev-parse", "HEAD");
  git("push", "origin", "HEAD:refs/heads/main");
  git("switch", "--detach", commit);
  git("update-ref", "refs/remotes/origin/main", commit);

  assert.deepEqual(await syncLocalMain(commit, run), { status: "updated", commit: latest });
  assert.equal(git("-C", checkout, "rev-parse", "HEAD"), latest);
  assert.equal(git("rev-parse", "origin/main"), latest);
  assert.equal(await readFile(join(checkout, "published.txt"), "utf8"), "remote main\n");
  assert.equal(git("rev-parse", "HEAD"), commit);
  assert.equal(git("rev-parse", branch), latest);
  assert.equal(git("ls-remote", "origin", `refs/tags/${tag}^{}`), `${commit}\trefs/tags/${tag}^{}`);
  assert.deepEqual(await syncLocalMain(commit, run), { status: "current", commit: latest });
});

test("main 未检出时也能普通快进，本地发布分支不动", async (t) => {
  const { branch, commit, git, run } = await makeReleaseRepository(t);
  assert.deepEqual(await syncLocalMain(commit, run), { status: "updated", commit });
  assert.equal(git("rev-parse", "main"), commit);
  assert.equal(git("branch", "--show-current"), branch);
});

test("main 有独有提交或暂存和未跟踪改动时，只提示并保留现场", async (t) => {
  const { base, commit, git, run, worktree } = await makeReleaseRepository(t);
  const checkout = join(worktree, "..", "main");
  git("worktree", "add", checkout, "main");
  const atMain = (...args) => git("-C", checkout, ...args);
  await writeFile(join(checkout, "staged.txt"), "staged\n");
  await writeFile(join(checkout, "untracked.txt"), "untracked\n");
  atMain("add", "staged.txt");
  const before = atMain("status", "--porcelain");

  const dirty = await syncLocalMain(commit, run);
  assert.equal(dirty.status, "skipped");
  assert.match(dirty.message, /未提交/);
  assert.equal(atMain("rev-parse", "HEAD"), base);
  assert.equal(atMain("status", "--porcelain"), before);
  assert.equal(await readFile(join(checkout, "untracked.txt"), "utf8"), "untracked\n");

  atMain("add", "untracked.txt");
  atMain("commit", "-m", "Local work");
  const localTip = atMain("rev-parse", "HEAD");
  const diverged = await syncLocalMain(commit, run);
  assert.equal(diverged.status, "skipped");
  assert.match(diverged.message, /1 个独有提交/);
  assert.equal(atMain("rev-parse", "HEAD"), localTip);
  assert.equal(git("ls-remote", "origin", "refs/heads/main"), `${commit}\trefs/heads/main`);
});

test("快进也保护与新跟踪文件冲突的本机忽略文件", async (t) => {
  const { base, commit, git, run, worktree } = await makeReleaseRepository(t);
  git("add", "--force", "dist/worktree-evidence");
  git("commit", "-m", "Track previously ignored file");
  git("push", "origin", "HEAD:refs/heads/main");
  const checkout = join(worktree, "..", "main");
  const ignoredFile = join(checkout, "dist", "worktree-evidence");
  git("worktree", "add", checkout, "main");
  await mkdir(join(checkout, "dist"));
  await writeFile(ignoredFile, "my local file\n");
  assert.equal(git("-C", checkout, "status", "--porcelain"), "");

  await assert.rejects(syncLocalMain(commit, run), /would be overwritten/);
  assert.equal(git("rev-parse", "main"), base);
  assert.equal(await readFile(ignoredFile, "utf8"), "my local file\n");
});

test("检查结束后才出现的本地提交也受 Git 快进守卫保护", async (t) => {
  const { commit, git, run, worktree } = await makeReleaseRepository(t);
  const checkout = join(worktree, "..", "main");
  git("worktree", "add", checkout, "main");
  let localTip;
  const commitBeforeMerge = (command, args, options) => {
    if (args[0] === "-C" && args[2] === "merge") {
      git("-C", checkout, "commit", "--allow-empty", "-m", "Concurrent local work");
      localTip = git("rev-parse", "main");
    }
    return run(command, args, options);
  };
  await assert.rejects(syncLocalMain(commit, commitBeforeMerge), /fast-forward/);
  assert.equal(git("rev-parse", "main"), localTip);
});

test("正式标签已合入时回收同版本分支，工作树和标签保留", async (t) => {
  const { branch, commit, git, run, tag } = await makeReleaseRepository(t);
  assert.equal(await cleanupReleaseBranch({ branch, commit, tag }, run), true);
  assert.equal(git("branch", "--show-current"), "");
  assert.equal(git("rev-parse", "HEAD"), commit);
  assert.equal(git("branch", "--list", branch), "");
  assert.equal(git("ls-remote", "--heads", "origin", `refs/heads/${branch}`), "");
  assert.equal(git("ls-remote", "origin", `refs/tags/${tag}^{}`), `${commit}\trefs/tags/${tag}^{}`);
  assert.match(git("status", "--porcelain", "--ignored"), /!! dist\//);
});

test("远端发布分支已不存在时仍可回收本地发布分支", async (t) => {
  const { branch, commit, git, run, tag } = await makeReleaseRepository(t, {
    branch: "codex/canvas-lab-agent-v0.2.0",
    publishedBranch: false,
  });
  assert.equal(await cleanupReleaseBranch({ branch, commit, tag }, run), true);
  assert.equal(git("branch", "--list", branch), "");
});

test("错误标签、尚未合入的提交和普通分支均保留", async (t) => {
  const forbidden = () => assert.fail("普通分支不应执行 Git");
  for (const branch of ["main", "", "codex/canvas-lab-v0.2.1", "feature/gallery"]) {
    assert.equal(await cleanupReleaseBranch({ branch, commit: "unused", tag: "v0.2.0" }, forbidden), false);
  }

  for (const [options, error] of [[{ matchingTag: false }, /标签未指向/], [{ merged: false }, /尚未合入/]]) {
    const { branch, commit, git, run, tag } = await makeReleaseRepository(t, options);
    await assert.rejects(cleanupReleaseBranch({ branch, commit, tag }, run), error);
    assert.equal(git("branch", "--show-current"), branch);
    assert.equal(git("ls-remote", "origin", `refs/heads/${branch}`), `${commit}\trefs/heads/${branch}`);
  }
});

test("远端分支在检查后移动时保留本地和远端分支", async (t) => {
  const { base, branch, commit, git, origin, run, tag } = await makeReleaseRepository(t);
  const branchRef = `refs/heads/${branch}`;
  const moveBeforePush = (command, args, options) => {
    if (args[0] === "push") git("--git-dir", origin, "update-ref", branchRef, base, commit);
    return run(command, args, options);
  };
  await assert.rejects(cleanupReleaseBranch({ branch, commit, tag }, moveBeforePush), /stale info/);
  assert.equal(git("branch", "--show-current"), branch);
  assert.equal(git("ls-remote", "origin", branchRef), `${base}\t${branchRef}`);
});

test("本地分支在清理前移动时以原提交保护分支引用", async (t) => {
  const { base, branch, commit, git, run, tag } = await makeReleaseRepository(t, { publishedBranch: false });
  const branchRef = `refs/heads/${branch}`;
  const moveBeforeDelete = (command, args, options) => {
    if (args[0] === "update-ref") git("update-ref", branchRef, base, commit);
    return run(command, args, options);
  };
  await assert.rejects(cleanupReleaseBranch({ branch, commit, tag }, moveBeforeDelete), /expected/);
  assert.equal(git("rev-parse", branchRef), base);
  assert.equal(git("rev-parse", "HEAD"), commit);
});

test("已分离且远端分支已删时可续做，但仍检查其他工作树占用", async (t) => {
  const { branch, commit, git, run, tag, worktree } = await makeReleaseRepository(t, { publishedBranch: false });
  const input = { branch, commit, tag, allowDetached: true };
  git("switch", "--detach", commit);
  const other = join(worktree, "..", "other");
  git("worktree", "add", other, branch);
  await assert.rejects(cleanupReleaseBranch(input, run), /仍在其他工作树中使用/);
  git("worktree", "remove", other);
  assert.equal(await cleanupReleaseBranch(input, run), true);
  assert.equal(git("branch", "--list", branch), "");
  assert.equal(git("rev-parse", "HEAD"), commit);
});
