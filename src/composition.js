import fs from 'node:fs';
import path from 'node:path';
import { PATTERN_META, STYLE_PRESETS } from './styles.js';
import { materialFilePath, projectDir } from './store.js';
import { ensureDir, escapeHtml, round } from './util.js';

const esc = escapeHtml;

function charSpans(text) {
  return [...String(text || '')].map((char) => `<span class="char">${char === ' ' ? '&nbsp;' : esc(char)}</span>`).join('');
}

function titleSize(text, base) {
  const length = [...String(text || '')].length;
  const factor = length > 24 ? 0.58 : length > 16 ? 0.72 : length > 10 ? 0.84 : length > 6 ? 0.93 : 1;
  return `${Math.round(base * factor)}px`;
}

function fitSize(text, portrait, landscape, square = landscape) {
  return titleSize(text, portrait ? 104 : square ? 96 : landscape);
}

function patternTag(pattern, theme) {
  const meta = PATTERN_META[pattern] || { label: '教学镜头', short: 'LESSON', description: '' };
  const icon = { hook: '?', concept: '◆', process: '↗', compare: '⇄', image_explain: '◎', formula: '∑', example: '✎', summary: '✓' }[pattern] || '▸';
  return `<div class="pattern-tag"><span class="pattern-icon">${icon}</span><span>${esc(meta.label)}</span><span class="pattern-dot">/</span><span class="pattern-style">${esc(theme.sceneLabel || '微课')}</span></div>`;
}

function styleDecor(styleId, index, theme) {
  const n = String(index + 1).padStart(2, '0');
  switch (styleId) {
    case 'chalk':
      return `<div class="deco chalk-dust"></div><div class="deco chalk-scribble">∿∿∿</div>`;
    case 'blueprint':
      return `<div class="deco blueprint-frame"></div><div class="deco blueprint-corner tl"></div><div class="deco blueprint-corner tr"></div><div class="deco blueprint-corner bl"></div><div class="deco blueprint-corner br"></div><div class="deco blueprint-coord">FIG.${n} // ${esc(theme.en)}</div><div class="deco blueprint-scan"></div>`;
    case 'editorial':
      return `<div class="deco editorial-rule"></div><div class="deco editorial-number">${n}</div><div class="deco editorial-label">${esc(theme.en)}</div>`;
    case 'notebook':
      return `<span class="deco tape tape-a"></span><span class="deco tape tape-b"></span><div class="deco notebook-doodle d1">✦</div><div class="deco notebook-doodle d2">✎</div>`;
    case 'papercraft':
      return `<div class="deco paper paper-a"></div><div class="deco paper paper-b"></div><div class="deco paper paper-c"></div><div class="deco paper paper-d"></div>`;
    case 'neonlab':
      return `<div class="deco neon-grid"></div><div class="deco neon-orb orb-1"></div><div class="deco neon-orb orb-2"></div><div class="deco neon-scan"></div><div class="deco neon-coord">NODE.${n} / ${esc(theme.en)}</div>`;
    case 'campus':
      return `<div class="deco campus-shape cs-a"></div><div class="deco campus-shape cs-b"></div><div class="deco campus-shape cs-c"></div><div class="deco campus-sticker">LESSON ${n}</div>`;
    default:
      return '';
  }
}

function conceptMarkup(scene, i, theme, ctx) {
  const points = scene.visual.points?.length ? scene.visual.points : [scene.subtitle || scene.onScreenText];
  const rows = points.map((point, index) => `<div class="point-row" id="scene-${i}-point-${index + 1}"><span class="point-index">${String(index + 1).padStart(2, '0')}</span><p class="point-text">${esc(point)}</p></div>`).join('\n');
  return `${patternTag('concept', theme)}
    <div class="concept-grid">
      <div class="concept-intro">
        <h1 class="section-title" id="scene-${i}-title">${esc(scene.onScreenText)}</h1>
        ${scene.subtitle ? `<p class="lead" id="scene-${i}-subtitle">${esc(scene.subtitle)}</p>` : ''}
        <div class="accent-stroke" id="scene-${i}-accent"></div>
        <div class="lesson-stamp" id="scene-${i}-stamp"><span>KEY IDEA</span><b>${esc(scene.knowledgePointId ? (scene.kpTitle || '核心概念') : '核心概念')}</b></div>
      </div>
      <div class="concept-points" id="scene-${i}-points">${rows}</div>
    </div>`;
}

function hookMarkup(scene, i, theme) {
  return `<div class="deco hook-qmark" id="scene-${i}-qmark">?</div>
    <div class="hook-wrap">
      ${patternTag('hook', theme)}
      <h1 class="hook-title" id="scene-${i}-title">${charSpans(scene.onScreenText)}</h1>
      ${scene.subtitle ? `<p class="hook-lead" id="scene-${i}-subtitle">${esc(scene.subtitle)}</p>` : ''}
      <div class="hook-cue" id="scene-${i}-cue"><span class="cue-line"></span><span class="cue-dot">↓</span><span>带着问题，继续往下看</span><span class="cue-line"></span></div>
    </div>`;
}

function processMarkup(scene, i, theme) {
  let steps = scene.visual.steps || [];
  if (steps.length < 2) steps = [{ title: '观察', detail: '发现现象或条件' }, { title: '联系', detail: '找到背后的规律' }, { title: '解释', detail: '用自己的话说明' }];
  const nodes = steps.map((step, index) => `<div class="process-step ${index % 2 === 1 ? 'step-alt' : ''}" id="scene-${i}-step-${index + 1}"><div class="step-badge"><span>${String(index + 1).padStart(2, '0')}</span></div><div class="step-card"><h3>${esc(step.title)}</h3>${step.detail ? `<p>${esc(step.detail)}</p>` : ''}</div></div>`).join('\n');
  return `${patternTag('process', theme)}
    <div class="process-head">
      <h1 class="section-title" id="scene-${i}-title">${esc(scene.onScreenText)}</h1>
      ${scene.subtitle ? `<p class="lead" id="scene-${i}-subtitle">${esc(scene.subtitle)}</p>` : ''}
    </div>
    <div class="process-flow cols-${steps.length}">
      <div class="process-track"><div class="process-path" id="scene-${i}-path"></div></div>
      ${nodes}
    </div>`;
}

function compareMarkup(scene, i, theme) {
  const cmp = scene.visual.compare || { left: { title: '对象 A', items: [] }, right: { title: '对象 B', items: [] } };
  const side = (which, data, badge) => `<div class="compare-card ${which}" id="scene-${i}-${which}">
      <div class="compare-badge">${badge}</div>
      <h3>${esc(data.title || (which === 'left' ? '要点 A' : '要点 B'))}</h3>
      <ul>${(data.items || []).map((item, idx) => `<li id="scene-${i}-${which}-item-${idx + 1}"><span></span>${esc(item)}</li>`).join('')}</ul>
    </div>`;
  return `${patternTag('compare', theme)}
    <div class="compare-head">
      <h1 class="section-title" id="scene-${i}-title">${esc(scene.onScreenText)}</h1>
      ${scene.subtitle ? `<p class="lead" id="scene-${i}-subtitle">${esc(scene.subtitle)}</p>` : ''}
    </div>
    <div class="compare-grid">
      ${side('left', cmp.left, 'A')}
      <div class="compare-vs" id="scene-${i}-vs"><span>VS</span></div>
      ${side('right', cmp.right, 'B')}
    </div>`;
}

function formulaMarkup(scene, i, theme, ctx) {
  const formula = scene.visual.formula || scene.onScreenText;
  const points = scene.visual.points || [];
  const chips = points.map((point, idx) => `<div class="formula-chip" id="scene-${i}-chip-${idx + 1}"><span>${String(idx + 1).padStart(2, '0')}</span><p>${esc(point)}</p></div>`).join('\n');
  return `<div class="deco formula-orbit" id="scene-${i}-orbit"></div>
    <div class="formula-layout">
      <div class="formula-head">${patternTag('formula', theme)}${scene.subtitle ? `<p class="lead" id="scene-${i}-subtitle">${esc(scene.subtitle)}</p>` : ''}</div>
      <div class="formula-stage">
        <div class="formula-bracket left">&lt;</div>
        <h1 class="formula-title" id="scene-${i}-title">${esc(formula)}</h1>
        <div class="formula-bracket right">&gt;</div>
        <div class="formula-glowline" id="scene-${i}-glowline"></div>
      </div>
      <div class="formula-notes">${chips}</div>
    </div>`;
}

function exampleMarkup(scene, i, theme) {
  let steps = scene.visual.steps || [];
  if (steps.length < 2) steps = [{ title: '审题', detail: '圈出已知与所求' }, { title: '建模', detail: '把条件对应到知识点' }, { title: '检查', detail: '带着答案回到题目' }];
  const note = scene.visual.points?.[0] || scene.subtitle || '';
  const rows = steps.map((step, idx) => `<div class="example-step" id="scene-${i}-step-${idx + 1}"><span class="step-check">✓</span><div><small>STEP ${String(idx + 1).padStart(2, '0')}</small><h3>${esc(step.title)}</h3>${step.detail ? `<p>${esc(step.detail)}</p>` : ''}</div></div>`).join('\n');
  return `${patternTag('example', theme)}
    <div class="example-grid">
      <div class="example-intro">
        <div class="example-kicker">WORKED EXAMPLE</div>
        <h1 class="section-title" id="scene-${i}-title">${esc(scene.onScreenText)}</h1>
        ${scene.subtitle ? `<p class="lead" id="scene-${i}-subtitle">${esc(scene.subtitle)}</p>` : ''}
        ${note ? `<div class="example-prompt" id="scene-${i}-prompt"><span>思路提示</span><p>${esc(note)}</p></div>` : ''}
      </div>
      <div class="example-board" id="scene-${i}-board">${rows}</div>
    </div>`;
}

function imageExplainMarkup(scene, i, theme, ctx) {
  const callouts = scene.visual.callouts?.length ? scene.visual.callouts : [{ x: 65, y: 36, label: '观察一', text: scene.subtitle || scene.onScreenText }];
  const notes = callouts.map((item, idx) => `<div class="callout-note" id="scene-${i}-note-${idx + 1}"><span class="note-no">${idx + 1}</span><div><strong>${esc(item.label)}</strong><p>${esc(item.text)}</p></div></div>`).join('\n');
  const pins = callouts.map((item, idx) => `<div class="callout-pin" id="scene-${i}-pin-${idx + 1}" style="left:${Number(item.x).toFixed(1)}%;top:${Number(item.y).toFixed(1)}%"><span class="pin-core">${idx + 1}</span><span class="pin-ring"></span></div>`).join('\n');
  const media = ctx.material.kind === 'video'
    ? `<video class="figure-img" id="scene-${i}-figure" src="${esc(ctx.asset)}" muted playsinline preload="auto"></video>`
    : `<img class="figure-img" id="scene-${i}-figure" src="${esc(ctx.asset)}" alt="${esc(scene.onScreenText)}" />`;
  return `${patternTag('image_explain', theme)}
    <div class="image-layout">
      <div class="image-copy">
        <h1 class="section-title" id="scene-${i}-title">${esc(scene.onScreenText)}</h1>
        ${scene.subtitle ? `<p class="lead" id="scene-${i}-subtitle">${esc(scene.subtitle)}</p>` : ''}
        <div class="callout-notes">${notes}</div>
      </div>
      <div class="figure-stage" id="scene-${i}-stage">
        <div class="figure-frame" id="scene-${i}-frame">
          <div class="figure-mat">
            ${media}
            ${pins}
          </div>
          <div class="figure-caption"><span>图源</span><b>${esc(ctx.material.originalName)}</b><i>FIG. ${String(ctx.index + 1).padStart(2, '0')}</i></div>
        </div>
      </div>
    </div>`;
}

