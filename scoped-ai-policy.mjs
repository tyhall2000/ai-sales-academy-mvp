import { LIVE_CONFIG } from './live.mjs';
import { validateModel } from './provider.mjs';
import { PLATFORM_CALL_SECONDS, PLATFORM_DAILY_REQUEST_LIMIT } from './platform-ai-settings.mjs';

const TEXT_MODELS = ['textModel', 'coachingModel', 'toolsModel'];
const PERMISSIONS = ['textEnabled', 'liveEnabled', 'coachingEnabled', 'toolsEnabled'];
// studentPractice is an opt-in owner switch for accounts (see student-access.mjs), not an AI pause.
const FIELDS = new Set([...TEXT_MODELS, ...PERMISSIONS, 'liveModel', 'dailyLimit', 'maxCallSeconds', 'studentPractice']);

export class ScopedAiPolicyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ScopedAiPolicyError';
    this.status = 400;
    this.code = 'INVALID_SCOPED_AI_POLICY';
  }
}

function invalid(message) { throw new ScopedAiPolicyError(message); }

/** NULL and omitted values both inherit. Persist only explicit overrides. */
export function validateScopedAiPolicy(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Enter an AI policy.');
  const policy = {};
  for (const key of Object.keys(input)) {
    if (!FIELDS.has(key)) invalid('The AI policy includes an unsupported setting.');
    const value = input[key];
    if (value === null || value === undefined) continue;
    if (TEXT_MODELS.includes(key) && !validateModel(value)) invalid('Choose a supported Gemini text model.');
    if (key === 'liveModel' && !LIVE_CONFIG.models.some(model => model.id === value)) invalid('Choose a supported live voice model.');
    if ((PERMISSIONS.includes(key) || key === 'studentPractice') && typeof value !== 'boolean') invalid('Choose whether this feature is available.');
    if (key === 'dailyLimit' && (!Number.isSafeInteger(value) || value < 0 || value > PLATFORM_DAILY_REQUEST_LIMIT)) {
      invalid(`The daily request limit must be a whole number from 0 to ${PLATFORM_DAILY_REQUEST_LIMIT}.`);
    }
    if (key === 'maxCallSeconds' && (!Number.isSafeInteger(value) || value < PLATFORM_CALL_SECONDS.min || value > PLATFORM_CALL_SECONDS.max)) {
      invalid(`The maximum call length must be from ${PLATFORM_CALL_SECONDS.min} to ${PLATFORM_CALL_SECONDS.max} seconds.`);
    }
    policy[key] = value;
  }
  return policy;
}

function tightest(candidates) {
  return candidates.reduce((best, next) => next.value < best.value ? next : best);
}

/**
 * Only pass a team policy after verifying server-side practice ownership.
 * The account's models are personal defaults. Its restrictions follow it
 * across workspaces, and any upstream pause or ceiling still applies.
 */
export function resolveScopedAiPolicy(platform, accountPolicy = {}, teamPolicy = null) {
  const hasTeam = teamPolicy !== null;
  const scope = hasTeam ? 'team' : 'account';
  const override = hasTeam ? teamPolicy : accountPolicy;
  const sources = { dailyLimit: 'platform' };
  const effective = { dailyLimit: platform.dailyLimit };
  for (const model of ['textModel', 'liveModel']) {
    effective[model] = override[model] ?? platform[model];
    sources[model] = override[model] == null ? 'platform' : scope;
  }
  for (const model of ['coachingModel', 'toolsModel']) {
    effective[model] = override[model] ?? platform[model] ?? effective.textModel;
    sources[model] = override[model] != null ? scope : platform[model] != null ? 'platform' : sources.textModel;
  }

  const permissionChain = [
    { source: 'platform', policy: platform },
    { source: 'account', policy: accountPolicy },
    ...(hasTeam ? [{ source: 'team', policy: teamPolicy }] : []),
  ];
  for (const key of PERMISSIONS) {
    const pause = permissionChain.find(entry => entry.policy[key] === false);
    effective[key] = !pause;
    sources[key] = pause?.source ?? permissionChain.findLast(entry => entry.policy[key] === true)?.source ?? 'platform';
  }
  for (const key of ['coachingEnabled', 'toolsEnabled']) {
    if (!effective.textEnabled) {
      effective[key] = false;
      sources[key] = sources.textEnabled;
    }
  }

  const accountLimits = [{ source: 'platform', value: platform.dailyLimit }];
  if (platform.perAccountDailyLimit > 0) accountLimits.push({ source: 'platform', value: platform.perAccountDailyLimit });
  if (accountPolicy.dailyLimit != null) accountLimits.push({ source: 'account', value: accountPolicy.dailyLimit });
  const account = tightest(accountLimits);
  effective.accountDailyLimit = account.value;
  sources.accountDailyLimit = account.source;
  if (hasTeam) {
    const teamLimit = tightest([{ source: 'platform', value: platform.dailyLimit },
      ...(teamPolicy.dailyLimit == null ? [] : [{ source: 'team', value: teamPolicy.dailyLimit }]),
    ]);
    effective.teamDailyLimit = teamLimit.value;
    sources.teamDailyLimit = teamLimit.source;
  } else {
    effective.teamDailyLimit = null;
    sources.teamDailyLimit = null;
  }
  const callLimit = tightest(permissionChain.filter(entry => entry.policy.maxCallSeconds != null)
    .map(entry => ({ source: entry.source, value: entry.policy.maxCallSeconds })));
  effective.maxCallSeconds = callLimit.value;
  sources.maxCallSeconds = callLimit.source;
  return { ...effective, sources };
}

export function scopedAiDenial(policy, { kind, task }) {
  if (policy.dailyLimit === 0) return { code: 'CLOUD_AI_PAUSED', message: 'AI is paused. You can still use the sample walkthrough.' };
  if (policy.accountDailyLimit === 0) return { code: 'CLOUD_ACCOUNT_DAILY_LIMIT', message: 'AI is paused for your account.' };
  if (policy.teamDailyLimit === 0) return { code: 'CLOUD_TEAM_DAILY_LIMIT', message: 'AI is paused for this team.' };
  if (kind === 'live') return policy.liveEnabled ? null : { code: 'CLOUD_LIVE_AI_PAUSED', message: 'Live voice is paused for this practice.' };
  if (!policy.textEnabled) return { code: 'CLOUD_TEXT_AI_PAUSED', message: 'Text AI is paused for this practice.' };
  if (task === 'coaching' && !policy.coachingEnabled) return { code: 'CLOUD_COACHING_AI_PAUSED', message: 'AI coaching is paused for this practice.' };
  if (task === 'tools' && !policy.toolsEnabled) return { code: 'CLOUD_TOOLS_AI_PAUSED', message: 'AI tools are paused for this practice.' };
  return null;
}
