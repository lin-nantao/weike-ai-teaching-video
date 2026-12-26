import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { EXPORT_DIR, FFMPEG_BIN, FFPROBE_BIN, redact } from './config.js';
import { buildComposition } from './composition.js';
import { runHyperframes } from './skills.js';
import { getProject, projectDir, saveProject } from './store.js';
import { synthesizeNarration } from './tts.js';
import { ensureDir, nowIso, round, slugify } from './util.js';

const execFileAsync = promisify(execFile);
const RENDER_TIMEOUT_MS = Number(process.env.VIDEO_AGENT_RENDER_TIMEOUT_MS || 900000);
const QUALITY = process.env.VIDEO_AGENT_RENDER_QUALITY || 'looks';

export function startRender(projectId) {
  // Scheduling on the next tick lets the HTTP layer return 202 immediately.
  setImmediate(() => { runRenderPipeline(projectId).catch(() => {}); });
}

async function runRenderPipeline(projectId) {
  const persist = (mutator) => {
    const latest = getProject(projectId);
    if (!latest) return null;
    mutator(latest);
    return saveProject(latest);
  };
  const patchRender = (patch) => persist((project) => {
    project.render = { ...(project.render || {}), ...patch, updatedAt: nowIso() };
  });
  try {
    let project = getProject(projectId);
    if (!project) throw new Error('项目不存在。');
    if (!project.storyboard?.scenes?.length) throw new Error('请先生成并确认分镜。');
    const priorRender = project.render ? structuredClone(project.render) : null;
    project.status = 'rendering';
    project.lastError = null;
    project.render = {
      jobId: `job_${Date.now().toString(36)}`,
      startedAt: nowIso(),
      updatedAt: nowIso(),
      stage: 'tts',
      stageLabel: '正在调用 Qwen TTS 为每个教学镜头配音',
      percent: 3,
      events: [{ at: nowIso(), stage: 'tts', message: '开始配音：DashScope Qwen TTS' }],
    };
    saveProject(project);

    const pushEvent = (stage, message, percent) => {
      const latest = patchRender({
        stage,
        ...(percent !== undefined ? { percent: Math.round(percent) } : {}),
        ...(message ? { stageLabel: message } : {}),
      });
      if (latest) {
        latest.render.events = [...(latest.render.events || []).slice(-49), { at: nowIso(), stage, message: message || '' }];
        saveProject(latest);
      }
    };

    const voiceTracks = await synthesizeNarration(project, {
      priorRender,
      onProgress(info) {
        if (info.retrying) {
          pushEvent('tts', `第 ${info.index + 1}/${info.total} 镜连接暂未建立，${(info.delayMs / 1000).toFixed(1)} 秒后自动进行第 ${info.attempt + 1}/${info.maxAttempts} 次尝试（网络握手超时，不影响已成功镜头）`);
        } else if (info.done) {
          pushEvent('tts', `${info.cached ? '复用已生成配音' : '已完成'} ${info.index}/${info.total} 镜（${info.duration}s）`, 5 + (33 * info.index) / info.total);
        } else {
          pushEvent('tts', `正在合成第 ${info.index + 1}/${info.total} 镜旁白：${info.text.slice(0, 26)}${info.text.length > 26 ? '…' : ''}`, 5 + (33 * info.index) / info.total);
        }
      },
    });

    // Reload because progress writes persisted the latest state.
    project = getProject(projectId);
    pushEvent('composition', `正在按「${project.storyboard.styleName || project.storyboard.stylePreset || '教学'}」风格生成动态讲解图形与时间轴`, 42);
    const composition = buildComposition({ project, voiceTracks });
    const compactTracks = composition.timeline.map((scene) => ({
      id: scene.id,
      title: scene.title,
      pattern: scene.pattern,
      knowledgePointId: scene.knowledgePointId,
      start: scene.start,
      duration: scene.duration,
      plannedDuration: scene.plannedDuration,
      expandedForVoice: scene.expandedForVoice,
      narration: scene.narration,
      voiceFile: scene.voiceFile,
      voiceStart: scene.voiceStart,
      voiceDuration: scene.voiceDuration,
      visual: scene.visual,
    }));
    project = getProject(projectId);
    Object.assign(project.render, {
      compositionBuiltAt: nowIso(),
      plannedDuration: round(project.storyboard.scenes.reduce((sum, scene) => sum + Number(scene.duration || 0), 0), 3),
      timeline: compactTracks,
      totalDuration: composition.totalDuration,
      width: composition.metadata.width,
      height: composition.metadata.height,
      fps: composition.metadata.fps,
      quality: QUALITY,
      stylePreset: project.storyboard.stylePreset || null,
      styleName: project.storyboard.styleName || null,
      voiceModel: voiceTracks[0]?.model || null,
      voiceId: voiceTracks[0]?.voice || project.storyboard.voice,
      ttsProvider: 'dashscope',
    });
    saveProject(project);

    pushEvent('lint', '调用 HyperFrames skill：静态检查分镜工程', 48);
    const lint = await runHyperframes(['lint', '--json'], {
      cwd: composition.dir,
      timeoutMs: 120000,
    });
    const lintTail = lint.stdout.trim().split(/\r?\n/).slice(-1)[0] || '';
    let lintSummary = null;
    try { lintSummary = JSON.parse(lintTail); } catch { /* preserve raw logs */ }
    project = getProject(projectId);
    project.render.lint = { ok: true, checkedAt: nowIso(), summary: lintSummary ? { errors: lintSummary.errors?.length ?? lintSummary.errorCount ?? 0, warnings: lintSummary.warnings?.length ?? lintSummary.warningCount ?? 0 } : null };
    saveProject(project);

    pushEvent('check', '调用 HyperFrames skill：运行时、布局与可读性检查', 53);
    const check = await runHyperframes(['check', '--json'], {
      cwd: composition.dir,
      timeoutMs: 240000,
    });
    let checkSummary = null;
    for (const line of check.stdout.trim().split(/\r?\n/).reverse()) {
      try {
        const parsed = JSON.parse(line);
        if (parsed && typeof parsed === 'object') { checkSummary = parsed; break; }
      } catch { /* continue */ }
    }
    project = getProject(projectId);
    project.render.check = { ok: true, checkedAt: nowIso(), summary: checkSummary ? { ok: checkSummary.ok, errors: checkSummary.errors?.length ?? null, warnings: checkSummary.warnings?.length ?? null } : null };
    saveProject(project);

    pushEvent('render', `正在渲染 ${composition.metadata.width}×${composition.metadata.height} · ${composition.metadata.fps}fps · ${composition.metadata.totalDuration}s`, 62);
    let lastPersistedPercent = -1;
    let lastLogPersist = 0;
    const render = await runHyperframes([
      'render', '--quality', QUALITY, '--workers', '1', '--output', 'renders/final.mp4',
    ], {
      cwd: composition.dir,
      timeoutMs: RENDER_TIMEOUT_MS,
      onEvent(event) {
        const now = Date.now();
        if (event.type === 'progress') {
          const pct = Math.round(64 + (event.pct || 0) * 0.33);
          const phaseLabel = event.code === 'capture' ? '采集确定帧' : event.code === 'encode' ? '编码视频' : event.code === 'assemble' ? '封装 MP4' : '准备渲染';
          if (pct !== lastPersistedPercent || now - lastLogPersist > 1500) {
            lastPersistedPercent = pct;
            lastLogPersist = now;
            const latest = getProject(projectId);
            if (latest?.render) {
              latest.render.percent = pct;
              latest.render.stage = 'render';
              latest.render.phase = event.code || '';
              latest.render.stageLabel = `HyperFrames 正在${phaseLabel}（${event.done ?? 0}/${event.total ?? 0}）`;
              latest.render.updatedAt = nowIso();
              saveProject(latest);
            }
          }
        } else if (event.type === 'stderr' && /Render complete|Rendered|error/i.test(event.line)) {
          const latest = getProject(projectId);
          if (latest?.render) {
            latest.render.events = [...(latest.render.events || []).slice(-49), { at: nowIso(), stage: 'render', message: event.line.slice(0, 220) }];
            saveProject(latest);
          }
        }
      },
    });

    const outputFile = path.join(composition.dir, 'renders', 'final.mp4');
    if (!fs.existsSync(outputFile) || fs.statSync(outputFile).size === 0) throw new Error('HyperFrames 未产出有效的 MP4 文件。');
    const probe = JSON.parse((await execFileAsync(FFPROBE_BIN, [
      '-v', 'error', '-select_streams', 'v:0', '-show_entries',
      'stream=codec_name,width,height,r_frame_rate,nb_frames:format=duration,size,bit_rate', '-of', 'json', outputFile,
    ], { timeout: 20000, windowsHide: true })).stdout || '{}');
    const stream = probe.streams?.[0] || {};
    const format = probe.format || {};

    ensureDir(EXPORT_DIR);
    const exportName = `${slugify(project.title, 'video')}-${project.id.slice(-4)}.mp4`;
    const exportPath = path.join(EXPORT_DIR, exportName);
    fs.copyFileSync(outputFile, exportPath);
    let posterRelative = null;
    try {
      const posterFile = path.join(composition.dir, 'renders', 'poster.jpg');
      const frameTime = Math.min(1.6, Math.max(0.2, composition.totalDuration * 0.08));
      await execFileAsync(FFMPEG_BIN, [
        '-v', 'error', '-y', '-ss', frameTime.toFixed(3), '-i', outputFile, '-frames:v', '1', '-q:v', '3', posterFile,
      ], { timeout: 20000, windowsHide: true });
      if (fs.existsSync(posterFile) && fs.statSync(posterFile).size > 0) {
        posterRelative = `${composition.relativeDir}/renders/poster.jpg`;
      }
    } catch {
      // A poster is a convenience; its absence never invalidates the MP4.
    }

    project = getProject(projectId);
    project.status = 'completed';
    project.lastError = null;
    project.render = {
      ...project.render,
      stage: 'completed',
      stageLabel: '微课成片已生成',
      percent: 100,
      completedAt: nowIso(),
      updatedAt: nowIso(),
      outputRelative: `${composition.relativeDir}/renders/final.mp4`,
      outputUrl: `/api/projects/${project.id}/video`,
      downloadUrl: `/api/projects/${project.id}/video?download=1`,
      posterRelative,
      posterUrl: posterRelative ? `/api/projects/${project.id}/poster` : null,
      exportedName: exportName,
      exportedPath: path.join('output', exportName),
      bytes: fs.statSync(outputFile).size,
      probe: {
        codec: stream.codec_name || null,
        width: stream.width || null,
        height: stream.height || null,
        fps: stream.r_frame_rate || null,
        frames: Number(stream.nb_frames) || null,
        duration: Number(format.duration) || null,
        bitRate: Number(format.bit_rate) || null,
      },
      renderLog: redact(render.stderr || render.stdout || '').slice(-5000),
    };
    project.render.events = [...(project.render.events || []).slice(-49), { at: nowIso(), stage: 'completed', message: '成片渲染与封装完成，已导出到 output 目录。' }];
    saveProject(project);
  } catch (error) {
    const message = redact(error?.message || String(error));
    const latest = getProject(projectId);
    if (!latest) return;
    latest.status = 'failed';
    latest.lastError = { stage: latest.render?.stage || 'render', message, at: nowIso() };
    latest.render = {
      ...(latest.render || {}),
      stage: 'failed',
      stageLabel: '生成失败',
      error: message,
      updatedAt: nowIso(),
      events: [...(latest.render?.events || []).slice(-49), { at: nowIso(), stage: 'failed', message }],
    };
    saveProject(latest);
  }
}
