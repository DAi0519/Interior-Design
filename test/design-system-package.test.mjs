/**
 * [INPUT]: 依赖独立设计系统包、参数分区与环境效果、任务反馈和账单导出示例
 * [OUTPUT]: 验证资产闭包、原生字段、出图参数组合、状态语义及全功能参数排版和右侧验收证据
 * [POS]: test 的可移植性回归，避免新依赖再次绑定 Canvas Lab 宿主
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { FixtureElement } from "./choice-element-fixture.mjs";
import { mountEnvironmentEffect } from "../public/environment-effect.js";

const directory = new URL("../public/design-system/", import.meta.url);

test("Lucide 图集与语义目录一致，运行包包含随附许可证", async () => {
  const { iconCatalog } = await import(new URL("icon-catalog.js", directory));
  const [sprite, license, manifest, project] = await Promise.all([
    readFile(new URL("icons.svg", directory), "utf8"),
    readFile(new URL("lucide-LICENSE.txt", directory), "utf8"),
    readFile(new URL("package.json", directory), "utf8"),
    readFile(new URL("../../package.json", directory), "utf8"),
  ]);
  const ids = Array.from(sprite.matchAll(/<symbol id="([^"]+)" viewBox="0 0 24 24"/g), ([, id]) => id);
  assert.deepEqual(ids, iconCatalog.map(([id]) => id));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(sprite.includes(`lucide-static ${JSON.parse(project).devDependencies["lucide-static"]}`));
  assert.doesNotMatch(sprite, /stroke-width="2"|<script\b/);
  assert.match(license, /ISC License/);
  assert.match(license, /The MIT License.*Feather|Feather project/);
  assert.ok(JSON.parse(manifest).files.includes("lucide-LICENSE.txt"));
});

test("短提示跟随当前工作区且旧动作的取消不清除后发消息", async () => {
  const { bindToast } = await import(new URL("index.js", directory));
  const timers = new Map();
  let next = 0;
  const doc = { defaultView: {
    clearTimeout(id) { timers.delete(id); },
    setTimeout(callback) { timers.set(++next, callback); return next; },
  } };
  const node = new FixtureElement("DIV", doc);
  const first = new FixtureElement("SECTION", doc);
  const second = new FixtureElement("SECTION", doc);
  for (const host of [first, second]) host.prepend = child => host.append(child);
  let host = first;
  const toast = bindToast(node, { host: () => host });
  const dismiss = toast("图已移除");
  assert.equal(node.parentNode, first);
  assert.equal(first.classList.contains("ds-toast-host"), true);
  host = second;
  toast("文件无法读取");
  dismiss();
  assert.equal(node.parentNode, second);
  assert.equal(node.textContent, "文件无法读取");
  assert.equal(node.hidden, false);
  assert.equal(timers.size, 1);
  timers.get(next)();
  assert.equal(node.hidden, true);
});

test("右侧面板和工具栏验收覆盖目录中全部功能并引用本地实测截图", async () => {
  const { workspaceAudit } = await import(new URL("review/workspace-audit-data.js", directory));
  const { toolbarAudit } = await import(new URL("review/toolbar-audit-data.js", directory));
  const { feedbackAudit } = await import(new URL("review/feedback-audit-data.js", directory));
  const workbench = await readFile(new URL("../index.html", directory), "utf8");
  const modes = Array.from(workbench.matchAll(/data-feature-mode="([^"]+)"/g), ([, id]) => id);
  assert.deepEqual(workspaceAudit.map(entry => entry.id), modes);
  assert.deepEqual(toolbarAudit.map(entry => entry.id), modes);
  assert.deepEqual(feedbackAudit.map(entry => entry.id), modes);

  const images = new Set();
  for (const { states } of workspaceAudit) {
    for (const key of ["empty", "uploading", "uploaded", "replaced", "cleared", "running", "failed", "recovery"]) {
      assert.ok(states[key]?.text, `缺少右侧面板状态 ${key}`);
    }
  }
  for (const { id, empty, uploaded, task } of toolbarAudit) {
    assert.ok(empty && uploaded && task, `缺少 ${id} 的工具栏显隐记录`);
  }
  for (const { id, empty, loading, error, guidance } of feedbackAudit) {
    assert.ok(empty && loading && error && guidance, `缺少 ${id} 的右侧提示记录`);
  }
  for (const { states } of [...workspaceAudit, ...toolbarAudit, ...feedbackAudit]) {
    for (const { evidence, image } of Object.values(states)) {
      if (evidence === "live" || evidence === "response-fixture") {
        assert.match(image, /^[A-Za-z0-9-]+\.webp$/);
        images.add(image);
      }
    }
  }
  await Promise.all(Array.from(images, async (image) => {
    const bytes = await readFile(new URL(`review/workspace-evidence/${image}`, directory));
    assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
  }));
});

test("参数栏排版验收覆盖每个功能并展示桌面与触屏的浏览器读数", async () => {
  const { workspaceAudit } = await import(new URL("review/workspace-audit-data.js", directory));
  const { parameterTypeAudit } = await import(new URL("review/parameter-type-audit-data.js", directory));
  assert.deepEqual(Object.keys(parameterTypeAudit), workspaceAudit.map(entry => entry.id));
  for (const { id } of workspaceAudit) {
    const { profiles } = parameterTypeAudit[id];
    assert.deepEqual(Object.keys(profiles), ["desktop", "touch"], id);
    for (const { items } of Object.values(profiles)) {
      assert.ok(items.some(item => item.role === "分区标题"), id);
      assert.ok(items.some(item => ["下拉值", "控件值", "占位文字"].includes(item.role)), id);
      for (const { role, text, size, lineHeight, weight } of items) {
        assert.ok(text.trim(), id);
        assert.match(size, /^\d+(?:\.\d+)?px$/);
        assert.match(lineHeight, /^\d+(?:\.\d+)?px$/);
        assert.match(weight, /^\d+$/);
        if (role === "下拉值") assert.deepEqual([size, lineHeight], ["12px", "18px"], id);
      }
    }
  }
});

test("设计系统的静态和模块依赖留在独立包内", async () => {
  const manifest = JSON.parse(await readFile(new URL("package.json", directory), "utf8"));
  const visited = new Set();
  async function inspect(url) {
    assert.ok(url.href.startsWith(directory.href), `依赖超出设计系统目录：${url.href}`);
    if (visited.has(url.href)) return;
    visited.add(url.href);
    const bytes = await readFile(url);
    if (url.pathname.endsWith(".woff2")) {
      assert.equal(bytes.toString("ascii", 0, 4), "wOF2");
      return;
    }
    const body = bytes.toString("utf8");
    const dependencies = [
      ...body.matchAll(/\b(?:from|import)\s+["']([^"']+)["']/g),
      ...body.matchAll(/url\(\s*["']?([^"'\s)]+)["']?\s*\)/g),
      ...body.matchAll(/\b(?:src|href)="([^"]+)"/g),
    ];
    for (const [, path] of dependencies) {
      // --- 模板插值引用由宿主提供，包内资源检查只追踪静态依赖 ---
      if (!path.startsWith("data:") && !path.includes("${")) await inspect(new URL(path, url));
    }
  }

  for (const path of Object.values(manifest.exports)) await inspect(new URL(path, directory));
  await inspect(new URL("demo/index.html", directory));
  assert.equal(manifest.exports["./icons.svg"], "./icons.svg");
  assert.ok(manifest.files.includes("*.svg"));
  assert.ok(manifest.files.includes("inter-latin-wght-normal.woff2"));
  assert.ok(manifest.files.includes("inter-OFL-1.1.txt"));
});

test("纯 ES 模块入口可在独立宿主引入", async () => {
  const designSystem = await import(new URL("index.js", directory));
  for (const name of ["bindActionButton", "bindCanvasViewSwitch", "bindChoiceSelect", "bindFileDrop",
    "bindOverlayDismiss", "bindToast", "bindWorkspaceIdle", "bindWorkspaceReadNotice", "workspaceIdleState", "confirmTaskSnapshot", "createIcon", "iconHref", "createParameterField", "createRefreshAction",
    "enhanceNativeSelect", "enhanceOutputParameters", "mountOutputParameters", "mountParameterPanel",
    "mountParameterSection", "observeNativeSelects", "renderTaskFeedbackRegion", "taskFeedback", "watchTask",
    "bindChoiceGrid", "bindChoiceRadios", "bindConditionalField", "bindModalKeyboard", "canvasToolbarButtonMarkup", "createCanvasToolbarGroup",
    "createIndexedChip", "createMediaAttachment", "createMediaCaption", "createMediaRemoveButton", "createMediaThumbnail",
    "createProgressBar", "renderIndexedChip", "renderProgress", "renderStatusText", "updateCanvasToolbarButton"]) {
    assert.equal(typeof designSystem[name], "function");
  }
});

test("右侧空闲状态区分缺图、读取、部分上传、已上传和纯文字", async () => {
  const { workspaceIdleState } = await import(new URL("index.js", directory));
  assert.deepEqual(workspaceIdleState({ requiredSources: 1 }), {
    kind: "awaiting-source", title: "等待上传原图", actionLabel: "上传原图",
  });
  assert.deepEqual(workspaceIdleState({ requiredSources: 2, sourceCount: 1 }), {
    kind: "awaiting-source", title: "已添加 1 / 2 张", actionLabel: "继续上传",
  });
  assert.equal(workspaceIdleState({ requiredSources: 1, sourceCount: 1 }).kind, "source-ready");
  assert.equal(workspaceIdleState().kind, "ready");
  assert.deepEqual(workspaceIdleState({ requiredSources: 1, reading: true }), {
    kind: "reading-source", title: "正在读取原图", actionLabel: "",
  });
  assert.equal(workspaceIdleState({ sourceCount: 1, reading: true }).title, "正在读取新图");
});

test("进度和编号组件能独立更新，保留原位操作节点", async () => {
  const { createProgressBar, renderProgress, createIndexedChip, renderIndexedChip } = await import(new URL("index.js", directory));
  const doc = {
    createElement(tag) { return new FixtureElement(tag.toUpperCase(), this); },
    createElementNS(_namespace, tag) { return this.createElement(tag); },
  };
  const { element, fill } = createProgressBar(doc, { label: "示例" });
  renderProgress(element, { fill, value: 6, total: 3, valueText: "完成" });
  assert.equal(fill.style.transform, "scaleX(1)");
  assert.equal(element.getAttribute("aria-valuenow"), "3");
  assert.equal(element.getAttribute("aria-valuetext"), "完成");
  renderProgress(element, { fill, value: 0, total: 0 });
  assert.equal(element.getAttribute("aria-valuenow"), null);
  assert.equal(element.getAttribute("aria-valuetext"), null);
  const chip = createIndexedChip(doc, { interactive: true, removable: true });
  const textChip = createIndexedChip(doc);
  const [label, remove] = chip.children;
  renderIndexedChip(chip, { index: 2, label: "桌面", note: "改为木纹", labelAction: "定位桌面", removeAction: "移除引用" });
  renderIndexedChip(textChip, { index: 2, label: "桌面" });
  assert.equal(textChip.children[0].children[1].textContent.trim(), label.children[1].textContent);
  assert.match(remove.children[0].children[0].getAttribute("href"), /icons\.svg#close$/);
  assert.equal(label.getAttribute("aria-description"), "改为木纹");
  assert.equal(remove.getAttribute("aria-label"), "移除引用");
  renderIndexedChip(chip, { index: 2, label: "餐桌" });
  assert.equal(chip.children[0], label);
  assert.equal(label.children[1].textContent, "餐桌");
  assert.equal(label.getAttribute("aria-description"), null);
});

test("环境效果共用两个字段的取值、刷新与状态，分区更新保留原生节点", async () => {
  const doc = {
    activeElement: null,
    createElement(tag) { return new FixtureElement(tag, this); },
    createTextNode(text) { return Object.assign(this.createElement("#text"), { textContent: text }); },
    createElementNS(_namespace, tag) { return this.createElement(tag); },
  };
  const root = doc.createElement("section");
  const environment = mountEnvironmentEffect(root);
  const [header, fields, note] = root.children;
  const [heading, promptActions] = header.children;
  assert.ok(root.classList.contains("parameter-field-section"));
  assert.ok(fields.classList.contains("parameter-fields"));
  assert.deepEqual(fields.children.map(field => field.dataset.parameterField), ["time", "weather"]);
  assert.equal(root.attributes.get("aria-labelledby"), heading.id);
  assert.deepEqual(environment.time.children.map(option => [option.value, option.textContent]), [
    ["preserve", "保持原时段"], ["daytime", "白天"], ["dusk", "黄昏"], ["night", "夜晚"],
  ]);
  assert.equal(environment.weather.children.at(-1).value, "foggy");
  assert.equal(fields.attributes.has("aria-describedby"), false);
  assert.equal(root.children.length, 3);
  assert.equal(note.id, "effectPromptNote");
  assert.equal(note.hidden, true);
  assert.equal(promptActions.children[1], environment.refresh);
  environment.time.value = "night";
  environment.refresh.focus();
  environment.setRefreshing(true);
  assert.equal(environment.refresh.disabled, false);
  assert.equal(environment.refresh.attributes.get("aria-busy"), "true");
  assert.equal(environment.refresh.attributes.get("aria-disabled"), "true");
  environment.setPromptStatus({ availability: "Prompt v14 · 已上架", ready: true });
  environment.setPromptStatus({ availability: "Prompt v14 · 已上架", note: "读取失败，请再试", ready: true });
  environment.setRefreshing(false);
  assert.equal(environment.time.value, "night");
  assert.equal(fields.children[0].children[1], environment.time);
  assert.equal(note.hidden, false);
  assert.equal(doc.activeElement, environment.refresh);
  assert.equal(environment.refresh.attributes.get("aria-busy"), "false");

  const { createParameterField, mountOutputParameters } = await import(new URL("index.js", directory));
  const output = doc.createElement("section");
  const { field } = createParameterField(doc, { key: "ratio", label: "比例", control: doc.createElement("select") });
  root.setAttribute("data-parameter-nested", "");
  const result = mountOutputParameters(output, { fields: [field], content: [root] });
  assert.equal(result.heading.textContent, "出图参数");
  assert.equal(result.fields.children[0], field);
  assert.ok(result.root.classList.contains("parameter-field-section"));
  assert.ok(result.fields.classList.contains("parameter-fields"));
  assert.equal(field.dataset.parameterField, "ratio");
  assert.deepEqual(output.children, [result.header, result.fields, root]);
  assert.equal(environment.time.value, "night");
  assert.equal(root.children[0].children[1].children[1], environment.refresh);
  const existingFields = doc.createElement("div");
  const legacyField = doc.createElement("label");
  legacyField.dataset.outputParameter = "resolution";
  existingFields.append(legacyField);
  existingFields.querySelectorAll = () => [legacyField];
  mountOutputParameters(output, { fieldContainer: existingFields });
  assert.equal(existingFields.children[0], legacyField);
  assert.equal(legacyField.dataset.parameterField, "resolution");
  assert.equal(legacyField.dataset.outputParameter, "resolution");
});

test("共享文件输入保留追加与替换语义，锁定期间拒绝各处拖放", async () => {
  const { bindFileDrop } = await import(new URL("index.js", directory));
  const doc = {};
  const input = new FixtureElement("input", doc), dropZone = new FixtureElement("div", doc);
  const canvas = new FixtureElement("section", doc), list = new FixtureElement("div", doc);
  const child = new FixtureElement("span", doc);
  dropZone.append(child);
  const files = [{ name: "test.webp" }];
  const transfer = { types: ["Files"], files };
  let enabled = true;
  const submitted = [];
  bindFileDrop({ input, dropZone, list, additionalDropZones: [canvas], dropIndicator: dropZone,
    onFiles: (incoming, { replace }) => submitted.push([incoming[0], replace]),
    isEnabled: () => enabled, canReplace: () => true,
  });
  input.files = files;
  input.value = "test.webp";
  input.emit("change");
  assert.equal(input.value, "");
  assert.equal(dropZone.emit("dragover", { dataTransfer: { types: ["text/plain"] } }).prevented, undefined);
  assert.ok(!dropZone.classList.contains("dragging"));
  dropZone.emit("dragover", { dataTransfer: transfer });
  dropZone.emit("dragleave", { relatedTarget: child });
  assert.ok(dropZone.classList.contains("dragging"));
  canvas.emit("drop", { dataTransfer: transfer });
  assert.ok(!dropZone.classList.contains("dragging"));
  list.emit("drop", { dataTransfer: transfer });
  enabled = false;
  canvas.emit("dragover", { dataTransfer: transfer });
  assert.equal(transfer.dropEffect, "none");
  assert.ok(!dropZone.classList.contains("dragging"));
  assert.equal(canvas.emit("drop", { dataTransfer: transfer }).prevented, true);
  assert.deepEqual(submitted, [[files[0], false], [files[0], false], [files[0], true]]);
});

test("出图、飞书与查询各自表达事实及恢复动作", async () => {
  const { taskFeedback } = await import(new URL("index.js", directory));
  const waiting = taskFeedback({ status: "unconfirmed", total: 5, generated: 2 });
  assert.equal(waiting.title, "任务状态待确认");
  assert.equal(waiting.actionLabel, "检查现有任务");
  assert.equal(waiting.generationLabel, "已出图 2 / 5 张");
  assert.equal(taskFeedback({ status: "unconfirmed", checking: true }).actionLabel, "正在检查…");

  const partial = taskFeedback({ status: "failed", total: 5, generated: 2, syncStatus: "failed", synced: 1 });
  assert.equal(partial.title, "部分出图");
  assert.equal(partial.syncLabel, "飞书同步失败");
  assert.equal(partial.syncCount, "已同步 1 / 2 张");
  assert.equal(partial.syncActionLabel, "重试同步");
  assert.equal(partial.actionLabel, "");

  const all = taskFeedback({ status: "failed", total: 5, generated: 5, syncStatus: "failed", synced: 3 });
  assert.equal(all.title, "出图完成");
  assert.equal(all.syncLabel, "飞书同步失败");
  assert.equal(taskFeedback({ status: "finished", total: 5 }).title, "出图失败");
  assert.equal(taskFeedback({ status: "finished", total: 5, generated: 1, syncStatus: "unconfirmed" }).syncActionLabel, "检查同步状态");
  assert.equal(taskFeedback({ status: "finished", total: 5, generated: 5, syncStatus: "synced" }).syncActionLabel, "");
});

test("执行按钮按实例读状态，点击与快捷键复用同一拦截", async () => {
  const { bindActionButton } = await import(new URL("index.js", directory));
  const document = { activeElement: null };
  function createButton() {
    const data = new Map();
    return Object.assign(new EventTarget(), {
      ownerDocument: document,
      disabled: false,
      setAttribute: (key, value) => data.set(key, value),
      getAttribute: key => data.get(key),
    });
  }
  const button = createButton();
  const other = createButton();
  const label = { textContent: "执行" };
  let submissions = 0;
  const action = bindActionButton(button, { label, onActivate: () => { submissions++; } });
  const otherAction = bindActionButton(other);
  otherAction.update({ state: "ready" });
  document.activeElement = button;
  action.update({ state: "running", text: "处理中", accessibleName: "任务处理中" });
  const click = new Event("click", { cancelable: true });
  const shortcut = new Event("keydown", { cancelable: true });
  button.dispatchEvent(click);
  action.activate(shortcut);
  assert.equal(label.textContent, "处理中");
  assert.equal(button.getAttribute("aria-label"), "任务处理中");
  assert.equal(button.getAttribute("aria-busy"), "true");
  assert.equal(button.disabled, false);
  assert.equal(other.getAttribute("aria-busy"), "false");
  assert.equal(click.defaultPrevented && shortcut.defaultPrevented, true);
  assert.equal(submissions, 0);
  action.update({ state: "blocked" });
  assert.equal(button.disabled, true);
  action.update({ state: "ready" });
  button.dispatchEvent(new Event("click"));
  action.destroy();
  button.dispatchEvent(new Event("click"));
  assert.equal(submissions, 1);
});
