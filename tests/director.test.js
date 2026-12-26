import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';

const testData = path.join(process.cwd(), '.data', `test-director-${process.pid}`);
process.env.VIDEO_AGENT_DATA_DIR = testData;
delete process.env.LLM_API_KEY;

const { generateStoryboard, normalizeStoryboard, storyboardToMarkdown } = await import('../src/director.js');
const { publicSkillStatus, getSkillInfo } = await import('../src/skills.js');
const { STYLE_IDS, STYLE_PRESETS, PATTERN_META } = await import('../src/styles.js');

test.after(() => { try { fs.rmSync(testData, { recursive: true, force: true }); } catch { /* ignore */ } });

function fixtureProject() {
  return {
    id: 'prj_0123456789ab',
    title: '函数的极限',
    brief: '面向高一学生，用一杯热茶降温的过程理解函数极限：自变量无限接近某个值时，函数值无限接近一个确定的常数。先讲概念，再用图像观察，最后总结求极限的依据。',
    aspectRatio: '16:9',
    voice: 'longanhuan_v3.1',
    stylePreset: 'auto',
    status: 'draft',
    materials: [
      { id: 'mat_aaaaaaaaaaaa', originalName: '极限示意图.png', storedName: 'mat_aaaaaaaaaaaa.png', kind: 'image', mime: 'image/png', ext: 'png', size: 1000, derivedFrom: 'mat_cccccccccccc', metadata: { width: 1080, height: 1440, sourcePage: 1 }, excerpt: '' },
      { id: 'mat_bbbbbbbbbbbb', originalName: '函数图像.mp4', storedName: 'mat_bbbbbbbbbbbb.mp4', kind: 'video', mime: 'video/mp4', ext: 'mp4', size: 2000, metadata: { width: 1920, height: 1080, duration: 6 }, excerpt: '' },
      { id: 'mat_cccccccccccc', originalName: '函数的极限.pptx', storedName: 'mat_cccccccccccc.pptx', kind: 'document', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: 'pptx', size: 50000, metadata: { pageCount: 3 }, pageCount: 3, documentTitle: '函数的极限', sections: [
        { index: 1, title: '什么是极限', text: '当自变量 x 无限接近 x0 时，函数值 f(x) 无限接近常数 A，那么 A 就是函数的极限。' },
        { index: 2, title: '求极限的步骤', text: '首先观察函数是否直接可代入；然后判断是否为 0/0 或 ∞/∞ 未定式；接着选择因式分解或有理化变形；最后再求极限。' },
        { index: 3, title: '图像与极限', text: '观察函数图像，当点沿曲线越来越靠近某一点时，纵坐标越来越靠近的水平高度就是极限。图像和代数表达要相互印证。' },
      ], excerpt: '当自变量 x 无限接近 x0 时，函数值 f(x) 无限接近常数 A。', characterCount: 150 },
      { id: 'mat_dddddddddddd', originalName: 'bgm.mp3', storedName: 'mat_dddddddddddd.mp3', kind: 'audio', mime: 'audio/mpeg', ext: 'mp3', size: 5000, metadata: { duration: 22 }, excerpt: '' },
    ],
    storyboard: null,
    versions: [],
    currentVersion: 0,
  };
}

test('official HyperFrames skill is loaded and seven distinct visual grammars are registered', () => {
  const status = publicSkillStatus();
  assert.equal(status.installed, true);
  assert.equal(status.name, 'hyperframes');
  const skill = getSkillInfo();
  assert.match(skill.main, /name:\s*hyperframes/);
  assert.match(status.sha256, /^[0-9a-f]{64}$/);
  assert.equal(STYLE_IDS.length, 7);
  const labels = new Set(STYLE_IDS.map((id) => STYLE_PRESETS[id].sceneLabel));
  assert.equal(labels.size, 7);
  assert.ok(STYLE_IDS.every((id) => STYLE_PRESETS[id].description.length > 10));
});

