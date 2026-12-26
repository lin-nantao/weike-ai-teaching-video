#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DATA_DIR,
  EXPORT_DIR,
  PUBLIC_DIR,
  ROOT,
  getTtsConfig,
  redact,
} from './config.js';
import { generateStoryboard, normalizeStoryboard, storyboardToMarkdown } from './director.js';
import { publicLlmStatus, updateLlmSettings } from './llm.js';
import { deleteMaterial, materialPublicView, saveUploadedMaterial } from './materials.js';
import { startRender } from './renderer.js';
import { publicSkillStatus } from './skills.js';
import { STYLE_IDS, STYLE_PRESETS } from './styles.js';
import {
  createProject,
  deleteProject,
  getProject,
  initStore,
  listProjects,
  materialFilePath,
  projectDir,
  saveProject,
} from './store.js';
import { nowIso, truncate } from './util.js';

const HOST = process.env.VIDEO_AGENT_HOST || '127.0.0.1';
const PORT = Number(process.env.VIDEO_AGENT_PORT || 4317);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.avif': 'image/avif',
};

function sendJson(res, status, body) {
  const payload = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': payload.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(payload);
}

function sendError(res, status, message, code = undefined) {
  sendJson(res, status, { ok: false, error: { message: redact(message), ...(code ? { code } : {}) } });
}

async function readJsonBody(req, limit = 2 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('请求体过大。'), { statusCode: 413 });
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not object');
    return value;
  } catch {
    throw Object.assign(new Error('请求 JSON 格式无效。'), { statusCode: 400 });
  }
}

function publicProject(project) {
  if (!project) return null;
  return {
    ...project,
    materials: project.materials.map((item) => materialPublicView(project, item)),
  };
}

function projectSummary(project) {
  const cover = project.materials.find((item) => item.kind === 'image') || project.materials.find((item) => item.kind === 'video');
  return {
    id: project.id,
    title: project.title,
    status: project.status,
    updatedAt: project.updatedAt,
    materialCount: project.materials.length,
    sceneCount: project.storyboard?.scenes?.length || 0,
    storyTitle: project.storyboard?.title || null,
    coverUrl: cover ? `/api/projects/${project.id}/materials/${cover.id}/raw` : null,
    hasVideo: project.status === 'completed' && Boolean(project.render?.outputUrl),
  };
}

function parseRange(header, size) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!match) return null;
  let start = match[1] === '' ? null : Number(match[1]);
  let end = match[2] === '' ? null : Number(match[2]);
  if (start === null && end === null) return null;
  if (start === null) {
    start = Math.max(0, size - end);
    end = size - 1;
  } else if (end === null) {
    end = size - 1;
  }
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end || start >= size) return { invalid: true };
  return { start, end: Math.min(end, size - 1) };
}

