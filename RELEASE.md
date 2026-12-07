# Canvas Lab 源码发布流程

面向维护者的源码收口流程。发布对象仍是 Windows/macOS 可运行的源码 ZIP，不把
`.codex`、测试、根 `README.md` 以外的 Markdown 文档、本机配置、依赖目录或密钥交给使用者。

## 步骤真源

- `package.json`：只定义 `release:check`、`release:pack`、`release:publish` 三个命令入口。
- `scripts/release-check.mjs`：发布准入，检查 Git/package/lock、源码契约、疑似密钥、测试与生产依赖审计。
- `scripts/release-pack.mjs`：先调用准入门，再用白名单 Git 快照完成真实 `npm ci`、启动冒烟并生成 ZIP、SHA-256 和 manifest。
- `scripts/release-publish.mjs`：打包并创建 GitHub 草稿 Release，校验全部附件，转正式后核对版本标签和主线，再回收当次临时分支与本地制品。
- `scripts/release-files.mjs`：定义进入运行包的文件白名单、版本格式和制品名称。

调用关系固定为 `release:publish → release:pack → release:check`；任一内层步骤失败，外层立即停止。

## v1.0.1 发布范围

批量跑图桌面使用设置、样本集与任务进度三栏，窄屏以页签切换。样本集支持按文件名搜索，任务设置统一单列。生成、同步与异常集中在右栏，重试和进度重读在固定底栏。共享刷新入口和橙色执行键同步调整。对外版本亮点由包元数据生成。

## v1.0.3 发布范围

从 v1.0.2 加入主工作台添加人物/宠物逐角色配置与多模型对照。修复首页合成等待区折叠和参数文字基线偏移。
平面图机位的取景控件和视图切换共用一条可换行工具栏。宽画布下与参数表头齐平，鼠标端使用紧凑角度输入。

## v1.0.2 发布范围

从 v1.0.1 加入家具宣传图。图片和 GLB 共用主工作台入口，GLB 支持跨窗口拖入、定距旋转和全区透视网格。实际送图按选定画幅输出，摄影导演方案与 2K 成片保留在任务记录中。

## v1.0.6 发布范围

主工作台和批量跑图的全景图美化统一按 2:1 目标像素显示分辨率，混选时由各模型的有效尺寸生成选项文案。Banana 2 全景仅提供 1440×720，GPT Image 2 移除实测未达到请求尺寸的最高档。Seedream 5.0 Pro 的自定义规格显示为 3040×1520。GPT Image 2.6 Sunburst 提供 1536×768、2880×1440 和 3840×1920 三个全景尺寸。主工作台全景结果分别显示请求尺寸和成片实际像素。

家具宣传图支持极简影棚、室内生活和景观户外与多个生图模型组合，每组 1–4 张，整批最多 12 张。各场景单独推理，成片按场景和模型呈现，并可复用参数。照片沿用原图视角，GLB 以单张取景图及数值透视送模。摄影导演提示词可独立刷新。场景组织和送模路径已用模拟回包核对，实际成片的视觉效果仍需按图验收。

## v1.0.7 发布范围

沿用发布前远端主线的工作台改进，纳入共享颜色令牌、按钮、下拉和参数分区。主工作台和家具宣传图共用执行按钮的状态与键盘触发处理。项目规范及交互自检随源码提交。运行 ZIP 保留根 `README.md` 作为启动说明。

## v1.0.5 发布范围

所有生图成片共用卡片和画廊。按图展开已记录的规格、任务设置和最终提示词，移除批次规格栏。保留逐图下载、飞书状态及有可用输入时的原图对比和参数复用。已同步且可核验的精模纯词任务支持只读恢复原图和参数。主工作台、独立工具、首页对话与批量跑图共用参数分区。

## v1.0.4 发布范围

主工作台和批量跑图加入可搜索的平面图机位风格模板，所选 Style DNA 与机位标注图一同进入空间推理，按图归档风格身份。成片在宽屏双列、窄屏单列，逐图支持下载和飞书记录，画廊下汇总同批共用参数。

## v1.0.00 发布范围

沿用 v0.1.34 的视觉 Agent 模型和飞书归档配置。工作台和 GitHub 发布标题显示 v1.0.00。包版本、更新接口、Git Tag 和制品路径使用 SemVer 1.0.0。

本版包含户型原图自适应画布、查找弹窗居中与结果独立滚动、品牌区留白及参数栏连续分隔线。

## v0.1.34 发布范围

户型平面布局、平面图机位及通用视觉 Agent 共用 GPT 6.2 Sol、GPT 6.2 Astra、GPT 6.1 Sol、GPT 6.1 Terra 和已通过图片输入实测的新候选。继续按当前 OneAPI Key 授权控制可选项。同步生成记录和批量跑图明细的「Prompt融合」选项。对外版本亮点由 `package.json` 的 `releaseNotes` 生成。

## v0.1.33 发布范围

本版从 `main` 发布。生图测试纳入对话框内的功能参数、可展开画布和历史记录操作，批量跑图统一任务侧栏、草稿恢复和常驻监控。平面图机位的空间推理新增 GPT 6.2 Sol 和 GPT 6.2 Astra，设计实验室 Beta 退役。保留 v0.1.32 的 Windows 安装更新与启动修复。对外版本亮点由 `package.json` 的 `releaseNotes` 生成。

## v0.1.21 发布范围

