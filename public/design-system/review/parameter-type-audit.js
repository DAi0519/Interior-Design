/**
 * [INPUT]: 依赖工作台参数栏的桌面与触屏浏览器实测数据
 * [OUTPUT]: 提供按同一功能查看实际文案、字号、行高、字重和未观测状态的表格
 * [POS]: review 的参数栏排版验收，复用逐功能下拉
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const profiles = [["desktop", "桌面 · 1280px"], ["touch", "触屏 · 390px"]];
const columns = ["用途与文字示例", "字号", "行高", "字重"];
const conditionalRoles = ["占位文字", "普通提示", "行内错误", "短提示"];
const placeholderPreviewLength = 48;

export function renderParameterTypeAudit(root, record) {
  const { ownerDocument: doc } = root;
  const element = (tag, text, className) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  function renderProfile({ items, notes }, title) {
    const profile = element("div", "", "parameter-type-profile");
    const table = element("table", "", "foundation-type-scale");
    const head = table.createTHead().insertRow();
    for (const label of columns) {
      const cell = element("th", label);
      cell.scope = "col";
      head.append(cell);
    }
    table.createCaption().textContent = title;
    const body = table.createTBody();
    const observed = new Set();
    for (const { role, text, size, lineHeight, weight, count } of items) {
      observed.add(role);
      const label = element("th");
      label.scope = "row";
      const sample = element("span", text);
      if (role === "占位文字" && text.length > placeholderPreviewLength) {
        const [first] = text.split(" ／ ");
        sample.textContent = first.length > placeholderPreviewLength ? `${first.slice(0, placeholderPreviewLength).trimEnd()}…` : first;
        sample.title = text;
      }
      label.append(element("span", count > 1 ? `${role} · ${count} 处` : role, "ds-type-caption"), sample);
      body.insertRow().append(label, ...[size, lineHeight, weight].map(value => element("td", value, "ds-type-mono")));
    }
    profile.append(table);
    const unseen = conditionalRoles.filter(role => !observed.has(role));
    if (notes) profile.append(element("p", notes, "ds-type-caption"));
    if (unseen.length) profile.append(element("p", `本轮未观测到${unseen.join("、")}。`, "ds-type-caption"));
    return profile;
  }

  if (!record) {
    root.replaceChildren(element("p", "该功能的参数栏实测记录待补。", "ds-type-caption"));
    return;
  }
  const notes = record.notes && element("p", record.notes, "ds-type-caption");
  const views = element("div", "", "parameter-type-profiles");
  for (const [key, title] of profiles) {
    const profile = record.profiles[key];
    if (profile?.items.length) views.append(renderProfile(profile, title));
  }
  root.replaceChildren(...(notes ? [notes] : []), views);
}
