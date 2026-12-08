/**
 * [INPUT]: 依赖共享模板参数合同、通用选择菜单和飞书模板目录刷新回调
 * [OUTPUT]: 提供首次读取、手动刷新、上架版本选择、模板用图数量、参数校验和历史回填
 * [POS]: public 的分析图参数控制器，供工作台参数栏与首页参数弹窗共用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindChoiceSelect } from "./choice-select.js?v=6";
import { setRefreshButtonBusy } from "./design-system/refresh-action.js";
import {
  analysisTemplateParameterFields,
  analysisTemplateReferenceCount,
  normalizeAnalysisTemplateParameters,
} from "./analysis-diagram-template-contract.js";

function templateIssue(template) {
  return template.reason || (!template.version || !template.recordId || !template.sha256
    ? "模板版本信息不完整，请刷新模板"
    : "");
}

function parameterControl(document, field, value) {
  const label = document.createElement("label");
  label.className = "field";
  const caption = document.createElement("span");
  caption.textContent = field.label;

  const control = document.createElement(field.type === "select" ? "select" : "input");
  control.name = field.key;
  control.required = field.required;
  if (field.type === "select") {
    control.setAttribute("aria-label", field.label);
    for (const option of ["", ...field.options]) {
      const entry = document.createElement("option");
      entry.value = option;
      entry.textContent = option || "请选择";
      control.append(entry);
    }
  } else {
    control.type = "number";
    control.min = "1";
    control.step = "1";
    control.inputMode = "numeric";
    control.placeholder = "选填";
  }
  control.value = value ?? "";
  label.append(caption, control);
  return { label, control, field };
}

export function bindAnalysisDiagramControls({ root, onRefresh, onChange = () => {} }) {
  const { ownerDocument: document } = root;
  root.innerHTML = `
    <div class="section-heading">
      <div class="config-heading-label">
        <h2>分析图模板</h2>
        <button type="button" class="config-refresh-button config-refresh-button--icon" data-analysis-template-refresh
          aria-label="刷新分析图模板" title="读取飞书最新上架的分析图模板">
          <svg class="refresh-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="/design-system/icons.svg#refresh"></use></svg>
        </button>
      </div>
      <span class="micro-status" data-analysis-template-status aria-live="polite"></span>
    </div>
    <div data-analysis-template-picker></div>
    <p class="compact-config-note analysis-template-note" data-analysis-template-error role="status" hidden></p>
    <p class="compact-config-note analysis-template-note" data-analysis-template-reference hidden>图 1 为室内原图，图 2 为排版参考图</p>
    <div class="analysis-template-fields" data-analysis-template-fields></div>
  `;

  const refreshButton = root.querySelector("[data-analysis-template-refresh]");
  const status = root.querySelector("[data-analysis-template-status]");
  const note = root.querySelector("[data-analysis-template-error]");
  const referenceHint = root.querySelector("[data-analysis-template-reference]");
  const parameterRoot = root.querySelector("[data-analysis-template-fields]");
  const drafts = new Map();
  let catalog = [];
  let catalogReason = "正在读取分析图模板";
  let loaded = false;
  let refreshing = false;
  let requestVersion = 0;
  let request;
  let selectedCode;
  let controls = [];

  const picker = bindChoiceSelect({
    container: root.querySelector("[data-analysis-template-picker]"),
    label: "分析图模板",
    placeholder: "选择分析图模板",
    searchPlaceholder: "搜索分析图模板",
    presentOption(template) {
      const reason = templateIssue(template);
      return { label: template.label, selectable: !reason, reason };
    },
    onChange([code]) {
      selectedCode = code;
      renderParameters();
      update();
    },
  });

  function selectedTemplate() {
    return catalog.find(template => template.code === selectedCode);
  }

  function parameters() {
    return drafts.get(selectedCode) ?? {};
  }

  function referenceCount() {
    return analysisTemplateReferenceCount(selectedCode);
  }

  function availabilityReason() {
    if (refreshing) return "正在刷新分析图模板";
    if (catalogReason) return catalogReason;
    if (!selectedCode) return catalog.some(template => !templateIssue(template))
      ? "请选择分析图模板"
      : "当前没有可用的分析图模板";
    const template = selectedTemplate();
    if (!template) return "原分析图模板已不可用，请重新选择";
    const issue = templateIssue(template);
    if (issue) return issue;
    const invalid = controls.find(({ control }) => control.validity.badInput);
    if (invalid) return `请输入有效的${invalid.field.label}`;
    try {
      normalizeAnalysisTemplateParameters(selectedCode, parameters());
      return "";
    } catch (error) {
      return error.message;
    }
  }

  function renderParameters() {
    const fields = selectedTemplate() ? analysisTemplateParameterFields(selectedCode) : [];
    controls = fields.map(field => parameterControl(document, field, parameters()[field.key]));
    parameterRoot.replaceChildren(...controls.map(({ label }) => label));
    referenceHint.hidden = !selectedTemplate() || referenceCount() !== 2;
    for (const { control, field } of controls) {
      control.addEventListener(field.type === "select" ? "change" : "input", () => {
        const value = field.type === "integer" && control.value ? control.valueAsNumber : control.value;
        drafts.set(selectedCode, { ...parameters(), [field.key]: value });
        update();
      });
    }
  }

  function renderStatus() {
    const template = selectedTemplate();
    const available = Boolean(template && !templateIssue(template) && !catalogReason);
    status.textContent = refreshing ? "刷新中" : !loaded ? "读取中"
      : available ? `v${template.version}` : "未就绪";
    status.classList.toggle("ready", available && !refreshing);

    const reason = availabilityReason();
    note.textContent = reason;
    note.hidden = !reason || refreshing || !loaded;
    note.classList.toggle("error", Boolean(catalogReason || selectedCode && !available));

    setRefreshButtonBusy(refreshButton, refreshing);
    picker.setDisabled(refreshing || Boolean(catalogReason) || root.classList.contains("hidden"));
  }

  function update() {
    renderStatus();
    onChange();
  }

  function applyConfig(config) {
    const { templates, reason } = config ?? {};
    loaded = true;
    catalog = (Array.isArray(templates) ? templates : [])
      .filter(template => typeof template?.code === "string" && typeof template.label === "string")
      .map(template => ({ ...template, key: template.code }));
    const responseReason = typeof reason === "string" ? reason.trim() : "";
    const emptyReason = Array.isArray(templates) ? "当前没有上架的分析图模板" : "分析图模板目录读取结果无效，请刷新后重试";
    catalogReason = responseReason || (catalog.length ? "" : emptyReason);
    if (selectedCode === undefined) {
      const available = catalog.filter(template => !templateIssue(template));
      selectedCode = (available.find(template => template.code === "analysis-lizao-functional") ?? available[0])?.code;
    }
    picker.render(catalog, selectedCode ? [selectedCode] : []);
    renderParameters();
  }

  async function readCatalog(forceRefresh) {
    const version = ++requestVersion;
    if (forceRefresh) {
      refreshing = true;
      update();
    }
    let config;
    try {
      config = await onRefresh({ forceRefresh });
    } catch (error) {
      const detail = typeof error?.message === "string" ? error.message.trim() : "";
      const action = forceRefresh ? "刷新" : "读取";
      config = { reason: `分析图模板${action}失败。 ${detail || "请刷新模板后重试。"}` };
    }
    if (version !== requestVersion) return;
    refreshing = false;
    applyConfig(config);
    update();
  }

  refreshButton.addEventListener("click", () => {
    if (!refreshing) request = readCatalog(true);
  });

  renderStatus();
  return {
    load() {
      if (!request && !loaded) request = readCatalog(false);
      return request;
    },
    configure(config) {
      requestVersion += 1;
      refreshing = false;
      applyConfig(config);
      update();
    },
    availabilityReason,
    referenceCount,
    value() {
      const template = selectedTemplate();
      return {
        analysisTemplateCode: selectedCode ?? undefined,
        analysisTemplateVersion: template?.version,
        analysisTemplateRecordId: template?.recordId,
        analysisTemplateSha256: template?.sha256,
        analysisTemplateParameters: Object.fromEntries(analysisTemplateParameterFields(selectedCode)
          .map(({ key }) => [key, parameters()[key]])
          .filter(([, value]) => value != null && value !== "")),
      };
    },
    restore(fields = {}) {
      selectedCode = fields.analysisTemplateCode || null;
      if (selectedCode) drafts.set(selectedCode, { ...fields.analysisTemplateParameters });
      picker.render(catalog, selectedCode ? [selectedCode] : []);
      renderParameters();
      update();
    },
    setVisible(visible) {
      root.classList.toggle("hidden", !visible);
      renderStatus();
    },
  };
}
