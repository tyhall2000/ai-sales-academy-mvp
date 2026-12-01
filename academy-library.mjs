import { randomUUID } from 'node:crypto';
import { MARKETS, ALL_CALL_TYPES, ATTITUDES, callTypeFits, defaultCallType, isRetail } from './practice-tracks.mjs';
import { storedCallReview } from './call-review.mjs';

export class AcademyLibraryError extends Error {
  constructor(status, code, message) { super(message); this.name = 'AcademyLibraryError'; this.status = status; this.code = code; }
}

const LIMITS = Object.freeze({ scenarios: 100, references: 100, progressEntries: 200, feedbackBookmarks: 200, offers: 100, companies: 100, buyers: 100, callSources: 50, objections: 200, folders: 50 });
const SKILLS = new Set(['opening', 'discovery', 'objections', 'next_step']);
const RESERVED = new Set(['__proto__', 'prototype', 'constructor']);
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f]/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const NOTICE = 'User-supplied notes, not expert-reviewed. A public source link does not grant a content license or imply endorsement.';
const OUTCOME_NOTICE = 'Self-reported outcomes and confidence. Practice activity does not establish that the Academy caused a sales result.';
const fail = (status, code, message) => { throw new AcademyLibraryError(status, code, message); };
const own = (value, key) => Object.hasOwn(value, key);
const clone = value => structuredClone(value);

function object(value, label) {
  if (!value || Array.isArray(value) || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Object.keys(value).some(key => RESERVED.has(key))) {
    fail(400, 'ACADEMY_INVALID_INPUT', `${label} must be an ordinary object.`);
  }
  return value;
}
function id(value) {
  if (typeof value !== 'string' || !ID.test(value) || RESERVED.has(value)) fail(400, 'ACADEMY_INVALID_ID', 'Choose a valid saved item.');
  return value;
}
function text(value, label, max, { required = false, fallback = '', trim = true } = {}) {
  if (value === undefined) value = fallback;
  if (typeof value !== 'string' || value.length > max || CONTROL.test(value) || (required && !value.trim())) fail(400, 'ACADEMY_INVALID_INPUT', `${label} must be ${required ? 'nonempty ' : ''}text of at most ${max} characters.`);
  return trim ? value.trim() : value;
}
function option(value, allowed, fallback, label) {
  if (value === undefined) return fallback;
  if (!allowed.includes(value)) fail(400, 'ACADEMY_INVALID_INPUT', `Choose a supported ${label}.`);
  return value;
}
function boolean(value, fallback, label) {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') fail(400, 'ACADEMY_INVALID_INPUT', `${label} must be true or false.`);
  return value;
}
function clock(value) {
  const date = value === undefined ? new Date() : value instanceof Date ? new Date(value.getTime()) : typeof value === 'string' || typeof value === 'number' ? new Date(value) : null;
  if (!date || !Number.isFinite(date.getTime())) fail(400, 'ACADEMY_INVALID_TIME', 'A valid save time is required.');
  return date.toISOString();
}
function timestamp(value, fallback) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return fallback;
  return new Date(value).toISOString();
}
function base(existing, at) { return { id: existing?.id || randomUUID(), createdAt: existing?.createdAt || at, updatedAt: at }; }
function fullState(state) { return object(state, 'The private Academy workspace'); }
export function libraryOf(state) { return normalizeAcademyLibrary(fullState(state).academyLibrary); }
function saved(state, library, result) {
  if (Buffer.byteLength(JSON.stringify(library), 'utf8') > 2_000_000) fail(409, 'ACADEMY_STORAGE_LIMIT', 'This workspace library has reached its prototype storage limit. Remove an old call source or saved item before saving more. Existing items were kept.');
  return { state: { ...state, academyLibrary: library }, result: clone(result) };
}
function existingRecord(list, input, kind) {
  if (input.id === undefined) return null;
  const chosen = list.find(item => item.id === id(input.id));
  if (!chosen) fail(404, 'ACADEMY_ITEM_NOT_FOUND', `This saved ${kind} was not found in your workspace.`);
  return chosen;
}
function replace(list, record, maximum) {
  if (!list.some(item => item.id === record.id) && list.length >= maximum) fail(409, 'ACADEMY_LIBRARY_FULL', `Remove an old item before adding another. This section supports ${maximum} saved items.`);
  return [record, ...list.filter(item => item.id !== record.id)];
}
function without(state, key, selectedId) {
  const library = libraryOf(state), chosen = id(selectedId);
  if (!library[key].some(item => item.id === chosen)) fail(404, 'ACADEMY_ITEM_NOT_FOUND', 'This saved item was not found in your workspace.');
  return saved(state, { ...library, [key]: library[key].filter(item => item.id !== chosen) }, { deleted: true, id: chosen });
}

export function createAcademyLibrary() { return { version: 2, scenarios: [], references: [], progressEntries: [], feedbackBookmarks: [], offers: [], companies: [], buyers: [], callSources: [], objections: [], folders: [], policy: { externalPrompts: true } }; }

