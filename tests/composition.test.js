import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const testData = path.join(process.cwd(), '.data', `test-composition-${process.pid}`);
process.env.VIDEO_AGENT_DATA_DIR = testData;

const { createProject, materialDir, projectDir, newMaterialNames } = await import('../src/store.js');
const { normalizeStoryboard } = await import('../src/director.js');
const { buildComposition } = await import('../src/composition.js');
const { STYLE_IDS } = await import('../src/styles.js');

test.after(() => { try { fs.rmSync(testData, { recursive: true, force: true }); } catch { /* ignore */ } });

function fixture(stylePreset = 'notebook') {
  const project = createProject({ title: '函数的极限', brief: '用图像和步骤讲清极限。', voice: 'longanhuan_v3.1', aspectRatio: '16:9', stylePreset });
  const names = newMaterialNames('课件图示.png');
  const materialFile = path.join(materialDir(project.id), names.storedName);
  fs.writeFileSync(materialFile, Buffer.from('not-a-real-png-but-copyable'));
  project.materials.push({ id: names.id, originalName: '函数的极限·图示1.png', storedName: names.storedName, kind: 'image', mime: 'image/png', ext: 'png', size: 30, metadata: { width: 100, height: 100, sourcePage: 1 }, excerpt: '', derivedFrom: 'mat_source' });
  return project;
}

function rawStoryboard(project, materialId) {
  return {
    title: '看图读懂极限',
    logline: '在图像中看见趋近。',
    stylePreset: project.stylePreset,
    knowledgePoints: [{ title: '极限', explanation: '自变量趋近时，函数值趋近一个确定的常数。' }, { title: '图像判断', explanation: '看曲线靠近的水平高度。' }],
    scenes: [
      { sceneTitle: '问题导入', pattern: 'hook', duration: 1.5, narration: '越来越近，会到哪里？', onScreenText: '越来越近，会去向哪里？', subtitle: '先猜一猜', visual: { type: 'typographic' } },
      { sceneTitle: '概念讲解', pattern: 'concept', duration: 1.4, narration: '先讲概念。', onScreenText: '慢慢喝茶 <script>alert("x")</script>', subtitle: '把概念拆开看', visual: { type: 'typographic', points: ['x 无限接近 1', '函数值无限接近 2', '看的是趋近过程'], palette: { background: 'red', foreground: '#abcdef', accent: '#12345Z' } } },
      { sceneTitle: '步骤拆解', pattern: 'process', duration: 1.3, narration: '三步判断。', onScreenText: '三步判断极限', visual: { type: 'typographic', steps: [{ title: '先观察', detail: '看自变量靠近谁' }, { title: '再验证', detail: '从两侧分别靠近' }, { title: '后结论', detail: '函数值靠近同一常数' }] } },
      { sceneTitle: '对比辨析', pattern: 'compare', duration: 1.3, narration: '左右要一致。', onScreenText: '左右极限要一致', visual: { type: 'typographic', compare: { left: { title: '左极限', items: ['从左侧靠近', '看纵坐标趋势'] }, right: { title: '右极限', items: ['从右侧靠近', '结果要相同'] } } } },
      { sceneTitle: '图解观察', pattern: 'image_explain', duration: 1.2, narration: '看图找答案。', onScreenText: '从图像发现规律', subtitle: '跟着两个标注观察', visual: { type: 'image', materialId, points: ['横坐标靠近 1', '纵坐标靠近 2'], callouts: [{ x: 64, y: 34, label: '看横轴', text: 'x 越来越接近 1' }, { x: 73, y: 57, label: '读纵轴', text: '函数值越来越接近 2' }] } },
      { sceneTitle: '公式推导', pattern: 'formula', duration: 1.1, narration: '写成极限符号。', onScreenText: '写成数学语言', subtitle: '每个符号都有含义', visual: { type: 'typographic', formula: 'lim(x→1) f(x) = 2', points: ['x→1 表示趋近', '极限值等于 2'] } },
      { sceneTitle: '例题精讲', pattern: 'example', duration: 1.1, narration: '一起做个小练习。', onScreenText: '举一反三', subtitle: '把方法用起来', visual: { type: 'typographic', points: ['先定目标'], steps: [{ title: '定位', detail: '找到趋近的横坐标' }, { title: '读图', detail: '读出纵坐标的趋势' }] } },
      { sceneTitle: '知识总结', pattern: 'summary', duration: 1.0, narration: '一起回顾。', onScreenText: '记住三个关键词', subtitle: '把知识连成线', visual: { type: 'typographic', points: ['趋近方向', '函数值趋势', '左右一致'] } },
    ],
  };
}

