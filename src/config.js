import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const PUBLIC_DIR = path.join(ROOT, 'public');
export const DATA_DIR = path.resolve(process.env.VIDEO_AGENT_DATA_DIR || path.join(ROOT, '.data'));
export const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
export const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
export const EXPORT_DIR = path.join(ROOT, 'output');

export const TTS_SCRIPT = path.join(ROOT, 'tts_dashscope.py');
export const SKILLS_ROOT = path.resolve(process.env.HYPERFRAMES_SKILLS_DIR || path.join(os.homedir(), '.agents', 'skills'));
export const HYPERFRAMES_SKILL_DIR = path.join(SKILLS_ROOT, 'hyperframes');
export const HYPERFRAMES_SKILL_FILE = path.join(HYPERFRAMES_SKILL_DIR, 'SKILL.md');
export const HYPERFRAMES_LAUNCHER = path.join(HYPERFRAMES_SKILL_DIR, 'scripts', 'plugin-cli.mjs');
export const HYPERFRAMES_CLI_VERSION = process.env.HYPERFRAMES_CLI_VERSION || '0.10.74';

export const FFMPEG_DIR = process.env.VIDEO_AGENT_FFMPEG_DIR || 'C:\\Program Files\\FFmpeg\\bin';
export const FFMPEG_BIN = path.join(FFMPEG_DIR, 'ffmpeg.exe');
export const FFPROBE_BIN = path.join(FFMPEG_DIR, 'ffprobe.exe');
export const COURSEWARE_SCRIPT = path.join(ROOT, 'extract_courseware.py');
export const NODE_DIR = path.dirname(process.execPath);
export const NPM_BIN_DIR = path.join(os.homedir(), 'AppData', 'Roaming', 'npm');
export const GIT_DIR = 'C:\\Program Files\\Git\\cmd';

export function findPython() {
  const candidates = [
    process.env.VIDEO_AGENT_PYTHON,
    process.env.HYPERFRAMES_PYTHON,
    'D:\\Anaconda3\\python.exe',
    'C:\\Program Files\\Python314\\python.exe',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'python';
}

/** Courseware parsing uses the bundled runtime that ships python-pptx/docx/pypdf. */
export function findCoursewarePython() {
  const candidates = [
    process.env.COURSEWARE_PYTHON,
    path.join(os.homedir(), '.dsh', 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'python.exe'),
    'D:\\Anaconda3\\python.exe',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'python';
}

/** Load KEY=VALUE pairs without overriding values already present in the process. */
export function loadLocalEnv() {
  const files = [path.join(ROOT, '.env.local'), path.join(ROOT, '.env')];
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    for (const rawLine of fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#') || !line.includes('=')) continue;
      const index = line.indexOf('=');
      const key = line.slice(0, index).trim();
      let value = line.slice(index + 1).trim();
      if (value.length >= 2 && value[0] === value[value.length - 1] && (value[0] === '"' || value[0] === "'")) {
        value = value.slice(1, -1);
      }
      if (key && process.env[key] === undefined) process.env[key] = value;
    }
  }
}

loadLocalEnv();

export function getTtsConfig() {
  return {
    provider: 'dashscope',
    configured: Boolean((process.env.DASHSCOPE_API_KEY || '').trim()),
    model: (process.env.DASHSCOPE_TTS_MODEL || 'qwen-audio-3.1-tts-plus').trim(),
    voice: (process.env.DASHSCOPE_TTS_VOICE || 'longanhuan_v3.1').trim(),
    url: (process.env.DASHSCOPE_WS_URL || process.env.DASHSCOPE_TTS_URL || 'wss://dashscope.aliyuncs.com/api-ws/v1/inference').trim(),
  };
}

export function buildChildEnv(extra = {}) {
  const existingKey = Object.keys(process.env).find((key) => key.toLowerCase() === 'path') || 'PATH';
  const parts = [NODE_DIR, NPM_BIN_DIR, FFMPEG_DIR, GIT_DIR, process.env[existingKey] || ''];
  const joined = parts.filter(Boolean).join(path.delimiter);
  return {
    ...process.env,
    [existingKey]: joined,
    PATH: joined,
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1',
    HYPERFRAMES_NO_TELEMETRY: '1',
    HYPERFRAMES_NO_UPDATE_CHECK: '1',
    HYPERFRAMES_SKIP_SKILLS: '1',
    HYPERFRAMES_STANDALONE_CLI_VERSION: HYPERFRAMES_CLI_VERSION,
    NO_COLOR: '1',
    FORCE_COLOR: '0',
    ...extra,
  };
}

export function redact(value, secrets = []) {
  let text = String(value ?? '');
  const sensitive = [
    ...secrets,
    process.env.DASHSCOPE_API_KEY,
    process.env.LLM_API_KEY,
  ].filter((item) => typeof item === 'string' && item.length >= 8);
  for (const secret of new Set(sensitive)) text = text.split(secret).join('[REDACTED]');
  return text;
}
