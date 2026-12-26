const state = {
  health: null,
  projects: [],
  project: null,
  draft: { title: '', brief: '', voice: '', aspectRatio: '16:9', stylePreset: 'auto' },
  feedback: '',
  busy: null,
  uploading: null,
  pollTimer: null,
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const STATUS_LABEL = {
  draft: '等待创作',
  planning: '导演构思中',
  storyboard_ready: '分镜待确认',
  rendering: '正在生成成片',
  completed: '微课已完成',
  failed: '需要处理',
};
const KIND_LABEL = { image: '图片', video: '视频', audio: '音频', text: '文本', document: '课件', other: '素材' };
const KIND_GLYPH = { image: '图', video: '视', audio: '♫', text: '文', document: '件', other: '素' };
const PATTERN_UI = {
  hook: { label: '悬念导入', icon: '?', desc: '问题钩子 · 字符弹跳' },
  concept: { label: '概念讲解', icon: '◆', desc: '要点卡片 · 逐条展开' },
  process: { label: '过程拆解', icon: '↗', desc: '路径绘制 · 节点生长' },
  compare: { label: '对比辨析', icon: '⇄', desc: '左右对照 · 差异高亮' },
  image_explain: { label: '图解观察', icon: '◎', desc: '图像推近 · 标注脉冲' },
  formula: { label: '公式推导', icon: '∑', desc: '公式聚焦 · 条件拆解' },
  example: { label: '例题精讲', icon: '✎', desc: '思路提示 · 步骤勾选' },
  summary: { label: '知识总结', icon: '✓', desc: '知识连线 · 卡片归位' },
};
const STYLE_FALLBACK = {
  chalk: { name: '黑板板书', colors: { bg: '#0f2a22', ink: '#f8f1dc', accent: '#ffd166', accent2: '#7ce3c4' } },
  blueprint: { name: '科技蓝图', colors: { bg: '#071a30', ink: '#e8f5ff', accent: '#42d9ff', accent2: '#ffe066' } },
  editorial: { name: '杂志编辑', colors: { bg: '#f3eee4', ink: '#1f1c18', accent: '#d64b2a', accent2: '#1f6b63' } },
  notebook: { name: '手账笔记', colors: { bg: '#fbf1d7', ink: '#3b3028', accent: '#ff6b6b', accent2: '#2f80ed' } },
  papercraft: { name: '纸艺拼贴', colors: { bg: '#143e39', ink: '#fff8e8', accent: '#ff7b5a', accent2: '#ffd166' } },
  neonlab: { name: '未来实验室', colors: { bg: '#080a1b', ink: '#f4f7ff', accent: '#baff3d', accent2: '#ff4ecd' } },
  campus: { name: '校园波普', colors: { bg: '#fff3d6', ink: '#16213e', accent: '#ff595e', accent2: '#3a86ff' } },
};
const LAYOUT_LABEL = { left: '左对齐构图', center: '居中构图', 'bottom-left': '底部落版' };
const MOTION_LABEL = { 'fade-up': '上浮入画', 'slide-left': '侧滑入画', 'zoom-in': '缩放聚焦' };

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(value >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${value} B`;
}
function formatSeconds(seconds) {
  const value = Number(seconds) || 0;
  return `${value.toFixed(1)}s`;
}
function timecode(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(value / 60);
  const secs = value - minutes * 60;
  return `${String(minutes).padStart(2, '0')}:${secs.toFixed(1).padStart(4, '0')}`;
}
function fpsLabel(value) {
  if (!value) return '—';
  const [a, b] = String(value).split('/').map(Number);
  return b ? `${Math.round((a / b) * 100) / 100} fps` : `${value} fps`;
}
function styleInfo(id) {
  const fromHealth = state.health?.styles?.find((item) => item.id === id);
  return fromHealth || STYLE_FALLBACK[id] || STYLE_FALLBACK.editorial;
}
function patternInfo(id) {
  return PATTERN_UI[id] || { label: '教学镜头', icon: '▸', desc: '讲解图形' };
}

async function api(path, options = {}) {
  const response = await fetch(path, options);
  let data = null;
  try { data = await response.json(); } catch { /* non JSON */ }
  if (!response.ok) {
    const error = new Error(data?.error?.message || `请求失败（HTTP ${response.status}）`);
    error.code = data?.error?.code;
    error.status = response.status;
    throw error;
  }
  return data;
}

function toast(message, type = 'info', duration = 3800) {
  const stack = $('#toastStack');
  const item = document.createElement('div');
  item.className = `toast ${type === 'error' ? 'error' : type === 'success' ? 'success' : ''}`;
  item.innerHTML = `<span class="toast-mark">${type === 'error' ? '!' : type === 'success' ? '✓' : '✦'}</span><span>${esc(message)}</span>`;
  stack.appendChild(item);
  setTimeout(() => { item.style.opacity = '0'; item.style.transform = 'translateY(6px)'; item.style.transition = '0.2s ease'; setTimeout(() => item.remove(), 220); }, duration);
}

function syncDraft(project) {
  state.draft = {
    title: project?.title || '',
    brief: project?.brief || '',
    voice: project?.voice || state.health?.tts?.voice || '',
    aspectRatio: project?.aspectRatio || '16:9',
    stylePreset: project?.stylePreset || 'auto',
  };
  state.feedback = '';
}

async function loadHealth() {
  try {
    state.health = await api('/api/health');
    const hf = state.health.hyperframes;
    $('#hfVersion').textContent = hf.installed ? `v${hf.cliVersion}` : '未就绪';
    $('#hfPill').classList.toggle('offline', !hf.installed);
    const tts = state.health.tts;
    $('#ttsShort').textContent = tts.configured ? '已连接' : '未配置';
    $('#ttsPill').classList.toggle('offline', !tts.configured);
    $('#landingEngineNote').textContent = hf.installed
      ? `HyperFrames ${hf.cliVersion} Skill 已加载 · Qwen TTS ${tts.configured ? '已连接' : '待配置'} · 本地渲染就绪`
      : '尚未检测到 HyperFrames skill，请先完成安装。';
  } catch (error) {
    $('#landingEngineNote').textContent = `无法连接本地智能体服务：${error.message}`;
    toast(error.message, 'error', 6000);
  }
}

async function refreshProjects() {
  try {
    const data = await api('/api/projects');
    state.projects = data.projects || [];
    renderSidebar();
  } catch (error) {
    toast(`加载项目列表失败：${error.message}`, 'error');
  }
}

function renderSidebar() {
  $('#projectCount').textContent = String(state.projects.length);
  const list = $('#projectList');
  if (!state.projects.length) {
    list.innerHTML = '<div class="project-list-empty">这里还没有影片。<br />从一个标题和几份素材开始吧。</div>';
    return;
  }
  list.innerHTML = state.projects.map((project) => {
    const active = state.project?.id === project.id ? 'active' : '';
    const thumb = project.coverUrl ? `<img src="${esc(project.coverUrl)}" alt="" />` : '◈';
    const meta = project.sceneCount ? `${project.sceneCount} 镜 · ${STATUS_LABEL[project.status] || project.status}` : (STATUS_LABEL[project.status] || '草稿');
    return `<button type="button" class="project-item ${active}" data-project-id="${esc(project.id)}" title="${esc(project.title)}">
      <span class="project-thumb">${thumb}</span>
      <span class="project-item-copy"><strong>${esc(project.title)}</strong><small>${esc(meta)}</small></span>
      <i class="project-item-dot ${esc(project.status)}"></i>
    </button>`;
  }).join('');
}

function renderAll() {
  renderSidebar();
  const landing = $('#landing');
  const workbench = $('#workbench');
  if (!state.project) {
    landing.classList.remove('hidden');
    workbench.classList.add('hidden');
    workbench.hidden = true;
    workbench.innerHTML = '';
    return;
  }
  landing.classList.add('hidden');
  workbench.classList.remove('hidden');
  workbench.hidden = false;
  renderWorkbench();
}

function materialMeta(material) {
  const parts = [KIND_LABEL[material.kind] || '素材', formatBytes(material.size)];
  const meta = material.metadata || {};
  if (meta.width && meta.height) parts.push(`${meta.width}×${meta.height}`);
  if (meta.duration) parts.push(formatSeconds(meta.duration));
  if (material.kind === 'text' && material.characterCount) parts.push(`${material.characterCount} 字`);
  if (material.kind === 'document' && material.pageCount) parts.push(`${material.pageCount} 页/节`);
  if (material.derivedFrom) parts.push('课件提取插图');
  return parts.join(' · ');
}

function materialThumb(material) {
  if (material.kind === 'image') return `<img src="${esc(material.url)}" alt="" loading="lazy" />`;
  if (material.kind === 'video') return `<video src="${esc(material.url)}" muted preload="metadata" aria-hidden="true"></video>`;
  return esc(KIND_GLYPH[material.kind] || '素');
}

function renderMaterialList(project, canEdit) {
  if (!project.materials.length) return '<p class="materials-empty">还没有素材。支持拖入多张图片、视频、录音或文本；单个文件最大 200 MB。</p>';
  return `<div class="material-list">${project.materials.map((material) => {
    const excerpt = ['text', 'document'].includes(material.kind) && material.excerpt
      ? `<details class="text-preview"><summary>${material.kind === 'document' ? `查看课件解析${material.pageCount ? `（${material.pageCount} 页/节）` : ''}` : '查看文字摘录'}</summary><p>${esc(material.excerpt.slice(0, 900))}${material.excerpt.length > 900 ? '…' : ''}</p></details>`
      : '';
    const extractionWarning = material.extractionError ? `<span class="mat-meta warning-text">未能解析正文：${esc(material.extractionError.slice(0, 72))}</span>` : '';
    return `<div class="material-row">
      <span class="mat-thumb kind-${esc(material.kind)}">${materialThumb(material)}</span>
      <span class="mat-main">
        <span class="mat-name" title="${esc(material.originalName)}">${esc(material.originalName)}</span>
        <span class="mat-meta">${esc(materialMeta(material))}</span>
        ${extractionWarning}
        ${excerpt}
      </span>
      <button type="button" class="remove-btn" data-action="remove-material" data-id="${esc(material.id)}" aria-label="移除 ${esc(material.originalName)}" ${canEdit ? '' : 'disabled'}>×</button>
    </div>`;
  }).join('')}</div>`;
}

function modeCopy() {
  const hf = state.health?.hyperframes;
  const llm = state.health?.llm;
  if (llm?.configured) {
    return {
      label: `规划模型 · ${llm.model}`,
      detail: `由 ${llm.model} 阅读 HyperFrames Skill、课件页面与插图${llm.vision ? '（视觉已开启）' : ''}，先提取知识点，再设计不同的动态讲解图形。`,
    };
  }
  return {
    label: '离线教学演示导演',
    detail: `尚未配置规划 LLM，将用规则解析课件要点并轮换多种讲解图形；仍会加载 HyperFrames ${hf?.cliVersion || ''} Skill、调用 Qwen TTS 并真实渲染。`,
  };
}

function renderSceneCard(scene, index, total, project, cursor) {
  const material = scene.visual.materialId ? project.materials.find((item) => item.id === scene.visual.materialId) : null;
  const palette = scene.visual.palette;
  const pattern = scene.pattern || (material ? 'image_explain' : (index === total - 1 ? 'summary' : index === 0 ? 'hook' : 'concept'));
  const pinfo = patternInfo(pattern);
  const theme = STYLE_FALLBACK[project.storyboard?.stylePreset];
  const colors = theme?.colors || palette;
  const style = `--pbg:${colors.bg || palette.background};--pfg:${colors.ink || palette.foreground};--pa:${colors.accent || palette.accent};--pa2:${colors.accent2 || palette.accent};`;
  let preview;
  if (pattern === 'image_explain' && material?.kind === 'image') {
    const pins = (scene.visual.callouts || []).slice(0, 4).map((item, idx) => `<span class="preview-pin" style="left:${Number(item.x).toFixed(1)}%;top:${Number(item.y).toFixed(1)}%">${idx + 1}</span>`).join('');
    preview = `<div class="preview-figure"><img src="${esc(material.url)}" alt="" loading="lazy" />${pins}</div><div class="preview-media-label">${esc(scene.onScreenText)}</div><span class="media-kind-badge">图解观察</span>`;
  } else if (material?.kind === 'image') {
    preview = `<img src="${esc(material.url)}" alt="" loading="lazy" /><div class="preview-media-label">${esc(scene.onScreenText)}</div><span class="media-kind-badge">${esc(pinfo.label)}</span>`;
  } else if (material?.kind === 'video') {
    preview = `<video src="${esc(material.url)}" muted preload="metadata" aria-hidden="true"></video><div class="preview-media-label">${esc(scene.onScreenText)}</div><span class="media-kind-badge">${esc(pinfo.label)}</span>`;
  } else {
    const icon = pattern === 'hook' ? '?' : pattern === 'formula' ? 'ƒ' : pattern === 'process' ? '↗' : pattern === 'compare' ? '⇄' : pattern === 'summary' ? '✓' : pattern === 'example' ? '✎' : pinfo.icon;
    const bigText = pattern === 'formula' && scene.visual.formula ? scene.visual.formula : scene.onScreenText;
    preview = `<div class="preview-type pattern-${pattern}"><span class="preview-number">${String(index + 1).padStart(2, '0')}</span><span class="preview-glyph">${icon}</span><span class="preview-type-label">${esc(pinfo.label)} · ${esc(pinfo.desc)}</span><span class="preview-type-title">${esc(bigText)}</span><span class="preview-motion-line"></span></div>`;
  }
  const kp = (project.storyboard.knowledgePoints || []).find((item) => item.id === scene.knowledgePointId);
  const detail = renderSceneDetail(scene, pattern);
  return `<article class="scene-card" style="${esc(style)}">
    <div class="scene-preview ${material ? 'has-media' : ''}">
      ${preview}
      <span class="scene-duration-badge">${formatSeconds(scene.duration)}</span>
    </div>
    <div class="scene-body">
      <div class="scene-topline"><span class="scene-label">镜头 ${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')} · ${esc(pinfo.label)}</span><span class="scene-time">${timecode(cursor)} → ${timecode(cursor + Number(scene.duration))}</span></div>
      <h3>${pattern === 'formula' && scene.visual.formula ? esc(scene.visual.formula) : esc(scene.onScreenText)}</h3>
      ${scene.subtitle ? `<p class="scene-sub">${esc(scene.subtitle)}</p>` : ''}
      <div class="narration-box"><span class="narration-tag">旁白</span><span class="narration-text">${esc(scene.narration)}</span></div>
      ${detail}
      <div class="scene-tags">
        <span class="tag pattern-tag-ui"><b>${esc(pinfo.icon)} ${esc(scene.title || pinfo.label)}</b></span>
        ${kp ? `<span class="tag knowledge-tag">知识点 · ${esc(kp.title)}</span>` : ''}
        <span class="tag">${esc(MOTION_LABEL[scene.visual.motion] || '入场动效')}</span>
        <span class="tag">绘画色板 <span class="palette-dots"><i style="background:${esc(palette.background)}"></i><i style="background:${esc(palette.foreground)}"></i><i style="background:${esc(palette.accent)}"></i></span></span>
      </div>
    </div>
  </article>`;
}

function renderSceneDetail(scene, pattern) {
  const v = scene.visual;
  const pieces = [];
  if (v.formula) pieces.push(`<div class="detail-formula"><span>核心公式 / 规律</span><code>${esc(v.formula)}</code></div>`);
  if (v.compare?.left?.items?.length) {
    pieces.push(`<div class="detail-compare"><div><b>A · ${esc(v.compare.left.title)}</b>${v.compare.left.items.map((item) => `<span>${esc(item)}</span>`).join('')}</div><i>VS</i><div><b>B · ${esc(v.compare.right.title)}</b>${v.compare.right.items.map((item) => `<span>${esc(item)}</span>`).join('')}</div></div>`);
  }
  if (v.steps?.length >= 2) {
    pieces.push(`<div class="detail-steps"><span class="detail-label">动态步骤</span><div>${v.steps.map((step, idx) => `<span class="detail-step"><i>${idx + 1}</i>${esc(step.title)}${step.detail ? `<small>${esc(step.detail)}</small>` : ''}</span>`).join('<em>→</em>')}</div></div>`);
  }
  if (v.callouts?.length) {
    pieces.push(`<div class="detail-callouts"><span class="detail-label">图上标注</span><div>${v.callouts.map((item, idx) => `<span><i>${idx + 1}</i><b>${esc(item.label)}</b>${esc(item.text)}</span>`).join('')}</div></div>`);
  }
  if (v.points?.length && !['hook'].includes(pattern)) {
    const label = pattern === 'image_explain' ? '观察要点' : pattern === 'summary' ? '回顾关键词' : '图形讲解要点';
    pieces.push(`<div class="detail-points"><span class="detail-label">${label}</span><div>${v.points.map((item, idx) => `<span><i>${String(idx + 1).padStart(2, '0')}</i>${esc(item)}</span>`).join('')}</div></div>`);
  }
  return pieces.length ? `<div class="scene-detail">${pieces.join('')}</div>` : '';
}

function renderKnowledgePoints(project) {
  const points = project.storyboard?.knowledgePoints || [];
  if (!points.length) return '';
  return `<section class="knowledge-panel panel">
    <div class="knowledge-head"><div><span class="eyebrow">KNOWLEDGE MAP</span><h2>本节要讲清的知识点</h2></div><span class="knowledge-count">${points.length} 个知识点 · ${project.storyboard.scenes.length} 个动态镜头</span></div>
    <div class="knowledge-grid">${points.map((kp, idx) => `<article class="knowledge-card"><span class="kp-index">${String(idx + 1).padStart(2, '0')}</span><div><h3>${esc(kp.title)}</h3><p>${esc(kp.explanation)}</p>${kp.example ? `<small><b>例子 / 提示</b>${esc(kp.example)}</small>` : ''}</div></article>`).join('')}</div>
  </section>`;
}

function renderStageStrip(stage) {
  const current = stage === 'queued' ? 0 : stage === 'tts' ? 0 : stage === 'composition' ? 1 : ['lint', 'check'].includes(stage) ? 2 : stage === 'render' ? 3 : stage === 'completed' ? 4 : -1;
  const items = [
    ['VOICE', '逐镜讲解配音', 0],
    ['EDIT', '动态图解编排', 1],
    ['CHECK', '技能质检', 2],
    ['RENDER', '渲染微课成片', 3],
  ];
  return `<div class="stage-strip">${items.map(([code, name, idx]) => {
    const cls = current > idx || current === 4 ? 'done' : current === idx ? 'active' : '';
    return `<div class="stage-item ${cls}"><small>${current > idx || current === 4 ? '✓' : code}</small><b>${name}</b></div>`;
  }).join('')}</div>`;
}

function renderActiveJob(project) {
  const render = project.render || {};
  const percent = Math.max(1, Math.min(100, Math.round(Number(render.percent) || 1)));
  const events = [...(render.events || [])].reverse().slice(0, 3);
  return `<section class="render-panel panel">
    <div class="render-head"><div class="render-title"><span class="orbframe"></span><h3>${testRenderTitle(render)}</h3></div><span class="render-percent">${percent}%</span></div>
    <div class="progress-track"><div class="progress-fill" style="width:${percent}%"></div></div>
    <p class="render-current">${esc(render.stageLabel || '正在准备导演台…')}</p>
    ${renderStageStrip(render.stage === 'queued' ? 'queued' : render.stage)}
    ${events.length ? `<ul class="render-events">${events.map((event) => `<li><time>${esc(new Date(event.at).toLocaleTimeString('zh-CN', { hour12: false }))}</time>${esc(event.message || '')}</li>`).join('')}</ul>` : ''}
    <div class="produce-notes"><span><i></i>Qwen TTS 老师口吻逐镜讲解</span><span><i></i>讲解时长自动驱动镜头节奏</span><span><i></i>动态图形与标注逐帧渲染</span></div>
  </section>`;
}
function testRenderTitle(render) {
  if (render.stage === 'queued') return '已进入导演台，准备开拍';
  if (render.stage === 'tts') return '老师开讲 · 正在逐镜合成讲解语音';
  if (render.stage === 'composition') return '知识点正在变成动态讲解图形';
  if (render.stage === 'lint') return '开拍前的教学工程静态质检';
  if (render.stage === 'check') return '逐帧检查图形动画与可读性';
  if (render.stage === 'render') return '动态课件正在一帧帧成片';
  return '正在制作成片';
}

function renderCompleted(project) {
  const render = project.render;
  const probe = render.probe || {};
  const events = render.events || [];
  const versionParam = encodeURIComponent(render.completedAt || Date.now());
  const timelineRows = (render.timeline || []).map((scene, index) => {
    const left = Math.max(0, Math.min(100, (scene.voiceStart / render.totalDuration) * 100));
    const width = Math.max(0.5, Math.min(100 - left, (scene.voiceDuration / render.totalDuration) * 100));
    return `<div class="voice-timeline-row" title="${esc(scene.narration)}"><b>${formatSeconds(scene.duration)}</b><div class="voice-bar-track"><span class="voice-bar" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%"></span></div><b>${esc(scene.title)}</b></div>`;
  }).join('');
  return `<section class="result-panel panel">
    <div class="result-head">
      <div class="result-title"><span class="success-check">✓</span><div><h3>教学微课已完成，可以开课了</h3><p>${esc(project.title)} · ${esc(render.styleName || project.storyboard.styleName || '')}风格 · ${render.timeline?.length || project.storyboard.scenes.length} 个动态镜头 · ${esc(render.completedAt ? new Date(render.completedAt).toLocaleString('zh-CN', { hour12: false }) : '')}</p></div></div>
    </div>
    <div class="video-frame"><video controls playsinline preload="metadata" poster="${render.posterUrl ? esc(render.posterUrl) + '?v=' + versionParam : ''}" src="${esc(render.outputUrl)}?v=${versionParam}"></video></div>
    <div class="result-meta">
      <span>编码 <b>${esc(String(probe.codec || 'h264').toUpperCase())}</b></span>
      <span>画面 <b>${esc(probe.width || render.width)}×${esc(probe.height || render.height)}</b></span>
      <span>帧率 <b>${esc(fpsLabel(probe.fps))}</b></span>
      <span>时长 <b>${Number(probe.duration || render.totalDuration || 0).toFixed(2)}s</b></span>
      <span>大小 <b>${esc(formatBytes(render.bytes || probe.bytes || 0))}</b></span>
      <span>讲解语音 <b>${esc(render.voiceModel || 'Qwen TTS')} / ${esc(render.voiceId || '')}</b></span>
    </div>
    ${render.exportedPath ? `<span class="export-path">已导出到工作区 · ${esc(render.exportedPath)}</span>` : ''}
    <div class="result-actions">
      <a class="primary-btn" href="${esc(render.downloadUrl)}" download>↓ 下载 MP4</a>
      <button type="button" class="ghost-btn" data-action="render" ${state.busy ? 'disabled' : ''}>重新生成成片</button>
    </div>
    ${timelineRows ? `<div class="voice-timeline">${timelineRows}</div>` : ''}
  </section>`;
}

