import fs from 'node:fs';
import { getTtsConfig, redact } from './config.js';
import { chatCompletion, resolveLlmConfig } from './llm.js';
import { loadSkillContext } from './skills.js';
import { PATTERN_IDS, PATTERN_META, STYLE_IDS, STYLE_PRESETS } from './styles.js';
import { materialFilePath } from './store.js';
import { clampNumber, round, truncate } from './util.js';

export const ASPECTS = {
  '16:9': { width: 1920, height: 1080, label: '横屏 16:9' },
  '9:16': { width: 1080, height: 1920, label: '竖屏 9:16' },
  '1:1': { width: 1080, height: 1080, label: '方形 1:1' },
};

const HEX = /^#[0-9a-f]{6}$/i;
const LAYOUTS = new Set(['left', 'center', 'bottom-left']);
const MOTIONS = new Set(['fade-up', 'slide-left', 'zoom-in']);
export const MAX_STORYBOARD_SCENES = 12;
const COMPACT_TARGET_SCENES = 10;
const STYLE_ALIASES = [
  [/chalk|黑板|板书|粉笔/i, 'chalk'],
  [/blueprint|蓝图|工程|科技/i, 'blueprint'],
  [/editorial|杂志|编辑|社论|人文|电影感/i, 'editorial'],
  [/notebook|手账|笔记|可爱/i, 'notebook'],
  [/papercraft|拼贴|纸艺|手工/i, 'papercraft'],
  [/neonlab|霓虹|赛博|未来|前沿/i, 'neonlab'],
  [/campus|校园|波普|活力|明亮/i, 'campus'],
];
const PATTERN_BY_STYLE = {
  chalk: ['hook', 'formula', 'process', 'compare', 'image_explain', 'summary'],
  blueprint: ['hook', 'process', 'formula', 'compare', 'image_explain', 'summary'],
  editorial: ['hook', 'concept', 'compare', 'image_explain', 'summary', 'example'],
  notebook: ['hook', 'concept', 'image_explain', 'example', 'process', 'summary'],
  papercraft: ['hook', 'concept', 'process', 'compare', 'image_explain', 'summary'],
  neonlab: ['hook', 'process', 'concept', 'formula', 'image_explain', 'summary'],
  campus: ['hook', 'concept', 'process', 'compare', 'example', 'summary'],
};
const CALL_OUT_COORDS = [[68, 30], [35, 58], [70, 68], [52, 44]];

function hashString(value) {
  let hash = 2166136261;
  for (const char of String(value)) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function asHex(value) {
  return typeof value === 'string' && HEX.test(value.trim()) ? value.trim().toLowerCase() : null;
}

function cleanText(value) {
  return String(value ?? '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function unwrapStoryboard(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  if (raw.storyboard && typeof raw.storyboard === 'object') return raw.storyboard;
  if (raw.data && typeof raw.data === 'object' && Array.isArray(raw.data.scenes)) return raw.data;
  return raw;
}

function styleFromText(value) {
  const text = String(value || '').trim().toLowerCase();
  if (!text) return null;
  if (STYLE_IDS.includes(text)) return text;
  for (const [pattern, id] of STYLE_ALIASES) if (pattern.test(text)) return id;
  return null;
}

export function chooseAutoStyle(project) {
  const text = `${project.title || ''} ${project.brief || ''}`.toLowerCase();
  const seed = hashString(`${project.title}|${project.brief}|${project.versions?.length || 0}`);
  const pick = (items) => items[seed % items.length];
  if (/(人工智能|编程|信息科技|信息技术|网络|算法|数据|计算机|机器人|芯片|传感器|\bai\b|python|代码)/i.test(text)) return pick(['neonlab', 'blueprint']);
  if (/(语文|英语|历史|政治|文学|诗歌|阅读|写作|作文|文化|哲学|地理人文)/i.test(text)) return pick(['editorial', 'papercraft']);
  if (/(数学|物理|化学|生物|地理|函数|极限|几何|公式|方程|定理|定律|实验|电路|力学|导数|概率)/i.test(text)) return pick(['blueprint', 'chalk', 'notebook']);
  if (/(小学|一年级|二年级|三年级|四年级|五年级|六年级|低年级|通识|自然|科学|美术|音乐)/i.test(text)) return pick(['campus', 'notebook', 'papercraft']);
  return pick(STYLE_IDS.filter((id) => id !== 'chalk'));
}

function resolveStyleId(project, rawStyle, revision = 0) {
  const proposed = styleFromText(rawStyle);
  if (revision > 0 && proposed) return proposed;
  if (STYLE_IDS.includes(project.stylePreset)) return project.stylePreset;
  return proposed || chooseAutoStyle(project);
}

function matchMaterial(project, value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const wanted = value.trim();
  return project.materials.find((item) => item.id === wanted)
    || project.materials.find((item) => item.originalName === wanted)
    || project.materials.find((item) => item.id.endsWith(wanted))
    || null;
}

function stringList(value, max) {
  if (Array.isArray(value)) return value.map((item) => cleanText(typeof item === 'string' ? item : item?.text || item?.title || '')).filter(Boolean).slice(0, max);
  if (typeof value === 'string') return value.split(/\n|；|;/).map(cleanText).filter(Boolean).slice(0, max);
  return [];
}

function normalizePoints(value, max = 4) {
  const source = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/\n|[；;]/) : [];
  const points = [];
  for (const item of source) {
    let text = '';
    if (typeof item === 'string') text = item;
    else if (item && typeof item === 'object') {
      const head = cleanText(item.title || item.label || item.term || '');
      const body = cleanText(item.text || item.detail || item.description || item.definition || '');
      text = head && body && head !== body ? `${head}：${body}` : head || body;
    }
    text = truncate(cleanText(text), 120);
    if (text) points.push(text);
    if (points.length >= max) break;
  }
  return points;
}

function splitClauses(text, max = 4, limit = 26) {
  const clean = cleanText(text).replace(/^\s*(?:[-*+•]|\d+[.、)])\s*/gm, '');
  const pieces = clean.split(/[。！？!?；;\n]|(?<=[，,])\s*/).map((item) => item.trim()).filter((item) => item.length >= 2);
  const unique = [...new Set(pieces)];
  const out = [];
  for (const piece of unique) {
    if (out.length >= max) break;
    out.push(truncate(piece.replace(/^[，,、：:]+|[，,、。；;：:]+$/g, ''), limit));
  }
  return out.filter(Boolean);
}

function normalizeSteps(value, fallbackText, max = 4) {
  const raw = Array.isArray(value) ? value : [];
  const steps = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const text = cleanText(item);
      if (!text) continue;
      const colon = text.search(/[：:]/);
      if (colon > 0) steps.push({ title: truncate(text.slice(0, colon), 22), detail: truncate(text.slice(colon + 1), 90) });
      else steps.push({ title: truncate(text, 28), detail: '' });
    } else if (item && typeof item === 'object') {
      const title = cleanText(item.title || item.label || item.name || item.step || '');
      const detail = cleanText(item.detail || item.text || item.description || '');
      if (title || detail) steps.push({ title: truncate(title || detail, 28), detail: truncate(title ? detail : '', 90) });
    }
    if (steps.length >= max) break;
  }
  if (steps.length < 2) {
    for (const clause of splitClauses(fallbackText, max, 34)) {
      if (!steps.some((step) => step.title === clause)) steps.push({ title: clause, detail: '' });
      if (steps.length >= max) break;
    }
  }
  return steps.slice(0, max);
}

function normalizeSide(raw, fallbackItems) {
  const side = raw && typeof raw === 'object' ? raw : {};
  const items = normalizePoints(side.items || side.points || [], 4);
  return {
    title: truncate(cleanText(side.title || side.label || side.name || '') || '要点', 24),
    items: items.length ? items : fallbackItems,
  };
}

