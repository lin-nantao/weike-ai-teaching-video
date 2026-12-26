import { redact } from './config.js';
import { getProject, getSettingsRaw, saveSettingsRaw } from './store.js';
import { sleep } from './util.js';

const DEFAULT_BASE = 'https://api.deepseek.com/v1';
const DEFAULT_MODEL = 'deepseek-chat';

function envFlag(value) {
  return /^(1|true|yes|on)$/i.test(String(value || '').trim());
}

export function resolveLlmConfig(override = null) {
  const saved = getSettingsRaw().llm;
  const apiKey = String(override?.apiKey ?? process.env.LLM_API_KEY ?? saved.apiKey ?? '').trim();
  const baseUrl = String(override?.baseUrl ?? process.env.LLM_BASE_URL ?? saved.baseUrl ?? DEFAULT_BASE).trim() || DEFAULT_BASE;
  const model = String(override?.model ?? process.env.LLM_MODEL ?? saved.model ?? DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  let vision = override?.vision ?? saved.vision ?? false;
  if (process.env.LLM_VISION !== undefined) vision = envFlag(process.env.LLM_VISION);
  if (override?.vision !== undefined) vision = Boolean(override.vision);
  return { apiKey, baseUrl, model, vision: Boolean(vision) };
}

export function publicLlmStatus() {
  const config = resolveLlmConfig();
  const saved = getSettingsRaw().llm;
  return {
    configured: Boolean(config.apiKey),
    source: process.env.LLM_API_KEY ? 'environment' : (saved.apiKey ? 'settings' : (config.apiKey ? 'process' : 'none')),
    baseUrl: config.baseUrl,
    model: config.model,
    vision: config.vision,
  };
}

export function updateLlmSettings(input = {}) {
  const current = getSettingsRaw();
  const next = { ...current.llm };
  if (input.clearApiKey === true) next.apiKey = '';
  else if (typeof input.apiKey === 'string' && input.apiKey.trim()) next.apiKey = input.apiKey.trim();
  if (typeof input.baseUrl === 'string' && input.baseUrl.trim()) {
    const url = input.baseUrl.trim();
    if (!/^https?:\/\//i.test(url)) throw Object.assign(new Error('LLM Base URL 必须以 http:// 或 https:// 开头。'), { statusCode: 400 });
    next.baseUrl = url.replace(/\/+$/, '');
  }
  if (typeof input.model === 'string' && input.model.trim()) next.model = input.model.trim().slice(0, 120);
  if (input.vision !== undefined) next.vision = Boolean(input.vision);
  current.llm = next;
  saveSettingsRaw(current);
  return publicLlmStatus();
}

function completionEndpoint(baseUrl) {
  const base = String(baseUrl || DEFAULT_BASE).replace(/\/+$/, '');
  return /\/chat\/completions$/i.test(base) ? base : `${base}/chat/completions`;
}

function contentToText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part) => {
      if (typeof part === 'string') return part;
      if (part && typeof part.text === 'string') return part.text;
      return '';
    }).join('');
  }
  return '';
}

export async function chatCompletion(messages, {
  config = null,
  temperature = 0.65,
  maxTokens = 5000,
  jsonMode = true,
  timeoutMs = 150000,
} = {}) {
  const resolved = config || resolveLlmConfig();
  if (!resolved.apiKey) {
    throw Object.assign(new Error('尚未配置分镜规划模型。请在右上角“模型设置”中填写 OpenAI 兼容的 API Key，或使用离线演示导演。'), { statusCode: 428, code: 'LLM_NOT_CONFIGURED' });
  }
  const endpoint = completionEndpoint(resolved.baseUrl);
  const basePayload = {
    model: resolved.model,
    messages,
    temperature,
    max_tokens: maxTokens,
    stream: false,
  };
  async function request(payload) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resolved.apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const raw = await response.text();
    let data = null;
    try { data = JSON.parse(raw); } catch { /* keep raw text */ }
    return { response, data, raw };
  }
  let result;
  try {
    result = await request(jsonMode ? { ...basePayload, response_format: { type: 'json_object' } } : basePayload);
    if (!result.response.ok && jsonMode && result.response.status === 400) {
      result = await request(basePayload);
    }
    if (!result.response.ok && [429, 500, 502, 503, 504].includes(result.response.status)) {
      await sleep(1200);
      result = await request(jsonMode ? { ...basePayload, response_format: { type: 'json_object' } } : basePayload);
    }
  } catch (error) {
    const message = error?.name === 'TimeoutError' ? '模型请求超时，请稍后重试或换用更快的模型。' : `无法连接模型服务：${redact(error?.cause?.code || error?.message || 'network error')}`;
    throw Object.assign(new Error(message), { statusCode: 502, code: 'LLM_NETWORK' });
  }
  if (!result.response.ok) {
    const detail = redact(result.data?.error?.message || result.data?.message || result.raw || `HTTP ${result.response.status}`).slice(0, 500);
    const code = result.data?.error?.code || result.data?.code || `HTTP_${result.response.status}`;
    let hint = '';
    if (result.response.status === 401) hint = '（API Key 无效或与 Base URL 不匹配）';
    if (result.response.status === 403) hint = '（该 Key 没有此模型的调用权限，或属于其他服务）';
    if (result.response.status === 404) hint = '（请检查 Base URL 与模型名）';
    throw Object.assign(new Error(`模型请求失败：${detail}${hint} [${code}]`), { statusCode: 502, code: 'LLM_REQUEST_FAILED' });
  }
  const choice = result.data?.choices?.[0];
  const text = contentToText(choice?.message?.content).trim();
  if (!text) throw Object.assign(new Error('模型返回了空内容，请重试。'), { statusCode: 502, code: 'LLM_EMPTY' });
  return { text, model: result.data?.model || resolved.model, usage: result.data?.usage || null, finishReason: choice?.finish_reason || null };
}
