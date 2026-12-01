/**
 * [INPUT]: 依赖 Beta 机位配置控制器、共享可搜索风格字段、机位与目录的内存替身
 * [OUTPUT]: 验证整批风格模板选择、本机草稿、下架阻断、直出及智能默认请求
 * [POS]: test 的 Beta 机位风格模板界面合同测试
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createBetaFloorPlanCameraConfiguration } from '../public/beta-floor-plan-camera.js';

test('Beta 机位空间推理共用一个可搜索风格模板，直出与智能默认省略模板', async t => {
  const html = await readFile(new URL('../public/beta.html', import.meta.url), 'utf8');
  assert.match(html, /<select id="betaCameraStyle" data-searchable="true" aria-label="风格模板" data-search-placeholder="搜索风格名称">/);
  const nodes = new Map();
  function element(id) {
    if (!nodes.has(id)) {
      const classes = new Set();
      nodes.set(id, Object.assign(new EventTarget(), { value: '', children: [], classList: {
        toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
        contains: name => classes.has(name),
      } }));
    }
    return nodes.get(id);
  }
  const style = { code: 'European Interior Style@v1', name: '欧式风格', version: 1, published: true, validDna: true };
  const hiddenStyle = { code: 'old@v2', name: '已下架风格', version: 2, published: false, validDna: true };
  const invalidStyle = { code: 'broken@v1', name: '无效风格', version: 1, published: true, validDna: false };
  const sampleIds = ['A', 'B'];
  let savedDraft = JSON.stringify({
    styleCode: style.code, imageCount: 2, cameras: Object.fromEntries(sampleIds.map(id => [id, { x: .4, y: .5, heading: 0, fov: 50 }])),
  });
  for (const [key, value] of Object.entries({
    document: { getElementById: element },
    localStorage: { getItem: () => savedDraft, setItem: (_key, data) => { savedDraft = data; } },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  const model = { key: 'banana21', label: 'Banana 2.1', available: true };
  const state = { featureMode: 'floorPlanCamera' };
  const config = {
    available: true, betaGenerationModes: ['agent', 'direct'], styles: [style, hiddenStyle, invalidStyle],
    prompt: { version: 11, sha256: 'prompt-sha' }, defaultAgentModel: 'gemini35flash',
    agentModels: [{ key: 'gemini35flash', label: 'Gemini 3.5 Flash', selectable: true }],
    models: [model], batch: { imageCounts: [1, 2], maxImages: 12 }, cameraDefaults: { height: 1.5 },
    workflowVersion: 'v1',
  };
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => config }));
  const controller = createBetaFloorPlanCameraConfiguration({
    getState: () => state, getModels: () => [model],
    sampleLibrary: { sourceImages: () => sampleIds.map(sampleId => ({ sampleId })) },
    fillSelect: (select, options, value) => { select.options = options; select.value = value; },
    output: { commonPromptField: element('commonPromptField'), outputSettingsHint: element('outputSettingsHint'),
      ratioSelect: { value: '16:9' }, resolutionSelect: { value: '2K' } },
    onChange() {}, onError(error) { throw error; },
  });
  const change = (id, value, event = 'change') => {
    const input = element(id);
    input.value = value;
    input.dispatchEvent(new Event(event));
  };
  const build = () => controller.buildItems(sampleIds.map(caseId => ({ caseId, label: caseId })), [model], new Date('2026-12-01T11:00:00Z'));

  await controller.refresh();
  assert.equal(element('betaCameraStyle').value, style.code);
  assert.deepEqual(element('betaCameraStyle').options.map(({ label }) => label), ['智能默认', '欧式风格 · v1']);
  const items = build();
  assert.equal(items.length, 4);
  assert.ok(items.every(({ input }) => input.styleCode === style.code));
  change('betaCameraMode', 'direct');
  change('betaCameraDirectPrompt', '保持空间取景。', 'input');
  assert.equal(element('betaCameraStyleField').classList.contains('hidden'), true);
  assert.ok(build().every(({ input }) => !Object.hasOwn(input, 'styleCode')));
  change('betaCameraMode', 'agent');
  assert.equal(element('betaCameraStyleField').classList.contains('hidden'), false);
  assert.equal(element('betaCameraStyle').value, style.code);
  assert.equal(JSON.parse(savedDraft).styleCode, style.code);

  state.job = { status: 'running' };
  controller.decorateSamples();
  assert.equal(element('betaCameraStyle').disabled, true);
  state.job = null;
  config.styles = [{ ...style, published: false }, hiddenStyle, invalidStyle];
  await controller.refresh();
  assert.match(controller.reason(), /风格模板已不可用/);
  assert.equal(element('betaCameraStyle').options.at(-1).disabled, true);
  assert.throws(build, /风格模板已不可用/);
  change('betaCameraStyle', 'smart-default');
  assert.equal(controller.reason(), null);
  assert.equal(JSON.parse(savedDraft).styleCode, '');
  assert.ok(build().every(({ input }) => !Object.hasOwn(input, 'styleCode')));
});