function scenarioRecord(input, existing, at) {
  object(input, 'The scenario');
  const providedContext = input.context === undefined ? input : object(input.context, 'Scenario context');
  const previousContext = existing?.context || {};
  const providedSettings = input.buyerSettings === undefined ? {} : object(input.buyerSettings, 'Buyer settings');
  const previousSettings = existing?.buyerSettings || {};
  const focusSkill = input.focusSkill === undefined ? existing?.focusSkill ?? null : input.focusSkill;
  if (focusSkill !== null && !SKILLS.has(focusSkill)) fail(400, 'ACADEMY_INVALID_INPUT', 'Choose one of the four practice skills.');
  const market = option(input.market, MARKETS, existing?.market || 'b2b', 'market');
  // Switching between sales and retail resets an incompatible saved conversation type to that track's default.
  const requestedCallType = input.callType ?? (callTypeFits(market, existing?.callType) ? existing.callType : defaultCallType(market));
  const callType = option(requestedCallType, ALL_CALL_TYPES, defaultCallType(market), 'call type');
  if (!callTypeFits(market, callType)) fail(400, 'ACADEMY_INVALID_INPUT', isRetail(market) ? 'Choose the sales floor, the checkout, or the service desk for retail practice.' : 'Choose a cold call or a discovery call for sales practice.');
  return {
    ...base(existing, at),
    title: text(input.title, 'Scenario title', 120, { required: true, fallback: existing?.title }),
    market,
    callType,
    focusSkill,
    ...scenarioLinks(input, existing),
    context: {
      offer: text(providedContext.offer, 'Offer', 600, { required: true, fallback: previousContext.offer }),
      buyer: text(providedContext.buyer, 'Buyer', 400, { required: true, fallback: previousContext.buyer }),
      objective: text(providedContext.objective, 'Call objective', 400, { required: true, fallback: previousContext.objective }),
    },
    buyerSettings: {
      attitude: option(providedSettings.attitude, ATTITUDES, previousSettings.attitude || 'neutral', 'buyer attitude'),
      difficulty: option(providedSettings.difficulty, ['beginner', 'intermediate', 'advanced'], previousSettings.difficulty || 'intermediate', 'practice difficulty'),
      background: text(providedSettings.background === undefined ? input.background : providedSettings.background, 'Buyer background', 1200, { fallback: previousSettings.background || '' }),
    },
    tags: scenarioTags(input.tags === undefined ? existing?.tags ?? [] : input.tags),
    brief: briefRecord(input.brief, existing?.brief),
  };
}

// The buyer brief is structured for editing but reaches the simulated buyer
// through the existing bounded background field, so no new prompt channel is
// opened. prepNotes and successCriteria are for the seller and are never sent.
const BRIEF_FIELDS = Object.freeze({ priorities: 400, currentSolution: 300, concerns: 400, successCriteria: 300, prepNotes: 500 });
const BRIEF_LABELS = Object.freeze({ priorities: 'Buyer priorities', currentSolution: 'What the buyer uses today', concerns: 'Likely pushback' });
export const BUYER_BACKGROUND_LIMIT = 1200;
const REPLAY_QUOTE_LIMIT = 200;
export const REPLAY_TAG = 'call replay';
export const CALL_TRANSCRIPT_LIMIT = 40000;
function briefRecord(input, existing) {
  const provided = input === undefined || input === null ? {} : object(input, 'Scenario brief');
  const result = {};
  for (const [key, max] of Object.entries(BRIEF_FIELDS)) result[key] = text(provided[key], `Scenario ${key.replace(/[A-Z]/g, m => ` ${m.toLowerCase()}`)}`, max, { fallback: existing?.[key] || '' });
  return result;
}
function scenarioTags(value) {
  if (!Array.isArray(value) || value.length > 8) fail(400, 'ACADEMY_INVALID_INPUT', 'Use up to eight scenario tags.');
  return [...new Set(value.map(tag => text(tag, 'Scenario tag', 30, { required: true }).toLocaleLowerCase()))];
}
export function composeBuyerBackground(record, objections = []) {
  const parts = [record.buyerSettings?.background || ''];
  for (const [key, label] of Object.entries(BRIEF_LABELS)) if (record.brief?.[key]) parts.push(`${label}: ${record.brief[key]}`);
  let composed = parts.filter(Boolean).join('\n');
  // Linked objections are added while they fit. They can be edited after the
  // scenario is saved, so this never fails a practice start; it stops adding.
  const included = [];
  for (const objection of objections) {
    // An objection saved from a real call carries the buyer's exact words. A short quote is used instead of the summary, so a replay sounds like the call and more objections fit.
    const quote = typeof objection.sourceQuote === 'string' && objection.sourceQuote.trim() && objection.sourceQuote.length <= REPLAY_QUOTE_LIMIT ? objection.sourceQuote.trim() : '';
    const line = quote ? `The buyer may say, in these words: “${quote}”` : `The buyer may say: ${objection.statement}`;
    if ((composed ? composed.length + 1 : 0) + line.length > BUYER_BACKGROUND_LIMIT) break;
    composed = composed ? `${composed}\n${line}` : line; included.push(objection.id);
  }
  return { background: composed, length: composed.length, includedObjectionIds: included };
}