function normalizeCompare(raw, fallbackText, fallbackTitle) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const clauses = splitClauses(fallbackText, 4, 24);
  const half = Math.max(1, Math.ceil(clauses.length / 2));
  const half1 = clauses.slice(0, half);
  const half2 = clauses.slice(half);
  const left = normalizeSide(source.left || source.a, half1.length ? half1 : [`围绕${fallbackTitle}`]);
  const right = normalizeSide(source.right || source.b, half2.length ? half2 : ['联系另一概念', '用自己的话对比']);
  if (!left.items.length) left.items = ['核心特点'];
  if (!right.items.length) right.items = ['易混点'];
  return { left, right };
}

function normalizeCallouts(raw, { points, narration, material, pattern }) {
  const callouts = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const label = truncate(cleanText(item.label || item.title || ''), 14);
      const text = truncate(cleanText(item.text || item.detail || item.description || ''), 62);
      if (!label && !text) continue;
      callouts.push({
        x: clampNumber(item.x, 6, 94, CALL_OUT_COORDS[callouts.length % CALL_OUT_COORDS.length][0]),
        y: clampNumber(item.y, 8, 90, CALL_OUT_COORDS[callouts.length % CALL_OUT_COORDS.length][1]),
        label: label || `观察 ${callouts.length + 1}`,
        text: text || label,
      });
      if (callouts.length >= 4) break;
    }
  }
  if (!callouts.length && pattern === 'image_explain' && material) {
    const texts = points.length ? points : splitClauses(narration, 3, 24);
    texts.slice(0, 3).forEach((text, index) => {
      const [x, y] = CALL_OUT_COORDS[index % CALL_OUT_COORDS.length];
      callouts.push({ x, y, label: `观察 ${index + 1}`, text: truncate(text, 50) });
    });
  }
  return callouts;
}

function fallbackPalette(style) {
  const c = style.colors;
  return { name: style.name, background: c.bg, foreground: c.ink, accent: c.accent };
}

function normalizePalette(raw, style) {
  const base = fallbackPalette(style);
  if (!raw || typeof raw !== 'object') return base;
  return {
    name: typeof raw.name === 'string' ? truncate(raw.name, 24) : base.name,
    background: asHex(raw.background) || base.background,
    foreground: asHex(raw.foreground) || base.foreground,
    accent: asHex(raw.accent) || base.accent,
  };
}

function normalizeKnowledgePoints(raw, rawScenes, project) {
  const source = Array.isArray(raw) ? raw : [];
  const points = [];
  for (const item of source) {
    if (points.length >= 6) break;
    if (typeof item === 'string') {
      const text = cleanText(item);
      if (text) points.push({ id: `kp-${points.length + 1}`, title: truncate(titleFromSentence(text, '知识点'), 28), explanation: truncate(text, 180), example: '' });
    } else if (item && typeof item === 'object') {
      const title = cleanText(item.title || item.name || item.concept || '');
      const explanation = cleanText(item.explanation || item.description || item.text || item.content || '');
      if (!title && !explanation) continue;
      points.push({
        id: `kp-${points.length + 1}`,
        title: truncate(title || titleFromSentence(explanation, '知识点'), 28),
        explanation: truncate(explanation || title, 220),
        example: truncate(cleanText(item.example || item.application || item.commonMistake || ''), 150),
      });
    }
  }
  if (!points.length) {
    rawScenes.slice(0, 3).forEach((scene) => {
      const text = cleanText(scene.narration || scene.onScreenText);
      if (!text) return;
      points.push({ id: `kp-${points.length + 1}`, title: truncate(cleanText(scene.onScreenText) || titleFromSentence(text, '知识点'), 28), explanation: truncate(text, 180), example: '' });
    });
  }
  if (!points.length) points.push({ id: 'kp-1', title: truncate(project.title || '核心知识', 28), explanation: truncate(project.brief || '理解并讲清本节课的核心知识。', 180), example: '' });
  return points;
}

function inferPattern(raw, index, material) {
  const requested = styleFromPattern(raw.pattern ?? raw.visual?.pattern ?? raw.teachingPattern);
  if (requested) return requested;
  const cycle = ['hook', 'concept', 'process', 'compare', 'image_explain', 'summary'];
  if (index === 0) return 'hook';
  if (material?.kind === 'image' && index >= 2 && index <= 4) return 'image_explain';
  return cycle[index % cycle.length] || 'concept';
}

function styleFromPattern(value) {
  const id = String(value || '').trim().toLowerCase();
  return PATTERN_IDS.includes(id) ? id : null;
}

const PATTERN_KEEP_PRIORITY = { hook: 10, summary: 10, image_explain: 9, concept: 8, process: 8, formula: 8, compare: 7, example: 7 };

function appendUnique(target, values, max) {
  for (const value of values || []) {
    if (target.length >= max) break;
    if (!target.some((existing) => JSON.stringify(existing) === JSON.stringify(value))) target.push(value);
  }
  return target;
}

function mergeDroppedScene(target, dropped) {
  // Preserve the dropped scene's explanation as spoken prose without letting
  // one microphone turn grow beyond a comfortable teaching beat.
  if (dropped.narration && !target.narration.includes(dropped.narration)) {
    const separator = /[。！？!?；;]$/.test(target.narration) ? '' : '。';
    const combined = `${target.narration}${separator}${dropped.narration}`;
    target.narration = truncate(combined, 380);
  }
  const visual = target.visual;
  const extra = dropped.visual || {};
  const points = visual.points || [];
  appendUnique(points, extra.points || [], 4);
  if (['process', 'example'].includes(target.pattern) && extra.steps?.length) {
    visual.steps = visual.steps || [];
    for (const step of extra.steps) {
      if (visual.steps.length >= 4) break;
      if (!visual.steps.some((existing) => existing.title === step.title)) visual.steps.push(step);
    }
  } else if (extra.steps?.length) {
    appendUnique(points, extra.steps.map((step) => step.title), 4);
  }
  if (target.pattern === 'compare' && extra.compare?.left?.items?.length) {
    visual.compare.left.items = appendUnique(visual.compare.left.items || [], extra.compare.left.items || [], 4);
    visual.compare.right.items = appendUnique(visual.compare.right.items || [], extra.compare.right.items || [], 4);
  } else if (extra.compare?.left?.items?.length) {
    appendUnique(points, [...(extra.compare.left.items || []), ...(extra.compare.right.items || [])], 4);
  }
  if (target.pattern === 'image_explain' && extra.callouts?.length) {
    visual.callouts = visual.callouts || [];
    for (const callout of extra.callouts) {
      if (visual.callouts.length >= 4) break;
      if (!visual.callouts.some((existing) => existing.label === callout.label && existing.text === callout.text)) visual.callouts.push(callout);
    }
  } else if (extra.callouts?.length) {
    appendUnique(points, extra.callouts.map((item) => `${item.label}：${item.text}`), 4);
  }
  if (!visual.formula && extra.formula) visual.formula = extra.formula;
  visual.points = points;
  target.duration = round(Math.min(24, Math.max(target.duration, target.duration + Math.min(1.5, Number(dropped.duration || 0) * 0.3))), 1);
}

/**
 * A single micro-lesson should stay focused. When a planner ignores the soft
 * target and emits more than the hard limit, do not fail the whole generation
 * and do not simply truncate the tail: keep the opening and closing beats,
 * guarantee coverage of every knowledge point, prefer different visual
 * explanations, then fold repeated beats into a retained scene for that point.
 */
