# test/
> L2 | 父级: ../CLAUDE.md

gpt26-integration.test.mjs: GPT2.6跨场景身份、尺寸、权限和原生输出的离线回归
成员清单
design-system-package.test.mjs: 校验独立设计系统入口、字体和示例依赖闭包，以及执行按钮的多实例、忙碌保焦、快捷键和销毁行为。
analysis-diagram-template-contract.test.mjs: 模板单图与双图准入、纯正文原样保留、自然光时段按附件替换、家具尺寸选填和非法参数阻断
analysis-diagram-generation.test.mjs: 分析图模板目录脱敏和主动强刷、分页上架准入、旧参数和伪造提示词拦截、排队版本冻结及飞书归档、双图顺序与模型准入，使用内存替身
floor-plan-camera-crop.test.mjs: 无限射线与矩形求交、四向/非正方形/斜向多边形、边界朝外和角点、整数裁边及远边/外框独立
floor-plan-camera-crop-service.test.mjs: 相机坐标/角度/深度与取景框准入、裁剪开关准入和默认兼容、交集外接矩形内左右角域外原色保留/矩形外裁除/留边、空交集阻断、实际送模预览API零模型/任务副作用、Beta显式裁剪与旧快照、Agent坐标换算、两阶段同字节和直出原文/裁剪归档
floor-plan-camera-crop-ui.test.mjs: 裁剪默认关闭和持久化、服务能力门禁、只读预览与生成反馈分离、失败重试及过时响应隔离、原图删除清空机位及过时预览并保留结果、旧前景裁切配置忽略、旧结果只读恢复及原空间推理冻结
floor-plan-camera-qwen-adapter.test.mjs: Qwen 2511 单图原词节点图、固定 1K/16:9、权重缺失零提交及同次原生 PNG 与任务回执，内存 HTTP 不使用 GPU
beta-base-read-retry.test.mjs: 只读EOF/TLS恢复/持续三次上限及任何记录写入只发一次，CLI替身无收费
seedream55.test.mjs: Seedream 5.5独立官方尺寸、九比例1K/2K、文生图/多参考图真实HTTP包、JPEG与单次提交、未开放分辨率/格式阻断与全景固定2:1，无外部调用
panorama-lighting-prompt.test.mjs: 飞书规则缺失/下架/重复/漂移、占位唯一与模板段落保持的离线合同
panorama-lighting-fixture.mjs: 全景服务/Beta归档共用离线规则资产与冻结身份，避免访问真实飞书
panorama-lighting-slot.prompt.txt: 用户审阅的四部分光影槽正文测试夹具，仅供离线测试而非生产回退
floor-plan-camera-prompt.test.mjs: Agent最低v2门槛、v9新编码与旧版隔离、默认和冻结版本读取、正文上架/版本SHA/下架重复漂移阻断与公开目录脱敏
floor-plan-camera-visibility.test.mjs: 双侧近墙的画幅与远端平面命中点、三角内首墙可见区填色、矩形外框包住三角及取消后只移除矩形、旧 C 标记、画外墙线与原色像素、单侧遮挡与缺失命中回退
floor-plan-camera-frame.test.mjs: 旧裁切参数阻断与历史归档兼容、共用送模图与双阶段几何取景、画外排除及空场保真、结果和归档，v9照片左右方向映射、显式取景距离与外框的推理说明、双语取景顺序及裁切和画外排除送模、移除固定收尾段并保留双侧近墙提示、不确定项隔离、单对象包装和顶层六项恢复、截断与缺项零生图、v8兼容、v10自然正文和用户原文兼容、成片方位清理、空白和无法确认守卫、摄影段随视野换算焦距、v11用户要求只由Agent转成成图正文、原文归档及实际成图词同文
floor-plan-camera-ui.test.mjs: 父工作台参数与 START 挂载、任务反馈、单张机位图准入、推理和直出、风格选择及失效重选、原序成功失败卡、卡内逐图规格、GET 恢复、逐图归档重试、下载、复用和恢复后的传参入口。
floor-plan-camera-canvas-ui.test.mjs: 画幅几何、机位拖拽与键盘、墙线标注及遮挡回退、取景轴向20%默认与触屏/键盘上下限、原图更换和相机参数准入，验证画布设置随请求冻结
floor-plan-camera-ui-fixture.mjs: 独立/挂载内存DOM机位控制器及归档状态，提供图片、配置、机位标注与握把记录、显现回调、模型与风格下拉和同源HTTP替身，运行真实画廊构建并记录大图绑定和逐图下载。
floor-plan-camera-qwen-ui.test.mjs: 主工作台机位目录选择 Qwen Image Edit 2511、固定 16:9/1K、裁剪冻结及推理/直出请求
floor-plan-camera-service.test.mjs: 十模型HTTP验证Agent与生图共用唯一标注图、图生图路由、Banana Pro新旧ID权限及1K实际请求尺寸、GPT图像工具complexity；两字段JSON、取景距离与取景框准入、墙线可见区像素、画外原色和摄影要求、资产准入、两阶段回执与幂等、同图同词单次推理与部分失败
floor-plan-camera-style.test.mjs: 共享风格目录、默认与直出隔离、版本化风格冻结、单次视觉请求同附完整 Style DNA 和机位标注图、逐图生图与归档身份脱敏；内存风格库与 HTTP 替身
floor-plan-camera-direct.test.mjs: 主工作台机位提示词直出的输入准入、取景距离及无框图送模、Qwen仅在注入时可用/独立ComfyUI请求/裁剪送模与归档回执、多模型批次与同文归档、费用和只读恢复
beta-floor-plan-camera.test.mjs: Beta机位独立配置、高清底图逐像素回读与墙线、取景距离及外框随任务和归档快照回读、含Banana Pro的混合模型复用一次 GPT 6.1 Sol 推理并核对实际ID和归档标签、提示词直出原文与无推理准入、整批风格模板冻结、跨模型共享视觉分析、非法或漂移模板零出图、逐Run风格字段/费用及双附件归档校验、失败和冻结快照恢复
beta-floor-plan-camera-style-ui.test.mjs: 整批风格模板搜索和有效目录筛选、机位风格草稿、下架阻断、直出及智能默认请求兼容。
beta-house-plan.test.mjs: DeepSeek Flash+v4纯正文到GPT2.6及同文归档； GPT2.6双模型准入/身份、实际标注附件字节与原件保留； 布局标注/版本/权限漂移阻断、单次执行与费用、同步恢复及Store字段/附件模拟回读
house-plan.test.mjs: 纯文本/旧JSON兼容及未知设计字段保留、可选展示字段、Agent与生图指令隔离、实际提示词回执； 空/损坏/识图失败/截断零生图； 标注像素/颜色/安全转义及同图归档； 默认模型、Prompt版本/SHA与权限、费用回执及API隔离；张数准入、单次Agent/有界并发、部分失败、逐图归档与共享费用
room-design-prompt-output.test.mjs: 共享design-prompt-output抽取后空房/旧房自由JSON与纯文本、三种风格输入及双Provider、原文前置/同文归档、缓存隔离和主动重算、空/损坏零出图、32000上限与白模/风格转换校验隔离；全部内存替身
floor-plan-geometry.test.mjs: 验证识图模型实际路由、撤权和版本漂移门禁
floor-plan-engine.test.mjs: 同源引擎加载、视图、保存、机位、无选中高亮框和资源边界回归
floor-plan-spec.test.mjs: 单层户型与原文校验回归
floor-plan-state.test.mjs: 本机方案保存与旧文件恢复回归
floor-plan-archive.test.mjs: 归档Schema/逐图身份去重/缺失附件续传/字段和下载字节SHA；机位风格列与模板身份写入和回读、字段或选项异常时不建档
workbench-archive.test.mjs: 主工作台逐图归档、字段与下载字节回读、错误范围与缺图拒绝及同 ID 失败续传
floor-plan-api.test.mjs: 机位上传墙线与实际送模标注一致、仅开角回退与无出图归档副作用；图像任务幂等、恢复、失败费用、连接隔离、机位模板字段准入和逐图同步
floor-plan-service.test.mjs: Seedream 5.5布局身份/权限/1K2K与后续动作隔离； 大JPEG转PNG超限后自动压缩、保持尺寸及实际SHA； 显式文生图无参考字段/拒绝混入图片及默认图生图不变；GPT2.6双模型身份/权限与历史兼容； 布局四模型实际路由/默认参数/失权无降级、送模压缩SHA/原生格式与PNG交付、后续三动作及原机位60°上限、资产/费用离线合同
floor-plan-prompt.test.mjs: 独立v2 JSON资产字段、完整文本/版本SHA、下架漂移阻断与脱敏目录合同
floor-plan-ui.test.mjs: 内嵌表单16px与独立布局回归，真实页面脚本的选模、换源、生成反馈与新图显现、原任务恢复及未知提交只GET，归档能力门禁、切图隔离与重试仅同步；内存DOM/HTTP无收费
workbench-prompt-order.test.mjs: 白模/空房/旧房/风格转换十一模式×双Provider的Agent首段/JSON首字段与缓存、实际结果与送模/归档同文，空输入/Agent同名字段隔离/8k用户与32k合成边界、打光typed动作/二次编辑/Flux触发词和自由生图原文合同，零外部调用
flux-post-upscale.test.mjs: 各功能KS身份/正式执行图及4K/5K到6K、实际元数据、美化核心隔离、版本/输入边界和历史3B合同替身
flux-post-upscale-client.test.mjs: 实际KS子图节点/7B准入、未知提交和超时不重提、PNG精确交付与其他Comfy消费者隔离
flux-post-upscale-jobs.test.mjs: Main/Beta冻结与Agent/建档前尺寸预检、惰性读图、旧3B冷恢复/快照原文不变、实际归档身份与版本摘要
flux-post-upscale-ui.test.mjs: Main/Beta目录文案、身份投影、超宽/旧进程门禁、自由生图图片样本与历史共用参考图尺寸投影和多样本预检、全景/双图/独立超分隔离和实际结果摘要
beta-room-renovation.test.mjs: 旧房独立版本/权限/房型准入、跨功能字段拒绝、单流程执行/同步失败零重生成、三表独立功能/实际Agent和附件回读及带参考图冷恢复，八项替身合同
beta-room-renovation-ui.test.mjs: 旧房独立配置/版本切换恢复、缺失下架阻断、逐图房型临时补选、样本×模型/共享参考图和负向草稿隔离，七项无收费行为回归
effect-beautification-lighting.test.mjs: Main美化混选逐模型模板限额/卡片版本SHA防绕过/非法身份零入队、用户首段与实际节点同文、新卡Flux/OneAPI低自然图及归档、冻结漂移阻断与Beta合同，全部替身
ai-render-studio-lighting.test.mjs: 真实共享库形态九卡/最高上架版、三段词单次编译、原光影零读取与版本/正文漂移阻断，无收费
ai-render-studio-ui.test.mjs: 控光模型挂入共享出图参数、刷新后的张数修正、选择与任务复用，混合结果原序画廊、逐图实际送模词及出图规格、冻结原图对比、逐图下载和归档重试、只读恢复及同源传参。

