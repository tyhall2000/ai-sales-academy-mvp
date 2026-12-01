// Shared fixtures for the real-call review tests.
export const TRANSCRIPT = "00:00:01 Me: Hi, it's Sam from Brightline. Do you have two minutes?\nBuyer: Sure, quickly.\nMe: How do you handle follow-ups today?\nBuyer: We already have a vendor for this.\nMe: OK, I'll send you a brochure then.";
export const REVIEW = { summary: 'A short opening and one question before the concern.', prioritySkillId: 'objections', nextAction: 'Ask what they like about the current vendor before offering material.', transcriptionConcern: false,
  skills: [
    { skillId: 'opening', status: 'demonstrated', rationale: 'Asked for time.', evidence: [{ turnId: 't1', quote: 'Do you have two minutes?' }] },
    { skillId: 'discovery', status: 'developing', rationale: 'One relevant question, no follow-up.', evidence: [{ turnId: 't3', quote: 'How do you handle follow-ups today?' }] },
    { skillId: 'objections', status: 'needs_practice', rationale: 'Moved on without exploring the concern.', evidence: [{ turnId: 't5', quote: "I'll send you a brochure then." }] },
    { skillId: 'next_step', status: 'not_observed', rationale: 'No next step was proposed.', evidence: [] },
  ],
  objections: [{ buyerTurnId: 't4', buyerQuote: 'We already have a vendor for this.', learnerTurnId: 't5', learnerQuote: "I'll send you a brochure then.", coaching: 'Ask what works well with the current vendor.' }] };
