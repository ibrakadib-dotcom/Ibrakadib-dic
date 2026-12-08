/**
 * The three AI back ends. Each takes one AiRequest (system prompt, user prompt,
 * JSON schema) and returns the parsed JSON answer, or throws an AiError.
 *
 * - Claude: the official Anthropic SDK, structured output (JSON schema), adaptive
 *   thinking with an effort level, and server-side refusal fallback where the model supports it.
 * - OpenAI: Chat Completions with a strict JSON schema.
 * - Ollama: the local /api/chat endpoint with the schema as `format` (works offline).
 *
 * No Electron import here, so the module is unit-tested with a fake fetch.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { AiRequest } from '@shared/ai/tasks';
import type { AiErrorCode, AiProvider, AiSettings } from '@shared/ai/settings';

export class AiError extends Error {
  constructor(public code: AiErrorCode, message: string) { super(message); }
}

export interface ProviderConfig {
  provider: AiProvider;
  model: string;
  key: string | null;
  effort: AiSettings['effort'];
  ollamaUrl: string;
  /** Injected in tests. */
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

const TIMEOUT = 180_000;
/** Models that accept the server-side refusal fallback (`fallbacks: "default"`). */
const FALLBACK_MODELS = /^claude-(opus-5|opus-5-5|sonnet-5-5|fable-5(-\d+)?)$/;

function parseJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  try { return JSON.parse(t); } catch { throw new AiError('badAnswer', t.slice(0, 200) || 'empty answer'); }
}

export async function complete(req: AiRequest, cfg: ProviderConfig): Promise<unknown> {
  if (!cfg.model) throw new AiError('noModel', 'No model selected');
  if (cfg.provider !== 'ollama' && !cfg.key) throw new AiError('noKey', 'No API key');
  if (cfg.provider === 'claude') return claude(req, cfg);
  if (cfg.provider === 'openai') return openai(req, cfg);
  return ollama(req, cfg);
}

// ───────────────────────── Claude ─────────────────────────

function claudeClient(cfg: ProviderConfig): Anthropic {
  return new Anthropic({ apiKey: cfg.key!, timeout: TIMEOUT, maxRetries: 2, ...(cfg.fetch ? { fetch: cfg.fetch } : {}) });
}

async function claude(req: AiRequest, cfg: ProviderConfig): Promise<unknown> {
  const client = claudeClient(cfg);
  const fallback = FALLBACK_MODELS.test(cfg.model);
  try {
    const r = await client.beta.messages.create({
      model: cfg.model,
      max_tokens: 16000,
      ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      output_config: { effort: cfg.effort, format: { type: 'json_schema', schema: req.schema } },
      system: req.system,
      messages: [{ role: 'user', content: req.user }],
    }, { signal: cfg.signal });
    if (r.stop_reason === 'refusal') throw new AiError('refused', r.stop_details?.explanation ?? 'The model declined this request');
    if (r.stop_reason === 'max_tokens') throw new AiError('truncated', 'The answer was cut off');
    const text = r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    return parseJson(text);
  } catch (e) {
    throw claudeError(e);
  }
}

function claudeError(e: unknown): AiError {
  if (e instanceof AiError) return e;
  if (e instanceof Anthropic.APIUserAbortError) return new AiError('cancelled', 'Cancelled');
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new AiError('auth', e.message);
  if (e instanceof Anthropic.RateLimitError) return new AiError('rate', e.message);
  if (e instanceof Anthropic.NotFoundError) return new AiError('noModel', e.message);
  if (e instanceof Anthropic.BadRequestError) return new AiError('request', e.message);
  if (e instanceof Anthropic.APIConnectionError) return new AiError('network', e.message);
  if (e instanceof Anthropic.APIError) return new AiError('api', e.message);
  return new AiError('api', e instanceof Error ? e.message : String(e));
}

// ───────────────────────── OpenAI & Ollama (plain HTTP) ─────────────────────────

async function http(url: string, init: RequestInit, cfg: ProviderConfig): Promise<Record<string, unknown>> {
  const f = cfg.fetch ?? fetch;
  const signal = cfg.signal ? AbortSignal.any([cfg.signal, AbortSignal.timeout(TIMEOUT)]) : AbortSignal.timeout(TIMEOUT);
  let res: Response;
  try {
    res = await f(url, { ...init, signal });
  } catch (e) {
    if (cfg.signal?.aborted) throw new AiError('cancelled', 'Cancelled');
    throw new AiError('network', e instanceof Error ? e.message : String(e));
  }
  const body = await res.text();
  let json: Record<string, unknown> = {};
  try { json = JSON.parse(body) as Record<string, unknown>; } catch { /* not JSON */ }
  if (!res.ok) {
    const msg = (json.error as { message?: string } | string | undefined);
    const text = typeof msg === 'string' ? msg : msg?.message ?? body.slice(0, 200);
    const code: AiErrorCode = res.status === 401 || res.status === 403 ? 'auth' : res.status === 429 ? 'rate' : res.status === 404 ? 'noModel' : res.status === 400 ? 'request' : 'api';
    throw new AiError(code, `${res.status} ${text}`);
  }
  return json;
}

async function openai(req: AiRequest, cfg: ProviderConfig): Promise<unknown> {
  const json = await http('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.key}` },
    body: JSON.stringify({
      model: cfg.model,
      messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }],
      response_format: { type: 'json_schema', json_schema: { name: req.task, strict: true, schema: req.schema } },
    }),
  }, cfg);
  const choice = (json.choices as { message?: { content?: string; refusal?: string }; finish_reason?: string }[] | undefined)?.[0];
  if (choice?.message?.refusal) throw new AiError('refused', choice.message.refusal);
  if (choice?.finish_reason === 'length') throw new AiError('truncated', 'The answer was cut off');
  return parseJson(choice?.message?.content ?? '');
}

async function ollama(req: AiRequest, cfg: ProviderConfig): Promise<unknown> {
  const json = await http(`${cfg.ollamaUrl.replace(/\/+$/, '')}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: cfg.model, stream: false, format: req.schema, options: { temperature: 0.2 },
      messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }],
    }),
  }, cfg);
  return parseJson((json.message as { content?: string } | undefined)?.content ?? '');
}

// ───────────────────────── model lists ─────────────────────────

/** Models the account (or the local Ollama) offers, to fill the model picker and test the connection. */
export async function listModels(cfg: ProviderConfig): Promise<string[]> {
  if (cfg.provider === 'claude') {
    if (!cfg.key) throw new AiError('noKey', 'No API key');
    try {
      const out: string[] = [];
      for await (const m of claudeClient(cfg).models.list()) out.push(m.id);
      return out;
    } catch (e) { throw claudeError(e); }
  }
  if (cfg.provider === 'openai') {
    if (!cfg.key) throw new AiError('noKey', 'No API key');
    const json = await http('https://api.openai.com/v1/models', { headers: { authorization: `Bearer ${cfg.key}` } }, cfg);
    return ((json.data as { id: string }[] | undefined) ?? []).map((m) => m.id).sort();
  }
  const json = await http(`${cfg.ollamaUrl.replace(/\/+$/, '')}/api/tags`, {}, cfg);
  return ((json.models as { name: string }[] | undefined) ?? []).map((m) => m.name);
}