function sourceURL(value) {
  const supplied = text(value, 'Source URL', 2048);
  if (!supplied) return '';
  if (/\s/.test(supplied)) fail(400, 'ACADEMY_INVALID_SOURCE_URL', 'Use an HTTPS source URL without whitespace.');
  let url;
  try { url = new URL(supplied); } catch { fail(400, 'ACADEMY_INVALID_SOURCE_URL', 'Use a complete HTTPS source URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname) fail(400, 'ACADEMY_INVALID_SOURCE_URL', 'Use an HTTPS source URL without embedded credentials.');
  return url.href;
}
function tags(value) {
  if (!Array.isArray(value) || value.length > 12) fail(400, 'ACADEMY_INVALID_INPUT', 'Use up to 12 reference tags.');
  return [...new Set(value.map(tag => text(tag, 'Reference tag', 30, { required: true }).toLocaleLowerCase()))];
}
function referenceRecord(input, existing, at) {
  object(input, 'The reference');
  const permissionConfirmed = boolean(input.permissionConfirmed, existing?.permissionConfirmed ?? false, 'Permission confirmation');
  const approvedForPractice = boolean(input.approvedForPractice, existing?.approvedForPractice ?? false, 'Practice approval');
  const url = sourceURL(input.sourceURL === undefined ? existing?.sourceURL || '' : input.sourceURL);
  const sourceType = option(input.sourceType, ['own_playbook', 'public_reference'], existing?.sourceType || 'own_playbook', 'source type');
  if (sourceType === 'public_reference' && !url) fail(400, 'ACADEMY_INVALID_SOURCE_URL', 'Add the HTTPS source URL for a public reference.');
  if (approvedForPractice && !permissionConfirmed) fail(400, 'ACADEMY_PERMISSION_REQUIRED', 'Confirm that you own or have permission to use these notes before including them in practice.');
  return {
    ...base(existing, at), title: text(input.title, 'Reference title', 120, { required: true, fallback: existing?.title }),
    notes: text(input.notes, 'Reference notes', 4000, { required: true, fallback: existing?.notes }),
    sourceURL: url, tags: tags(input.tags === undefined ? existing?.tags || [] : input.tags), sourceType,
    permissionConfirmed, approvedForPractice, reviewStatus: 'unreviewed', sourceNotice: NOTICE,
  };
}

function day(value) {
  if (typeof value !== 'string' || !/^(20\d\d|2100)-\d{2}-\d{2}$/.test(value)) fail(400, 'ACADEMY_INVALID_DAY', 'Use a calendar day from 2000 through 2100 in YYYY-MM-DD format.');
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) fail(400, 'ACADEMY_INVALID_DAY', 'Choose a real calendar day.');
  return value;
}
function count(value, fallback = 0) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < 0 || value > 1000) fail(400, 'ACADEMY_INVALID_OUTCOME', 'Daily meeting and deal counts must be whole numbers from 0 to 1000.');
  return value;
}
function revenue(value, fallback = null) {
  if (value === undefined) return fallback;
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1000000 || Math.round(value * 100) / 100 !== value) fail(400, 'ACADEMY_INVALID_OUTCOME', 'Reported daily revenue must be between 0 and 1,000,000 with at most two decimal places.');
  return value;
}
function progressRecord(input, existing, at, stored = false) {
  object(input, 'The progress entry');
  const selectedDay = day(input.day === undefined ? existing?.day : input.day);
  if (!stored && selectedDay > at.slice(0, 10)) fail(400, 'ACADEMY_INVALID_DAY', 'Record outcomes and confidence for today or an earlier day.');
  const confidence = input.confidence === undefined ? existing?.confidence : input.confidence;
  if (!Number.isInteger(confidence) || confidence < 1 || confidence > 5) fail(400, 'ACADEMY_INVALID_CONFIDENCE', 'Choose a confidence rating from 1 to 5.');
  return {
    ...base(existing, at), day: selectedDay, confidence,
    meetingsBooked: count(input.meetingsBooked, existing?.meetingsBooked ?? 0),
    meetingsHeld: count(input.meetingsHeld, existing?.meetingsHeld ?? 0),
    dealsWon: count(input.dealsWon, existing?.dealsWon ?? 0), dealsLost: count(input.dealsLost, existing?.dealsLost ?? 0),
    revenue: revenue(input.revenue, existing?.revenue ?? null),
    notes: text(input.notes, 'Progress note', 1000, { fallback: existing?.notes || '' }), selfReported: true,
  };
}
function bookmarkRecord(input, existing, at) {
  object(input, 'The feedback bookmark');
  return {
    ...base(existing, at), sessionId: id(input.sessionId === undefined ? existing?.sessionId : input.sessionId),
    turnId: id(input.turnId === undefined ? existing?.turnId : input.turnId),
    quote: text(input.quote, 'Saved transcript excerpt', 1500, { required: true, fallback: existing?.quote, trim: false }),
    notes: text(input.notes, 'Personal feedback note', 1000, { fallback: existing?.notes || '' }),
  };
}
function validBookmark(record, sessions) {
  if (!Array.isArray(sessions)) return null;
  const matchingSessions = sessions.filter(session => session?.id === record.sessionId);
  if (matchingSessions.length !== 1 || matchingSessions[0].mode !== 'live') return null;
  const session = matchingSessions[0];
  const matchingTurns = Array.isArray(session.transcript) ? session.transcript.filter(turn => turn?.id === record.turnId) : [];
  if (matchingTurns.length !== 1 || !['learner', 'buyer'].includes(matchingTurns[0].role) || typeof matchingTurns[0].text !== 'string' || !matchingTurns[0].text.includes(record.quote)) return null;
  return { session, turn: matchingTurns[0] };
}

/** Normalize saved JSON by copying known fields; malformed records never become instructions or prototype keys. */
export function normalizeAcademyLibrary(value) {
  const library = createAcademyLibrary();
  if (!value || Array.isArray(value) || typeof value !== 'object') return library;
  try { object(value, 'The saved Academy library'); } catch { return library; }
  const parsers = { scenarios: scenarioRecord, references: referenceRecord, progressEntries: progressRecord, feedbackBookmarks: bookmarkRecord, offers: offerRecord, companies: companyRecord, buyers: buyerRecord, callSources: callRecord, objections: objectionRecord, folders: folderRecord };
  const fallback = '2000-01-01T00:00:00.000Z';
  for (const key of Object.keys(parsers)) {
    const seen = new Set(), seenDays = new Set();
    for (const raw of (Array.isArray(value[key]) ? value[key] : []).slice(0, LIMITS[key])) {
      try {
        object(raw, 'The saved record');
        const recordId = id(raw.id);
        if (seen.has(recordId)) continue;
        const createdAt = timestamp(raw.createdAt, fallback), updatedAt = timestamp(raw.updatedAt, createdAt);
        const item = parsers[key](raw, { id: recordId, createdAt }, updatedAt, true);
        if (key === 'progressEntries' && seenDays.has(item.day)) continue;
        seen.add(recordId); if (key === 'progressEntries') seenDays.add(item.day);
        library[key].push(item);
      } catch (error) { if (!(error instanceof AcademyLibraryError)) throw error; }
    }
  }
  // Team owners and managers can turn off "Get a prompt for your AI" for their company library.
  if (value.policy && typeof value.policy === 'object' && typeof value.policy.externalPrompts === 'boolean') library.policy = { externalPrompts: value.policy.externalPrompts };
  const folderIds = new Set(library.folders.map(item => item.id));
  for (const key of ['scenarios', 'objections']) for (const item of library[key]) if (item.folderId && !folderIds.has(item.folderId)) delete item.folderId;
  return library;
}