function summaryMarkup(scene, i, theme) {
  const points = scene.visual.points?.length ? scene.visual.points : [scene.onScreenText];
  const cards = points.map((point, idx) => `<div class="summary-card" id="scene-${i}-card-${idx + 1}"><span class="summary-num">${String(idx + 1).padStart(2, '0')}</span><p>${esc(point)}</p><span class="summary-check">✓</span></div>`).join('\n');
  return `${patternTag('summary', theme)}
    <div class="summary-head">
      <h1 class="section-title" id="scene-${i}-title">${esc(scene.onScreenText)}</h1>
      ${scene.subtitle ? `<p class="lead" id="scene-${i}-subtitle">${esc(scene.subtitle)}</p>` : ''}
    </div>
    <div class="summary-board" id="scene-${i}-board">
      <div class="summary-spine" id="scene-${i}-spine"></div>
      <div class="summary-cards cols-${points.length}">${cards}</div>
    </div>`;
}

function buildScene(scene, index, ctx) {
  const i = index + 1;
  const p = scene.pattern;
  const theme = ctx.theme;
  const content = p === 'hook' ? hookMarkup(scene, i, theme)
    : p === 'concept' ? conceptMarkup(scene, i, theme, ctx)
      : p === 'process' ? processMarkup(scene, i, theme)
        : p === 'compare' ? compareMarkup(scene, i, theme)
          : p === 'formula' ? formulaMarkup(scene, i, theme, ctx)
            : p === 'image_explain' ? imageExplainMarkup(scene, i, theme, ctx)
              : p === 'example' ? exampleMarkup(scene, i, theme)
                : summaryMarkup(scene, i, theme);
  const extraMedia = p !== 'image_explain' && ctx.material && ctx.asset
    ? `<div class="context-visual" id="scene-${i}-context">${ctx.material.kind === 'video' ? `<video src="${esc(ctx.asset)}" muted playsinline preload="auto"></video>` : `<img src="${esc(ctx.asset)}" alt="" />`}</div>`
    : '';
  return `<section id="scene-${i}" class="clip scene style-${ctx.styleId} pattern-${p} ${ctx.isPortrait ? 'portrait' : ctx.isSquare ? 'square' : 'landscape'}" data-start="${scene.start.toFixed(3)}" data-duration="${scene.duration.toFixed(3)}" data-track-index="2" style="${esc(ctx.inlineVars)}">
      ${styleDecor(ctx.styleId, index, theme)}
      ${extraMedia}
      <div class="scene-copy" id="scene-${i}-copy">${content}</div>
    </section>`;
}