ai-render-studio-archive.test.mjs: 真实CLI选项形态/Schema完整性、独立Prompt身份/风格/光源/实际正文冻结、原件guide与结果SHA尺寸漂移阻断
ai-render-studio-sync.test.mjs: 同步字段/附件双回读与下载SHA、响应未知时续传不重复附件、同步失败重试模型仍一次的全链替身

http-security.test.mjs: 明确静态入口的同源嵌入、家具宣传图固定 import map 摘要与其他路径拒绝策略
ai-render-studio-host.test.mjs: 同源工作区参数挂载、抽屉、结果交接、迟到消息隔离、直达首帧和家具宣传图的对话/桌面画布保活
ai-render-studio-prompt.test.mjs: 独立JSON四风格/保材质结构、上架版本唯一性/SHA/缺失与重复阻断及公开目录脱敏
ai-render-studio-service.test.mjs: 用户要求前置/唯一所选风格与typed控光单次编译、服务端快照防伪、保材质零标注可用、原打光6MiB隔离、实际提示词独立回执与原生PNG
ai-render-studio-api.test.mjs: 独立任务准入、1–4 张与有界并发、部分成功和逐图归档重试、同 ID 幂等及旧单图回执
scene-cast-api.test.mjs: 跨底图互动短词、编号人物参考及原图对照、旧单图格式、每模型张数和组合总量、权限与幂等、逐图进度、逐图飞书原件归档和部分失败
furniture-showcase-api.test.mjs: 飞书场景提示词、场景和模型组合、GLB 数值透视、规格准入、逐图归档、失败隔离与幂等。
furniture-showcase-api-fixture.mjs: 家具宣传图内存 HTTP 任务请求与轮询、测试图片和模型目录。
furniture-showcase-resolution.test.mjs: 分辨率目录、默认 2K、多档请求尺寸、回执与归档实际像素、低档回包拦截。
furniture-showcase-director.test.mjs: 飞书母词和系统词摘要、v4 英文送模与缺译拦截、历史 JSON 和段落字段兼容、送模顺序、照片与三维构图及逐图复用。
furniture-showcase-results.test.mjs: 成片原序、逐场景和模型的成片标题、下载与提示词、失败组合、512 档与实际像素、送图、飞书状态及旧回执兼容。
beta-furniture-showcase-archive.test.mjs: 家具宣传图批量归档的场景与导演快照、最终词和成片原件防篡改核验。
furniture-model-preview.test.mjs: 跨窗口拖入 GLB、内嵌网格和贴图离线解析、图片解码回退与释放、外链阻断、资源序号错误及 WebGL 初始化分流
scene-cast-ui-document.mjs: 人宠和 Beta 页面回归共用的内存 DOM，提供表单事件、选择器及模板克隆。
scene-cast-ui.test.mjs: 角色和编号参考、共享出图参数顺序与默认值、共同规格、每模型张数计算及请求、逐图实际送模词和出图规格、旧任务恢复、单张复用素材和模型并只回填、缺素材门禁；Beta 共享编号参考；内存替身
codex-workspace-action.test.mjs: Codex短命令长度/Bash语法、带空格路径定位、已有服务零重启、冷启动端口显式传递与HTTP超时退出；临时命令替身不触真实服务
white-model-lighting-ui.test.mjs: 主工作台真实共享图卡默认自动/单选、精模规则独立与能力门禁、轻量三字段及跨功能/损坏草稿隔离、版本刷新阻断/重选、Prompt复用身份与任务恢复；内存DOM/存储，无网络或生图
white-model-lighting.test.mjs: 用户原文首字段/Agent设计保留及同文归档、白模自动兼容、智能默认/平台风格纯词整合、最终单图、缓存隔离、卡片漂移零调用与脱敏归档合同
white-model-lighting-admission.test.mjs: 白模promptLighting目录、自动兼容/预设入队冻结、跨功能与客户端词图注入阻断、批次限额和去重守卫
white-model-lighting-service.test.mjs: 普通/直调公开生成入口在Key与客户端读取前拒绝跨功能白模光影、伪造功能及非法身份，自动兼容旧请求
lighting-transfer.test.mjs: 光影转换单主图/库卡片准入、独立Prompt与实际双图顺序、版本/正文/卡片/原附件漂移零出图、独立功能归档及后台任务到生成服务路由，均为内存替身
lighting-transfer-ui.test.mjs: 光影转换运行目录门禁、单张效果图/固定迁移选择、独立补充要求及跨功能隔离、共享底图批次、Flux双图1K2K与独立任务恢复；不调用网络
refined-lighting-comparison.test.mjs: Main多光影×三模式×模型独立项、用户要求前置且送模/归档同文、完整Prompt逐项版本/单次编译与纯词无分散规则，真实准入冻结/图序/标签及每组合限额；替身无收费
texture-enhancement-prompt-ui.test.mjs: 独立固定Prompt版本/上架状态与共享刷新、缺配置/加载失败可见及恢复；无正文编辑和版本选择器
texture-enhancement-prompt.test.mjs: 独立飞书表/版本/上架过滤/正文SHA、缺失下架阻断、脱敏目录与显式刷新；只读CLI替身无真实生成
beta-panorama-archive.test.mjs: 全景卡片/最终Prompt/原图与产物摘要防篡改、已知旧v1/v2/v3合同/R5_4成品保留原词版本恢复、新Run禁止旧v1/v2/v3回执、未知版本/SHA/回执与缺完整附件阻断、原尺寸回读及历史美化恢复合同
panorama-workflow.test.mjs: FastFlux2附件语义/LoRA/attention/色彩匹配及球面参数保真、原尺寸唯一产物、实时目录准入与单次提交/失败回执合同
panorama-lighting.test.mjs: 飞书分段规则槽位/卡片全文保持、用户原文前置、默认正文保留及Flux触发词位于用户要求/规则/模板之前、实际词归档SHA一致；保留历史v2/v3/v4精确范围验证
panorama-lighting-ui.test.mjs: 原光影首卡默认/互斥/复位且不额外展开，键盘/图片DOM稳定与刷新忙碌；Main/Beta多选/取消/标题行清空、草稿隔离与独立要求，同ID版本/SHA漂移不误勾原光影并阻断/明确恢复，模型及旧进程门禁
panorama-routing.test.mjs: 模型目录/原尺寸/独立客户端路由、缺客户端零回退、运行进程多光影能力、六卡跨模型/张数独立准入冻结及版本SHA不能绕过每卡限额
texture-enhancement.test.mjs: 含Beta质感增强固定Prompt批跑；运行目录共用准入真源、飞书读取正文/实际版本SHA归档、用户v1原文SHA/所有模型直投、Flux最终空负向节点/无LoRA、单图前验、真实任务服务路由、飞书功能/正文归档与Schema409零提交；内存替身无真实生成
texture-enhancement-ui.test.mjs: 新旧运行目录准入/无负向结果标记、单图上传能力、正负向及其他功能输入隔离、全模型尺寸批次/单份图片、负向隐藏与草稿保留、独立任务恢复；无网络
refined-flux-reference.test.mjs: 精模双图两来源/原字节图序/用户补充在实际positive节点前置且归档同文、零基础/1K2K与Main/Beta目录、普通单图隔离、4步CFG1/节点缺失零提交/产物尺寸及画布合同；内存协议替身无GPU
refined-flux-reference.schema.json: ComfyUI只读实查的17类输入/输出与模型枚举快照，供独立协议测试，不含地址/密钥/图像字节
beta-refined-preset-reference.test.mjs: Beta纯词/迁移/氛围词双图及上传的用户要求前置、送模与最终Prompt归档同文、原卡图/图序/独立版本身份、上传摘要去重与原件漂移建档前阻断
image-upscale-area-cap.test.mjs: 原面积路径strict20MP与直入27.1的6K固定5120/源比例/独立元数据、已实测图逐字段对应及其他图不变，缺真实源拒绝，15分钟与异常不重提；无GPU
beta-upscale-area-cap.test.mjs: 直入27.1固定5K允许真实面积超20MP且拒旧上限伪造，其他KS仍20MP；旧26.3及更早仅原附件冷恢复，无附件/篡改零建档零GPU
refined-model-default.test.mjs: 精模默认Banana2.1/权限回退与无双图候选空选择、手动单图选择可保留/跨功能恢复及旧自动Flux存储迁移，其他功能默认不改
refined-lighting.test.mjs: 精模三预设与上传的用户补充前置且仅一次/空白不污染正文、完整Prompt和卡片单次编译、旧分散规则冻结409，双图同表来源/SHA/原件漂移阻断与Main/Beta归档同文，全替身无付费
refined-lighting-library.test.mjs: 卡片独立读取与精模同表完整Prompt目录组合、Prompt失败不拖累共享卡片、三模式可用性/脱敏、分页重复/原件字节和同源预览准入；离线替身
refined-lighting-ui.test.mjs: 可选原光影文案与默认白模自动隔离；纯词不携独立规则身份/旧草稿清理、双图专用冻结和共享宿主隔离；光影入口与渲染方式独立同级分区、错误留在光影区、小勾/紧凑数量/多选/有限预览重试/单双图准入/上传整组互斥，已选卡片显式清除焦点描边
refined-render-prompt.test.mjs: 精模四块资产完整性/默认只MAIN/仅选定模块、单版本整体SHA漂移409、moduleKeys与实际正文归档、正式及Beta入队隔离；保留旧双资产兼容合同，全部替身
refined-render-controls.test.mjs: 旧三字段/安全链接合同识别，新主页面独立光影来源与未选null；三模式统一完整Prompt名称、双图只读版本不污染纯词记忆，真实错误标记/恢复清除，无外部调用
beta-refined-render.test.mjs: Beta三种完整Prompt名称/版本分流与纯词独立记忆，纯词无分散规则/双图专用冻结，多光影×方式settings与草稿隔离、计数/持久化/旧来源恢复及模型准入；无外部调用
image-relight-prompt.test.mjs: 飞书bundle完整性/版本重复/非法或下架阻断、SHA冻结、缓存刷新及正文脱敏，无网络或付费
image-relight.test.mjs: GPT2.6双模型身份/权限与历史兼容； v10/资产v9整体原灯规范化/零标注单图/新增补光独立及飞书显式bundle/黄金Prompt迁移、佳能R1摄影原文及五重建照明/摄影质量、原光锁定排除与三旧方案兼容/省略模板语义、减弱/关闭仅原灯且无源不改、四动作底层准入/Prompt和guide、图片EXIF/权限Schema/原生PNG及收费不重试离线合同
image-relight-ui.test.mjs: GPT2.6双模型身份/权限与历史兼容； 原灯三选零标注/可选单灯精修、整体+标注草稿冻结/恢复/模板隔离和DPR高清/resize命中，五模板无折叠/固定默认、custom直接编辑、草稿隔离/换源清除、旧模板标注可见与历史参数只读摘要/旧保护恢复、新增/调整原灯分离、混合选择路由/两灯具模式/共享下拉和任务冻结
image-relight-archive.test.mjs: GPT2.6双模型身份/权限与历史兼容； 含光影转换普通功能Schema夹具、v10整体原灯三方/amount/hash防漂移及四局部动作/模板冻结，省略模板/旧无action及v1-v9原文摘要兼容，真实单双图/PNG/SHA/尺寸/Prompt与飞书双回读
image-relight-integration-fixture.mjs: 当前资产v9/真实PNG与任务API离线harness，注入权限/资产/同步/付费替身与队列冻结等待，无真实调用
image-relight-integration.test.mjs: v10/资产v9整体原灯入队深冻结/非法值零付费/实际Prompt与资产身份，整体单图/混合双图及v1-v9原文摘要历史身份和旧省略模板自定义、可选光源编辑冻结到任务服务和归档，权限Schema/幂等/脱敏及计划摘要合同
effect-beautification-workflow.test.mjs: 六份归档源画布的参数/SHA与旁路对照、独立Flux触发词、正负双参考/完整连边/16补边裁剪/工作台输出档、真实推理与4K/6K交付元信息/普通全景隔离、节点端口/LoRA枚举准入及复用攸行与唯一72产物合同；离线执行无GPU
image-mask-fill-qwen.test.mjs: Qwen双模式条件/遮罩同尺度、4步完整重绘/恢复回贴、独立目录/路由/零GPU阻断、真实尺寸及模型附件归档
image-mask-fill-qwen-fixture.mjs: 2026-10-21 MaaS节点端口/模型固定快照，独立于执行图供Qwen离线合同验证
image-mask-fill-ui.test.mjs: 二次编辑命名与START语义、框选/圈选入口常显且非GPT禁用并明确模型提示/GPT可用，画笔/矩形/自由圈选三历史独立/触屏闭合/取消保旧轮廓/换图清除/长轨迹简化≤2048、多边形归一化深拷贝及坏点退化准入、逐工具旧目录能力阻断/恢复、两模式mask互斥/GPT参考模式零指令可提交与其他模型原必填/物品/材质用途鼠标键盘切换/模式模型切换保留用途与手写指令、GPT 分辨率和质量显隐、中文档位及原枚举提交回归
image-mask-fill-ui-fixture.mjs: 原功能与局部消除共用三模式DOM/Canvas夹具、主图/参考图/遮罩常量、标准change事件与指针绘制/换图助手，不访问网络或GPU
image-mask-fill-removal.test.mjs: 两款GPT2.6切换及失权不暗换模型； 局部消除默认GPT框选/精简词/必选区域，独立operation与旧服务版本门禁，UI真实PNG经服务实际送模及归档finalPrompt逐字一致/涂抹同合同，普通填充和参考模板隔离；非法操作/跨模式/无区域前后端零调用，三草稿/键盘/工具适配/手写保护及换图阻断
oneapi-image-async.test.mjs: 独立complexity非法值/非支持模型零HTTP拒绝，Responses后台提交/同ID轮询、PNG和图序保真、终态与ID异常、单次POST、总deadline及取消清理的离线合同测试
oneapi-image-client.test.mjs: 异步客户端鉴权/完整PNG与图序、真实request从POST到GET、费用/URL/Base64归一化、正文取消及空结果不重提的内存集成测试
image-mask-fill-oneapi.test.mjs: GPT2.6双模型身份/权限与历史兼容； GPT无mask异步/透明mask同步分流与即时上游ID进度、双模式可选mask/独立矩形与凹多边形真实蓝线且不画bbox、圈选优先于名词类别/圈外同类保护/图2按用户指令取相关参考、物品/材质两类参考模式零指令自足的简短Prompt合同与图2身份、默认兼容/非法用途零调用/用途冻结、归一化及像素区域冻结/队列嵌套点deepcopy/容量退化互斥零付费、送模PNG精确归档与原生字节直出、三档五质量/权限/Schema/错误无重试，全部替身 离线覆盖标注 1/16 处、两图、实际尺寸交付、损坏 PNG 与识别调用。
image-mask-fill-archive.test.mjs: 二次编辑新字段/新选项与历史Flux模型标签补归档规范化，含光影转换普通功能Schema夹具、七字段Schema及GPT矩形/多边形双模式真实圈选PNG独立附件/送模字节一致/原件保留/无mask附件留空；坏摘要size和非区域注入阻断，空用户原文/物品材质用途与完整默认Prompt/实际异步或同步来源及区域像素元数据冻结、两次字段附件回读/同步故障及普通功能兼容，无真实飞书调用 覆盖编号引导图字节、SHA 与兼容模式读回。 计划值区隔，只有 History 捕获的局部像素进入实际推理列。
image-mask-fill.test.mjs: Flux2 两模式独立节点/模型/端口准入、首图latent与裁剪回贴/实际提示词与用户原文来源/单次三图载荷/唯一产物、真实PNG红通道/EXIF遮罩对齐/6MB与4096边界、三档原尺度裁剪/横竖图最高2K/小图不放大/错误交付尺寸阻断、专用客户端与单项任务/独立飞书scope、合同409零入队、无调度本机试跑回归，不调用GPU或外网 覆盖点框混合标注入队归一化、冻结和重复编号拒绝。
room-renovation-workflow.test.mjs: 独立旧房表/Agent/版本路由、表正文与Agent最终JSON原样投递、独立负向及实际请求/飞书正文投影、自由直调与显式路由拒绝身份冒用、空房默认不变、单次出图/单条归档、三种风格输入、缺失不回退/缓存隔离及复用、失败不自动重复及普通任务API合同；模型和飞书使用内存替身
camera-sphere-scene.test.mjs: 前后半球网与原图/动态相机的真实绘制顺序、双缓存逐帧不重分配或重建、尺寸/DPR变化重建、前后遮挡/含90°正俯视的极限机位有限坐标/隐藏不分配/最短弧跨零度过渡，不调用GPU
image-multi-angle-oneapi.test.mjs: Seedream 5.5独立官方尺寸/Responses/归档与权限； OneAPI逐模型权限与断开、Seedream 5.0 Pro正俯视Responses请求、Sunburst五档quality透传/默认medium/非法质量零调用、统一路由和模型冻结、实际输入/请求/原生/交付尺寸、实际送模指令回执及费用归档、反打语义与失败不重试，全部使用替身
image-multi-angle-integration.test.mjs: 统一任务（含90°正俯视）→专用客户端→2K压缩实际字节→飞书原图/结果/指令归档及脱敏元数据，单图准入/失败无重试/同ID幂等/按功能恢复，内存替身不调用GPU
image-multi-angle.test.mjs: 跨模型全英文指令一致/实际Qwen文本节点与独立指令版本、长边2K直接推理/无后置放大/小图不放大/大图EXIF与真实压缩字节/准入边界、独立试跑三档景别仅文本变化/远景后退构图约束/连续值拒绝及摄影机方向闭合/后半圈背面语义与水平90°/270°边界、90°正俯视及非法俯仰、VAE参考与采样尺寸同源、节点模型准入、错误尺寸与真实身份回归，不调用GPU

