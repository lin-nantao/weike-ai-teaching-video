import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, PROJECTS_DIR, SETTINGS_FILE } from './config.js';
import { STYLE_IDS } from './styles.js';
import { ensureDir, newId, nowIso, readJson, sanitizeFilename, writeJson } from './util.js';

const DEFAULT_SETTINGS = {
  llm: {
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    apiKey: '',
    vision: false,
  },
};

export function initStore() {
  ensureDir(DATA_DIR);
  ensureDir(PROJECTS_DIR);
}

export function projectDir(id) {
  if (!/^prj_[a-f0-9]{12}$/.test(String(id))) throw new Error('Invalid project id');
  return path.join(PROJECTS_DIR, id);
}

export function projectFile(id) {
  return path.join(projectDir(id), 'project.json');
}

export function materialDir(id) {
  return path.join(projectDir(id), 'materials');
}

export function getProject(id) {
  return readJson(projectFile(id), null);
}

export function saveProject(project) {
  project.updatedAt = nowIso();
  writeJson(projectFile(project.id), project);
  return project;
}

export function listProjects() {
  if (!fs.existsSync(PROJECTS_DIR)) return [];
  const items = [];
  for (const entry of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^prj_[a-f0-9]{12}$/.test(entry.name)) continue;
    const project = readJson(path.join(PROJECTS_DIR, entry.name, 'project.json'), null);
    if (project) items.push(project);
  }
  return items.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export function createProject({ title, brief = '', voice, aspectRatio = '16:9', stylePreset = 'auto' }) {
  const id = newId('prj');
  const timestamp = nowIso();
  const project = {
    id,
    title: String(title || '').trim() || '未命名影片',
    brief: String(brief || '').trim(),
    voice: String(voice || '').trim(),
    aspectRatio: ['16:9', '9:16', '1:1'].includes(aspectRatio) ? aspectRatio : '16:9',
    stylePreset: STYLE_IDS.includes(stylePreset) ? stylePreset : 'auto',
    createdAt: timestamp,
    updatedAt: timestamp,
    status: 'draft',
    materials: [],
    storyboard: null,
    versions: [],
    currentVersion: 0,
    lastGeneration: null,
    render: null,
    lastError: null,
  };
  ensureDir(path.join(projectDir(id), 'materials'));
  saveProject(project);
  return project;
}

export function deleteProject(id) {
  const dir = projectDir(id);
  if (!fs.existsSync(dir)) return false;
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

export function materialFilePath(project, material) {
  return path.join(projectDir(project.id), 'materials', path.basename(material.storedName));
}

export function addMaterial(project, material) {
  project.materials.push(material);
  saveProject(project);
  return material;
}

export function removeMaterial(project, materialId) {
  const index = project.materials.findIndex((item) => item.id === materialId);
  if (index < 0) return null;
  const [removed] = project.materials.splice(index, 1);
  saveProject(project);
  return removed;
}

export function newMaterialNames(originalName) {
  const id = newId('mat');
  const safe = sanitizeFilename(originalName);
  const ext = path.extname(safe).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 12);
  return { id, storedName: `${id}${ext}` };
}

export function getSettingsRaw() {
  const saved = readJson(SETTINGS_FILE, {}) || {};
  return {
    llm: { ...DEFAULT_SETTINGS.llm, ...(saved.llm || {}) },
  };
}

export function saveSettingsRaw(settings) {
  writeJson(SETTINGS_FILE, settings);
  return settings;
}