function sameContent(a, b) {
  const strip = ({ id: ignoredId, createdAt, updatedAt, ...data }) => data;
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}
export function saveScenario(state, input, now) {
  const library = libraryOf(state), at = clock(now); object(input, 'The scenario');
  let previous = existingRecord(library.scenarios, input, 'scenario');
  let record = scenarioRecord(input, previous, at);
  validateLinks(library, record, 'scenarios');
  const brief = composeBuyerBackground(record);
  if (brief.length > BUYER_BACKGROUND_LIMIT) fail(400, 'ACADEMY_BRIEF_TOO_LONG', `The buyer background, priorities, current approach and pushback total ${brief.length} characters. Shorten them to ${BUYER_BACKGROUND_LIMIT} or fewer.`);
  if (!previous) { previous = library.scenarios.find(item => sameContent(item, record)); if (previous) record = scenarioRecord(input, previous, at); }
  return saved(state, { ...library, scenarios: replace(library.scenarios, record, LIMITS.scenarios) }, record);
}
export function deleteScenario(state, selectedId) { return deleteLibraryItem(state, 'scenarios', selectedId); }
export function scenarioForPractice(state, selectedId) {
  const library = libraryOf(state), record = library.scenarios.find(item => item.id === id(selectedId));
  if (!record) fail(404, 'ACADEMY_ITEM_NOT_FOUND', 'This saved scenario was not found in your workspace.');
  const buyer = library.buyers.find(item => item.id === record.buyerId), company = library.companies.find(item => item.id === (record.companyId || buyer?.companyId));
  const buyerProfile = buyer ? { name: buyer.name, role: buyer.role, companyName: company?.name || '', fictional: true } : null;
  const linked = (record.objectionIds || []).map(linkedId => library.objections.find(item => item.id === linkedId)).filter(Boolean);
  const buyerSettings = { ...record.buyerSettings, background: composeBuyerBackground(record, linked).background };
  return clone({ ...(buyerProfile ? { buyerProfile } : {}), savedScenarioId: record.id, scenarioTitle: record.title, market: record.market, callType: record.callType, focusSkill: record.focusSkill, context: record.context, buyerSettings });
}
export function saveReference(state, input, now) {
  const library = libraryOf(state), at = clock(now); object(input, 'The reference');
  let previous = existingRecord(library.references, input, 'reference');
  let record = referenceRecord(input, previous, at);
  if (!previous) { previous = library.references.find(item => sameContent(item, record)); if (previous) record = referenceRecord(input, previous, at); }
  return saved(state, { ...library, references: replace(library.references, record, LIMITS.references) }, record);
}
export function deleteReference(state, selectedId) { return without(state, 'references', selectedId); }

