/**
 * Practice tracks: which kind of conversation is being rehearsed.
 *
 * Sales calls (b2b and b2c) are the original track. Retail is the first added
 * track: in-store and customer-service conversations with a fictional customer.
 * Every track keeps the same four skill slots (opening, discovery, objections,
 * next_step) so saved progress, team analytics and adaptive practice keep
 * working; each track words and judges those slots for its own situation.
 */

export const MARKETS = Object.freeze(['b2b', 'b2c', 'retail', 'interview', 'presentation']);
export const ATTITUDES = Object.freeze(['friendly', 'neutral', 'skeptical', 'upset']);

export const CALL_TYPES = Object.freeze({
  cold: Object.freeze({ markets: ['b2b', 'b2c'], label: 'Cold call' }),
  discovery: Object.freeze({ markets: ['b2b', 'b2c'], label: 'Discovery call' }),
  floor: Object.freeze({ markets: ['retail'], label: 'On the sales floor' }),
  checkout: Object.freeze({ markets: ['retail'], label: 'At the checkout' }),
  service: Object.freeze({ markets: ['retail'], label: 'Service desk or support line' }),
  job: Object.freeze({ markets: ['interview'], label: 'Job interview' }),
  internship: Object.freeze({ markets: ['interview'], label: 'Internship interview' }),
  program: Object.freeze({ markets: ['interview'], label: 'Program or school admission interview' }),
  qa: Object.freeze({ markets: ['presentation'], label: 'Questions after a presentation' }),
});
export const ALL_CALL_TYPES = Object.freeze(Object.keys(CALL_TYPES));
export const RETAIL_CALL_TYPES = Object.freeze(ALL_CALL_TYPES.filter((id) => CALL_TYPES[id].markets.includes('retail')));

export function isRetail(market) { return market === 'retail'; }
/** Which kind of conversation a market belongs to: sales, retail, interview or presentation. */
export function trackOf(market) { return market === 'retail' || market === 'interview' || market === 'presentation' ? market : 'sales'; }
export const isStudentTrack = (market) => market === 'interview' || market === 'presentation';
export function isRetailCallType(callType) { return RETAIL_CALL_TYPES.includes(callType); }
export function defaultCallType(market) { return { retail: 'floor', interview: 'job', presentation: 'qa' }[market] || 'cold'; }

/** A null market (no preference yet) accepts the sales call types only. */
export function callTypeFits(market, callType) {
  const entry = CALL_TYPES[callType];
  if (!entry) return false;
  return entry.markets.includes(market ?? 'b2b');
}

/** Resolve the market a request means: a retail call type implies the retail track. */
export function resolveMarket(market, callType, fallback = null) {
  if (market !== undefined && market !== null) return market;
  const only = CALL_TYPES[callType]?.markets;
  if (only?.length === 1) return only[0];
  return fallback;
}

export const SKILL_LABELS = Object.freeze({
  sales: Object.freeze({ opening: 'Opening', discovery: 'Discovery questions', objections: 'Objection handling', next_step: 'Clear next step' }),
  retail: Object.freeze({ opening: 'Greeting & rapport', discovery: 'Understanding the need', objections: 'Pushback & upset customers', next_step: 'Recommendation & close' }),
  interview: Object.freeze({ opening: 'First impression & introduction', discovery: 'Structured, specific answers', objections: 'Tough & follow-up questions', next_step: 'Your questions & close' }),
  presentation: Object.freeze({ opening: 'Understanding the question', discovery: 'Accuracy & evidence', objections: 'Challenges & unknowns', next_step: 'Clear, concise answers' }),
});
export function skillLabels(market) { return SKILL_LABELS[trackOf(market)] || SKILL_LABELS.sales; }