function renderProduce(project, busy) {
  const error = project.lastError && ['render', 'tts', 'composition', 'lint', 'check'].includes(project.lastError.stage)
    ? `<div class="error-banner"><span>⚠</span><span>${esc(project.lastError.message)}</span></div>` : '';
  const retry = project.status === 'failed';
  return `<section class="produce-panel panel">
    <div class="produce-top">
      <div class="produce-copy"><span class="produce-mark">▶</span><div><h2>${retry ? '调整后可以立即重试' : '确认这版教学分镜，生成动态微课'}</h2><p>${retry ? '这次失败不会丢掉知识点与分镜。修复原因后，从配音开始重新生成。' : '确认后，Qwen TTS 会用老师口吻逐镜讲解；HyperFrames Skill 将文字、图像标注与动态图形编排成时间轴并本地渲染。讲解较长时镜头会自动延长，不截断知识点。'}</p></div></div>
      <button type="button" class="primary-btn" data-action="render" ${busy ? 'disabled' : ''}>${retry ? '重新生成微课 →' : '确认分镜，生成教学微课 →'}</button>
    </div>
    ${error}
    <div class="produce-notes"><span><i></i>Qwen TTS 真人口播讲解</span><span><i></i>动态教学图形与图像标注</span><span><i></i>HyperFrames Skill 调用</span><span><i></i>可编辑 HTML 工程</span><span><i></i>本地 H.264 MP4</span></div>
  </section>`;
}

