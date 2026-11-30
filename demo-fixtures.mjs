const companyId = 'demo-fernwick-repair';
const buyerId = 'demo-morgan-lee';
const offerId = 'demo-shared-service-calendar';
const objectionId = 'demo-existing-spreadsheet';
const folderId = 'demo-service-software';
const objection = 'Our spreadsheet works. Why would the dispatch team switch?';

// These are original fictional records for a new demo workspace. A saved
// workspace is loaded in full, so edits and deletions survive later visits.
export function demoLibraryFixtures() {
  const timestamp = '2026-11-29T00:00:00.000Z';
  const record = (id, fields) => ({ id, createdAt: timestamp, updatedAt: timestamp, ...fields });
  return {
    folders: [record(folderId, {
      name: 'Service software', description: 'A fictional discovery call and an objection to practice.',
    }), retailDemoFolder(record)],
    companies: [record(companyId, {
      name: 'Fernwick Repair Co.', industry: 'Appliance repair', size: 'Eight technicians',
      description: 'A fictional local repair business that schedules home visits from a shared spreadsheet.', fictional: true,
    })],
    buyers: [record(buyerId, {
      name: 'Morgan Lee', role: 'Dispatch manager', companyId, fictional: true,
      priorities: 'Keep dispatch simple and prevent scheduling changes from getting missed.',
      personality: 'Pragmatic. Wants to understand the training involved before agreeing to a trial.',
      objections: objection,
    })],
    offers: [record(offerId, {
      title: 'Shared service calendar', audience: 'Small field-service dispatch teams',
      problem: 'Scheduling changes can get missed when dispatchers and technicians refer to different versions of a schedule.',
      promise: 'Give dispatchers and technicians one place to check appointment changes.',
      deliverables: 'Shared schedule and appointment reminders.',
      cta: 'Walk through one schedule change in a short product demo.',
    })],
    objections: [record(objectionId, {
      title: 'We already use a spreadsheet', statement: objection, category: 'Status quo',
      offerId, buyerId, folderId,
      responses: [
        { label: 'Understand the workflow', text: 'What works well about the spreadsheet today? How does a technician hear about a change once they’re on the road?' },
        { label: 'Offer a small comparison', text: 'Would it help to compare how you’d handle one appointment change in each system before discussing a switch?' },
      ],
    })],
    scenarios: [record('demo-dispatch-discovery', {
      title: 'Discovery call with a dispatch manager', market: 'b2b', callType: 'discovery', focusSkill: 'discovery',
      offerId, buyerId, companyId, folderId, objectionIds: [objectionId], tags: ['discovery', 'demo'],
      context: {
        offer: 'A shared service calendar with appointment reminders for small dispatch teams.',
        buyer: 'Morgan Lee, dispatch manager at fictional Fernwick Repair Co.',
        objective: 'Understand how schedule changes travel today and agree on a useful next step if there is a fit.',
      },
      buyerSettings: { attitude: 'neutral', difficulty: 'intermediate', background: 'Morgan requested a short discovery call. The owner must approve a trial.' },
      brief: {
        priorities: 'Make schedule changes visible to field technicians.',
        currentSolution: 'Dispatch schedules jobs in a shared spreadsheet and texts technicians when a visit moves.',
        concerns: 'Switching tools could increase training and interrupt dispatch.',
        successCriteria: 'Clarify the workflow and agree on a focused comparison or respectfully close the call.',
      },
    }), ...retailDemoScenarios(record)],
  };
}

// Retail examples for the owner's demo, so it shows every practice track.
// Each account's own workspace starts empty and holds only what that person saves.
const retailFolderId = 'demo-retail-floor';
function retailDemoScenarios(record) {
  const retail = (id, fields) => record(id, { market: 'retail', folderId: retailFolderId, objectionIds: [], ...fields });
  return [
    retail('demo-retail-expired-coupon', {
      title: 'Checkout: an expired coupon', callType: 'checkout', focusSkill: 'objections', tags: ['retail', 'coupon', 'demo'],
      context: {
        offer: 'Fictional Juniper Home store. The customer’s 25%-off coupon expired yesterday and the register cannot accept it. Store policy: expired coupons cannot be honored. Anyone who joins the free loyalty programme today gets 10% off this purchase.',
        buyer: 'Dana, a regular customer at the checkout who made a special trip to use the coupon',
        objective: 'Explain kindly and clearly that the coupon cannot be used, offer the fair alternative, and keep Dana’s goodwill.',
      },
      buyerSettings: { attitude: 'upset', difficulty: 'intermediate', background: 'Dana is annoyed but reasonable, and calms down when treated with respect.' },
      brief: { concerns: 'Feels the store should honor a coupon that expired only yesterday.', successCriteria: 'Dana understands the policy and hears a real alternative, without an argument.' },
    }),
    retail('demo-retail-loyalty', {
      title: 'Checkout: offer the loyalty programme', callType: 'checkout', focusSkill: 'next_step', tags: ['retail', 'loyalty', 'demo'],
      context: {
        offer: 'Fictional Juniper Home store. Free loyalty programme: points on every purchase and a $5 reward for every $100 spent. Sign-up needs only a phone number or email.',
        buyer: 'A customer paying for a few household items',
        objective: 'Offer the loyalty programme in a way that fits what they bought, accept a no gracefully, and close the sale warmly.',
      },
      buyerSettings: { attitude: 'skeptical', difficulty: 'intermediate', background: 'Gets asked to join programmes everywhere and dislikes marketing emails.' },
    }),
    retail('demo-retail-sale-ended', {
      title: 'Service desk: the sale already ended', callType: 'service', focusSkill: 'objections', tags: ['retail', 'policy', 'demo'],
      context: {
        offer: 'Fictional Brightline Electronics. A headphone sale ended on Sunday. A price adjustment is only available for purchases made during the sale; unopened items can be returned within 14 days.',
        buyer: 'A customer who bought headphones on Monday at full price and has just seen the sale advert',
        objective: 'Acknowledge the frustration, explain the policy truthfully, and offer the options that actually exist.',
      },
      buyerSettings: { attitude: 'upset', difficulty: 'advanced', background: 'Feels misled by the advert. The headphones are still unopened.' },
    }),
  ];
}
function retailDemoFolder(record) {
  return record(retailFolderId, { name: 'Retail floor', description: 'Fictional checkout and service-desk conversations.' });
}

export const DEMO_SETS = Object.freeze(['retail']);
/** Give an existing saved demo workspace each new example set once; later edits and deletions are kept. */
export function addDemoSets(state) {
  const offered = Array.isArray(state.demoSets) ? state.demoSets : [];
  if (DEMO_SETS.every(set => offered.includes(set))) return state;
  const timestamp = new Date().toISOString();
  const record = (id, fields) => ({ id, createdAt: timestamp, updatedAt: timestamp, ...fields });
  const library = state.academyLibrary && typeof state.academyLibrary === 'object' ? state.academyLibrary : demoLibraryFixtures();
  const folders = Array.isArray(library.folders) ? [...library.folders] : [];
  const scenarios = Array.isArray(library.scenarios) ? [...library.scenarios] : [];
  if (!offered.includes('retail')) {
    if (!folders.some(item => item?.id === retailFolderId)) folders.push(retailDemoFolder(record));
    for (const item of retailDemoScenarios(record)) if (!scenarios.some(existing => existing?.id === item.id)) scenarios.push(item);
  }
  return { ...state, academyLibrary: { ...library, folders, scenarios }, demoSets: [...new Set([...offered, ...DEMO_SETS])] };
}