function buildCss(width, height, theme) {
  const portrait = height > width;
  const square = width === height;
  const c = theme.colors;
  const pad = portrait ? '7.2% 8%' : square ? '7% 7.8%' : '72px 7.4% 66px';
  const titleMax = portrait ? '94%' : '88%';
  return `
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #07090c; }
body { font-family: Inter, "Segoe UI", "Microsoft YaHei", sans-serif; -webkit-font-smoothing: antialiased; }
#root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; background: ${c.bg}; }
.scene { position: absolute; left: 0; top: 0; width: ${width}px; height: ${height}px; overflow: hidden; z-index: 2; color: var(--ink); background: var(--bg); font-family: var(--font-body); isolation: isolate; }
.scene-copy { position: absolute; inset: 0; z-index: 6; display: flex; flex-direction: column; padding: ${pad}; }
.deco { position: absolute; pointer-events: none; z-index: 1; }
.pattern-tag { display: inline-flex; align-items: center; gap: 13px; color: var(--accent); font-family: var(--font-mono); font-size: 22px; font-weight: 700; letter-spacing: 0.11em; line-height: 1; text-transform: uppercase; margin-bottom: 24px; }
.pattern-icon { width: 44px; height: 44px; border-radius: 50%; display: inline-grid; place-items: center; background: var(--accent); color: var(--bg); font-size: 24px; font-weight: 800; letter-spacing: 0; }
.pattern-dot { opacity: 0.4; }
.pattern-style { color: var(--muted); font-weight: 500; }
.section-title, .hook-title, .formula-title { font-family: var(--font-display); font-weight: 800; }
.section-title { max-width: ${titleMax}; font-size: var(--title-size); line-height: 1.08; letter-spacing: -0.035em; color: var(--ink); text-wrap: balance; }
.lead { margin-top: 22px; color: var(--muted); font-size: 34px; line-height: 1.55; max-width: 670px; font-weight: 450; }
.accent-stroke { width: 112px; height: 7px; border-radius: 20px; background: var(--accent); margin-top: 32px; transform-origin: 0% 50%; }
.landscape .pattern-tag { font-size: 22px; }
.portrait .lead { font-size: 36px; }

/* ─── hooks ───────────────────────────────────────────── */
.pattern-hook .scene-copy { align-items: center; justify-content: center; text-align: center; padding-left: 11%; padding-right: 11%; }
.hook-wrap { position: relative; z-index: 3; display: flex; flex-direction: column; align-items: center; width: 100%; }
.hook-title { font-size: var(--title-size); line-height: 1.06; letter-spacing: -0.03em; color: var(--ink); max-width: 90%; text-wrap: balance; }
.hook-title .char { display: inline-block; will-change: transform; }
.hook-lead { margin-top: 32px; color: var(--muted); font-size: 37px; line-height: 1.6; max-width: 860px; }
.hook-cue { display: flex; align-items: center; gap: 15px; margin-top: 54px; color: var(--accent); font-family: var(--font-mono); font-size: 20px; font-weight: 600; letter-spacing: 0.08em; }
.cue-line { display: inline-block; width: 64px; height: 2px; background: var(--accent); opacity: 0.55; }
.cue-dot { display: inline-grid; place-items: center; width: 35px; height: 35px; border-radius: 50%; border: 2px solid var(--accent); font-size: 22px; }
.hook-qmark { right: 2%; top: -12%; font-family: var(--font-display); font-size: 760px; line-height: 1; font-weight: 900; color: var(--accent); opacity: 0.055; z-index: 0; }

/* ─── concept ─────────────────────────────────────────── */
.pattern-concept .scene-copy { justify-content: center; }
.concept-grid { display: grid; grid-template-columns: 0.86fr 1.14fr; gap: 68px; align-items: center; flex: 1; min-height: 0; }
.concept-intro { padding-bottom: 12px; }
.concept-points { display: flex; flex-direction: column; gap: 19px; }
.point-row { position: relative; display: flex; align-items: flex-start; gap: 22px; padding: 24px 28px; background: var(--card); border: 1.5px solid rgba(127,127,127,0.2); border-radius: 20px; box-shadow: 0 20px 46px rgba(0,0,0,0.16); overflow: hidden; }
.point-row::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 6px; background: var(--accent); opacity: 0.92; }
.point-index { flex: 0 0 auto; display: inline-grid; place-items: center; width: 57px; height: 57px; border-radius: 16px; background: var(--accent); color: var(--bg); font-family: var(--font-mono); font-size: 22px; font-weight: 700; }
.point-text { font-size: 35px; line-height: 1.52; font-weight: 520; color: var(--ink); overflow-wrap: anywhere; }
.lesson-stamp { display: inline-flex; flex-direction: column; gap: 4px; margin-top: 40px; padding: 10px 19px; border-left: 4px solid var(--accent2); background: var(--card); border-radius: 0 11px 11px 0; }
.lesson-stamp span { font-family: var(--font-mono); font-size: 13px; letter-spacing: 0.14em; color: var(--accent2); font-weight: 700; }
.lesson-stamp b { font-size: 23px; font-weight: 650; }

/* ─── process ─────────────────────────────────────────── */
.pattern-process .scene-copy { justify-content: center; }
.process-head { max-width: 1150px; margin-bottom: 38px; }
.process-head .lead { margin-top: 14px; font-size: 30px; }
.process-flow { position: relative; display: grid; grid-template-columns: repeat(4, 1fr); gap: 27px; align-items: stretch; margin-top: 8px; }
.process-flow.cols-2 { grid-template-columns: repeat(2, 1fr); }
.process-flow.cols-3 { grid-template-columns: repeat(3, 1fr); }
.process-track { position: absolute; left: 48px; right: 48px; top: 38px; height: 5px; background: rgba(127,127,127,0.2); border-radius: 10px; overflow: hidden; z-index: 0; }
.process-path { width: 100%; height: 100%; background: linear-gradient(90deg, var(--accent), var(--accent2)); transform-origin: 0% 50%; }
.process-step { position: relative; z-index: 2; display: flex; flex-direction: column; align-items: center; }
.step-badge { width: 79px; height: 79px; display: grid; place-items: center; border-radius: 50%; background: var(--accent); color: var(--bg); border: 7px solid var(--bg); box-shadow: 0 0 0 3px var(--accent); margin-bottom: 28px; font-family: var(--font-mono); font-size: 26px; font-weight: 700; }
.step-card { width: 100%; min-height: 255px; background: var(--card); border: 1.5px solid rgba(127,127,127,0.2); border-radius: 23px; padding: 30px 27px; box-shadow: 0 18px 40px rgba(0,0,0,0.15); }
.step-card h3 { font-size: 37px; font-weight: 750; line-height: 1.32; color: var(--ink); letter-spacing: -0.02em; }
.step-card p { margin-top: 14px; color: var(--muted); font-size: 27px; line-height: 1.65; }
.process-step.step-alt .step-badge { background: var(--accent2); box-shadow: 0 0 0 3px var(--accent2); }
.process-step.step-alt .step-card { background: var(--card2); }

/* ─── compare ─────────────────────────────────────────── */
.pattern-compare .scene-copy { justify-content: center; }
.compare-head { margin-bottom: 26px; }
.compare-head .lead { margin-top: 12px; font-size: 29px; }
.compare-grid { position: relative; display: grid; grid-template-columns: 1fr 100px 1fr; align-items: stretch; gap: 0; }
.compare-card { padding: 31px 35px 32px; border-radius: 26px; background: var(--card); border: 2px solid rgba(127,127,127,0.2); min-height: 360px; box-shadow: 0 22px 50px rgba(0,0,0,0.16); position: relative; }
.compare-card.left { border-top: 8px solid var(--accent); }
.compare-card.right { border-top: 8px solid var(--accent2); background: var(--card2); }
.compare-badge { display: inline-grid; place-items: center; width: 51px; height: 51px; border-radius: 15px; background: var(--accent); color: var(--bg); font-family: var(--font-mono); font-size: 24px; font-weight: 800; margin-bottom: 15px; }
.compare-card.right .compare-badge { background: var(--accent2); color: var(--bg); }
.compare-card h3 { font-family: var(--font-display); font-size: 46px; font-weight: 780; line-height: 1.3; margin-bottom: 20px; }
.compare-card ul { list-style: none; display: flex; flex-direction: column; gap: 16px; }
.compare-card li { display: flex; gap: 15px; align-items: flex-start; font-size: 30px; line-height: 1.55; color: var(--ink); font-weight: 500; }
.compare-card li span { flex: 0 0 auto; width: 10px; height: 10px; border-radius: 50%; background: var(--accent); margin-top: 17px; }
.compare-card.right li span { background: var(--accent2); }
.compare-vs { display: grid; place-items: center; position: relative; z-index: 5; }
.compare-vs span { display: grid; place-items: center; width: 89px; height: 89px; border-radius: 50%; background: var(--ink); color: var(--bg); font-family: var(--font-mono); font-weight: 800; font-size: 27px; letter-spacing: -0.04em; border: 6px solid var(--bg); box-shadow: 0 10px 30px rgba(0,0,0,0.24); }

/* ─── formula ─────────────────────────────────────────── */
.pattern-formula .scene-copy { justify-content: center; }
.formula-layout { display: flex; flex-direction: column; align-items: center; text-align: center; position: relative; z-index: 3; }
.formula-head { display: flex; flex-direction: column; align-items: center; }
.formula-head .lead { margin: 0 0 26px; max-width: 900px; }
.formula-stage { position: relative; display: flex; align-items: center; justify-content: center; gap: 24px; padding: 28px 52px 35px; max-width: 92%; }
.formula-title { font-family: var(--font-mono); font-size: var(--title-size); font-weight: 700; color: var(--ink); line-height: 1.3; text-shadow: 0 0 42px rgba(255,255,255,0.12); overflow-wrap: anywhere; }
.formula-bracket { font-family: var(--font-mono); color: var(--accent); font-size: 110px; font-weight: 300; opacity: 0.8; line-height: 1; }
.formula-glowline { position: absolute; left: 9%; right: 9%; bottom: 0; height: 5px; border-radius: 20px; background: linear-gradient(90deg, transparent, var(--accent), var(--accent2), transparent); transform-origin: 50% 50%; }
.formula-notes { display: flex; flex-wrap: wrap; justify-content: center; gap: 15px; margin-top: 36px; max-width: 1480px; }
.formula-chip { display: flex; align-items: center; gap: 13px; text-align: left; background: var(--card); border: 1.5px solid rgba(127,127,127,0.2); border-radius: 14px; padding: 15px 21px; max-width: 620px; box-shadow: 0 12px 30px rgba(0,0,0,0.14); }
.formula-chip > span { flex: 0 0 auto; display: grid; place-items: center; min-width: 41px; height: 41px; border-radius: 10px; background: var(--accent2); color: var(--bg); font-family: var(--font-mono); font-size: 16px; font-weight: 800; }
.formula-chip p { font-size: 28px; line-height: 1.55; color: var(--ink); font-weight: 500; }
.formula-orbit { left: 10%; top: 10%; width: 70%; height: 80%; border-radius: 50%; border: 1.5px dashed var(--accent2); opacity: 0.23; }

/* ─── image explain ───────────────────────────────────── */
.pattern-image_explain .scene-copy { padding-top: 61px; padding-bottom: 58px; justify-content: center; }
.image-layout { display: grid; grid-template-columns: 0.74fr 1.26fr; gap: 56px; align-items: center; flex: 1; min-height: 0; }
.image-copy { min-width: 0; padding-bottom: 8px; }
.image-copy .lead { margin-top: 16px; font-size: 30px; }
.callout-notes { display: flex; flex-direction: column; gap: 12px; margin-top: 28px; }
.callout-note { display: flex; align-items: flex-start; gap: 14px; padding: 13px 17px; background: var(--card); border: 1.5px solid rgba(127,127,127,0.18); border-radius: 15px; box-shadow: 0 10px 24px rgba(0,0,0,0.11); }
.note-no { flex: 0 0 auto; display: inline-grid; place-items: center; width: 38px; height: 38px; border-radius: 50%; background: var(--accent); color: var(--bg); font-family: var(--font-mono); font-size: 18px; font-weight: 800; }
.callout-note strong { display: block; color: var(--accent); font-size: 24px; line-height: 1.3; font-weight: 750; margin-bottom: 3px; }
.callout-note p { color: var(--ink); font-size: 24px; line-height: 1.5; font-weight: 480; }
.figure-stage { min-width: 0; height: 100%; display: flex; align-items: center; justify-content: center; position: relative; }
.figure-stage::before { content: ""; position: absolute; inset: 2% -1% -2% 3%; border-radius: 32px; background: var(--accent); opacity: 0.16; transform: rotate(2.2deg); }
.figure-frame { position: relative; z-index: 2; width: 100%; height: 88%; background: var(--card); border: 2px solid rgba(127,127,127,0.24); border-radius: 27px; padding: 17px 17px 10px; box-shadow: 0 30px 75px rgba(0,0,0,0.27); display: flex; flex-direction: column; }
.figure-mat { position: relative; flex: 1; min-height: 0; border-radius: 16px; overflow: hidden; background: #0b1020; }
.figure-img { width: 100%; height: 100%; object-fit: contain; display: block; transform-origin: 50% 50%; }
.callout-pin { position: absolute; width: 52px; height: 52px; margin-left: -26px; margin-top: -26px; z-index: 5; display: grid; place-items: center; }
.pin-core { position: relative; z-index: 2; width: 45px; height: 45px; display: grid; place-items: center; background: var(--accent); color: var(--bg); border-radius: 50%; border: 4px solid #fff8e8; font-family: var(--font-mono); font-weight: 800; font-size: 22px; box-shadow: 0 5px 20px rgba(0,0,0,0.38); }
.callout-pin:nth-of-type(even) .pin-core { background: var(--accent2); }
.pin-ring { position: absolute; inset: 0; border-radius: 50%; border: 3px solid var(--accent); opacity: 0; }
.figure-caption { display: flex; align-items: center; gap: 10px; padding: 11px 7px 3px; color: var(--muted); font-size: 18px; line-height: 1.2; }
.figure-caption span { font-family: var(--font-mono); font-size: 13px; letter-spacing: 0.1em; color: var(--accent); padding: 4px 8px; border-radius: 6px; background: var(--card2); }
.figure-caption b { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 550; }
.figure-caption i { font-style: normal; font-family: var(--font-mono); font-size: 13px; opacity: 0.7; }

/* ─── example ─────────────────────────────────────────── */
.pattern-example .scene-copy { justify-content: center; }
.example-grid { display: grid; grid-template-columns: 0.82fr 1.18fr; gap: 66px; align-items: center; flex: 1; min-height: 0; }
.example-kicker { color: var(--accent2); font-family: var(--font-mono); font-size: 19px; font-weight: 700; letter-spacing: 0.16em; margin-bottom: 10px; }
.example-intro .lead { margin-top: 16px; font-size: 31px; }
.example-prompt { margin-top: 27px; padding: 19px 22px; border-radius: 16px; border: 1.5px solid rgba(127,127,127,0.22); background: var(--card); max-width: 550px; position: relative; }
.example-prompt span { display: inline-block; padding: 4px 10px; border-radius: 7px; background: var(--accent); color: var(--bg); font-size: 18px; font-weight: 750; margin-bottom: 7px; }
.example-prompt p { font-size: 27px; line-height: 1.6; color: var(--ink); }
.example-board { background: var(--card); border: 1.5px solid rgba(127,127,127,0.2); border-radius: 25px; padding: 26px 31px; box-shadow: 0 24px 56px rgba(0,0,0,0.18); display: flex; flex-direction: column; gap: 4px; position: relative; }
.example-step { display: flex; align-items: flex-start; gap: 17px; padding: 13px 0; position: relative; }
.example-step:not(:last-child)::after { content: ""; position: absolute; left: 19px; top: 51px; bottom: -10px; width: 2px; background: rgba(127,127,127,0.25); }
.step-check { flex: 0 0 auto; width: 39px; height: 39px; display: grid; place-items: center; border-radius: 50%; border: 2px solid var(--accent2); color: var(--accent2); background: var(--card); font-size: 21px; font-weight: 800; position: relative; z-index: 2; }
.example-step small { display: block; color: var(--accent2); font-family: var(--font-mono); font-size: 14px; letter-spacing: 0.1em; font-weight: 700; margin-bottom: 3px; }
.example-step h3 { font-size: 31px; line-height: 1.35; font-weight: 720; }
.example-step p { margin-top: 4px; font-size: 25px; line-height: 1.55; color: var(--muted); }

/* ─── summary ─────────────────────────────────────────── */
.pattern-summary .scene-copy { justify-content: center; }
.summary-head { margin-bottom: 26px; }
.summary-head .lead { margin-top: 12px; font-size: 29px; }
.summary-board { position: relative; padding-top: 15px; }
.summary-spine { position: absolute; left: 5%; right: 5%; top: 61px; height: 4px; border-radius: 4px; background: linear-gradient(90deg, var(--accent), var(--accent2)); transform-origin: 0% 50%; }
.summary-cards { position: relative; display: grid; grid-template-columns: repeat(4, 1fr); gap: 23px; z-index: 2; align-items: stretch; }
.summary-cards.cols-1 { grid-template-columns: minmax(420px, 730px); }
.summary-cards.cols-2 { grid-template-columns: repeat(2, 1fr); }
.summary-cards.cols-3 { grid-template-columns: repeat(3, 1fr); }
.summary-card { position: relative; min-height: 245px; padding: 31px 26px 27px; background: var(--card); border: 1.5px solid rgba(127,127,127,0.21); border-radius: 23px; box-shadow: 0 20px 46px rgba(0,0,0,0.16); display: flex; flex-direction: column; }
.summary-num { display: inline-grid; place-items: center; width: 59px; height: 59px; border-radius: 16px; background: var(--accent); color: var(--bg); font-family: var(--font-mono); font-size: 23px; font-weight: 800; margin-bottom: 19px; }
.summary-card:nth-child(even) .summary-num { background: var(--accent2); }
.summary-card p { font-size: 33px; font-weight: 640; line-height: 1.46; color: var(--ink); flex: 1; }
.summary-check { align-self: flex-end; display: inline-grid; place-items: center; width: 37px; height: 37px; border-radius: 50%; background: var(--accent2); color: var(--bg); font-weight: 850; font-size: 21px; margin-top: 14px; }

/* ─── optional contextual visual ─────────────────────── */
.context-visual { position: absolute; z-index: 1; right: 4%; top: 9%; width: 40%; height: 82%; border-radius: 30px; overflow: hidden; opacity: 0.17; -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 42%); mask-image: linear-gradient(90deg, transparent 0%, #000 42%); }
.context-visual img, .context-visual video { width: 100%; height: 100%; object-fit: cover; display: block; }

/* ═══ Style grammars ═══════════════════════════════════ */
.style-chalk { background-color: var(--bg); background-image: radial-gradient(rgba(255,255,255,0.11) 0.8px, transparent 1px), radial-gradient(rgba(255,255,255,0.055) 0.7px, transparent 1px); background-size: 9px 9px, 15px 15px; background-position: 0 0, 5px 4px; }
.style-chalk .section-title, .style-chalk .hook-title { font-family: var(--font-display); font-weight: 800; letter-spacing: 0.01em; }
.style-chalk .pattern-icon { border-radius: 45% 55% 52% 48% / 49% 44% 56% 51%; }
.style-chalk .point-row, .style-chalk .step-card, .style-chalk .compare-card, .style-chalk .callout-note, .style-chalk .formula-chip, .style-chalk .example-board, .style-chalk .example-prompt, .style-chalk .summary-card, .style-chalk .figure-frame { border: 2px dashed rgba(248,241,220,0.3); box-shadow: none; background: rgba(255,255,255,0.045); }
.style-chalk .process-step.step-alt .step-card { background: rgba(255,255,255,0.07); }
.style-chalk .accent-stroke { border-radius: 52% 48% 44% 56% / 58% 42% 58% 42%; height: 9px; background: var(--accent); opacity: 0.9; }
.style-chalk .chalk-dust { inset: 0; background: radial-gradient(ellipse at 78% 16%, rgba(255,255,255,0.075), transparent 43%); }
.style-chalk .chalk-scribble { right: 4.5%; bottom: 5%; font-family: cursive; color: var(--accent2); font-size: 57px; opacity: 0.25; transform: rotate(-8deg); }
.style-chalk .pattern-style { color: var(--accent2); }
.style-chalk .summary-spine, .style-chalk .process-track { border-radius: 55% 45% 48% 52% / 50% 60% 40% 50%; }
.style-chalk .hook-title { color: #fff5d6; }
.style-chalk .point-index, .style-chalk .step-badge, .style-chalk .summary-num, .style-chalk .compare-badge, .style-chalk .note-no, .style-chalk .formula-chip > span, .style-chalk .pattern-icon, .style-chalk .pin-core { border-radius: 46% 54% 49% 51% / 53% 47% 53% 47%; color: #10251f; }

.style-blueprint { background-color: var(--bg); background-image: linear-gradient(rgba(66,217,255,0.095) 1px, transparent 1px), linear-gradient(90deg, rgba(66,217,255,0.095) 1px, transparent 1px), linear-gradient(rgba(66,217,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(66,217,255,0.04) 1px, transparent 1px); background-size: 110px 110px, 110px 110px, 22px 22px, 22px 22px; }
.style-blueprint .section-title, .style-blueprint .hook-title { font-family: var(--font-body); font-weight: 820; letter-spacing: -0.035em; }
.style-blueprint .pattern-tag { letter-spacing: 0.18em; }
.style-blueprint .point-row, .style-blueprint .step-card, .style-blueprint .compare-card, .style-blueprint .example-board, .style-blueprint .example-prompt, .style-blueprint .summary-card, .style-blueprint .figure-frame, .style-blueprint .formula-chip { border-radius: 5px; border: 1.5px solid rgba(66,217,255,0.3); background: rgba(8,34,59,0.82); box-shadow: 0 0 26px rgba(66,217,255,0.055); }
.style-blueprint .point-index, .style-blueprint .step-badge, .style-blueprint .summary-num, .style-blueprint .compare-badge, .style-blueprint .note-no, .style-blueprint .formula-chip > span, .style-blueprint .pattern-icon { border-radius: 3px; }
.style-blueprint .point-row::before { width: 4px; background: var(--accent); box-shadow: 0 0 13px var(--accent); }
.style-blueprint .accent-stroke { height: 4px; width: 150px; background: var(--accent); box-shadow: 0 0 15px var(--accent); }
.style-blueprint .blueprint-frame { inset: 29px; border: 1.5px solid rgba(66,217,255,0.22); z-index: 0; }
.style-blueprint .blueprint-corner { width: 24px; height: 24px; border-color: var(--accent); border-style: solid; opacity: 0.8; }
.style-blueprint .blueprint-corner.tl { left: 29px; top: 29px; border-width: 3px 0 0 3px; }
.style-blueprint .blueprint-corner.tr { right: 29px; top: 29px; border-width: 3px 3px 0 0; }
.style-blueprint .blueprint-corner.bl { left: 29px; bottom: 29px; border-width: 0 0 3px 3px; }
.style-blueprint .blueprint-corner.br { right: 29px; bottom: 29px; border-width: 0 3px 3px 0; }
.style-blueprint .blueprint-coord { right: 57px; top: 48px; color: var(--accent); opacity: 0.56; font-family: var(--font-mono); font-size: 14px; letter-spacing: 0.1em; }
.style-blueprint .blueprint-scan { left: 30px; right: 30px; top: 30px; height: 2px; background: linear-gradient(90deg, transparent, var(--accent), transparent); opacity: 0.42; box-shadow: 0 0 16px var(--accent); }
.style-blueprint .hook-qmark { color: var(--accent); opacity: 0.075; }
.style-blueprint .formula-title { color: #e9fbff; text-shadow: 0 0 30px rgba(66,217,255,0.3); }
.style-blueprint .step-card { border-left: 4px solid var(--accent2); }

.style-editorial { background-color: var(--bg); background-image: radial-gradient(rgba(60,45,30,0.055) 0.6px, transparent 0.7px); background-size: 5px 5px; }
.style-editorial .section-title, .style-editorial .hook-title, .style-editorial .formula-title, .style-editorial .compare-card h3 { font-family: var(--font-display); font-weight: 800; letter-spacing: -0.04em; }
.style-editorial .hook-title { font-weight: 800; }
.style-editorial .pattern-tag { color: var(--accent); letter-spacing: 0.14em; border-bottom: 2px solid var(--accent); padding-bottom: 13px; }
.style-editorial .pattern-icon { border-radius: 0; width: 36px; height: 36px; font-size: 20px; }
.style-editorial .point-row, .style-editorial .step-card, .style-editorial .compare-card, .style-editorial .example-board, .style-editorial .example-prompt, .style-editorial .summary-card, .style-editorial .formula-chip, .style-editorial .figure-frame { border-radius: 2px; background: var(--card); border: 1px solid rgba(35,29,22,0.18); box-shadow: 7px 7px 0 rgba(35,29,22,0.075); }
.style-editorial .point-row { border-left: 0; border-top: 3px solid var(--ink); padding: 21px 26px; }
.style-editorial .point-row::before { display: none; }
.style-editorial .point-index { border-radius: 0; background: transparent; color: var(--accent); font-family: var(--font-display); font-size: 35px; width: 53px; align-self: flex-start; }
.style-editorial .point-text { font-family: var(--font-body); font-size: 33px; }
.style-editorial .step-badge { border-radius: 0; border: 1px solid rgba(35,29,22,0.24); background: var(--card); color: var(--accent); box-shadow: none; font-family: var(--font-display); font-size: 29px; }
.style-editorial .step-card { border-top: 3px solid var(--accent); }
.style-editorial .process-path { background: var(--accent); }
.style-editorial .compare-card.left { border-top: 5px solid var(--accent); }
.style-editorial .compare-card.right { border-top: 5px solid var(--accent2); background: var(--cardAlt); }
.style-editorial .compare-badge { border-radius: 0; }
.style-editorial .compare-vs span { background: var(--accent); color: #fff8ec; border-color: var(--bg); font-family: var(--font-display); }
.style-editorial .summary-num, .style-editorial .note-no, .style-editorial .formula-chip > span { border-radius: 0; }
.style-editorial .summary-card { border-top: 4px solid var(--ink); }
.style-editorial .summary-check { border-radius: 0; }
.style-editorial .editorial-rule { top: 56px; left: 7.4%; right: 7.4%; height: 1.5px; background: rgba(31,28,24,0.25); }
.style-editorial .editorial-number { right: 5.3%; top: 1%; font-family: var(--font-display); font-weight: 900; font-size: 310px; line-height: 1; color: var(--ink); opacity: 0.045; }
.style-editorial .editorial-label { left: 7.4%; top: 25px; color: var(--muted); font-family: var(--font-mono); font-size: 13px; letter-spacing: 0.17em; }
.style-editorial .accent-stroke { width: 134px; height: 6px; background: var(--accent); }
.style-editorial .figure-stage::before { border-radius: 4px; background: var(--accent); opacity: 0.14; transform: rotate(1.4deg); }
.style-editorial .formula-title { font-family: var(--font-display); font-style: italic; }
.style-editorial .formula-bracket { color: var(--accent); font-family: var(--font-display); }
.style-editorial .hook-qmark { color: var(--accent); opacity: 0.07; font-family: var(--font-display); }

.style-notebook { background-color: var(--bg); background-image: linear-gradient(rgba(83,129,179,0.15) 1.5px, transparent 1.5px); background-size: 100% 62px; background-position: 0 24px; }
.style-notebook::before { content: ""; position: absolute; left: 89px; top: 0; bottom: 0; width: 3px; background: rgba(255,107,107,0.33); z-index: 1; }
.style-notebook .scene-copy { padding-left: 8.7%; }
.style-notebook .section-title, .style-notebook .hook-title { font-family: var(--font-display); font-weight: 800; letter-spacing: -0.02em; }
.style-notebook .pattern-tag { color: var(--ink); background: rgba(255,224,102,0.7); padding: 11px 17px 11px 12px; border-radius: 7px; transform: rotate(-1deg); align-self: flex-start; letter-spacing: 0.05em; }
.style-notebook .pattern-icon { width: 38px; height: 38px; background: var(--accent); color: white; font-size: 20px; border-radius: 10px; }
.style-notebook .pattern-style { color: #6c5b4b; }
.style-notebook .point-row, .style-notebook .step-card, .style-notebook .compare-card, .style-notebook .example-board, .style-notebook .example-prompt, .style-notebook .summary-card, .style-notebook .callout-note, .style-notebook .formula-chip, .style-notebook .figure-frame { background: var(--card); border-radius: 17px; border: 2px solid rgba(59,48,40,0.18); box-shadow: 4px 5px 0 rgba(59,48,40,0.12); }
.style-notebook .point-row::before { display: none; }
.style-notebook .point-row:nth-child(odd) { background: #fff4c4; }
.style-notebook .point-index { border-radius: 50%; background: var(--accent); color: white; font-family: var(--font-body); font-weight: 800; }
.style-notebook .accent-stroke { height: 15px; width: 71%; max-width: 330px; border-radius: 4px; background: rgba(255,224,102,0.72); margin-top: 25px; margin-left: 0; opacity: 0.9; }
.style-notebook .lesson-stamp { border-left: 0; border-radius: 10px; background: #ffe6a1; transform: rotate(-1deg); border: 1.5px dashed rgba(59,48,40,0.26); }
.style-notebook .step-badge { background: var(--accent); color: white; border-color: var(--bg); box-shadow: 0 0 0 3px var(--accent); }
.style-notebook .process-path { background: var(--accent); border-radius: 10px; }
.style-notebook .step-card { box-shadow: 4px 5px 0 rgba(59,48,40,0.12); }
.style-notebook .process-step.step-alt .step-card { background: #fff4c4; }
.style-notebook .compare-card.left { border-top: 6px solid var(--accent); }
.style-notebook .compare-card.right { border-top: 6px solid var(--accent2); background: #e7f1ff; }
.style-notebook .compare-vs span { background: white; color: var(--ink); border: 3px solid var(--accent); font-family: var(--font-display); }
.style-notebook .summary-card:nth-child(odd) { background: #fff4c4; }
.style-notebook .summary-card:nth-child(even) { background: #e8f2ff; }
.style-notebook .summary-spine { background: var(--accent); height: 3px; border-radius: 0; border-top: 2px dashed var(--accent); }
.style-notebook .tape { width: 132px; height: 39px; background: rgba(255,224,102,0.72); opacity: 0.82; top: 35px; box-shadow: 0 2px 4px rgba(0,0,0,0.06); }
.style-notebook .tape-a { left: 3.5%; transform: rotate(-23deg); }
.style-notebook .tape-b { right: 3.7%; top: auto; bottom: 36px; background: rgba(47,128,237,0.27); transform: rotate(-19deg); }
.style-notebook .notebook-doodle { color: var(--accent); font-size: 46px; opacity: 0.6; font-family: cursive; }
.style-notebook .notebook-doodle.d1 { right: 5%; top: 31px; transform: rotate(12deg); }
.style-notebook .notebook-doodle.d2 { right: 6.5%; bottom: 4%; color: var(--accent2); transform: rotate(-13deg); }
.style-notebook .formula-title { font-family: var(--font-body); font-weight: 800; }
.style-notebook .formula-stage { background: #fff9e9; border: 2px dashed rgba(59,48,40,0.25); border-radius: 24px; box-shadow: 4px 5px 0 rgba(59,48,40,0.1); }
.style-notebook .formula-bracket { color: var(--accent); }
.style-notebook .hook-cue { color: #5f5044; }
.style-notebook .hook-qmark { color: var(--accent); opacity: 0.09; font-family: var(--font-display); }

.style-papercraft { background-color: var(--bg); }
.style-papercraft .section-title, .style-papercraft .hook-title { font-family: var(--font-display); font-weight: 800; letter-spacing: -0.02em; }
.style-papercraft .paper { z-index: 0; }
.style-papercraft .paper-a { width: 520px; height: 520px; right: -140px; top: -170px; background: var(--accent); clip-path: polygon(11% 4%, 94% 0, 100% 86%, 17% 100%, 0 35%); opacity: 0.9; transform: rotate(14deg); }
.style-papercraft .paper-b { width: 400px; height: 400px; left: -140px; bottom: -170px; background: var(--accent2); clip-path: polygon(50% 0, 100% 38%, 82% 100%, 14% 88%, 0 28%); opacity: 0.76; transform: rotate(-19deg); }
.style-papercraft .paper-c { width: 240px; height: 240px; right: 12%; bottom: -110px; background: #8be0cb; border-radius: 50%; opacity: 0.24; }
.style-papercraft .paper-d { width: 170px; height: 170px; left: 24%; top: -90px; background: #ffe5a3; clip-path: polygon(0 20%, 80% 0, 100% 75%, 20% 100%); opacity: 0.28; transform: rotate(24deg); }
.style-papercraft .point-row, .style-papercraft .step-card, .style-papercraft .compare-card, .style-papercraft .example-board, .style-papercraft .example-prompt, .style-papercraft .summary-card, .style-papercraft .callout-note, .style-papercraft .formula-chip, .style-papercraft .figure-frame { border-radius: 8px; border: 0; background: var(--card); box-shadow: 9px 10px 0 rgba(0,0,0,0.21); }
.style-papercraft .point-row:nth-child(even) { background: var(--card2); box-shadow: 9px 10px 0 rgba(255,209,102,0.55); }
.style-papercraft .point-row::before { display: none; }
.style-papercraft .point-index { border-radius: 5px; background: var(--accent); color: #fff8e8; box-shadow: 3px 4px 0 rgba(0,0,0,0.16); }
.style-papercraft .step-badge { border-radius: 8px; transform: rotate(-4deg); background: var(--accent); color: #fff8e8; border: 0; box-shadow: 4px 5px 0 rgba(0,0,0,0.22); }
.style-papercraft .process-step.step-alt .step-badge { background: var(--accent2); color: #1b3330; box-shadow: 4px 5px 0 rgba(0,0,0,0.22); }
.style-papercraft .step-card { box-shadow: 8px 9px 0 rgba(255,209,102,0.58); }
.style-papercraft .process-step.step-alt .step-card { background: var(--card2); }
.style-papercraft .compare-card.left { border-top: 9px solid var(--accent); }
.style-papercraft .compare-card.right { border-top: 9px solid var(--accent2); background: var(--card2); }
.style-papercraft .compare-vs span { border-radius: 8px; background: var(--accent); color: #fff8e8; font-family: var(--font-display); transform: rotate(4deg); box-shadow: 4px 5px 0 rgba(0,0,0,0.2); }
.style-papercraft .summary-card:nth-child(odd) { background: var(--card); }
.style-papercraft .summary-card:nth-child(even) { background: var(--card2); box-shadow: 9px 10px 0 rgba(255,209,102,0.55); }
.style-papercraft .summary-num, .style-papercraft .note-no, .style-papercraft .formula-chip > span, .style-papercraft .pattern-icon { border-radius: 6px; }
.style-papercraft .summary-spine { height: 7px; background: var(--accent2); border-radius: 0; }
.style-papercraft .hook-qmark { color: var(--accent2); opacity: 0.13; right: 0; top: -17%; transform: rotate(9deg); }
.style-papercraft .figure-stage::before { border-radius: 8px; background: var(--accent2); opacity: 0.28; transform: rotate(3.4deg); }
.style-papercraft .formula-bracket { color: var(--accent2); }

.style-neonlab { background-color: var(--bg); background-image: radial-gradient(circle at 85% 8%, rgba(186,255,61,0.13), transparent 38%), radial-gradient(circle at 10% 94%, rgba(255,78,205,0.15), transparent 42%); }
.style-neonlab .section-title, .style-neonlab .hook-title { font-family: var(--font-display); font-weight: 700; letter-spacing: 0.005em; text-transform: none; }
.style-neonlab .pattern-tag { letter-spacing: 0.2em; text-shadow: 0 0 18px rgba(186,255,61,0.42); }
.style-neonlab .pattern-icon { background: transparent; border: 2px solid var(--accent); color: var(--accent); box-shadow: 0 0 17px rgba(186,255,61,0.4); }
.style-neonlab .pattern-style { color: var(--accent2); }
.style-neonlab .point-row, .style-neonlab .step-card, .style-neonlab .compare-card, .style-neonlab .example-board, .style-neonlab .example-prompt, .style-neonlab .summary-card, .style-neonlab .callout-note, .style-neonlab .formula-chip, .style-neonlab .figure-frame, .style-neonlab .formula-stage { border-radius: 16px; background: rgba(13,16,43,0.86); border: 1.5px solid rgba(186,255,61,0.24); box-shadow: 0 0 30px rgba(186,255,61,0.07), inset 0 1px rgba(255,255,255,0.05); }
.style-neonlab .point-row::before { width: 4px; background: var(--accent); box-shadow: 0 0 15px var(--accent); }
.style-neonlab .point-index { border-radius: 9px; background: transparent; border: 2px solid var(--accent); color: var(--accent); box-shadow: 0 0 15px rgba(186,255,61,0.2); }
.style-neonlab .point-row:nth-child(even) .point-index { border-color: var(--accent2); color: var(--accent2); box-shadow: 0 0 15px rgba(255,78,205,0.23); }
.style-neonlab .accent-stroke { height: 4px; background: linear-gradient(90deg, var(--accent), var(--accent2)); box-shadow: 0 0 15px rgba(186,255,61,0.5); width: 155px; }
.style-neonlab .step-badge { background: var(--bg); color: var(--accent); border: 2px solid var(--accent); box-shadow: 0 0 0 6px rgba(186,255,61,0.11), 0 0 27px rgba(186,255,61,0.24); }
.style-neonlab .process-step.step-alt .step-badge { color: var(--accent2); border-color: var(--accent2); box-shadow: 0 0 0 6px rgba(255,78,205,0.1), 0 0 27px rgba(255,78,205,0.24); }
.style-neonlab .process-track { background: rgba(255,255,255,0.1); }
.style-neonlab .process-path { background: linear-gradient(90deg, var(--accent), var(--accent2)); box-shadow: 0 0 15px rgba(186,255,61,0.42); }
.style-neonlab .step-card { border-color: rgba(255,78,205,0.22); }
.style-neonlab .compare-card.left { border-top: 3px solid var(--accent); }
.style-neonlab .compare-card.right { border-top: 3px solid var(--accent2); }
.style-neonlab .compare-badge { background: var(--accent); color: #070a18; box-shadow: 0 0 17px rgba(186,255,61,0.35); }
.style-neonlab .compare-card.right .compare-badge { background: var(--accent2); box-shadow: 0 0 17px rgba(255,78,205,0.35); }
.style-neonlab .compare-vs span { background: var(--bg); color: var(--accent); border: 2px solid var(--accent); box-shadow: 0 0 26px rgba(186,255,61,0.28); }
.style-neonlab .formula-title { color: var(--accent); text-shadow: 0 0 34px rgba(186,255,61,0.36); }
.style-neonlab .formula-bracket { color: var(--accent2); text-shadow: 0 0 25px rgba(255,78,205,0.45); }
.style-neonlab .formula-chip > span { background: var(--accent2); color: #0b0c19; }
.style-neonlab .summary-num { background: transparent; border: 2px solid var(--accent); color: var(--accent); }
.style-neonlab .summary-card:nth-child(even) .summary-num { color: var(--accent2); border-color: var(--accent2); }
.style-neonlab .summary-spine { background: linear-gradient(90deg, var(--accent), var(--accent2)); box-shadow: 0 0 18px rgba(186,255,61,0.42); }
.style-neonlab .neon-grid { left: -20%; right: -20%; bottom: -31%; height: 61%; background-image: linear-gradient(rgba(186,255,61,0.2) 1px, transparent 1px), linear-gradient(90deg, rgba(186,255,61,0.2) 1px, transparent 1px); background-size: 76px 52px; transform: perspective(520px) rotateX(61deg); opacity: 0.26; mask-image: linear-gradient(transparent, black); }
.style-neonlab .neon-orb { border-radius: 50%; }
.style-neonlab .neon-orb.orb-1 { width: 480px; height: 480px; right: -70px; top: -180px; background: radial-gradient(circle, rgba(186,255,61,0.3), transparent 67%); }
.style-neonlab .neon-orb.orb-2 { width: 510px; height: 510px; left: -160px; bottom: -250px; background: radial-gradient(circle, rgba(255,78,205,0.3), transparent 67%); }
.style-neonlab .neon-scan { left: 0; right: 0; top: 0; height: 3px; background: linear-gradient(90deg, transparent, var(--accent), transparent); opacity: 0.25; }
.style-neonlab .neon-coord { right: 5.7%; top: 31px; color: var(--accent); opacity: 0.6; font-family: var(--font-mono); font-size: 13px; letter-spacing: 0.12em; }
.style-neonlab .hook-qmark { color: var(--accent); opacity: 0.12; text-shadow: 0 0 58px rgba(186,255,61,0.4); }
.style-neonlab .figure-stage::before { border-radius: 20px; background: var(--accent2); opacity: 0.24; }
.style-neonlab .pin-core { background: var(--accent); color: #070a18; border-color: #0c1028; box-shadow: 0 0 24px rgba(186,255,61,0.6); }
.style-neonlab .pin-ring { border-color: var(--accent); }

.style-campus { background-color: var(--bg); }
.style-campus .section-title, .style-campus .hook-title { font-family: var(--font-display); font-weight: 400; letter-spacing: -0.035em; }
.style-campus .pattern-tag { color: var(--ink); background: var(--accent2); padding: 11px 17px 11px 12px; border-radius: 50px; border: 2.5px solid var(--ink); box-shadow: 4px 4px 0 var(--ink); transform: rotate(-1.4deg); align-self: flex-start; letter-spacing: 0.04em; }
.style-campus .pattern-icon { background: #fff; color: var(--ink); border-radius: 50%; width: 38px; height: 38px; font-size: 20px; }
.style-campus .pattern-style { color: var(--ink); opacity: 0.7; }
.style-campus .point-row, .style-campus .step-card, .style-campus .compare-card, .style-campus .example-board, .style-campus .example-prompt, .style-campus .summary-card, .style-campus .callout-note, .style-campus .formula-chip, .style-campus .formula-stage, .style-campus .figure-frame { border-radius: 23px; border: 3px solid var(--ink); background: var(--card); box-shadow: 7px 8px 0 var(--ink); }
.style-campus .point-row:nth-child(even) { background: #fff0b3; }
.style-campus .point-row::before { display: none; }
.style-campus .point-index { border-radius: 50%; background: var(--accent); color: #fff; border: 2.5px solid var(--ink); }
.style-campus .point-row:nth-child(even) .point-index { background: var(--accent2); }
.style-campus .accent-stroke { background: repeating-linear-gradient(90deg, var(--accent) 0 25px, var(--accent2) 25px 50px, #ffbe0b 50px 75px); height: 15px; border-radius: 20px; border: 2px solid var(--ink); width: 230px; }
.style-campus .lesson-stamp { border-left: 0; border: 2.5px solid var(--ink); border-radius: 14px; background: #ffd166; transform: rotate(1.2deg); box-shadow: 4px 4px 0 var(--ink); }
.style-campus .step-badge { background: var(--accent); color: white; border: 3px solid var(--ink); box-shadow: 0 0 0 0 transparent, 4px 5px 0 var(--ink); }
.style-campus .process-step.step-alt .step-badge { background: var(--accent2); }
.style-campus .process-track { height: 7px; background: rgba(20,33,61,0.16); top: 37px; }
.style-campus .process-path { background: repeating-linear-gradient(90deg, var(--accent) 0 45px, var(--accent2) 45px 90px, #ffbe0b 90px 135px); }
.style-campus .step-card { box-shadow: 7px 8px 0 var(--ink); }
.style-campus .process-step.step-alt .step-card { background: #fff0b3; box-shadow: 7px 8px 0 var(--ink); }
.style-campus .compare-card.left { border-top: 10px solid var(--accent); }
.style-campus .compare-card.right { border-top: 10px solid var(--accent2); background: #e9f2ff; }
.style-campus .compare-badge { border-radius: 50%; background: var(--accent); color: white; border: 2.5px solid var(--ink); }
.style-campus .compare-card.right .compare-badge { background: var(--accent2); }
.style-campus .compare-vs span { background: #ffbe0b; color: var(--ink); border: 3px solid var(--ink); box-shadow: 4px 5px 0 var(--ink); font-family: var(--font-display); }
.style-campus .summary-card:nth-child(4n+1) { background: #ffd6d9; }
.style-campus .summary-card:nth-child(4n+2) { background: #d9e8ff; }
.style-campus .summary-card:nth-child(4n+3) { background: #fff0b3; }
.style-campus .summary-card:nth-child(4n+4) { background: #d9f7e9; }
.style-campus .summary-spine { height: 8px; background: var(--ink); border-radius: 5px; }
.style-campus .summary-num { border-radius: 50%; border: 2.5px solid var(--ink); color: var(--ink); }
.style-campus .summary-check { border: 2px solid var(--ink); }
.style-campus .campus-shape { border: 3px solid var(--ink); z-index: 0; }
.style-campus .cs-a { width: 370px; height: 370px; right: -125px; top: -118px; background: #ffbe0b; border-radius: 48% 52% 44% 56% / 55% 42% 58% 45%; opacity: 0.86; transform: rotate(12deg); }
.style-campus .cs-b { width: 210px; height: 210px; right: 13%; bottom: -80px; background: var(--accent); border-radius: 35px; opacity: 0.75; transform: rotate(-13deg); }
.style-campus .cs-c { width: 140px; height: 140px; left: -42px; bottom: 21%; background: var(--accent2); border-radius: 50%; opacity: 0.7; }
.style-campus .campus-sticker { right: 4.2%; bottom: 4%; padding: 13px 23px; border-radius: 50px; background: #fff; border: 2.5px solid var(--ink); box-shadow: 4px 5px 0 var(--ink); color: var(--ink); font-family: var(--font-mono); font-size: 16px; font-weight: 700; transform: rotate(5deg); z-index: 2; }
.style-campus .hook-qmark { color: var(--accent2); opacity: 0.2; -webkit-text-stroke: 5px var(--ink); }
.style-campus .figure-stage::before { border-radius: 28px; background: var(--accent); opacity: 0.75; border: 3px solid var(--ink); transform: rotate(3deg); }
.style-campus .formula-title { font-family: var(--font-mono); font-weight: 700; }
.style-campus .formula-bracket { color: var(--accent2); -webkit-text-stroke: 1.5px var(--ink); }

/* ═══ Portrait / square adaptations ════════════════════ */
.portrait .scene-copy { padding: 8% 8%; }
.portrait .pattern-tag { font-size: 24px; margin-bottom: 22px; }
.portrait .pattern-icon { width: 45px; height: 45px; font-size: 23px; }
.portrait .lead { font-size: 34px; max-width: none; }
.portrait .hook-lead { font-size: 36px; max-width: 830px; margin-top: 36px; }
.portrait .hook-cue { font-size: 20px; margin-top: 56px; }
.portrait .hook-qmark { right: -13%; top: 2%; font-size: 600px; }
.portrait .concept-grid { grid-template-columns: 1fr; gap: 36px; align-content: center; }
.portrait .concept-intro { padding-bottom: 0; }
.portrait .lesson-stamp { margin-top: 25px; }
.portrait .point-row { padding: 23px 24px; gap: 19px; }
.portrait .point-text { font-size: 35px; }
.portrait .process-head { margin-bottom: 26px; }
.portrait .process-flow, .portrait .process-flow.cols-3, .portrait .process-flow.cols-4 { grid-template-columns: 1fr; gap: 14px; }
.portrait .process-flow.cols-2 { grid-template-columns: 1fr; }
.portrait .process-track { left: 37px; right: auto; top: 38px; bottom: 38px; width: 5px; height: auto; }
.portrait .process-path { width: 100%; height: 100%; background: linear-gradient(180deg, var(--accent), var(--accent2)); transform-origin: 50% 0%; }
.portrait .process-step { flex-direction: row; align-items: flex-start; gap: 19px; }
.portrait .step-badge { flex: 0 0 auto; width: 75px; height: 75px; margin-bottom: 0; }
.portrait .step-card { min-height: 0; padding: 24px 24px; }
.portrait .step-card h3 { font-size: 36px; }
.portrait .step-card p { font-size: 30px; margin-top: 8px; }
.portrait .compare-grid { grid-template-columns: 1fr; gap: 20px; }
.portrait .compare-card { min-height: 0; padding: 26px 28px; }
.portrait .compare-card h3 { font-size: 40px; margin-bottom: 13px; }
.portrait .compare-card li { font-size: 32px; }
.portrait .compare-head { margin-bottom: 18px; }
.portrait .compare-vs { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); margin-top: 92px; }
.portrait .compare-vs span { width: 78px; height: 78px; font-size: 24px; }
.portrait .formula-title { font-size: var(--title-size) !important; }
.portrait .formula-bracket { display: none; }
.portrait .formula-stage { padding: 20px 14px 28px; max-width: 100%; }
.portrait .formula-head .lead { margin-bottom: 22px; }
.portrait .formula-notes { flex-direction: column; margin-top: 27px; gap: 11px; }
.portrait .formula-chip { max-width: none; padding: 15px 17px; }
.portrait .formula-chip p { font-size: 30px; }
.portrait .formula-orbit { width: 94%; left: 3%; height: 42%; top: 26%; }
.portrait .pattern-image_explain .scene-copy { justify-content: flex-start; padding-top: 7%; }
.portrait .image-layout { grid-template-columns: 1fr; gap: 24px; align-content: start; }
.portrait .image-copy .lead { margin-top: 10px; font-size: 32px; }
.portrait .callout-notes { gap: 9px; margin-top: 20px; }
.portrait .callout-note { padding: 11px 14px; }
.portrait .callout-note strong { font-size: 27px; }
.portrait .callout-note p { font-size: 29px; }
.portrait .figure-stage { min-height: 790px; height: auto; flex: 1; }
.portrait .figure-frame { height: 100%; padding: 14px 14px 8px; }
.portrait .figure-caption { font-size: 20px; }
.portrait .example-grid { grid-template-columns: 1fr; gap: 29px; align-content: center; }
.portrait .example-intro .lead { font-size: 33px; margin-top: 10px; }
.portrait .example-prompt { margin-top: 20px; }
.portrait .example-board { padding: 20px 25px; }
.portrait .example-step { padding: 10px 0; }
.portrait .example-step h3 { font-size: 34px; }
.portrait .example-step p { font-size: 29px; }
.portrait .summary-head { margin-bottom: 21px; }
.portrait .summary-cards, .portrait .summary-cards.cols-3, .portrait .summary-cards.cols-4 { grid-template-columns: 1fr; gap: 15px; }
.portrait .summary-cards.cols-2 { grid-template-columns: 1fr 1fr; gap: 15px; }
.portrait .summary-card { min-height: 0; padding: 22px 23px; flex-direction: row; flex-wrap: wrap; align-items: center; gap: 17px; }
.portrait .summary-num { margin-bottom: 0; width: 53px; height: 53px; }
.portrait .summary-card p { font-size: 34px; flex: 1; min-width: 0; }
.portrait .summary-check { margin-top: 0; }
.portrait .summary-spine { display: none; }
.portrait .editorial-rule { left: 8%; right: 8%; top: 55px; }
.portrait .editorial-label { left: 8%; top: 25px; }
.portrait .editorial-number { font-size: 280px; right: 2%; top: 3%; }
.portrait .style-notebook::before { left: 46px; }
.portrait .style-notebook .scene-copy { padding-left: 8.8%; }
.portrait .style-notebook .tape-a { left: 2%; }
.portrait .style-blueprint .blueprint-frame { inset: 24px; }
.portrait .style-blueprint .blueprint-corner.tl { left: 24px; top: 24px; }
.portrait .style-blueprint .blueprint-corner.tr { right: 24px; top: 24px; }
.portrait .style-blueprint .blueprint-corner.bl { left: 24px; bottom: 24px; }
.portrait .style-blueprint .blueprint-corner.br { right: 24px; bottom: 24px; }
.portrait .context-visual { display: none; }
.square .scene-copy { padding: 7% 7.5%; }
.square .hook-qmark { font-size: 620px; }
.square .concept-grid { gap: 38px; grid-template-columns: 0.8fr 1.2fr; }
.square .section-title { letter-spacing: -0.04em; }
.square .point-row { padding: 19px 21px; gap: 16px; }
.square .point-text { font-size: 30px; }
.square .step-card { padding: 23px 20px; min-height: 240px; }
.square .step-card h3 { font-size: 32px; }
.square .step-card p { font-size: 25px; }
.square .compare-card { padding: 25px 26px; min-height: 350px; }
.square .compare-card h3 { font-size: 40px; }
.square .compare-card li { font-size: 28px; }
.square .image-layout { grid-template-columns: 0.82fr 1.18fr; gap: 34px; }
.square .figure-frame { height: 82%; }
.square .callout-note p { font-size: 24px; }
.square .example-grid { gap: 40px; }
.square .example-step h3 { font-size: 30px; }
.square .example-step p { font-size: 24px; }
.square .summary-card { padding: 25px 21px; }
.square .summary-card p { font-size: 30px; }
.square .style-notebook::before { left: 45px; }
.square .style-notebook .scene-copy { padding-left: 8.5%; }
.square .process-flow { gap: 17px; }
.square .process-track { top: 33px; }
.square .step-badge { width: 68px; height: 68px; margin-bottom: 24px; }
.square .blueprint-coord, .square .neon-coord { display: none; }
`.trim();
}