function renderLegacyWorkbench() {
  const project = state.project;
  const workbench = $('#workbench');
  if (!project) { workbench.innerHTML = ''; return; }
  const planning = project.status === 'planning';
  const rendering = project.status === 'rendering';
  const busy = Boolean(state.busy) || planning || rendering;
  const canEdit = !busy;
  const mode = modeCopy();
  const materialsHtml = renderMaterialList(project, canEdit);
  const isUploading = Boolean(state.uploading);

  let right = '';
  if (!project.storyboard) {
    right = `<div class="story-empty">
      <div class="story-empty-art"><i></i><i></i><i></i><i></i><i></i></div>
      <h3>${planning ? '<span class="thinking"><span class="mini-spinner"></span>导演正在阅读素材与 HyperFrames Skill…</span>' : '分镜还在等待第一束光'}</h3>
      <p>${planning ? '正在理解素材、提炼叙事线索、安排镜头节奏。很快，这里会出现一版完整的分镜脚本。' : '在左侧上传你的素材，写下想表达的主题，然后点击「让导演设计分镜」。导演会先交付可讨论、可修改的文字分镜，不会直接开始渲染。'}</p>
      <div class="empty-steps"><span>01 上传素材</span><span>02 生成分镜</span><span>03 对话迭代</span><span>04 确认成片</span></div>
    </div>`;
  } else {
    const sb = project.storyboard;
    const gen = project.lastGeneration || {};
    const totalPlanned = sb.scenes.reduce((sum, scene) => sum + Number(scene.duration || 0), 0);
    let cursor = 0;
    const cards = sb.scenes.map((scene, index) => {
      const card = renderSceneCard(scene, index, sb.scenes.length, project, cursor);
      cursor += Number(scene.duration || 0);
      return card;
    }).join('');
    const modeChip = gen.mode === 'llm'
      ? `<span class="meta-chip llm">规划模型 <b>${esc(gen.model)}</b></span>`
      : `<span class="meta-chip demo">导演模式 <b>离线演示导演</b></span>`;
    const skillChip = `<span class="meta-chip" title="已加载并注入分镜规划；渲染由该 skill 的 launcher 执行">HyperFrames Skill <b>${esc(state.health?.hyperframes?.cliVersion || '')}</b></span>`;
    const storyError = project.lastError && ['storyboard-generation', 'storyboard-revision'].includes(project.lastError.stage)
      ? `<div class="error-banner"><span>⚠</span><span>${esc(project.lastError.message)}</span></div>` : '';
    let production = '';
    if (rendering) production = renderActiveJob(project);
    else if (project.status === 'completed' && project.render?.outputUrl) production = renderCompleted(project);
    else production = renderProduce(project, busy);
    right = `
      <section class="story-head panel">
        <div class="story-head-copy">
          <div class="eyebrow story-version">STORYBOARD · VERSION ${esc(String(sb.version || project.currentVersion || 1).padStart(2, '0'))}</div>
          <h2 class="story-title">${esc(sb.title)}</h2>
          <p class="story-logline">${esc(sb.logline)}</p>
        </div>
        <div class="story-stats">
          <div class="story-stat"><strong>${sb.scenes.length}</strong><small>镜头</small></div>
          <div class="story-stat"><strong>${totalPlanned.toFixed(1)}</strong><small>预计秒数</small></div>
          <div class="story-stat"><strong>${esc(sb.aspectRatio)}</strong><small>画幅</small></div>
          <div class="story-stat"><strong>${esc(sb.voice)}</strong><small>配音音色</small></div>
        </div>
      </section>
      <div class="story-toolbar">
        <div class="meta-chips">${modeChip}${skillChip}<span class="meta-chip">风格 <b>${esc(sb.style)}</b></span></div>
        <a class="toolbar-link" href="/api/projects/${esc(project.id)}/storyboard.md">↓ 导出分镜脚本</a>
      </div>
      ${storyError}
      <div class="scene-list">${cards}</div>
      <section class="iterate-panel panel">
        <div class="iterate-head"><div><h2>和导演继续聊</h2><p>不满意就直说：节奏、旁白、标题、镜头顺序都可以改。每次迭代都会保留为新版本。</p></div><span class="version-chip">第 ${sb.version} 版 · 共 ${project.versions?.length || 1} 个版本</span></div>
        <div class="quick-chips">
          <button type="button" class="quick-chip" data-action="quick-fill" data-fill="节奏更紧凑，去掉重复的信息，让开场更有吸引力。" ${busy ? 'disabled' : ''}>节奏更紧凑</button>
          <button type="button" class="quick-chip" data-action="quick-fill" data-fill="旁白更口语化、更像真人在讲故事；画面标题更短、更有记忆点。" ${busy ? 'disabled' : ''}>旁白更口语化</button>
          <button type="button" class="quick-chip" data-action="quick-fill" data-fill="整体更有电影感，强化光影氛围和画面的情绪张力。" ${busy ? 'disabled' : ''}>更有电影感</button>
          <button type="button" class="quick-chip" data-action="quick-fill" data-fill="结尾再加一镜，给观众留一个温暖、有余韵的收束。" ${busy ? 'disabled' : ''}>加一个有余韵的结尾</button>
        </div>
        <div class="iterate-input-row">
          <textarea id="feedbackInput" maxlength="3000" placeholder="例如：开场再抓人一点，第二镜改成更近的特写感，旁白更口语化……" ${busy ? 'disabled' : ''}>${esc(state.feedback)}</textarea>
          <div class="iterate-actions"><span class="tiny-note">${planning ? '导演正在重写分镜，请稍候…' : '你的反馈会和上一版完整分镜一起交给导演'}</span><button type="button" class="secondary-btn" data-action="revise" ${busy ? 'disabled' : ''}>${planning ? '<span class="mini-spinner"></span> 迭代中…' : '迭代分镜 ↻'}</button></div>
        </div>
      </section>
      ${production}`;
  }

  workbench.innerHTML = `
    <div class="wb-head">
      <div><div class="eyebrow">VIDEO PROJECT · ${esc(project.id.slice(-6).toUpperCase())}</div><h1>${esc(project.title)}</h1></div>
      <div class="wb-actions"><span class="status-badge ${esc(project.status)}">${esc(STATUS_LABEL[project.status] || project.status)}</span><button type="button" class="danger-btn" data-action="delete-project" ${busy ? 'disabled' : ''}>删除项目</button></div>
    </div>
    <div class="workspace-grid">
      <div class="left-stack">
        <section class="brief-panel panel">
          <div class="panel-head"><span class="section-index">01</span><div><h2>创作简报</h2><p>告诉导演你想表达什么</p></div></div>
          <label class="field"><span>项目名称</span><input id="projectTitleInput" maxlength="80" value="${esc(state.draft.title)}" ${canEdit ? '' : 'disabled'} autocomplete="off" /></label>
          <label class="field"><span>创意需求 <small>主题 · 受众 · 语气 · 时长</small></span><textarea id="projectBriefInput" maxlength="8000" rows="5" placeholder="例如：做一支冬日茶园的品牌短片，温暖治愈，旁白口语化，约 15 秒。" ${canEdit ? '' : 'disabled'}>${esc(state.draft.brief)}</textarea></label>
          <div class="field"><span>成片画幅</span><div class="ratio-options" role="group" aria-label="成片画幅">${[['16:9', '横屏 16:9'], ['9:16', '竖屏 9:16'], ['1:1', '方形 1:1']].map(([value, label]) => `<button type="button" class="ratio-option ${state.draft.aspectRatio === value ? 'active' : ''}" data-action="set-ratio" data-ratio="${value}" ${canEdit ? '' : 'disabled'}>${label}</button>`).join('')}</div></div>
          <label class="field"><span>配音音色 <small>${esc(state.health?.tts?.model || '')}</small></span><input id="projectVoiceInput" maxlength="80" value="${esc(state.draft.voice)}" ${canEdit ? '' : 'disabled'} autocomplete="off" /></label>
          <div class="brief-foot"><button type="button" class="text-btn" data-action="save-brief" ${canEdit ? '' : 'disabled'}>保存简报修改</button><span class="tiny-note">自动用于下一次分镜</span></div>
        </section>

        <section class="materials-panel panel">
          <div class="panel-head"><span class="section-index">02</span><div><h2>我的素材</h2><p>导演创作的原始依据</p></div><span class="count-chip">${project.materials.length}</span></div>
          <div class="dropzone ${isUploading || !canEdit ? 'busy' : ''}" id="dropzone" role="button" tabindex="${canEdit ? '0' : '-1'}" aria-label="上传素材">
            <span class="dropzone-icon">↑</span>
            <strong>${isUploading ? '正在接收素材…' : '拖拽素材到这里，或点击上传'}</strong>
            <small>图片 · 视频 · 音频 · TXT / MD / CSV · 最大 200 MB</small>
            <input type="file" id="fileInput" multiple hidden />
          </div>
          ${isUploading ? `<div class="upload-state"><span class="mini-spinner"></span><span>正在上传并解析：${esc(state.uploading)}</span></div>` : ''}
          ${materialsHtml}
        </section>

        <section class="cta-panel">
          <div class="cta-copy"><span class="cta-spark">✦</span><div><strong>${mode.label}</strong><small>${esc(mode.detail)}</small></div></div>
          <button type="button" class="primary-btn" data-action="generate" ${busy || !project.materials.length ? 'disabled' : ''}>${planning && !project.storyboard ? '<span class="mini-spinner"></span> 导演正在创作分镜…' : (project.storyboard ? '重新生成一版分镜 ↻' : '让导演设计分镜 →')}</button>
        </section>
      </div>
      <div class="right-stack">${right}</div>
    </div>`;
}