function compactNormalizedScenes(inputScenes) {
  const originalCount = inputScenes.length;
  if (originalCount <= MAX_STORYBOARD_SCENES) return { scenes: inputScenes, compaction: null };
  const scenes = structuredClone(inputScenes);
  const last = scenes.length - 1;
  const kept = new Set([0, last]);
  const targetCount = Math.min(COMPACT_TARGET_SCENES, MAX_STORYBOARD_SCENES);
  const coverage = () => new Set([...kept].map((index) => scenes[index].pattern));
  const knowledgePointIds = [...new Set(scenes.map((scene) => scene.knowledgePointId).filter(Boolean))];
  for (const kpId of knowledgePointIds) {
    if (kept.size >= targetCount) break;
    if ([...kept].some((index) => scenes[index].knowledgePointId === kpId)) continue;
    const covered = coverage();
    const candidates = scenes.map((scene, index) => ({ scene, index })).filter(({ scene, index }) => !kept.has(index) && scene.knowledgePointId === kpId);
    candidates.sort((a, b) => {
      const score = (item) => (PATTERN_KEEP_PRIORITY[item.scene.pattern] || 0) + (covered.has(item.scene.pattern) ? 0 : 4);
      return score(b) - score(a) || a.index - b.index;
    });
    if (candidates[0]) kept.add(candidates[0].index);
  }
  while (kept.size < targetCount) {
    const covered = coverage();
    const candidates = scenes.map((scene, index) => ({ scene, index })).filter(({ index }) => !kept.has(index));
    if (!candidates.length) break;
    candidates.sort((a, b) => {
      const score = (item) => {
        const shared = [...kept].filter((index) => scenes[index].pattern === item.scene.pattern).length;
        return (PATTERN_KEEP_PRIORITY[item.scene.pattern] || 0) + (covered.has(item.scene.pattern) ? 0 : 5) - shared * 1.2;
      };
      return score(b) - score(a) || a.index - b.index;
    });
    kept.add(candidates[0].index);
  }
  const keptIndices = [...kept].sort((a, b) => a - b);
  const result = keptIndices.map((index) => scenes[index]);
  const byOriginalIndex = new Map(keptIndices.map((originalIndex, resultIndex) => [originalIndex, result[resultIndex]]));
  const dropped = [];
  scenes.forEach((scene, index) => {
    if (kept.has(index)) return;
    const candidates = keptIndices.filter((keptIndex) => scenes[keptIndex].knowledgePointId === scene.knowledgePointId);
    const pool = candidates.length ? candidates : keptIndices.slice(1, -1);
    const chosenIndex = [...pool].sort((a, b) => {
      const samePatternA = scenes[a].pattern === scene.pattern ? 1 : 0;
      const samePatternB = scenes[b].pattern === scene.pattern ? 1 : 0;
      return samePatternB - samePatternA || Math.abs(a - index) - Math.abs(b - index);
    })[0];
    const target = byOriginalIndex.get(chosenIndex) || result[0];
    mergeDroppedScene(target, scene);
    dropped.push({ title: scene.title, pattern: scene.pattern, mergedInto: target.title });
  });
  result.forEach((scene, index) => { scene.id = `scene-${index + 1}`; });
  return {
    scenes: result,
    compaction: {
      originalCount,
      finalCount: result.length,
      mergedCount: dropped.length,
      targetCount,
      reason: 'single-micro-lesson-focus',
      droppedTitles: dropped.map((item) => item.title),
    },
  };
}

/**
 * Convert untrusted planner output into the strict teaching-storyboard schema.
 * All text is treated as data, all colors are validated and every asset reference
 * must resolve to an uploaded / extracted material.
 */
export function normalizeStoryboard(rawInput, { project, voice, aspectRatio, revision = 0 }) {
  const raw = unwrapStoryboard(rawInput);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('分镜结果不是有效的 JSON 对象。');
  const rawScenes = Array.isArray(raw.scenes) ? raw.scenes : Array.isArray(raw.shots) ? raw.shots : [];
  if (!rawScenes.length) throw new Error('分镜结果缺少 scenes 数组。');
  const ratioKey = ASPECTS[aspectRatio] ? aspectRatio : (ASPECTS[project.aspectRatio] ? project.aspectRatio : '16:9');
  const dims = ASPECTS[ratioKey];
  const tts = getTtsConfig();
  const chosenVoice = String(voice || project.voice || tts.voice).trim() || tts.voice;
  const styleId = resolveStyleId(project, raw.stylePreset ?? raw.style ?? raw.theme, revision);
  const style = STYLE_PRESETS[styleId];
  const visuals = project.materials.filter((item) => item.kind === 'image' || item.kind === 'video');
  const images = project.materials.filter((item) => item.kind === 'image');
  const audioMaterials = project.materials.filter((item) => item.kind === 'audio');
  const knowledgePoints = normalizeKnowledgePoints(raw.knowledgePoints ?? raw.knowledge_points ?? raw.objectives, rawScenes, project);
  let visualCursor = 0;

  const mappedScenes = rawScenes.map((source, index) => {
    const item = source && typeof source === 'object' ? source : {};
    const visual = item.visual && typeof item.visual === 'object' ? item.visual : {};
    let material = matchMaterial(project, visual.materialId ?? item.materialId ?? item.assetId);
    let type = String(visual.type || item.type || '').toLowerCase();
    if (material && !['image', 'video'].includes(material.kind)) material = null;
    let pattern = inferPattern(item, index, material);
    if (pattern === 'image_explain') {
      // Prefer a real illustration; if the planner referenced a video, look for an image.
      if (!material || material.kind !== 'image') {
        const nextImage = images[visualCursor % Math.max(1, images.length)] || null;
        if (nextImage) { material = nextImage; visualCursor += 1; type = 'image'; }
        else { pattern = 'concept'; material = null; type = 'typographic'; }
      }
    }
    if (!material && ['image', 'video'].includes(type) && visuals.length) {
      material = visuals[visualCursor % visuals.length];
      visualCursor += 1;
    }
    if (material) type = material.kind;
    else type = 'typographic';
    if (pattern === 'image_explain' && material?.kind !== 'image') { pattern = 'concept'; material = null; type = 'typographic'; }
    const palette = normalizePalette(visual.palette || item.palette, style);
    const fallbackTitle = material ? material.originalName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') : (PATTERN_META[pattern]?.label || `第 ${index + 1} 帧`);
    const onScreenText = truncate(cleanText(item.onScreenText ?? item.title ?? item.headline ?? visual.onScreenText) || fallbackTitle, 42);
    let narration = cleanText(item.narration ?? item.voiceover ?? item.voiceOver ?? item.script).replace(/^["“]|["”]$/g, '');
    if (!narration) narration = onScreenText;
    narration = truncate(narration, 420);
    const subtitle = truncate(cleanText(item.subtitle ?? item.subtext ?? item.caption ?? item.kicker ?? visual.caption), 110);
    const layoutRaw = String(visual.layout || item.layout || '').toLowerCase();
    const motionRaw = String(visual.motion || item.motion || '').toLowerCase();
    let points = normalizePoints(visual.points ?? item.points ?? item.bullets ?? item.keyPoints, 4);
    const fallbackClauses = splitClauses(narration, 4, 30);
    if (!points.length && !['hook', 'image_explain'].includes(pattern)) points = fallbackClauses.slice(0, 3);
    if (['concept', 'formula', 'summary', 'example'].includes(pattern) && points.length < 2 && fallbackClauses.length >= 2) points = fallbackClauses.slice(0, 3);
    const steps = ['process', 'example'].includes(pattern)
      ? normalizeSteps(visual.steps ?? item.steps ?? item.process, narration, 4)
      : normalizeSteps(visual.steps ?? [], '', 3);
    const compare = pattern === 'compare' ? normalizeCompare(visual.compare ?? item.compare, narration, onScreenText) : { left: { title: '', items: [] }, right: { title: '', items: [] } };
    const callouts = normalizeCallouts(visual.callouts ?? item.callouts, { points, narration, material, pattern });
    const kpRef = matchKnowledgePoint(item.knowledgePointId ?? visual.knowledgePointId, knowledgePoints) || knowledgePoints[index % knowledgePoints.length];
    const duration = round(clampNumber(item.duration ?? item.seconds, 1.2, 24, 5), 1);
    return {
      id: `scene-${index + 1}`,
      title: truncate(cleanText(item.sceneTitle ?? item.scene_title ?? item.name ?? item.title) || PATTERN_META[pattern].label, 40),
      pattern,
      knowledgePointId: kpRef?.id || null,
      duration,
      narration,
      onScreenText,
      subtitle,
      visual: {
        type,
        materialId: material?.id || null,
        layout: LAYOUTS.has(layoutRaw) ? layoutRaw : (['center', 'left', 'left'][index % 3]),
        motion: MOTIONS.has(motionRaw) ? motionRaw : ['zoom-in', 'fade-up', 'slide-left'][index % 3],
        palette,
        overlay: clampNumber(visual.overlay ?? item.overlay, 0.15, 0.92, material ? 0.55 : 0),
        animation: truncate(cleanText(visual.animation || pattern), 24),
        points,
        steps,
        compare,
        callouts,
        formula: truncate(cleanText(visual.formula ?? item.formula ?? ''), 110),
      },
    };
  });
  const { scenes, compaction } = compactNormalizedScenes(mappedScenes);
  const bgmCandidate = matchMaterial(project, raw.bgmMaterialId ?? raw.musicMaterialId ?? raw.bgm);
  const bgmMaterial = bgmCandidate && audioMaterials.includes(bgmCandidate) ? bgmCandidate : null;
  return {
    version: revision + 1,
    title: truncate(cleanText(raw.title) || project.title, 60),
    logline: truncate(cleanText(raw.logline ?? raw.summary ?? raw.description) || project.brief || '一节讲清知识点的微课。', 220),
    style: truncate(cleanText(raw.style) || style.description, 120),
    stylePreset: style.id,
    styleName: style.name,
    aspectRatio: ratioKey,
    width: dims.width,
    height: dims.height,
    fps: 30,
    voice: chosenVoice,
    bgmMaterialId: bgmMaterial?.id || null,
    knowledgePoints,
    scenes,
    ...(compaction ? { compaction } : {}),
  };
}

