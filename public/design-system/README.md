<!--
[INPUT]: 依赖本目录的可移植样式、下拉导出及用户的 Design-system skill
[OUTPUT]: 说明跨项目接入方式、组件边界、字体角色和独立示例
[POS]: public/design-system 的消费入口文档
[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
-->

# Canvas Lab 设计系统

面向需要高频填写参数、运行任务并判读结果的内部工具。中性背景负责层次，黑底负责选择，橙色负责执行。保留原生表单语义，让业务界面直接表达输入、状态和下一步。

## 接入

把本目录复制到新项目的静态资源目录，用 HTTP 托管。页面加载 `index.css`，在明确的表单区域按需启用下拉增强。也可以用本地 npm 路径安装此包，通过 `@canvas-lab/design-system/styles.css` 和 `@canvas-lab/design-system` 导入。

```html
<link rel="stylesheet" href="./design-system/index.css">
<main class="ds-typography" id="export-settings">
  <label class="ds-type-label">账期
    <select data-choice-select>
      <option value="current">本月</option>
      <option value="previous">上个月</option>
    </select>
  </label>
  <button type="button" class="primary-button">保存</button>
</main>
<script type="module">
  import { observeNativeSelects } from "./design-system/index.js";
  observeNativeSelects(document.querySelector("#export-settings"));
</script>
```

| 类别 | 用法 |
| --- | --- |
| 颜色 | `tokens.css` 提供画布、面板、文字、边线、选择、执行和状态色。项目换品牌时覆盖语义变量。 |
| 按钮 | `.secondary-button` 用于普通操作，`.primary-button` 用于保存等中性主动作。运行任务时加 `.functional-accent-button`。警示操作使用 `.danger-button`。 |
| 下拉 | 原生单选加 `data-choice-select`，可选 `data-searchable="true"`。独立目录可直接用 `bindChoiceSelect` 写入候选项并接收 `onChange`。 |
| 参数 | `.panel-section` 配 `.section-heading`。双列参数加 `.output-parameters`，内部使用 `.output-parameter-fields` 和 `data-output-parameter`。`quality`、`format`、`extra` 或 `data-output-parameter-wide` 独占整行，容器宽度至 220px 时自动单列。 |

原生下拉仍以 `select.value` 为准，触发器跟随 `change`、选项更新及禁用状态。观察器只处理指定容器下标记了 `data-choice-select` 的字段，宿主卸载时调用返回对象的 `destroy()`。侧开单选在原生字段上声明 `data-dropdown-placement="right"`。自定义目录由调用方管理已选值与选项可用性。

## 执行状态和反馈

`bindActionButton(button, { label, onActivate })` 绑定调用方提供的按钮和可选文案节点。通过 `update({ state, text, accessibleName })` 更新同一个实例。点击和已有键盘快捷键都通过 `activate(event)` 进入同一状态判断，宿主卸载时调用 `destroy()`。

| 状态 | 组件行为 | 宿主责任 |
| --- | --- | --- |
| `ready` | 可激活，保留原生键盘行为和焦点反馈 | 提供当前动作 |
| `blocked` | 原生禁用，公开不可操作状态 | 说明影响和可执行的下一步 |
| `running` | 橙色执行样式，标记忙碌，保留发起按钮焦点，拦截再次激活 | 提供实际进度，以及可用的检查任务入口 |

状态与可访问名称随事实更新。鼠标悬停有短反馈，键盘选中立即更新，运行状态用静态文字呈现。系统启用减少动态效果时，按钮的悬停和按压均取消位移，颜色与状态即时保留。

## 字体

正文采用随包提供的 Inter Variable 拉丁字形，中文走系统无衬线字体。只有编码、技术值等需要比较的内容使用等宽角色。带授权的拉丁字体文件与 [OFL 许可](inter-OFL-1.1.txt)一起分发。

| 角色 | 类名 | 字号与行高 | 字重 |
| --- | --- | --- | --- |
| 页标题 | `.ds-type-title` | 24 / 30 | 600 |
| 分区标题 | `.ds-type-section` | 16 / 22 | 600 |
| 正文 | `.ds-type-body` | 14 / 21.7 | 400 |
| 字段标签 | `.ds-type-label` | 12 / 18 | 500 |
| 等宽值 | `.ds-type-mono` | 12 / 18 | 400 |
| 辅助信息 | `.ds-type-caption` | 12 / 18 | 400 |

表内为根字号 16px 时的尺寸。角色用 `rem` 和无单位行高随宿主缩放。字距默认归零，正文阅读宽度限制在 62ch。正文、标题和标签通过字号与三档字重区分，数字对齐使用等宽数字。参数组件保留紧凑表单密度，触屏原生数值输入按 16px 处理。 [用户的排版规范](https://github.com/DAi0519/Skilllll/blob/e5c8d2534ba836d69f764ffe567602533f30a753/Design-system/references/hierarchy-typography-discipline.md#L87-L124)

## 示例

将目录作为独立网站根目录启动静态服务器，打开 `/demo/`。账单导出页包含可搜索账簿、普通下拉、两列参数、重置和可更新的导出摘要。模型、图像任务和飞书属于 Canvas Lab 的业务宿主。