test('normalizeStoryboard enforces teaching schema, style safety, rich activity fields and escaping', () => {
  const project = fixtureProject();
  project.stylePreset = 'notebook';
  const storyboard = normalizeStoryboard({
    title: '  <script>alert(1)</script>  ',
    knowledgePoints: [{ title: '极限定义', explanation: '当自变量趋近时，函数值趋近一个常数。' }],
    scenes: [
      {
        pattern: 'image_explain', duration: 99, narration: '旁白 <b>不是 HTML</b>', onScreenText: '看图找极限', subtitle: '观察曲线',
        visual: { type: 'image', materialId: 'mat_missing', palette: { background: 'red', foreground: '#abcdef', accent: '#12345Z' }, animation: 'zoom-pan',
          points: ['纵坐标越来越靠近一个高度', '横坐标越来越靠近 x0'], callouts: [{ x: 200, y: -8, label: '观察点', text: '曲线靠近这里' }] },
      },
      { pattern: 'process', duration: 0.1, narration: '', onScreenText: '求极限步骤', visual: { type: 'typographic', steps: ['先代入', { title: '再判断', detail: '识别未定式' }, '最后变形求解'] } },
      { pattern: 'compare', duration: 5, narration: '比较左右极限。', onScreenText: '左右夹逼', visual: { type: 'typographic', compare: { left: { title: '左极限', items: ['从左侧靠近'] }, right: { title: '右极限', items: ['从右侧靠近'] } } } },
    ],
  }, { project, voice: project.voice, aspectRatio: '16:9', revision: 0 });
  assert.equal(storyboard.version, 1);
  assert.equal(storyboard.stylePreset, 'notebook');
  assert.equal(storyboard.styleName, '手账笔记');
  assert.equal(storyboard.width, 1920);
  assert.equal(storyboard.fps, 30);
  assert.equal(storyboard.knowledgePoints.length, 1);
  assert.equal(storyboard.scenes.length, 3);
  assert.equal(storyboard.scenes[0].duration, 24);
  assert.equal(storyboard.scenes[1].duration, 1.2);
  assert.equal(storyboard.scenes[0].pattern, 'image_explain');
  assert.equal(storyboard.scenes[0].visual.materialId, 'mat_aaaaaaaaaaaa');
  assert.match(storyboard.scenes[0].visual.palette.background, /^#[0-9a-f]{6}$/);
  assert.equal(storyboard.scenes[0].visual.palette.foreground, '#abcdef');
  assert.equal(storyboard.scenes[0].visual.palette.accent, STYLE_PRESETS.notebook.colors.accent);
  assert.equal(storyboard.scenes[0].visual.callouts[0].x, 94);
  assert.equal(storyboard.scenes[0].visual.callouts[0].y, 8);
  assert.equal(storyboard.scenes[1].pattern, 'process');
  assert.ok(storyboard.scenes[1].visual.steps.length >= 2);
  assert.equal(storyboard.scenes[2].pattern, 'compare');
  assert.equal(storyboard.scenes[2].visual.compare.left.title, '左极限');
  assert.equal(storyboard.scenes[0].narration, '旁白 <b>不是 HTML</b>');
  assert.throws(() => normalizeStoryboard({ title: '空', scenes: [] }, { project }), /scenes/);
});

test('offline teaching director extracts knowledge points, uses varied patterns and real illustrations', async () => {
  const project = fixtureProject();
  const first = await generateStoryboard({ project, mode: 'demo' });
  assert.equal(first.generation.mode, 'demo');
  assert.match(first.generation.skill.sha256, /^[0-9a-f]{64}$/);
  const board = first.storyboard;
  assert.equal(board.version, 1);
  assert.ok(STYLE_IDS.includes(board.stylePreset));
  assert.equal(board.knowledgePoints.length, 3);
  assert.equal(board.scenes[0].pattern, 'hook');
  assert.equal(board.scenes[board.scenes.length - 1].pattern, 'summary');
  const patterns = new Set(board.scenes.map((scene) => scene.pattern));
  assert.ok(patterns.size >= 4, `expected varied teaching patterns, got ${[...patterns]}`);
  assert.ok(board.scenes.every((scene) => scene.narration.trim().length > 4));
  assert.ok(board.scenes.every((scene) => scene.knowledgePointId));
  const imageScene = board.scenes.find((scene) => scene.pattern === 'image_explain');
  assert.ok(imageScene, 'courseware with embedded illustration should produce an image_explain scene');
  assert.equal(imageScene.visual.materialId, 'mat_aaaaaaaaaaaa');
  assert.ok(imageScene.visual.callouts.length >= 1);
  assert.ok(imageScene.visual.callouts.every((item) => item.x >= 0 && item.x <= 100));
  const markdown = storyboardToMarkdown({ ...project, storyboard: board });
  assert.match(markdown, /知识点清单/);
  assert.match(markdown, /动态步骤|图形要点/);
  assert.match(markdown, new RegExp(STYLE_PRESETS[board.stylePreset].name));
});

test('feedback revision changes style, animation patterns and adds an example as a new version', async () => {
  const project = fixtureProject();
  project.stylePreset = 'blueprint';
  const first = await generateStoryboard({ project, mode: 'demo' });
  project.storyboard = first.storyboard;
  const beforePatterns = first.storyboard.scenes.map((scene) => scene.pattern).join('|');
  const revised = await generateStoryboard({
    project, mode: 'demo', isRevision: true,
    feedback: '节奏更紧凑，画面标题更简洁，换成手账笔记风格，动画更生动丰富，并增加一个例题。',
  });
  assert.equal(revised.storyboard.version, 2);
  assert.equal(revised.storyboard.stylePreset, 'notebook');
  assert.equal(revised.storyboard.styleName, '手账笔记');
  assert.ok(revised.storyboard.scenes.length > first.storyboard.scenes.length);
  assert.ok(revised.storyboard.scenes.some((scene) => scene.pattern === 'example'));
  assert.notEqual(revised.storyboard.scenes.map((scene) => scene.pattern).join('|'), beforePatterns);
  assert.match(revised.summary, /风格|动画|例题|节奏/);
  const before = first.storyboard.scenes.reduce((sum, scene) => sum + scene.duration, 0);
  const after = revised.storyboard.scenes.reduce((sum, scene) => sum + scene.duration, 0);
  assert.notEqual(before, after);
});

test('LLM planner injects HyperFrames skill and normalizes a rich teaching response', async () => {
  let captured = null;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    captured = { url: req.url, auth: req.headers.authorization, body };
    const storyboard = {
      title: '看图读懂极限',
      logline: '从函数图像理解自变量趋近时函数值趋近常数。',
      stylePreset: 'blueprint',
      knowledgePoints: [
        { id: 'kp-1', title: '极限的描述', explanation: '自变量无限接近 x0 时，函数值无限接近常数 A。' },
        { id: 'kp-2', title: '图像判断', explanation: '在图像上，曲线越来越靠近某条水平高度。' },
      ],
      scenes: [
        { sceneTitle: '问题导入', pattern: 'hook', knowledgePointId: 'kp-1', duration: 4, narration: '当 x 越来越接近 1，函数值会走向哪里？', onScreenText: '越来越近，会到哪里？', subtitle: '带着问题看图', visual: { type: 'typographic', materialId: null, animation: 'pop-question' } },
        { sceneTitle: '概念拆解', pattern: 'concept', knowledgePointId: 'kp-1', duration: 5, narration: '极限关心的不是停在某一点，而是无限靠近时的趋势。', onScreenText: '极限看趋势', visual: { type: 'typographic', points: ['自变量无限接近', '函数值跟着接近', '看的是趋势'] } },
        { sceneTitle: '图解观察', pattern: 'image_explain', knowledgePointId: 'kp-2', duration: 6, narration: '看这条曲线，横坐标靠近 1 时，纵坐标越来越靠近 2。', onScreenText: '从图像发现规律', subtitle: '跟着两个标注观察', visual: { type: 'image', materialId: 'mat_aaaaaaaaaaaa', animation: 'zoom-pan', callouts: [{ x: 63, y: 38, label: '横坐标', text: '沿 x 轴靠近 1' }, { x: 71, y: 56, label: '纵坐标', text: '函数值靠近 2' }] } },
        { sceneTitle: '步骤拆解', pattern: 'process', knowledgePointId: 'kp-1', duration: 5, narration: '先观察趋势，再验证左右两侧，最后下结论。', onScreenText: '三步判断极限', visual: { type: 'typographic', steps: ['观察趋势', '验证两侧', '下结论'] } },
        { sceneTitle: '对比辨析', pattern: 'compare', knowledgePointId: 'kp-2', duration: 5, narration: '左极限和右极限要相互印证。', onScreenText: '左右要一致', visual: { type: 'typographic', compare: { left: { title: '左极限', items: ['从左侧靠近'] }, right: { title: '右极限', items: ['从右侧靠近'] } } } },
        { sceneTitle: '公式归纳', pattern: 'formula', knowledgePointId: 'kp-1', duration: 5, narration: '写成极限语言：当 x 趋向 1 时，f(x) 的极限是 2。', onScreenText: '写成数学语言', visual: { type: 'typographic', formula: 'lim(x→1) f(x) = 2', points: ['x 无限接近 1', 'f(x) 无限接近 2'] } },
        { sceneTitle: '随堂巩固', pattern: 'example', knowledgePointId: 'kp-2', duration: 5, narration: '给你一条新曲线，先找横坐标的目标，再读纵坐标的趋向值。', onScreenText: '举一反三', visual: { type: 'typographic', steps: [{ title: '定位横坐标', detail: '找 x 靠近的值' }, { title: '读取纵坐标', detail: '看图像靠近的高度' }] } },
        { sceneTitle: '知识总结', pattern: 'summary', knowledgePointId: 'kp-2', duration: 5, narration: '极限看的是趋近过程，而不是停在哪一点。', onScreenText: '记住三个关键词', visual: { type: 'typographic', points: ['趋近方向', '函数值趋势', '左右一致'] } },
      ],
    };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ id: 'mock', model: 'mock-teaching-director', choices: [{ message: { role: 'assistant', content: JSON.stringify(storyboard) } }], usage: { total_tokens: 1234 } }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port;
    const project = fixtureProject();
    project.stylePreset = 'auto';
    const result = await generateStoryboard({
      project, mode: 'llm',
      llmConfig: { apiKey: 'test-secret-not-real', baseUrl: `http://127.0.0.1:${port}/v1`, model: 'mock-teaching-director', vision: false },
    });
    assert.equal(captured.url, '/v1/chat/completions');
    assert.equal(captured.auth, 'Bearer test-secret-not-real');
    assert.equal(captured.body.model, 'mock-teaching-director');
    assert.equal(captured.body.max_tokens, 16000);
    assert.match(captured.body.messages[0].content, /<installed_hyperframes_skill name="hyperframes"/);
    assert.match(captured.body.messages[0].content, /image_explain/);
    assert.match(captured.body.messages[0].content, /chalk（黑板板书）/);
    assert.match(captured.body.messages[1].content, /mat_aaaaaaaaaaaa/);
    assert.match(captured.body.messages[1].content, /无限接近常数/);
    assert.equal(result.generation.mode, 'llm');
    assert.equal(result.generation.model, 'mock-teaching-director');
    assert.equal(result.storyboard.stylePreset, 'blueprint');
    assert.equal(result.storyboard.knowledgePoints.length, 2);
    const patterns = result.storyboard.scenes.map((scene) => scene.pattern);
    assert.deepEqual([...new Set(patterns)].sort(), Object.keys(PATTERN_META).sort());
    const imageScene = result.storyboard.scenes.find((scene) => scene.pattern === 'image_explain');
    assert.equal(imageScene.visual.materialId, 'mat_aaaaaaaaaaaa');
    assert.equal(imageScene.visual.callouts.length, 2);
    assert.equal(imageScene.visual.callouts[0].x, 63);
    const formulaScene = result.storyboard.scenes.find((scene) => scene.pattern === 'formula');
    assert.equal(formulaScene.visual.formula, 'lim(x→1) f(x) = 2');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('explicit LLM mode reports missing configuration instead of faking an AI response', async () => {
  await assert.rejects(
    generateStoryboard({ project: fixtureProject(), mode: 'llm', llmConfig: { apiKey: '', baseUrl: 'http://127.0.0.1:1', model: 'none', vision: false } }),
    (error) => error.statusCode === 428 && error.code === 'LLM_NOT_CONFIGURED',
  );
});

test('oversized planner output is compacted without error, preserving opening, closing and every knowledge point', () => {
  const project = fixtureProject();
  project.stylePreset = 'chalk';
  const patterns = ['process', 'concept', 'formula', 'image_explain', 'compare', 'example'];
  const raw = {
    title: '内容很多的极限课',
    stylePreset: 'chalk',
    knowledgePoints: [
      { title: '极限定义', explanation: '自变量趋近时函数值趋近常数。' },
      { title: '左右极限', explanation: '左右极限都存在且相等，极限才存在。' },
      { title: '未定式', explanation: '0/0 型要先变形。' },
      { title: '方法步骤', explanation: '看类型、再变形、后求值、做检验。' },
    ],
    scenes: Array.from({ length: 16 }, (_, index) => {
      const first = index === 0;
      const last = index === 15;
      const kp = index % 4;
      const pattern = first ? 'hook' : last ? 'summary' : patterns[index % patterns.length];
      return {
        sceneTitle: `原始镜头 ${index + 1}`,
        pattern,
        knowledgePointId: `kp-${kp + 1}`,
        duration: 4,
        narration: `第${index + 1}镜讲解知识点${kp + 1}。`,
        onScreenText: `第${index + 1}镜`,
        visual: {
          type: pattern === 'image_explain' ? 'image' : 'typographic',
          materialId: pattern === 'image_explain' ? 'mat_aaaaaaaaaaaa' : null,
          points: [`要点${index + 1}`],
          steps: pattern === 'process' || pattern === 'example' ? [{ title: `步骤${index + 1}`, detail: '说明' }, { title: '下一步', detail: '继续' }] : [],
          compare: pattern === 'compare' ? { left: { title: '左', items: [`左${index + 1}`] }, right: { title: '右', items: [`右${index + 1}`] } } : undefined,
          callouts: pattern === 'image_explain' ? [{ x: 50, y: 50, label: `标注${index + 1}`, text: '图示说明' }] : undefined,
        },
      };
    }),
  };
  const board = normalizeStoryboard(raw, { project, voice: project.voice, aspectRatio: '16:9' });
  assert.ok(board.scenes.length <= 12);
  assert.equal(board.scenes.length, board.compaction.finalCount);
  assert.equal(board.scenes.length, 10);
  assert.equal(board.compaction.originalCount, 16);
  assert.equal(board.compaction.mergedCount, 6);
  assert.equal(board.scenes[0].pattern, 'hook');
  assert.equal(board.scenes[board.scenes.length - 1].pattern, 'summary');
  const covered = new Set(board.scenes.map((scene) => scene.knowledgePointId));
  assert.deepEqual([...covered].sort(), ['kp-1', 'kp-2', 'kp-3', 'kp-4']);
  assert.equal(new Set(board.scenes.map((scene) => scene.id)).size, board.scenes.length);
  assert.ok(board.scenes.some((scene) => (scene.narration.match(/第\d+镜/g) || []).length > 1), 'dropped narration is merged into a retained teaching beat');
  const exactlyTwelve = normalizeStoryboard({ ...raw, scenes: raw.scenes.slice(0, 12) }, { project, voice: project.voice, aspectRatio: '16:9' });
  assert.equal(exactlyTwelve.scenes.length, 12);
  assert.equal(exactlyTwelve.compaction, undefined);
});
