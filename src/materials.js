import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { COURSEWARE_SCRIPT, FFPROBE_BIN, findCoursewarePython, redact } from './config.js';
import { materialDir, materialFilePath, newMaterialNames, projectDir, saveProject } from './store.js';
import { ensureDir, nowIso, sanitizeFilename } from './util.js';

const execFileAsync = promisify(execFile);
const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
const MAX_EXCERPT_CHARS = 14000;

const EXT_KIND = {
  txt: 'text', md: 'text', markdown: 'text', csv: 'text', tsv: 'text', json: 'text', yaml: 'text', yml: 'text',
  srt: 'text', vtt: 'text', html: 'text', htm: 'text', xml: 'text', log: 'text',
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', bmp: 'image', tif: 'image', tiff: 'image', svg: 'image', avif: 'image',
  mp4: 'video', mov: 'video', webm: 'video', m4v: 'video', mkv: 'video', avi: 'video',
  mp3: 'audio', wav: 'audio', m4a: 'audio', aac: 'audio', flac: 'audio', ogg: 'audio', opus: 'audio', wma: 'audio',
  pdf: 'document', doc: 'document', docx: 'document', ppt: 'document', pptx: 'document', xls: 'document', xlsx: 'document',
};

const MIME_KINDS = [
  [/^text\//i, 'text'], [/^image\//i, 'image'], [/^video\//i, 'video'], [/^audio\//i, 'audio'],
  [/^application\/pdf$/i, 'document'],
];

export function classifyMaterial(filename, mime = '') {
  const ext = path.extname(filename).toLowerCase().replace('.', '');
  if (EXT_KIND[ext]) return EXT_KIND[ext];
  for (const [pattern, kind] of MIME_KINDS) if (pattern.test(mime)) return kind;
  return 'other';
}

async function probeMedia(filePath) {
  if (!fs.existsSync(FFPROBE_BIN)) return {};
  try {
    const { stdout } = await execFileAsync(FFPROBE_BIN, [
      '-v', 'error', '-show_entries', 'format=duration,size:stream=codec_type,codec_name,width,height,duration',
      '-of', 'json', filePath,
    ], { timeout: 15000, windowsHide: true, maxBuffer: 512 * 1024 });
    const data = JSON.parse(stdout || '{}');
    const streams = Array.isArray(data.streams) ? data.streams : [];
    const video = streams.find((item) => item.codec_type === 'video');
    const audio = streams.find((item) => item.codec_type === 'audio');
    const duration = Number(data.format?.duration ?? video?.duration ?? audio?.duration);
    const result = {};
    if (Number.isFinite(duration) && duration > 0) result.duration = Math.round(duration * 1000) / 1000;
    if (video) {
      if (Number.isFinite(Number(video.width))) result.width = Number(video.width);
      if (Number.isFinite(Number(video.height))) result.height = Number(video.height);
      if (video.codec_name) result.videoCodec = video.codec_name;
    }
    if (audio) {
      result.hasAudio = true;
      if (audio.codec_name) result.audioCodec = audio.codec_name;
    }
    return result;
  } catch {
    return {};
  }
}

function readTextExcerpt(filePath) {
  const chunks = [];
  let total = 0;
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(64 * 1024);
    while (total < 1024 * 1024) {
      const count = fs.readSync(fd, buffer, 0, buffer.length, total);
      if (!count) break;
      chunks.push(Buffer.from(buffer.subarray(0, count)));
      total += count;
    }
  } finally {
    fs.closeSync(fd);
  }
  let text = Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '').replace(/\u0000/g, '');
  const replacementRatio = (text.match(/\uFFFD/g) || []).length / Math.max(text.length, 1);
  if (replacementRatio > 0.08) return { excerpt: '', characterCount: 0 };
  text = text.replace(/\r\n/g, '\n').trim();
  return { excerpt: text.slice(0, MAX_EXCERPT_CHARS), characterCount: text.length };
}

