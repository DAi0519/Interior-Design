/**
 * [INPUT]: 依赖出图模型目录的完整显示名称
 * [OUTPUT]: 为 GPT、Seedream、Qwen Edit 和 Flux Klein 提供收起短名，可省略家族前缀并保留版本与变体
 * [POS]: public 的出图参数文案适配层，供共享下拉和多角度模型按钮使用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export function outputModelName(label) {
  const gpt = /^GPT Image (\d+(?:\.\d+)*)( .+)?$/.exec(label);
  if (gpt) {
    const [, version, suffix] = gpt;
    return suffix ? { family: "GPT ", name: version + suffix } : { family: "", name: `GPT ${version}` };
  }
  const seedream = /^Seedream (\d+(?:\.\d+)* .+)$/.exec(label);
  if (seedream) return { family: "Seedream ", name: seedream[1] };
  const qwen = /^Qwen Image (Edit \d+(?:\.\d+)*(?: .+)?)$/.exec(label);
  if (qwen) return { family: "Qwen ", name: qwen[1] };
  const flux = /^Flux(\d+(?:\.\d+)* Klein .+)$/.exec(label);
  if (flux) return { family: "Flux", name: flux[1] };
  return { family: "", name: label };
}