function renderWorkbench() {
  const project = state.project;
  const workbench = $('#workbench');
  if (!project) { workbench.innerHTML = ''; return; }
  const planning = project.status === 'planning';
  const rendering = project.status === 'rendering';
  const busy = Boolean(state.busy) || planning || rendering;
  const canEdit = !busy;
  const mode = modeCopy();
  const materialsHtml = renderMaterialList(project, canEdit);
  const isUploading = Boolean(state.uploading);
  const styleList = [
    { id: 'auto', name: '自动匹配', description: '由教学导演根据学科、学段和内容气质选择风格。', colors: { bg: '#2b3340', ink: '#f4f1e8', accent: '#ff8769', accent2: '#6fe0c0' } },
    ...(state.health?.styles?.length
      ? state.health.styles.map((item) => ({ ...item, colors: item.colors || STYLE_FALLBACK[item.id]?.colors }))
      : Object.entries(STYLE_FALLBACK).map(([id, item]) => ({ id, ...item }))),
  ];
  const selectedStyle = state.draft.stylePreset || 'auto';
  const styleChoices = styleList.map((item) => {
    const c = item.colors || STYLE_FALLBACK.editorial.colors;
    return `<button type="button" class="style-choice ${selectedStyle === item.id ? 'active' : ''}" data-action="set-style" data-style="${esc(item.id)}" title="${esc(item.description || '')}" ${canEdit ? '' : 'disabled'}>
      <span class="style-swatch ${item.id === 'auto' ? 'auto' : ''}" style="--s1:${esc(c.bg)};--s2:${esc(c.accent)};--s3:${esc(c.accent2)};--s4:${esc(c.ink)}"><i></i><i></i><i></i></span>
      <span class="style-choice-name">${esc(item.name)}</span>
      ${selectedStyle === item.id ? '<span class="style-check">✓</span>' : ''}
    </button>`;
  }).join('');

  let right = '';
  if (!project.storyboard) {
    right = `<div class="story-empty teaching-empty">
      <div class="story-empty-art"><i></i><i></i><i></i><i></i><i></i></div>
      <h3>${planning ? '<span class="thinking"><span class="mini-spinner"></span>教学导演正在拆解课件、提取知识点与设计动效…</span>' : '一份课件，正在等待变成一节会动的微课'}</h3>
      <p>${planning ? '正在阅读课件的每一页、理解插图，并为不同知识点选择合适的讲解图形与视觉风格。' : '在左侧上传 PPTX、PDF、DOCX 课件或图片，写下教学目标和学生学情，然后点击「设计教学分镜」。导演会先交付知识点清单、视觉风格与逐镜动画脚本，等你确认后再配音渲染。'}</p>
      <div class="empty-steps"><span>01 上传课件</span><span>02 提炼知识点</span><span>03 选动态图形</span><span>04 磨课配音</span></div>
      <div class="teaching-feature-strip"><span><b>8</b> 种讲解图形</span><span><b>7</b> 种视觉风格</span><span><b>∞</b> 对话改课</span></div>
    </div>`;
  } else {
    const sb = project.storyboard;
    const gen = project.lastGeneration || {};
    const totalPlanned = sb.scenes.reduce((sum, scene) => sum + Number(scene.duration || 0), 0);
    let cursor = 0;
    const cards = sb.scenes.map((scene, index) => {
      const card = renderSceneCard(scene, index, sb.scenes.length, project, cursor);
      cursor += Number(scene.duration || 0);
      return card;
    }).join('');
    const modeChip = gen.mode === 'llm'
      ? `<span class="meta-chip llm">教学规划模型 <b>${esc(gen.model)}</b></span>`
      : `<span class="meta-chip demo">教学模式 <b>离线教学演示导演</b></span>`;
    const themeName = sb.styleName || styleInfo(sb.stylePreset).name;
    const styleChip = `<span class="meta-chip style-meta">视觉风格 <b>${esc(themeName)}</b></span>`;
    const skillChip = `<span class="meta-chip" title="已加载并注入教学分镜规划；渲染由该 skill 的 launcher 执行">HyperFrames Skill <b>${esc(state.health?.hyperframes?.cliVersion || '')}</b></span>`;
    const compactChip = gen.compaction ? `<span class="meta-chip" title="为保持单节微课聚焦，已保留每个知识点的代表镜头并合并重复讲解">已自动聚焦 <b>${esc(String(gen.compaction.originalCount))} → ${esc(String(gen.compaction.finalCount))} 镜</b></span>` : '';
    const storyError = project.lastError && ['storyboard-generation', 'storyboard-revision'].includes(project.lastError.stage)
      ? `<div class="error-banner"><span>⚠</span><span>${esc(project.lastError.message)}</span></div>` : '';
    const knowledgeHtml = renderKnowledgePoints(project);
    const patternsUsed = [...new Set(sb.scenes.map((scene) => patternInfo(scene.pattern).label))];
    let production = '';
    if (rendering) production = renderActiveJob(project);
    else if (project.status === 'completed' && project.render?.outputUrl) production = renderCompleted(project);
    else production = renderProduce(project, busy);
    right = `
      <section class="story-head panel">
        <div class="story-head-copy">
          <div class="eyebrow story-version">TEACHING STORYBOARD · VERSION ${esc(String(sb.version || project.currentVersion || 1).padStart(2, '0'))}</div>
          <h2 class="story-title">${esc(sb.title)}</h2>
          <p class="story-logline">${esc(sb.logline)}</p>
        </div>
        <div class="story-stats">
          <div class="story-stat"><strong>${sb.scenes.length}</strong><small>教学镜头</small></div>
          <div class="story-stat"><strong>${totalPlanned.toFixed(1)}</strong><small>预计秒数</small></div>
          <div class="story-stat"><strong>${esc(sb.aspectRatio)}</strong><small>画幅</small></div>
          <div class="story-stat"><strong>${esc(sb.voice)}</strong><small>配音音色</small></div>
        </div>
      </section>
      ${knowledgeHtml}
      <div class="story-toolbar">
        <div class="meta-chips">${styleChip}${modeChip}${skillChip}${compactChip}<span class="meta-chip">讲解图形 <b>${esc(patternsUsed.slice(0, 4).join(' / '))}${patternsUsed.length > 4 ? ' …' : ''}</b></span></div>
        <a class="toolbar-link" href="/api/projects/${esc(project.id)}/storyboard.md">↓ 导出教学分镜脚本</a>
      </div>
      ${storyError}
      <div class="scene-list">${cards}</div>
      <section class="iterate-panel panel">
        <div class="iterate-head"><div><h2>和教学导演继续磨课</h2><p>换一种讲解图形、把某个知识点讲得更直观、增加生活例子或例题、换整套视觉风格——每一轮反馈都会生成新的教学版本。</p></div><span class="version-chip">第 ${sb.version} 版 · 共 ${project.versions?.length || 1} 个版本</span></div>
        <div class="quick-chips">
          <button type="button" class="quick-chip" data-action="quick-fill" data-fill="节奏再紧凑一点，突出最核心的知识点，删除重复信息。" ${busy ? 'disabled' : ''}>节奏更紧凑</button>
          <button type="button" class="quick-chip" data-action="quick-fill" data-fill="画面动起来，用不同的动态讲解图形演示抽象概念，别只用文字卡片，并增加一个例题。" ${busy ? 'disabled' : ''}>动画更生动 + 例题</button>
          <button type="button" class="quick-chip" data-action="quick-fill" data-fill="用图片或课件插图来讲解其中一个知识点，把关键位置标注出来并逐步放大观察。" ${busy ? 'disabled' : ''}>增加图像讲解</button>
          <button type="button" class="quick-chip" data-action="quick-fill" data-fill="换成手账笔记风格，旁白更口语化，多联系学生生活中的例子。" ${busy ? 'disabled' : ''}>换成手账笔记风格</button>
          <button type="button" class="quick-chip" data-action="quick-fill" data-fill="换成未来实验室风格，加强动态路径、发光节点和公式推导的视觉表现。" ${busy ? 'disabled' : ''}>换成未来实验室风格</button>
        </div>
        <div class="iterate-input-row">
          <textarea id="feedbackInput" maxlength="3000" placeholder="例如：第二个知识点换成图解观察，标出横纵坐标的变化；再增加一道例题；整体换成科技蓝图风格，动画更生动……" ${busy ? 'disabled' : ''}>${esc(state.feedback)}</textarea>
          <div class="iterate-actions"><span class="tiny-note">${planning ? '教学导演正在重新编排知识点、图形与动效，请稍候…' : '你的修改意见会和上一版完整分镜一起交给教学导演'}</span><button type="button" class="secondary-btn" data-action="revise" ${busy ? 'disabled' : ''}>${planning ? '<span class="mini-spinner"></span> 磨课迭代中…' : '迭代教学分镜 ↻'}</button></div>
        </div>
      </section>
      ${production}`;
  }

  workbench.innerHTML = `
    <div class="wb-head">
      <div><div class="eyebrow">AI TEACHING STUDIO · ${esc(project.id.slice(-6).toUpperCase())}</div><h1>${esc(project.title)}</h1></div>
      <div class="wb-actions"><span class="status-badge ${esc(project.status)}">${esc(STATUS_LABEL[project.status] || project.status)}</span><button type="button" class="danger-btn" data-action="delete-project" ${busy ? 'disabled' : ''}>删除项目</button></div>
    </div>
    <div class="workspace-grid">
      <div class="left-stack">
        <section class="brief-panel panel">
          <div class="panel-head"><span class="section-index">01</span><div><h2>教学简报</h2><p>告诉导演教什么、教给谁、讲到什么程度</p></div></div>
          <label class="field"><span>课程 / 项目名称</span><input id="projectTitleInput" maxlength="80" value="${esc(state.draft.title)}" ${canEdit ? '' : 'disabled'} autocomplete="off" /></label>
          <label class="field"><span>教学目标与学生学情 <small>学段 · 重点 · 难点 · 时长</small></span><textarea id="projectBriefInput" maxlength="8000" rows="5" placeholder="例如：面向高一学生讲解“函数的极限”。学生容易把它理解成代入求值，请用生活例子和图像讲清“无限趋近”的过程，约 45 秒。" ${canEdit ? '' : 'disabled'}>${esc(state.draft.brief)}</textarea></label>
          <div class="field"><span>成片画幅</span><div class="ratio-options" role="group" aria-label="成片画幅">${[['16:9', '横屏 16:9'], ['9:16', '竖屏 9:16'], ['1:1', '方形 1:1']].map(([value, label]) => `<button type="button" class="ratio-option ${state.draft.aspectRatio === value ? 'active' : ''}" data-action="set-ratio" data-ratio="${value}" ${canEdit ? '' : 'disabled'}>${label}</button>`).join('')}</div></div>
          <div class="field"><span>视觉风格 <small>${selectedStyle === 'auto' ? '自动匹配学科气质' : '整套构图、字体与动效语法'}</small></span><div class="style-grid">${styleChoices}</div></div>
          <label class="field"><span>配音音色 <small>${esc(state.health?.tts?.model || '')}</small></span><input id="projectVoiceInput" maxlength="80" value="${esc(state.draft.voice)}" ${canEdit ? '' : 'disabled'} autocomplete="off" /></label>
          <div class="brief-foot"><button type="button" class="text-btn" data-action="save-brief" ${canEdit ? '' : 'disabled'}>保存教学简报</button><span class="tiny-note">下次生成分镜时生效</span></div>
        </section>

        <section class="materials-panel panel">
          <div class="panel-head"><span class="section-index">02</span><div><h2>课件与素材</h2><p>知识点与插图的原始依据</p></div><span class="count-chip">${project.materials.length}</span></div>
          <div class="dropzone ${isUploading || !canEdit ? 'busy' : ''}" id="dropzone" role="button" tabindex="${canEdit ? '0' : '-1'}" aria-label="上传课件与素材">
            <span class="dropzone-icon">↑</span>
            <strong>${isUploading ? '正在接收并解析课件…' : '拖入 PPTX / PDF / DOCX 课件，或点击上传'}</strong>
            <small>课件自动提取逐页文字与插图 · 也支持图片、视频、音频、TXT / MD · 最大 200 MB</small>
            <input type="file" id="fileInput" multiple hidden />
          </div>
          ${isUploading ? `<div class="upload-state"><span class="mini-spinner"></span><span>正在上传并解析：${esc(state.uploading)}</span></div>` : ''}
          ${materialsHtml}
        </section>

        <section class="cta-panel">
          <div class="cta-copy"><span class="cta-spark">✦</span><div><strong>${mode.label}</strong><small>${esc(mode.detail)}</small></div></div>
          <button type="button" class="primary-btn" data-action="generate" ${busy || !project.materials.length ? 'disabled' : ''}>${planning && !project.storyboard ? '<span class="mini-spinner"></span> 教学导演正在分析课件…' : (project.storyboard ? '重新生成一版教学分镜 ↻' : '设计知识点与教学分镜 →')}</button>
        </section>
      </div>
      <div class="right-stack">${right}</div>
    </div>`;
}