function profileFor(styleId) {
  switch (styleId) {
    case 'chalk': return { ease: 'power1.out', pop: 'back.out(1.4)', stagger: 0.15, slide: 44, titleRot: -1.5 };
    case 'blueprint': return { ease: 'power3.out', pop: 'expo.out', stagger: 0.13, slide: 62, titleRot: 0 };
    case 'editorial': return { ease: 'power2.out', pop: 'power3.out', stagger: 0.16, slide: 38, titleRot: 0 };
    case 'notebook': return { ease: 'back.out(1.4)', pop: 'back.out(2.0)', stagger: 0.15, slide: 38, titleRot: -1.2 };
    case 'papercraft': return { ease: 'back.out(1.8)', pop: 'back.out(2.4)', stagger: 0.14, slide: 54, titleRot: -2.2 };
    case 'neonlab': return { ease: 'expo.out', pop: 'back.out(1.9)', stagger: 0.11, slide: 68, titleRot: 0 };
    default: return { ease: 'back.out(1.6)', pop: 'back.out(2.2)', stagger: 0.12, slide: 48, titleRot: -1.6 };
  }
}

function ambientAnimation(styleId, i, t, dur) {
  const id = `#scene-${i}`;
  switch (styleId) {
    case 'papercraft':
      return `\n      tl.fromTo('${id} .paper-a', { rotation: 8, scale: 0.88 }, { rotation: 19, scale: 1.06, duration: ${dur}, ease: 'sine.inOut' }, ${t});\n      tl.fromTo('${id} .paper-b', { rotation: -13, x: -8 }, { rotation: -24, x: 16, duration: ${dur}, ease: 'sine.inOut' }, ${t});\n      tl.fromTo('${id} .paper-d', { y: -12, rotation: 17 }, { y: 20, rotation: 31, duration: ${dur}, ease: 'sine.inOut' }, ${t});`;
    case 'neonlab':
      return `\n      tl.fromTo('${id} .orb-1', { scale: 0.86, x: 0 }, { scale: 1.16, x: -45, duration: ${dur}, ease: 'sine.inOut' }, ${t});\n      tl.fromTo('${id} .orb-2', { scale: 0.9, x: 0 }, { scale: 1.14, x: 50, duration: ${dur}, ease: 'sine.inOut' }, ${t});\n      tl.fromTo('${id} .neon-scan', { y: 0, opacity: 0.08 }, { y: 1030, opacity: 0.32, duration: Math.min(dur, 4.8), ease: 'none' }, ${t});`;
    case 'blueprint':
      return `\n      tl.fromTo('${id} .blueprint-scan', { y: 16, opacity: 0 }, { y: 930, opacity: 0.45, duration: ${Math.min(dur, 4.6).toFixed(3)}, ease: 'none' }, ${t});\n      tl.fromTo('${id} .blueprint-coord', { opacity: 0 }, { opacity: 0.62, duration: 0.5 }, ${t + 0.25});`;
    case 'campus':
      return `\n      tl.fromTo('${id} .cs-a', { rotation: 3, y: -18 }, { rotation: 19, y: 14, duration: ${dur}, ease: 'sine.inOut' }, ${t});\n      tl.fromTo('${id} .cs-b', { rotation: -21, y: 8 }, { rotation: -6, y: -15, duration: ${dur}, ease: 'sine.inOut' }, ${t});\n      tl.fromTo('${id} .campus-sticker', { rotation: -3 }, { rotation: 6, duration: ${dur}, ease: 'sine.inOut' }, ${t});`;
    case 'notebook':
      return `\n      tl.fromTo('${id} .tape-b', { rotation: -26 }, { rotation: -14, duration: ${dur}, ease: 'sine.inOut' }, ${t});\n      tl.fromTo('${id} .d1', { rotation: -8, scale: 0.85 }, { rotation: 19, scale: 1.06, duration: ${dur}, ease: 'sine.inOut' }, ${t});`;
    case 'editorial':
      return `\n      tl.fromTo('${id} .editorial-number', { opacity: 0, x: 35 }, { opacity: 0.045, x: -18, duration: ${Math.min(dur, 7).toFixed(3)}, ease: 'sine.out' }, ${t});\n      tl.fromTo('${id} .editorial-rule', { scaleX: 0 }, { scaleX: 1, duration: 0.9, ease: 'power2.out', transformOrigin: '0% 50%' }, ${t + 0.05});`;
    case 'chalk':
      return `\n      tl.fromTo('${id} .chalk-scribble', { x: -9, opacity: 0.12, rotation: -12 }, { x: 11, opacity: 0.3, rotation: -4, duration: ${dur}, ease: 'sine.inOut' }, ${t});`;
    default: return '';
  }
}

