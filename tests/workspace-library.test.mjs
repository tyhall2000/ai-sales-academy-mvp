import test from 'node:test';
import assert from 'node:assert/strict';
import * as library from '../academy-library.mjs';

const NOW = '2026-11-03T12:00:00Z', LATER = '2026-11-03T13:00:00Z';
const empty = () => ({ profile: { preserved: true }, sessions: [], academyLibrary: library.createAcademyLibrary() });
const offer = { title: 'Fictional follow-up service', audience: 'Independent repair companies', problem: 'Missed inquiry follow-ups', promise: 'A documented follow-up process', deliverables: 'Templates and reminders', proof: 'No results measured yet', pricing: 'Not yet set', cta: 'Review the current workflow' };
const scenario = { title: 'A fictional price discussion', market: 'b2b', callType: 'discovery', focusSkill: 'objections', context: { offer: offer.title, buyer: 'A fictional operations manager', objective: 'Understand the concern' }, buyerSettings: { attitude: 'skeptical', difficulty: 'intermediate', background: 'Comparing existing alternatives' } };
const error = (fn, status = 400) => assert.throws(fn, e => e instanceof library.AcademyLibraryError && e.status === status);
const offerReview = { summary: 'Clarify the follow-up workflow.', strengths: ['Concrete deliverable'], gaps: ['No validated buyer evidence'], suggestedPositioning: 'A documented follow-up process for repair companies.', questions: ['How often are inquiries missed?'], experiment: 'Interview three willing fictional-roleplay participants.' };
const callReview = { summary: 'The buyer compared the price.', observations: ['The buyer named an alternative.'], objections: [{ title: 'Price comparison', statement: 'The alternative costs less.', category: 'Price', quote: 'That is too expensive.', responses: [{ label: 'Clarify comparison', text: 'What are you comparing it with?' }] }], scenarios: [{ title: 'A price comparison', focusSkill: 'objections', situation: 'A fictional buyer has another quote.', objective: 'Understand the comparison.' }] };

test('offers, fictional companies and buyers persist as detached reusable records without granting authority', () => {
  const before = empty(), initial = structuredClone(before);
  const savedOffer = library.saveOffer(before, { ...offer, analysis: offerReview, __trustedAnalysis: true, plan: 'owner' }, NOW);
  assert.deepEqual(before, initial); assert.equal(savedOffer.result.analysis, undefined); assert.equal(savedOffer.result.plan, undefined);
  const company = library.saveCompany(savedOffer.state, { name: 'Orchid Repair Co.', industry: 'Fictional home services', size: 'Eight people', description: 'A fictional practice company.' }, NOW);
  const buyer = library.saveBuyer(company.state, { name: 'Morgan Reed', role: 'Operations manager', companyId: company.result.id, priorities: 'Avoid missed inquiries', personality: 'Time constrained', objections: 'Budget and alternatives' }, NOW);
  assert.equal(buyer.result.fictional, true); assert.equal(company.result.fictional, true);
  const roundTrip = library.normalizeAcademyLibrary(JSON.parse(JSON.stringify(buyer.state.academyLibrary)));
  assert.equal(roundTrip.offers[0].title, offer.title); assert.equal(roundTrip.buyers[0].companyId, company.result.id);
  buyer.result.name = 'Mutated result'; assert.equal(buyer.state.academyLibrary.buyers[0].name, 'Morgan Reed');
  error(() => library.saveCompany(empty(), { name: 'Real company', fictional: false }, NOW));
  error(() => library.saveBuyer(empty(), { name: 'Real person', fictional: false }, NOW));
  error(() => library.saveBuyer(empty(), { name: 'Fictional', companyId: company.result.id }, NOW), 404);
});

test('saved scenario links stay within one workspace, retain fictional buyer identity, and unlink deleted records', () => {
  const savedOffer = library.saveOffer(empty(), offer, NOW);
  const company = library.saveCompany(savedOffer.state, { name: 'Orchid Repair Co.' }, NOW);
  const buyer = library.saveBuyer(company.state, { name: 'Morgan Reed', role: 'Operations manager', companyId: company.result.id }, NOW);
  const baseline = library.saveScenario(buyer.state, { ...scenario, offerId: savedOffer.result.id, buyerId: buyer.result.id, companyId: company.result.id }, NOW);
  const child = library.saveScenario(baseline.state, { ...scenario, title: 'A harder variation', parentScenarioId: baseline.result.id, buyerId: buyer.result.id }, LATER);
  assert.deepEqual(library.scenarioForPractice(child.state, child.result.id).buyerProfile, { name: 'Morgan Reed', role: 'Operations manager', companyName: 'Orchid Repair Co.', fictional: true });
  error(() => library.saveScenario(empty(), { ...scenario, offerId: savedOffer.result.id }, NOW), 404);
  error(() => library.saveScenario(child.state, { id: child.result.id, parentScenarioId: child.result.id }, NOW), 404);
  const unlinked = library.deleteLibraryItem(child.state, 'companies', company.result.id);
  assert.equal(unlinked.state.academyLibrary.buyers[0].companyId, undefined);
  assert.equal(unlinked.state.academyLibrary.scenarios.find(item => item.id === baseline.result.id).companyId, undefined);
  const noParent = library.deleteLibraryItem(unlinked.state, 'scenarios', baseline.result.id);
  assert.equal(noParent.state.academyLibrary.scenarios[0].parentScenarioId, undefined);
});