function stopPolling() {
  if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
}
function ensurePolling() {
  if (state.pollTimer) return;
  state.pollTimer = setInterval(pollCurrentProject, 1000);
}
async function pollCurrentProject() {
  const current = state.project;
  if (!current) { stopPolling(); return; }
  try {
    const data = await api(`/api/projects/${current.id}`);
    if (!state.project || state.project.id !== current.id) return;
    const project = data.project;
    state.project = project;
    if (['planning', 'rendering'].includes(project.status)) {
      renderWorkbench();
      renderSidebar();
      return;
    }
    stopPolling();
    if (state.busy === 'render') state.busy = null;
    renderSidebar();
    renderWorkbench();
    await refreshProjects();
    if (project.status === 'completed' && project.render?.completedAt) toast('成片已完成，可以在导演台首映与下载。', 'success', 5000);
    if (project.status === 'failed' && project.lastError?.message) toast(`生成失败：${project.lastError.message}`, 'error', 7000);
  } catch (error) {
    // Transient polling errors should not interrupt an in-flight render.
  }
}

async function selectProject(id) {
  stopPolling();
  state.busy = null;
  state.uploading = null;
  try {
    const data = await api(`/api/projects/${id}`);
    state.project = data.project;
    syncDraft(data.project);
    history.replaceState(null, '', `#${id}`);
    renderAll();
    if (['planning', 'rendering'].includes(data.project.status)) ensurePolling();
  } catch (error) {
    toast(error.message, 'error');
    state.project = null;
    history.replaceState(null, '', location.pathname);
    renderAll();
  }
}

