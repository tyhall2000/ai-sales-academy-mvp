// Small, bounded Gemini REST integration. The API key is never sent to the browser.
import { enginesFor } from './ai-engines.mjs';
export const DEFAULT_MODEL = 'gemini-flash-lite-latest';
// Every Gemini text model in the engine catalog, cheapest default first, so the Owner Dashboard can choose any of them.
export const SUPPORTED_MODELS = Object.freeze([
  { id: 'gemini-flash-lite-latest', name: 'Gemini Flash-Lite (recommended)' },
  ...enginesFor('gemini').filter((engine) => engine.id !== 'gemini-flash-lite-latest').map((engine) => ({ id: engine.id, name: engine.name })),
].map((entry) => Object.freeze(entry)));
/** Google removed sampling controls (temperature) from Gemini 3.6 and later. */
export const noSamplingControls = (model) => /^gemini-(4|3\.[6-9])/.test(String(model));

export class ProviderError extends Error {
  constructor(code, message, status = 502, retryAfter = null) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export function validateModel(model) {
  return SUPPORTED_MODELS.some((entry) => entry.id === model);
}

const MAX_RESPONSE_BYTES = 1024 * 1024;
export async function boundedResponse(response) {
  const tooLarge = () => new ProviderError('PROVIDER_RESPONSE_TOO_LARGE', 'The AI response exceeded this practice’s limits. Nothing new was saved. Try a shorter request.');
  if (Number(response.headers?.get?.('content-length')) > MAX_RESPONSE_BYTES) {
    await response.body?.cancel?.().catch(() => {});
    throw tooLarge();
  }
  if (!response.body?.getReader) {
    const result = await response.json();
    if (Buffer.byteLength(JSON.stringify(result), 'utf8') > MAX_RESPONSE_BYTES) throw tooLarge();
    return result;
  }
  const reader = response.body.getReader();
  const chunks = []; let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_RESPONSE_BYTES) { await reader.cancel().catch(() => {}); throw tooLarge(); }
    chunks.push(Buffer.from(value));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/**
 * Exactly one API request per call. There is no silent provider/model fallback,
 * web search, tool use, or automatic retry that could create unexpected usage.
 */
export async function callGemini({
  apiKey,
  model = DEFAULT_MODEL,
  system = '',
  messages,
  text,
  inlineData,
  schema,
  maxOutputTokens = 1024,
  temperature = 0.7,
  fetchImpl = globalThis.fetch,
  timeoutMs = 45000,
}) {
  if (!apiKey) {
    throw new ProviderError('KEY_REQUIRED', 'Connect your Google AI Studio key to start a live practice.', 409);
  }
  if (!validateModel(model)) {
    throw new ProviderError('INVALID_MODEL', 'Choose one of the supported prototype models.', 400);
  }
  const contents = messages?.length
    ? messages.map((message) => ({
        role: message.role === 'assistant' || message.role === 'model' ? 'model' : 'user',
        parts: [{ text: String(message.text ?? message.content ?? '') }],
      }))
    : [{ role: 'user', parts: [{ text: String(text ?? '') }, ...(inlineData?.mimeType === 'application/pdf' && typeof inlineData.data === 'string' ? [{ inlineData: { mimeType: 'application/pdf', data: inlineData.data } }] : [])] }];

  const generationConfig = {
    maxOutputTokens: Math.min(Math.max(maxOutputTokens, 64), 8192),
  };
  const legacyConfiguration = model === 'gemini-2.5-flash-lite' || model === 'gemini-flash-lite-latest';
  if (!legacyConfiguration) generationConfig.thinkingConfig = { thinkingLevel: 'low' };
  // Google deprecates sampling controls on Gemini 3.6+; keep them off 3.8.
  if (!noSamplingControls(model)) generationConfig.temperature = temperature;
  if (schema) {
    if (legacyConfiguration) {
      // Earlier models retain the legacy structured JSON generation fields.
      generationConfig.responseMimeType = 'application/json';
      generationConfig.responseJsonSchema = schema;
    } else {
      // The REST field is a protobuf enum, unlike SDK MIME-string helpers.
      // https://ai.google.dev/api/generate-content#TextResponseFormat
      generationConfig.responseFormat = {
        text: { mimeType: 'APPLICATION_JSON', schema },
      };
    }
  }
  const body = { contents, generationConfig };
  if (system) body.systemInstruction = { parts: [{ text: system }] };

  let response;
  let result;
  try {
    response = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        // A custom API-key header must never follow a redirect to another host.
        redirect: 'error',
      },
    );
    if (response.ok) result = await boundedResponse(response);
    else { await response.body?.cancel?.().catch(() => {}); result = {}; }
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') {
      throw new ProviderError('PROVIDER_TIMEOUT', 'Google took too long to respond. Your saved work is unchanged; try this request again.', 504);
    }
    throw new ProviderError('PROVIDER_UNREACHABLE', 'Could not reach Google. Check your internet connection and try again.', 502);
  }

  if (!response.ok) {
    const retryHeader = response.headers?.get?.('retry-after');
    const retryAfter = retryHeader && /^\d+$/.test(retryHeader) ? Math.min(Number(retryHeader), 3600) : null;
    if (response.status === 429) {
      throw new ProviderError('PROVIDER_QUOTA', 'Google’s rate limit or free quota was reached. Wait before retrying, or use the clearly labeled walkthrough. No paid upgrade is required.', 429, retryAfter);
    }
    if (response.status === 503) {
      throw new ProviderError('PROVIDER_BUSY', 'Google is experiencing high demand and could not finish this request. Your saved work is unchanged. Wait a little, then try again. No automatic retry or paid fallback was used.', 503, retryAfter);
    }
    if (response.status === 401 || response.status === 403) {
      throw new ProviderError('KEY_REJECTED', 'Google could not authorize this key. Check the key and its project permissions in AI Studio.', 401);
    }
    if (response.status === 404) {
      throw new ProviderError('MODEL_UNAVAILABLE', 'This model is not available for your Google project. Choose the other model in Settings.', 502);
    }
    if (response.status === 400) {
      throw new ProviderError('PROVIDER_REQUEST_REJECTED', 'Google rejected this request. Your saved work is unchanged. Check the key, selected model, and account availability.', 502);
    }
    throw new ProviderError('PROVIDER_ERROR', 'Google could not complete this request. Your saved work is unchanged; try again later.', 502);
  }

  const candidate = result?.candidates?.[0];
  if (!candidate || result?.promptFeedback?.blockReason || candidate.finishReason === 'SAFETY') {
    throw new ProviderError('PROVIDER_BLOCKED', 'Google did not return a response for this request. Keep the supplied content fictional and appropriate, then try again.', 422);
  }
  if (candidate.finishReason === 'MAX_TOKENS') {
    throw new ProviderError('PROVIDER_INCOMPLETE', 'Google’s response was incomplete. Your saved work is unchanged; try this request again.', 502);
  }
  const output = (candidate.content?.parts ?? [])
    .filter((part) => typeof part.text === 'string' && !part.thought)
    .map((part) => part.text)
    .join('\n')
    .trim();
  if (!output) {
    throw new ProviderError('PROVIDER_EMPTY', 'Google returned an empty response. Your saved work is unchanged; try again.', 502);
  }
  if (schema) {
    try {
      return { data: JSON.parse(output), usage: safeUsage(result.usageMetadata), model };
    } catch {
      throw new ProviderError('PROVIDER_INVALID_JSON', 'Google returned a result that could not be checked. No new result was saved. Try this request again.', 502);
    }
  }
  return { text: output, usage: safeUsage(result.usageMetadata), model };
}

function safeUsage(usage = {}) {
  return {
    inputTokens: Number.isFinite(usage.promptTokenCount) ? usage.promptTokenCount : 0,
    outputTokens: Number.isFinite(usage.candidatesTokenCount) ? usage.candidatesTokenCount : 0,
    totalTokens: Number.isFinite(usage.totalTokenCount) ? usage.totalTokenCount : 0,
    // Cached input is billed at the cheaper cached rate; "thinking" tokens are billed as output.
    cachedInputTokens: Number.isFinite(usage.cachedContentTokenCount) ? usage.cachedContentTokenCount : 0,
    reasoningTokens: Number.isFinite(usage.thoughtsTokenCount) ? usage.thoughtsTokenCount : 0,
  };
}