function animationsFor(scene, i, ctx) {
  const p = scene.pattern;
  const t = scene.start;
  const d = scene.duration;
  const profile = ctx.profile;
  const exitAt = Math.max(t + d * 0.55, t + d - 0.36);
  const lines = [];
  const show = (selector, from, to, start, duration, ease = profile.ease) => {
    lines.push(`      tl.fromTo('${selector}', ${JSON.stringify(from)}, ${JSON.stringify({ ...to, duration, ease })}, ${Number(start).toFixed(3)});`);
  };
  if (p === 'hook') {
    show(`#scene-${i}-qmark`, { scale: 0.55, opacity: 0, rotation: -18 }, { scale: 1, opacity: 0.075, rotation: 6, duration: Math.min(d, 1.4), ease: profile.pop }, t + 0.02);
    lines.push(`      tl.to('#scene-${i}-qmark', { rotation: 13, scale: 1.07, duration: ${Math.max(0.5, d - 0.9).toFixed(3)}, ease: 'sine.inOut' }, ${(t + 0.8).toFixed(3)});`);
    lines.push(`      tl.fromTo('#scene-${i}-title .char', { opacity: 0, y: 86, rotation: ${profile.titleRot * 2.2}, scale: 0.88 }, { opacity: 1, y: 0, rotation: 0, scale: 1, duration: 0.56, ease: '${profile.pop}', stagger: 0.055 }, ${(t + 0.18).toFixed(3)});`);
    lines.push(`      tl.fromTo('#scene-${i} .pattern-tag', { opacity: 0, y: -18 }, { opacity: 1, y: 0, duration: 0.45, ease: '${profile.ease}' }, ${(t + 0.08).toFixed(3)});`);
    if (scene.subtitle) lines.push(`      tl.fromTo('#scene-${i}-subtitle', { opacity: 0, y: 28 }, { opacity: 1, y: 0, duration: 0.58, ease: '${profile.ease}' }, ${(t + 0.55).toFixed(3)});`);
    lines.push(`      tl.fromTo('#scene-${i}-cue', { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.5, ease: '${profile.ease}' }, ${(t + 0.95).toFixed(3)});`);
    const cueRepeat = Math.max(1, Math.floor((d - 1.9) / 0.48) - 1);
    lines.push(`      tl.to('#scene-${i} .cue-dot', { y: 9, duration: 0.48, ease: 'sine.inOut', yoyo: true, repeat: ${cueRepeat} }, ${(t + 1.4).toFixed(3)});`);
  } else if (p === 'concept') {
    show(`#scene-${i}-title`, { opacity: 0, x: -profile.slide * 0.6, y: 16 }, { opacity: 1, x: 0, y: 0, duration: 0.67 }, t + 0.14);
    show(`#scene-${i} .pattern-tag`, { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.45 }, t + 0.06);
    if (scene.subtitle) show(`#scene-${i}-subtitle`, { opacity: 0, y: 25 }, { opacity: 1, y: 0, duration: 0.56 }, t + 0.36);
    lines.push(`      tl.fromTo('#scene-${i}-accent', { scaleX: 0 }, { scaleX: 1, duration: 0.7, ease: '${profile.ease}' }, ${(t + 0.52).toFixed(3)});`);
    show(`#scene-${i}-stamp`, { opacity: 0, y: 25, rotation: -2 }, { opacity: 1, y: 0, rotation: 0, duration: 0.52, ease: profile.pop }, t + d * 0.45);
    (scene.visual.points?.length ? scene.visual.points : [scene.subtitle || scene.onScreenText]).forEach((_, idx) => {
      const start = t + 0.48 + idx * Math.min(0.62, Math.max(0.36, (d - 1.4) / Math.max(2, scene.visual.points?.length || 1)));
      show(`#scene-${i}-point-${idx + 1}`, { opacity: 0, x: profile.slide + idx * 4, scale: 0.96 }, { opacity: 1, x: 0, scale: 1, duration: 0.58, ease: profile.pop }, start);
    });
  } else if (p === 'process') {
    show(`#scene-${i}-title`, { opacity: 0, y: 38 }, { opacity: 1, y: 0, duration: 0.62 }, t + 0.12);
    show(`#scene-${i} .pattern-tag`, { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.45 }, t + 0.05);
    if (scene.subtitle) show(`#scene-${i}-subtitle`, { opacity: 0, y: 22 }, { opacity: 1, y: 0, duration: 0.52 }, t + 0.32);
    lines.push(`      tl.fromTo('#scene-${i}-path', { ${ctx.isPortrait ? 'scaleY: 0' : 'scaleX: 0'} }, { ${ctx.isPortrait ? 'scaleY: 1' : 'scaleX: 1'}, duration: ${Math.max(1.1, d * 0.52).toFixed(3)}, ease: '${profile.ease}' }, ${(t + 0.45).toFixed(3)});`);
    const steps = scene.visual.steps?.length >= 2 ? scene.visual.steps : [1, 2, 3];
    steps.forEach((_, idx) => {
      const start = t + 0.55 + idx * Math.min(0.72, Math.max(0.44, (d * 0.55) / Math.max(1, steps.length)));
      lines.push(`      tl.fromTo('#scene-${i}-step-${idx + 1} .step-badge', { scale: 0, rotation: ${ctx.styleId === 'campus' || ctx.styleId === 'papercraft' ? -24 : 0} }, { scale: 1, rotation: 0, duration: 0.52, ease: '${profile.pop}' }, ${start.toFixed(3)});`);
      lines.push(`      tl.fromTo('#scene-${i}-step-${idx + 1} .step-card', { opacity: 0, y: 46, rotation: ${ctx.styleId === 'chalk' ? -1 : ctx.styleId === 'papercraft' ? -2 : 0} }, { opacity: 1, y: 0, rotation: 0, duration: 0.58, ease: '${profile.pop}' }, ${(start + 0.12).toFixed(3)});`);
    });
  } else if (p === 'compare') {
    show(`#scene-${i}-title`, { opacity: 0, y: 32 }, { opacity: 1, y: 0, duration: 0.58 }, t + 0.1);
    show(`#scene-${i} .pattern-tag`, { opacity: 0, y: -14 }, { opacity: 1, y: 0, duration: 0.42 }, t + 0.04);
    if (scene.subtitle) show(`#scene-${i}-subtitle`, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.5 }, t + 0.28);
    show(`#scene-${i}-left`, { opacity: 0, x: -85, rotation: ctx.styleId === 'notebook' ? -2 : ctx.styleId === 'papercraft' ? -2.5 : 0 }, { opacity: 1, x: 0, rotation: 0, duration: 0.68, ease: profile.ease }, t + 0.38);
    show(`#scene-${i}-right`, { opacity: 0, x: 85, rotation: ctx.styleId === 'notebook' ? 2 : ctx.styleId === 'papercraft' ? 2.5 : 0 }, { opacity: 1, x: 0, rotation: 0, duration: 0.68, ease: profile.ease }, t + 0.52);
    lines.push(`      tl.fromTo('#scene-${i}-vs', { scale: 0, rotation: -28, opacity: 0 }, { scale: 1, rotation: 0, opacity: 1, duration: 0.55, ease: '${profile.pop}' }, ${(t + 0.82).toFixed(3)});`);
    ['left', 'right'].forEach((which) => {
      const items = scene.visual.compare?.[which]?.items || [];
      items.forEach((_, idx) => {
        show(`#scene-${i}-${which}-item-${idx + 1}`, { opacity: 0, x: which === 'left' ? -22 : 22 }, { opacity: 1, x: 0, duration: 0.46, ease: profile.ease }, t + 1.02 + idx * 0.24 + (which === 'right' ? 0.15 : 0));
      });
    });
  } else if (p === 'formula') {
    show(`#scene-${i} .pattern-tag`, { opacity: 0, y: -18 }, { opacity: 1, y: 0, duration: 0.45 }, t + 0.05);
    if (scene.subtitle) show(`#scene-${i}-subtitle`, { opacity: 0, y: 22 }, { opacity: 1, y: 0, duration: 0.5 }, t + 0.25);
    lines.push(`      tl.fromTo('#scene-${i}-title', { opacity: 0, scale: 0.72, y: 38 }, { opacity: 1, scale: 1, y: 0, duration: 0.78, ease: '${profile.pop}' }, ${(t + 0.2).toFixed(3)});`);
    show(`#scene-${i}-glowline`, { opacity: 0, scaleX: 0.2 }, { opacity: 1, scaleX: 1, duration: 0.85 }, t + 0.5);
    lines.push(`      tl.fromTo('#scene-${i}-orbit', { rotation: -5, scale: 0.96 }, { rotation: 12, scale: 1.04, duration: ${d.toFixed(3)}, ease: 'sine.inOut' }, ${t.toFixed(3)});`);
    lines.push(`      tl.fromTo('#scene-${i} .formula-bracket', { opacity: 0, scale: 1.4 }, { opacity: 0.8, scale: 1, duration: 0.55, ease: '${profile.pop}' }, ${(t + 0.3).toFixed(3)});`);
    const pulseRepeat = Math.max(1, Math.floor((d - 1.5) / 0.55) - 1);
    lines.push(`      tl.to('#scene-${i}-title', { scale: 1.035, duration: 0.55, ease: 'sine.inOut', yoyo: true, repeat: ${pulseRepeat} }, ${(t + 1.05).toFixed(3)});`);
    (scene.visual.points || []).forEach((_, idx) => {
      show(`#scene-${i}-chip-${idx + 1}`, { opacity: 0, y: 26, scale: 0.9 }, { opacity: 1, y: 0, scale: 1, duration: 0.5, ease: profile.pop }, t + 0.88 + idx * 0.38);
    });
  } else if (p === 'image_explain') {
    show(`#scene-${i} .pattern-tag`, { opacity: 0, x: -22 }, { opacity: 1, x: 0, duration: 0.46 }, t + 0.05);
    show(`#scene-${i}-title`, { opacity: 0, x: -42 }, { opacity: 1, x: 0, duration: 0.62 }, t + 0.14);
    if (scene.subtitle) show(`#scene-${i}-subtitle`, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.52 }, t + 0.36);
    show(`#scene-${i}-stage`, { opacity: 0, x: 72, scale: 0.93 }, { opacity: 1, x: 0, scale: 1, duration: 0.78, ease: profile.pop }, t + 0.22);
    const figureFrom = ctx.isPortrait ? { scale: 1.0, x: 0, y: -10 } : { scale: 1.0, x: -12, y: 0 };
    const figureTo = ctx.isPortrait ? { scale: 1.085, x: 8, y: 14 } : { scale: 1.085, x: 14, y: -4 };
    lines.push(`      tl.fromTo('#scene-${i}-figure', ${JSON.stringify(figureFrom)}, ${JSON.stringify({ ...figureTo, duration: d, ease: 'sine.inOut' })}, ${t.toFixed(3)});`);
    const callouts = scene.visual.callouts?.length ? scene.visual.callouts : [{}];
    callouts.forEach((_, idx) => {
      const at = t + 0.88 + idx * Math.min(0.9, Math.max(0.62, (d - 1.45) / Math.max(1, callouts.length)));
      show(`#scene-${i}-pin-${idx + 1}`, { opacity: 0, scale: 0.15 }, { opacity: 1, scale: 1, duration: 0.5, ease: 'back.out(2.6)' }, at);
      const ringRepeat = Math.max(0, Math.floor((t + d - 0.15 - (at + 0.25)) / 1.05) - 1);
      lines.push(`      tl.fromTo('#scene-${i}-pin-${idx + 1} .pin-ring', { scale: 0.75, opacity: 0.72 }, { scale: 2.15, opacity: 0, duration: 1.05, ease: 'power1.out', repeat: ${ringRepeat} }, ${(at + 0.25).toFixed(3)});`);
      show(`#scene-${i}-note-${idx + 1}`, { opacity: 0, x: -25, y: 12 }, { opacity: 1, x: 0, y: 0, duration: 0.48, ease: profile.ease }, at + 0.08);
    });
  } else if (p === 'example') {
    show(`#scene-${i} .pattern-tag`, { opacity: 0, x: -22 }, { opacity: 1, x: 0, duration: 0.44 }, t + 0.05);
    show(`#scene-${i}-title`, { opacity: 0, x: -44 }, { opacity: 1, x: 0, duration: 0.62 }, t + 0.12);
    if (scene.subtitle) show(`#scene-${i}-subtitle`, { opacity: 0, y: 24 }, { opacity: 0.95, y: 0, duration: 0.52 }, t + 0.32);
    show(`#scene-${i}-prompt`, { opacity: 0, y: 28, rotation: -1 }, { opacity: 1, y: 0, rotation: 0, duration: 0.56, ease: profile.pop }, t + 0.5);
    show(`#scene-${i}-board`, { opacity: 0, x: 55, scale: 0.97 }, { opacity: 1, x: 0, scale: 1, duration: 0.66, ease: profile.ease }, t + 0.28);
    const count = scene.visual.steps?.length || 3;
    for (let idx = 0; idx < count; idx += 1) {
      const at = t + 0.66 + idx * Math.min(0.8, Math.max(0.46, (d - 1.2) / Math.max(1, count)));
      show(`#scene-${i}-step-${idx + 1}`, { opacity: 0, x: 32 }, { opacity: 1, x: 0, duration: 0.5, ease: profile.ease }, at);
      lines.push(`      tl.fromTo('#scene-${i}-step-${idx + 1} .step-check', { scale: 0, rotation: -25 }, { scale: 1, rotation: 0, duration: 0.44, ease: '${profile.pop}' }, ${(at + 0.16).toFixed(3)});`);
    }
  } else if (p === 'summary') {
    show(`#scene-${i} .pattern-tag`, { opacity: 0, y: -16 }, { opacity: 1, y: 0, duration: 0.44 }, t + 0.04);
    show(`#scene-${i}-title`, { opacity: 0, y: 36 }, { opacity: 1, y: 0, duration: 0.6 }, t + 0.1);
    if (scene.subtitle) show(`#scene-${i}-subtitle`, { opacity: 0, y: 22 }, { opacity: 1, y: 0, duration: 0.5 }, t + 0.3);
    lines.push(`      tl.fromTo('#scene-${i}-spine', { scaleX: 0, opacity: 0.25 }, { scaleX: 1, opacity: 1, duration: ${Math.max(1.2, d * 0.6).toFixed(3)}, ease: '${profile.ease}' }, ${(t + 0.48).toFixed(3)});`);
    const cards = scene.visual.points?.length || 1;
    for (let idx = 0; idx < cards; idx += 1) {
      const at = t + 0.58 + idx * Math.min(0.5, Math.max(0.3, (d * 0.55) / Math.max(2, cards)));
      show(`#scene-${i}-card-${idx + 1}`, { opacity: 0, y: 55, scale: 0.86, rotation: ctx.styleId === 'papercraft' || ctx.styleId === 'notebook' ? -2.5 : 0 }, { opacity: 1, y: 0, scale: 1, rotation: 0, duration: 0.58, ease: profile.pop }, at);
      lines.push(`      tl.fromTo('#scene-${i}-card-${idx + 1} .summary-check', { scale: 0, rotation: -25 }, { scale: 1, rotation: 0, duration: 0.4, ease: '${profile.pop}' }, ${(at + 0.33).toFixed(3)});`);
    }
  }
  if (p !== 'hook') lines.push(`      tl.to('#scene-${i}-copy', { opacity: 0, y: -24, duration: 0.34, ease: 'power1.in' }, ${exitAt.toFixed(3)});`);
  else lines.push(`      tl.to('#scene-${i}-copy', { opacity: 0, y: -24, duration: 0.34, ease: 'power1.in' }, ${exitAt.toFixed(3)});`);
  return ambientAnimation(ctx.styleId, i, t, d) + lines.join('');
}

