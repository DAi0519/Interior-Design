/**
 * [INPUT]: 依赖参数栏排版、真实右侧面板、工具栏与提示的逐功能记录及原生下拉
 * [OUTPUT]: 复用同一功能下拉查看实际参数栏排版、右侧面板证据及业务差异
 * [POS]: review 的浏览器验收视图，与共用组件交互样例并列
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { observeNativeSelects } from "../native-select.js";
import { workspaceAudit } from "./workspace-audit-data.js";
import { toolbarAudit } from "./toolbar-audit-data.js";
import { feedbackAudit } from "./feedback-audit-data.js";
import { parameterTypeAudit } from "./parameter-type-audit-data.js";
import { renderParameterTypeAudit } from "./parameter-type-audit.js";

const phases = [
  ["empty", "未上传"],
  ["uploading", "读取中"],
  ["uploaded", "已上传"],
  ["replaced", "换图"],
  ["cleared", "清图"],
  ["running", "生成中"],
  ["uncertain", "待确认"],
  ["failed", "失败"],
  ["inlineError", "行内报错"],
  ["partial", "部分失败"],
  ["sync", "同步失败"],
  ["recovery", "恢复"],
  ["replacing", "换图读取中"],
  ["optionalSource", "文生图无图"],
  ["optionalSourcesReady", "多参考图"],
  ["dualEmpty", "双图模板 · 未上传"],
  ["dualPartial", "双图模板 · 差一张"],
  ["dualReady", "双图模板 · 就绪"],
  ["modelPreview", "GLB 取景"],
  ["inputPreview", "送模预览"],
  ["toolbarPrepared", "画布工具就绪"],
  ["toolbarTaskPreview", "任务期间查看画布"],
  ["toolbarResult", "结果工具栏"],
  ["toolbarViewer", "大图工具栏"],
  ["toolbarNarrow", "窄屏工具栏"],
  ["workspaceToast", "短提示位置"],
  ["workspaceGuidance", "画布指引"],
];

const evidenceLabels = {
  live: "本机操作实测",
  "response-fixture": "受控回执 · 真实页面",
  "not-applicable": "当前流程没有此状态",
  unreached: "本次未覆盖",
};

function renderNotes(list, rows) {
  const items = rows.filter(([, value]) => value);
  list.parentElement.hidden = items.length === 0;
  const doc = list.ownerDocument;
  list.replaceChildren(...items.map(([label, value]) => {
    const row = doc.createElement("div");
    const term = doc.createElement("dt");
    const definition = doc.createElement("dd");
    term.className = "form-field-caption";
    term.textContent = label;
    definition.textContent = value;
    row.append(term, definition);
    return row;
  }));
}

export function bindWorkspaceAudit(root) {
  const get = name => root.querySelector(`#workspace-audit-${name}`);
  const feature = get("feature");
  const phase = get("state");
  const image = get("image");
  const imageLink = get("image-link");
  const link = get("live");
  const evidence = get("evidence");
  const observed = get("observed");
  const detail = get("detail");
  const difference = get("difference");
  const tools = get("tools");
  const notices = get("feedback");
  const typography = get("parameter-type");
  const toolbars = new Map(toolbarAudit.map(toolbar => [toolbar.id, toolbar]));
  const feedbackById = new Map(feedbackAudit.map(feedback => [feedback.id, feedback]));
  const entries = new Map(workspaceAudit.map(entry => {
    const toolbar = toolbars.get(entry.id);
    const feedback = feedbackById.get(entry.id);
    return [entry.id, { ...entry, toolbar, feedback, states: { ...entry.states, ...toolbar?.states, ...feedback?.states } }];
  }));

  for (const { id, name } of workspaceAudit) feature.add(new Option(name, id));

  function render() {
    const entry = entries.get(feature.value);
    if (!entry) return;
    const state = entry.states[phase.value];
    const label = phase.selectedOptions[0].textContent;
    link.href = entry.url;
    difference.textContent = entry.difference;
    evidence.textContent = evidenceLabels[state.evidence];
    observed.textContent = state.text;
    detail.textContent = state.detail || "";
    detail.hidden = !state.detail;
    if (state.image) {
      const screenshot = new URL(`./workspace-evidence/${state.image}`, import.meta.url).href;
      imageLink.href = screenshot;
      image.alt = `${entry.name} · ${label}的右侧面板`;
      image.src = screenshot;
    } else {
      image.removeAttribute("src");
      image.alt = "";
      imageLink.removeAttribute("href");
    }
    imageLink.hidden = !state.image;
  }

  function chooseFeature() {
    const entry = entries.get(feature.value);
    if (!entry) return;
    const previous = phase.value;
    phase.replaceChildren(...phases.filter(([key]) => entry.states[key]).map(([key, label]) => new Option(label, key)));
    if (entry.states[previous]) phase.value = previous;
    else if (previous === "uncertain") phase.value = "failed";
    const { toolbar = {}, feedback = {} } = entry;
    renderParameterTypeAudit(typography, parameterTypeAudit[entry.id]);
    renderNotes(notices, [["空态", feedback.empty], ["加载", feedback.loading], ["报错", feedback.error],
      ["画布指引", feedback.guidance], ["业务条件", feedback.notes]]);
    renderNotes(tools, [["无图时", toolbar.empty], ["有图后", toolbar.uploaded],
      ["任务与结果", toolbar.task], ["业务差异", toolbar.notes], ["本次调整", toolbar.changed]]);
    render();
  }

  feature.addEventListener("change", chooseFeature);
  phase.addEventListener("change", render);
  chooseFeature();
  observeNativeSelects(root);
}
