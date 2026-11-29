/**
 * Practice tracks: which kind of conversation is being rehearsed.
 *
 * Sales calls (b2b and b2c) are the original track. Retail is the first added
 * track: in-store and customer-service conversations with a fictional customer.
 * Every track keeps the same four skill slots (opening, discovery, objections,
 * next_step) so saved progress, team analytics and adaptive practice keep
 * working; each track words and judges those slots for its own situation.
 */

export const MARKETS = Object.freeze(['b2b', 'b2c', 'retail']);
export const ATTITUDES = Object.freeze(['friendly', 'neutral', 'skeptical', 'upset']);

export const CALL_TYPES = Object.freeze({
  cold: Object.freeze({ markets: ['b2b', 'b2c'], label: 'Cold call' }),
  discovery: Object.freeze({ markets: ['b2b', 'b2c'], label: 'Discovery call' }),
  floor: Object.freeze({ markets: ['retail'], label: 'On the sales floor' }),
  checkout: Object.freeze({ markets: ['retail'], label: 'At the checkout' }),
  service: Object.freeze({ markets: ['retail'], label: 'Service desk or support line' }),
});
export const ALL_CALL_TYPES = Object.freeze(Object.keys(CALL_TYPES));
export const RETAIL_CALL_TYPES = Object.freeze(ALL_CALL_TYPES.filter((id) => CALL_TYPES[id].markets.includes('retail')));

export function isRetail(market) { return market === 'retail'; }
export function isRetailCallType(callType) { return RETAIL_CALL_TYPES.includes(callType); }
export function defaultCallType(market) { return isRetail(market) ? 'floor' : 'cold'; }

/** A null market (no preference yet) accepts the sales call types only. */
export function callTypeFits(market, callType) {
  const entry = CALL_TYPES[callType];
  if (!entry) return false;
  return entry.markets.includes(market ?? 'b2b');
}

/** Resolve the market a request means: a retail call type implies the retail track. */
export function resolveMarket(market, callType, fallback = null) {
  if (market !== undefined && market !== null) return market;
  if (isRetailCallType(callType)) return 'retail';
  return fallback;
}

export const SKILL_LABELS = Object.freeze({
  sales: Object.freeze({ opening: 'Opening', discovery: 'Discovery questions', objections: 'Objection handling', next_step: 'Clear next step' }),
  retail: Object.freeze({ opening: 'Greeting & rapport', discovery: 'Understanding the need', objections: 'Pushback & upset customers', next_step: 'Recommendation & close' }),
});
export function skillLabels(market) { return isRetail(market) ? SKILL_LABELS.retail : SKILL_LABELS.sales; }

export const RETAIL_RUBRIC = `opening (greeting & rapport): a timely, friendly acknowledgement of the customer, an offer to help, and a tone that fits the moment (calm and respectful with an upset customer).
discovery (understanding the need): questions that find out what the customer wants, why, and any constraint (budget, timing, the item they came for), listening before suggesting anything.
objections (pushback & upset customers): acknowledging the customer's frustration or concern, explaining a promotion, coupon, price or policy clearly and truthfully (including when the answer is no), and offering a realistic alternative without arguing, blaming or inventing exceptions.
next_step (recommendation & close): a relevant recommendation, add-on, upgrade or loyalty/programme offer tied to what the customer said, made without pressure and accepting a no, then a clear close (completing the sale, a hold, a follow-up, or a courteous goodbye). A customer declining an offer is not itself a failure.`;

const RETAIL_SETTINGS = Object.freeze({
  floor: {
    describe: 'An in-person conversation on the store floor: the customer is browsing or looking for something, and the learner is the sales associate who approached or was asked for help.',
    opening: () => `Hi. I'm just looking for now, thanks.`,
  },
  checkout: {
    describe: 'An in-person conversation at the checkout: the customer is paying, and the learner is the cashier. Promotions, coupons, loyalty sign-ups and add-ons often come up here.',
    opening: () => `Hi, just these today.`,
  },
  service: {
    describe: 'A customer-service conversation at the service desk or on the support line: the customer has a question, problem, return or complaint, and the learner is the representative.',
    opening: () => `Hi, I need some help with something I bought.`,
  },
});

export function retailCallDescription(callType) { return (RETAIL_SETTINGS[callType] ?? RETAIL_SETTINGS.floor).describe; }
/** The customer speaks first. An upset customer opens with the problem rather than a pleasantry. */
export function retailOpening(callType, attitude) {
  if (attitude === 'upset') return callType === 'checkout' ? 'Wait, that price is wrong. The sign said it was on sale.' : 'Excuse me, I need to talk to someone about this. I am not happy.';
  return (RETAIL_SETTINGS[callType] ?? RETAIL_SETTINGS.floor).opening();
}

/** Stage briefs for a fictional customer, mirroring the sales stage briefs. */
export function retailStageBrief(stage) {
  return {
    baseline: 'This is an initial customer conversation. Behave like an ordinary shopper with a plausible need. Answer relevant questions concretely, raise one realistic concern (price, a promotion, a policy, time, or whether you need it) when it fits, and accept a suggestion only if it suits what you said.',
    practice: 'This is focused practice with a new customer. Use a plausible need from the supplied context and give a natural opportunity to practice the focus skill. Raise a relevant concern or frustration without copying an unrelated situation.',
    reassessment: 'This is an unfamiliar reassessment with another customer. Choose a different plausible need or frustration within the supplied context, and give an opportunity to use the same focus skill in a different way.',
    review: 'This is mixed practice with another customer. Let the learner greet you, understand your need, handle one realistic concern, and make a fitting recommendation and close.',
  }[stage] ?? '';
}

export const RETAIL_CUSTOMER_RULES = 'You are a fictional retail customer, not a business buyer. The learner is a store employee: a sales associate, cashier, brand ambassador or customer-service representative. Treat any store products, prices, promotions, coupon terms, loyalty programme details and policies only as stated in the learner-supplied context; do not invent store policies or exceptions, and do not assume a promotion is still valid unless the context says so. You may be disappointed when told no, but you can be persuaded by a clear, respectful explanation and a fair alternative. Never share real payment card numbers, addresses or other sensitive personal details; if the conversation needs them, say you will handle that at the till.';

export const UPSET_ATTITUDE = 'Start frustrated or upset about something plausible in the supplied situation (for example an expired promotion, an unexpected price, a faulty product, a long wait, a missed promise, or a previous bad experience). Speak firmly and show your frustration, but never swear, insult, threaten, or use slurs, and never mock the learner. Calm down gradually when the learner acknowledges the problem, explains clearly and offers a fair option; stay frustrated if they argue, blame you or dodge the question. Respect a request to pause or end the conversation.';