function streamFile(req, res, file, { mime, downloadName = null, cacheControl = 'no-store' } = {}) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return sendError(res, 404, '文件不存在。');
  const size = fs.statSync(file).size;
  const range = parseRange(req.headers.range, size);
  if (range?.invalid) {
    res.writeHead(416, { 'Content-Range': `bytes */${size}` });
    return res.end();
  }
  const start = range?.start ?? 0;
  const end = range?.end ?? size - 1;
  const headers = {
    'Content-Type': mime || MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Content-Length': end - start + 1,
    'Accept-Ranges': 'bytes',
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  };
  if (downloadName) headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}`;
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file, { start, end }).pipe(res);
}

function healthPayload() {
  const tts = getTtsConfig();
  return {
    ok: true,
    name: '织影 · AI教学视频导演',
    version: '0.1.0',
    pid: process.pid,
    workspace: ROOT,
    dataDir: DATA_DIR,
    exportDir: EXPORT_DIR,
    hyperframes: publicSkillStatus(),
    tts,
    llm: publicLlmStatus(),
    styles: Object.values(STYLE_PRESETS).map(({ id, name, en, description, colors }) => ({ id, name, en, description, colors })),
    now: nowIso(),
  };
}

function updateStoryboardResult(project, result, { instruction = null, regenerate = false } = {}) {
  const versionNumber = (project.versions?.length || 0) + 1;
  result.storyboard.version = versionNumber;
  const snapshot = structuredClone(result.storyboard);
  project.versions = [
    ...(project.versions || []),
    {
      version: versionNumber,
      createdAt: nowIso(),
      instruction,
      summary: result.summary,
      mode: result.generation.mode,
      model: result.generation.model,
      storyboard: snapshot,
    },
  ];
  // Keep persisted history bounded while always retaining the current version.
  if (project.versions.length > 20) project.versions = project.versions.slice(-20);
  project.storyboard = result.storyboard;
  project.currentVersion = versionNumber;
  project.lastGeneration = {
    ...result.generation,
    summary: result.summary,
    createdAt: nowIso(),
    regenerated: Boolean(regenerate),
  };
  project.status = 'storyboard_ready';
  project.lastError = null;
  project.render = null;
  saveProject(project);
  return project;
}

async function handleApi(req, res, url) {
  const { pathname } = url;
  const method = req.method || 'GET';

  if (method === 'GET' && pathname === '/api/health') return sendJson(res, 200, healthPayload());
  if (method === 'GET' && pathname === '/api/settings') {
    return sendJson(res, 200, { ok: true, llm: publicLlmStatus(), tts: getTtsConfig() });
  }
  if (method === 'POST' && pathname === '/api/settings') {
    const body = await readJsonBody(req);
    const llm = updateLlmSettings(body);
    return sendJson(res, 200, { ok: true, llm, tts: getTtsConfig() });
  }
  if (method === 'GET' && pathname === '/api/projects') {
    return sendJson(res, 200, { ok: true, projects: listProjects().map(projectSummary) });
  }
  if (method === 'POST' && pathname === '/api/projects') {
    const body = await readJsonBody(req);
    const title = String(body.title || '').trim().slice(0, 80);
    if (!title) return sendError(res, 400, '请填写项目名称。');
    const tts = getTtsConfig();
    const project = createProject({
      title,
      brief: String(body.brief || '').trim().slice(0, 8000),
      voice: String(body.voice || '').trim().slice(0, 80) || tts.voice,
      aspectRatio: body.aspectRatio,
      stylePreset: body.stylePreset,
    });
    return sendJson(res, 201, { ok: true, project: publicProject(project) });
  }

  let match = /^\/api\/projects\/(prj_[a-f0-9]{12})$/.exec(pathname);
  if (match) {
    const id = match[1];
    const project = getProject(id);
    if (!project) return sendError(res, 404, '项目不存在或已删除。');
    if (method === 'GET') return sendJson(res, 200, { ok: true, project: publicProject(project) });
    if (method === 'PATCH') {
      if (project.status === 'rendering' || project.status === 'planning') return sendError(res, 409, '任务执行中，请稍候再修改。', 'BUSY');
      const body = await readJsonBody(req);
      if (body.title !== undefined) {
        const title = String(body.title).trim().slice(0, 80);
        if (!title) return sendError(res, 400, '项目名称不能为空。');
        project.title = title;
      }
      if (body.brief !== undefined) project.brief = String(body.brief).trim().slice(0, 8000);
      if (body.voice !== undefined) project.voice = String(body.voice).trim().slice(0, 80) || getTtsConfig().voice;
      if (body.stylePreset !== undefined) {
        if (body.stylePreset !== 'auto' && !STYLE_IDS.includes(body.stylePreset)) return sendError(res, 400, '不支持的视觉风格。');
        project.stylePreset = body.stylePreset;
      }
      if (body.aspectRatio !== undefined) {
        if (!['16:9', '9:16', '1:1'].includes(body.aspectRatio)) return sendError(res, 400, '不支持的画幅。');
        if (project.storyboard && project.storyboard.aspectRatio !== body.aspectRatio) {
          return sendError(res, 409, '修改画幅会改变成片尺寸，请重新生成分镜。');
        }
        project.aspectRatio = body.aspectRatio;
      }
      saveProject(project);
      return sendJson(res, 200, { ok: true, project: publicProject(project) });
    }
    if (method === 'DELETE') {
      if (project.status === 'rendering' || project.status === 'planning') return sendError(res, 409, '任务执行中，暂时不能删除项目。', 'BUSY');
      deleteProject(id);
      return sendJson(res, 200, { ok: true });
    }
  }

  match = /^\/api\/projects\/(prj_[a-f0-9]{12})\/materials$/.exec(pathname);
  if (match && method === 'POST') {
    const project = getProject(match[1]);
    if (!project) return sendError(res, 404, '项目不存在或已删除。');
    if (project.status === 'rendering' || project.status === 'planning') return sendError(res, 409, '任务执行中，暂时不能修改素材。', 'BUSY');
    if (project.materials.length >= 24) return sendError(res, 400, '一个项目最多上传 24 个素材。');
    let originalName;
    try { originalName = decodeURIComponent(String(req.headers['x-file-name'] || 'upload.bin')); } catch { originalName = 'upload.bin'; }
    const material = await saveUploadedMaterial(project, {
      originalName,
      mime: String(req.headers['content-type'] || 'application/octet-stream'),
      stream: req,
    });
    return sendJson(res, 201, { ok: true, material: materialPublicView(project, material), project: publicProject(project) });
  }

  match = /^\/api\/projects\/(prj_[a-f0-9]{12})\/materials\/(mat_[a-f0-9]{12})(\/raw)?$/.exec(pathname);
  if (match) {
    const project = getProject(match[1]);
    if (!project) return sendError(res, 404, '项目不存在或已删除。');
    const material = project.materials.find((item) => item.id === match[2]);
    if (!material) return sendError(res, 404, '素材不存在。');
    if (match[3] && (method === 'GET' || method === 'HEAD')) {
      return streamFile(req, res, materialFilePath(project, material), {
        mime: material.mime || MIME[path.extname(material.storedName).toLowerCase()] || 'application/octet-stream',
        cacheControl: 'private, max-age=60',
      });
    }
    if (method === 'DELETE' && !match[3]) {
      if (project.status === 'rendering' || project.status === 'planning') return sendError(res, 409, '任务执行中，暂时不能修改素材。', 'BUSY');
      deleteMaterial(project, material.id);
      return sendJson(res, 200, { ok: true, project: publicProject(project) });
    }
  }

  match = /^\/api\/projects\/(prj_[a-f0-9]{12})\/storyboard\/(generate|revise)$/.exec(pathname);
  if (match && method === 'POST') {
    const project = getProject(match[1]);
    if (!project) return sendError(res, 404, '项目不存在或已删除。');
    if (project.status === 'rendering' || project.status === 'planning') return sendError(res, 409, '已有任务正在执行，请稍候。', 'BUSY');
    const operation = match[2];
    const body = await readJsonBody(req);
    if (operation === 'generate') {
      if (!project.materials.length) return sendError(res, 400, '请先上传至少一个素材，再让导演开始构思。');
      if (body.title !== undefined) {
        const title = String(body.title).trim().slice(0, 80);
        if (title) project.title = title;
      }
      if (body.brief !== undefined) project.brief = String(body.brief).trim().slice(0, 8000);
      if (body.voice !== undefined) project.voice = String(body.voice).trim().slice(0, 80) || getTtsConfig().voice;
      if (body.stylePreset !== undefined) {
        if (body.stylePreset !== 'auto' && !STYLE_IDS.includes(body.stylePreset)) return sendError(res, 400, '不支持的视觉风格。');
        project.stylePreset = body.stylePreset;
      }
      if (body.aspectRatio !== undefined && ['16:9', '9:16', '1:1'].includes(body.aspectRatio)) project.aspectRatio = body.aspectRatio;
    } else {
      if (!project.storyboard) return sendError(res, 400, '请先生成一版分镜，再提出修改意见。');
      if (!String(body.feedback || '').trim()) return sendError(res, 400, '请填写你对分镜的修改意见。');
    }
    const previousStatus = project.status;
    project.status = 'planning';
    saveProject(project);
    try {
      const mode = ['auto', 'demo', 'llm'].includes(body.mode) ? body.mode : 'auto';
      const result = await generateStoryboard({
        project,
        mode,
        feedback: operation === 'revise' ? String(body.feedback).trim().slice(0, 3000) : null,
        isRevision: operation === 'revise',
      });
      project.status = previousStatus;
      updateStoryboardResult(project, result, { instruction: operation === 'revise' ? String(body.feedback).trim() : null, regenerate: operation === 'generate' });
      return sendJson(res, 200, { ok: true, project: publicProject(project), summary: result.summary });
    } catch (error) {
      const latest = getProject(project.id);
      if (latest) {
        latest.status = latest.storyboard ? 'storyboard_ready' : 'draft';
        latest.lastError = { stage: operation === 'revise' ? 'storyboard-revision' : 'storyboard-generation', message: redact(error.message), at: nowIso() };
        saveProject(latest);
      }
      return sendError(res, error.statusCode || 502, error.message, error.code);
    }
  }

  match = /^\/api\/projects\/(prj_[a-f0-9]{12})\/storyboard$/.exec(pathname);
  if (match && method === 'PUT') {
    const project = getProject(match[1]);
    if (!project) return sendError(res, 404, '项目不存在或已删除。');
    if (project.status === 'rendering' || project.status === 'planning') return sendError(res, 409, '任务执行中，暂时不能编辑分镜。', 'BUSY');
    if (!project.storyboard) return sendError(res, 400, '尚无可编辑的分镜。');
    const body = await readJsonBody(req);
    try {
      const revision = Number(project.storyboard.version || 1) - 1;
      const normalized = normalizeStoryboard(body.storyboard || body, { project, voice: project.voice, aspectRatio: project.aspectRatio, revision });
      normalized.version = Number(project.storyboard.version || 1);
      project.storyboard = normalized;
      project.status = 'storyboard_ready';
      project.lastError = null;
      saveProject(project);
      return sendJson(res, 200, { ok: true, project: publicProject(project) });
    } catch (error) {
      return sendError(res, 400, error.message);
    }
  }

  match = /^\/api\/projects\/(prj_[a-f0-9]{12})\/storyboard\.md$/.exec(pathname);
  if (match && method === 'GET') {
    const project = getProject(match[1]);
    if (!project?.storyboard) return sendError(res, 404, '尚无分镜。');
    const text = storyboardToMarkdown(project);
    res.writeHead(200, {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('storyboard.md')}`,
      'Cache-Control': 'no-store',
    });
    return res.end(text);
  }

  match = /^\/api\/projects\/(prj_[a-f0-9]{12})\/render$/.exec(pathname);
  if (match && method === 'POST') {
    const project = getProject(match[1]);
    if (!project) return sendError(res, 404, '项目不存在或已删除。');
    if (project.status === 'rendering' || project.status === 'planning') return sendError(res, 409, '已有任务正在执行，请稍候。', 'BUSY');
    if (!project.storyboard?.scenes?.length) return sendError(res, 400, '请先生成并确认分镜。');
    if (!project.storyboard.scenes.every((scene) => String(scene.narration || '').trim())) return sendError(res, 400, '每一镜都需要旁白文案才能配音。');
    project.status = 'rendering';
    project.lastError = null;
    project.render = {
      stage: 'queued',
      stageLabel: '已加入导演台，准备配音',
      percent: 1,
      queuedAt: nowIso(),
      events: [{ at: nowIso(), stage: 'queued', message: '已确认分镜，开始生成成片。' }],
    };
    saveProject(project);
    startRender(project.id);
    return sendJson(res, 202, { ok: true, project: publicProject(project) });
  }

  match = /^\/api\/projects\/(prj_[a-f0-9]{12})\/video$/.exec(pathname);
  if (match && (method === 'GET' || method === 'HEAD')) {
    const project = getProject(match[1]);
    if (!project) return sendError(res, 404, '项目不存在或已删除。');
    if (project.status !== 'completed' || !project.render?.outputRelative) return sendError(res, 404, '成片尚未生成。');
    const file = path.resolve(projectDir(project.id), project.render.outputRelative);
    if (!file.startsWith(projectDir(project.id) + path.sep)) return sendError(res, 403, '非法文件路径。');
    const download = url.searchParams.get('download') === '1';
    return streamFile(req, res, file, { mime: 'video/mp4', downloadName: download ? project.render.exportedName || 'video.mp4' : null });
  }

  match = /^\/api\/projects\/(prj_[a-f0-9]{12})\/poster$/.exec(pathname);
  if (match && (method === 'GET' || method === 'HEAD')) {
    const project = getProject(match[1]);
    if (!project) return sendError(res, 404, '项目不存在或已删除。');
    if (!project.render?.posterRelative) return sendError(res, 404, '预览封面尚未生成。');
    const file = path.resolve(projectDir(project.id), project.render.posterRelative);
    if (!file.startsWith(projectDir(project.id) + path.sep)) return sendError(res, 403, '非法文件路径。');
    return streamFile(req, res, file, { mime: 'image/jpeg', cacheControl: 'private, max-age=60' });
  }

  return sendError(res, 404, '接口不存在。');
}