beta-style-transfer.test.mjs: Beta风格转换显式平台/参考图来源、独立版本冻结、样本功能/成员/Agent权限前置阻断、主图惰性单图与共享参考图去重、双Provider/Prompt缓存/瞬时重试、三附件/来源/配置逐字段回读与轻量预览合同测试，全用内存替身

style-transfer-workflow.test.mjs: 风格转换平台风格/必填参考图独立 Agent 与版本、缺失目标及智能默认拒绝、空间保护、主图单图出图、OneAPI/Flux矩阵与负向Prompt、跨功能/参考图缓存隔离、strict JSON、后台入队与Schema 409阻断内存集成测试，不调用模型或真实Base

beta-style-transfer-ui.test.mjs: 含Beta质感增强固定Prompt批跑；含旧房的四种设计页隔离；Beta 功能目录中的风格转换明确目标、无智能默认/首项自动选择、平台/参考图独立版本、下拉真实交互及参考图上传锁平台/删除重选/白模恢复、任务样本集与路线快照持久化、跨样本模型共享参考图去重测试

style-transfer-ui.test.mjs: 风格转换单主图必填、明确目标必选且无智能默认/首项自动选择、白模/空房/旧房/风格转换各自记忆选择、参考图上传切换/平台禁用/删除清空重选、平台/参考图独立版本和Agent语义、共享图片载荷、提示词复用及任务恢复测试，不调用付费模型或真实飞书；迁移与氛围词前置只读且基础记忆隔离，真实错误标记/恢复清除
room-renovation-ui.test.mjs: 旧房独立公开配置/版本及scope记忆、刷新切换隔离，旧房仅发designScenario与roomRenovation版本，单流程/单份图片载荷、共用加载文案/提示词复用、独立任务恢复及按张数进度；不调用模型或真实飞书；迁移与氛围词前置只读且基础记忆隔离，真实错误标记/恢复清除

