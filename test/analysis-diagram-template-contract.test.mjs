/**
 * [INPUT]: 依赖 node:test/assert、分析图模板的共享输入合同与采光和尺寸的代表性正文
 * [OUTPUT]: 验证双图准入、原文保留、采光时段替换、尺寸替换与无效输入拒绝
 * [POS]: test 的分析图模板输入回归，不调用飞书或生图服务
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import {
  analysisTemplateParameterFields,
  analysisTemplateReferenceCount,
  normalizeAnalysisTemplateParameters,
  renderAnalysisTemplatePrompt,
} from "../public/analysis-diagram-template-contract.js";

const daylight = "analysis-lizao-daylight";
const dimensions = "analysis-qiuyan-furniture-dimension";

test("立早色彩需要两张图，其他模板保留单图及原始提示词", () => {
  const fixed = "  保留结构、房间边界和开口。\r\n标签使用简体中文。\n";
  assert.equal(analysisTemplateReferenceCount("analysis-lizao-color"), 2);
  assert.equal(analysisTemplateReferenceCount("analysis-yidou-interior-color"), 1);
  assert.equal(analysisTemplateReferenceCount(daylight), 1);
  assert.equal(analysisTemplateReferenceCount(dimensions), 1);
  assert.deepEqual(analysisTemplateParameterFields("analysis-lizao-color"), []);
  assert.equal(renderAnalysisTemplatePrompt("analysis-lizao-color", fixed), fixed);
});

test("自然光只填写季节与时段，按附件逐项替换时间和方向", () => {
  const fields = analysisTemplateParameterFields(daylight);
  assert.deepEqual(fields.map(field => [field.key, field.required]), [["season", true], ["timePeriod", true]]);
  assert.deepEqual(fields[0].options, ["春季", "夏季", "秋季", "冬季"]);
  const template = "{{season}}{{time_period}}｜{{time_point}}｜{{weather}}｜{{hemisphere}}｜{{north_direction}}\n"
    + "{{strong_direction}}｜{{medium_direction}}｜{{weak_direction}}\n{{season}}";
  const periods = [
    ["上午", "09:00", "东向、东南向外窗附近", "南向区域、客厅中部、阳台开口附近",
      "西向、北向远窗区域、门厅、卫生间和内部过道"],
    ["中午", "12:00", "南向外窗和南向阳台附近", "东向、西向区域、客厅中部", "北向区域、门厅、卫生间和内部过道"],
    ["下午", "15:00", "西向、西南向外窗附近", "南向区域、客厅中部、阳台开口附近",
      "东向、北向远窗区域、门厅、卫生间和内部过道"],
  ];
  for (const season of fields[0].options) {
    for (const [timePeriod, clock, strong, medium, weak] of periods) {
      assert.equal(renderAnalysisTemplatePrompt(daylight, template, { season, timePeriod, weather: "雨天" }),
        `${season}${timePeriod}｜${clock}｜晴天｜北半球｜以户型图北向箭头为准\n${strong}｜${medium}｜${weak}\n${season}`);
    }
  }
  assert.throws(() => normalizeAnalysisTemplateParameters(daylight, { timePeriod: "中午" }), /分析季节/);
  assert.throws(() => normalizeAnalysisTemplateParameters(daylight, { season: "春季", timePeriod: "凌晨" }), /分析时段/);
  assert.throws(() => renderAnalysisTemplatePrompt(daylight, "{{extension}}", { season: "冬季", timePeriod: "中午" }), /变量未配置/);
});

test("家具三视图保留用户给定毫米值，空项送入未提供", () => {
  const template = "总宽：{{widthMm}}\n总深：{{depthMm}}\n总高：{{heightMm}}";
  const values = { widthMm: " 920 ", depthMm: "", heightMm: 850 };
  assert.deepEqual(analysisTemplateParameterFields(dimensions).map(field => [field.key, field.required]), [
    ["widthMm", false], ["depthMm", false], ["heightMm", false],
  ]);
  assert.deepEqual(normalizeAnalysisTemplateParameters(dimensions, values), { widthMm: 920, heightMm: 850 });
  assert.equal(renderAnalysisTemplatePrompt(dimensions, template, values), "总宽：920\n总深：未提供\n总高：850");
  assert.equal(renderAnalysisTemplatePrompt(dimensions, template), "总宽：未提供\n总深：未提供\n总高：未提供");
  for (const widthMm of [0, -1, 1.5, "1e3", "90cm", true, 2 ** 53]) {
    assert.throws(() => normalizeAnalysisTemplateParameters(dimensions, { widthMm }), /总宽.*须为正整数/);
  }
  assert.throws(() => normalizeAnalysisTemplateParameters(dimensions, []), /参数格式无效/);
});
