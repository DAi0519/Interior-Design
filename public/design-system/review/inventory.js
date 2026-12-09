/**
 * [INPUT]: 依赖 Canvas Lab 原生控件、页面工作区和已共享的组件实现
 * [OUTPUT]: 提供按功能组织的组件目录、状态归属、待共享部分和同源证据链接
 * [POS]: review 的验收数据，页面用它显示和筛选组件
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export const owners = {
  atom: "界面原子",
  shared: "共享控制",
  local: "页面自管",
  gap: "共享状态待补",
  static: "基础样式",
};

export const groups = [
  {
    title: "界面原子",
    items: [
      ["选择按钮", "atom", "房型、家具、二次编辑、打光和扩图共用选项键面。文字、选中态和键盘操作由设计系统定义。", ["../form-controls.js", "../form-controls.css", "../../image-mask-fill.js", "../../image-relight.js", "../../image-outpaint.js"], "atom-form"],
      ["字段条件显示", "atom", "控制显隐、禁用和必填，保留原生节点与草稿。", ["../form-controls.js", "../../empty-room-type.js"], "atom-form"],
      ["界面图标", "atom", "工作台使用同源 Lucide 图标。动作保留稳定的语义名称，尺寸、焦点和可访问名称随控件。", ["../icon-catalog.js", "../icons.svg", "../icons.css"], "entry-icons"],
      ["画布图标按钮与工具组", "atom", "同一按钮与工具组支持提示、按压、选中和禁用，由画布提供动作。", ["../canvas-toolbar.js", "../canvas-toolbar.css", "../../image-mask-fill.js"], "atom-toolbar"],
      ["缩略图、文件说明与移除键", "atom", "缩略图、文件名、元数据和移除各自可用，也能组装成附件卡。", ["../media-attachment.js", "../../reference-upload.js", "../../beta-upload.js"], "atom-media"],
      ["编号标签与定位引用", "atom", "只读和编辑引用共用字级、内距、编号标记和中线。编辑引用可定位或用共享叉号移除。", ["../indexed-chip.js", "../../image-mark-edit.js", "../../home-image-chat.js"], "atom-chip"],
      ["进度条与行内状态", "atom", "进度限制数值范围并保留可访问名称。状态文案原位更新，提示何时就绪或出错。", ["../progress.js", "../status-text.js", "../../app-update.js"], "atom-progress"],
      ["弹层焦点循环", "atom", "自定义弹层可独立接入 Tab 循环、Escape 和触发器归焦。连接中心已接入。", ["../overlay.js", "../../connection-center.js"], "atom-focus"],
    ],
  },
  {
    title: "基础与输入",
    items: [
      ["画布、文字、边线与状态色", "static", "主工作台、批量、模型评测和组件验收直接读取同一套语义色。", ["../tokens.css", "../../workbench-colors.css"], "foundation-colors"],
      ["字体、字号、行高、字重与数字", "static", "工作台与独立包共享正文 Inter 和中文回退、六种排版角色。START 和品牌展示保留专用字形。", ["../typography.css", "../../workbench-colors.css", "../../generation-actions.css"], "foundation-type"],
      ["间距、圆角、边线与控件密度", "static", "基础间距、圆角与线宽共用；桌面键面区分紧凑、常规和参数密度；触屏放大命中区域。", ["../tokens.css", "../form-controls.css"], "foundation-scale"],
      ["焦点、禁用与按压反馈", "static", "按钮、下拉、选择块和画布图标键复用可按压底座；原生字段和附件沿用同一焦点与动效尺度。", ["../pressable.css", "../form-controls.css", "../media-attachment.css"], "foundation-states"],
      ["弹层边界、阴影与遮罩", "static", "更新、连接、全景预览、全部参数、移动参数和功能查找共享弹层表面；少透明度和高对比度偏好由共用样式处理。", ["../surfaces.css", "../../raycast-accent.css"], "atom-focus"],
      ["普通、主操作和危险按钮", "static", "统一键面的悬停、焦点、按压和禁用反馈。", ["../buttons.css", "../pressable.css"], "foundation-states"],
      ["执行按钮", "shared", "主工作台、批量、家具、人宠、机位、户型和渲染台共用就绪、阻断、运行、保焦和防重。各工具提供自己的准入原因。", ["../action-button.js", "../../beta-app.js", "../../house-plan.js"], "action-specimen"],
      ["普通单选与搜索单选", "shared", "共享打开、键盘选择、搜索空态、禁用和归焦。原生 select 保有字段值。", ["../choice-select.js", "../native-select.js"], "choice-specimen"],
      ["多选与模型下拉", "shared", "共享搜索、多选、全选、禁用原因和摘要。模型的鉴权和规格由业务决定。", ["../choice-select.js", "../../model-multi-select.js"], "choice-specimen"],
      ["单行文字输入和多行文本域", "shared", "共用标签、占位、键盘焦点、只读、禁用和错误提示。搜索与对话输入也使用共享字段基础，字数和内容约束由业务决定。", ["../form-controls.css", "../../home-image-chat.css", "../../beta.html"], "entry-text"],
      ["房型、家具和角色控件", "local", "房型详情按选择显示，人宠按人数挂接角色和独立素材。", ["../../empty-room-type.js", "../../design-inputs.js", "../../scene-cast.js"]],
      ["文件上传、替换与移除", "shared", "与二次编辑共用待编辑原图的上传外观、附件、拖入替换、移除归焦及文件规则，各功能可传入自己的上传策略。", ["../file-drop.css", "../file-drop.js", "../../reference-upload.js"], "entry-upload"],
      ["光影、风格和场景卡片", "shared", "精模、全景和家具场景共用入口、图卡、选中勾、方向键和 Escape 收起。工具各自校验模板版本与来源。", ["../../template-picker.js", "../../panorama-lighting-controls.js", "../../furniture-showcase-scenes.js"]],
    ],
  },
  {
    title: "导航、弹层与工作区",
    items: [
      ["侧栏、工作台切换和功能搜索", "shared", "跨工作台沿用当前项、收展和移动抽屉。功能目录分享查询和键盘行为。", ["../../product-navigation.js", "../../feature-catalog.js"]],
      ["参数栏与窄屏抽屉", "shared", "主工作台维护桌面宽度、收起、移动同一原表单、关闭和归焦。", ["../../workspace-panel.js", "../../workspace-panel.css"]],
      ["独立工具参数和画布挂接", "shared", "移入既有参数和 START 并保留节点。嵌入模式保持独立画布状态。", ["../../ai-render-studio-host.js"]],
      ["独立参数面板外壳", "shared", "渲染台、家具、人宠和机位共用标题、滚动区和底部动作布局，嵌入主工作台时移动原控件。", ["../parameter-panel.js", "../../ai-render-studio-host.js"]],
      ["居中弹层和参数浮层", "shared", "查找、参数抽屉、首页全部参数、二维和全景预览、连接中心及更新共用完整遮罩点击、Escape 门禁和归焦。", ["../overlay.js", "../../home-image-chat-parameters.js", "../../app-update.js"], "overlay-specimen"],
      ["首页对话和快捷参数", "local", "对话维护附件、草稿、原表单、消息结果和检查原任务入口。", ["../../home-image-chat.js", "../../home-image-chat-parameters.js"]],
    ],
  },
  {
    title: "参数与配置",
    items: [
      ["参数分区、标题和字段", "shared", "同一组件生成标题、可选状态和动作、字段布局与说明。一套规则控制标签、控件高度、间距和窄栏换行。", ["../parameter-section.js", "../parameters.css"], "parameter-specimen"],
      ["出图参数", "shared", "主工作台、首页、批量、横评、户型、机位、家具、人宠和渲染台使用共享分区。模型、规格和张数由功能提供。", ["../parameter-section.js", "../../ai-render-studio-host.js", "../../benchmark-app.js"], "parameter-specimen"],
      ["环境效果子分区", "shared", "在出图参数内使用同一标题、标签、控件高度和单双列布局。氛围转换提供时段、天气、版本、刷新和配置错误状态。", ["../parameters.css", "../../environment-effect.js"], "parameter-specimen"],
      ["刷新配置、版本与失效状态", "shared", "主工作台、批量、全景光影、渲染台、人宠、家具和户型共用刷新忙碌反馈与保焦。各入口提供配置读取、准入和失败说明。", ["../refresh-action.js", "../../config-refresh.js", "../../house-plan.js"], "parameter-specimen"],
      ["提示词与模型能力校验", "local", "当前 Key 权限、模型支持范围、模板版本和业务阻断原因由对应流程决定。", ["../../app-config-controls.js", "../../model-capabilities.js", "../../beta-configuration.js"]],
    ],
  },
  {
    title: "任务、异常与成片",
    items: [
      ["出图和同步反馈", "shared", "统一待运行、运行、待确认、失败、部分成功、完成，以及分开的出图和同步计数。", ["../task-feedback.js", "../../generation-results.js", "../../beta-results.js"], "feedback-specimen"],
      ["任务反馈区域与恢复按钮", "shared", "主工作台、批量和渲染台共用状态区域更新。恢复入口沿用各自任务编号、可用动作和显示位置。", ["../task-feedback.js", "../../generation-results.js", "../../beta-results.js"], "feedback-specimen"],
      ["生成任务轮询与原任务恢复", "shared", "主工作台、批量、机位与户型共用轮询和任务身份校验。家具与人宠也共用任务回执校验。检查沿用原任务编号。", ["../task-monitor.js", "../../generation-task-controller.js", "../../floor-plan-camera.js"]],
      ["出图等待与错误区域", "shared", "主工作台和渲染台共用运行、待确认、错误、完成的状态呈现和播报逻辑，批量进度区沿用同一渲染接口。", ["../task-feedback.js", "../../generation-results.js", "../../ai-render-studio.js"], "feedback-specimen"],
      ["成片卡、全部参数和结果画廊", "shared", "共享卡片及回执结构，并读取实际成片宽高。人宠接入完整的共享结果生成器。", ["../../result-receipt.js", "../../generation-results.js", "../../scene-cast.js"]],
      ["失败卡、图内下载和参数复用", "shared", "主工作台、人宠、家具、机位、渲染台和户型共用成片卡与适用的标准操作。各工具提供原始文件、命名和参数快照。", ["../../result-receipt.js", "../../furniture-showcase-results.js", "../../floor-plan-camera-presentation.js"]],
      ["逐图归档和重试同步", "shared", "主工作台、家具、机位与户型共用按图归档读取及重试。回包不明时检查原归档编号，已有成片照常可用。", ["../../result-receipt.js", "../../generation-sync.js", "../../generation-results.js"]],
      ["渲染台归档恢复", "shared", "使用与逐图归档相同的反馈和恢复动作。重试回包不明时，按原渲染任务编号只读检查，保留已出图和操作焦点。", ["../task-feedback.js", "../../ai-render-studio.js", "../../generation-sync.js"], "feedback-specimen"],
      ["原图对比、大图查看和全景", "shared", "对比和大图查看复用控制器。360° 全景单独提供球面交互。", ["../../generation-results.js", "../../result-image-viewer.js", "../../panorama-viewer.js"]],
      ["历史结果与参数回填", "local", "首页消息历史、普通结果和独立工具按各自任务身份保存上下文。", ["../../home-image-chat.js", "../../workbench-generation-draft.js", "../../furniture-showcase.js"]],
    ],
  },
  {
    title: "画布与专业工具",
    items: [
      ["画布工具栏和视图切换", "shared", "家具、机位、户型和原生画板共用图标页签、选中、焦点和方向键。逐功能核对按钮何时可用。", ["../canvas-view-switch.js", "../../canvas-toolbar.css", "../../floor-plan-camera.js"], "workspace-states"],
      ["涂抹、编号标注、清除与撤销", "local", "空房标注和二次编辑处理各自的选区坐标、撤销、引用与提交模式。", ["../../empty-room-annotation.js", "../../image-mark-edit.js", "../../image-mask-fill-canvas.js"]],
      ["扩图构图与平面标注", "local", "扩图维护拖拽、倍率和有效视域。户型工具保留原图位置、线与几何状态。", ["../../image-outpaint.js", "../../house-plan-annotation.js", "../../floor-plan-camera-annotation.js"]],
      ["机位、视野与模型取景", "local", "相机球可复用。平面视野、GLB 取景和送模预览使用各自几何与操作。", ["../../camera-sphere-controls.js", "../../floor-plan-camera.js", "../../furniture-showcase-camera.js"]],
      ["灵活控光和风格反推对话", "local", "控光管理光源与画布。风格反推管理参考附件、对话及结构化风格草稿。", ["../../image-relight.js", "../../style-dna-chat.js"]],
    ],
  },
  {
    title: "批量、评测与系统操作",
    items: [
      ["批量任务、样本集与附件选择", "local", "批量保存每个功能的草稿并读取样本集。评测单独维护标签和候选样本。", ["../../beta-app.js", "../../beta-upload.js", "../../benchmark-sample-ui.js"]],
      ["批量进度和逐项预警", "shared", "批量工作区加载共享反馈语义，并保留已成功结果及分阶段动作。", ["../../beta-results.js", "../../beta-job-monitor.js"], "feedback-specimen"],
      ["横评任务、停止与继续评分", "shared", "使用共用执行按钮、任务反馈和原编号轮询。停止后保留成功项，继续生成与继续评分分别沿用冻结参数。", ["../task-monitor.js", "../../benchmark-task-controller.js", "../../benchmark-job-ui.js"], "feedback-specimen"],
      ["连接、额度与权限提示", "local", "多个工作区接入连接中心。密钥、权限、额度等是具体产品状态。", ["../../connection-center.js", "../../beta-connection.js"]],
      ["版本、运行来源和安装更新", "local", "跨页面使用同一工作台更新流程，包含检查、可安装、进度和恢复。", ["../../app-update.js"]],
      ["即时提示和提示文案", "shared", "主工作台、横评和渲染台共用原位更新和计时续期。任务与输入错误保留对应区域的反馈。", ["../toast.js", "../../app.js", "../../ai-render-studio.js"]],
    ],
  },
];
