/**
 * AI engine catalog: the text models the app can offer, their list prices, and
 * the usage-to-allowance conversion from PRODUCT-DIRECTION.md.
 *
 * Prices are USD per 1M tokens (standard paid tier, short prompts), checked on
 * 30 November 2026 against developers.openai.com/api/docs/pricing and
 * aistudio.google.com/docs/pricing. Prices change: a later entry in `prices`
 * applies from its `from` date. Update this table (or, later, the Owner
 * Dashboard copy of it) when a provider changes its prices. Live voice models are
 * billed per connected second and are listed in live.mjs, not here.
 */

export const ALLOWANCE_DOLLARS_PER_MINUTE = 0.08;

const price = (input, cached, output, from = '2026-01-01') => Object.freeze({ input, cached, output, from });

export const ENGINES = Object.freeze([
  // ---- Google Gemini ----
  { provider: 'gemini', id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', note: 'Google’s most capable reasoning model', prices: [price(2, 0.10, 10), price(4, 0.20, 20, '2026-12-01')] },
  { provider: 'gemini', id: 'gemini-4-neon', name: 'Gemini 4 Neon', note: 'Frontier-level and fast', prices: [price(3, 0.15, 15)] },
  { provider: 'gemini', id: 'gemini-4-argon', name: 'Gemini 4 Argon', note: 'Efficient frontier reasoning', prices: [price(2, 0.10, 10), price(4, 0.20, 20, '2026-12-01')] },
  { provider: 'gemini', id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', note: 'Fast and capable for everyday work', prices: [price(1.5, 0.075, 7.5)] },
  { provider: 'gemini', id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', note: 'Strong, quick and good value (recommended default)', prices: [price(0.75, 0.075, 3.75), price(1.5, 0.15, 7.5, '2027-01-01')] },
  { provider: 'gemini', id: 'gemini-3.6-flash', name: 'Gemini 3.6 Flash', note: 'Previous-generation Flash', prices: [price(0.75, 0.075, 3.75), price(1.5, 0.15, 7.5, '2027-01-01')] },
  { provider: 'gemini', id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', note: 'Fastest and lowest cost', prices: [price(0.3, 0.03, 2.5)] },
  { provider: 'gemini', id: 'gemini-flash-lite-latest', name: 'Gemini Flash-Lite (latest)', note: 'Lowest-cost Flash-Lite alias (current practice default)', prices: [price(0.3, 0.03, 2.5)] },
  { provider: 'gemini', id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash-Lite (compatibility)', note: 'Older, for accounts that already use it', prices: [price(0.1, 0.01, 0.4)] },
  // ---- OpenAI (used by the coach when OPENAI_COACH_API_KEY is set) ----
  { provider: 'openai', id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', note: 'OpenAI’s flagship for the hardest work', prices: [price(8, 0.40, 40)] },
  { provider: 'openai', id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', note: 'Balanced everyday model', prices: [price(2, 0.10, 10)] },
  { provider: 'openai', id: 'gpt-6.1-sol', name: 'GPT-6.1 Sol', note: 'Previous balanced model', prices: [price(2, 0.10, 10)] },
  { provider: 'openai', id: 'gpt-6-sol', name: 'GPT-6 Sol', note: 'Earlier balanced model (current coach default)', prices: [price(2, 0.20, 10)] },
  { provider: 'openai', id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', note: 'Fast and efficient', prices: [price(1, 0.05, 5)] },
  { provider: 'openai', id: 'gpt-6-luna', name: 'GPT-6 Luna', note: 'Lowest cost, high volume', prices: [price(0.1, 0.01, 0.5)] },
].map((engine) => Object.freeze({ ...engine, prices: Object.freeze(engine.prices) })));

export const engineById = (id) => ENGINES.find((engine) => engine.id === id) || null;
export const enginesFor = (provider) => ENGINES.filter((engine) => engine.provider === provider);

/** The price that applies on a given date (YYYY-MM-DD or ISO time). */
export function priceOn(id, when = new Date().toISOString()) {
  const engine = engineById(id);
  if (!engine) return null;
  const day = String(when).slice(0, 10);
  return [...engine.prices].reverse().find((entry) => entry.from <= day) || engine.prices[0];
}

/** Dollar cost of one request from its reported token usage. Reasoning tokens bill as output. */
export function usageCost(id, usage = {}, when) {
  const rate = priceOn(id, when);
  if (!rate) return null;
  const n = (value) => (Number.isFinite(value) && value > 0 ? value : 0);
  const cached = Math.min(n(usage.cachedInputTokens), n(usage.inputTokens));
  const fresh = n(usage.inputTokens) - cached;
  return (fresh * rate.input + cached * rate.cached + (n(usage.outputTokens) + n(usage.reasoningTokens)) * rate.output) / 1_000_000;
}

/** Allowance seconds for one action's total cost: cost × 750 at $0.08/minute, rounded up once, minimum 1. */
export function allowanceSeconds(totalCostUsd, dollarsPerMinute = ALLOWANCE_DOLLARS_PER_MINUTE) {
  if (!Number.isFinite(totalCostUsd) || totalCostUsd <= 0) return 0;
  return Math.max(1, Math.ceil((totalCostUsd / dollarsPerMinute) * 60 - 1e-9));
}

/** A plain label for the engine picker, relative to Gemini 3.8 Flash on a typical coach reply. */
export function usageLabel(id, when) {
  const typical = { inputTokens: 6000, outputTokens: 1500 };
  const base = usageCost('gemini-3.8-flash', typical, when), cost = usageCost(id, typical, when);
  if (cost == null || !base) return null;
  const ratio = cost / base;
  if (ratio < 0.6) return 'uses less';
  if (ratio <= 1.5) return 'standard';
  return `uses about ${Math.round(ratio)}× more`;
}
