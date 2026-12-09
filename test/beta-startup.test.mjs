/**
 * [INPUT]: 依赖批量跑图启动加载器、Node 内存请求替身和虚拟定时器
 * [OUTPUT]: 验证资源单独结算、失败文案、超时取消和过期响应隔离
 * [POS]: test 的批量跑图启动边界测试，不访问网络或浏览器
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import { createBetaStartup } from "../public/beta-startup.js";

function fixture() {
  const requests = [];
  const startup = createBetaStartup((path, { signal }) => new Promise((resolve, reject) => {
    requests.push({ path, signal, resolve, reject });
  }));
  return { startup, requests };
}

test("三个启动请求独立结算，模型目录成功不等待风格配置或失败的工作流", async () => {
  const { startup, requests } = fixture();
  const catalogUpdates = [], workflowUpdates = [], styleUpdates = [];
  const catalog = startup.catalog((...update) => catalogUpdates.push(update));
  const workflows = startup.workflows((...update) => workflowUpdates.push(update));
  const styles = startup.styles((...update) => styleUpdates.push(update));

  assert.deepEqual(requests.map(({ path }) => path), ["/api/catalog", "/api/beta/config", "/api/styles"]);
  assert.deepEqual(catalogUpdates, [[null, "正在读取模型目录…"]]);
  requests[0].resolve({ models: ["一号模型"] });
  await catalog;
  assert.deepEqual(catalogUpdates.at(-1), [{ models: ["一号模型"] }, ""]);
  assert.equal(styleUpdates.length, 1);
  assert.equal(requests[2].signal.aborted, false);

  requests[1].reject(new Error("请求失败"));
  await workflows;
  assert.deepEqual(workflowUpdates.at(-1), [null, "读取批量工作流配置失败，请刷新重试"]);
  requests[2].resolve({ styles: [] });
  await styles;
  assert.deepEqual(styleUpdates.at(-1), [{ styles: [] }, ""]);
});

test("刷新同一资源取消旧请求，旧接口即使忽略取消仍不会覆盖新结果", async () => {
  const { startup, requests } = fixture();
  const oldUpdates = [], newUpdates = [];
  const old = startup.catalog((...update) => oldUpdates.push(update));
  const latest = startup.catalog((...update) => newUpdates.push(update));
  await old;
  assert.equal(requests[0].signal.aborted, true);
  assert.equal(requests[1].signal.aborted, false);

  requests[1].resolve({ models: ["当前目录"] });
  await latest;
  requests[0].resolve({ models: ["旧目录"] });
  await Promise.resolve();
  assert.deepEqual(oldUpdates, [[null, "正在读取模型目录…"]]);
  assert.deepEqual(newUpdates, [[null, "正在读取模型目录…"], [{ models: ["当前目录"] }, ""]]);
});

test("资源超时时真正取消底层请求并结算，忽略取消的迟到结果无效", async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { startup, requests } = fixture();
  const updates = [];
  const styles = startup.styles((...update) => updates.push(update));
  context.mock.timers.tick(44_999);
  assert.equal(updates.length, 1);
  assert.equal(requests[0].signal.aborted, false);
  context.mock.timers.tick(1);
  await styles;
  assert.equal(requests[0].signal.aborted, true);
  requests[0].resolve({ styles: ["迟到的风格"] });
  await Promise.resolve();
  assert.deepEqual(updates, [[null, "正在读取风格和提示词配置…"], [null, "读取风格和提示词配置超时，请刷新重试"]]);
});

test("调用方的渲染错误向上传递，避免误当成网络失败", async () => {
  const startup = createBetaStartup(async () => ({ models: [] }));
  const renderError = new Error("渲染错误");
  await assert.rejects(startup.catalog(() => { throw renderError; }), renderError);
  const updates = [];
  await assert.rejects(startup.catalog((value, issue) => {
    updates.push([value, issue]);
    if (value) throw renderError;
  }), renderError);
  assert.deepEqual(updates, [[null, "正在读取模型目录…"], [{ models: [] }, ""]]);
});
