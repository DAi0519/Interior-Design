/**
 * [INPUT]: 依赖设计系统原生下拉适配、执行按钮和账单导出表单
 * [OUTPUT]: 提供限定于示例表单的下拉增强、缺参数状态、重置和本地摘要
 * [POS]: design-system/demo 的宿主演示，无网络请求与工作台业务依赖
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindActionButton, observeNativeSelects } from "../index.js";

const form = document.querySelector("#billing-export");
const summary = document.querySelector("#billing-summary");
const submitButton = form.querySelector('button[type="submit"]');
const action = bindActionButton(submitButton);
const blockReason = document.querySelector("#billing-block-reason");

observeNativeSelects(form);

function updateAction() {
  const blocked = !form.elements.ledger.validity.valid;
  action.update({ state: blocked ? "blocked" : "ready" });
  blockReason.hidden = !blocked;
  if (blocked) submitButton.setAttribute("aria-describedby", blockReason.id);
  else submitButton.removeAttribute("aria-describedby");
}

form.addEventListener("change", updateAction);
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const optionLabels = [...form.querySelectorAll("select")].map(select => select.selectedOptions[0].textContent);
  summary.textContent = optionLabels.join(" · ");
});

form.addEventListener("reset", () => {
  summary.textContent = "等待生成";
  setTimeout(updateAction, 0);
});

updateAction();