function matchKnowledgePoint(value, points) {
  if (!value) return null;
  return points.find((point) => point.id === value || point.title === value) || null;
}

function storyboardSchemaExample() {
  return `{
  "title": "微课标题（不超过 20 字）",
  "logline": "用一句话说明这节课学生将学会什么",
  "stylePreset": "chalk | blueprint | editorial | notebook | papercraft | neonlab | campus 中选一个最贴合学科气质的",
  "style": "对视觉风格的补充描述（可选）",
  "bgmMaterialId": null,
  "knowledgePoints": [
    {"id": "kp-1", "title": "知识点名称", "explanation": "准确、适合学生理解的一句话解释", "example": "生活例子或常见误区（可选）"}
  ],
  "scenes": [
    {
      "sceneTitle": "镜头内部名称，如：生活中的疑问 / 概念拆解 / 步骤演示",
      "pattern": "hook | concept | process | compare | image_explain | formula | example | summary",
      "knowledgePointId": "kp-1",
      "duration": 5.0,
      "narration": "教师口吻的口语化旁白，直接朗读，短句、具体、有引导性",
      "onScreenText": "画面主标题，短而有力",
      "subtitle": "一句引导语或核心结论（可选）",
      "visual": {
        "type": "image | video | typographic",
        "materialId": "image_explain 模式填图片素材 id；其它模式不需要背景图时填 null",
        "formula": "仅 formula 模式：核心公式/定理/规则，如 lim(x→0) sinx/x = 1",
        "points": ["概念讲解/公式推导/总结使用的 2–4 个短要点"],
        "steps": [{"title": "步骤名", "detail": "这一步发生了什么"}],
        "compare": {"left": {"title": "对象 A", "items": ["特点 1", "特点 2"]}, "right": {"title": "对象 B", "items": ["特点 1", "特点 2"]}},
        "callouts": [{"x": 67, "y": 30, "label": "观察 1", "text": "标注在图片上的简短说明"}],
        "animation": "zoom-pan | stagger-reveal | trace-path | pulse-focus | pop-spring 等动效意图",
        "palette": {"name": "可选", "background": "#0c1412", "foreground": "#f7f1e3", "accent": "#f2b35f"}
      }
    }
  ]
}`;
}

function materialBrief(materials) {
  return materials.map((material) => {
    const entry = { id: material.id, name: material.originalName, kind: material.kind, mime: material.mime, sizeBytes: material.size };
    if (material.excerpt) {
      if (material.kind === 'document') {
        entry.documentTitle = material.documentTitle || material.originalName;
        entry.pageCount = material.pageCount || 0;
        entry.pages = (material.sections || []).slice(0, 24).map((section) => ({
          page: section.index, title: section.title, text: truncate(section.text, 1800), ...(section.notes ? { speakerNotes: truncate(section.notes, 500) } : {}),
        }));
        entry.excerpt = truncate(material.excerpt, 9000);
      } else {
        entry.characters = material.characterCount || 0;
        entry.excerpt = truncate(material.excerpt, 6500);
      }
    }
    if (material.derivedFrom) entry.illustration = `从课件提取的插图${material.metadata?.sourcePage ? `（原第 ${material.metadata.sourcePage} 页）` : ''}`;
    if (material.metadata && Object.keys(material.metadata).length) entry.metadata = material.metadata;
    return entry;
  });
}

function buildSystemPrompt(skill) {
  const styleRows = STYLE_IDS.map((id) => `- ${id}（${STYLE_PRESETS[id].name}）：${STYLE_PRESETS[id].description}`).join('\n');
  const patternRows = PATTERN_IDS.map((id) => `- ${id}（${PATTERN_META[id].label}）：${PATTERN_META[id].description}`).join('\n');
  return [
    '你是「织影」AI 教学视频导演，服务于面向学生的智能教学系统。你的任务是把老师上传的课件、讲义、图片和学生学情简报，设计成一节真正能讲清知识点的动态微课分镜。',
    '你必须遵循下方已从本机加载的官方 HyperFrames skill，它定义了成片时间轴、可编辑性、素材与渲染契约。最终会按你的分镜生成 HyperFrames 工程并真实渲染。',
    '一、教学法要求：',
    '1. 先识别课件中的核心知识点（knowledgePoints），再围绕知识点设计教学镜头。只用一个知识点就讲清一个点；不要把整页课件原文照抄成旁白。',
    '2. 旁白是老师面对学生的口语讲解：先制造疑问或联系生活，再用短句、比喻、对比、例子讲清概念，最后总结。面向学生，不写“本视频将介绍”等套话，不使用公文连接词。',
    '3. 区分“概念、过程、对比、公式、例题、图解、总结”。每个场景选择一个最合适的 pattern，不要把所有镜头都写成同一种标题卡；至少使用 4 种不同 pattern（镜头少于 4 个时尽量各不相同）。',
    '4. 画面文字是学生的视觉锚点，应该比旁白更短；不要把整段旁白塞进 onScreenText。每个 scene 绑定一个 knowledgePointId。',
    '5. 若上传了课件中的插图、示意图、实验图，优先用 pattern=image_explain 让它真正参与讲解：给出 2–4 个 callouts，x/y 为图片上的百分比位置（0–100），label 短，text 是图像如何印证知识点。不要为了配图而让所有场景都变成图片背景；只有需要读图/观察的特定知识点用 image_explain。',
    '6. process/example 用 3–4 个 steps 展示顺序、因果或解题步骤；compare 用 left/right 两组要点；concept/formula/summary 用 2–4 个 points，formula 模式在 visual.formula 填核心表达式或规律。前后镜头要形成：导入 → 讲解/演示 → 巩固 → 总结。',
    '7. 单节微课要聚焦：理想镜头数是 5–9 个，硬性上限是 12 个 scenes，绝不能输出超过 12 个镜头。课程时长通常 20–90 秒；每个镜头 3–8 秒，旁白按约 4–5 个汉字/秒估算，给学生留出看图与思考时间。若课件内容很多，选择最核心的 2–4 个知识点；同一知识点的重复练习、变式或相似步骤合并到同一个镜头，不要逐页拆成几十个碎片镜头。',
    '二、视觉风格要求（不能只换颜色，所有生成器都会执行不同的构图与动效）：',
    styleRows,
    `用户若指定了风格，必须使用它；若为自动，请根据学科、学段与内容气质选一个最合适的 stylePreset，并让分镜的 pattern 顺序符合这种风格。`,
    '三、镜头语言库：',
    patternRows,
    '每个场景都必须有真实运动：文字逐层入场、图形生长、路径绘制、节点弹出、重点脉冲、图片推近与标注等；避免只描述“静态封面”。但不要写 CSS/JS/HTML，渲染器会依据 pattern、points、steps、compare、callouts、formula 自动执行对应动画。',
    '四、输出：只返回一个严格合法的 JSON 对象，不要 Markdown 代码块，不要解释，不要遗漏字段。',
    `\n<installed_hyperframes_skill name="${skill.name}" sha256="${skill.sha256}" cli="${skill.cliVersion}">\n${skill.main}\n</installed_hyperframes_skill>`,
  ].join('\n');
}