async function saveBrief({ silent = false } = {}) {
  if (!state.project || state.busy) return;
  state.busy = 'brief';
  try {
    const data = await api(`/api/projects/${state.project.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...state.draft }),
    });
    state.project = data.project;
    syncDraft(data.project);
    if (!silent) toast('创作简报已保存。', 'success');
    renderSidebar();
  } catch (error) {
    toast(error.message, 'error', 6000);
  } finally {
    state.busy = null;
    renderWorkbench();
    refreshProjects();
  }
}

async function generateStoryboard() {
  if (!state.project || state.busy) return;
  if (!state.project.materials.length) { toast('请先上传至少一个素材。', 'error'); return; }
  state.busy = 'generate';
  const id = state.project.id;
  const previousStatus = state.project.status;
  state.project.status = 'planning';
  state.project.lastError = null;
  renderWorkbench();
  ensurePolling();
  try {
    const data = await api(`/api/projects/${id}/storyboard/generate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...state.draft, mode: 'auto' }),
    });
    if (!state.project || state.project.id !== id) return;
    state.project = data.project;
    syncDraft(data.project);
    stopPolling();
    toast(`分镜已生成：${data.summary || '新版本已就绪'}`, 'success', 5000);
  } catch (error) {
    if (state.project?.id === id) {
      try { state.project = (await api(`/api/projects/${id}`)).project; } catch { state.project.status = previousStatus; }
      toast(error.message, 'error', 7000);
    }
  } finally {
    state.busy = null;
    stopPolling();
    renderWorkbench();
    refreshProjects();
  }
}