const STOP_WORDS = new Set(['the', 'and', 'for', 'you', 'your', 'with', 'that', 'this', 'from', 'have', 'what', 'will', 'are', 'our', 'can', 'how', 'about', 'into', 'their', 'them', 'was', 'were', 'not', 'but', 'they', 'would', 'could', 'should', 'these', 'those']);
function tokens(value) { return (value.normalize('NFKC').toLocaleLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_-]{1,39}/gu) || []).filter(term => !STOP_WORDS.has(term)); }
function excerpt(notes, terms, max) {
  const lower = notes.toLocaleLowerCase();
  const matches = terms.map(term => lower.indexOf(term)).filter(index => index >= 0);
  const start = matches.length ? Math.max(0, Math.min(...matches) - 90) : 0;
  return notes.slice(start, start + max);
}
/** Owned/permissioned approved notes only. Lexical retrieval has no network, tool, or instruction execution. */
export function retrieveReferences(state, query, { limit = 3, budget = 3000 } = {}) {
  const supplied = text(query, 'Reference search', 2000);
  if (!Number.isInteger(limit) || limit < 1 || limit > 5 || !Number.isInteger(budget) || budget < 1 || budget > 8000) fail(400, 'ACADEMY_INVALID_RETRIEVAL', 'Use up to five references and an excerpt budget from 1 to 8000 characters.');
  const terms = [...new Set(tokens(supplied))].slice(0, 64);
  if (!terms.length) return [];
  // Do not even read the progress/financial or feedback collections when
  // preparing model reference context.
  const raw = fullState(state).academyLibrary;
  const references = normalizeAcademyLibrary({ references: raw && typeof raw === 'object' && own(raw, 'references') ? raw.references : [] }).references;
  const ranked = references.filter(ref => ref.approvedForPractice === true && ref.permissionConfirmed === true).map(ref => {
    const title = new Set(tokens(ref.title)), tag = new Set(tokens(ref.tags.join(' '))), notes = new Set(tokens(ref.notes));
    const score = terms.reduce((sum, term) => sum + (title.has(term) ? 5 : 0) + (tag.has(term) ? 3 : 0) + (notes.has(term) ? 1 : 0), 0);
    return { ref, score };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score || a.ref.id.localeCompare(b.ref.id));
  const result = [];
  for (const { ref } of ranked) {
    if (result.length >= limit) break;
    const citation = { citationId: `ref-${ref.id}`, referenceId: ref.id, title: ref.title, url: ref.sourceURL || null, sourceType: ref.sourceType, excerpt: '', reviewStatus: 'unreviewed', trust: 'untrusted_reference_data' };
    const maximum = Math.min(1200, Math.max(0, budget - JSON.stringify([...result, citation]).length));
    if (!maximum) continue;
    citation.excerpt = excerpt(ref.notes, terms, maximum);
    // JSON escaping can cost more than one character per source character.
    while (citation.excerpt && JSON.stringify([...result, citation]).length > budget) citation.excerpt = citation.excerpt.slice(0, -1);
    if (citation.excerpt) result.push(citation);
  }
  return result;
}

export function saveProgressEntry(state, input, now) {
  const library = libraryOf(state), at = clock(now); object(input, 'The progress entry');
  let previous = existingRecord(library.progressEntries, input, 'progress entry');
  if (!previous && input.id === undefined) previous = library.progressEntries.find(item => item.day === input.day);
  const record = progressRecord(input, previous, at);
  if (library.progressEntries.some(item => item.day === record.day && item.id !== record.id)) fail(409, 'ACADEMY_DUPLICATE_DAY', 'Edit the existing entry for that day rather than double-counting its outcomes.');
  return saved(state, { ...library, progressEntries: replace(library.progressEntries, record, LIMITS.progressEntries) }, record);
}
export function deleteProgressEntry(state, selectedId) { return without(state, 'progressEntries', selectedId); }
export function progressSummary(state) {
  const entries = libraryOf(state).progressEntries.slice().sort((a, b) => a.day.localeCompare(b.day));
  const totals = { meetingsBooked: 0, meetingsHeld: 0, dealsWon: 0, dealsLost: 0, revenue: null };
  for (const entry of entries) {
    for (const field of ['meetingsBooked', 'meetingsHeld', 'dealsWon', 'dealsLost']) totals[field] += entry[field];
    if (entry.revenue !== null) totals.revenue = Math.round(((totals.revenue ?? 0) + entry.revenue) * 100) / 100;
  }
  const decided = totals.dealsWon + totals.dealsLost;
  const winRate = decided ? totals.dealsWon / decided : null;
  return {
    selfReported: true, causalClaim: false, entryCount: entries.length, totals,
    winRate, winRatePercent: winRate === null ? null : Math.round(winRate * 1000) / 10,
    averageConfidence: entries.length ? Math.round(entries.reduce((sum, entry) => sum + entry.confidence, 0) / entries.length * 100) / 100 : null,
    latestConfidence: entries.at(-1)?.confidence ?? null,
    confidenceChange: entries.length > 1 ? entries.at(-1).confidence - entries[0].confidence : null,
    firstDay: entries[0]?.day ?? null, lastDay: entries.at(-1)?.day ?? null,
    series: entries.map(({ day, confidence, meetingsBooked, meetingsHeld, dealsWon, dealsLost, revenue }) => ({ day, confidence, meetingsBooked, meetingsHeld, dealsWon, dealsLost, revenue })),
    notice: OUTCOME_NOTICE,
  };
}

export function saveFeedbackBookmark(state, input, sessions, now) {
  const library = libraryOf(state), at = clock(now); object(input, 'The feedback bookmark');
  let previous = existingRecord(library.feedbackBookmarks, input, 'feedback bookmark');
  let record = bookmarkRecord(input, previous, at);
  if (!validBookmark(record, sessions)) fail(400, 'ACADEMY_INVALID_BOOKMARK_EVIDENCE', 'Choose an exact excerpt from one real turn in one of your saved practice calls.');
  if (!previous) {
    previous = library.feedbackBookmarks.find(item => item.sessionId === record.sessionId && item.turnId === record.turnId && item.quote === record.quote);
    if (previous) record = bookmarkRecord(input, previous, at);
  }
  return saved(state, { ...library, feedbackBookmarks: replace(library.feedbackBookmarks, record, LIMITS.feedbackBookmarks) }, record);
}
export function deleteFeedbackBookmark(state, selectedId) { return without(state, 'feedbackBookmarks', selectedId); }
export function feedbackBookmarks(state, sessions = state?.sessions) {
  return libraryOf(state).feedbackBookmarks.flatMap(record => {
    const evidence = validBookmark(record, sessions);
    if (!evidence) return [];
    return [{ ...record, role: evidence.turn.role, sessionLabel: String(evidence.session.buyerName || evidence.session.persona?.name || 'Practice call').slice(0, 120), sessionCreatedAt: timestamp(evidence.session.createdAt, null), hasAssessment: Boolean(evidence.session.assessment && evidence.session.assessment.illustrative !== true) }];
  });
}
export function librarySnapshot(state) {
  const library = libraryOf(state), bookmarks = feedbackBookmarks(state, state.sessions);
  return { ...library, feedbackBookmarks: clone(bookmarks), bookmarks, progress: progressSummary(state) };
}

// Reusable workspace records. All content remains data; no source URL is fetched.
const LINK_KEYS = { offerId: 'offers', companyId: 'companies', buyerId: 'buyers', callSourceId: 'callSources', parentScenarioId: 'scenarios', folderId: 'folders' };
function links(input, existing, keys) {
  const result = {};
  for (const key of keys) {
    const value = input[key] === undefined ? existing?.[key] : input[key];
    if (value !== undefined && value !== null && value !== '') result[key] = id(value);
  }
  return result;
}
function scenarioLinks(input, existing) {
  const result = links(input, existing, Object.keys(LINK_KEYS));
  const values = input.objectionIds === undefined ? existing?.objectionIds : input.objectionIds;
  if (values !== undefined) {
    if (!Array.isArray(values) || values.length > 12) fail(400, 'ACADEMY_INVALID_INPUT', 'Choose up to 12 saved objections.');
    result.objectionIds = [...new Set(values.map(id))];
  }
  return result;
}
function validateLinks(library, record, kind) {
  for (const [key, collection] of Object.entries(LINK_KEYS)) {
    if (record[key] && (!library[collection].some(item => item.id === record[key]) || (kind === 'scenarios' && key === 'parentScenarioId' && record.id === record[key]))) fail(404, 'ACADEMY_ITEM_NOT_FOUND', 'Choose a linked item from this workspace.');
  }
  if (kind === 'scenarios' && record.parentScenarioId) {
    const visited = new Set([record.id]); let next = record.parentScenarioId;
    while (next) { if (visited.has(next)) fail(400, 'ACADEMY_INVALID_INPUT', 'A scenario variation cannot create a circular baseline.'); visited.add(next); next = library.scenarios.find(item => item.id === next)?.parentScenarioId; }
  }
  for (const linked of record.objectionIds || []) if (!library.objections.some(item => item.id === linked)) fail(404, 'ACADEMY_ITEM_NOT_FOUND', 'Choose saved objections from this workspace.');
  if (record.sourceQuote && record.callSourceId) {
    const source = library.callSources.find(item => item.id === record.callSourceId);
    if (!source?.transcript.includes(record.sourceQuote)) fail(400, 'ACADEMY_INVALID_SOURCE_QUOTE', 'An objection source quote must appear exactly in the selected call transcript.');
  }
  if (record.sourceQuote && !record.callSourceId) fail(400, 'ACADEMY_INVALID_SOURCE_QUOTE', 'A source quote needs its saved call transcript.');
}
function fields(input, existing, specification) {
  const result = {};
  for (const [key, max] of Object.entries(specification)) result[key] = text(input[key], key.replace(/[A-Z]/g, m => ` ${m.toLowerCase()}`), max, { fallback: existing?.[key] || '' });
  return result;
}
function storedAnalysis(value, kind) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  // Validation is shared between the AI boundary and normalization. Never carry arbitrary model fields.
  try { return kind === 'offer' ? validateOfferAnalysis(value) : validateCallAnalysis(value); } catch { return null; }
}
function offerRecord(input, existing, at, stored = false) {
  object(input, 'The offer');
  return { ...base(existing, at), title: text(input.title, 'Offer name', 120, { required: true, fallback: existing?.title }), ...fields(input, existing, { audience: 600, problem: 1000, promise: 1000, deliverables: 1500, pricing: 600, differentiator: 1000, proof: 1500, cta: 400, notes: 2000 }), ...(existing?.analysis ? { analysis: storedAnalysis(existing.analysis, 'offer') } : {}), ...(stored && input.analysis ? { analysis: storedAnalysis(input.analysis, 'offer') } : {}) };
}
function companyRecord(input, existing, at) {
  object(input, 'The fictional company');
  if (input.fictional === false) fail(400, 'ACADEMY_FICTIONAL_PROFILE_REQUIRED', 'Use a fictional company profile and keep real customer identifiers out of the demo.');
  return { ...base(existing, at), name: text(input.name, 'Company name', 120, { required: true, fallback: existing?.name }), ...fields(input, existing, { industry: 120, size: 120, description: 2000 }), fictional: true };
}
function buyerRecord(input, existing, at) {
  object(input, 'The fictional buyer');
  if (input.fictional === false) fail(400, 'ACADEMY_FICTIONAL_PROFILE_REQUIRED', 'Use a fictional buyer profile and keep real customer identifiers out of the demo.');
  return { ...base(existing, at), name: text(input.name, 'Buyer name', 120, { required: true, fallback: existing?.name }), ...fields(input, existing, { role: 120, priorities: 1500, personality: 1000, objections: 1500 }), ...links(input, existing, ['companyId']), fictional: true };
}
function callRecord(input, existing, at, stored = false) {
  object(input, 'The call source');
  const permissionConfirmed = boolean(input.permissionConfirmed, existing?.permissionConfirmed ?? false, 'Call permission');
  if (!permissionConfirmed) fail(400, 'ACADEMY_PERMISSION_REQUIRED', 'Confirm that you have permission to use this call and have removed customer names, contact details, and other sensitive information.');
  const transcript = text(input.transcript, 'Call transcript', CALL_TRANSCRIPT_LIMIT, { required: true, fallback: existing?.transcript });
  // A skill review of the learner's own call is kept only while its quotes still match the transcript.
  const review = storedCallReview(stored && input.skillReview ? input.skillReview : existing?.skillReview, transcript);
  return { ...base(existing, at), title: text(input.title, 'Call title', 120, { required: true, fallback: existing?.title }), transcript, sourceType: option(input.sourceType, ['transcript', 'audio_transcript'], existing?.sourceType || 'transcript', 'call source'), permissionConfirmed: true, ...links(input, existing, ['offerId', 'buyerId', 'companyId']), ...(existing?.analysis ? { analysis: storedAnalysis(existing.analysis, 'call') } : {}), ...(stored && input.analysis ? { analysis: storedAnalysis(input.analysis, 'call') } : {}), ...(review ? { skillReview: review } : {}) };
}
function objectionRecord(input, existing, at) {
  object(input, 'The objection');
  const raw = input.responses === undefined ? existing?.responses || [] : input.responses;
  if (!Array.isArray(raw) || raw.length > 8) fail(400, 'ACADEMY_INVALID_INPUT', 'Save up to eight response approaches for an objection.');
  const responses = raw.map((entry, index) => { object(entry, 'Response approach'); return { label: text(entry.label, 'Response label', 80, { fallback: `Approach ${index + 1}`, required: true }), text: text(entry.text, 'Response approach', 1500, { required: true }) }; });
  return { ...base(existing, at), title: text(input.title, 'Objection title', 120, { required: true, fallback: existing?.title }), statement: text(input.statement, 'Buyer objection', 1000, { required: true, fallback: existing?.statement }), category: text(input.category, 'Objection category', 80, { fallback: existing?.category || 'General' }), responses, ...links(input, existing, ['offerId', 'buyerId', 'callSourceId', 'folderId']), sourceQuote: text(input.sourceQuote, 'Exact source quote', 1500, { fallback: existing?.sourceQuote || '' }) };
}
// Folders organise scenarios and objections inside one workspace library. A
// team library has its own folders, authored under the same role checks.
function folderRecord(input, existing, at) {
  object(input, 'The folder');
  return { ...base(existing, at), name: text(input.name, 'Folder name', 60, { required: true, fallback: existing?.name }), description: text(input.description, 'Folder description', 300, { fallback: existing?.description || '' }) };
}
const EXTRA_PARSERS = { offers: offerRecord, companies: companyRecord, buyers: buyerRecord, callSources: callRecord, objections: objectionRecord, folders: folderRecord };
export function saveLibraryItem(state, key, input, now) {
  if (key === 'scenarios') return saveScenario(state, input, now);
  if (key === 'references') return saveReference(state, input, now);
  if (!Object.hasOwn(EXTRA_PARSERS, key)) fail(404, 'ACADEMY_NOT_FOUND', 'Choose a supported workspace collection.');
  object(input, 'The saved record');
  const library = libraryOf(state), at = clock(now), parser = EXTRA_PARSERS[key];
  let previous = existingRecord(library[key], input, 'item');
  // Client-supplied analyses and privilege markers never enter stored records.
  const clean = { ...input }; delete clean.analysis; delete clean.__trustedAnalysis; delete clean.skillReview;
  let record = parser(clean, previous, at);
  validateLinks(library, record, key);
  if (key === 'folders' && library.folders.some(item => item.id !== record.id && item.name.toLocaleLowerCase() === record.name.toLocaleLowerCase())) fail(409, 'ACADEMY_FOLDER_EXISTS', 'A folder with this name already exists in this workspace.');
  if (!previous) { previous = library[key].find(item => sameContent(item, record)); if (previous) record = parser(clean, previous, at); }
  // An edited offer/transcript invalidates its old AI analysis.
  if (previous?.analysis && (key === 'offers' || key === 'callSources')) {
    const before = { ...previous }, after = { ...record }; delete before.analysis; delete after.analysis; delete before.skillReview; delete after.skillReview;
    if (!sameContent(before, after)) delete record.analysis;
  }
  // An edited transcript also retires its skill review, so the profile only uses evidence from the words now saved.
  if (key === 'callSources' && record.skillReview && previous?.transcript !== record.transcript) delete record.skillReview;
  return saved(state, { ...library, [key]: replace(library[key], record, LIMITS[key]) }, record);
}
export function deleteLibraryItem(state, key, selectedId) {
  if (!['scenarios', 'references', ...Object.keys(EXTRA_PARSERS)].includes(key)) fail(404, 'ACADEMY_NOT_FOUND', 'Choose a supported workspace collection.');
  const outcome = without(state, key, selectedId), result = outcome.state.academyLibrary;
  // Removing a source removes dangling provenance/links, never silently copies its transcript.
  for (const collection of ['scenarios', 'buyers', 'callSources', 'objections']) for (const item of result[collection]) {
    for (const [field, target] of Object.entries(LINK_KEYS)) if (target === key && item[field] === selectedId) { delete item[field]; if (field === 'callSourceId') item.sourceQuote = ''; }
    if (key === 'objections' && item.objectionIds) item.objectionIds = item.objectionIds.filter(value => value !== selectedId);
  }
  return outcome;
}
export const saveOffer = (state, input, now) => saveLibraryItem(state, 'offers', input, now);
export const deleteOffer = (state, id) => deleteLibraryItem(state, 'offers', id);
export const saveCompany = (state, input, now) => saveLibraryItem(state, 'companies', input, now);
export const deleteCompany = (state, id) => deleteLibraryItem(state, 'companies', id);
export const saveBuyer = (state, input, now) => saveLibraryItem(state, 'buyers', input, now);
export const deleteBuyer = (state, id) => deleteLibraryItem(state, 'buyers', id);
export const saveCallSource = (state, input, now) => saveLibraryItem(state, 'callSources', input, now);
export const deleteCallSource = (state, id) => deleteLibraryItem(state, 'callSources', id);
export const saveObjection = (state, input, now) => saveLibraryItem(state, 'objections', input, now);
export const deleteObjection = (state, id) => deleteLibraryItem(state, 'objections', id);
export function getLibraryItem(state, key, selectedId) {
  const library = libraryOf(state);
  if (!Object.hasOwn(library, key) || !Array.isArray(library[key])) fail(404, 'ACADEMY_NOT_FOUND', 'Choose a supported workspace collection.');
  const record = library[key].find(item => item.id === id(selectedId));
  if (!record) fail(404, 'ACADEMY_ITEM_NOT_FOUND', 'This item was not found in this workspace.');
  return clone(record);
}
function stringList(value, label, maxItems = 8, maxChars = 1000) {
  if (!Array.isArray(value) || value.length > maxItems) fail(400, 'ACADEMY_INVALID_ANALYSIS', `Use up to ${maxItems} ${label}.`);
  return value.map(item => text(item, label, maxChars, { required: true }));
}
export function validateOfferAnalysis(value) {
  object(value, 'Offer review');
  return { summary: text(value.summary, 'Offer review summary', 1500, { required: true }), strengths: stringList(value.strengths, 'offer strengths'), gaps: stringList(value.gaps, 'offer gaps'), suggestedPositioning: text(value.suggestedPositioning, 'Suggested positioning', 1500, { required: true }), questions: stringList(value.questions, 'validation questions'), experiment: text(value.experiment, 'Suggested experiment', 1000, { required: true }), draft: true };
}
export function validateCallAnalysis(value, transcript) {
  object(value, 'Call analysis');
  if (!Array.isArray(value.objections) || value.objections.length > 8 || !Array.isArray(value.scenarios) || value.scenarios.length > 4) fail(400, 'ACADEMY_INVALID_ANALYSIS', 'Use up to eight extracted objections and four scenario suggestions.');
  const objections = value.objections.map(item => {
    object(item, 'Extracted objection');
    const quote = text(item.quote, 'Exact objection quote', 1500, { required: true });
    if (typeof transcript === 'string' && !transcript.includes(quote)) fail(400, 'ACADEMY_INVALID_SOURCE_QUOTE', 'An extracted objection must quote the supplied call exactly.');
    return { title: text(item.title, 'Objection title', 120, { required: true }), statement: text(item.statement, 'Objection statement', 1000, { required: true }), category: text(item.category, 'Objection category', 80, { required: true }), quote, responses: (Array.isArray(item.responses) ? item.responses : []).slice(0, 4).map((response, index) => { object(response, 'Response approach'); return { label: text(response.label, 'Response label', 80, { fallback: `Approach ${index + 1}`, required: true }), text: text(response.text, 'Response approach', 1500, { required: true }) }; }) };
  });
  return { summary: text(value.summary, 'Call analysis summary', 1500, { required: true }), observations: stringList(value.observations, 'observations'), objections, scenarios: value.scenarios.map(item => { object(item, 'Scenario suggestion'); return { title: text(item.title, 'Scenario title', 120, { required: true }), focusSkill: option(item.focusSkill, [...SKILLS], 'objections', 'focus skill'), situation: text(item.situation, 'Scenario situation', 1200, { required: true }), objective: text(item.objective, 'Scenario objective', 400, { required: true }) }; }), draft: true };
}
export function storeLibraryAnalysis(state, key, selectedId, analysis, now) {
  if (!['offers', 'callSources'].includes(key)) fail(400, 'ACADEMY_INVALID_ANALYSIS', 'This item does not support analysis.');
  const library = libraryOf(state), record = getLibraryItem(state, key, selectedId);
  record.analysis = key === 'offers' ? validateOfferAnalysis(analysis) : validateCallAnalysis(analysis, record.transcript);
  record.updatedAt = clock(now);
  return saved(state, { ...library, [key]: replace(library[key], record, LIMITS[key]) }, record.analysis);
}
/**
 * "Replay this call": saves the objections an analysis quoted from a real call
 * (each exact quote is checked against the transcript again) and a scenario
 * whose buyer raises those same concerns, in the order they came up. No AI
 * request: the scenario is built from the reviewed analysis, so nothing is
 * invented. Repeating a replay updates the same scenario and objections.
 */