function imagePartsForLlm(project, config) {
  if (!config.vision) return [];
  const parts = [];
  const usable = project.materials.filter((item) => item.kind === 'image' && ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(item.ext));
  for (const material of usable.slice(0, 8)) {
    try {
      const file = materialFilePath(project, material);
      if (fs.statSync(file).size > 8 * 1024 * 1024) continue;
      const base64 = fs.readFileSync(file).toString('base64');
      parts.push({ type: 'text', text: `素材 ${material.id}（${material.originalName}${material.metadata?.sourcePage ? `，原课件第 ${material.metadata.sourcePage} 页` : ''}）的实际画面，请把它当作可用于 image_explain 讲解的真实图示：` });
      parts.push({ type: 'image_url', image_url: { url: `data:${material.mime || 'image/png'};base64,${base64}` } });
    } catch { /* a missing picture never blocks planning */ }
  }
  return parts;
}

function parseJsonResponse(text) {
  let value = String(text || '').trim();
  const fence = value.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) value = fence[1].trim();
  try { return JSON.parse(value); }
  catch {
    const start = value.indexOf('{');
    const end = value.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(value.slice(start, end + 1));
    throw new Error('模型返回内容不是有效 JSON。');
  }
}

function buildDirectorRequest({ project, current = null, feedback = null }) {
  const skill = loadSkillContext();
  const tts = getTtsConfig();
  const voice = project.voice || tts.voice;
  const style = STYLE_PRESETS[project.stylePreset];
  const common = [
    `任务：${current ? '根据老师的教学反馈迭代现有微课分镜' : '根据课件与素材设计一节讲解知识点的动态微课分镜'}`,
    `课程主题 / 项目名称：${project.title}`,
    `教学需求与学情（用户简报）：\n${project.brief || '（未填写，请依据课件判断学段与讲解重点）'}`,
    `技术规格：画幅 ${project.aspectRatio}（${ASPECTS[project.aspectRatio]?.width || 1920}×${ASPECTS[project.aspectRatio]?.height || 1080}），30fps，配音音色 ${voice}。`,
    style ? `用户指定视觉风格：${style.id}（${style.name}）。必须使用该风格。` : '视觉风格：自动匹配。请根据学科、学段、内容气质从风格库中选择 stylePreset，并明确返回。',
    `素材清单（JSON，含课件逐页文字与可用图片 id）：\n${JSON.stringify(materialBrief(project.materials), null, 2)}`,
    `请严格返回如下结构的 JSON（不适用的可选字段可以省略，但基础字段必须完整）：\n${storyboardSchemaExample()}`,
  ];
  if (current) {
    common.push(`当前版本（第 ${current.version} 版）：\n${JSON.stringify(current, null, 2)}`);
    common.push(`老师的迭代反馈：\n${feedback || '讲解更有层次，动画更生动，并确保不同镜头使用不同的讲解图形。'}`);
    common.push('请输出修改后的完整分镜，保留仍然有效的知识点与精彩设计，不要只输出差异，不要解释。');
  } else {
    common.push('请输出完整分镜，不要解释。');
  }
  return { skill, voice, messages: [{ role: 'system', content: buildSystemPrompt(skill) }, { role: 'user', content: common.join('\n\n') }] };
}

