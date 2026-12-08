/**
 * [INPUT]: 依赖平面图机位 UI 夹具与可控的送模预览响应
 * [OUTPUT]: 验证矩形裁剪和送模预览、过时响应隔离、原图删除及现有结果保留
 * [POS]: test 的机位裁剪界面专项回归，不访问模型、飞书或网络
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { config, fixture, planReference, rendered, SESSION, source } from './floor-plan-camera-ui-fixture.mjs';

const cropConfig = { ...config, cameraLimits: { ...config.cameraLimits, cropToView: true }, generationModes: ['agent', 'direct'] };
const preview = name => ({ imageUrl: source(name).dataUrl, width: 600, height: 300, sha256: 'b'.repeat(64),
  crop: { mode: 'view-rays-bounds', preservesContext: true } });
const callsAt = (f, suffix) => f.calls.filter(call => call.path.endsWith(suffix));
async function place(f) { await f.upload(source('原始户型')); await f.click('placeCenter'); }
async function crop(f, value) {
  f.node('cropToView').checked = value;
  await f.input('cropToView', '', 'change');
}

test('裁剪开关默认关闭，显式选择持久化并仅在生成时提交，编辑底图保持完整', async () => {
  const f = await fixture({ configuration: cropConfig });
  assert.equal(f.node('cropToView').checked, false);
  assert.equal(f.node('cropToView').disabled, false);
  await place(f);
  await crop(f, true);
  assert.equal(JSON.parse(f.storage.get(SESSION)).cropToView, true);
  assert.equal(f.posts().length, 0, '勾选裁剪不触发预览或模型请求');
  assert.equal(f.node('sourceView').hidden, false);
  const annotation = f.drawing.findLast(call => call.name === 'annotation');
  assert.deepEqual(annotation.args.slice(1, 3), [1200, 600]);
  assert.equal(Object.hasOwn(annotation.args[0], 'cropToView'), false, '原图编辑坐标不变');
  await f.click('generate');
  assert.equal(callsAt(f, '/jobs')[0].body.camera.cropToView, true);
  const restored = await fixture({ configuration: cropConfig, saved: { cropToView: true } });
  assert.equal(restored.node('cropToView').checked, true);
  await place(restored); await crop(restored, false); await restored.click('generate');
  assert.equal(Object.hasOwn(callsAt(restored, '/jobs')[0].body.camera, 'cropToView'), false);
});

test('旧服务禁用裁剪与预览，已保存的裁剪意图阻断生成，不静默改成全图', async () => {
  const f = await fixture({ saved: { cropToView: true } });
  await place(f);
  assert.equal(f.node('cropToView').disabled, true);
  assert.equal(f.node('showInputPreview').disabled, true);
  assert.equal(f.node('generate').disabled, true);
  assert.match(f.node('status').textContent, /尚未加载视野裁剪/);
  await f.click('generate'); await f.click('showInputPreview');
  assert.equal(f.posts().length, 0);
});

test('送模预览仅按点击读取，共用生成机位并携带旧版标记版本，不创建任务', async () => {
  const f = await fixture({ configuration: cropConfig, respond: async call => {
    assert.ok(call.path.endsWith('/preview'));
    return preview('裁剪图');
  } });
  assert.equal(f.node('showInputPreview').disabled, true);
  assert.equal(f.node('viewActions').hidden, true);
  await place(f); await crop(f, true); await f.input('heading', 90);
  assert.equal(f.node('viewActions').hidden, false);
  assert.equal(f.posts().length, 0);
  await f.click('showInputPreview');
  const [request] = callsAt(f, '/preview');
  assert.equal(request.body.promptVersion, config.prompt.version);
  assert.deepEqual(request.body.camera, { x: .5, y: .5, heading: 90, fov: 60, height: 1.5, cropToView: true });
  assert.equal(request.body.referenceImage.name, '原始户型.png');
  assert.equal(f.node('sourceView').hidden, true);
  assert.equal(f.node('inputPreviewView').hidden, false);
  assert.equal(f.node('showInputPreview').attributes.get('aria-selected'), 'true');
  assert.equal(f.node('canvasFooter').hidden, true);
  assert.equal(f.node('inputPreview').src, preview('裁剪图').imageUrl);
  assert.match(f.node('previewMeta').textContent, /600 × 300.*矩形/);
  assert.equal(f.node('inputPreviewView').attributes.get('aria-busy'), 'false');
  assert.equal(callsAt(f, '/jobs').length, 0);
  await f.click('showSource'); await f.input('heading', 180); await crop(f, false); await f.click('showInputPreview');
  assert.equal(callsAt(f, '/preview').length, 2);
  assert.equal(callsAt(f, '/preview')[1].body.camera.heading, 180);
  assert.match(f.node('previewMeta').textContent, /完整平面图/);
});

test('直出预览省略推理版本，预览失败保留机位且可以重试', async () => {
  let attempts = 0;
  const f = await fixture({ configuration: cropConfig, saved: { generationMode: 'direct', directPrompt: '原样生图' },
    respond: async () => { if (!attempts++) throw new Error('预览读取失败'); return preview('完整图'); } });
  await place(f); await f.click('showInputPreview');
  assert.equal(Object.hasOwn(callsAt(f, '/preview')[0].body, 'promptVersion'), false);
  assert.equal(f.node('inputPreview').hidden, true);
  assert.match(f.node('error').textContent, /预览读取失败/);
  assert.equal(f.node('showInputPreview').disabled, false);
  await f.click('showInputPreview');
  assert.equal(f.node('inputPreview').hidden, false);
  assert.equal(f.node('error').hidden, true);
  assert.equal(callsAt(f, '/jobs').length, 0);
});

test('机位方向键跳过不可用成片，预览只在显式激活时读取', async () => {
  const f = await fixture({ configuration: cropConfig, respond: async () => preview('键盘预览') });
  await place(f);
  const sourceTab = f.node('showSource');
  const previewTab = f.node('showInputPreview');
  const resultTab = f.node('showResult');
  assert.equal(f.node('viewActions').attributes.get('role'), 'tablist');
  assert.equal(sourceTab.attributes.get('tabindex'), '0');
  sourceTab.focus();
  await f.keyTab('showSource', 'End');
  assert.equal(f.focused(), previewTab);
  assert.equal(previewTab.attributes.get('tabindex'), '0');
  assert.equal(resultTab.attributes.get('tabindex'), '-1');
  assert.equal(sourceTab.attributes.get('aria-selected'), 'true');
  assert.equal(callsAt(f, '/preview').length, 0);
  await f.click('showInputPreview');
  assert.equal(previewTab.attributes.get('aria-selected'), 'true');
  assert.equal(f.focused(), previewTab);
  assert.equal(callsAt(f, '/preview').length, 1);
  assert.equal(callsAt(f, '/jobs').length, 0);
});

test('返回改机位再预览时，较晚完成的旧请求不能覆盖新图或改变当前页签', async () => {
  const first = Promise.withResolvers(), second = Promise.withResolvers();
  let attempts = 0;
  const f = await fixture({ configuration: cropConfig, respond: () => attempts++ ? second.promise : first.promise });
  await place(f); await f.click('showInputPreview');
  assert.equal(f.node('inputPreviewView').attributes.get('aria-busy'), 'true');
  assert.equal(f.node('generationFeedback').hidden, true);
  assert.equal(f.node('viewActions').hidden, false);
  await f.click('showSource'); await f.input('heading', 90); await f.click('showInputPreview');
  second.resolve(preview('新机位'));
  await f.click('showInputPreview');
  assert.equal(f.node('inputPreview').src, preview('新机位').imageUrl);
  first.resolve(preview('旧机位'));
  await f.input('requirements', '自然日光');
  assert.equal(f.node('inputPreview').src, preview('新机位').imageUrl);
  assert.equal(callsAt(f, '/preview').length, 2);
  assert.equal(callsAt(f, '/jobs').length, 0);
});

test('删除原图失效正在处理的送模预览，清空机位，保留参数并允许同名图重新上传', async () => {
  const pending = Promise.withResolvers();
  const f = await fixture({ configuration: cropConfig, embedded: true, respond: () => pending.promise });
  assert.equal(f.node('removeSource').hidden, true);
  await place(f);
  await f.input('requirements', '保留用户补充说明');
  await crop(f, true);
  await f.input('heading', 90);
  await f.click('showInputPreview');
  assert.equal(f.node('removeSource').disabled, false);
  await f.click('removeSource');
  assert.equal(f.node('settings').getAttribute('data-camera-source'), 'empty');
  assert.equal(f.node('settings').getAttribute('data-camera-canvas'), 'empty');
  assert.equal(f.node('sourceCount').textContent, '0 / 1');
  assert.equal(f.node('sourceThumbnail').src, undefined);
  assert.equal(f.node('removeSource').hidden, true);
  assert.equal(f.node('sourceInput').value, '');
  assert.equal(f.node('empty').hidden, false);
  assert.equal(f.node('generate').disabled, true);
  assert.equal(f.node('inputPreviewView').hidden, true);
  pending.resolve(preview('过期图'));
  await f.input('requirements', '保留用户补充说明');
  assert.equal(f.node('inputPreview').src, undefined);
  assert.equal(f.node('previewMeta').textContent, '');
  assert.equal(f.node('cropToView').checked, true);
  assert.equal(f.node('requirements').value, '保留用户补充说明');
  await f.upload(source('原始户型'));
  assert.equal(f.node('heading').value, '0');
  assert.equal(f.node('sourceThumbnail').hidden, false);
  assert.equal(f.node('generate').disabled, true, '重新上传后需重新放置机位');
  assert.equal(callsAt(f, '/jobs').length, 0);
});

test('生成有待确认任务时锁住删除，完成后清除草稿原图保留已有结果', async () => {
  let complete = false;
  const f = await fixture({ configuration: cropConfig, respond: async call => call.method === 'POST' || !complete
    ? { job: { status: 'running' } } : { job: { status: 'success', result: rendered({ x: .5, y: .5, heading: 0, fov: 60 }) } } });
  assert.equal(f.node('cameraTools').hidden, true);
  await place(f);
  assert.equal(f.node('showResult').hidden, true);
  assert.equal(f.node('showInputPreview').hidden, false);
  await f.click('generate');
  assert.equal(f.node('removeSource').disabled, true);
  await f.click('removeSource');
  assert.equal(f.node('settings').getAttribute('data-camera-source'), 'ready');
  complete = true; await f.nextPoll();
  const resultUrl = f.node('result').src;
  const { jobId } = JSON.parse(f.storage.get(SESSION));
  assert.equal(f.node('showResult').hidden, false);
  await f.click('removeSource');
  assert.equal(f.node('settings').getAttribute('data-camera-source'), 'empty');
  assert.equal(f.node('resultView').hidden, false);
  assert.equal(f.node('viewActions').hidden, true);
  assert.equal(f.node('result').src, resultUrl);
  assert.equal(JSON.parse(f.storage.get(SESSION)).jobId, jobId);
  assert.equal(callsAt(f, '/jobs').length, 1);
});

test('新任务忽略旧裁切配置，空间推理选择冻结，旧结果仍只读恢复', async () => {
  let request, completed = false;
  const scenePrompt = 'Camera-level view, warm oak. <img src=x onerror=alert(1)>\nSoft daylight.';
  const compiledPrompt = `  Create a photograph from the annotated plan.\n\n${scenePrompt}\n`;
  const viewSummary = '机位朝向90°，左侧门洞，正前方实墙。\n<b>墙后卧室不可见。</b>';
  const result = () => ({ ...rendered(request.camera), agent: { key: 'gpt', label: 'GPT 5.5' }, viewSummary, scenePrompt, compiledPrompt,
    actual: { generationMode: 'image-to-image', ...planReference } });
  const configuration = { ...config, foregroundCrop: { min: 4, max: 30, default: 10 },
    prompt: { ...config.prompt, version: 9, code: 'floor-plan-camera-frame-agent' } };
  const f = await fixture({ saved: { foregroundCrop: 13 }, configuration, respond: async call => {
    if (call.method === 'POST') { request = call.body; return { job: { status: 'running' } }; }
    return completed ? { job: { status: 'success', result: result() } }
      : { job: { status: 'running', message: '正在分析该机位的可见空间…' } };
  } });
  await f.upload(source('户型')); await f.click('placeCenter'); await f.input('heading', 90);
  for (const id of ['foregroundCropEnabled', 'foregroundCropDistance', 'foregroundCropKey']) assert.equal(f.node(id), undefined);
  await f.input('agentModel', 'gpt', 'change'); await f.click('generate');
  assert.equal(Object.hasOwn(request, 'foregroundCrop'), false);
  assert.equal(request.agentModelKey, 'gpt'); assert.equal(f.node('agentModel').disabled, true);
  assert.equal(request.workflowVersion, '2026-11-07.floor-plan-camera.9');
  assert.match(f.node('status').textContent, /分析.*可见空间/);
  await f.input('agentModel', 'gemini3pro', 'change');
  assert.equal(JSON.parse(f.storage.get(SESSION)).agentModel, 'gpt'); assert.equal(request.agentModelKey, 'gpt');
  completed = true; await f.nextPoll();
  assert.equal(f.posts().length, 1); assert.equal(f.resultPrompt(), compiledPrompt);
  assert.equal(f.resultDetails().open, false);
  assert.equal(f.node('viewSummarySection'), undefined);
  await f.input('agentModel', 'gemini3pro', 'change'); await f.input('heading', 180);
  assert.equal(f.resultPrompt(), compiledPrompt);
  const restored = await fixture({ saved: JSON.parse(f.storage.get(SESSION)), respond: async () => ({ job: { status: 'success', result: { ...result(), foregroundCrop: 13 } } }) });
  assert.equal(restored.posts().length, 0); assert.equal(restored.resultPrompt(), compiledPrompt);
  assert.equal(restored.resultDetails().open, false);
});
