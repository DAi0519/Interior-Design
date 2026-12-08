/**
 * [INPUT]: 依赖共享参数分区、原生字段、刷新交互及图标和 Prompt 配置状态
 * [OUTPUT]: 提供环境效果分区、统一的时段天气选项、版本刷新和配置错误反馈
 * [POS]: 主工作台和批量跑图的氛围转换分区，首页继续挂载其原生字段
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createParameterField, mountParameterSection } from "./design-system/parameter-section.js";
import { setRefreshButtonBusy } from "./design-system/refresh-action.js";
import { createIcon } from "./design-system/icons.js";
import { renderStatusText } from "./design-system/status-text.js";

const TIMES = [["preserve", "保持原时段"], ["daytime", "白天"], ["dusk", "黄昏"], ["night", "夜晚"]];
const WEATHERS = [["preserve", "保持原天气"], ["clear", "晴天"], ["overcast", "阴天"], ["rainy", "雨天"], ["foggy", "雾天"]];

function choice(doc, { id, label, key, options }) {
  const control = doc.createElement("select");
  control.id = id;
  control.setAttribute("aria-label", `效果图氛围转换${label}`);
  for (const [value, text] of options) {
    const option = doc.createElement("option");
    option.value = value;
    option.textContent = text;
    control.append(option);
  }
  const { field } = createParameterField(doc, { key, label, control });
  return { control, field };
}

export function mountEnvironmentEffect(root, { headingTag = "h2" } = {}) {
  const doc = root.ownerDocument;
  const time = choice(doc, { id: "effectTimeSelect", key: "time", label: "时段", options: TIMES });
  const weather = choice(doc, { id: "effectWeatherSelect", key: "weather", label: "天气", options: WEATHERS });
  const fields = doc.createElement("div");
  fields.setAttribute("role", "group");
  fields.setAttribute("aria-label", "时段和天气");

  const status = doc.createElement("span");
  status.id = "effectPromptAvailability";
  status.className = "micro-status";
  status.setAttribute("role", "status");
  status.textContent = "读取中";
  const note = doc.createElement("p");
  note.id = "effectPromptNote";
  note.className = "compact-config-note error ds-status-text";
  note.hidden = true;
  note.setAttribute("role", "status");

  const refresh = doc.createElement("button");
  refresh.id = "refreshEffectPromptButton";
  refresh.className = "config-refresh-button config-refresh-button--icon";
  refresh.type = "button";
  refresh.dataset.configRefresh = "";
  refresh.setAttribute("aria-label", "刷新效果图氛围转换 Prompt 版本");
  refresh.title = "读取飞书中当前上架的效果图氛围转换 Prompt";
  const icon = createIcon(doc, "refresh", "refresh-icon");
  const refreshLabel = doc.createElement("span");
  refreshLabel.dataset.refreshLabel = "";
  refreshLabel.textContent = "刷新";
  refresh.append(icon, refreshLabel);

  mountParameterSection(root, {
    title: "环境效果",
    titleId: "effectEnhancementTitle",
    headingTag,
    qualifier: "可选",
    status,
    action: refresh,
    fields: [time.field, weather.field],
    fieldContainer: fields,
    notes: [note],
  });
  return {
    root,
    time: time.control,
    weather: weather.control,
    refresh,
    setPromptStatus({ availability = "读取中", note: message = "", ready = false } = {}) {
      renderStatusText(status, availability, { tone: ready ? "ready" : "neutral" });
      status.classList.toggle("ready", ready);
      renderStatusText(note, message, { tone: "error", hidden: !message });
    },
    setRefreshing(refreshing) {
      setRefreshButtonBusy(refresh, refreshing);
    },
  };
}