async function reviseStoryboard() {
  if (!state.project || state.busy) return;
  const feedback = state.feedback.trim();
  if (!feedback) { toast('先写下你想让导演怎么改，再点击「迭代分镜」。', 'error'); $('#feedbackInput')?.focus(); return; }
  state.busy = 'revise';
  const id = state.project.id;
  state.project.status = 'planning';
  state.project.lastError = null;
  renderWorkbench();
  ensurePolling();
  try {
    const data = await api(`/api/projects/${id}/storyboard/revise`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feedback, mode: 'auto' }),
    });
    if (!state.project || state.project.id !== id) return;
    state.project = data.project;
    state.feedback = '';
    state.draft.title = data.project.title;
    stopPolling();
    toast(`已生成第 ${data.project.storyboard.version} 版分镜：${data.summary || '修改已应用'}`, 'success', 5000);
  } catch (error) {
    if (state.project?.id === id) {
      try { state.project = (await api(`/api/projects/${id}`)).project; } catch { state.project.status = 'storyboard_ready'; }
      const latest = state.project.lastGeneration;
      if (!latest) state.project.lastGeneration = { mode: 'demo' };
      toast(error.message, 'error', 7000);
    }
  } finally {
    state.busy = null;
    stopPolling();
    renderWorkbench();
    refreshProjects();
  }
}

