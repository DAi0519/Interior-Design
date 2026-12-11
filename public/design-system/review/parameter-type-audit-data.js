/**
 * [INPUT]: 依赖从当前工作台各功能实际参数面板读取的浏览器样式
 * [OUTPUT]: 提供按功能检索的桌面与触屏排版证据和样本说明
 * [POS]: review 的参数栏排版验收数据，按工作台功能目录组织
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export const parameterTypeAudit = {
  "housePlanLayout": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 户型原图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":6},
          {"role":"控件值","text":"补充需求","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
          {"role":"下拉值","text":"读取中…","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"字段标签","text":"添加或拖入户型原图 ／ 模型","size":"12px","lineHeight":"18px","weight":"500","count":4},
          {"role":"占位文字","text":"例如：增加书房、去客厅化，或主卧增加收纳。 留空则按普通家庭需求布置。","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP · 单张 8MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":4},
          {"role":"行内错误","text":"当前服务尚未加载带标注图的户型平面布局，请更新服务并刷新工作台","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"户型原图 必填 · 1张 ／ 出图参数","size":"13px","lineHeight":"17.875px","weight":"600","count":5},
          {"role":"控件值","text":"补充需求","size":"16px","lineHeight":"24px","weight":"400","count":1},
          {"role":"下拉值","text":"户型平面布局 ／ 读取中…","size":"12px","lineHeight":"18px","weight":"400","count":3},
          {"role":"字段标签","text":"添加或拖入户型原图 ／ 模型","size":"12px","lineHeight":"18px","weight":"500","count":4},
          {"role":"占位文字","text":"例如：增加书房、去客厅化，或主卧增加收纳。 留空则按普通家庭需求布置。","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP · 单张 8MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":4},
          {"role":"行内错误","text":"当前服务尚未加载带标注图的户型平面布局，请更新服务并刷新工作台","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
    },
  },
  "analysisDiagram": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 分析底图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":4},
          {"role":"下拉值","text":"2.6 Sunburst ／ 4:3","size":"12px","lineHeight":"18px","weight":"400","count":5},
          {"role":"字段标签","text":"添加或拖入分析底图 ／ 模型 12 个模型可选","size":"12px","lineHeight":"18px","weight":"500","count":6},
          {"role":"占位文字","text":"选择分析图模板","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":4},
          {"role":"行内错误","text":"分析图模板目录读取结果无效，请刷新后重试","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"分析底图 必填 · 1张 ／ 分析图模板","size":"13px","lineHeight":"17.875px","weight":"600","count":3},
          {"role":"下拉值","text":"分析图 ／ GPT 2.6 Sunburst","size":"12px","lineHeight":"18px","weight":"400","count":6},
          {"role":"字段标签","text":"添加或拖入分析底图 ／ 模型 12 个模型可选","size":"12px","lineHeight":"18px","weight":"500","count":6},
          {"role":"占位文字","text":"选择分析图模板","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":4},
          {"role":"行内错误","text":"分析图模板目录读取结果无效，请刷新后重试","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
    },
  },
  "emptyRoom": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 空房图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":9},
          {"role":"控件值","text":"客厅 ／ 厨房","size":"13px","lineHeight":"19.5px","weight":"400","count":12},
          {"role":"下拉值","text":"Flux2 Klein ／ 跟随原图","size":"12px","lineHeight":"18px","weight":"400","count":6},
          {"role":"字段标签","text":"添加或拖入空房图 ／ 添加或拖入风格参考图","size":"12px","lineHeight":"18px","weight":"500","count":8},
          {"role":"占位文字","text":"请选择风格 ／ 例如：保留宽走道、需要双人办公、喜欢深色木材。","size":"12px","lineHeight":"18px","weight":"400","count":3},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":11},
          {"role":"短提示","text":"必填","size":"11px","lineHeight":"16.5px","weight":"500","count":1},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"空房图 必填 · 1张 ／ 风格参考图 可选 · 最多1张","size":"13px","lineHeight":"17.875px","weight":"600","count":8},
          {"role":"控件值","text":"客厅 ／ 厨房","size":"13px","lineHeight":"19.5px","weight":"400","count":10},
          {"role":"控件值","text":"空房补充要求 ／ Flux2 Klein 自定义负向提示词","size":"16px","lineHeight":"24px","weight":"400","count":2},
          {"role":"下拉值","text":"空房设计 ／ Flux2 Klein","size":"12px","lineHeight":"18px","weight":"400","count":7},
          {"role":"字段标签","text":"添加或拖入空房图 ／ 添加或拖入风格参考图","size":"12px","lineHeight":"18px","weight":"500","count":8},
          {"role":"占位文字","text":"请选择风格 ／ 例如：保留宽走道、需要双人办公、喜欢深色木材。","size":"12px","lineHeight":"18px","weight":"400","count":3},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":11},
          {"role":"短提示","text":"必填","size":"11px","lineHeight":"16.5px","weight":"500","count":1},
        ],
      },
    },
  },
  "roomRenovation": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 旧房照片 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":9},
          {"role":"控件值","text":"客厅 ／ 厨房","size":"13px","lineHeight":"19.5px","weight":"400","count":12},
          {"role":"下拉值","text":"智能默认 ／ Flux2 Klein","size":"12px","lineHeight":"18px","weight":"400","count":6},
          {"role":"字段标签","text":"添加或拖入旧房照片 ／ 添加或拖入风格参考图","size":"12px","lineHeight":"18px","weight":"500","count":7},
          {"role":"占位文字","text":"例如：保留宽走道、需要双人办公、喜欢深色木材。 ／ 留空使用系统默认；填写后整段覆盖默认负向提示词…","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":10},
          {"role":"短提示","text":"必填","size":"11px","lineHeight":"16.5px","weight":"500","count":1},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"旧房照片 必填 · 1张 ／ 风格参考图 可选 · 最多1张","size":"13px","lineHeight":"17.875px","weight":"600","count":8},
          {"role":"控件值","text":"客厅 ／ 厨房","size":"13px","lineHeight":"19.5px","weight":"400","count":10},
          {"role":"控件值","text":"旧房改造补充要求 ／ Flux2 Klein 自定义负向提示词","size":"16px","lineHeight":"24px","weight":"400","count":2},
          {"role":"下拉值","text":"旧房改造 ／ 智能默认","size":"12px","lineHeight":"18px","weight":"400","count":7},
          {"role":"字段标签","text":"添加或拖入旧房照片 ／ 添加或拖入风格参考图","size":"12px","lineHeight":"18px","weight":"500","count":7},
          {"role":"占位文字","text":"例如：保留宽走道、需要双人办公、喜欢深色木材。 ／ 留空使用系统默认；填写后整段覆盖默认负向提示词…","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":10},
          {"role":"短提示","text":"必填","size":"11px","lineHeight":"16.5px","weight":"500","count":1},
        ],
      },
    },
  },
  "styleTransfer": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 待转换空间图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":8},
          {"role":"控件值","text":"风格转换补充要求 ／ Flux2 Klein 自定义负向提示词","size":"13px","lineHeight":"19.5px","weight":"400","count":2},
          {"role":"下拉值","text":"Flux2 Klein ／ 跟随原图","size":"12px","lineHeight":"18px","weight":"400","count":6},
          {"role":"字段标签","text":"添加或拖入待转换空间图 ／ 添加或拖入风格参考图","size":"12px","lineHeight":"18px","weight":"500","count":8},
          {"role":"占位文字","text":"请选择风格 ／ 例如：保留沙发与家具布局，使用深色木材和暖色灯光。","size":"12px","lineHeight":"18px","weight":"400","count":3},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":11},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"待转换空间图 必填 · 1张 ／ 风格参考图 可选 · 最多1张","size":"13px","lineHeight":"17.875px","weight":"600","count":7},
          {"role":"控件值","text":"风格转换补充要求 ／ Flux2 Klein 自定义负向提示词","size":"16px","lineHeight":"24px","weight":"400","count":2},
          {"role":"下拉值","text":"风格转换 ／ Flux2 Klein","size":"12px","lineHeight":"18px","weight":"400","count":7},
          {"role":"字段标签","text":"添加或拖入待转换空间图 ／ 添加或拖入风格参考图","size":"12px","lineHeight":"18px","weight":"500","count":8},
          {"role":"占位文字","text":"请选择风格 ／ 例如：保留沙发与家具布局，使用深色木材和暖色灯光。","size":"12px","lineHeight":"18px","weight":"400","count":3},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":11},
        ],
      },
    },
  },
  "aiRenderStudio": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 模型图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":7},
          {"role":"控件值","text":"渲染补充要求","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
          {"role":"下拉值","text":"原光影 ／ 写实摄影","size":"12px","lineHeight":"18px","weight":"400","count":4},
          {"role":"字段标签","text":"添加或拖入模型图 ／ 模型","size":"12px","lineHeight":"18px","weight":"500","count":4},
          {"role":"占位文字","text":"描述需要保留或调整的画面要求","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP · 单张 8MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":5},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"模型图 必填 · 1张 ／ 光影选择","size":"13px","lineHeight":"17.875px","weight":"600","count":6},
          {"role":"控件值","text":"渲染补充要求","size":"16px","lineHeight":"24px","weight":"400","count":1},
          {"role":"下拉值","text":"AI渲染台 ／ 原光影","size":"12px","lineHeight":"18px","weight":"400","count":5},
          {"role":"字段标签","text":"添加或拖入模型图 ／ 模型","size":"12px","lineHeight":"18px","weight":"500","count":4},
          {"role":"占位文字","text":"描述需要保留或调整的画面要求","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP · 单张 8MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":5},
        ],
      },
    },
  },
  "furnitureShowcase": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 家具素材 必填 · 1件","size":"13px","lineHeight":"17.875px","weight":"600","count":6},
          {"role":"控件值","text":"补充要求","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
          {"role":"下拉值","text":"极简影棚 ／ 1:1（不可用）","size":"12px","lineHeight":"18px","weight":"400","count":4},
          {"role":"字段标签","text":"添加或拖入家具素材 ／ 场景模板","size":"12px","lineHeight":"18px","weight":"500","count":9},
          {"role":"占位文字","text":"选择出图模型 ／ 如暖日光，保留藤编细节","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"普通提示","text":"PNG / JPEG / WebP ≤ 20 MiB · GLB ≤ 32 MiB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1件 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":3},
          {"role":"行内错误","text":"当前模型不支持此画幅，请调整画幅或模型。","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"家具素材 必填 · 1件 ／ 场景设置","size":"13px","lineHeight":"17.875px","weight":"600","count":5},
          {"role":"控件值","text":"补充要求","size":"16px","lineHeight":"24px","weight":"400","count":1},
          {"role":"下拉值","text":"家具宣传图 ／ 极简影棚","size":"12px","lineHeight":"18px","weight":"400","count":5},
          {"role":"字段标签","text":"添加或拖入家具素材 ／ 场景模板","size":"12px","lineHeight":"18px","weight":"500","count":9},
          {"role":"占位文字","text":"选择出图模型 ／ 如暖日光，保留藤编细节","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"普通提示","text":"PNG / JPEG / WebP ≤ 20 MiB · GLB ≤ 32 MiB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1件 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":3},
          {"role":"行内错误","text":"当前模型不支持此画幅，请调整画幅或模型。","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
    },
  },
  "floorPlanCamera": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 平面图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":5},
          {"role":"控件值","text":"空间与风格","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
          {"role":"下拉值","text":"空间推理 ／ 读取中…","size":"12px","lineHeight":"18px","weight":"400","count":5},
          {"role":"字段标签","text":"添加或拖入平面图 ／ 生成模式 空间推理","size":"12px","lineHeight":"18px","weight":"500","count":14},
          {"role":"字段标签","text":"刷新配置","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"占位文字","text":"选择出图模型 ／ 例如：客餐厅，温润原木与浅色石材，自然日光，建筑杂志摄影质感。","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"普通提示","text":"PNG / JPEG / WebP · 单张 8MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"可多选 ／ 每个模型","size":"12px","lineHeight":"18px","weight":"500","count":2},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":3},
          {"role":"行内错误","text":"Cannot read properties of undefined (reading 'filter')","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"平面图 必填 · 1张 ／ 生成设置","size":"13px","lineHeight":"17.875px","weight":"600","count":4},
          {"role":"控件值","text":"空间与风格","size":"16px","lineHeight":"24px","weight":"400","count":1},
          {"role":"下拉值","text":"平面图机位渲染 ／ 空间推理","size":"12px","lineHeight":"18px","weight":"400","count":6},
          {"role":"字段标签","text":"添加或拖入平面图 ／ 生成模式 空间推理","size":"12px","lineHeight":"18px","weight":"500","count":14},
          {"role":"字段标签","text":"刷新配置","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"占位文字","text":"选择出图模型 ／ 例如：客餐厅，温润原木与浅色石材，自然日光，建筑杂志摄影质感。","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"普通提示","text":"PNG / JPEG / WebP · 单张 8MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"可多选 ／ 每个模型","size":"12px","lineHeight":"18px","weight":"500","count":2},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":3},
          {"role":"行内错误","text":"Cannot read properties of undefined (reading 'filter')","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
    },
  },
  "whiteModel": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 白模图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":9},
          {"role":"控件值","text":"图像提示词 ／ Flux2 Klein 自定义负向提示词","size":"13px","lineHeight":"19.5px","weight":"400","count":2},
          {"role":"下拉值","text":"智能默认 ／ 自动","size":"12px","lineHeight":"18px","weight":"400","count":7},
          {"role":"字段标签","text":"添加或拖入白模图 ／ 添加或拖入风格参考图","size":"12px","lineHeight":"18px","weight":"500","count":7},
          {"role":"占位文字","text":"例如：浅色木材、暖色灯光，保留原有空间布局。 ／ 留空使用系统默认；填写后整段覆盖默认负向提示词…","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":11},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"白模图 必填 · 1张 ／ 风格参考图 可选 · 最多1张","size":"13px","lineHeight":"17.875px","weight":"600","count":8},
          {"role":"控件值","text":"图像提示词 ／ Flux2 Klein 自定义负向提示词","size":"16px","lineHeight":"24px","weight":"400","count":2},
          {"role":"下拉值","text":"白模渲染 ／ 智能默认","size":"12px","lineHeight":"18px","weight":"400","count":8},
          {"role":"字段标签","text":"添加或拖入白模图 ／ 添加或拖入风格参考图","size":"12px","lineHeight":"18px","weight":"500","count":7},
          {"role":"占位文字","text":"例如：浅色木材、暖色灯光，保留原有空间布局。 ／ 留空使用系统默认；填写后整段覆盖默认负向提示词…","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":11},
        ],
      },
    },
  },
  "refinedModel": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 精模图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":7},
          {"role":"控件值","text":"精模自定义要求","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
          {"role":"下拉值","text":"选择光影模板 ／ Banana 2.1","size":"12px","lineHeight":"18px","weight":"400","count":5},
          {"role":"字段标签","text":"添加或拖入精模图 ／ 添加或拖入光影参考图","size":"12px","lineHeight":"18px","weight":"500","count":6},
          {"role":"占位文字","text":"请选择 ／ 例如：减弱窗边高光，让室内更柔和…","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":9},
          {"role":"行内错误","text":"飞书中暂无可用的精模 Prompt。","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"精模图 必填 · 1张 ／ 光影参考图 可选 · 最多1张","size":"13px","lineHeight":"17.875px","weight":"600","count":6},
          {"role":"控件值","text":"精模自定义要求","size":"16px","lineHeight":"24px","weight":"400","count":1},
          {"role":"下拉值","text":"精模渲染 ／ 选择光影模板","size":"12px","lineHeight":"18px","weight":"400","count":6},
          {"role":"字段标签","text":"添加或拖入精模图 ／ 添加或拖入光影参考图","size":"12px","lineHeight":"18px","weight":"500","count":6},
          {"role":"占位文字","text":"请选择 ／ 例如：减弱窗边高光，让室内更柔和…","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":9},
          {"role":"行内错误","text":"飞书中暂无可用的精模 Prompt。","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
    },
  },
  "effectBeautification": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 待美化效果图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":5},
          {"role":"控件值","text":"Flux2 Klein 自定义负向提示词","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
          {"role":"下拉值","text":"低强度自然调 ／ Flux2 Klein","size":"12px","lineHeight":"18px","weight":"400","count":5},
          {"role":"字段标签","text":"添加或拖入待美化效果图 ／ 模型 12 个模型可选","size":"12px","lineHeight":"18px","weight":"500","count":5},
          {"role":"字段标签","text":"全选 ／ 清空","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"占位文字","text":"留空使用系统默认；填写后整段覆盖默认负向提示词…","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":6},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"待美化效果图 必填 · 1张 ／ 光影模板","size":"13px","lineHeight":"17.875px","weight":"600","count":4},
          {"role":"控件值","text":"Flux2 Klein 自定义负向提示词","size":"16px","lineHeight":"24px","weight":"400","count":1},
          {"role":"下拉值","text":"效果图美化 ／ 低强度自然调","size":"12px","lineHeight":"18px","weight":"400","count":6},
          {"role":"字段标签","text":"添加或拖入待美化效果图 ／ 模型 12 个模型可选","size":"12px","lineHeight":"18px","weight":"500","count":5},
          {"role":"字段标签","text":"全选 ／ 清空","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"占位文字","text":"留空使用系统默认；填写后整段覆盖默认负向提示词…","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":6},
        ],
      },
    },
  },
  "effectEnhancement": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 待转换效果图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":5},
          {"role":"控件值","text":"Flux2 Klein 自定义负向提示词","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
          {"role":"下拉值","text":"Flux2 Klein ／ 跟随原图","size":"12px","lineHeight":"18px","weight":"400","count":6},
          {"role":"字段标签","text":"添加或拖入待转换效果图 ／ 模型 12 个模型可选","size":"12px","lineHeight":"18px","weight":"500","count":7},
          {"role":"占位文字","text":"留空使用系统默认；填写后整段覆盖默认负向提示词…","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":7},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"待转换效果图 必填 · 1张 ／ Flux 负向提示词 可选","size":"13px","lineHeight":"17.875px","weight":"600","count":4},
          {"role":"控件值","text":"Flux2 Klein 自定义负向提示词","size":"16px","lineHeight":"24px","weight":"400","count":1},
          {"role":"下拉值","text":"效果图氛围转换 ／ Flux2 Klein","size":"12px","lineHeight":"18px","weight":"400","count":7},
          {"role":"字段标签","text":"添加或拖入待转换效果图 ／ 模型 12 个模型可选","size":"12px","lineHeight":"18px","weight":"500","count":7},
          {"role":"占位文字","text":"留空使用系统默认；填写后整段覆盖默认负向提示词…","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":7},
        ],
      },
    },
  },
  "panoramaEnhancement": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 待美化全景图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":5},
          {"role":"控件值","text":"全景光影要求","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
          {"role":"下拉值","text":"保留原光影 ／ Flux2 Klein","size":"12px","lineHeight":"18px","weight":"400","count":5},
          {"role":"字段标签","text":"添加或拖入待美化全景图 ／ 模型 12 个模型可选","size":"12px","lineHeight":"18px","weight":"500","count":5},
          {"role":"占位文字","text":"比如傍晚暖光，减弱窗外日光","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":6},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"待美化全景图 必填 · 1张 ／ 光影选择 可选","size":"13px","lineHeight":"17.875px","weight":"600","count":4},
          {"role":"控件值","text":"全景光影要求","size":"16px","lineHeight":"24px","weight":"400","count":1},
          {"role":"下拉值","text":"全景图美化 ／ 保留原光影","size":"12px","lineHeight":"18px","weight":"400","count":6},
          {"role":"字段标签","text":"添加或拖入待美化全景图 ／ 模型 12 个模型可选","size":"12px","lineHeight":"18px","weight":"500","count":5},
          {"role":"占位文字","text":"比如傍晚暖光，减弱窗外日光","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":6},
        ],
      },
    },
  },
  "textureEnhancement": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 待增强效果图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":4},
          {"role":"下拉值","text":"Flux2 Klein ／ 跟随原图","size":"12px","lineHeight":"18px","weight":"400","count":4},
          {"role":"字段标签","text":"添加或拖入待增强效果图 ／ 模型 12 个模型可选","size":"12px","lineHeight":"18px","weight":"500","count":5},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":4},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"待增强效果图 必填 · 1张 ／ 固定提示词","size":"13px","lineHeight":"17.875px","weight":"600","count":3},
          {"role":"下拉值","text":"质感增强 ／ Flux2 Klein","size":"12px","lineHeight":"18px","weight":"400","count":5},
          {"role":"字段标签","text":"添加或拖入待增强效果图 ／ 模型 12 个模型可选","size":"12px","lineHeight":"18px","weight":"500","count":5},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":4},
        ],
      },
    },
  },
  "lightingTransfer": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 待转换效果图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":6},
          {"role":"控件值","text":"光影转换补充要求","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
          {"role":"下拉值","text":"选择光影模板 ／ Flux2 Klein","size":"12px","lineHeight":"18px","weight":"400","count":5},
          {"role":"字段标签","text":"添加或拖入待转换效果图 ／ 模型 12 个模型可选","size":"12px","lineHeight":"18px","weight":"500","count":5},
          {"role":"占位文字","text":"例如：保留暖光氛围，适当提亮暗部…","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":7},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"待转换效果图 必填 · 1张 ／ 光影选择","size":"13px","lineHeight":"17.875px","weight":"600","count":5},
          {"role":"控件值","text":"光影转换补充要求","size":"16px","lineHeight":"24px","weight":"400","count":1},
          {"role":"下拉值","text":"光影转换 ／ 选择光影模板","size":"12px","lineHeight":"18px","weight":"400","count":6},
          {"role":"字段标签","text":"添加或拖入待转换效果图 ／ 模型 12 个模型可选","size":"12px","lineHeight":"18px","weight":"500","count":5},
          {"role":"占位文字","text":"例如：保留暖光氛围，适当提亮暗部…","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":7},
        ],
      },
    },
  },
  "sceneCast": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 场景图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":7},
          {"role":"控件值","text":"补充要求","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
          {"role":"下拉值","text":"1 ／ 自动","size":"12px","lineHeight":"18px","weight":"400","count":6},
          {"role":"字段标签","text":"添加场景图 ／ 添加参考图","size":"12px","lineHeight":"18px","weight":"500","count":9},
          {"role":"字段标签","text":"人数 ／ 添加宠物","size":"12px","lineHeight":"18px","weight":"400","count":4},
          {"role":"占位文字","text":"例如：人物坐在沙发上看书，宠物趴在脚边","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP · 单张 8MB","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":4},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"场景图 必填 · 1张 ／ 人物与宠物","size":"13px","lineHeight":"17.875px","weight":"600","count":6},
          {"role":"控件值","text":"补充要求","size":"16px","lineHeight":"24px","weight":"400","count":1},
          {"role":"下拉值","text":"添加人物/宠物 ／ 1","size":"12px","lineHeight":"18px","weight":"400","count":7},
          {"role":"字段标签","text":"添加场景图 ／ 添加参考图","size":"12px","lineHeight":"18px","weight":"500","count":9},
          {"role":"字段标签","text":"人数 ／ 添加宠物","size":"12px","lineHeight":"18px","weight":"400","count":4},
          {"role":"占位文字","text":"例如：人物坐在沙发上看书，宠物趴在脚边","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP · 单张 8MB","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":4},
        ],
      },
    },
  },
  "imageUpscale": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 待超分图片 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":3},
          {"role":"控件值","text":"攸行 3B ✓","size":"13px","lineHeight":"19.5px","weight":"600","count":1},
          {"role":"控件值","text":"7B · 1MP + ／ 7B · 0.75MP +","size":"13px","lineHeight":"19.5px","weight":"500","count":5},
          {"role":"控件值","text":"0","size":"13px","lineHeight":"19.5px","weight":"400","count":2},
          {"role":"下拉值","text":"4K · 长边 4096px ／ 1 张","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"字段标签","text":"添加或拖入待超分图片 ／ 超分工作流","size":"12px","lineHeight":"18px","weight":"500","count":8},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":3},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"待超分图片 必填 · 1张 ／ 出图参数","size":"13px","lineHeight":"17.875px","weight":"600","count":2},
          {"role":"控件值","text":"攸行 3B ✓","size":"13px","lineHeight":"19.5px","weight":"600","count":1},
          {"role":"控件值","text":"7B · 1MP + ／ 7B · 0.75MP +","size":"13px","lineHeight":"19.5px","weight":"500","count":5},
          {"role":"控件值","text":"0","size":"16px","lineHeight":"24px","weight":"400","count":2},
          {"role":"下拉值","text":"图片超分 ／ 4K · 长边 4096px","size":"12px","lineHeight":"18px","weight":"400","count":3},
          {"role":"字段标签","text":"添加或拖入待超分图片 ／ 超分工作流","size":"12px","lineHeight":"18px","weight":"500","count":8},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":3},
        ],
      },
    },
  },
  "imageOutpaint": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 待扩图图片 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":3},
          {"role":"控件值","text":"ComfyUI · Flux Fill ／ 原比例","size":"13px","lineHeight":"19.5px","weight":"600","count":2},
          {"role":"控件值","text":"Qwen Image Edit 2511 ／ GPT Image 2.5 Sunburst","size":"13px","lineHeight":"19.5px","weight":"400","count":9},
          {"role":"下拉值","text":"Flux Fill OneReward（FP8）（不可用） ／ 1 张","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"字段标签","text":"添加或拖入待扩图图片 ／ 模型","size":"12px","lineHeight":"18px","weight":"500","count":5},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":3},
          {"role":"行内错误","text":"扩图客户端尚未配置","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"待扩图图片 必填 · 1张 ／ 出图参数","size":"13px","lineHeight":"17.875px","weight":"600","count":2},
          {"role":"控件值","text":"ComfyUI · Flux Fill ／ 原比例","size":"13px","lineHeight":"19.5px","weight":"600","count":2},
          {"role":"控件值","text":"Qwen Image Edit 2511 ／ GPT Image 2.5 Sunburst","size":"13px","lineHeight":"19.5px","weight":"400","count":9},
          {"role":"下拉值","text":"AI扩图 ／ Flux Fill OneReward（FP8）（不可用）","size":"12px","lineHeight":"18px","weight":"400","count":3},
          {"role":"字段标签","text":"添加或拖入待扩图图片 ／ 模型","size":"12px","lineHeight":"18px","weight":"500","count":5},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":3},
          {"role":"行内错误","text":"扩图客户端尚未配置","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
    },
  },
  "imageMultiAngle": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 多角度原图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":4},
          {"role":"控件值","text":"Qwen ／ Banana 2.1","size":"13px","lineHeight":"19.5px","weight":"400","count":19},
          {"role":"控件值","text":"0°","size":"13px","lineHeight":"19.5px","weight":"500","count":1},
          {"role":"下拉值","text":"1 张","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"字段标签","text":"添加或拖入多角度原图 ／ 模型","size":"12px","lineHeight":"18px","weight":"500","count":3},
          {"role":"字段标签","text":"水平旋转 ／ 俯仰角度","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":2},
          {"role":"行内错误","text":"多角度工作流不可用，请检查MaaS连接及模型配置后重试","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"多角度原图 必填 · 1张 ／ 镜头设置","size":"13px","lineHeight":"17.875px","weight":"600","count":3},
          {"role":"控件值","text":"Qwen ／ Banana 2.1","size":"13px","lineHeight":"19.5px","weight":"400","count":19},
          {"role":"控件值","text":"0°","size":"13px","lineHeight":"19.5px","weight":"500","count":1},
          {"role":"下拉值","text":"多角度 ／ 1 张","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"字段标签","text":"添加或拖入多角度原图 ／ 模型","size":"12px","lineHeight":"18px","weight":"500","count":3},
          {"role":"字段标签","text":"水平旋转 ／ 俯仰角度","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":2},
          {"role":"行内错误","text":"多角度工作流不可用，请检查MaaS连接及模型配置后重试","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
    },
  },
  "imageMaskFill": {
    notes: "同时检查了「参考图编辑」的参数。",
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 待编辑原图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":6},
          {"role":"控件值","text":"提示词编辑 ／ 参考图编辑","size":"13px","lineHeight":"19.5px","weight":"400","count":9},
          {"role":"下拉值","text":"2 Klein 9B ／ 1 张","size":"12px","lineHeight":"18px","weight":"400","count":3},
          {"role":"字段标签","text":"添加或拖入待编辑原图 ／ 编辑方式","size":"12px","lineHeight":"18px","weight":"500","count":8},
          {"role":"占位文字","text":"推荐写法：移除图1中的吊灯，补全其后的窗户和背景。保持原机位、房间布局、其他物体和光线。 ／ 推荐写法：将图1中的床替换成图2的床，只参考床的造型和材质。保持图1的机位、房间布局、其他家具和光线，床的大小与透视符合原空间。","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"普通提示","text":"PNG / JPEG / WebP · 单张 6MB · 单边4096px ／ PNG / JPEG / WebP · 单张6MB · 单边4096px","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":5},
          {"role":"行内错误","text":"二次编辑暂不可用：二次编辑客户端尚未配置","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"待编辑原图 必填 · 1张 ／ 编辑设置","size":"13px","lineHeight":"17.875px","weight":"600","count":5},
          {"role":"控件值","text":"提示词编辑 ／ 参考图编辑","size":"13px","lineHeight":"19.5px","weight":"400","count":6},
          {"role":"控件值","text":"二次编辑指令 ／ 10","size":"16px","lineHeight":"24px","weight":"400","count":3},
          {"role":"下拉值","text":"二次编辑 ／ Flux2 Klein 9B","size":"12px","lineHeight":"18px","weight":"400","count":4},
          {"role":"字段标签","text":"添加或拖入待编辑原图 ／ 编辑方式","size":"12px","lineHeight":"18px","weight":"500","count":8},
          {"role":"占位文字","text":"推荐写法：移除图1中的吊灯，补全其后的窗户和背景。保持原机位、房间布局、其他物体和光线。 ／ 推荐写法：将图1中的床替换成图2的床，只参考床的造型和材质。保持图1的机位、房间布局、其他家具和光线，床的大小与透视符合原空间。","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"普通提示","text":"PNG / JPEG / WebP · 单张 6MB · 单边4096px ／ PNG / JPEG / WebP · 单张6MB · 单边4096px","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":5},
          {"role":"行内错误","text":"二次编辑暂不可用：二次编辑客户端尚未配置","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
    },
  },
  "imageRelight": {
    notes: "同时检查了「自定义」的参数。",
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 打光原图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":6},
          {"role":"控件值","text":"明亮漫射 ／ 暖居夜景","size":"13px","lineHeight":"19.5px","weight":"400","count":13},
          {"role":"下拉值","text":"2.5 Sunburst ／ 1 张","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"字段标签","text":"添加或拖入打光原图 ／ 模型","size":"12px","lineHeight":"18px","weight":"500","count":5},
          {"role":"普通提示","text":"PNG / JPEG / WebP · 单张 6MB · 单边4096px","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":4},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"打光原图 必填 · 1张 ／ 打光设置","size":"13px","lineHeight":"17.875px","weight":"600","count":5},
          {"role":"控件值","text":"明亮漫射 ／ 暖居夜景","size":"13px","lineHeight":"19.5px","weight":"400","count":13},
          {"role":"下拉值","text":"打光 ／ GPT 2.5 Sunburst","size":"12px","lineHeight":"18px","weight":"400","count":3},
          {"role":"字段标签","text":"添加或拖入打光原图 ／ 模型","size":"12px","lineHeight":"18px","weight":"500","count":5},
          {"role":"普通提示","text":"PNG / JPEG / WebP · 单张 6MB · 单边4096px","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":4},
        ],
      },
    },
  },
  "styleDna": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 反推模型","size":"13px","lineHeight":"17.875px","weight":"600","count":4},
          {"role":"控件值","text":"Flux2 Klein 自定义负向提示词","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
          {"role":"下拉值","text":"Gemini 3.1 Pro","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"占位文字","text":"请选择 ／ 留空使用系统默认；填写后整段覆盖默认负向提示词…","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"短提示","text":"24 / 24 可选 ／ 可选","size":"11px","lineHeight":"16.5px","weight":"400","count":3},
          {"role":"行内错误","text":"飞书中没有可测试的已上架 Prompt 版本。","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"反推模型 ／ Prompt 版本","size":"13px","lineHeight":"17.875px","weight":"600","count":3},
          {"role":"控件值","text":"Flux2 Klein 自定义负向提示词","size":"16px","lineHeight":"24px","weight":"400","count":1},
          {"role":"下拉值","text":"风格反推 ／ Gemini 3.1 Pro","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"占位文字","text":"请选择 ／ 留空使用系统默认；填写后整段覆盖默认负向提示词…","size":"12px","lineHeight":"18px","weight":"400","count":2},
          {"role":"短提示","text":"24 / 24 可选 ／ 可选","size":"11px","lineHeight":"16.5px","weight":"400","count":3},
          {"role":"行内错误","text":"飞书中没有可测试的已上架 Prompt 版本。","size":"13px","lineHeight":"19.5px","weight":"400","count":1},
        ],
      },
    },
  },
  "free": {
    profiles: {
      desktop: {
        items: [
          {"role":"分区标题","text":"参数配置 ／ 参考图 必填 · 1张","size":"13px","lineHeight":"17.875px","weight":"600","count":5},
          {"role":"控件值","text":"图像提示词 ／ Flux2 Klein 自定义负向提示词","size":"13px","lineHeight":"19.5px","weight":"400","count":2},
          {"role":"下拉值","text":"Flux2 Klein ／ 跟随原图","size":"12px","lineHeight":"18px","weight":"400","count":4},
          {"role":"字段标签","text":"添加或拖入待增强图片 ／ 模型 12 个模型可选","size":"12px","lineHeight":"18px","weight":"500","count":5},
          {"role":"占位文字","text":"留空使用系统默认；填写后整段覆盖默认负向提示词…","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":6},
        ],
      },
      touch: {
        items: [
          {"role":"分区标题","text":"参考图 必填 · 1张 ／ 提示词","size":"13px","lineHeight":"17.875px","weight":"600","count":4},
          {"role":"控件值","text":"图像提示词 ／ Flux2 Klein 自定义负向提示词","size":"16px","lineHeight":"24px","weight":"400","count":2},
          {"role":"下拉值","text":"自由生图 ／ Flux2 Klein","size":"12px","lineHeight":"18px","weight":"400","count":5},
          {"role":"字段标签","text":"添加或拖入待增强图片 ／ 模型 12 个模型可选","size":"12px","lineHeight":"18px","weight":"500","count":5},
          {"role":"占位文字","text":"留空使用系统默认；填写后整段覆盖默认负向提示词…","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"普通提示","text":"PNG / JPEG / WebP 等 · 单张 20MB","size":"12px","lineHeight":"18px","weight":"400","count":1},
          {"role":"短提示","text":"必填 · 1张 ／ 0 / 1","size":"11px","lineHeight":"16.5px","weight":"400","count":6},
        ],
      },
    },
  },
};