beta-base-schema.test.mjs: 共享 GPT 6.2 和新视觉 Agent 融合选项、人物宠物与多角度两表功能选项及Qwen标签按功能准入；live Store实时三表读取、AI扩图及普通/独立扩图/图片输入Agent单选标签和历史附加项兼容，字段/类型/附件/关联漂移在入队及样本保存前阻断，晚遇CLI合同错误不重生成的内存测试
beta-id-flow.test.mjs: 跨功能按原样本ID运行及目标功能真实字节校验， ID 批次成员/功能绑定、超过20MB整集零原图入队、两并发按需取图、实际单图8MB/MIME保护、草稿显式空状态及逐张幂等保存/完成回读测试，使用内存CLI/模型替身
beta-sample-reuse.test.mjs: 真实源图/内存CLI的跨来源ID复用及目标功能全景/空房/扩图合同，精模显式合法旧参数并替身冻结Prompt；源集和样本零复制/写入、自由生图原图ID、共享多行词与旧文字调用兼容、纯文字缺图阻断、成员/记录关联/状态/8MB/MIME守卫、新建按当前功能归属；不调用真实模型或飞书；预览并发合并、附件版本变化、归档索引失效及 ETag 304
beta-sample-library.test.mjs: 文件名过滤保留原样本 ID 和批次顺序、初始仅预读目录、在途选任务及迟到响应隔离、同页新建草稿和断点续传恢复；跨功能复用图片样本ID/零重传、自由生图共享多行提示词和历史文本集分流、保存选集优先/同功能回退、新建归当前目标、同目标保留本次房型与两级异步防串；缺图缺词整集阻断及目标全景元数据校验；24MB逐张读取/上传、稳定ID、部分失败后只重试剩余项、全景 2:1 源图准入与拒绝后释放预览、保存忙碌守卫与完成回读后ready、元数据无原图测试，使用假DOM/假API；删除邻卡与上传失败时保留存量节点和房型值；长名称展开和 Esc 收起保留在所操作卡片上；更换样本集等待、就地重读与搜索范围回归

effect-beautification-ui.test.mjs: 六档直白标签、Main混选/旧进程能力与混选Prompt门禁、十五卡网格/单选宿主焦点、混选全选清空/空选阻断/草稿恢复及非首卡漂移，无真实生成

