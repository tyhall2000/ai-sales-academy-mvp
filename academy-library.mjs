import { randomUUID } from 'node:crypto';

export class AcademyLibraryError extends Error {
  constructor(status, code, message) { super(message); this.name = 'AcademyLibraryError'; this.status = status; this.code = code; }
}

const LIMITS = Object.freeze({ scenarios: 100, references: 100, progressEntries: 200, feedbackBookmarks: 200 });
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
function libraryOf(state) { return normalizeAcademyLibrary(fullState(state).academyLibrary); }
function saved(state, library, result) { return { state: { ...state, academyLibrary: library }, result: clone(result) }; }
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

export function createAcademyLibrary() { return { version: 1, scenarios: [], references: [], progressEntries: [], feedbackBookmarks: [] }; }

function scenarioRecord(input, existing, at) {
  object(input, 'The scenario');
  const providedContext = input.context === undefined ? input : object(input.context, 'Scenario context');
  const previousContext = existing?.context || {};
  const providedSettings = input.buyerSettings === undefined ? {} : object(input.buyerSettings, 'Buyer settings');
  const previousSettings = existing?.buyerSettings || {};
  const focusSkill = input.focusSkill === undefined ? existing?.focusSkill ?? null : input.focusSkill;
  if (focusSkill !== null && !SKILLS.has(focusSkill)) fail(400, 'ACADEMY_INVALID_INPUT', 'Choose one of the four practice skills.');
  return {
    ...base(existing, at),
    title: text(input.title, 'Scenario title', 120, { required: true, fallback: existing?.title }),
    market: option(input.market, ['b2b', 'b2c'], existing?.market || 'b2b', 'market'),
    callType: option(input.callType, ['cold', 'discovery'], existing?.callType || 'cold', 'call type'),
    focusSkill,
    context: {
      offer: text(providedContext.offer, 'Offer', 600, { required: true, fallback: previousContext.offer }),
      buyer: text(providedContext.buyer, 'Buyer', 400, { required: true, fallback: previousContext.buyer }),
      objective: text(providedContext.objective, 'Call objective', 400, { required: true, fallback: previousContext.objective }),
    },
    buyerSettings: {
      attitude: option(providedSettings.attitude, ['friendly', 'neutral', 'skeptical'], previousSettings.attitude || 'neutral', 'buyer attitude'),
      difficulty: option(providedSettings.difficulty, ['beginner', 'intermediate', 'advanced'], previousSettings.difficulty || 'intermediate', 'practice difficulty'),
      background: text(providedSettings.background === undefined ? input.background : providedSettings.background, 'Buyer background', 1200, { fallback: previousSettings.background || '' }),
    },
  };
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
  const parsers = { scenarios: scenarioRecord, references: referenceRecord, progressEntries: progressRecord, feedbackBookmarks: bookmarkRecord };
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
  if (!previous) { previous = library.scenarios.find(item => sameContent(item, record)); if (previous) record = scenarioRecord(input, previous, at); }
  return saved(state, { ...library, scenarios: replace(library.scenarios, record, LIMITS.scenarios) }, record);
}
export function deleteScenario(state, selectedId) { return without(state, 'scenarios', selectedId); }
export function scenarioForPractice(state, selectedId) {
  const record = libraryOf(state).scenarios.find(item => item.id === id(selectedId));
  if (!record) fail(404, 'ACADEMY_ITEM_NOT_FOUND', 'This saved scenario was not found in your workspace.');
  return clone({ savedScenarioId: record.id, market: record.market, callType: record.callType, focusSkill: record.focusSkill, context: record.context, buyerSettings: record.buyerSettings });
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
