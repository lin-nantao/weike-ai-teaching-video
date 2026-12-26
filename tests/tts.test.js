import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const testData = path.join(process.cwd(), '.data', `test-tts-${process.pid}`);
process.env.VIDEO_AGENT_DATA_DIR = testData;

const { createProject, projectDir } = await import('../src/store.js');
const { synthesizeNarration, isTransientTtsError } = await import('../src/tts.js');

test.after(() => { try { fs.rmSync(testData, { recursive: true, force: true }); } catch { /* ignore */ } });

function projectWithScenes(count) {
  const project = createProject({ title: 'TTS 重试测试', brief: '测试', voice: 'longanhuan_v3.1', aspectRatio: '16:9' });
  project.storyboard = {
    version: 1,
    voice: 'longanhuan_v3.1',
    scenes: Array.from({ length: count }, (_, index) => ({ id: `scene-${index + 1}`, narration: `这是第 ${index + 1} 段课堂讲解。` })),
  };
  return project;
}

function outputPathFromArgs(args) {
  return args[args.indexOf('--output') + 1];
}

test('transient WebSocket timeout is retried with backoff; successes are cached for resume', async () => {
  const project = projectWithScenes(2);
  const calls = new Map();
  const delays = [];
  const progress = [];
  let successfulCalls = 0;
  const runner = async (command, args) => {
    const output = outputPathFromArgs(args);
    const count = (calls.get(output) || 0) + 1;
    calls.set(output, count);
    if (output.endsWith('scene-01.mp3') && count <= 2) {
      return { code: 1, stdout: '', stderr: '语音合成失败：websocket connection could not established within 5s. Please check your network connection.' };
    }
    fs.writeFileSync(output, Buffer.from(`valid-enough-audio-${output}`));
    successfulCalls += 1;
    return { code: 0, stdout: `${JSON.stringify({ ok: true, model: 'qwen-audio-3.1-tts-plus', voice: 'longanhuan_v3.1' })}\n`, stderr: '' };
  };
  const tracks = await synthesizeNarration(project, {
    runner,
    probe: async () => 1.75,
    sleepFn: async (ms) => { delays.push(ms); },
    retryDelaysMs: [11, 22, 33],
    onProgress: (event) => progress.push(event),
  });
  assert.equal(tracks.length, 2);
  assert.equal(calls.get(tracks[0].file), 3, 'first scene failed twice then succeeded');
  assert.equal(calls.get(tracks[1].file), 1);
  assert.equal(successfulCalls, 2);
  assert.deepEqual(delays, [11, 22]);
  assert.equal(progress.filter((event) => event.retrying).length, 2);
  assert.equal(progress.filter((event) => event.retrying)[0].attempt, 1);
  assert.equal(tracks[0].duration, 1.75);
  assert.equal(tracks[0].voice, 'longanhuan_v3.1');
  const manifest = JSON.parse(fs.readFileSync(path.join(path.dirname(tracks[0].file), 'voice-manifest.json'), 'utf8'));
  assert.equal(Object.keys(manifest.entries).length, 2);
  assert.match(manifest.entries['scene-01.mp3'].cacheKey, /^[0-9a-f]{64}$/);

  let regenerated = 0;
  const cachedProgress = [];
  const resumed = await synthesizeNarration(project, {
    runner: async () => { regenerated += 1; throw new Error('must not call TTS for a verified cached scene'); },
    probe: async () => { throw new Error('must not re-probe cached duration'); },
    sleepFn: async () => { throw new Error('must not back off on cache hit'); },
    onProgress: (event) => cachedProgress.push(event),
  });
  assert.equal(regenerated, 0);
  assert.equal(resumed.length, 2);
  assert.ok(resumed.every((track) => track.cached === true));
  assert.deepEqual(cachedProgress.filter((event) => event.done).map((event) => event.cached), [true, true]);
});

test('authentication errors are not retried, while transient failures exhaust the bounded retry budget', async () => {
  assert.equal(isTransientTtsError('语音合成失败：websocket connection could not established within 5s.'), true);
  assert.equal(isTransientTtsError('语音合成失败：InvalidApiKey: Invalid API-key provided.'), false);
  const project = projectWithScenes(1);
  let authCalls = 0;
  const sleeps = [];
  await assert.rejects(
    synthesizeNarration(project, {
      runner: async () => { authCalls += 1; return { code: 1, stdout: '', stderr: '语音合成失败：InvalidApiKey: Invalid API-key provided.' }; },
      probe: async () => 1,
      sleepFn: async (ms) => { sleeps.push(ms); },
      retryDelaysMs: [5, 6, 7],
    }),
    /第 1 镜配音失败（配置或权限错误，未重试）：/,
  );
  assert.equal(authCalls, 1);
  assert.deepEqual(sleeps, []);

  let transientCalls = 0;
  await assert.rejects(
    synthesizeNarration(project, {
      runner: async () => { transientCalls += 1; return { code: 1, stdout: '', stderr: '语音合成失败：websocket connection could not established within 5s.' }; },
      probe: async () => 1,
      sleepFn: async (ms) => { sleeps.push(ms); },
      retryDelaysMs: [5, 6],
    }),
    /第 1 镜配音失败（已自动重试 3 次）：/,
  );
  assert.equal(transientCalls, 3, 'one initial attempt plus two configured retries');
  assert.deepEqual(sleeps, [5, 6]);
});

test('legacy completed voice files from the previous failed attempt are adopted into the resume cache', async () => {
  const project = projectWithScenes(2);
  const voiceDir = path.join(projectDir(project.id), 'voice');
  fs.mkdirSync(voiceDir, { recursive: true });
  const priorFile = path.join(voiceDir, 'scene-01.mp3');
  fs.writeFileSync(priorFile, Buffer.from('audio generated before the upgrade'));
  const calledFor = [];
  const progress = [];
  const tracks = await synthesizeNarration(project, {
    priorRender: {
      stage: 'failed',
      startedAt: new Date().toISOString(),
      events: [{ stage: 'tts', message: '已完成 1/2 镜配音（1.25s）' }, { stage: 'failed', message: '第 2/2 镜失败' }],
    },
    runner: async (command, args) => {
      const output = outputPathFromArgs(args);
      calledFor.push(path.basename(output));
      fs.writeFileSync(output, Buffer.from('fresh audio for the remaining scene'));
      return { code: 0, stdout: `${JSON.stringify({ ok: true, model: 'qwen-audio-3.1-tts-plus', voice: 'longanhuan_v3.1' })}\n`, stderr: '' };
    },
    probe: async () => 1.25,
    sleepFn: async () => {},
    onProgress: (event) => progress.push(event),
  });
  assert.deepEqual(calledFor, ['scene-02.mp3'], 'only the missing 2nd scene is synthesized again');
  assert.equal(tracks[0].cached, true);
  assert.equal(tracks[1].cached, undefined);
  assert.equal(tracks[0].duration, 1.25);
  assert.ok(progress.some((event) => event.done && event.cached && event.index === 1));
  const manifest = JSON.parse(fs.readFileSync(path.join(voiceDir, 'voice-manifest.json'), 'utf8'));
  assert.ok(manifest.entries['scene-01.mp3'] && manifest.entries['scene-02.mp3']);
});