image-outpaint.test.mjs: AI扩图EXIF/真实4K输入按固定2K适配与合法旧2K四边原字节合同、新旧COMBO SaveText格式前置阻断、旧四边与保护上限、OneReward FP8/Flux Fill dev候选独立文件/dtype能力探测及失败不缓存、执行前实时模型复核与身份透传、HTTP未知400/不可用409零入队及专用客户端/OneAPI隔离、图片工具六套超分节点/尺寸合同及主Beta缺节点目录同因阻断、扩图飞书Schema入队阻断与pending归档测试，不提交GPU任务
image-outpaint-workflow.test.mjs: AI扩图1082来源/643线索、4K输入/32与8对齐、OneReward FP8默认与原版Flux Fill UNET/dtype唯一变化及metadata身份、原Janus/采样参数保真与19节点含SaveText实际正文透传/History捕获、传输适配/请求隔离及实际尺寸追溯测试，不提交GPU任务
image-outpaint-oneapi.test.mjs: Sunburst 与 Flux 独立的16384原图/3840适配图边界、4000源图单次等比缩放与狭长源图完整内容/目标短边最小补边及归档事实、原尺寸/透明画布/不透明矩形 mask、九个2K预设及原比例16px/像素/长边/3:1边界、普通生图1K/4K目录隔离、产物身份/费用/权限/HTTP路由及错尺寸多图零重试合同测试，使用假客户端
image-outpaint-canvas.test.mjs: 三引擎原比例与五预设的固定2K目标、可信源比例/8及16网格误差/缩放保持目标、Sunburst原比例超3:1只最小扩大目标短边、省略档位默认2K与显式1K/4K/null拒绝、4K源图适配/定位总和、非法400、EXIF真实方向重算与实际resize字节、透明遮罩及合法旧2K四边兼容测试，不提交GPU或付费任务
image-outpaint-scale.test.mjs: 三引擎固定2K目标下显式scale/动态32px下限/非法范围、真实Sharp等比重采样与EXIF、零扩展提交阻断、scale/实际源图字节归档测试，缺省旧合同保持兼容
image-outpaint-fixture.mjs: 含原比例首项的固定2K共享内存DOM/冒泡捕获/可控RAF/写入统计/transform视觉矩形夹具，默认显式16:9保留旧轨迹，ratio:null验证真实初始默认，供缩放/性能/连续轨迹测试复用
image-outpaint-performance.test.mjs: 高频输入合帧/末坐标提交/失效帧取消与局部绘制隔离测试，覆盖30/60/120Hz输入和60Hz帧调度，不访问网络或GPU
image-outpaint-continuous.test.mjs: 三引擎100帧0.1/0.2px真实绑定轨迹与旧网格冻结对照、四角固定对角/原图比例、松手及重绘无回弹、4K源图按2K目标仅transform无源图布局写入、提交仍满足整数模型网格与误差界限测试，不访问网络或GPU
image-outpaint-transform.test.mjs: 四角锚点与边界、鼠标/触屏/键盘缩放和取消、倍率预设/range连续端点/自定义/提示、浮层重排关闭及移动与缩放互斥的DOM交互测试，不调用网络或GPU
image-outpaint-workspace.test.mjs: 预览可见后挂载画板、切回结果后隐藏画板、主画布DOM节点/事件保留、空任务隐藏图标、四种任务阶段与图标页签选择保持、键盘焦点、原结果/飞书链接保留、隐藏构图时关闭浮层、上传默认预览/旧任务恢复与完成不覆盖新构图、新任务身份及跨功能ARIA恢复的内存交互测试，不调用模型或网络
image-outpaint-ui.test.mjs: 原比例首项/真实初始默认/上传换图动态重算与显式预设保留、Flux/Qwen/Sunburst三引擎原比例网格及模型参数隔离、双Flux模型下拉/默认值/失效及空目录阻断、无分辨率选项/固定2K与4K源图、鼠标触摸键盘构图/居中、默认1.5倍与scale请求、刷新保留构图/单份原图请求测试；正常说明清空，服务/节点/尺寸实际错误可见及恢复清除
image-outpaint-qwen.test.mjs: Janus未扩边原图描述/question与采样配置不变、25节点原文直连SaveText/positive且无固定前缀/Scene continuation/StringConcatenate、实际History原文捕获及缺失不伪造、独立2511/4步LoRA与约1MP图像/条件/遮罩共同尺度、2K/4K横竖偏心/非16源几何、单一解码图恢复/无回贴来源及边界连续性、COMBO/节点/INT与STRING槽位漂移阻断、真实PNG尺寸/摘要与跨请求旧图零下载，不访问远端或GPU
image-outpaint-archive.test.mjs: 三引擎四模型固定2K及任意原比例选择/实际尺寸/画布参数JSON原样归档、真实Prompt/源图/模型/费用投影、Qwen/Flux仅实际正文与缺失留空、EXIF字节、错尺寸失败零同步、已完成产物无GPU补写合同与超分本机路径回归
image-outpaint-qwen-export.test.mjs: Qwen运行25/独立26节点画布/API与2026-10-20.1真源一致、Janus原文直通且无固定前缀/拼接节点、独立同版2511/4steps FP32与工作台BF16隔离、原生上传/16对齐预处理/显式flow适配、当前AuraFlow控件和SaveImage未连接IMAGE输出、Janus原图描述及STRING正文连线、动态GetImageSize的INT零/STRING空占位、双向端口/类型/槽位/无环、遮罩采样后整图恢复无回贴及无图片凭据地址的离线交付验证
image-outpaint-qwen-service.test.mjs: Qwen 原尺寸/EXIF/五比例固定2K16px目标与真实适配字节、独立能力缓存、Janus/文本与推理缩放节点缺失前置409零GPU、无合成节点的准入/latent遮罩/重建策略与实际Prompt跨结果/归档/飞书JSON追溯、真实模型身份/错尺寸拒绝、专用客户端/OneAPI隔离及HTTP阶段，不提交GPU任务
image-outpaint-drag.test.mjs: 保留旧扩图预处理与四边求和纯函数的兼容、位移换算及非负边界测试，真实交互由image-outpaint-ui.test.mjs覆盖
image-outpaint-drag-integration.test.mjs: 保留旧固定画布的拖动几何公式、边界夹紧与预处理尺寸不变测试，真实绑定拖动保留目标比例由image-outpaint-ui.test.mjs覆盖

CLAUDE.md: 本模块地图，维护自动化测试成员清单