test('call sources require deliberate permission, reject large transcripts and never fabricate source quote provenance', () => {
  error(() => library.saveCallSource(empty(), { title: 'Call', transcript: 'Buyer: That is too expensive.' }, NOW));
  error(() => library.saveCallSource(empty(), { title: 'Call', transcript: 'x'.repeat(library.CALL_TRANSCRIPT_LIMIT + 1), permissionConfirmed: true }, NOW));
  const call = library.saveCallSource(empty(), { title: 'Redacted fictional call', transcript: 'Buyer: That is too expensive.\nSeller: What are you comparing it with?', permissionConfirmed: true, sourceType: 'audio_transcript' }, NOW);
  const objection = library.saveObjection(call.state, { title: 'Price concern', statement: 'That is too expensive.', callSourceId: call.result.id, sourceQuote: 'That is too expensive.', responses: [{ label: 'Explore', text: 'What feels expensive compared with your current approach?' }] }, NOW);
  assert.equal(objection.result.responses.length, 1);
  error(() => library.saveObjection(call.state, { title: 'Forged', statement: 'Concern', callSourceId: call.result.id, sourceQuote: 'Words never spoken' }, NOW));
  error(() => library.saveObjection(empty(), { title: 'Forged', statement: 'Concern', sourceQuote: 'That is too expensive.' }, NOW));
  const removed = library.deleteCallSource(objection.state, call.result.id);
  assert.equal(removed.state.academyLibrary.objections[0].callSourceId, undefined); assert.equal(removed.state.academyLibrary.objections[0].sourceQuote, '');
});

test('offer and call analysis persist only checked fields and stale reviews disappear on source edits', () => {
  const savedOffer = library.saveOffer(empty(), offer, NOW);
  const reviewed = library.storeLibraryAnalysis(savedOffer.state, 'offers', savedOffer.result.id, { ...offerReview, secret: 'must be discarded' }, LATER);
  assert.equal(reviewed.result.draft, true); assert.equal(reviewed.result.secret, undefined);
  const roundTrip = library.normalizeAcademyLibrary(reviewed.state.academyLibrary);
  assert.equal(roundTrip.offers[0].analysis.summary, offerReview.summary);
  const renamed = library.saveOffer(reviewed.state, { id: savedOffer.result.id, title: 'Revised positioning' }, LATER);
  assert.equal(renamed.result.analysis, undefined);
  const call = library.saveCallSource(renamed.state, { title: 'Redacted call', transcript: 'Buyer: That is too expensive.', permissionConfirmed: true }, NOW);
  const reviewedCall = library.storeLibraryAnalysis(call.state, 'callSources', call.result.id, callReview, LATER);
  assert.equal(library.normalizeAcademyLibrary(reviewedCall.state.academyLibrary).callSources[0].analysis.objections[0].quote, 'That is too expensive.');
  const forged = structuredClone(callReview); forged.objections[0].quote = 'A fabricated objection';
  error(() => library.storeLibraryAnalysis(call.state, 'callSources', call.result.id, forged, LATER));
  const changed = library.saveCallSource(reviewedCall.state, { id: call.result.id, transcript: 'Buyer: Send an email.' }, LATER);
  assert.equal(changed.result.analysis, undefined);
});

test('saved objection response approaches launch the standard voice/text simulation shape without exposing source calls', () => {
  const savedOffer = library.saveOffer(empty(), offer, NOW), buyer = library.saveBuyer(savedOffer.state, { name: 'Morgan Reed', role: 'Owner', priorities: 'Protect budget' }, NOW);
  const objection = library.saveObjection(buyer.state, { title: 'Price', statement: 'We cannot afford it.', offerId: savedOffer.result.id, buyerId: buyer.result.id, responses: [{ label: 'Clarify', text: 'What would need to change for this to make sense?' }, { label: 'Respect', text: 'Would another time be more useful?' }] }, NOW);
  const practice = library.objectionForPractice(objection.state, objection.result.id, { responseIndex: 1 });
  assert.equal(practice.exercise, 'objection'); assert.equal(practice.focusSkill, 'objections'); assert.equal(practice.savedObjectionId, objection.result.id);
  assert.deepEqual(practice.responseApproach, { label: 'Respect', text: 'Would another time be more useful?' });
  assert.equal(practice.buyerSettings.background, 'Protect budget');
  assert(!practice.buyerSettings.background.includes('The learner is testing'));
  assert.equal(library.objectionForPractice(objection.state, objection.result.id).responseApproach, undefined);
  assert.equal(practice.buyerProfile.name, 'Morgan Reed'); assert.equal(practice.transcript, undefined);
  error(() => library.objectionForPractice(objection.state, objection.result.id, { responseIndex: -1 }));
  error(() => library.objectionForPractice(empty(), objection.result.id), 404);
});


test('aggregate UTF-8 storage limit blocks large libraries before mutation without silently trimming existing records', () => {
  let state = empty();
  const transcript = '界'.repeat(19980);
  let saved = 0, rejected = false;
  for (let index = 0; index < 50; index++) {
    const before = JSON.stringify(state);
    try { state = library.saveCallSource(state, { title: `Redacted fictional call ${index}`, transcript, permissionConfirmed: true }, NOW).state; saved++; }
    catch (error) { assert.equal(error.code, 'ACADEMY_STORAGE_LIMIT'); assert.equal(error.status, 409); assert.equal(JSON.stringify(state), before); rejected = true; break; }
  }
  assert.equal(rejected, true); assert(saved > 0 && saved < 50);
  assert(Buffer.byteLength(JSON.stringify(state.academyLibrary), 'utf8') <= 2_000_000);
  const normalized = library.normalizeAcademyLibrary(state.academyLibrary);
  assert.equal(normalized.callSources.length, saved); assert.equal(normalized.callSources[0].transcript, transcript);
});
