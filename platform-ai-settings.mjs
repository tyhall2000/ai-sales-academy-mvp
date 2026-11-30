import { randomUUID } from 'node:crypto';
import { MARKETS, ALL_CALL_TYPES, ATTITUDES } from './practice-tracks.mjs';
import { STARTER_SCENARIOS } from './academy-scenarios.mjs';
import { LIVE_CONFIG } from './live.mjs';
import { DEFAULT_MODEL, validateModel } from './provider.mjs';

export const PLATFORM_STARTER_LIMIT = 32;
export const PLATFORM_DAILY_REQUEST_LIMIT = 1000;
export const PLATFORM_CALL_SECONDS = Object.freeze({ min: 30, max: 240 });

export class PlatformAiSettingsError extends Error {
  constructor(message, status = 400, code = 'INVALID_AI_SETTINGS') {
    super(message);
    this.name = 'PlatformAiSettingsError';
    this.status = status;
    this.code = code;
  }
}

export function platformAiDefaults({ textModel } = {}) {
  return {
    textModel: validateModel(textModel) ? textModel : DEFAULT_MODEL,
    liveModel: LIVE_CONFIG.defaultModel,
    coachingModel: null,
    toolsModel: null,
    textEnabled: true,
    liveEnabled: true,
    dailyLimit: 60,
    perAccountDailyLimit: 0,
    maxCallSeconds: PLATFORM_CALL_SECONDS.max,
    scenarios: structuredClone(STARTER_SCENARIOS).map(scenario => ({ ...scenario, summary: '', enabled: true })),
    starterSets: [...STARTER_SETS],
  };
}

// Built-in starter groups added after an owner may already have saved settings.
// A saved catalog receives each new group once; after that the owner's edits
// (including deleting one of these starters) are kept.
export const STARTER_SETS = Object.freeze(['retail']);
export function withNewStarterSets(stored) {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return stored;
  const offered = Array.isArray(stored.starterSets) ? stored.starterSets : [];
  const scenarios = Array.isArray(stored.scenarios) ? [...stored.scenarios] : [];
  for (const set of STARTER_SETS) {
    if (offered.includes(set)) continue;
    for (const starter of STARTER_SCENARIOS.filter(item => item.market === set)) {
      if (scenarios.length >= PLATFORM_STARTER_LIMIT) break;
      if (!scenarios.some(item => item?.id === starter.id)) scenarios.push({ ...structuredClone(starter), summary: '', enabled: true });
    }
  }
  return { ...stored, scenarios, starterSets: [...new Set([...offered, ...STARTER_SETS])] };
}

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PlatformAiSettingsError(`Enter ${label}.`);
  }
  return value;
}

function text(value, label, max, required = false) {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) {
    throw new PlatformAiSettingsError(`Enter plain text for ${label}.`);
  }
  const result = value.trim();
  if ((required && !result) || result.length > max) {
    throw new PlatformAiSettingsError(`${label} must ${required ? 'contain at least one character and ' : ''}fit within ${max} characters.`);
  }
  return result;
}

function choice(value, options, label) {
  if (!options.includes(value)) throw new PlatformAiSettingsError(`Choose a valid ${label}.`);
  return value;
}

function integer(value, min, max, label) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new PlatformAiSettingsError(`${label} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

function optionalModel(value, label) {
  if (value === undefined || value === null) return null;
  if (!validateModel(value)) throw new PlatformAiSettingsError(`Choose a supported ${label} model.`);
  return value;
}

function enabled(value, label) {
  if (value === undefined) return true;
  if (typeof value !== 'boolean') throw new PlatformAiSettingsError(`Choose whether ${label} is available.`);
  return value;
}

function validateScenario(input, index) {
  const label = `scenario ${index + 1}`;
  const scenario = object(input, label);
  const context = object(scenario.context, `the context for ${label}`);
  const buyerSettings = object(scenario.buyerSettings, `the buyer settings for ${label}`);
  if (typeof scenario.enabled !== 'boolean') throw new PlatformAiSettingsError(`Choose whether to show ${label}.`);
  const id = scenario.id === undefined ? randomUUID() : scenario.id;
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
    throw new PlatformAiSettingsError(`The identifier for ${label} is invalid.`);
  }
  return {
    id,
    title: text(scenario.title, `The title for ${label}`, 120, true),
    summary: text(scenario.summary, `The summary for ${label}`, 240),
    market: choice(scenario.market, MARKETS, `market for ${label}`),
    callType: choice(scenario.callType, ALL_CALL_TYPES, `call type for ${label}`),
    focusSkill: choice(scenario.focusSkill, ['opening', 'discovery', 'objections', 'next_step'], `focus skill for ${label}`),
    context: {
      offer: text(context.offer, `The offer for ${label}`, 600, true),
      buyer: text(context.buyer, `The buyer for ${label}`, 400, true),
      objective: text(context.objective, `The objective for ${label}`, 400, true),
    },
    buyerSettings: {
      attitude: choice(buyerSettings.attitude, ATTITUDES, `buyer attitude for ${label}`),
      difficulty: choice(buyerSettings.difficulty, ['beginner', 'intermediate', 'advanced'], `difficulty for ${label}`),
      background: text(buyerSettings.background, `The buyer background for ${label}`, 1200),
    },
    enabled: scenario.enabled,
  };
}

export function validatePlatformAiSettings(input) {
  const settings = object(input, 'the AI settings');
  if (!validateModel(settings.textModel)) throw new PlatformAiSettingsError('Choose a supported text model.');
  if (!LIVE_CONFIG.models.some(model => model.id === settings.liveModel)) {
    throw new PlatformAiSettingsError('Choose a supported live voice model.');
  }
  const coachingModel = optionalModel(settings.coachingModel, 'coaching');
  const toolsModel = optionalModel(settings.toolsModel, 'tools');
  const textEnabled = enabled(settings.textEnabled, 'text AI');
  const liveEnabled = enabled(settings.liveEnabled, 'live voice');
  const dailyLimit = integer(settings.dailyLimit, 0, PLATFORM_DAILY_REQUEST_LIMIT, 'The shared daily request limit');
  const perAccountDailyLimit = integer(settings.perAccountDailyLimit === undefined ? 0 : settings.perAccountDailyLimit,
    0, PLATFORM_DAILY_REQUEST_LIMIT, 'The per-account daily request limit');
  const maxCallSeconds = integer(settings.maxCallSeconds, PLATFORM_CALL_SECONDS.min, PLATFORM_CALL_SECONDS.max, 'The live call limit');
  if (!Array.isArray(settings.scenarios) || settings.scenarios.length > PLATFORM_STARTER_LIMIT) {
    throw new PlatformAiSettingsError(`Save up to ${PLATFORM_STARTER_LIMIT} default role-play scenarios.`);
  }
  const scenarios = settings.scenarios.map(validateScenario);
  if (new Set(scenarios.map(scenario => scenario.id)).size !== scenarios.length) {
    throw new PlatformAiSettingsError('Save distinct default role-play scenarios.');
  }
  // Saves come from an editor that already showed every offered group, so a missing list means all are offered.
  const starterSets = Array.isArray(settings.starterSets) ? STARTER_SETS.filter(set => settings.starterSets.includes(set)) : [...STARTER_SETS];
  return {
    textModel: settings.textModel, liveModel: settings.liveModel, coachingModel, toolsModel,
    textEnabled, liveEnabled, dailyLimit, perAccountDailyLimit, maxCallSeconds, scenarios, starterSets,
  };
}
