/**
 * [INPUT]: 依赖本包的 SVG 符号图集及调用方的 Document
 * [OUTPUT]: 提供 iconHref 和 createIcon，生成可移植的同源图标引用及装饰性 SVG
 * [POS]: public/design-system 的共享图标模块，由选择器、画布视图与工作台操作调用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const spriteUrl = new URL("./icons.svg", import.meta.url).href;

export function iconHref(name) {
  return `${spriteUrl}#${name}`;
}

export function createIcon(doc, name, className = "") {
  const svg = doc.createElementNS(SVG_NS, "svg");
  const symbol = doc.createElementNS(SVG_NS, "use");
  svg.setAttribute("class", className ? `ds-icon ${className}` : "ds-icon");
  svg.setAttribute("aria-hidden", "true");
  symbol.setAttribute("href", iconHref(name));
  svg.append(symbol);
  return svg;
}