export async function analyzeMaterial(file, { originalName, mime, size, id, storedName }) {
  const kind = classifyMaterial(originalName, mime);
  const material = {
    id,
    originalName,
    storedName,
    mime: mime || 'application/octet-stream',
    ext: path.extname(originalName).slice(1).toLowerCase(),
    size,
    kind,
    createdAt: nowIso(),
    metadata: {},
    excerpt: '',
  };
  if (kind === 'text') {
    const { excerpt, characterCount } = readTextExcerpt(file);
    material.excerpt = excerpt;
    material.characterCount = characterCount;
  } else if (kind === 'image' || kind === 'video' || kind === 'audio') {
    material.metadata = await probeMedia(file);
  } else if (kind === 'document' && ['pptx', 'pdf', 'docx'].includes(material.ext)) {
    const scratch = `${file}.extract-assets`;
    try {
      const { stdout } = await execFileAsync(findCoursewarePython(), [
        COURSEWARE_SCRIPT, '--input', file, '--type', material.ext, '--assets-dir', scratch,
      ], { timeout: 90000, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
      const extracted = JSON.parse(stdout || '{}');
      material.extractor = `courseware-${material.ext}`;
      material.documentTitle = extracted.title || originalName;
      material.pageCount = Number(extracted.pageCount) || 0;
      material.sections = Array.isArray(extracted.sections) ? extracted.sections : [];
      material.excerpt = material.sections.map((section) => `【第 ${section.index} 页 · ${section.title}】\n${section.text}`).join('\n\n').slice(0, 52000);
      material.characterCount = Number(extracted.charCount) || material.excerpt.length;
      material.metadata = { ...(material.metadata || {}), pageCount: material.pageCount, extractor: material.extractor };
      material._derivedImages = Array.isArray(extracted.images) ? extracted.images : [];
    } catch (error) {
      material.extractionError = redact(error?.stderr?.trim() || error.message).slice(0, 500);
      material.excerpt = '';
      material.characterCount = 0;
      material.sections = [];
    }
  }
  return material;
}

export async function saveUploadedMaterial(project, { originalName, mime, stream }) {
  const safeName = sanitizeFilename(originalName || 'upload.bin');
  const { id, storedName } = newMaterialNames(safeName);
  const dir = ensureDir(materialDir(project.id));
  const target = path.join(dir, storedName);
  const temporary = `${target}.part`;
  const output = fs.createWriteStream(temporary, { flags: 'wx' });
  let bytes = 0;
  try {
    for await (const chunk of stream) {
      bytes += chunk.length;
      if (bytes > MAX_UPLOAD_BYTES) {
        const error = new Error('单个素材不能超过 200 MB。');
        error.statusCode = 413;
        throw error;
      }
      if (!output.write(chunk)) await once(output, 'drain');
    }
    output.end();
    await once(output, 'finish');
    fs.renameSync(temporary, target);
  } catch (error) {
    output.destroy();
    try { fs.rmSync(temporary, { force: true }); } catch { /* ignore */ }
    throw error;
  }
  if (bytes === 0) {
    fs.rmSync(target, { force: true });
    const error = new Error('素材文件为空。');
    error.statusCode = 400;
    throw error;
  }
  const material = await analyzeMaterial(target, {
    originalName: safeName,
    mime: String(mime || 'application/octet-stream').split(';')[0].trim(),
    size: bytes,
    id,
    storedName,
  });
  const derivedImages = material._derivedImages || [];
  delete material._derivedImages;
  project.materials.push(material);
  if (derivedImages.length) {
    const baseName = path.basename(safeName, path.extname(safeName));
    let added = 0;
    for (const image of derivedImages) {
      if (added >= 24) break;
      try {
        if (!fs.existsSync(image.path)) continue;
        const names = newMaterialNames(`课件图示.${image.ext}`);
        const destination = path.join(dir, names.storedName);
        fs.renameSync(image.path, destination);
        const derived = {
          id: names.id,
          originalName: `${baseName}·图示${added + 1}.${image.ext}`,
          storedName: names.storedName,
          mime: image.mime || 'image/png',
          ext: image.ext,
          size: fs.statSync(destination).size,
          kind: 'image',
          createdAt: nowIso(),
          metadata: { width: image.width, height: image.height, ...(image.page ? { sourcePage: image.page } : {}) },
          excerpt: '',
          derivedFrom: material.id,
        };
        project.materials.push(derived);
        added += 1;
      } catch {
        // A malformed embedded picture never invalidates an otherwise useful courseware file.
      }
    }
    material.derivedImageCount = added;
  }
  try { fs.rmSync(`${target}.extract-assets`, { recursive: true, force: true }); } catch { /* ignore */ }
  saveProject(project);
  return material;
}

export function deleteMaterial(project, materialId) {
  const index = project.materials.findIndex((item) => item.id === materialId);
  if (index < 0) return false;
  const [material] = project.materials.splice(index, 1);
  try {
    const file = materialFilePath(project, material);
    if (fs.existsSync(file)) fs.rmSync(file, { force: true });
  } catch (error) {
    project.materials.splice(index, 0, material);
    throw new Error(`无法删除素材文件：${redact(error.message)}`);
  }
  saveProject(project);
  return true;
}

export function buildMaterialManifest(project) {
  return project.materials.map((material) => ({
    id: material.id,
    name: material.originalName,
    kind: material.kind,
    mime: material.mime,
    size: material.size,
    ...(material.excerpt ? {
      characters: material.characterCount,
      excerpt: material.excerpt,
      ...(material.kind === 'document' ? {
        documentTitle: material.documentTitle || material.originalName,
        pageCount: material.pageCount || 0,
        pages: (material.sections || []).map((section) => ({ index: section.index, title: section.title, text: section.text, ...(section.notes ? { notes: section.notes } : {}) })),
      } : {}),
    } : {}),
    ...(material.derivedFrom ? { derivedFrom: material.derivedFrom, illustration: true } : {}),
    ...(material.extractionError ? { extractionError: material.extractionError } : {}),
    ...(Object.keys(material.metadata || {}).length ? { metadata: material.metadata } : {}),
  }));
}

export function materialPublicView(project, material) {
  return {
    ...material,
    url: `/api/projects/${project.id}/materials/${material.id}/raw`,
  };
}