export function splitSentences(text) {
  return String(text || '')
    .replace(/\r/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .split('\n')
    .filter((line) => !/^\s{0,3}#{1,6}\s+/.test(line))
    .map((line) => line
      .replace(/^\s{0,3}>\s?/, '').replace(/^\s{0,3}[-*+]\s+/, '').replace(/^\s*\d+[.)]\s+/, '')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`~]+/g, ''))
    .join('\n')
    .split(/(?<=[。！？!?；;\n])/)
    .map((item) => item.replace(/^[\s\d.#*\-•]+/, '').trim())
    .filter((item) => item.length >= 4);
}

function fitNarration(text, maxChars) {
  const clean = cleanText(text).replace(/\s+/g, ' ');
  if (clean.length <= maxChars) return clean;
  const window = clean.slice(0, maxChars);
  const boundary = Math.max(...['，', ',', '。', '！', '？', '；', '、'].map((mark) => window.lastIndexOf(mark)));
  if (boundary >= Math.floor(maxChars * 0.45)) return window.slice(0, boundary).replace(/[，,、；;]$/, '');
  return window.replace(/[，,、；;]$/, '');
}

function titleFromSentence(text, fallback) {
  const chunk = cleanText(text).replace(/^[\s\d.#*\-•]+/, '').split(/[，,。！？!?；;：:=\n]/)[0].trim();
  return truncate(chunk.length >= 2 ? chunk : cleanText(text), 16) || fallback;
}

function ensureEnd(text) {
  const value = cleanText(text);
  return /[。！？!?；;”"』」]$/.test(value) ? value : `${value}。`;
}

function pickEvenly(items, count) {
  if (items.length <= count) return items.slice();
  const picked = [];
  for (let i = 0; i < count; i += 1) picked.push(items[Math.round((i * (items.length - 1)) / Math.max(1, count - 1))]);
  return [...new Set(picked)];
}

function getKnowledgeSources(project) {
  const docs = project.materials.filter((item) => item.kind === 'document' && Array.isArray(item.sections) && item.sections.length);
  const points = [];
  for (const doc of docs) {
    for (const section of doc.sections) {
      const raw = cleanText(section.text).replace(/^（本页没有可提取.*$/s, '');
      if (!raw) continue;
      const sentences = splitSentences(raw);
      const titleRaw = cleanText(String(section.title || '').replace(/^[\s\d.#*\-•]+/, '').replace(/第\s*\d+\s*页.*$/, ''));
      const explanation = truncate(sentences.slice(0, 3).join(''), 170) || truncate(raw.replace(/\n/g, ' '), 170);
      if (!explanation) continue;
      points.push({
        title: truncate(titleRaw && !/^[\d\s.、]+$/.test(titleRaw) ? titleRaw : titleFromSentence(sentences[0] || raw, doc.originalName), 24),
        explanation,
        rawText: raw,
        page: section.index,
        sourceMaterialId: doc.id,
      });
    }
  }
  if (points.length) return { points, fromCourseware: true };
  const sourceText = [project.brief, ...project.materials.filter((item) => item.kind === 'text').map((item) => item.excerpt)].filter(Boolean).join('\n');
  const sentences = splitSentences(sourceText);
  if (sentences.length) {
    return {
      points: pickEvenly(sentences, 4).map((sentence) => ({ title: titleFromSentence(sentence, '核心要点'), explanation: ensureEnd(sentence), rawText: sentence, page: null })),
      fromCourseware: false,
    };
  }
  return {
    points: [{ title: truncate(project.title || '核心知识', 24), explanation: truncate(project.brief || '理解并讲清这个知识点的含义、原因和用法。', 170), rawText: project.brief || project.title || '', page: null }],
    fromCourseware: false,
  };
}

function chooseDemoPattern(kp, index, hasIllustration, styleId) {
  const raw = `${kp.title} ${kp.explanation} ${kp.rawText || ''}`;
  if (index === 0) return hasIllustration ? 'image_explain' : 'concept';
  if (/(首先|然后|接着|最后|步骤|过程|阶段|循环|依次|先.*再|第一步|第二步)/.test(raw)) return 'process';
  if (/(相比|对比|不同|区别|异同|优点|缺点|另一方面|但是|然而|而.*则)/.test(raw)) return 'compare';
  if (/(公式|方程|定理|定律|函数|极限|导数|积分|等于|=|→)/.test(raw)) return 'formula';
  const preferred = PATTERN_BY_STYLE[styleId] || ['concept', 'process', 'image_explain', 'compare'];
  let wanted = preferred.slice(1, -1)[index % Math.max(1, preferred.length - 2)].replace('formula', 'concept');
  if (wanted === 'image_explain' && !hasIllustration) wanted = index % 2 ? 'compare' : 'process';
  if (hasIllustration && index === 1 && !/(首先|然后|步骤|过程)/.test(raw)) wanted = 'image_explain';
  if (wanted === 'example' && kp.explanation.length < 16) wanted = 'concept';
  return wanted;
}

function buildDemoPoints(kp, raw, pattern) {
  let points = splitClauses(raw, 4, 22);
  if (points.length < 2) points = splitClauses(kp.explanation, 4, 22);
  if (points.length < 2) {
    points.push(`核心：${truncate(kp.title, 16)}`);
    points.push('尝试用自己的话复述');
  }
  if (pattern === 'summary') return points.slice(0, 3);
  return points.slice(0, 4);
}

function generateDemoStoryboard({ project, revision = 0 }) {
  const skill = getSkillContextSafe();
  const tts = getTtsConfig();
  const voice = project.voice || tts.voice;
  const ratio = ASPECTS[project.aspectRatio] ? project.aspectRatio : '16:9';
  const styleId = resolveStyleId(project, null, revision);
  const style = STYLE_PRESETS[styleId];
  const images = project.materials.filter((item) => item.kind === 'image');
  const standaloneImages = images.filter((item) => !item.derivedFrom);
  const source = getKnowledgeSources(project);
  const kps = pickEvenly(source.points, 4);
  const courseTitle = source.fromCourseware && kps[0]?.title && kps[0].title.length >= 2 ? kps[0].title : (project.title || '这节课的知识点');
  const title = truncate(cleanText(project.title) || titleFromSentence(courseTitle, '微课'), 24);
  const knowledgePoints = kps.map((kp, index) => ({
    id: `kp-${index + 1}`,
    title: truncate(kp.title, 28),
    explanation: truncate(kp.explanation, 200),
    example: truncate(kp.rawText && kp.rawText !== kp.explanation ? kp.rawText.slice(0, 110) : '', 140),
  }));
  const illustrationFor = (kp, index) => {
    if (kp.sourceMaterialId && kp.page) {
      const exact = images.find((image) => image.derivedFrom === kp.sourceMaterialId && image.metadata?.sourcePage === kp.page);
      if (exact) return exact;
      // A figure from another slide may explain a different concept, so do not
      // silently attach it to this knowledge point.
      return null;
    }
    const derived = images.filter((image) => image.derivedFrom);
    if (derived.length) return derived[index % derived.length];
    if (standaloneImages.length) return standaloneImages[index % standaloneImages.length];
    return null;
  };
  const rawScenes = [];
  const firstKp = knowledgePoints[0];
  rawScenes.push({
    sceneTitle: '问题导入',
    pattern: 'hook',
    knowledgePointId: firstKp.id,
    duration: 3.4,
    narration: ensureEnd(`先想一想，${firstKp.title}，到底是怎么回事？学完这节课，你就能自己讲明白`),
    onScreenText: truncate(firstKp.title, 14),
    subtitle: '先别急着背结论，我们从问题出发',
    visual: { type: 'typographic', materialId: null, animation: 'pop-question', points: [firstKp.title], palette: fallbackPalette(style) },
  });
  const usedPatterns = ['hook'];
  knowledgePoints.forEach((kp, index) => {
    const raw = rawScenes[index + 1]?.rawText || kps[index].rawText || kp.explanation;
    const illustration = illustrationFor(kps[index], index);
    let pattern = chooseDemoPattern(kps[index], index, Boolean(illustration), styleId);
    if (usedPatterns.filter((value) => value === pattern).length >= 2) {
      const alternatives = ['process', 'compare', 'formula', 'concept', illustration ? 'image_explain' : 'example'];
      pattern = alternatives.find((candidate) => candidate !== pattern && usedPatterns.filter((value) => value === candidate).length < 2) || pattern;
      if (pattern === 'image_explain' && !illustration) pattern = 'example';
    }
    usedPatterns.push(pattern);
    const rawText = raw || kp.explanation;
    const points = buildDemoPoints(kp, rawText, pattern);
    const steps = ['process', 'example', 'formula'].includes(pattern)
      ? normalizeSteps([], rawText, pattern === 'process' ? 4 : 3)
      : [];
    if (['process', 'example'].includes(pattern) && steps.length < 2) {
      steps.push({ title: '读懂条件', detail: truncate(kp.explanation, 56) }, { title: '应用规律', detail: '把关键条件与知识点对应起来' }, { title: '检查结果', detail: '回到问题，确认是否解释得通' });
    }
    const compare = pattern === 'compare' ? normalizeCompare(null, rawText, kp.title) : { left: { title: '', items: [] }, right: { title: '', items: [] } };
    const callouts = pattern === 'image_explain' ? normalizeCallouts(null, { points, narration: kp.explanation, material: illustration, pattern }) : [];
    let onScreenText = truncate(kp.title, 16);
    let subtitle = '';
    let narration = '';
    if (pattern === 'concept') {
      subtitle = '把概念拆开，用自己的话讲清楚';
      narration = ensureEnd(kp.explanation);
    } else if (pattern === 'process') {
      subtitle = '顺着顺序，一步一步看变化';
      narration = ensureEnd(`这个过程可以分几步看：${steps.map((step) => step.title).join('，')}。${kp.explanation}`);
    } else if (pattern === 'compare') {
      subtitle = `${compare.left.title} 与 ${compare.right.title} 有什么不同`;
      onScreenText = truncate(`${compare.left.title} vs ${compare.right.title}`, 20);
      narration = ensureEnd(`把它们放在一起比较：${compare.left.items.join('，')}；另一边，${compare.right.items.join('，')}。看清区别，就抓住了关键`);
    } else if (pattern === 'image_explain') {
      subtitle = '跟着标注，读出图里的信息';
      narration = ensureEnd(`看图来理解。${kp.explanation} 留意图中的标注，它们对应着刚才的要点`);
    } else if (pattern === 'formula') {
      subtitle = '抓住关键符号和成立条件';
      narration = ensureEnd(`抓住这个核心规律：${kp.title}。${kp.explanation}`);
    } else if (pattern === 'example') {
      subtitle = '把知识放进具体情境里用一用';
      narration = ensureEnd(`我们举个例子：${kp.explanation} 把刚学的规律用进去，思路就清楚了`);
    }
    rawScenes.push({
      sceneTitle: PATTERN_META[pattern].label,
      pattern,
      knowledgePointId: kp.id,
      duration: round(clampNumber(narration.length / 4.25 + 1.2, 4.2, 11), 1),
      narration,
      onScreenText,
      subtitle,
      visual: {
        type: pattern === 'image_explain' && illustration ? 'image' : 'typographic',
        materialId: pattern === 'image_explain' ? illustration?.id || null : null,
        animation: pattern,
        points,
        steps,
        compare,
        callouts,
        formula: pattern === 'formula' ? truncate(kps[index].title, 60) : '',
        overlay: 0.5,
        palette: fallbackPalette(style),
      },
    });
  });
  const summaryTitle = knowledgePoints.length >= 3 ? '全课知识地图' : '带走一个核心';
  rawScenes.push({
    sceneTitle: '知识回顾',
    pattern: 'summary',
    knowledgePointId: knowledgePoints[knowledgePoints.length - 1].id,
    duration: round(clampNumber(3 + knowledgePoints.length * 0.9, 4.5, 8), 1),
    narration: ensureEnd(`最后一起回顾：${knowledgePoints.map((kp) => kp.title).join('；')}。试着关掉画面，用自己的话讲给同学听`),
    onScreenText: summaryTitle,
    subtitle: '把零散要点，连成自己的知识结构',
    visual: { type: 'typographic', materialId: null, animation: 'map-build', points: knowledgePoints.map((kp) => kp.title), palette: fallbackPalette(style) },
  });
  return normalizeStoryboard({
    title,
    logline: truncate(kps[0]?.explanation ? `从一个好问题出发，读懂${knowledgePoints[0].title}，并建立完整的知识联系。` : (project.brief || '从问题出发，把核心知识点讲清楚。'), 190),
    stylePreset: styleId,
    style: style.description,
    bgmMaterialId: null,
    knowledgePoints,
    scenes: rawScenes,
  }, { project, voice, aspectRatio: ratio, revision });
}

let skillContextSafe = null;
function getSkillContextSafe() {
  if (!skillContextSafe) skillContextSafe = loadSkillContext();
  return skillContextSafe;
}

function reviseDemoStoryboard(current, feedback, { project, revision }) {
  const text = String(feedback || '');
  const next = structuredClone(current);
  next.version = revision + 1;
  const changes = [];
  const compact = /紧凑|更快|太快|节奏快|简短|短一点|精简|压缩|缩短/.test(text);
  const slower = /慢一点|舒缓|更慢|拉长|长一点|留白更多/.test(text);
  const conciseTitle = /标题.*(?:短|简洁|精简)|更简洁|少一点字|文字.*少/.test(text);
  const brighter = /明亮|清新|活泼|元气|欢快/.test(text);
  if (compact) {
    next.scenes.forEach((scene) => { scene.duration = round(Math.max(1.2, scene.duration * 0.82), 1); });
    changes.push('整体节奏收紧约 18%');
  }
  if (slower) {
    next.scenes.forEach((scene) => { scene.duration = round(Math.min(24, scene.duration * 1.2), 1); });
    changes.push('镜头时长放宽约 20%');
  }
  if (conciseTitle) {
    next.scenes.forEach((scene) => { scene.onScreenText = truncate(titleFromSentence(scene.onScreenText, scene.onScreenText), 10); });
    changes.push('画面标题压缩为更短的关键词');
  }
  // Explicit style requests switch the entire visual grammar, not just accent colors.
  let requestedStyle = null;
  if (/(黑板|板书|粉笔)/.test(text)) requestedStyle = 'chalk';
  else if (/(蓝图|工程|科技|数理)/.test(text)) requestedStyle = 'blueprint';
  else if (/(杂志|编辑|社论|人文|电影感)/.test(text)) requestedStyle = 'editorial';
  else if (/(手账|笔记|可爱)/.test(text)) requestedStyle = 'notebook';
  else if (/(纸艺|拼贴|手工)/.test(text)) requestedStyle = 'papercraft';
  else if (/(霓虹|赛博|未来|前沿|炫酷)/.test(text)) requestedStyle = 'neonlab';
  else if (/(校园|波普|活力|卡通)/.test(text)) requestedStyle = 'campus';
  if (requestedStyle && requestedStyle !== next.stylePreset) {
    next.stylePreset = requestedStyle;
    next.styleName = STYLE_PRESETS[requestedStyle].name;
    next.style = STYLE_PRESETS[requestedStyle].description;
    changes.push(`视觉风格切换为「${STYLE_PRESETS[requestedStyle].name}」`);
  } else if (brighter && !requestedStyle) {
    const bright = next.stylePreset === 'campus' ? 'notebook' : 'campus';
    next.stylePreset = bright;
    next.styleName = STYLE_PRESETS[bright].name;
    next.style = STYLE_PRESETS[bright].description;
    changes.push(`切换为更明快的「${next.styleName}」风格`);
  }
  if (/动画|动起来|生动|动态|炫酷|有趣|丰富/.test(text)) {
    const pool = ['process', 'compare', 'formula', 'example', 'concept'];
    let changed = 0;
    next.scenes.forEach((scene, index) => {
      if (['hook', 'summary', 'image_explain'].includes(scene.pattern)) return;
      const candidate = pool[(index + revision + 1) % pool.length];
      if (candidate !== scene.pattern) { scene.pattern = candidate; scene.visual.animation = candidate; changed += 1; }
    });
    if (changed) changes.push(`强化动态演绎：${changed} 个镜头改用不同的教学图形动效`);
  }
  if (/图片|图像|图解|标注|看图/.test(text)) {
    const image = project.materials.find((item) => item.kind === 'image');
    if (image) {
      const target = next.scenes.find((scene) => scene.knowledgePointId === next.knowledgePoints?.[1]?.id) || next.scenes[1] || next.scenes[0];
      target.pattern = 'image_explain';
      target.visual.type = 'image';
      target.visual.materialId = image.id;
      target.visual.animation = 'zoom-pan';
      changes.push(`增加 1 个「图解观察」镜头，用放大与标注讲解图片`);
    }
  }
  const addExample = text.match(/(?:增加|加入|加)\s*(?:一镜|一个)?(?:例题|例子|举例)/);
  if (addExample && next.scenes.length < 9) {
    const lastKp = next.knowledgePoints?.[next.knowledgePoints.length - 1];
    const exampleScene = {
      id: `scene-${next.scenes.length + 1}`,
      title: '例题精讲',
      pattern: 'example',
      knowledgePointId: lastKp?.id || next.scenes[0]?.knowledgePointId || null,
      duration: 5.2,
      narration: `我们来做个小练习，看看${lastKp?.title || '这个知识点'}在具体情境里怎么用。先找出已知条件，再对应规律，最后检查答案。`,
      onScreenText: '例题精讲',
      subtitle: '把知识放进具体问题里',
      visual: {
        type: 'typographic', materialId: null, layout: 'left', motion: 'fade-up',
        palette: fallbackPalette(STYLE_PRESETS[next.stylePreset] || STYLE_PRESETS.chalk), overlay: 0,
        animation: 'example', points: ['读题找条件', '对应知识点', '写出推理', '回头检查'],
        steps: [{ title: '读题', detail: '圈出已知条件与问题' }, { title: '建模', detail: '把条件对应到知识点' }, { title: '求解', detail: '按规律一步步推理' }],
        compare: { left: { title: '', items: [] }, right: { title: '', items: [] } }, callouts: [], formula: '',
      },
    };
    const summaryIndex = next.scenes.findIndex((scene) => scene.pattern === 'summary');
    if (summaryIndex >= 0) next.scenes.splice(summaryIndex, 0, exampleScene);
    else next.scenes.push(exampleScene);
    changes.push('新增一个「例题精讲」镜头，带着学生应用知识');
  }
  if (/再加一镜|增加一镜|多加一镜|加个结尾|加一个结尾|余韵/.test(text) && !addExample && next.scenes.length < 10) {
    const last = next.scenes[next.scenes.length - 1];
    last.narration = `${last.narration} 把今天学到的方法，试着讲给身边的同学听。`;
    changes.push('加强结尾的学习迁移行动');
  }
  const removeMatch = text.match(/(?:删除|删掉|去掉|移除)第\s*([一二三四五六七八九十\d]+)\s*(?:镜|个镜头|幕)/);
  const cnNumber = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  if (removeMatch && next.scenes.length > 1) {
    const index = cnNumber[removeMatch[1]] || Number(removeMatch[1]) || 1;
    if (index >= 1 && index <= next.scenes.length) {
      next.scenes.splice(index - 1, 1);
      changes.push(`移除第 ${index} 镜并顺延后续镜头`);
    }
  }
  if (!changes.length) {
    next.scenes.forEach((scene, index) => {
      if (index > 0 && index < next.scenes.length - 1) scene.visual.points = (scene.visual.points || []).map((point) => truncate(point, 18));
    });
    changes.push('精简各镜头图形要点，使视觉层次更凝练');
  }
  next.logline = truncate(`${String(next.logline).replace(/（第\s*\d+\s*次迭代）$/, '')}（第 ${revision + 1} 次迭代）`, 210);
  const normalized = normalizeStoryboard(next, { project, voice: next.voice, aspectRatio: next.aspectRatio, revision });
  return { storyboard: normalized, summary: changes.join('；') };
}

/**
 * Generate or revise a storyboard. "auto" uses the configured OpenAI-compatible
 * LLM and otherwise clearly falls back to the deterministic teaching demo
 * director. LLM prompts always include the installed HyperFrames skill.
 */
export async function generateStoryboard({ project, mode = 'auto', feedback = null, llmConfig = null, isRevision = false }) {
  const current = isRevision ? project.storyboard : null;
  if (isRevision && !current) throw Object.assign(new Error('当前项目还没有可分镜历史。'), { statusCode: 400 });
  const config = resolveLlmConfig(llmConfig);
  if (mode === 'llm' && !config.apiKey) {
    throw Object.assign(new Error('尚未配置分镜规划模型。请打开“模型设置”填写兼容的 API Key，或使用离线演示导演。'), { statusCode: 428, code: 'LLM_NOT_CONFIGURED' });
  }
  const effectiveMode = mode === 'demo' ? 'demo' : (config.apiKey ? 'llm' : 'demo');
  const revision = current ? Number(current.version || 0) : 0;
  if (effectiveMode === 'demo') {
    if (current) {
      const revised = reviseDemoStoryboard(current, feedback, { project, revision });
      return { storyboard: revised.storyboard, summary: revised.summary, generation: { mode: 'demo', model: '离线教学演示导演', note: '未调用外部大模型；使用内置教学规则引擎演示完整流程。', skill: { name: 'hyperframes', sha256: getSkillContextSafe().sha256 } } };
    }
    const storyboard = generateDemoStoryboard({ project, revision });
    const imageCount = storyboard.scenes.filter((scene) => scene.pattern === 'image_explain').length;
    return {
      storyboard,
      summary: `按「${storyboard.styleName}」风格编排 ${storyboard.scenes.length} 个教学镜头，覆盖 ${storyboard.knowledgePoints.length} 个知识点${imageCount ? `，含 ${imageCount} 个图解观察镜头` : ''}。`,
      generation: { mode: 'demo', model: '离线教学演示导演', note: '未调用外部大模型；使用内置教学规则引擎演示完整流程。', skill: { name: 'hyperframes', sha256: getSkillContextSafe().sha256 } },
    };
  }
  const request = buildDirectorRequest({ project, current, feedback });
  let messages = request.messages;
  if (config.vision) {
    const extras = imagePartsForLlm(project, config);
    if (extras.length) {
      const last = messages[messages.length - 1];
      messages = [...messages.slice(0, -1), { role: 'user', content: [{ type: 'text', text: last.content }, ...extras] }];
    }
  }
  const maxTokens = clampNumber(process.env.LLM_MAX_TOKENS, 4000, 32000, 16000);
  let completion;
  let raw;
  try {
    completion = await chatCompletion(messages, { config, maxTokens, temperature: 0.5 });
    raw = parseJsonResponse(completion.text);
  } catch (firstError) {
    if (firstError?.code === 'LLM_NETWORK' || firstError?.code === 'LLM_NOT_CONFIGURED' || firstError?.statusCode === 428) throw firstError;
    const truncated = completion?.finishReason === 'length' || /Unterminated|Unexpected end|end of JSON/i.test(firstError.message || '');
    messages = [...messages, { role: 'user', content: truncated
      ? '上一次输出达到长度上限被截断。请更精炼地重写完整分镜：每个要点的文字更短，旁白更凝练，不要遗漏 JSON 结构，确保输出完整闭合。只返回 JSON。'
      : '上一次回复无法解析为有效 JSON。请重新输出严格合法的完整 JSON 对象，不要 Markdown，不要解释。' }];
    completion = await chatCompletion(messages, { config, maxTokens, temperature: truncated ? 0.3 : 0.4 });
    try { raw = parseJsonResponse(completion.text); }
    catch {
      const suffix = completion.finishReason === 'length' ? '（输出达到长度上限被截断，可提高 LLM_MAX_TOKENS 或精简需求）' : '';
      throw Object.assign(new Error(`模型连续两次没有返回有效 JSON${suffix}，请重试或更换模型。`), { statusCode: 502, code: 'LLM_BAD_JSON' });
    }
  }
  let storyboard;
  try {
    storyboard = normalizeStoryboard(raw, { project, voice: request.voice, aspectRatio: project.aspectRatio, revision });
  } catch (error) {
    throw Object.assign(new Error(`模型分镜格式不合法：${redact(error.message, [config.apiKey])}`), { statusCode: 502, code: 'STORYBOARD_INVALID' });
  }
  const compactionNote = storyboard.compaction
    ? `模型初稿给出 ${storyboard.compaction.originalCount} 个镜头；已保留每个知识点的代表镜头与导入、总结，合并重复讲解后压缩为 ${storyboard.compaction.finalCount} 个，避免碎片化。`
    : '';
  return {
    storyboard,
    summary: `${current ? '已按教学反馈重写完整分镜，并重新配置知识点、讲解图形与风格。' : `已根据课件与素材设计 ${storyboard.scenes.length} 个教学镜头，覆盖 ${storyboard.knowledgePoints.length} 个知识点，采用「${storyboard.styleName}」风格。`}${compactionNote ? ` ${compactionNote}` : ''}`,
    generation: { mode: 'llm', model: completion.model, requestedModel: config.model, vision: Boolean(config.vision), usage: completion.usage, compaction: storyboard.compaction || null, skill: { name: 'hyperframes', sha256: request.skill.sha256, cliVersion: request.skill.cliVersion } },
  };
}

export function storyboardToMarkdown(project) {
  const sb = project.storyboard;
  if (!sb) return '';
  const style = STYLE_PRESETS[sb.stylePreset];
  const lines = [
    `# 《${sb.title}》教学设计分镜脚本`,
    '',
    `- 项目：${project.title}`,
    `- 版本：第 ${sb.version} 版`,
    `- 视觉风格：${style ? `${style.name}（${style.en}）` : (sb.style || '未指定')}`,
    `- 画幅：${sb.aspectRatio} · ${sb.width}×${sb.height} · ${sb.fps}fps`,
    `- 旁白音色：${sb.voice}`,
    `- 课程目标：${sb.logline}`,
    '',
  ];
  if (Array.isArray(sb.knowledgePoints) && sb.knowledgePoints.length) {
    lines.push('## 知识点清单', '');
    sb.knowledgePoints.forEach((kp, index) => {
      lines.push(`${index + 1}. **${kp.title}**：${kp.explanation}${kp.example ? `（例子/提示：${kp.example}）` : ''}`);
    });
    lines.push('');
  }
  let cursor = 0;
  sb.scenes.forEach((scene, index) => {
    const material = project.materials.find((item) => item.id === scene.visual.materialId);
    const meta = PATTERN_META[scene.pattern] || { label: '镜头' };
    const kp = (sb.knowledgePoints || []).find((item) => item.id === scene.knowledgePointId);
    lines.push(`## ${String(index + 1).padStart(2, '0')}｜${scene.title} · ${meta.label}`);
    lines.push('');
    lines.push(`- 时间：${cursor.toFixed(1)}s – ${(cursor + scene.duration).toFixed(1)}s（${scene.duration.toFixed(1)}s）`);
    lines.push(`- 讲解知识点：${kp ? kp.title : '综合'}`);
    lines.push(`- 讲解图形：${meta.label}（${scene.pattern}）`);
    if (material) lines.push(`- 使用素材：${material.originalName}${material.derivedFrom ? '（课件提取插图）' : ''}`);
    lines.push(`- 画面主标题：${scene.onScreenText}`);
    if (scene.subtitle) lines.push(`- 引导语：${scene.subtitle}`);
    if (scene.visual.points?.length) lines.push(`- 图形要点：${scene.visual.points.join(' / ')}`);
    if (scene.visual.steps?.length) lines.push(`- 动态步骤：${scene.visual.steps.map((step, i) => `${i + 1}. ${step.title}${step.detail ? `（${step.detail}）` : ''}`).join('；')}`);
    if (scene.visual.compare?.left?.items?.length) lines.push(`- 对比：${scene.visual.compare.left.title}【${scene.visual.compare.left.items.join('、')}】 VS ${scene.visual.compare.right.title}【${scene.visual.compare.right.items.join('、')}】`);
    if (scene.visual.callouts?.length) lines.push(`- 图解标注：${scene.visual.callouts.map((item) => `${item.label}：${item.text}（x=${item.x}%, y=${item.y}%）`).join('；')}`);
    if (scene.visual.formula) lines.push(`- 核心公式/规律：${scene.visual.formula}`);
    lines.push(`- 配音旁白：${scene.narration}`);
    lines.push('');
    cursor += scene.duration;
  });
  return lines.join('\n');
}
