/**
 * [INPUT]: 依赖机位配置、任务和归档、OneAPI 客户端、本地 PNG 及风格库和 HTTP 替身
 * [OUTPUT]: 验证风格目录、直出隔离、版本化 Style DNA 与标注图同次分析，以及成图正文、批次回执和归档
 * [POS]: test 的机位风格模板合同回归，不访问远程风格库或模型
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { floorPlanArchiveInput } from '../src/floor-plan-archive-input.mjs';
import { buildFloorPlanCameraAgentInput, executeFloorPlanCamera, FLOOR_PLAN_CAMERA_WORKFLOW,
  prepareFloorPlanCameraInput, readFloorPlanCameraConfig } from '../src/floor-plan-camera-service.mjs';
import { createOneApiClient } from '../src/oneapi-client.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const systemPrompt = 'Describe the visible room at the marked camera position.';
const asset = { code: 'floor-plan-camera-frame-agent', name: '平面图摄影 v11', version: 11,
  published: true, source: 'feishu:test:floor-plan-camera-frame-agent@v11', prompt: systemPrompt, sha256: hash(systemPrompt) };
const publicStyle = { code: 'European Interior Style@v1', familyCode: 'European Interior Style', name: '欧式风格', version: 1, published: true, validDna: true };
const defaultDependencies = {
  getPrompt: async () => asset,
  getModels: async () => [{ id: 'gemini-3.1-pro-preview' }, { id: 'gpt-image-2.5-sunburst' }],
};

async function renderInput() {
  const bytes = await sharp({ create: { width: 96, height: 64, channels: 3, background: '#eee' } }).png().toBuffer();
  return {
    action: 'render', workflowVersion: FLOOR_PLAN_CAMERA_WORKFLOW, agentModelKey: 'gemini3pro',
    promptVersion: asset.version, promptSha256: asset.sha256, resolution: '1K',
    camera: { x: .4, y: .6, heading: 90, fov: 60, height: 1.5 },
    referenceImage: { name: 'plan.png', type: 'image/png', size: bytes.length, dataUrl: `data:image/png;base64,${bytes.toString('base64')}` },
    userRequirements: '使用深灰色地砖。', modelSelections: [{ key: 'gptImage25Sunburst' }], imageCount: 2,
  };
}

test('机位风格目录沿用公开版本列表，风格库不可用时仍可智能默认', async () => {
  const config = await readFloorPlanCameraConfig({ ...defaultDependencies, getStyles: async () => [publicStyle] });
  assert.equal(config.available, true);
  assert.deepEqual(config.styles, [publicStyle]);
  const fallback = await readFloorPlanCameraConfig({ ...defaultDependencies, getStyles: async () => { throw Error('style catalog unavailable'); } });
  assert.equal(fallback.available, true);
  assert.deepEqual(fallback.styles, []);
});

test('智能默认省略风格资产，直出和未指定版本的风格在准备阶段拒绝', async () => {
  const input = await renderInput();
  let lookups = 0;
  const dependencies = { ...defaultDependencies, getStyle: async () => { lookups++; } };
  const automatic = await prepareFloorPlanCameraInput(input, dependencies);
  const context = JSON.parse(buildFloorPlanCameraAgentInput(automatic));
  assert.equal(context.style_template, undefined);
  assert.equal(context.style_template_rule, undefined);

  for (const styleCode of ['Scandinavian', 'Scandinavian@v0', ` ${publicStyle.code}`, {}, null]) {
    await assert.rejects(prepareFloorPlanCameraInput({ ...input, styleCode }, dependencies), { statusCode: 400 });
  }
  const direct = { ...input, generationMode: 'direct', styleCode: publicStyle.code };
  for (const field of ['agentModelKey', 'promptVersion', 'promptSha256']) delete direct[field];
  await assert.rejects(prepareFloorPlanCameraInput(direct, dependencies), { statusCode: 400 });
  assert.equal(lookups, 0);

  await assert.rejects(prepareFloorPlanCameraInput({ ...input, styleCode: publicStyle.code }, {
    ...defaultDependencies, getStyle: async () => ({ ...publicStyle, published: false, styleDna: { style_dna: {} } }),
  }), { statusCode: 409 });
});

test('同一次视觉分析接收标注图和冻结风格，整批使用融合后的正文及同一张参考图', async context => {
  const input = { ...await renderInput(), styleCode: publicStyle.code };
  const styleDna = { style_dna: { overall_style: 'European', materials: { walls: 'matte plaster' }, palette: ['warm white', 'oak'] },
    render_notes: ['STORED_TEMPLATE_NOTE'] };
  const savedStyle = { ...publicStyle, styleDna: structuredClone(styleDna) };
  let lookups = 0;
  const prepared = await prepareFloorPlanCameraInput(input, { ...defaultDependencies, getStyle: async code => {
    assert.equal(code, publicStyle.code);
    lookups++;
    return savedStyle;
  } });
  savedStyle.styleDna.style_dna.palette.push('do not read after admission');

  const scenePrompt = 'Matte plaster walls frame the room, with dark gray floor tiles and soft daylight on the left interior wall.';
  const rendered = await sharp({ create: { width: 1536, height: 864, channels: 3, background: '#eee' } }).png().toBuffer();
  const requests = [];
  context.mock.method(globalThis, 'fetch', async (_target, options) => {
    const body = JSON.parse(options.body);
    requests.push(body);
    if (body.instructions) return Response.json({ id: 'camera-style-analysis', status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: scenePrompt }] }] });
    return Response.json({ id: 'resp_camera_style_test', status: 'completed',
      output: [{ type: 'image_generation_call', result: rendered.toString('base64') }] });
  });
  const result = await executeFloorPlanCamera(prepared, { ...defaultDependencies,
    client: createOneApiClient('test-key', { diagnosticSink: () => {} }) });
  assert.equal(lookups, 1);
  assert.equal(requests.length, 3);
  const [analysis, ...imageRequests] = requests;
  assert.equal(analysis.instructions, systemPrompt);
  const [analysisText, analysisImage] = analysis.input[0].content;
  assert.deepEqual(analysis.input[0].content.map(({ type }) => type), ['input_text', 'input_image']);
  assert.equal(analysisImage.image_url, prepared.guide.imageUrl);
  const analysisInput = JSON.parse(analysisText.text);
  assert.deepEqual(analysisInput.style_template, { code: publicStyle.code, name: publicStyle.name, version: publicStyle.version, ...styleDna });
  assert.match(analysisInput.style_template_rule, /优先级为图纸与机位.*用户明确要求.*风格模板/);
  assert.match(analysisInput.style_template_rule, /材质.*不能凭空增加家具.*开口/);
  assert.equal(analysisInput.user_requirements, input.userRequirements);
  assert.deepEqual(analysisInput.camera.position, { x: input.camera.x, y: input.camera.y });

  const identity = result.styleTemplate;
  assert.deepEqual(identity, { code: publicStyle.code, name: publicStyle.name, version: publicStyle.version, sha256: hash(JSON.stringify(styleDna)) });
  assert.equal(result.items.length, 2);
  for (const [index, request] of imageRequests.entries()) {
    const { content } = request.input[0];
    assert.deepEqual(content.map(({ type }) => type), ['input_text', 'input_image']);
    assert.equal(content[1].image_url, prepared.guide.imageUrl);
    assert.equal(content[0].text, result.compiledPrompt);
    assert.ok(content[0].text.includes(scenePrompt));
    assert.doesNotMatch(content[0].text, /style_dna|STORED_TEMPLATE_NOTE/);
    const slot = result.items[index];
    assert.equal(slot.status, 'success');
    assert.deepEqual(slot.result.styleTemplate, identity);
    const archive = floorPlanArchiveInput({ featureMode: 'floorPlanCamera', jobId: 'camera-style-test', result: slot.result,
      sourceImage: input.referenceImage, submittedImageUrl: prepared.guide.imageUrl, slot: slot.index });
    assert.deepEqual(archive.workflow.styleTemplate, identity);
    assert.equal(archive.finalPrompt, content[0].text);
  }
  assert.doesNotMatch(JSON.stringify(result), /STORED_TEMPLATE_NOTE|style_dna/);
});
