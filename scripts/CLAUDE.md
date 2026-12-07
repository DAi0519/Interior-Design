# scripts/
> L2 | 父级: ../CLAUDE.md

成员清单
panorama-seam-batch.mjs: 三方整图全景优化、全图循环平移半幅、GPT 2.6中央透明遮罩修缝、原生回包直接逆移；支持修缝提示词文件、原件和回执复用、完整全景下载与罩外差异审计
panorama-seam-mask.mjs: 原尺寸半幅循环平移、中央全高透明窄条及历史对照用罩内合成
panorama-seam-detect.mjs: 只读接缝亮差、色度、邻域梯度及跳差统计；不参与调色或变形
panorama-seam-batch.test.mjs: 整图平移与逆移、透明窄罩、原生回包透明度与罩外差异、批次恢复及更换修缝提示词复用首段
export-ks-5k6k.mjs: 从KS直入27.1真源导出独立4096/4096及5120/6144两档MaaS画布/API，已有节点schema/控件端口与逐字段回投，后端唯一input_img，不提交GPU
multi-angle-preview.mjs: 本机4175摄影机球试跑服务（静态复用主工作台camera-sphere交互与camera-sphere-scene绘制），复用ComfyUI客户端/异步任务/图片校验，20MB上传/30MB请求及大图压到长边2K直接推理、可固定种子的单张提交、请求幂等、原件/压缩输入/产物留存与原图对比

CLAUDE.md: 本模块地图，维护源码发布工具成员清单
export-qwen-outpaint.mjs: Qwen 扩图执行图的独立 ComfyUI 画布/API 导出器，复用2026-10-20.1运行25/独立26节点真源，Janus原文直连SaveText/positive且question不变，不含固定前缀/Scene continuation或StringConcatenate，保留同尺度推理/同步mask/整图恢复且不回贴原图，独立图替换原生上传/16对齐预处理与同版FP32 LoRA，并显式flow及SaveImage原生输出，支持GetImageSize与INT/STRING控件转链接端口，不携密钥或图片
release-files.mjs: 发布白名单纯规则，Markdown 仅保留根 README.md，维护运行文件准入、SemVer 校验和确定性产物命名
release-files.test.mjs: 发布白名单、根 README.md 例外、嵌套及大小写 Markdown 排除、必需文件和稳定命名的无副作用单元测试
release-check.mjs: 第三方编辑引擎仅固定路径/SHA行数豁免； 发布准入门，验证干净提交、macOS 启动权限、package/lock、疑似密钥与测试，且一次汇总全部 800 行上限/L3 契约问题并带有限重试地审计生产依赖
release-check.test.mjs: 固定引擎豁免与篡改/其他路径阻断； 发布准入与有限重试测试，覆盖全部超限文件聚合、macOS 启动权限、瞬时失败恢复和连续失败阻断
release-pack.mjs: 发布编排器，以 Git archive 生成源码快照，在临时目录带有限重试地执行真实 npm ci/启动冒烟后输出 ZIP、SHA-256 与清单
release-publish.mjs: GitHub 发布编排器，拒绝重复版本，生成 Release 文案，核对草稿与正式版的提交、状态、附件大小和 SHA-256，再按远端标签、主线和分支提交回收当次临时分支，支持独立重试收尾
release-publish.test.mjs: 验证版本占用、文案和 Release 附件一致性，在本地 Git 仓库覆盖已合入分支回收、错误标签、工作树占用、引用竞态和续做

[PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
