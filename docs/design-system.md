<!--
[INPUT]: 依赖 DESIGN.md、工作台共享组件、交互自检与专题文档
[OUTPUT]: 提供工作台设计系统维护入口、现有实现导航和桌面及窄屏回归要点
[POS]: docs 的设计系统索引，连接全局设计规范、当前自检和实际组件
[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
-->

# Canvas Lab 设计系统维护

Canvas Lab 在同一套工作台里验证酷家乐 AI 功能。功能之间共享导航、参数、执行和成片操作。画板、机位和业务字段通过对应功能接入。

| 要查什么 | 维护位置 |
| --- | --- |
| 全项目视觉与交互规范 | [DESIGN.md](../DESIGN.md)，包括选中与焦点、工具栏、浮层、响应式和成片 |
| 组件源码、状态接口与字体角色 | [public/design-system](../public/design-system/CLAUDE.md) 的成员清单及 [组件说明](../public/design-system/README.md) |
| 已共享的项目交互 | [参数面板](parameter-panels.md)、[下拉组件](ui-selects.md)、[画布工具栏](../public/canvas-toolbar.css)及本页的实际入口 |
| 现有页面的差异和收敛顺序 | [工作台交互自检](design-system-audit.md) |
| 可操作示例 | [账单导出](http://127.0.0.1:4192/design-system/demo/index.html)，从本机工作台服务打开 |

跨项目复用从 [public/design-system](../public/design-system/README.md) 接入。Canvas Lab 通过旧路径继续加载共享实现，独立页面只导入包内样式和模块。包内排版遵循用户 Design-system 的字体职责规则。工作台特定的 START 展示字体和生成、回执、飞书能力由原宿主提供。

## 参考实现

普通单图工具从「AI 渲染 → 质感增强」接入方式开始。它在[主工作台](../public/index.html#L103)登记功能，使用已有上传、模型和规格、START、任务和结果区域。[质感增强业务规则](texture-enhancement.md)独立定义输入限制及飞书 Prompt。

需要专用画布的工具参考[家具宣传图](../public/furniture-showcase.html)。它有独立的取景区及参数宿主，最终成片仍走[共享结果卡](../public/furniture-showcase-results.js#L183)。

## 颜色与基础动作

页面使用[共享工作台令牌](../public/workbench-colors.css#L8)的语义变量。默认页面背景取 `--bg`，参数及卡片表面取 `--panel`，导航取 `--surface-sidebar`。控件、悬停和分隔线分别取 `--surface-control`、`--surface-hover`、`--line`。主要文字使用 `--text`，有效的小号标签和状态使用 `--small-ink`，辅助文字使用 `--muted`，真实错误使用 `--danger`。

[共享动作与选中样式](../public/raycast-accent.css)负责键面、选中和焦点。START 使用 `.generate-button.functional-accent-button`。常规次要操作用中性 `.secondary-button`，保存等界面级主要操作可沿用中性 `.primary-button`。新功能的颜色由语义变量或共享组件提供。全局选中态和键盘焦点规则见 [DESIGN.md](../DESIGN.md#选中态与键盘焦点全项目约束)。

## 功能入口与布局

- 普通生图功能登记在主工作台的现有分组，沿用 [.feature-mode-option 和 data-feature-mode](../public/index.html#L103)。[功能目录](../public/feature-catalog.js#L52)读取名称、分组和搜索关键词，功能身份还要接入[宿主切换](../public/app.js#L189)与[生成请求](../public/app.js#L430)。
- 输入区使用现有参数宿主，输出使用现有生成结果区。桌面参数栏与画布分列，窄屏复用参数抽屉及原有字段。[参数栏行为](parameter-panels.md#工作台与首页对话)
- 需要画图、摆机位或调整构图时，功能提供画布内容，常规参数和结果继续接入共享布局。画布底部动作沿用 [canvas-toolbar.css](../public/canvas-toolbar.css)。

## 素材上传

普通图片上传使用 `bindReferenceUpload`。参考[主工作台上传结构](../public/index.html#L427)和[绑定方式](../public/app.js#L743)。分区标题使用 `.section-heading`，张数位置使用 `.micro-status`，原生文件输入放进 `.reference-drop-zone`。

宿主传入当前功能的张数、格式、容量和隔离范围。格式与容量提示从策略读取，随单张或合计限制切换。功能的图片角色和数量由其自身能力决定。专用画布消费上传后通过校验的图片及尺寸。

## 参数分区与选择器

普通设置使用 `.panel-section` 和 `.section-heading`。出图规格使用 `.output-parameters`、`.output-parameter-fields` 及 `data-output-parameter`。按模型、比例、分辨率、张数排列，适用的质量档另起一行。共有字段的重排、边距和密度由[参数样式](../public/parameter-section.css)承担。

选择入口按业务语义决定。

| 要选的东西 | 现成入口 |
| --- | --- |
| 比例、分辨率、张数等单值参数 | 原生 `select`，由[共享原生下拉增强器](../public/design-system/native-select.js#L83)增强 |
| 要搜索的单值参数 | 原生 `select` 加 `data-searchable="true"` |
| 一个或多个出图模型 | [bindModelMultiSelect](../public/model-multi-select.js#L54)，由宿主提供候选与不可用原因 |
| 独立的业务目录或选项展示 | [bindChoiceSelect](../public/choice-select.js#L40)，按[已有变体](ui-selects.md)传入候选项 |

新功能的轻度、重度等单值强度也用原生 `select`。需要切换编辑方式并改变后续控件时，参考[二次编辑的模式单选组](../public/image-mask-fill.js#L31)。

主工作台实际的张数字段使用以下结构。 [源代码](../public/index.html#L519)

```html
<label id="generationCountField" class="field" data-output-parameter="count">
  <span>张数</span>
  <select id="generationCountSelect" aria-label="张数" data-dropdown-placement="top">
    <option value="1">1 张</option>
    <option value="2">2 张</option>
    <option value="3">3 张</option>
    <option value="4">4 张</option>
  </select>
</label>
```

## 执行与成片

主工作台接入现有 [START 操作区](../public/index.html#L535)，把缺素材、模型不可用等阻断原因交给[操作控制器](../public/generation-actions.js#L35)。控制器更新禁用、忙碌与阻断原因，分析图和空房设计还在动作旁显示行内原因。成片下载入口随任务完成状态出现。

主工作台和[家具宣传图](../public/furniture-showcase.js#L32)复用 [bindActionButton](../public/design-system/action-button.js)。共享组件控制就绪、阻断、运行三种状态和运行中保焦。任务待确认时显示「检查现有任务」，仅归档失败时显示「重试同步」。提示文案说明发生了什么、已经完成的部分和下一步。这里的任务与归档状态由宿主提供。具体样式和减少动态规则见[执行状态约定](../public/design-system/README.md#执行状态和反馈)。

主工作台结果沿用 [bindGenerationResults](../public/generation-results.js#L229)，接入宿主的[任务与恢复](../public/app.js#L332)。独立结果区使用 [createImageResultCard 和 showResultGallery](../public/result-receipt.js#L146)。功能方提供媒体、适用的逐图动作和真实任务回执。原图对比由 [comparisonMedia](../public/generation-results.js#L161)接收当前结果及其任务绑定的原图，独立结果区将对比媒体传给成片卡。任务快照可恢复时提供参数复用。请求规格与成片规格各自读取其真实来源。 [回执口径](result-provenance-audit.md#当前口径)

## 用新功能验证复用

以一个室内单图候选功能验证这条接法。检查它是否沿用上面的宿主、组件和语义变量，功能代码是否只提供自己的输入限制、业务参数和任务行为。

1. 用现有模拟回包覆盖空态、缺必填、运行中、成功和失败。确认项目真入口下的上传、START、原图对比、下载和已有回执状态。
2. 在桌面和窄屏验证同一套字段，检查键盘能操作上传、选择器和 START，退出弹层后焦点返回入口。
3. 再选一个需要画布的功能，检查只替换画布内容时，参数与结果仍能沿用同一套接入方式。发现多个功能需要同一变化时，回到共享组件和本页更新。

程序侧已有的对照参考包括[功能目录合同](../test/feature-catalog.test.mjs)、[下拉行为](../test/custom-select.test.mjs)、[质感增强输入和任务合同](../test/texture-enhancement-ui.test.mjs)与[家具成片回归](../test/furniture-showcase-results.test.mjs)。