/**
 * Build a self-contained HyperFrames teaching project. The root timeline is
 * paused and registered only after every tween; each scene is a timed clip,
 * and its pattern determines its own explanatory motion graphics.
 */
export function buildComposition({ project, voiceTracks }) {
  const storyboard = project.storyboard;
  if (!storyboard) throw new Error('缺少分镜，无法构建 HyperFrames 工程。');
  if (!Array.isArray(voiceTracks) || voiceTracks.length !== storyboard.scenes.length) throw new Error('配音轨与分镜数量不一致。');
  const base = projectDir(project.id);
  const primary = path.join(base, 'composition');
  let output = primary;
  try {
    fs.rmSync(primary, { recursive: true, force: true, maxRetries: 4, retryDelay: 180 });
  } catch (error) {
    if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(error.code)) throw error;
    // A just-failed browser check can briefly keep its old working directory
    // open on Windows. Never lose the render: build a fresh unique workspace.
    output = path.join(base, `composition-${Date.now().toString(36)}`);
  }
  ensureDir(path.join(output, 'assets', 'media'));
  ensureDir(path.join(output, 'assets', 'audio'));
  const materialById = new Map(project.materials.map((item) => [item.id, item]));
  const copiedMaterials = new Map();
  function copyMaterial(material) {
    if (copiedMaterials.has(material.id)) return copiedMaterials.get(material.id);
    const source = materialFilePath(project, material);
    if (!fs.existsSync(source)) throw new Error(`素材文件丢失：${material.originalName}`);
    const ext = material.ext ? `.${material.ext.replace(/[^a-z0-9]/gi, '')}` : '';
    const relative = `assets/media/${material.id}${ext}`;
    fs.copyFileSync(source, path.join(output, relative));
    copiedMaterials.set(material.id, relative);
    return relative;
  }
  const width = storyboard.width;
  const height = storyboard.height;
  const isPortrait = height > width;
  const isSquare = width === height;
  const styleId = STYLE_PRESETS[storyboard.stylePreset] ? storyboard.stylePreset : 'editorial';
  const theme = STYLE_PRESETS[styleId];
  const profile = profileFor(styleId);
  const c = theme.colors;
  const timeline = [];
  let cursor = 0;
  storyboard.scenes.forEach((scene, index) => {
    const voice = voiceTracks[index];
    const voiceDuration = Number(voice.duration);
    if (!Number.isFinite(voiceDuration) || voiceDuration <= 0) throw new Error(`第 ${index + 1} 镜配音时长无效。`);
    const voiceFile = `assets/audio/scene-${String(index + 1).padStart(2, '0')}.mp3`;
    fs.copyFileSync(voice.file, path.join(output, voiceFile));
    const planned = Number(scene.duration) || 4;
    const duration = round(Math.max(1.4, planned, Math.ceil((voiceDuration + 0.72) * 10) / 10), 3);
    const start = round(cursor, 3);
    const end = round(start + duration, 3);
    timeline.push({
      ...scene,
      index,
      pattern: scene.pattern || (index === 0 ? 'hook' : 'concept'),
      start, end, duration,
      voiceStart: round(start + 0.28, 3),
      voiceDuration: round(voiceDuration, 3),
      voiceFile,
      voiceText: voice.text,
      plannedDuration: planned,
      expandedForVoice: duration > planned + 0.01,
    });
    cursor = end;
  });
  const totalDuration = round(cursor, 3);
  let bgmMaterial = null;
  let bgmPath = null;
  let bgmDuration = null;
  if (storyboard.bgmMaterialId) {
    const candidate = materialById.get(storyboard.bgmMaterialId);
    if (candidate?.kind === 'audio') {
      bgmMaterial = candidate;
      bgmPath = copyMaterial(candidate);
      bgmDuration = Number(candidate.metadata?.duration) || null;
    }
  }
  const css = buildCss(width, height, theme);
  const kpById = new Map((storyboard.knowledgePoints || []).map((item) => [item.id, item]));
  const sceneTags = [];
  const audioTags = [];
  const animationScripts = [];
  timeline.forEach((scene, index) => {
    const i = index + 1;
    const material = scene.visual.materialId ? materialById.get(scene.visual.materialId) : null;
    const asset = material ? copyMaterial(material) : null;
    const pattern = scene.pattern;
    const baseTitle = pattern === 'hook' ? (isPortrait ? 148 : isSquare ? 134 : 168)
      : pattern === 'formula' ? (isPortrait ? 74 : isSquare ? 70 : 86)
        : pattern === 'image_explain' ? (isPortrait ? 100 : isSquare ? 88 : 104)
          : pattern === 'process' ? (isPortrait ? 104 : isSquare ? 90 : 98)
            : pattern === 'compare' ? (isPortrait ? 104 : isSquare ? 88 : 96)
              : pattern === 'example' ? (isPortrait ? 104 : isSquare ? 90 : 98)
                : (isPortrait ? 108 : isSquare ? 94 : 112);
    const titleText = pattern === 'formula' ? (scene.visual.formula || scene.onScreenText) : scene.onScreenText;
    const titlePx = fitSize(titleText, isPortrait, baseTitle, isSquare ? baseTitle : baseTitle);
    const inlineVars = `--bg:${c.bg};--ink:${c.ink};--accent:${c.accent};--accent2:${c.accent2};--card:${c.card};--card2:${c.cardAlt};--muted:${c.muted};--title-size:${titlePx};--font-display:${theme.fonts.display};--font-body:${theme.fonts.body};--font-mono:${theme.fonts.mono};`;
    const ctx = { index, i, duration: scene.duration, start: scene.start, theme, styleId, profile, isPortrait, isSquare, inlineVars, material, asset, kpTitle: kpById.get(scene.knowledgePointId)?.title || '' };
    sceneTags.push(buildScene(scene, index, ctx));
    animationScripts.push(`      // scene ${i} · ${pattern} · ${theme.name}\n${animationsFor(scene, i, ctx)}`);
    audioTags.push(`<audio id="vo-scene-${i}" class="clip" src="${esc(scene.voiceFile)}" data-start="${scene.voiceStart.toFixed(3)}" data-duration="${scene.voiceDuration.toFixed(3)}" data-track-index="10" data-volume="1"></audio>`);
  });
  if (bgmMaterial && bgmPath) {
    const bedDuration = bgmDuration ? Math.min(totalDuration, bgmDuration) : totalDuration;
    audioTags.unshift(`<audio id="bgm-bed" class="clip" src="${esc(bgmPath)}" data-start="0" data-duration="${round(bedDuration, 3).toFixed(3)}" data-track-index="9" data-volume="0.16"></audio>`);
  }
  const html = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${width}, height=${height}" />
    <title>${esc(storyboard.title)} · Teaching Film · HyperFrames</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
${css}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${totalDuration.toFixed(3)}" data-width="${width}" data-height="${height}" data-fps="${storyboard.fps}">
${sceneTags.map((line) => `      ${line}`).join('\n')}
${audioTags.map((line) => `      ${line}`).join('\n')}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const tl = gsap.timeline({ paused: true, defaults: { overwrite: 'auto' } });
${animationScripts.join('\n')}
      window.__timelines["main"] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
`;
  const htmlFile = path.join(output, 'index.html');
  fs.writeFileSync(htmlFile, html, 'utf8');
  const metadata = { generator: 'weike-ai-teaching-director', title: storyboard.title, stylePreset: styleId, styleName: theme.name, totalDuration, width, height, fps: storyboard.fps, sceneCount: timeline.length, patterns: timeline.map((scene) => scene.pattern), generatedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(output, 'agent-manifest.json'), `${JSON.stringify({ metadata, timeline, storyboard }, null, 2)}\n`, 'utf8');
  return { dir: output, relativeDir: path.basename(output), htmlFile, totalDuration, timeline, metadata, bgmMaterial: bgmMaterial?.originalName || null };
}