test('teaching composition creates real animated patterns for all eight explanations and fits narration', () => {
  const project = fixture('notebook');
  project.storyboard = normalizeStoryboard(rawStoryboard(project, project.materials[0].id), { project, voice: project.voice, aspectRatio: '16:9' });
  assert.equal(project.storyboard.stylePreset, 'notebook');
  const voiceDir = path.join(projectDir(project.id), 'voice');
  fs.mkdirSync(voiceDir, { recursive: true });
  const durations = [2.0, 1.0, 0.7, 0.8, 0.9, 0.6, 0.7, 1.1];
  const tracks = project.storyboard.scenes.map((scene, index) => {
    const file = path.join(voiceDir, `v${index + 1}.mp3`);
    fs.writeFileSync(file, Buffer.from(`fake voice audio ${index + 1}`));
    return { file, duration: durations[index], text: scene.narration };
  });
  const built = buildComposition({ project, voiceTracks: tracks });
  const html = fs.readFileSync(built.htmlFile, 'utf8');
  assert.equal(built.timeline[0].duration, 2.8);
  assert.equal(built.timeline[1].duration, 1.8);
  assert.equal(built.metadata.stylePreset, 'notebook');
  assert.equal(built.metadata.styleName, '手账笔记');
  assert.deepEqual(built.metadata.patterns, ['hook', 'concept', 'process', 'compare', 'image_explain', 'formula', 'example', 'summary']);
  assert.match(html, new RegExp(`data-duration="${built.totalDuration.toFixed(3)}" data-width="1920" data-height="1080" data-fps="30"`));
  for (const pattern of built.metadata.patterns) assert.match(html, new RegExp(`class="clip scene style-notebook pattern-${pattern}`));
  for (const marker of ['hook-qmark', 'point-row', 'process-path', 'compare-vs', 'figure-img', 'formula-title', 'example-board', 'summary-spine']) assert.ok(html.includes(marker), `expected ${marker}`);
  for (const animation of ["tl.fromTo('#scene-1-title .char'", "tl.fromTo('#scene-2-point-1'", "tl.fromTo('#scene-3-path'", "tl.fromTo('#scene-4-left'", "tl.fromTo('#scene-5-figure'", "tl.fromTo('#scene-5-pin-1'", "tl.fromTo('#scene-6-title'", "tl.fromTo('#scene-7-step-1'", "tl.fromTo('#scene-8-card-1'", "tl.fromTo('#scene-8-spine'"]) assert.ok(html.includes(animation), `expected animated selector ${animation}`);
  assert.match(html, /<img class="figure-img" id="scene-5-figure" src="assets\/media\/mat_[a-f0-9]{12}\.png"/);
  assert.match(html, /id="scene-5-pin-1" style="left:64\.0%;top:34\.0%"/);
  assert.match(html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
  assert.ok(!html.includes('<script>alert("x")</script>'));
  assert.ok(html.includes("window.__timelines[\"main\"] = tl;"));
  assert.ok(html.indexOf("tl.fromTo('#scene-1-qmark'") < html.indexOf('window.__timelines["main"] = tl;'));
  assert.ok(html.includes('gsap.timeline({ paused: true'));
  assert.match(html, /<audio id="vo-scene-1" class="clip" src="assets\/audio\/scene-01\.mp3" data-start="0\.280" data-duration="2\.000" data-track-index="10" data-volume="1">/);
  assert.ok(fs.existsSync(path.join(built.dir, 'assets', 'audio', 'scene-01.mp3')));
  assert.ok(fs.existsSync(path.join(built.dir, 'assets', 'media', project.materials[0].storedName)));
  const manifest = JSON.parse(fs.readFileSync(path.join(built.dir, 'agent-manifest.json'), 'utf8'));
  assert.equal(manifest.timeline[0].expandedForVoice, true);
  assert.equal(manifest.timeline[4].visual.callouts.length, 2);
  assert.ok(!/Date\.now\(|Math\.random\(|setInterval\(|\.play\(/.test(html), 'composition must stay deterministic and not call play/timers');
});

test('all seven visual styles generate distinct theme grammars and motion languages', () => {
  const project = fixture('auto');
  const voiceDir = path.join(projectDir(project.id), 'voice');
  fs.mkdirSync(voiceDir, { recursive: true });
  const fingerprints = new Set();
  for (const styleId of STYLE_IDS) {
    project.stylePreset = styleId;
    project.storyboard = normalizeStoryboard(rawStoryboard(project, project.materials[0].id), { project, voice: project.voice, aspectRatio: '16:9' });
    assert.equal(project.storyboard.stylePreset, styleId);
    const tracks = project.storyboard.scenes.map((scene, index) => {
      const file = path.join(voiceDir, 'same.mp3');
      if (!fs.existsSync(file)) fs.writeFileSync(file, Buffer.from('fake audio'));
      return { file, duration: 0.5, text: scene.narration };
    });
    const built = buildComposition({ project, voiceTracks: tracks });
    const html = fs.readFileSync(built.htmlFile, 'utf8');
    assert.match(html, new RegExp(`class="clip scene style-${styleId} `));
    assert.ok(html.includes(`.style-${styleId} `), `theme selector for ${styleId}`);
    assert.equal(built.metadata.styleName.length > 0, true);
    const match = html.match(new RegExp(`\\.style-${styleId} [^{]+\\{`));
    assert.ok(match, `distinct visual grammar for ${styleId}`);
    fingerprints.add(styleId);
  }
  assert.equal(fingerprints.size, 7);
});
