import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import {
  buildChildEnv,
  HYPERFRAMES_CLI_VERSION,
  HYPERFRAMES_LAUNCHER,
  HYPERFRAMES_SKILL_DIR,
  HYPERFRAMES_SKILL_FILE,
  NPM_BIN_DIR,
  redact,
} from './config.js';
import { truncate } from './util.js';

let cachedSkill = null;

export function getSkillInfo() {
  if (cachedSkill) return cachedSkill;
  if (!fs.existsSync(HYPERFRAMES_SKILL_FILE)) {
    throw new Error(`未找到 HyperFrames skill：${HYPERFRAMES_SKILL_FILE}`);
  }
  const main = fs.readFileSync(HYPERFRAMES_SKILL_FILE, 'utf8');
  const sha256 = crypto.createHash('sha256').update(main).digest('hex');
  let cliVersion = HYPERFRAMES_CLI_VERSION;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(NPM_BIN_DIR, 'node_modules', 'hyperframes', 'package.json'), 'utf8'));
    if (pkg.version) cliVersion = pkg.version;
  } catch {
    // The configured version is still usable for display.
  }
  cachedSkill = {
    name: 'hyperframes',
    directory: HYPERFRAMES_SKILL_DIR,
    file: HYPERFRAMES_SKILL_FILE,
    sha256,
    main,
    cliVersion,
    launcherAvailable: fs.existsSync(HYPERFRAMES_LAUNCHER),
  };
  return cachedSkill;
}

export function loadSkillContext() {
  const skill = getSkillInfo();
  const formatFile = path.join(skill.directory, 'references', 'format.md');
  let format = '';
  try {
    format = fs.readFileSync(formatFile, 'utf8');
  } catch {
    // The entry skill is sufficient if an optional reference is unavailable.
  }
  return {
    name: skill.name,
    sha256: skill.sha256,
    cliVersion: skill.cliVersion,
    main: skill.main,
    format,
  };
}

/**
 * Run the HyperFrames CLI through the launcher shipped inside the installed
 * official skill, exactly as the skill's plugin-installation rule specifies.
 */
export function runHyperframes(args, { cwd, timeoutMs = 600000, onEvent = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(HYPERFRAMES_LAUNCHER)) {
      reject(new Error('未找到 HyperFrames skill launcher（scripts/plugin-cli.mjs）。'));
      return;
    }
    const child = spawn(process.execPath, [HYPERFRAMES_LAUNCHER, ...args], {
      cwd: cwd || process.cwd(),
      env: buildChildEnv(),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stdout = [];
    const stderr = [];
    const logs = [];
    const progress = [];
    let settled = false;
    const record = (line, stream) => {
      const text = redact(line).trimEnd();
      if (!text.trim()) return;
      if (text.startsWith('@hf-progress ')) {
        try {
          const event = JSON.parse(text.slice('@hf-progress '.length));
          progress.push(event);
          onEvent({ type: 'progress', ...event });
        } catch {
          // Ignore malformed transient progress lines.
        }
        return;
      }
      (stream === 'stdout' ? stdout : stderr).push(text);
      logs.push(text);
      onEvent({ type: stream === 'stdout' ? 'stdout' : 'stderr', line: text });
    };
    const outReader = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    const errReader = readline.createInterface({ input: child.stderr, crlfDelay: Infinity });
    outReader.on('line', (line) => record(line, 'stdout'));
    errReader.on('line', (line) => record(line, 'stderr'));

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error(`HyperFrames ${args[0] || ''} 执行超时（${Math.round(timeoutMs / 1000)} 秒）。`));
    }, timeoutMs);

    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      outReader.close();
      errReader.close();
      reject(new Error(`无法启动 HyperFrames skill：${redact(error.message)}`));
    });
    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      outReader.close();
      errReader.close();
      const result = {
        code: code ?? 1,
        signal: signal || null,
        stdout: stdout.join('\n'),
        stderr: stderr.join('\n'),
        logs,
        progress,
      };
      if (code === 0) resolve(result);
      else {
        const detail = (result.stderr || result.stdout || '').split('\n').slice(-8).map((line) => truncate(line, 260)).join(' | ');
        reject(Object.assign(new Error(`HyperFrames ${args[0] || ''} 失败（退出码 ${code ?? 'unknown'}）${detail ? `：${detail}` : ''}`), { result }));
      }
    });
  });
}

export function publicSkillStatus() {
  try {
    const skill = getSkillInfo();
    return {
      installed: true,
      name: skill.name,
      sha256: skill.sha256,
      cliVersion: skill.cliVersion,
      launcherAvailable: skill.launcherAvailable,
    };
  } catch (error) {
    return { installed: false, name: 'hyperframes', error: redact(error.message) };
  }
}
