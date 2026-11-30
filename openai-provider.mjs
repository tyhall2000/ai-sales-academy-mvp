// Small, bounded OpenAI Responses API integration for the objection coach chat.
// It uses its own server-only key (OPENAI_COACH_API_KEY), separate from the
// Gemini key used for practice and voice. No tools, web search or storage.
import { ProviderError, boundedResponse } from './provider.mjs';
import { enginesFor } from './ai-engines.mjs';

export const OPENAI_COACH_DEFAULT_MODEL = 'gpt-6-sol';
const ENDPOINT = 'https://api.openai.com/v1/responses';
const MODEL_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;

export const OPENAI_MODELS = Object.freeze(enginesFor('openai').map((engine) => engine.id));
/** Only models in the engine catalog (with known prices) can be used. */
export function validOpenAiModel(model) { return typeof model === 'string' && MODEL_PATTERN.test(model) && OPENAI_MODELS.includes(model); }

function outputText(result) {
  if (typeof result?.output_text === 'string') return result.output_text;
  const parts = [];
  for (const item of Array.isArray(result?.output) ? result.output : []) {
    if (item?.type !== 'message') continue;
    for (const content of Array.isArray(item.content) ? item.content : []) {
      if (content?.type === 'output_text' && typeof content.text === 'string') parts.push(content.text);
    }
  }
  return parts.join('\n');
}

function usageOf(usage = {}) {
  const n = (value) => (Number.isFinite(value) ? value : 0);
  return {
    inputTokens: n(usage.input_tokens),
    cachedInputTokens: n(usage.input_tokens_details?.cached_tokens),
    outputTokens: n(usage.output_tokens),
    reasoningTokens: n(usage.output_tokens_details?.reasoning_tokens),
    totalTokens: n(usage.total_tokens),
  };
}

/** messages: [{ role: 'user' | 'assistant', text }] */
export async function callOpenAI({ apiKey, model = OPENAI_COACH_DEFAULT_MODEL, instructions, messages, maxOutputTokens = 1600, fetchImpl = fetch, timeoutMs = 45000 } = {}) {
  if (!apiKey) throw new ProviderError('KEY_REQUIRED', 'The OpenAI coach is not connected.', 409);
  if (!validOpenAiModel(model)) throw new ProviderError('MODEL_UNAVAILABLE', 'The configured OpenAI model name is not valid.', 502);
  const input = (Array.isArray(messages) ? messages : []).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.text ?? '') }));
  let response;
  try {
    response = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, instructions, input, max_output_tokens: Math.min(Math.max(Number(maxOutputTokens) || 1600, 256), 12000), store: false }),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError') throw new ProviderError('PROVIDER_TIMEOUT', 'OpenAI took too long to answer. Nothing was saved; try again.', 504);
    throw new ProviderError('PROVIDER_UNREACHABLE', 'Could not reach OpenAI. Try again in a moment.', 502);
  }
  if (!response.ok) {
    await response.body?.cancel?.().catch(() => {});
    if (response.status === 429) throw new ProviderError('PROVIDER_QUOTA', 'OpenAI’s rate limit was reached. Wait a moment, then try again.', 429);
    if (response.status === 401 || response.status === 403) throw new ProviderError('KEY_REJECTED', 'OpenAI could not authorize the coach key.', 502);
    if (response.status === 404) throw new ProviderError('MODEL_UNAVAILABLE', 'The configured OpenAI model is not available for this key.', 502);
    if (response.status >= 500) throw new ProviderError('PROVIDER_BUSY', 'OpenAI could not finish this request. Nothing was saved; try again.', 503);
    throw new ProviderError('PROVIDER_REQUEST_REJECTED', 'OpenAI rejected this request. Nothing was saved.', 502);
  }
  const result = await boundedResponse(response);
  if (result?.status === 'incomplete' && result?.incomplete_details?.reason === 'content_filter') throw new ProviderError('PROVIDER_BLOCKED', 'OpenAI did not answer this request. Keep the content fictional and appropriate.', 422);
  const text = outputText(result).trim();
  if (!text) throw new ProviderError('PROVIDER_EMPTY', 'OpenAI returned an empty answer. Nothing was saved; try again.', 502);
  return { text, usage: usageOf(result.usage), model, provider: 'openai', incomplete: result?.status === 'incomplete' };
}
