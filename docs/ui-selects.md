<!--
[INPUT]: 依赖 public/choice-select.js/css 组件库及原生表单/模型业务适配器
[OUTPUT]: 统一下拉入口、侧开单选、菜单同心圆角与紧凑工具条触发器、模态挂载、键盘和动态生命周期规范
[POS]: docs 的共享 UI 组件说明，父级 ../CLAUDE.md，视觉真源为 ../DESIGN.md
[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
-->
# 共享下拉组件

普通参数、搜索风格和模型多选共用 `public/choice-select.js` 渲染、定位和键盘逻辑，样式唯一维护在 `public/choice-select.css`。三工作台通过 `custom-select.css` 加载，不为功能另写下拉样式。

| 变体 | 接入方式 | 行为 |
| --- | --- | --- |
| 普通单选 | 原生 select | 自动增强，选中后关闭，保持 value 和 change |
| 侧开单选 | select 加 data-dropdown-placement="right" 与 aria-label | 宽屏精细指针有空间时悬停向右打开，窄屏和触屏点按行内展开 |
| 搜索单选 | select 加 data-searchable="true" | 搜索不改变选择，选中后关闭 |
| 模型多选 | bindModelMultiSelect | 搜索、筛选全选/取消、至少保留首选；选择后保持展开 |
| 自定义目录 | bindChoiceSelect | 传入目录和展示规则；无需自己构造按钮/菜单 |

```html
<label class="field"><span>生成张数</span>
  <select aria-label="生成张数" data-dropdown-placement="top">
    <option value="1">1 张</option>
    <option value="2">2 张</option>
  </select>
</label>
```

```js
import { bindChoiceSelect } from "./choice-select.js?v=1";
const choice = bindChoiceSelect({
  container, label: "工作流", searchable: true,
  presentOption: item => ({ label: item.label, selectable: item.available, reason: item.reason }),
  onChange: keys => selectWorkflow(keys[0]),
});
choice.render([{ key: "a", label: "工作流 A", available: true }], ["a"]);
// 组件宿主被移除时释放浮层和监听；原生 select 适配器自动处理。
choice.destroy();
```

- 触发器和选项默认38px，触屏44px，选项保留4px行距，长列表中选项不收缩。菜单默认与入口等宽、相距4px，采用不透明底色。菜单9px外圆角减去1px边框和4px内边距，得到4px内层圆角。画板工具条内的触发器沿用工具按钮的无边框表面、高度和内层圆角。短选项可单独为菜单预留文字、勾选和滚动条宽度。
- 选中使用无描边和阴影的黑底白字及橙勾，未选项在精细指针悬停时变浅灰，键盘聚焦使用中性灰底。已选项聚焦时，黑底保持，勾变白并加粗。关闭下拉后的键盘焦点由触发器箭头加深、加粗提示。高对比度模式使用系统色。禁用降低透明度，长名称单行省略并保留完整 title/ARIA。
- 方向键遍历可见且可用项，Home/End 到首尾，Enter/Space 提交，Escape 先关下拉并归焦，Tab 离开时关闭。输入法组合键和按住 Enter/Space 的重复事件留给当前输入。普通下拉支持 1000ms 的键入匹配及同键轮选。
- 主鼠标键按下展开，开菜单的手势移过 10px 后才可拖到选项松手确认。触屏和笔在点击后展开，外部触屏滚动保留下拉。
- 侧开单选显示标签和选值。鼠标悬停 120ms 后打开，移向菜单时保留斜向路径。点击或键盘也能打开，选中即关闭该项；桌面右侧空间不足时点击使用普通浮层。
- 横向并排的侧开单选可用祖先元素的 `data-choice-group` 声明一组。桌面菜单贴近触发按钮右缘，与按钮顶端对齐。接近视口底部时向上避让。窄屏菜单挂载在组内并占一行。`--model-picker-menu-min-width` 可设置浮层菜单最小宽度。
- 菜单使用原生 Popover 顶层，随滚动和窗口变化重定位；声明向上时空间允许则优先向上，空间不足自动适配。
- 每次展开时把同一菜单挂到触发器最近的已打开原生 dialog 或 aria-modal 对话框内，其余场景挂 body；配置抽屉移动已有控件时，菜单仍可交互且保持焦点隔离。菜单 ID 在所属文档内唯一，独立画布的控件挂进主文档后也可通过 ARIA 找到自己的菜单。
- 原生 select 的动态选项、隐藏、禁用、外部 change 同步；新增 select 自动增强，移除后清理资源。程序改 value 后必须派发 change。
- 业务保留自己的选项准入与提交规则；不得另加选中底色、菜单阴影或第二套键盘逻辑。
