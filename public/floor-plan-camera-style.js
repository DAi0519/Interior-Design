/**
 * [INPUT]: 依赖白模风格目录的有效家族筛选与共享可搜索单选下拉
 * [OUTPUT]: 提供机位空间推理的风格模板选择和已选版本准入
 * [POS]: public 的平面图机位风格适配层，由机位工作区控制器绑定
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { bindSearchableChoice } from './model-multi-select.js';
import { whiteModelRenderModeOptions } from './white-model-render-mode.js';

export function bindFloorPlanCameraStyle(container, onChange) {
  let choices = [];
  const picker = bindSearchableChoice({ container, label: '风格模板', onChange: ([code]) => onChange(code) });
  return {
    render(styles, code) {
      const catalog = Array.isArray(styles) ? styles : [];
      choices = whiteModelRenderModeOptions(catalog, { smartDefaultAvailable: true }).map(choice => ({
        key: choice.styleCode || '',
        label: choice.style ? `${choice.label} · v${choice.style.version}` : choice.label,
      }));
      if (code && !choices.some(choice => choice.key === code)) {
        const selected = catalog.find(style => style.code === code && style.published && style.validDna);
        if (selected) choices.push({ key: selected.code, label: `${selected.name} · v${selected.version}` });
      }
      picker.render(choices, [code]);
    },
    setDisabled: picker.setDisabled,
    issue(code) {
      return code && !choices.some(choice => choice.key === code) ? '所选风格模板已不可用，请重新选择' : '';
    },
  };
}
