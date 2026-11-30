/**
 * Usage meter: every AI call's exact cost, converted into allowance seconds.
 * Text: actual token cost × 750 (at $0.08 per allowance minute), kept exact and
 * rounded only in the monthly total. Voice: connected seconds, one for one.
 * Stored in the workspace state (bounded), so no database change is needed.
 */
import { engineById, usageCost, ALLOWANCE_DOLLARS_PER_MINUTE } from './ai-engines.mjs';

export const USAGE_LIMITS = Object.freeze({ periods: 3, recent: 60 });
export const FEATURE_LABELS = Object.freeze({
  coach: 'AI coach chats', practice: 'Text practice', coaching: 'Practice feedback and critiques', tools: 'AI tools and reviews', voice: 'Voice calls', documents: 'Reading uploaded documents',
});
const SECONDS_PER_DOLLAR = 60 / ALLOWANCE_DOLLARS_PER_MINUTE;
const period = (at) => String(at).slice(0, 7);
const round = (value, places = 6) => Math.round(value * 10 ** places) / 10 ** places;

function ledgerOf(state) {
  const ledger = state.usageLedger && typeof state.usageLedger === 'object' ? state.usageLedger : {};
  return { periods: ledger.periods && typeof ledger.periods === 'object' ? ledger.periods : {}, recent: Array.isArray(ledger.recent) ? ledger.recent : [] };
}
function bucket(ledger, at) {
  const key = period(at);
  ledger.periods[key] ||= { textCostUsd: 0, textSeconds: 0, voiceSeconds: 0, unpricedCalls: 0, byEngine: {}, byFeature: {} };
  const keys = Object.keys(ledger.periods).sort();
  for (const old of keys.slice(0, Math.max(0, keys.length - USAGE_LIMITS.periods))) delete ledger.periods[old];
  return ledger.periods[key];
}

/** Record one text AI call. Returns { costUsd, seconds } (seconds unrounded), or null seconds if the model has no price. */
export function recordTextUsage(state, { feature = 'tools', engine, usage = {}, at = new Date().toISOString() }) {
  const ledger = ledgerOf(state), entry = bucket(ledger, at);
  const costUsd = usageCost(engine, usage, at);
  const seconds = costUsd == null ? null : costUsd * SECONDS_PER_DOLLAR;
  if (seconds == null) entry.unpricedCalls += 1;
  else {
    entry.textCostUsd = round(entry.textCostUsd + costUsd);
    entry.textSeconds = round(entry.textSeconds + seconds, 4);
    const e = (entry.byEngine[engine] ||= { seconds: 0, calls: 0 });
    e.seconds = round(e.seconds + seconds, 4); e.calls += 1;
    entry.byFeature[feature] = round((entry.byFeature[feature] || 0) + seconds, 4);
  }
  ledger.recent = [{ at, kind: 'text', feature, engine, seconds: seconds == null ? null : round(seconds, 2) }, ...ledger.recent].slice(0, USAGE_LIMITS.recent);
  state.usageLedger = ledger;
  return { costUsd, seconds };
}

/** Record a finished voice call: connected seconds count one for one. */
export function recordVoiceUsage(state, { seconds, engine = 'voice', at = new Date().toISOString() }) {
  const value = Math.max(0, Math.round(Number(seconds) || 0));
  if (!value) return 0;
  const ledger = ledgerOf(state), entry = bucket(ledger, at);
  entry.voiceSeconds += value;
  const e = (entry.byEngine[engine] ||= { seconds: 0, calls: 0 });
  e.seconds = round(e.seconds + value, 4); e.calls += 1;
  entry.byFeature.voice = round((entry.byFeature.voice || 0) + value, 4);
  ledger.recent = [{ at, kind: 'voice', feature: 'voice', engine, seconds: value }, ...ledger.recent].slice(0, USAGE_LIMITS.recent);
  state.usageLedger = ledger;
  return value;
}

/** What the usage page shows. Only the month's total is rounded (up, to whole seconds). */
export function usageSummary(state, { now = new Date().toISOString(), allowanceMinutes = null } = {}) {
  const ledger = ledgerOf(state), entry = ledger.periods[period(now)] || { textSeconds: 0, voiceSeconds: 0, byEngine: {}, byFeature: {}, unpricedCalls: 0 };
  const ceil = (value) => Math.max(0, Math.ceil(value - 1e-9));
  const usedSeconds = ceil(entry.textSeconds + entry.voiceSeconds);
  const allowanceSeconds = Number.isFinite(allowanceMinutes) && allowanceMinutes > 0 ? allowanceMinutes * 60 : null;
  const share = allowanceSeconds ? usedSeconds / allowanceSeconds : null;
  return {
    period: period(now),
    usedSeconds, textSeconds: ceil(entry.textSeconds), voiceSeconds: entry.voiceSeconds,
    byEngine: Object.entries(entry.byEngine).map(([id, v]) => ({ id, name: engineById(id)?.name || (id === 'voice' ? 'Voice calls' : id), seconds: round(v.seconds, 1), calls: v.calls })).sort((a, b) => b.seconds - a.seconds),
    byFeature: Object.entries(entry.byFeature).map(([id, seconds]) => ({ id, label: FEATURE_LABELS[id] || id, seconds: round(seconds, 1) })).sort((a, b) => b.seconds - a.seconds),
    recent: ledger.recent.filter((r) => period(r.at) === period(now)).slice(0, 25).map((r) => ({ ...r, engineName: engineById(r.engine)?.name || null, featureLabel: FEATURE_LABELS[r.feature] || r.feature })),
    unpricedCalls: entry.unpricedCalls,
    allowanceSeconds, remainingSeconds: allowanceSeconds == null ? null : Math.max(0, allowanceSeconds - usedSeconds),
    alert: share == null ? null : share >= 1 ? 100 : share >= 0.8 ? 80 : share >= 0.5 ? 50 : null,
    dollarsPerMinute: ALLOWANCE_DOLLARS_PER_MINUTE,
  };
}