// ---- Student tracks: interviews and questions after a presentation ----
export const INTERVIEW_RUBRIC = `opening (first impression & introduction): a confident, relevant introduction (for "tell me about yourself": present, past, future tied to this role or program), warmth, and listening to the actual question.
discovery (structured, specific answers): answers organised clearly (for behavioural questions: situation, task, action, result), specific examples with the learner's own role and measurable results where they exist, and relevance to the role or program.
objections (tough & follow-up questions): handling probing follow-ups, weaknesses, gaps, failures or "why should we choose you" honestly and calmly, without rambling, blaming or inventing achievements.
next_step (your questions & close): thoughtful questions for the interviewer that show research and interest, and a clear closing statement of fit and enthusiasm.`;
export const PRESENTATION_RUBRIC = `opening (understanding the question): listening to the whole question, briefly clarifying or restating it when it is ambiguous, and answering the question that was actually asked.
discovery (accuracy & evidence): answers that are accurate and consistent with the presentation, use specific evidence, data or sources from it, and show real understanding of the subject.
objections (challenges & unknowns): handling critical or hostile questions and disagreement calmly, acknowledging limitations, and saying "I don't know" honestly with a sensible next step instead of bluffing.
next_step (clear, concise answers): direct, well-structured answers (point first, then support) of a sensible length, ending cleanly and checking the question was answered.`;

const STUDENT_SETTINGS = Object.freeze({
  job: { describe: 'A job interview. The learner is the candidate and you are the interviewer.', opening: 'Thanks for coming in today. To start, could you tell me a little about yourself?' },
  internship: { describe: 'An internship interview. The learner is a student candidate and you are the interviewer.', opening: 'Thanks for making the time. To start, could you tell me about yourself and why this internship interests you?' },
  program: { describe: 'An interview for a school, scholarship or special program. The learner is the applicant and you are on the admissions or selection panel.', opening: 'Welcome, and thanks for joining us. What draws you to this program?' },
  qa: { describe: 'The question-and-answer session after the learner\u2019s presentation. You are an expert in the field sitting in the audience or on the panel.', opening: 'Thank you for the presentation. We have some time for questions. Are you ready?' },
});
export function studentCallDescription(callType) { return (STUDENT_SETTINGS[callType] ?? STUDENT_SETTINGS.job).describe; }
export function studentOpening(callType) { return (STUDENT_SETTINGS[callType] ?? STUDENT_SETTINGS.job).opening; }
export const INTERVIEWER_RULES = 'You are a fictional interviewer, not a coach. Ask one question at a time, like a real interview: mix behavioural ("tell me about a time..."), motivational ("why this role/program?"), situational and, where the materials make it relevant, technical or subject questions. Base questions on the role or program description and the candidate background in the materials when supplied. Ask natural follow-up questions that probe vague, generic or rehearsed answers (for example "what exactly did you do?", "what was the result?"). Near the end, invite the candidate\u2019s questions. Never reveal ideal answers, never score the candidate during the interview, and never ask for protected or sensitive personal information (age, family, health, religion, nationality and so on).';
export const PANEL_RULES = 'You are a fictional expert in the presentation\u2019s field, asking questions during the Q&A. Ask one question at a time, grounded in the presentation materials: clarify claims, probe methods, data and assumptions, ask about implications, limitations and alternatives, and occasionally challenge a point respectfully. Use your general knowledge of the field to ask what a knowledgeable audience would ask, but do not claim that something in the materials is wrong unless you are confident, and never invent facts about the presentation. Respond briefly to each answer (a follow-up or a new question), never lecture, and never score the learner during the Q&A. If the audience includes classmates, now and then ask the kind of simpler, curious question a fellow student would, but keep most questions at the level of the main audience.';
export function studentStageBrief(market, difficulty = 'intermediate') {
  const level = { beginner: 'Keep questions approachable and give the learner room.', intermediate: 'Ask a realistic mix of standard and probing questions.', advanced: 'Ask demanding questions: probe weaknesses, ask for specifics and push back on vague answers.' }[difficulty] || '';
  return market === 'presentation' ? `This is a Q&A session. ${level} Ask four to six questions over the conversation.` : `This is an interview. ${level} Cover the candidate\u2019s background, motivation, at least one behavioural question and a tougher follow-up.`;
}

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
