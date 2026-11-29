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
    })],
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
    })],
  };
}