async function renderVideo() {
  if (!state.project || state.busy) return;
  state.busy = 'render';
  try {
    // Persist the latest brief first so the render and exported filename use
    // the same metadata the user is looking at.
    const saved = await api(`/api/projects/${state.project.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...state.draft }),
    });
    state.project = saved.project;
    const data = await api(`/api/projects/${state.project.id}/render`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    state.project = data.project;
    state.feedback = '';
    renderWorkbench();
    ensurePolling();
    toast('已确认分镜，导演开始配音与渲染。', 'success');
  } catch (error) {
    toast(error.message, 'error', 7000);
    try { state.project = (await api(`/api/projects/${state.project.id}`)).project; } catch { /* ignore */ }
    state.busy = null;
    renderWorkbench();
  }
}

async function deleteCurrentProject() {
  if (!state.project || state.busy) return;
  if (!window.confirm(`确定删除影片项目「${state.project.title}」吗？分镜、素材与渲染工作目录会一并删除，已导出的成片文件不会删除。`)) return;
  const id = state.project.id;
  try {
    await api(`/api/projects/${id}`, { method: 'DELETE' });
    state.project = null;
    stopPolling();
    history.replaceState(null, '', location.pathname);
    await refreshProjects();
    if (state.projects.length) await selectProject(state.projects[0].id);
    else { syncDraft(null); renderAll(); }
    toast('项目已删除。');
  } catch (error) { toast(error.message, 'error', 6000); }
}

async function uploadFiles(files) {
  if (!state.project || state.busy) return;
  const allowed = [...files];
  if (!allowed.length) return;
  for (const file of allowed) {
    state.uploading = `${file.name}（${formatBytes(file.size)}）`;
    renderWorkbench();
    try {
      const response = await fetch(`/api/projects/${state.project.id}/materials`, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) },
        body: file,
      });
      let data = null;
      try { data = await response.json(); } catch { /* ignore */ }
      if (!response.ok) throw new Error(data?.error?.message || `上传失败（HTTP ${response.status}）`);
      state.project = data.project;
      toast(`已加入素材：${data.material.originalName}（${materialMeta(data.material)}）`, 'success');
    } catch (error) {
      toast(`上传 ${file.name} 失败：${error.message}`, 'error', 6500);
    }
  }
  state.uploading = null;
  renderWorkbench();
  refreshProjects();
}

async function removeMaterial(id) {
  if (!state.project || state.busy) return;
  try {
    const data = await api(`/api/projects/${state.project.id}/materials/${id}`, { method: 'DELETE' });
    state.project = data.project;
    renderWorkbench();
    refreshProjects();
  } catch (error) { toast(error.message, 'error'); }
}

function openNewProjectDialog() {
  const dialog = $('#newProjectDialog');
  $('#newTitle').value = '';
  $('#newBrief').value = '';
  $('#newRatio').value = '16:9';
  $('#newVoice').value = state.health?.tts?.voice || 'longanhuan_v3.1';
  $('#newStyle').value = 'auto';
  dialog.showModal();
  setTimeout(() => $('#newTitle').focus(), 60);
}

async function submitNewProject(event) {
  event.preventDefault();
  const title = $('#newTitle').value.trim();
  if (!title) { toast('请填写项目名称。', 'error'); return; }
  const button = $('#createProjectSubmit');
  button.disabled = true;
  try {
    const data = await api('/api/projects', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, brief: $('#newBrief').value.trim(), aspectRatio: $('#newRatio').value, voice: $('#newVoice').value.trim(), stylePreset: $('#newStyle').value }),
    });
    $('#newProjectDialog').close();
    state.project = data.project;
    syncDraft(data.project);
    history.replaceState(null, '', `#${data.project.id}`);
    await refreshProjects();
    renderAll();
    toast('课程项目已创建。现在上传课件或教学素材，再让教学导演设计分镜。', 'success');
  } catch (error) {
    toast(error.message, 'error', 6000);
  } finally {
    button.disabled = false;
  }
}

async function openSettings() {
  const dialog = $('#settingsDialog');
  try {
    const data = await api('/api/settings');
    const llm = data.llm;
    $('#llmBaseUrl').value = llm.baseUrl || '';
    $('#llmModel').value = llm.model || '';
    $('#llmApiKey').value = '';
    $('#llmApiKey').placeholder = llm.configured ? '已保存，输入新 Key 可替换' : 'sk-…';
    $('#llmKeyHint').textContent = llm.configured ? '已保存 · 留空不修改' : '未保存';
    $('#llmVision').checked = Boolean(llm.vision);
    $('#llmClearKey').checked = false;
    const tag = $('#llmStatusTag');
    tag.textContent = llm.configured ? `已配置 · ${llm.source === 'environment' ? '环境变量' : '本地设置'}` : '未配置 · 使用演示导演';
    tag.classList.toggle('on', llm.configured);
    $('#settingsTtsModel').textContent = data.tts.model;
    $('#settingsTtsVoice').textContent = `默认音色：${data.tts.voice} · ${data.tts.configured ? '已连接' : '未配置'}`;
    $('#settingsHfCli').textContent = state.health?.hyperframes?.installed ? `HyperFrames ${state.health.hyperframes.cliVersion}` : '未检测到 Skill';
    dialog.showModal();
  } catch (error) { toast(error.message, 'error'); }
}

async function submitSettings(event) {
  event.preventDefault();
  const button = $('#saveSettingsBtn');
  button.disabled = true;
  try {
    const payload = {
      baseUrl: $('#llmBaseUrl').value.trim(),
      model: $('#llmModel').value.trim(),
      vision: $('#llmVision').checked,
      clearApiKey: $('#llmClearKey').checked,
    };
    const key = $('#llmApiKey').value.trim();
    if (key) payload.apiKey = key;
    const data = await api('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    $('#settingsDialog').close();
    await loadHealth();
    renderWorkbench();
    toast(data.llm.configured ? `分镜规划模型已切换为 ${data.llm.model}。` : '已清除规划模型，将使用离线演示导演。', 'success', 5000);
  } catch (error) {
    toast(error.message, 'error', 6000);
  } finally { button.disabled = false; }
}

function bindEvents() {
  $('#newProjectBtn').addEventListener('click', openNewProjectDialog);
  $('#heroNewProjectBtn').addEventListener('click', openNewProjectDialog);
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#heroSettingsBtn').addEventListener('click', openSettings);
  $('#newProjectForm').addEventListener('submit', submitNewProject);
  $('#settingsForm').addEventListener('submit', submitSettings);
  $('#brandHome').addEventListener('click', () => {
    stopPolling();
    state.project = null;
    state.busy = null;
    history.replaceState(null, '', location.pathname);
    renderAll();
  });
  $$('[data-close-dialog]').forEach((button) => button.addEventListener('click', () => {
    const dialog = document.getElementById(button.dataset.closeDialog);
    if (dialog?.open) dialog.close();
  }));
  $$('.modal').forEach((dialog) => dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  }));
  $('#projectList').addEventListener('click', (event) => {
    const button = event.target.closest('[data-project-id]');
    if (button) selectProject(button.dataset.projectId);
  });
  const workbench = $('#workbench');
  workbench.addEventListener('input', (event) => {
    const target = event.target;
    if (target.id === 'projectTitleInput') state.draft.title = target.value;
    else if (target.id === 'projectBriefInput') state.draft.brief = target.value;
    else if (target.id === 'projectVoiceInput') state.draft.voice = target.value;
    else if (target.id === 'feedbackInput') state.feedback = target.value;
  });
  workbench.addEventListener('click', async (event) => {
    const actionEl = event.target.closest('[data-action]');
    if (actionEl) {
      const action = actionEl.dataset.action;
      if (action === 'save-brief') return saveBrief();
      if (action === 'generate') return generateStoryboard();
      if (action === 'revise') return reviseStoryboard();
      if (action === 'render') return renderVideo();
      if (action === 'delete-project') return deleteCurrentProject();
      if (action === 'remove-material') return removeMaterial(actionEl.dataset.id);
      if (action === 'set-ratio') {
        if (state.busy || ['planning', 'rendering'].includes(state.project?.status)) return;
        state.draft.aspectRatio = actionEl.dataset.ratio;
        renderWorkbench();
        return;
      }
      if (action === 'set-style') {
        if (state.busy || ['planning', 'rendering'].includes(state.project?.status)) return;
        state.draft.stylePreset = actionEl.dataset.style || 'auto';
        renderWorkbench();
        return;
      }
      if (action === 'quick-fill') {
        state.feedback = actionEl.dataset.fill || '';
        const input = $('#feedbackInput');
        if (input) { input.value = state.feedback; input.focus(); }
        return;
      }
    }
    if (event.target.closest('#dropzone')) {
      if (!state.busy && !state.uploading) $('#fileInput')?.click();
    }
  });
  workbench.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('#dropzone')) {
      event.preventDefault();
      if (!state.busy && !state.uploading) $('#fileInput')?.click();
    }
  });
  workbench.addEventListener('change', (event) => {
    if (event.target.id === 'fileInput') {
      const files = [...(event.target.files || [])];
      event.target.value = '';
      uploadFiles(files);
    }
  });
  workbench.addEventListener('dragover', (event) => {
    if (event.target.closest('#dropzone') && !state.busy) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      event.target.closest('#dropzone').classList.add('dragging');
    }
  });
  workbench.addEventListener('dragleave', (event) => {
    const zone = event.target.closest('#dropzone');
    if (zone && !zone.contains(event.relatedTarget)) zone.classList.remove('dragging');
  });
  workbench.addEventListener('drop', (event) => {
    const zone = event.target.closest('#dropzone');
    if (!zone) return;
    event.preventDefault();
    zone.classList.remove('dragging');
    if (state.busy || state.uploading) return;
    const files = [...(event.dataTransfer?.files || [])];
    uploadFiles(files);
  });
  window.addEventListener('hashchange', () => {
    const id = location.hash.slice(1);
    if (/^prj_[a-f0-9]{12}$/.test(id) && id !== state.project?.id) selectProject(id);
  });
}

async function boot() {
  bindEvents();
  await Promise.all([loadHealth(), refreshProjects()]);
  const hashId = location.hash.slice(1);
  if (/^prj_[a-f0-9]{12}$/.test(hashId) && state.projects.some((item) => item.id === hashId)) await selectProject(hashId);
  else renderAll();
}
boot();