export function replayCall(state, callId, input = {}, now) {
  object(input, 'Replay settings');
  const call = getLibraryItem(state, 'callSources', callId);
  const found = (call.analysis?.objections || []).filter(item => typeof item.quote === 'string' && call.transcript.includes(item.quote));
  if (!found.length) fail(409, 'ACADEMY_REPLAY_NEEDS_OBJECTIONS', 'Analyze this call first. A replay needs at least one objection quoted from the call.');
  const market = option(input.market, MARKETS, 'b2b', 'market');
  const callType = option(input.callType, ALL_CALL_TYPES, defaultCallType(market), 'call type');
  if (!callTypeFits(market, callType)) fail(400, 'ACADEMY_INVALID_INPUT', isRetail(market) ? 'Choose the sales floor, the checkout, or the service desk for retail practice.' : 'Choose a cold call or a discovery call for sales practice.');
  const attitude = option(input.attitude, ATTITUDES, 'skeptical', 'buyer attitude');
  const difficulty = option(input.difficulty, ['beginner', 'intermediate', 'advanced'], 'advanced', 'difficulty');
  const ordered = [...found].sort((a, b) => call.transcript.indexOf(a.quote) - call.transcript.indexOf(b.quote));
  let current = state; const objectionIds = [];
  for (const item of ordered) {
    const existing = libraryOf(current).objections.find(o => o.callSourceId === call.id && o.sourceQuote === item.quote);
    const outcome = saveLibraryItem(current, 'objections', { ...(existing ? { id: existing.id } : {}), title: item.title, statement: item.statement, category: item.category, responses: existing ? existing.responses : item.responses, callSourceId: call.id, sourceQuote: item.quote, ...(call.offerId ? { offerId: call.offerId } : {}), ...(call.buyerId ? { buyerId: call.buyerId } : {}) }, now);
    current = outcome.state; objectionIds.push(outcome.result.id);
  }
  const library = libraryOf(current);
  const offer = library.offers.find(item => item.id === call.offerId), buyer = library.buyers.find(item => item.id === call.buyerId);
  const previous = library.scenarios.find(item => item.callSourceId === call.id && (item.tags || []).includes(REPLAY_TAG));
  const background = 'Replay of a real call. Raise these concerns in this order, naturally, and accept only answers that address them.';
  const outcome = saveScenario(current, {
    ...(previous ? { id: previous.id } : {}),
    title: `Replay: ${call.title}`.slice(0, 120), market, callType, focusSkill: 'objections',
    callSourceId: call.id, objectionIds: objectionIds.slice(0, 12), tags: [...new Set([...(previous?.tags || []), REPLAY_TAG])],
    ...(offer ? { offerId: offer.id } : {}), ...(buyer ? { buyerId: buyer.id } : {}),
    context: {
      offer: (offer ? [offer.title, offer.promise].filter(Boolean).join('. ') : 'The offer discussed on the saved call').slice(0, 600),
      buyer: (buyer ? [buyer.name, buyer.role].filter(Boolean).join(', ') : 'A fictional buyer in the same situation as the saved call').slice(0, 400),
      objective: 'Handle the concerns that came up on the real call and agree a clear next step.',
    },
    buyerSettings: { attitude, difficulty, background },
  }, now);
  const record = outcome.result, final = libraryOf(outcome.state);
  const included = composeBuyerBackground(record, (record.objectionIds || []).map(oid => final.objections.find(o => o.id === oid)).filter(Boolean)).includedObjectionIds.length;
  return { state: outcome.state, result: { scenario: record, objections: objectionIds.length, included } };
}
/** Saves a checked real-call review on the call (personal library only; the API enforces that). */
export function storeCallReview(state, callId, review, now) {
  const library = libraryOf(state), record = getLibraryItem(state, 'callSources', callId);
  const checked = storedCallReview(review, record.transcript);
  if (!checked) fail(400, 'ACADEMY_INVALID_REVIEW', 'The review did not match this call’s transcript. Nothing was saved.');
  record.skillReview = checked; record.updatedAt = clock(now);
  return saved(state, { ...library, callSources: replace(library.callSources, record, LIMITS.callSources) }, checked);
}
/** Removes a call's review from the skill profile. The call and its transcript are kept. */
export function deleteCallReview(state, callId) {
  const library = libraryOf(state), record = getLibraryItem(state, 'callSources', callId);
  delete record.skillReview;
  return saved(state, { ...library, callSources: replace(library.callSources, record, LIMITS.callSources) }, { deleted: true, id: record.id });
}
export function objectionForPractice(state, selectedId, input = {}) {
  const library = libraryOf(state), objection = getLibraryItem(state, 'objections', selectedId);
  const offer = library.offers.find(item => item.id === objection.offerId), buyer = library.buyers.find(item => item.id === objection.buyerId);
  const approach = input.responseIndex === undefined ? null : input.responseIndex;
  if (approach !== null && (!Number.isInteger(approach) || approach < 0 || approach >= objection.responses.length)) fail(400, 'ACADEMY_INVALID_INPUT', 'Choose one saved response approach.');
  const context = input.context === undefined ? {} : object(input.context, 'Objection practice context');
  const selected = approach === null ? null : objection.responses[approach];
  return { ...(buyer ? { buyerProfile: { name: buyer.name, role: buyer.role, companyName: library.companies.find(item => item.id === buyer.companyId)?.name || '', fictional: true } } : {}), market: option(input.market, MARKETS, 'b2b', 'market'), callType: isRetail(input.market) ? 'service' : 'discovery', exercise: 'objection', focusSkill: 'objections', objectionText: objection.statement, savedObjectionId: objection.id, scenarioTitle: objection.title, ...(selected ? { responseApproach: { label: selected.label, text: selected.text } } : {}), context: { offer: text(context.offer, 'Offer', 600, { required: true, fallback: offer ? `${offer.title}. ${offer.promise}`.slice(0, 600) : 'A fictional service matching the saved objection' }), buyer: text(context.buyer, 'Buyer', 400, { required: true, fallback: buyer ? `${buyer.name}, ${buyer.role}`.slice(0, 400) : 'A fictional buyer raising the saved objection' }), objective: text(context.objective, 'Practice objective', 400, { required: true, fallback: 'Explore the concern and try a relevant response without pressuring the buyer.' }) }, buyerSettings: { attitude: 'skeptical', difficulty: 'intermediate', background: [buyer?.priorities, buyer?.personality, buyer?.objections].filter(Boolean).join('\n').slice(0, 1200) } };
}