本版从最新 `main` 冻结，收录固定144px功能栏、参数配置栏独立缩放/完全收起、旧窄栏偏好迁移，Seedream 5.0 Lite完整型号与历史评测/归档兼容，以及已合入主支的ComfyUI数字分段耗时记录和失败view响应连接释放修正。既有上传、生成配置、后台任务和900px以内同DOM抽屉继续复用原链路。

Agent对话仍位于独立分支，未纳入本版主支。发布包排除本机报告软链、配置、凭据、评测原图和生成结果；运行包仍按既有白名单生成，并由发布脚本执行源码契约、测试、依赖审计、干净安装/启动冒烟及远端附件摘要校验，不新增收费生成。

## 一次发布

1. 在独立 worktree 完成修改和验收。使用当次临时发布分支时，分支名为 `codex/canvas-lab-v<version>` 或 `codex/canvas-lab-agent-v<version>`。
2. 更新版本号，并核对 `package.json` 的 `releaseNotes` 只描述本次版本，再提交全部改动：

   ```bash
   npm version patch --no-git-tag-version
   git add -A
   git diff --cached --check
   git diff --cached --stat
   git commit -m "Release v$(node -p \"require('./package.json').version\")"
   ```

3. 将发布提交合入远端 `main`，然后从干净的发布工作树运行：

   ```bash
   npm run release:publish
   ```

该命令要求本机已安装并登录 GitHub CLI。它会先完整执行 `release:pack`，再创建草稿
GitHub Release，逐项核对目标提交、附件名称、大小与 SHA-256；全部通过后才转为正式
Release。脚本再次核对正式 Release 和全部附件，确认 `origin` 的版本标签指向发布提交，
且该提交已进入远端 `main` 后，再回收当前版本的临时发布分支。远端分支必须仍指向发布提交，
删除时同时检查其提交未变化。本地工作树切换到同一提交的 detached HEAD，保留目录和已有文件。
从 `main`、普通功能分支或 detached HEAD 发布时跳过分支清理。

收尾完成后删除 `dist/` 中本次生成的三个制品。上传或校验失败时保留这些文件。
正式发布已核验但临时分支清理未完成时，命令会分别报告两个状态并保留本地制品。
排除阻塞原因后，从原发布工作树运行以下命令，重核正式版本及三个制品并继续清理。
工作树已经分离时，脚本会查找唯一指向该提交的当次临时分支：

```bash
npm run release:publish -- --cleanup-branch
```

产物写入被 Git 忽略的 `dist/`：

- `canvas-lab-v<version>.zip`：交给使用者或上传 GitHub Release。
- `canvas-lab-v<version>.sha256`：ZIP 完整性校验。
- `canvas-lab-v<version>.manifest.json`：版本、Git 提交、Node 边界及文件清单。

同一提交与版本在同一 Git/Node 工具链下重复执行会生成相同 ZIP 和 SHA-256；工作区
存在任何未提交文件时会直接拒绝发布，避免打包内容与 Git 证据不一致。

只需生成本地制品、不上传时，仍可执行：

```bash
npm run release:pack
```

## 自动准入

`npm run release:pack` 会先完整执行 `npm run release:check` 的全部门槛：

- package 与 lock 名称/版本一致，版本符合 SemVer，Node.js 为 24+。
- Git 工作区干净，`git diff --check` 通过。
- 业务源码单文件不超过 800 行，JS/MJS 具备 L3 契约；检查失败时一次列出全部超限文件和契约缺失，不再逐个修复后才发现下一项。
- 发布白名单中不存在疑似私钥或常见 Token。
- `npm ci --dry-run`、自动化测试和生产依赖审计通过。
- 在临时发布快照中真实执行 `npm ci`，启动服务并读取首页及 `/api/catalog`。

生产依赖审计和快照安装会对短暂网络失败做有限重试；连续失败仍阻断发布，不会以
“离线跳过”伪造通过状态。

只想检查、不生成产物时执行：

```bash
npm run release:check
```

## 白名单边界

发布包只包含：

- `.env.example`、`.gitignore`、`README.md`、`package.json`、`package-lock.json`、`launcher.mjs`、`server.mjs`
- `start-macos.command`、`start-windows.cmd`
- `public/` 和 `src/` 下的运行文件

Markdown 仅保留项目根的 `README.md`，其余 `.md` 文件按任意目录和扩展名大小写排除。Git 仓库保留设计系统、交互自检和其他源文档。字体许可证等运行资源继续按白名单分发。
`.codex/`、`test/`、`scripts/`、`.env.local`、日志、缓存、生成结果、`node_modules/` 和 `.git/` 均不会进入 ZIP。若未来新增运行时根目录或根文件，必须先更新
`scripts/release-files.mjs` 的白名单，发布检查会继续以最小暴露为默认。

## 校验与发布

macOS 校验：

```bash
cd dist
shasum -a 256 -c canvas-lab-v<version>.sha256
```

Windows PowerShell 可运行 `Get-FileHash <zip> -Algorithm SHA256`，并与 `.sha256`
文件首列比较。GitHub Release 的 Tag 应与 `package.json` 一致，例如 `v0.1.1`；
`release:publish` 会自动上传 ZIP、SHA-256 和 manifest 三个文件。已存在 Release 或远端
Tag 的版本禁止覆盖，必须先提升 `package.json` 版本；GitHub 自动 Source ZIP 不作为
运营发布物。

[PROTOCOL]: 变更时更新此文档，然后检查 CLAUDE.md