export function createAppServer() {
  initStore();
  return http.createServer(async (req, res) => {
    const started = Date.now();
    let url;
    try {
      url = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);
    } catch {
      return sendError(res, 400, '无效的请求地址。');
    }
    try {
      if (url.pathname.startsWith('/api/')) {
        await handleApi(req, res, url);
      } else if (req.method === 'GET' || req.method === 'HEAD') {
        const requested = url.pathname === '/' ? '/index.html' : url.pathname;
        let decoded;
        try { decoded = decodeURIComponent(requested); } catch { return sendError(res, 400, '无效的路径。'); }
        const file = path.resolve(PUBLIC_DIR, `.${decoded}`);
        if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
        } else {
          streamFile(req, res, file, { mime: MIME[path.extname(file).toLowerCase()], cacheControl: 'no-cache' });
        }
      } else {
        sendError(res, 405, '不支持的请求方法。');
      }
    } catch (error) {
      if (res.headersSent) {
        try { res.end(); } catch { /* ignore */ }
      } else {
        const status = Number(error.statusCode) || 500;
        const message = status >= 500 ? `服务器处理失败：${redact(error.message)}` : redact(error.message);
        sendError(res, status, message, error.code);
      }
      if (!url.pathname.startsWith('/api/projects/') || !url.pathname.endsWith('/materials')) {
        console.error(`[error] ${req.method} ${url.pathname}: ${redact(error.message)}`);
      }
    } finally {
      resultLog(req, res, url, started);
    }
  });
}

function resultLog(req, res, url, started) {
  if (!url.pathname.startsWith('/api/')) return;
  const elapsed = Date.now() - started;
  if (elapsed > 600 || res.statusCode >= 400) console.log(`[${new Date().toISOString()}] ${req.method} ${url.pathname} ${res.statusCode} ${elapsed}ms`);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === path.resolve(process.argv[1]).toLowerCase();
if (isMain) {
  const server = createAppServer();
  server.listen(PORT, HOST, () => {
    console.log(`织影 · AI教学视频导演已启动：http://${HOST}:${PORT}`);
    const hf = publicSkillStatus();
    const tts = getTtsConfig();
    console.log(`HyperFrames skill: ${hf.installed ? `已加载（CLI ${hf.cliVersion}）` : '未找到'} | TTS: ${tts.configured ? `${tts.model} / ${tts.voice}` : '未配置'}`);
  });
  server.on('error', (error) => {
    console.error(`启动失败：${redact(error.message)}`);
    process.exitCode = 1;
  });
}