app-update.test.mjs: GitHub 正式 Release 与 SemVer/标准 ZIP 准入、匿名查询、HEAD 兜底不伪造说明、失败降级、超时、缓存与并发去重测试，不访问外部网络
app-update-api.test.mjs: 最新正式版回执绑定、安装政策/安装前与替换前任务空闲、非法 URL/版本/不可检查/并发、待重启/恢复失败保护与 NDJSON 成功失败合同的内存 HTTP 测试
app-installer.test.mjs: 注入 Response 的真实临时 ZIP 安装测试，覆盖官方摘要、内置 Store/Deflate 解压与 CRC32、Windows 兼容路径、Git 源码保护/持久新目录、Release 原地同路径版本更新/旧模块删除/配置数据保留/事务失败回滚与恢复失败备份/人工恢复指引/重复安装阻断、目录竞态/ZIP 路径/重定向/截断/并发合同，不访问网络或启动服务
app-update-ui.test.mjs: 底部常显版号、v1.0.00 展示及规范下载安装版本、仅新版圆点、恢复与待重启提示及弹层焦点恢复、无外链的单一下载安装/按需检查/原位失败重试、发布模板亮点提取/非模板保留/空说明隐藏、完整安装终态/错误码/互斥、两模式确认/指导与未知模式回退、待重启/恢复失败回归，不下载或安装新版
custom-select.test.mjs: 原生select共享适配回归，验证值/change/动态选项/禁用/空占位、闭合短名与菜单全名和唯一视觉入口、纯黑选中及既有勾线键盘焦点；标签转交同一菜单并保留交互子项和销毁语义
choice-controls.test.mjs: 生图页功能/超分共享控件、风格下拉，以及主工作台、批量跑图和嵌入工具共用14px刷新图标及同版本参数标题样式
generation-count.test.mjs: 单模型生成张数下拉回归测试，验证 1–4 张归一化、向上菜单以及原控件在原生工具质量字段前的挂载和切回归位
product-navigation.test.mjs: 三工作台无桌面顶栏、底部状态和更新入口及移动焦点移交、共享侧栏展开横排双入口全名/收起纵排图标、原生链接、当前页及评测页返回入口、全部功能地址和未知查询的首帧标记、先选功能再读取配置且不抢占当前功能、参数和结果接管后揭示及错误释放、桌面宽度记忆/移动抽屉防误触收起和焦点、同源 Inter 字体、当前项文字与图标焦点及全局无布局补间回归
connection-center-quota.test.mjs: 侧栏两位小数和币种、额度和查询状态分行、键盘关闭详情、连接中心完整读数、直接刷新互斥、断开响应隔离和错误重试。
raycast-accent.test.mjs: 侧栏额度和刷新入口、连接弹层共享读数和跨工作台最终颜色层的回归测试，验证冷白银灰顶栏、无阴影的纯黑白字选中态、共享银灰变量、中性浅色普通按钮、含 Beta 全宽 START 的唯一 `#f37021` 标志性盒橙关键动作/保色 RUNNING/实线边框与弱高光/小面积状态回声、pointer-down 即时反馈、减少动态/透明度与增强对比度系统偏好、三页最终加载顺序、中性焦点及同源近距阴影的含下载安装的中性弹层动作与密钥输入底色焦点
local-settings.test.mjs: .env.local 未知项保留、OneAPI Key 原子写入/覆盖/删除、格式校验与持久化状态测试
lark-setup.test.mjs: CLI 配置 JSON、字段读取必需 Scope 与中文授权能力、共享 Base 状态、非阻塞 Device Flow、二维码与授权过期测试
model-config.test.mjs: Sunburst 全景固定 2:1 与通用画幅隔离；十一个 OneAPI 模型及 Flux 目录、Seedream 5.5独立身份，Banana Pro preview 身份、1K/2K/4K 代表尺寸与 512/2:1 拒绝；GPT 画幅质量与2.6思考强度、单图数量提示、Flux 原图比例及 KS 超分、全景准入和请求白名单，无真实请求
seedream5.test.mjs: Seedream 5.0 与 5.0 Pro 的画幅、像素、源图自动匹配、全景特例和实际请求规格。
banana21-model.test.mjs: Banana 2.1 与旧模型身份共存、Main/Beta/API 全档位尺寸一致、512 旧缓存回退与单份原图、Benchmark 稳定配置和 512/2:1 前置拒绝合同测试，不调用模型或真实飞书
generation-batch.test.mjs: 不限总项数的服务端批次标识、浏览器逐模型及功能尺寸/质量适配、Seedream 5.0 Pro 全景 4K 保留、白模/空房/精模格式限制与遗留工作流档位剥离、ComfyUI 分段耗时摘要、并发度二、保序和部分失败测试，不发送真实请求
generation-jobs.test.mjs: 校验已完成精模的只读恢复范围和并发回读。日常生图付费执行前飞书同步合同阻断、任务即时入队、查询恢复、领域阶段快照透传、最多两路并发、八模型端到端批次归档、保序与部分失败测试，不调用真实生图服务；deferred 测试确保成功/失败终态前始终忙碌。图片工具份数准入、顺序与部分失败。
beta-base.test.mjs: 多角度原件、90°机位、真实指令回读及冷恢复拒绝篡改；自由生图图片集类型标记、逐图附件及OneAPI冷恢复回读；机位 GPT 6.1 Sol 单选标签和实际ID、平台风格字段、送模与结果附件回读/篡改阻断/续传与冷恢复、独立Beta三表/真实普通及扩图模型标签、无Agent清空Prompt融合、非法或不支持图片的标签零写入、草稿默认状态清空/{id}关联、真实源尺寸与8MB保护；扩图引擎/画布/工作流配置、实际Prompt/版本/尺寸/费用及源图结果附件数量/token/字节数逐字段回读，漂移不展示预览；CLI替身，不读写真实Base
beta-page-state.test.mjs: 单草稿按原任务迁移、显式恢复、多个任务独立写入及恢复过程不写中间状态；多角度配置与其他功能草稿隔离；自由生图整批提示词草稿独立保存恢复；Beta配置纯函数/草稿表单往返，旧纯词草稿剥离公共规则身份、旧original/损坏来源未选，模型样本去重/全景尺寸恢复、忽略六组合与无图持久化；扩图由专用集成测试补充；美化卡片三字段保存恢复、损坏降级与旧草稿兼容；美化混选快照去重/新卡低自然、显式空选及旧草稿迁移
beta-run-id.test.mjs: Beta跑图人工分组时间、技术 Run ID 本地日期时间主体、批内唯一序号、模型定位与非法输入拒绝纯函数测试
beta-retry.test.mjs: 手动重试仅失败项/成功项保留、free文本与空房元数据冻结、生成Attempt续号、仅同步失败零生成、重复点击幂等、旧registry冻结批次迁移/已有附件恢复优先与逐Run脱敏预警；内存模型/飞书替身；失败摘要与实际生成/同步/归档核对范围一致
beta-recovery.test.mjs: 已上传结果按冻结配置/样本/模型/测试时间与真实下载bytes/尺寸/SHA-256恢复原记录，禁止生图/重传、真实费用漂移阻断、浮点尾差容忍及归档重试上传幂等；本地真实PNG/CLI替身
beta-runner.test.mjs: 含添加人物/宠物的十六功能目录及Beta质感增强固定Prompt批跑、异步配置及普通Beta批次回归，覆盖精模异构光影配置串行准备/重复键去重及失败零入队、空房逐样本房型、当前Key Agent权限/409阻断、测试时间、无限结果、去重资产、两路并发、单Run单图、生成/同步双阶段、回读后预览、瞬时生成三次Attempt、同步失败仅重试归档及全部归档前的忙碌守卫；轻量进度快照兼容、后台补刷和相同快照跳过
beta-upscale.test.mjs: 六工作流目录/真实身份/档位、Comfy无Key准入与候选失效、按ID惰性取图及真实尺寸建档前校验、两路并发/冻结配置/仅同步失败重试合同测试，不调用GPU或飞书
beta-upscale-ui.test.mjs: 含添加人物/宠物的十六功能目录；超分多选与可用性、普通/KS/混选尺寸交集、6K全候选同档位请求、动态目录缩减/空交集阻断、缓存迁移及真实增强下拉不递归的DOM测试
beta-upscale-archive.test.mjs: 六工作流Schema与稳定标签、直入27.1固定5K/其他KS20MP经服务到Base逐字段回读，无Prompt与旧整图恢复，伪造倍率/max/上限阻断；全替身
beta-upscale-integration.test.mjs: 页面六工作流经Runner/真实generationService到归档，验证直入27.1固定5K/其他KS20MP、最终尺寸/插值标记、冻结版本与local-only隔离；无GPU或Base写入
beta-multi-angle.test.mjs: 两张样本×含Seedream 5.5的七模型真实图片、同ID去重、90°机位/模型/质量/版本准入与权限失败、提交状态不明阻止重提、归档失败保留原结果的内存测试；多角度已提交且结果不明时标为无法自动恢复
beta-scene-cast.test.mjs: 两张场景图×GPT/Banana/Seedream的逐项配对、原图画幅与共用人物宠物参考图、空槽编号、真实模型标签和回执、失权与重复组合/单项参考前置拒绝、同步失败原结果重传、提交未确认禁止自动或手动重发及终态失败续号；OneAPI/飞书替身
beta-scene-cast-archive.test.mjs: 逐Run真实模型/角色原图与空槽顺序、最终词和费用与结果附件回读、冷恢复与同尺寸附件摘要漂移阻断，CLI/OneAPI替身
beta-outpaint.test.mjs: GPT2.6双模型身份/权限与历史兼容； 六工作流真源/脱敏能力与固定2K原比例/预设/居中/三倍率合同，客户端身份冲突/非2K/四边/资产重传零入队、不可用候选及排队后失效阻断、同样本六工作流lazy读取/真实标签、建档前真实尺寸400与4000px源适配、Comfy无Prompt Agent Key、Sunburst生成/归档失败不重复收费提交；内存替身无外部调用
beta-outpaint-integration.test.mjs: 真实建档字段覆盖GPT2.6，避免仅mock绕过身份校验； GPT2.6双模型身份/权限与历史兼容； 页面样本乘六工作流经Runner与真实generationService/扩图适配器到captureBetaGenerationArchive的跨层测试，验证两Flux模型/Qwen/Sunburst单次路由、实际Prompt/版本/2K画布及独立Beta归档、生成同步6/6、普通模型/4K配置与扩图状态隔离；模型和Base全部mock
beta-panorama.test.mjs: 全景精确像素、混选默认逻辑、Banana 2 和 GPT Image 2 降档隐藏及入队和生成阻断；Sunburst 与 Seedream 5.5 全景 2K 共用尺寸与入队准入；全景Flux触发词统一最前及冻结送模词；Seedream 5.5的2:1准入；GPT2.6双模型身份/权限与历史兼容；共享设计模式判定、全景批次隔离、2:1真实尺寸与8MB保护、ID元数据入队、多光影逐样本/模型展开去重冻结、执行时原图比例校验、含Banana Pro的非2:1模型阻断、冻结Prompt归档及Seedream全景4K/R5_4内存合同测试
beta-ui.test.mjs: 整批人宠输入、模型与样本请求接线、旧进程门禁；批量跑图初始空态及隐藏配置、主动切换恢复草稿、侧栏四组任务、原页连接入口和换 Key 时保留已选提示词模型、桌面左设置、中样本、右进度及跨列底栏、窄屏三面板可切换、配置刷新资源版本、样本工具栏按栏宽换行、任务与输出复用共享分区、单列字段密度及顺序、精模渲染方式纵排与配置触控尺寸、Flux 负向提示词默认收起、桌面样本卡自适应列数及 Beta 样式版本、桌面右栏进度与窄屏进度面板、机位直出和取景框的旧服务门禁、视野默认20%、35%拖动上限与旧草稿深度迁移、取景框开关即时绘制和逐样本保存恢复、原词与机位冻结；多角度界面、机位共享、真实样本×模型请求、缺目录阻断；自由生图整批提示词可换行及仅批次提交、原样本ID与旧进程门禁；含平面图机位的十四功能名称、顺序和页面接线及Beta质感增强固定Prompt批跑、共享任务搜索/加载禁用/切换与保存接线、默认Flux/标签页恢复、样本集选择/逐张保存/完成回读、样本ID入队及free/style共用资产、无限结果和独立测试时间、模型多选摘要/搜索及配置恢复、底栏表单绑定、仅失败项RETRY、冻结批次引用/提交互斥/新批次退出、两条纵排的生成/同步进度、按任务阶段显隐监控，逐项、旧任务和请求预警采用安全文本并在轮询中保留明细链接节点；校验底栏集中的执行、恢复与飞书入口，保留clip/定位与中性保存；迁移与氛围词前置只读且基础记忆隔离，真实错误标记/恢复清除；美化新增模板真实buildItems逐模型投影/门禁与原六档隔离；实际美化样本×氛围×模型矩阵/唯一RunID与旧新逐项参数、混选Prompt准入
beta-monitor.test.mjs: 批次进度、重试提示、预警阶段与原因、错误收敛和轮询保留同一链接。
generation-feedback.test.mjs: 验证真实图像解码后直接显示、重复回执共用等待、新旧图解码隔离与加载失败和取消清理
generation-task-state.test.mjs: 当前标签页按功能保留生成任务 ID、按图片计数及 ComfyUI/API 编辑阶段消息推导生成中状态、结果与过期/原始错误纯状态测试，不访问真实浏览器存储
generation-task-request.test.mjs: 美化十五模板混选×每模板张数/模型展开、逐项覆盖共享卡片与总数文案；全景六光影×每卡张数/模型独立展开、逐卡身份标签和底图去重；日常生图前台生图及扩图飞书实时 Schema 就绪阻断与仅图片超分豁免、空白默认正向提示词、Flux2 Klein 默认选择、固定 PNG 且无格式 UI、单模型 1–4 张及超过四模型展开、美化六组合/指定版本穿透与氛围转换/全景美化分功能加载文案、后台任务参数适配与图片载荷只传一份测试，不发送真实生图请求；美化新卡逐模型身份透传/固定低自然/回原六档与跨功能隔离；校验空房图形、彩色笔画逐笔粗细与文字只随空房设计共享提交一次，恢复新旧草稿及逐图回执，并按服务版本阻止不受支持的标注
image-upscale.test.mjs: 六套SeedVR2来源/输入预处理与原字节保真，KS两套2X/4K/6K目标及非法8K/输入边界、节点max/倍率元数据、源/请求/实际尺寸、Flux嵌入兼容与时限、本机结果和OneAPI/飞书豁免；无GPU 发送给工作流的目标与回包实际尺寸分别断言。
image-upscale-noise.test.mjs: 双噪声数值/0.001步长、六工作流实际节点与元数据、非法值零调用/零入队、冻结与既有jobId幂等、缺省零及非零能力门禁；无网络或GPU
effect-render-enhancement.test.mjs: 效果图氛围转换旧编码/新展示名、环境模块与全景纯文本/开放 MAIN JSON和指定冻结版本、Seedream 全景 4K、普通 Flux 工作流、单图/原比例、脱敏响应与归档元数据内存集成测试；迁移与氛围词前置只读且基础记忆隔离，真实错误标记/恢复清除
model-multi-select.test.mjs: 无搜索复选浮层的 ARIA 和键盘；紧凑触发器的可选菜单宽度、固定向上与视口裁剪；出图模型收起短名保留版本和后缀，单选和多选验证菜单全名、检索及原键提交；共享下拉筛选、首选保序、参数来源提示、不可用说明、键盘导航、ID唯一、鼠标拖选、触屏、输入法及模态归焦
output-model-name.test.mjs: GPT、Seedream、Qwen Edit、Flux Klein 及其他模型的收起短名与版本、变体保留规则
workspace-panel.test.mjs: 大屏默认参数宽度封顶 332px、侧栏与参数独立、读写224px以上的参数宽度与旧偏好、分隔线点击与轻触保持宽度、Enter 收展与横拖判定、收起后的独立展开入口与焦点移交、刷新默认展开并恢复原宽、输入法回车与抽屉拖出防误触、静态移动参数文案、RAF/取消/键盘/预览保护及移动配置抽屉
comfyui-client.test.mjs: 已受理任务History短暂网络失败只重读/不重提GPU及POST连接失败只提交一次；楚雄默认环境与编辑器URL去query/hash、ComfyUI 健康、取消、Base64 原子提交、WebSocket 阶段、队列兜底、超时、`completed=false` OOM 即时报错、网关恢复、节点详情、唯一产物、旧图拒绝、404 恢复、输出指纹与参考图边界测试，不提交真实任务
comfyui-timing.test.mjs: 可控时钟精确分离POST/History/view headers/body/等待/空轮询与HTTP重试计数，跨时钟保留负差/缺失不伪造、仅数字脱敏/快照及并发隔离；25次404 body取消、非图片/终止错误不阻塞、原PNG/SHA与一次POST不变，纯替身零GPU
comfyui-workflow.test.mjs: Flux 9B FP8/7 steps、1K/2K、4K/6K 同图无 Prompt 攸行超分、全景复用普通 `euler` 与空 Latent 工作流、废弃全景采样字段隔离和 Prompt 注入的工作流图合同测试
flux-negative-prompt.test.mjs: Flux 普通负向默认不变、旧房独立默认及场景准入、各功能内存草稿切换恢复与说明隔离、自定义整段覆盖、实际节点/归档正文一致、仅 Flux 显示/消费、长度边界、追溯元数据与结果标记测试，不提交真实任务
image-dimensions.test.mjs: PNG/JPEG/WebP 图片头真实宽高与无效字节降级测试
image-ratio.test.mjs: 浏览器原图比例标签、缺图默认值与最近合法比例选择纯函数测试
generation-actions.test.mjs: 分析图配置拦截就地提示、切换隔离与可恢复；白模/空房生成动作状态与静态视觉合同测试，覆盖提示词复用、START/RUNNING… 中文语义与静态忙碌态、内嵌展示字体子集、版本化主题引用、精密键帽反馈、761px 起禁止外面板焦点滚动的独立配置区、不遮挡控件的底部动作栏及窄屏自然流布局；运行时保留发起键焦点并拦截重复触发
generation-comparison.test.mjs: 核验刷新保留的任务快照和按逐图同步 ID 恢复的原图与逐图设置。生成结果原图/结果图滑动对比专项测试，覆盖默认关闭、按需开启后的 50% 轻量分界、无箭头及无聚焦外圈抓手、拖动态、原生 range 键盘语义、共享双列画廊、纯结果切换、无原图降级、扩图异画幅对比隔离、带版本的入口、后台任务隔离、解码后直接显示、首页历史成功卡与任务原图、逐图实际送模词、当前与历史画廊共享卡片结构和逐图规格，以及全景当前与历史卡在回执尺寸失真时从实际图片同步更新摘要和详情，分离原图/请求/成图像素。逐张下载位于其图片容器，飞书文字、滑动对比和有可用快照时的复用图标按顺序排列。覆盖首页嵌入布局、逐图同步重试、历史卡片继续轮询、不可重试故障与缓存恢复；不提交真实生图任务。 覆盖单处标注实际快照、保留其余草稿、按任务复用以及请求档位、请求尺寸和实际像素显示。 标注对话验证引用顺序、逐项要求去重、普通消息及历史消息节点复制。 逐检查18个共享图片入口，覆盖虚报像素与格式、发送图实际变换、请求参数、未读取/失败和真实提示词来源。
feature-directory.test.mjs: 分析图只在 AI设计 分组出现，验证默认 GPT Image 2.6 Sunburst 及手选模型恢复；品牌与目录内容内距共享； 白模/精模归AI渲染，根地址首帧满宽布局与静态对话、默认折叠、底栏功能选择及手机规格共用参数面板、切换前停用原生画布、出图与 Agent 草稿隔离、独立生图任务和首页无需新对话入口，复用自由生图提交与原有尺寸和张数节点；二次编辑入口命名、光影转换归属AI渲染、桌面外面板禁止焦点滚动与隐藏下拉定位边界、生图工作台信息架构静态合同测试，覆盖AI设计/AI渲染/AI编辑/AI创作四组、二十一功能唯一入口及实验室下架/添加人物宠物归AI渲染/旧房改造与风格转换归属AI设计/图片超分与AI扩图归属AI编辑、黑色粗体分类、独立侧栏目录与11/12px字号、无可见快捷键提示的查找入口、搜索和目录当前项文字焦点、可聚焦参数分隔线及内嵌短线、桌面收起后的展开箭头、统一参数栏内距、精模分区与首页补充要求挂载、无标题带的结果与风格反推、图片上传置顶、桌面分组目录及窄屏操作行和原生配置抽屉
feature-catalog.test.mjs: 批量任务恢复选中时分组默认折叠及手动展开，静态首页对话与桌面和移动搜索共用目录，保留侧栏状态与按名称、分类、别名和 ID 匹配，覆盖全半角、大小写、多词交集、弹窗互斥、遮罩拖出防误关、输入法与重复键、窄屏方向键与确认、嵌入画布及嵌套文档快捷键和归焦
image-upscale-ui.test.mjs: 双噪声控件校验/缓存/冻结请求/运行锁定、旧进程门禁与历史实际参数摘要；超分停用时保护当前功能共享尺寸与摘要；六工作流真实控制器、KS2X/4K/6K尺寸与两条输入路径、4K/6K切换保留和8K回退/旧倍率缓存、增强select同步、前后端几何一致、冻结执行版本、候选失效原因及单份图片请求；无网络或GPU；正常说明清空，服务/节点/尺寸实际错误可见及恢复清除
empty-room-furniture.test.mjs: 空房家具跨层合同测试，覆盖线上目录推荐合法性、剥离“其他”入口、已选正向需求、未选及空条件省略、明确排除原文保留、其他家具/非法输入、浏览器请求、两条 Agent 路由、缓存隔离和飞书可读归档
empty-room-type.test.mjs: 空房房间类型前后端合同测试，验证十项受控目录、客户无默认选择、“其他”详情条件必填/空白归一化/40 字上限与非法值拒绝
launcher.test.mjs: 跨平台一键启动器的 Node 版本、端口优先级、依赖摘要、Windows npm JS 命令解析、本地 CLI PATH 和服务就绪有限轮询测试，不安装依赖、启动服务或打开浏览器
agent-model-config.test.mjs: 共享视觉 Agent 稳定 ID、户型及机位共用 GPT 6.1/6.2、图片输入能力与当前 Key 逐模型权限测试
lark-sync.test.mjs: 光影转换独立功能选项缺失409、全部可写字段类型/单选值/附件 ID 的 409 阻断、真实产物尺寸与模型目录、Banana 2.1 独立模型单选准入及与 Prompt融合 分离、风格转换平台/参考图二选一归档与功能选项409阻断、独立效果图氛围转换/美化功能、房型/家具/设计/Agent/风格、原始/最终 Prompt、模型与融合及完整天气时段工作流映射；不调用 CLI 或写入真实 Base
oneapi-client.test.mjs: 指定供应商请求及原 Key 保留、Agent输出预算与截断准入、空或截断回复保留已知请求ID/费用；GPT2.6三档complexity工具字段与默认省略、非法/非支持拒绝；OneAPI 主动取消、Prompt Agent 单/双图顺序、Responses 与 Claude Chat Completions 评审、图生图压缩/脱敏、Images edits 透明 PNG/mask 字节原样传输/真实费用/空响应/上游错误与收费 POST 不重试、Style DNA 多轮附件及费用归一化测试
oneapi-timeout.test.mjs: OneAPI 各阶段独立预算、响应体读取限时、提示词转出图重置计时、阶段/模型诊断、主动取消优先、收费 POST 不重试与终态定时器清理的虚拟时钟测试，并以本机 HTTP 延迟头/正文对照验证真实 dispatcher 与取消链路，不调用真实模型
lark-cli.test.mjs: 项目内固定版 CLI 路径优先、Windows 原生 exe 与显式路径解析、最低版本校验与旧全局 CLI 阻断测试，不调用真实飞书 API
image-artifact.test.mjs: 生成图片扩展名、data URL 解码、任务快照 WebP 预览、空响应与下载体积上限测试
image-download.test.mjs: 内嵌大图浏览器本地 Blob、远程图片同源代理、文件名一致性、MIME、字节透传、附件响应头与非法输入测试，不访问网络 模拟错误的声明类型，验证浏览器和代理扩展名按实际字节生成。
panorama-viewer.test.mjs: 从共享HTTP策略验证全景图片/blob网络准入；全景图美化专属 360° 预览边界、功能上下文传递、dialog 结构、本地 Pannellum 资产及 Light Command Center 视觉令牌接入回归测试，不加载真实图片或启动 WebGL；验证首屏无供应商资源、底部缩放／复位／全屏工具挂载与回收
benchmark-base.test.mjs: 旧配置名正规化与历史附件列ID上传兼容；Benchmark 五表环境配置、全部普通回填的实时字段存在性/可写类型/单选选项阻断、稳定编码配置映射、系统字段隔离、样本录入、三类实验筛选、快照、Prompt/Run/三维评分/费用/横评关联与附件测试，不读写真实 Base
benchmark-runner.test.mjs: 成功Run/旧名宽表/失败Run混合恢复只重跑失败项；横评计划规模、提示/出图阶段 Prompt 共享边界与飞书实验类型映射、Case/配置筛选、Provider 路由、主动取消、费用传递、逐 Run 真源进度、失败重试、横评同步与计划阶段零调用的内存集成测试 真实成品格式和宽高分列，失败保留请求质量，同一字节进入两个附件。
benchmark-experiment-config.test.mjs: 八类质量配置单变量草稿冻结、阶段推导、稳定配置 ID、双 Provider 智能分辨率与合法参数测试
benchmark-experiment-ui.test.mjs: 主区宽度驱动参数栅格，实验 ID、切因子重算规格与候选、智能分辨率短名、八类因子互斥切换、共享固定出图参数、因子上置、选择器与计数同组、重复候选标题隐藏、收窄固定参数与紧凑候选项测试
benchmark-job-ui.test.mjs: 运行中出图停止准入、停止任务真实进度/继续生成、部分失败任务的完整进度/失败数文案、出图重试准入、评分失败卡剩余数及同实验冻结参数恢复纯函数测试
benchmark-review.test.mjs: seven_evaluate_v3.1 单次 AI 评分、1–5 小数分、三维证据隔离、完整 JSON 提取/严格契约、单次契约修复/原文留存、正式评分 Run 断点筛选、输入准入、问题严重度封顶、40%/30%/30% 加权准入、飞书可读评分细则、旧协议分析隔离、可用图漏斗、模型分类分析与 P95 测试
benchmark-review-ui.test.mjs: AI 评分前端当前样本集成功结果筛选、GPT 默认评分模型、部分完成剩余数/继续动作、每 Run 最新 v3.1 评分选择、旧协议计数、三维/加权摘要及评分任务保持在评分面板的纯函数测试
benchmark-sample-ui.test.mjs: 分次文件累加去重、草稿初始化、已有空间分类保护、未分类采纳 AI 类别、五维字段边界、状态文案、上传交互优先级和单层输入焦点反馈测试
benchmark-labeling.test.mjs: 单图 AI 样本空间与五维标签 JSON 契约、人工准入隔离、独立低中高约束与可注入视觉模型调用测试，不发送真实 API 请求
benchmark-workbench-store.test.mjs: 当前 worktree 本地样本集、实验、分类元数据和评分版本原子写入及稳定 ID 更新测试
benchmark-workbench.test.mjs: Benchmark 样本集迁移/CRUD、空间与五维 Gemini 3.5 Flash 待审标注、人工准入、用户指定可用视觉模型、自动 Case ID、实验计划生成零 Base 写入、正式运行冻结配置失败持久化/停止调用、Base 成功结果实验目录、v3.1 评分写回/按 Run 断点继续/旧协议脱敏逐图评分投影、空评分批次阻断、评分传输失败批次落库、当前集/实验 ID 分析隔离与历史 Run 协议漂移拦截测试
benchmark-jobs.test.mjs: Benchmark 后台任务即时入队、主动取消、阶段、Base 落库状态、进度、成功结果与可诊断失败消息测试；取消真正结算前仍忙碌、容量清理保护 cancelling 的 deferred 测试
style-dna-reverse.test.mjs: Style DNA 反推脱敏版本目录、所选版本传递、Prompt 正文隔离、客户端覆盖防护、公开附件策略、多轮图片/PDF 与固定 JSON Schema 测试
prompt-agent.test.mjs: 可选 Agent 名称字段、无名称字段时的白模/空房/独立旧房/风格转换双模式与风格反推展示名派生、行解析、脱敏已上架版本目录、空房智能默认/融合与独立风格转换平台/参考图配置、默认最高/指定发布版本、System Prompt 与分页边界测试
refined-model-prompt.test.mjs: 精模同表三种完整纯文本/正文SHA与真实来源目录、稳定编码版本隔离，旧三模块解析/上架完整性/下架不可绕过及分页合同
refined-model-workflow.test.mjs: 精模下架版本在出图与归档前 409 阻断、已上架准入、用户要求前置与预设 Prompt 后置、空输入兼容、长度边界、单图、原图比例、批次元数据、脱敏响应与同步调度内存集成测试
refined-result-recovery.test.mjs: 精模历史归档同批原件复用、实际提示词、跨任务/模型/光影/副图拒绝、附件摘要与同步状态离线验证。
refined-prompt-version-select.test.mjs: 三模式完整名称/同表目录、纯词已上架过滤/下架回退/有效手选保持，双图只读版本不污染纯词存储；真实错误与无常驻说明合同
reference-image.test.mjs: 生图参考图超过8MB、实际格式与扩展名不符及浏览器格式转换，真实字节/尺寸/容量、上传框的单张与合计容量提示、功能草稿、替换/追加与异步取消回归
reference-attachment.test.mjs: Style DNA 图片/PDF 附件分流、无数量上限、PDF 文件签名、MIME、真实字节与容量策略回归测试
style-library.test.mjs: 飞书风格行、Style DNA 合法性、版本化唯一编码、历史版本选择、上下架状态、分页边界和前端脱敏回归测试
white-model-workflow.test.mjs: 用户JSON首字段与实际请求/归档同文、显式功能路由穿透生成输入，阻止空房默认走白模， 白模与空房智能默认/固定风格稳定 Agent 路由、空房房间类型及“其他”详情必填/白名单/Prompt 注入/缓存隔离、独立 Prompt 表、仅智能默认可用的主图+风格参考双图合同、平台融合混合输入拒绝、最终出图单图隔离、风格图缓存失效、版本化 Style DNA、独立 Provider、比例及非阻塞归档测试
empty-room-annotations.test.mjs: 空房画板标注准入、v7导引无编号、逐笔粗细和重叠像素/旧默认字节一致与归档、颜色形状位置匹配、独立文字左上锚点与边缘导引、正文和位置的生成任务透传、分组点涂与无空隙连线、同色共用要求、历史单笔/箭头、旋转合成、图序及缓存
white-model-render-mode.test.mjs: 白模/空房前端风格选择单元测试，覆盖共享可搜索单选接线、智能默认说明、平台风格扩展/版本去重、风格图触发禁选和失效选择回退；迁移与氛围词前置只读且基础记忆隔离，真实错误标记/恢复清除
runtime-cache.test.mjs: 异步 TTL 缓存命中、并发去重、过期、主动刷新和失败清理测试
sync-jobs.test.mjs: generationId 幂等入队、非阻塞执行与飞书同步状态测试；成功/失败同步完成前的 pending 更新守卫、同ID续传与并发点击合并

effect-beautification.test.mjs: OneAPI六预设/Flux触发词、尺寸步数归档及准入、独立版本脱敏与正式Beta配置刷新；精模Prompt故障隔离保留其他功能及共享卡片、其他错误不吞，全部替身无生成写入

[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
