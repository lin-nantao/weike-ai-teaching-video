import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { buildChildEnv, findPython, FFPROBE_BIN, getTtsConfig, redact, TTS_SCRIPT } from './config.js';
import { projectDir } from './store.js';
import { ensureDir, sleep, writeJson } from './util.js';

const execFileAsync = promisify(execFile);
const MANIFEST_NAME = 'voice-manifest.json';
const DEFAULT_RETRY_DELAYS = [1200, 3000, 6000, 10000];

function runProcess(command, args, { timeoutMs = 180000, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: buildChildEnv(),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      child.kill();
      reject(new Error('语音合成超时。'));
    }, timeoutMs);
    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('error', (error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(new Error(redact(error.message)));
    });
    child.on('close', (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

async function probeAudioDuration(file) {
  const { stdout } = await execFileAsync(FFPROBE_BIN, [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'json', file,
  ], { timeout: 15000, windowsHide: true });
  const duration = Number(JSON.parse(stdout || '{}').format?.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('TTS 输出音频时长无效。');
  return Math.round(duration * 1000) / 1000;
}

export function isTransientTtsError(detail) {
  const message = String(detail || '');
  if (/InvalidApiKey|Invalid API-key|Unauthorized|AccessDenied|Error code:\s*40[13]|authentication|model.*not.*found|InvalidParameter|quota.*exceeded/i.test(message)) return false;
  return /websocket|handshake|timeout|timed out|connection|network|temporarily|rate.?limit|too many|429|502|503|504|ECONN|ENOTFOUND|ECONNRESET|socket hang up|reset by peer|unreachable/i.test(message);
}

function digestText(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function fileDigest(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function readManifest(dir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, MANIFEST_NAME), 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.entries && typeof parsed.entries === 'object') return parsed;
  } catch { /* first run or an older version without a manifest */ }
  return { version: 1, entries: {} };
}

function retryDelaysFromEnv() {
  if (!process.env.TTS_RETRY_DELAYS_MS) return DEFAULT_RETRY_DELAYS;
  const parsed = process.env.TTS_RETRY_DELAYS_MS.split(',').map((item) => Number(item.trim())).filter((item) => Number.isFinite(item) && item >= 0);
  return parsed.length ? parsed : DEFAULT_RETRY_DELAYS;
}

/**
 * Synthesize every scene through DashScope. Each request is retried on
 * transient WebSocket/network failures with backoff, and successful files are
 * recorded by content hash in voice/voice-manifest.json so a retry after a
 * later-scene failure resumes from what already succeeded instead of paying
 * for and regenerating every earlier scene.
 */
export async function synthesizeNarration(project, {
  onProgress = () => {},
  runner = runProcess,
  probe = probeAudioDuration,
  sleepFn = sleep,
  retryDelaysMs = retryDelaysFromEnv(),
  cwd = path.dirname(TTS_SCRIPT),
  priorRender = null,
} = {}) {
  const storyboard = project.storyboard;
  if (!storyboard?.scenes?.length) throw new Error('没有可配音的分镜。');
  const configured = getTtsConfig();
  if (!configured.configured) throw new Error('TTS 尚未配置：请在 .env.local 中设置 DASHSCOPE_API_KEY。');
  if (!fs.existsSync(TTS_SCRIPT)) throw new Error('未找到 TTS 接入脚本。');
  const python = findPython();
  const dir = ensureDir(path.join(projectDir(project.id), 'voice'));
  const manifest = readManifest(dir);
  const tracks = [];
  const maxAttempts = retryDelaysMs.length + 1;
  const voiceId = storyboard.voice || configured.voice;

  for (let index = 0; index < storyboard.scenes.length; index += 1) {
    const scene = storyboard.scenes[index];
    const text = String(scene.narration || '').trim();
    if (!text) throw new Error(`第 ${index + 1} 镜缺少旁白文案，无法配音。`);
    const name = `scene-${String(index + 1).padStart(2, '0')}.mp3`;
    const file = path.join(dir, name);
    const cacheKey = digestText(JSON.stringify({ text, voice: voiceId, model: configured.model }));
    const cached = manifest.entries[name];
    if (cached && cached.cacheKey === cacheKey && cached.bytes > 0 && fs.existsSync(file)) {
      try {
        const stat = fs.statSync(file);
        if (stat.size === cached.bytes && fileDigest(file) === cached.fileSha256 && Number.isFinite(Number(cached.duration)) && Number(cached.duration) > 0) {
          const duration = Number(cached.duration);
          tracks.push({ sceneId: scene.id, index, file, duration, bytes: stat.size, text, model: cached.model || configured.model, voice: cached.voice || voiceId, cached: true });
          onProgress({ index: index + 1, total: storyboard.scenes.length, done: true, cached: true, duration });
          continue;
        }
      } catch { /* corrupt or unreadable cache entry: regenerate it */ }
    }
    // Upgrade friendly: earlier versions had no voice manifest. If this
    // project's previous render attempt recorded a completed MP3 for this
    // exact scene index, verify it with FFprobe and adopt it into the cache
    // instead of charging the user to synthesize it again.
    const priorEvents = Array.isArray(priorRender?.events) ? priorRender.events : [];
    const priorCompleted = priorEvents.some((event) => event?.stage === 'tts'
      && typeof event?.message === 'string'
      && (event.message.includes(`已完成 ${index + 1}/${storyboard.scenes.length} 镜`) || event.message.startsWith(`复用已生成配音 ${index + 1}/${storyboard.scenes.length} 镜`)));
    if (priorCompleted && fs.existsSync(file) && fs.statSync(file).size > 0) {
      try {
        const duration = await probe(file);
        const stat = fs.statSync(file);
        manifest.entries[name] = {
          cacheKey, file: name, duration, bytes: stat.size, fileSha256: fileDigest(file),
          model: configured.model, voice: voiceId, updatedAt: new Date().toISOString(),
        };
        writeJson(path.join(dir, MANIFEST_NAME), manifest);
        tracks.push({ sceneId: scene.id, index, file, duration, bytes: stat.size, text, model: configured.model, voice: voiceId, cached: true });
        onProgress({ index: index + 1, total: storyboard.scenes.length, done: true, cached: true, duration });
        continue;
      } catch { /* not a valid prior output: synthesize normally */ }
    }

    onProgress({ index, total: storyboard.scenes.length, text, voice: voiceId });
    let result = null;
    let lastError = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const response = await runner(python, [
          TTS_SCRIPT,
          '--text', text,
          '--voice', voiceId,
          '--output', file,
        ], { cwd, timeoutMs: 240000 });
        if (response.code === 0 && fs.existsSync(file) && fs.statSync(file).size > 0) {
          result = response;
          break;
        }
        const detail = redact((response.stderr || response.stdout || '').trim()).slice(-420) || `TTS 进程退出码 ${response.code}`;
        const error = new Error(detail);
        error.transient = isTransientTtsError(detail);
        throw error;
      } catch (error) {
        lastError = error;
        // Rejections from the process runner (timeout/spawn) have no
        // classification and are treated as transient network-style failures.
        const transient = error.transient !== false;
        if (!transient || attempt >= maxAttempts) break;
        const delayMs = retryDelaysMs[Math.min(attempt - 1, retryDelaysMs.length - 1)];
        onProgress({
          index, total: storyboard.scenes.length, retrying: true, attempt,
          maxAttempts, delayMs, error: redact(error.message || String(error)).slice(0, 220),
        });
        await sleepFn(delayMs);
      }
    }
    if (!result) {
      const message = redact(lastError?.message || '未知错误').slice(0, 420);
      const transient = lastError?.transient !== false;
      const tried = transient ? `（已自动重试 ${maxAttempts} 次）` : '（配置或权限错误，未重试）';
      throw new Error(`第 ${index + 1} 镜配音失败${tried}：${message}`);
    }

    let payload = null;
    for (const line of result.stdout.trim().split(/\r?\n/).reverse()) {
      try {
        const parsed = JSON.parse(line);
        if (parsed?.ok) { payload = parsed; break; }
      } catch { /* ignore SDK log lines */ }
    }
    const duration = await probe(file);
    const stat = fs.statSync(file);
    const track = {
      sceneId: scene.id,
      index,
      file,
      duration,
      bytes: stat.size,
      text,
      model: payload?.model || configured.model,
      voice: payload?.voice || voiceId,
    };
    manifest.entries[name] = {
      cacheKey,
      file: name,
      duration,
      bytes: stat.size,
      fileSha256: fileDigest(file),
      model: track.model,
      voice: track.voice,
      updatedAt: new Date().toISOString(),
    };
    writeJson(path.join(dir, MANIFEST_NAME), manifest);
    tracks.push(track);
    onProgress({ index: index + 1, total: storyboard.scenes.length, done: true, cached: false, duration });
  }
  return tracks;
}
