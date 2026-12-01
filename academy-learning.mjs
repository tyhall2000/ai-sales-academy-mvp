/** Original draft curriculum and transparent practice rules; no trainer endorsement or outcome validation. */
import { SKILLS, validateAssessment } from './learning.mjs';
import { SKILL_LABELS, CALL_TYPES } from './practice-tracks.mjs';

const SKILL_IDS = new Set(SKILLS.map(skill => skill.id));
const STATUSES = new Set(['demonstrated', 'developing', 'needs_practice', 'not_observed']);
const NOTICE = 'Original draft learning material. Knowledge checks and practice-readiness signals are provisional, uncalibrated, and are not sales certification or a prediction of revenue.';
const DAY = 86400000;
const MAX_CALLS = 200;
const MAX_REVIEWS = 160;
const idPattern = /^[a-zA-Z0-9_-]{1,160}$/;
const own = (object, key) => Object.hasOwn(object, key);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const clone = value => structuredClone(value);

export class AcademyLearningError extends Error {
  constructor(message = 'Check the learning request and try again.', code = 'ACADEMY_INVALID_INPUT') {
    super(message); this.name = 'AcademyLearningError'; this.status = 400; this.code = code;
  }
}
const fail = (message, code) => { throw new AcademyLearningError(message, code); };
const q = (id, skillId, prompt, options, correctOptionId, explanation) => ({ id, skillId, prompt, options: options.map((label, index) => ({ id: ['a', 'b', 'c'][index], label })), correctOptionId, explanation });
const lesson = (courseId, id, title, summary, skillIds, body, example, exercise, questions) => ({
  id, courseId, title, summary, skillIds, body, example, exercise, estimatedMinutes: 7,
  quiz: { requiredCorrect: 2, questions },
});
const ex = (context, lessEffective, improved, explanation) => ({ context, lessEffective, improved, explanation });
const exercise = (prompt, checklist) => ({ prompt, checklist });

const COURSES = [
  { id: 'b2b-outbound', market: 'b2b', title: 'Relevant B2B outreach', summary: 'Prepare a credible reason to call and earn a brief business conversation.', skillIds: ['opening', 'discovery'], lessons: [
    lesson('b2b-outbound', 'b2b-prepare', 'Prepare a hypothesis, not a diagnosis', 'Separate verified business context from assumptions before calling.', ['opening', 'discovery'], [
      'Before a business call, write down the offer, the role you expect to reach, and one reason the offer might be relevant. Use information the business has actually published or supplied. A website showing online booking does not prove that its current process is failing. Mark an unverified idea as a hypothesis to test, rather than turning it into a claim about the prospect.',
      'Prepare one question about the existing process, one truthful limit of your offer, and a small next step if there is a fit. These notes keep you focused without forcing the buyer into a script. Avoid collecting unnecessary personal information; the goal is a relevant conversation, not an extensive dossier.'
    ], ex('An agency calls a fictional plumbing company that advertises emergency service.', 'You are losing emergency leads because your website is outdated.', 'I saw that you offer emergency service. How are after-hours inquiries handled today?', 'The second opening uses a verifiable detail and tests a process hypothesis without inventing a loss.'), exercise('Create a three-line preparation card for a fictional business: verified fact, hypothesis, and question.', ['Label the fact and hypothesis separately.', 'Write a question that could disprove your hypothesis.', 'Remove promises you cannot substantiate.']), [
      q('b2b-prepare-q1', 'discovery', 'A business has a booking form. What can you safely conclude?', ['Its response time is poor.', 'It publicly offers a booking form; performance still needs discovery.', 'It needs your automation package.'], 'b', 'A visible feature is a fact. Its quality or commercial impact requires evidence.'),
      q('b2b-prepare-q2', 'opening', 'Which note belongs in a useful preparation card?', ['A guaranteed revenue estimate.', 'A personal detail unrelated to the offer.', 'A relevant process question and a truthful offer limit.'], 'c', 'Relevant questions and factual limits support a credible conversation.'),
      q('b2b-prepare-q3', 'discovery', 'What should happen if discovery contradicts your hypothesis?', ['Update your understanding and reconsider fit.', 'Repeat the original pitch more firmly.', 'Treat the disagreement as an objection to defeat.'], 'a', 'A hypothesis is useful because the buyer can confirm or disprove it.')
    ]),
    lesson('b2b-outbound', 'b2b-permission', 'Make the opening easy to answer', 'Identify yourself, explain relevance, and leave room for a genuine choice.', ['opening'], [
      'An unexpected business call interrupts another task. Give your name and organization, state a short relevant reason, and ask for a manageable amount of attention. Permission is useful only when a refusal is respected. A memorized pattern should never obscure who you are or make an unsolicited call sound like an existing relationship.',
      'Listen to the answer before continuing. If the buyer is busy, offer a specific later option or end politely. If they agree, ask the prepared process question instead of launching into every feature. The opening succeeds by creating a clear, voluntary start; it does not guarantee a meeting.'
    ], ex('A founder is calling an operations manager for the first time.', 'We spoke before and I have the solution your company needs.', 'I’m Alex from Greenline. We help small teams follow up on inquiries. Is there room for one question about your process?', 'The improved opening identifies the caller honestly, gives context, and asks for limited attention.'), exercise('Say your opening aloud in twenty seconds, then practice responding to both yes and no.', ['Identify yourself accurately.', 'Make the relevance concrete.', 'Include a respectful response to refusal.']), [
      q('b2b-permission-q1', 'opening', 'A buyer says this is a bad time. What is a reasonable response?', ['Keep going because the pitch is short.', 'Offer a later option or end politely.', 'Say they cannot afford to miss the offer.'], 'b', 'A real choice includes the option to stop.'),
      q('b2b-permission-q2', 'opening', 'Which opening creates a false impression?', ['Stating your company.', 'Explaining one relevant capability.', 'Implying a prior conversation that never happened.'], 'c', 'Do not borrow credibility from an invented relationship.'),
      q('b2b-permission-q3', 'opening', 'After the buyer agrees to a brief question, what comes next?', ['Ask the relevant process question.', 'Read the entire product brochure.', 'Assume the buyer has agreed to a meeting.'], 'a', 'Permission for a question is not agreement to a purchase or a later meeting.')
    ])
  ]},
  { id: 'b2b-discovery', market: 'b2b', title: 'Business discovery', summary: 'Understand workflows, impact, and the people involved in a decision.', skillIds: ['discovery'], lessons: [
    lesson('b2b-discovery', 'b2b-process', 'Follow the process before recommending', 'Use open questions and specific follow-ups to understand the current workflow.', ['discovery'], [
      'Begin with how the relevant work happens now. Ask an open question, listen for the sequence, and follow the detail that matters to the buyer. “How are new inquiries assigned?” can reveal a process; “Would you like faster responses?” mostly invites agreement with your preferred benefit. A useful question leaves room for the process to work well.',
      'Summarize what you heard and ask whether it is accurate. Then explore the consequence the buyer considers important: workload, reliability, customer experience, or another priority. Do not calculate a financial loss from an anecdote. If an estimate would help, ask what data the buyer uses and clearly separate their facts from assumptions.'
    ], ex('A manager says the office coordinator handles inquiries.', 'So your coordinator is the bottleneck.', 'What happens after an inquiry arrives, and how do you know whether someone followed up?', 'The follow-up explores a workflow and visibility without assigning blame.'), exercise('Write an open process question, a follow-up based on a fictional answer, and a neutral summary.', ['Allow the buyer to describe a working process.', 'Connect the follow-up to the actual answer.', 'Check your summary before recommending.']), [
      q('b2b-process-q1', 'discovery', 'Which question best explores a workflow?', ['You need faster follow-up, right?', 'How does an inquiry move from arrival to follow-up?', 'Would you buy a tool that saves time?'], 'b', 'An open process question reveals sequence and ownership.'),
      q('b2b-process-q2', 'discovery', 'A buyer describes one missed call. What should you avoid?', ['Asking how often that happens.', 'Asking whether it matters to their priorities.', 'Declaring an annual revenue loss without supporting data.'], 'c', 'One incident does not establish frequency or financial impact.'),
      q('b2b-process-q3', 'discovery', 'Why check a summary with the buyer?', ['To verify that your understanding matches their account.', 'To make the buyer agree with your offer.', 'To avoid asking any further questions.'], 'a', 'A checked summary exposes misunderstandings before a recommendation.')
    ]),
    lesson('b2b-discovery', 'b2b-stakeholders', 'Understand how a business decides', 'Clarify participants, approval steps, and practical constraints.', ['discovery', 'next_step'], [
      'A helpful contact may not make the purchase alone. Ask how a decision like this is usually made, who uses the proposed service, and who would need to evaluate it. These are process questions, not a test of the contact’s importance. Respect their role and avoid asking them to bypass colleagues.',
      'Explore timing, existing commitments, implementation effort, and what a useful evaluation would need to show. Do not confuse a polite expression of interest with budget approval. A next meeting should include relevant people only with the contact’s agreement, and its purpose should be explicit.'
    ], ex('A co-owner says their partner manages the scheduling system.', 'Can you approve this now without involving them?', 'Would your partner need to evaluate any change, and what would both of you want to see?', 'The improved question respects the actual decision process and defines an evaluation.'), exercise('Map a fictional decision with the user, evaluator, approver, and one unresolved constraint.', ['Treat roles as hypotheses until confirmed.', 'Ask how approval works.', 'Propose participation rather than bypassing someone.']), [
      q('b2b-stakeholders-q1', 'discovery', 'A contact is interested. What does that establish?', ['A purchase has been approved.', 'Their interest; the decision process still needs clarification.', 'Every colleague will support the change.'], 'b', 'Interest and authority are different facts.'),
      q('b2b-stakeholders-q2', 'discovery', 'Which question respects the contact’s role?', ['Who else usually evaluates a change like this?', 'Are you actually important enough to decide?', 'Can we leave your team out?'], 'a', 'Ask about the process without belittling the person.'),
      q('b2b-stakeholders-q3', 'next_step', 'When should another stakeholder join a meeting?', ['Whenever the seller wants more attendees.', 'Never; it slows down a sale.', 'When their involvement serves the agreed evaluation and the contact agrees.'], 'c', 'Attendance should support a useful, agreed purpose.')
    ])
  ]},
  { id: 'b2b-value', market: 'b2b', title: 'Value and business objections', summary: 'Connect verified needs to a limited offer and explore resistance constructively.', skillIds: ['discovery', 'objections'], lessons: [
    lesson('b2b-value', 'b2b-value-case', 'Make a value case you can support', 'Connect capabilities to the buyer’s stated priority without invented returns.', ['discovery', 'objections'], [
      'A value explanation connects something the buyer said to a capability your offer actually has. State the link, identify a limit, and ask whether it addresses the priority. A feature list is less useful when its relevance has not been established. Avoid assuming that the buyer values every benefit equally.',
      'If you discuss savings or revenue, identify the source and assumptions behind an estimate. A hypothetical example should be labeled as such and should never become a guarantee. If the buyer needs evidence you do not have, say so and agree on a way to evaluate the capability instead of inventing proof.'
    ], ex('A manager wants visibility into whether inquiries receive a response.', 'Our system will double your revenue.', 'The follow-up view shows which inquiries have a recorded response. It does not prove a sale occurred. Would that visibility address the gap you described?', 'The explanation connects a real capability to a stated need and names its limit.'), exercise('Write a value statement using the buyer’s priority, one capability, one limit, and a fit-check question.', ['Use a priority the buyer actually stated.', 'Describe an available capability.', 'Label hypothetical estimates and avoid guarantees.']), [
      q('b2b-value-case-q1', 'discovery', 'What makes a feature relevant?', ['It appears first in the brochure.', 'It connects to a priority the buyer has confirmed.', 'It sounds more advanced than a competitor.'], 'b', 'Relevance comes from the buyer’s context, not the length of a feature list.'),
      q('b2b-value-case-q2', 'objections', 'The buyer asks for proof you do not have. What should you do?', ['Invent a typical customer result.', 'Avoid the question.', 'Explain the limit and propose a suitable evaluation.'], 'c', 'Credibility includes being honest about missing evidence.'),
      q('b2b-value-case-q3', 'objections', 'How should a hypothetical savings estimate be presented?', ['With its assumptions and a clear hypothetical label.', 'As a guaranteed result.', 'As an actual case study.'], 'a', 'An illustration is not observed customer evidence.')
    ]),
    lesson('b2b-value', 'b2b-incumbent', 'Explore an existing-provider objection', 'Clarify what works and whether a relevant gap remains.', ['objections'], [
      '“We already have a provider” may mean satisfaction, a contractual commitment, limited attention, or a wish to stop the call. Acknowledge the current arrangement and ask a single respectful question if the buyer is willing. Do not criticize an organization you know little about or imply that changing is automatically better.',
      'If their needs are met, accept that outcome. If they identify an unresolved issue, explore its importance before describing an alternative. A follow-up should answer the actual concern. Repeating a discount or a generic superiority claim does not establish fit.'
    ], ex('A business owner says they are happy with their current agency.', 'They cannot be doing a good job if you have not tried us.', 'It sounds like that relationship is working. Is there anything you would still like to improve, or is this simply not a priority?', 'The response acknowledges satisfaction and permits there to be no opportunity.'), exercise('Roleplay three meanings of “we already have someone”: satisfied, contracted, and not interested.', ['Acknowledge without attacking the incumbent.', 'Ask permission for one clarification.', 'Practice ending respectfully when there is no gap.']), [
      q('b2b-incumbent-q1', 'objections', 'What does an existing-provider statement always prove?', ['The current provider is ineffective.', 'The buyer is hiding the real objection.', 'Only that they describe an existing arrangement; its implications need clarification.'], 'c', 'Do not invent dissatisfaction or a hidden motive.'),
      q('b2b-incumbent-q2', 'objections', 'Which response is most constructive?', ['What is working well, and is anything still unresolved?', 'Your provider is probably overcharging.', 'Ignore it and present a discount.'], 'a', 'A relevant clarification respects the current arrangement.'),
      q('b2b-incumbent-q3', 'objections', 'The buyer says there is no gap and asks to stop. What next?', ['Keep searching for a weakness.', 'Acknowledge the request and end the call.', 'Schedule a meeting anyway.'], 'b', 'Respecting a clear refusal is part of responsible practice.')
    ])
  ]},
  { id: 'b2b-next-steps', market: 'b2b', title: 'Next steps and handoff', summary: 'Agree on a useful business action and document it accurately.', skillIds: ['next_step', 'discovery'], lessons: [
    lesson('b2b-next-steps', 'b2b-meeting', 'Invite a meeting with a purpose', 'Turn plausible fit into a specific, voluntary evaluation step.', ['next_step'], [
      'A meeting invitation should explain what will be accomplished, roughly how long it will take, and who should participate. Keep the step proportional to the buyer’s interest. The objective may be to verify one workflow rather than to conduct a full product demonstration.',
      'Ask for agreement before selecting a time. Confirm the purpose and any preparation the buyer accepts. A vague “I’ll send something” can be appropriate when requested, but it should not be recorded as a booked meeting. A refusal is information about fit or timing, not permission to pressure the person.'
    ], ex('An owner is unsure whether inquiry tracking would help.', 'Great, I put a demo on your calendar for tomorrow.', 'Would a fifteen-minute review of one fictional inquiry flow be useful? We could decide whether further evaluation is worthwhile.', 'The invitation has a limited purpose and asks rather than assumes.'), exercise('Write a next step with a purpose, duration, participants, and an explicit invitation.', ['Keep it proportionate to interest.', 'Ask before choosing a time.', 'State what remains undecided.']), [
      q('b2b-meeting-q1', 'next_step', 'Which invitation is specific and voluntary?', ['I booked a full demo for you.', 'Would fifteen minutes to review the workflow be useful?', 'We need to talk sometime.'], 'b', 'A clear purpose and a choice make the invitation easier to evaluate.'),
      q('b2b-meeting-q2', 'next_step', 'A buyer asks for a brochure. How should that be recorded?', ['As a closed deal.', 'As a confirmed meeting.', 'As a request for information unless another action was actually agreed.'], 'c', 'Record the action that occurred, not the outcome you hope for.'),
      q('b2b-meeting-q3', 'next_step', 'Why state the meeting’s purpose?', ['So both sides can judge whether the time is useful.', 'So the buyer cannot decline.', 'To imply that purchase approval is already given.'], 'a', 'The purpose supports informed agreement.')
    ]),
    lesson('b2b-next-steps', 'b2b-follow-up', 'Record facts and follow through', 'Write useful notes and an agreed follow-up without overstating commitment.', ['discovery', 'next_step'], [
      'After a call, record the business need as the buyer described it, unresolved questions, and the next action actually agreed. Separate direct statements from your interpretation. Store only information needed for that business purpose and follow the organization’s retention and access rules; this lesson does not establish a legal permission to contact someone.',
      'A follow-up should restate the agreed purpose, provide what you promised, and make correction easy. If the buyer asked not to be contacted, record and honor that preference through the proper company process. An accurate handoff helps the next colleague continue the conversation without pretending that interest is approval.'
    ], ex('A manager agreed to review a sample workflow with a colleague.', 'Decision-maker ready to buy; keep calling daily.', 'Interested in evaluating inquiry visibility. No purchase decision. Send the agreed sample; ask whether the colleague should join a fifteen-minute review.', 'The note distinguishes observed agreement from a sales forecast.'), exercise('Turn a fictional call into a factual three-part note: context, uncertainty, agreed action.', ['Label interpretations.', 'Include only relevant information.', 'Record contact preferences accurately.']), [
      q('b2b-follow-up-q1', 'discovery', 'Which note preserves an important distinction?', ['Interested in an evaluation; no purchase decision yet.', 'Interested, therefore closed.', 'Friendly tone, therefore approved budget.'], 'a', 'Interest, approval, and purchase are separate events.'),
      q('b2b-follow-up-q2', 'next_step', 'A buyer requests no further calls. What should happen?', ['Call from another number.', 'Honor and record the preference through the appropriate company process.', 'Treat it as a reminder to try a different pitch.'], 'b', 'A refusal is not an invitation to evade the preference.'),
      q('b2b-follow-up-q3', 'next_step', 'What belongs in an agreed follow-up?', ['Unrelated personal observations.', 'A commitment the buyer never made.', 'The promised information and a clear account of what remains open.'], 'c', 'A useful follow-up is accurate, relevant, and easy to correct.')
    ])
  ]},
  { id: 'b2c-outreach', market: 'b2c', title: 'Consumer-first outreach', summary: 'Start an honest, respectful conversation with an individual buyer.', skillIds: ['opening', 'objections'], lessons: [
    lesson('b2c-outreach', 'b2c-introduction', 'Identify the offer without disguising the call', 'Be clear about who is calling and why.', ['opening'], [
      'An individual should be able to understand whether a call is a sales conversation. Identify yourself and the business, give a brief reason, and ask whether they want to continue. Never imply a government connection, an existing appointment, or a required service when that is untrue. This practice is separate from checking the outreach permissions and rules that apply to a real campaign.',
      'Use plain language rather than jargon. A homeowner may care about a practical issue without wanting to discuss a product category. If it is inconvenient or unwanted, end politely or follow an agreed alternative. A clear beginning protects the person’s choice and avoids building the conversation on a misleading impression.'
    ], ex('A fictional home-maintenance company calls about an optional inspection service.', 'I’m calling about the inspection you are required to book.', 'I’m Alex from Cedar Home Care. We offer an optional maintenance inspection. Would you like a brief explanation, or should I let you go?', 'The improved version makes the sales purpose and optional nature clear.'), exercise('Explain a fictional consumer offer in two plain-language sentences.', ['Name the business and purpose.', 'Avoid implying a requirement or prior agreement.', 'Offer an easy way to decline.']), [
      q('b2c-introduction-q1', 'opening', 'An optional service should be described as what?', ['A mandatory inspection.', 'A service the buyer can choose to evaluate.', 'An appointment they already accepted.'], 'b', 'Do not create urgency through a false requirement.'),
      q('b2c-introduction-q2', 'opening', 'What should be clear at the beginning?', ['Every technical specification.', 'The seller’s private sales target.', 'Who is calling and the actual purpose.'], 'c', 'Identity and purpose let the person make an informed choice.'),
      q('b2c-introduction-q3', 'opening', 'Does a practice script establish legal outreach permission?', ['No; actual campaign permissions and rules must be checked separately.', 'Yes, if it includes a polite greeting.', 'Yes, if the number is publicly available.'], 'a', 'Training wording does not establish legal permission to contact someone.')
    ]),
    lesson('b2c-outreach', 'b2c-boundaries', 'Respect timing and a clear refusal', 'Respond to an individual’s preference without pressure or evasion.', ['opening', 'objections'], [
      '“Not now” and “not interested” do not mean the same thing, but neither authorizes pressure. Clarify a timing issue only if the person is willing. If they clearly ask to stop, acknowledge that request and follow the business’s process for honoring contact preferences. Do not switch numbers, hide your identity, or invent a deadline to keep attention.',
      'A respectful conversation can finish without an offer. Your practice goal is to recognize the difference between a question that helps the buyer and persistence that serves only the seller. If a follow-up is welcome, agree on the channel and purpose instead of assuming indefinite contact.'
    ], ex('A homeowner says they are getting too many sales calls.', 'That is why you need to hear mine before hanging up.', 'Understood. I’ll end the call. If you are asking us not to contact you again, I’ll record that through our process.', 'The response honors the preference without arguing or promising a process that does not exist.'), exercise('Practice responses to “I’m busy,” “send information,” and “do not call again.”', ['Do not treat all three as the same answer.', 'Confirm only what is needed.', 'End immediately when the choice is clear.']), [
      q('b2c-boundaries-q1', 'objections', 'A person clearly asks you to stop calling. What is appropriate?', ['Honor the request through the company’s process.', 'Try again from a different number.', 'Offer a discount before ending.'], 'a', 'A clear refusal is a boundary, not a negotiation prompt.'),
      q('b2c-boundaries-q2', 'opening', 'A person asks for information by email. What should you clarify?', ['Why they will not buy immediately.', 'What information and channel they actually want.', 'Whether you can call indefinitely afterward.'], 'b', 'Clarify a useful, limited next action rather than assuming broader permission.'),
      q('b2c-boundaries-q3', 'objections', 'What is an invented deadline used to prevent refusal?', ['A verified time-sensitive fact.', 'A neutral explanation.', 'Unsupported pressure that should not be used.'], 'c', 'Only describe a deadline when it is truthful and relevant.')
    ])
  ]},
  { id: 'b2c-needs', market: 'b2c', title: 'Consumer needs and fit', summary: 'Understand practical priorities and explain suitable trade-offs.', skillIds: ['discovery'], lessons: [
    lesson('b2c-needs', 'b2c-priorities', 'Ask about the buyer’s priorities', 'Learn what matters without inferring needs from personal characteristics.', ['discovery'], [
      'Ask about the task or situation relevant to the offer. An individual’s budget, available time, or desired outcome may shape fit, but do not assume those priorities from their age, accent, household type, or appearance. Give the person room to say that the problem does not exist or is not important to them.',
      'Ask one question at a time and follow the answer. Some details are unnecessary for an early conversation. Explain why a relevant detail is useful and allow the person not to share it. Sensitive information should not be collected simply to make a sales pitch feel more personalized.'
    ], ex('A fictional buyer is considering a home cleaning service.', 'People like you always want the cheapest package.', 'What would make a cleaning service useful to you: a particular task, a schedule, or something else?', 'The question lets the buyer define the priority without stereotyping.'), exercise('Write three questions about a household task that do not assume a problem or require sensitive information.', ['Ask about the task, not a stereotype.', 'Leave room for no need.', 'Remove unnecessary personal details.']), [
      q('b2c-priorities-q1', 'discovery', 'What should guide your understanding of a buyer’s priorities?', ['A stereotype about their age.', 'The priorities they describe.', 'The package with the highest commission.'], 'b', 'Use the person’s account rather than assumptions about a group.'),
      q('b2c-priorities-q2', 'discovery', 'When should you ask for a personal detail?', ['Whenever it might help personalize a pitch.', 'Only after assuming the answer.', 'When relevant and appropriate for the purpose, with a clear explanation.'], 'c', 'Data collection should be limited and purposeful.'),
      q('b2c-priorities-q3', 'discovery', 'The buyer says the task is already handled well. What next?', ['Recognize that there may be no unmet need.', 'Tell them they have misunderstood.', 'Invent another problem.'], 'a', 'Discovery can establish that there is no suitable opportunity.')
    ]),
    lesson('b2c-needs', 'b2c-tradeoffs', 'Explain fit and trade-offs plainly', 'Compare a limited set of options against the person’s stated priorities.', ['discovery', 'objections'], [
      'Once priorities are understood, explain the relevant options in comparable terms. State what each includes, what it excludes, and any conditions you actually know. A more expensive option is not automatically better for the person. Avoid creating an artificial choice between buying now and losing a benefit that was never substantiated.',
      'Check understanding without testing or embarrassing the buyer. Invite questions and correct ambiguity. If you cannot answer a specification, warranty, or scheduling question, verify it rather than improvising. A clear explanation helps someone decide whether an option fits; it does not require them to agree.'
    ], ex('A consumer values a predictable schedule more than extra features.', 'The premium package is best for everyone.', 'The standard option covers the tasks you named. The premium option adds two services you have not said you need. Would the standard schedule meet your priority?', 'The comparison follows the buyer’s priorities and states the additional trade-off.'), exercise('Compare two fictional options using the same three criteria and one limitation each.', ['Keep criteria comparable.', 'Name exclusions and conditions.', 'Ask what remains unclear.']), [
      q('b2c-tradeoffs-q1', 'discovery', 'Which option should you recommend?', ['The most expensive option every time.', 'The option that best fits the buyer’s stated priorities and relevant facts.', 'Whichever is easiest to pitch.'], 'b', 'A recommendation should be grounded in fit.'),
      q('b2c-tradeoffs-q2', 'objections', 'You do not know an important warranty term. What should you do?', ['Promise the broadest coverage.', 'Dismiss the question.', 'Verify it before making a claim.'], 'c', 'An unsupported answer creates a misleading expectation.'),
      q('b2c-tradeoffs-q3', 'discovery', 'Why explain exclusions?', ['So the buyer can understand the real trade-off.', 'To discourage every purchase.', 'To replace the price discussion.'], 'a', 'Exclusions are part of understanding what an offer actually provides.')
    ])
  ]},
  { id: 'b2c-trust', market: 'b2c', title: 'Price, trust, and questions', summary: 'Explain costs clearly and address concerns with evidence.', skillIds: ['objections'], lessons: [
    lesson('b2c-trust', 'b2c-price', 'Talk about the total commitment', 'Clarify the concern and explain known price components.', ['objections'], [
      'A price concern may be about affordability, comparison, uncertainty, or whether the service is worth the commitment. Ask a respectful clarification rather than assuming the person needs a discount. Explain known charges and conditions plainly, including recurring commitments or optional extras when those apply to the actual offer.',
      'Do not hide a charge to make a headline figure attractive or invent a payment option. If a detail has not been verified, say that it needs confirmation. This learning exercise does not provide financial advice or establish that an offer is affordable for a particular person.'
    ], ex('A consumer says a fictional monthly cleaning plan seems expensive.', 'It is basically free if you think about the time saved.', 'Is the concern the monthly commitment or whether the included tasks justify it? The listed monthly charge covers these tasks; I would need to confirm any additional fees before quoting.', 'The response explores the concern and avoids minimizing an actual cost.'), exercise('Explain a fictional offer’s base price, recurring commitment, optional items, and one unknown to verify.', ['Distinguish known and unverified charges.', 'Do not hide a recurring commitment.', 'Clarify the concern before proposing an alternative.']), [
      q('b2c-price-q1', 'objections', 'A buyer says the price is high. What is useful first?', ['Assume they cannot afford it.', 'Clarify what aspect of the price concerns them.', 'Automatically promise a discount.'], 'b', 'Different concerns require different truthful responses.'),
      q('b2c-price-q2', 'objections', 'How should a recurring charge be handled?', ['Hide it until after agreement.', 'Mention only the first payment.', 'Explain the commitment clearly when relevant to the offer.'], 'c', 'The buyer needs to understand the commitment they are considering.'),
      q('b2c-price-q3', 'objections', 'What should you do with an unverified fee?', ['Confirm it before presenting a complete quote.', 'Assume it is zero.', 'Invent a typical amount.'], 'a', 'A complete quote requires verified pricing facts.')
    ]),
    lesson('b2c-trust', 'b2c-proof', 'Answer skepticism without inventing proof', 'Distinguish evidence, opinion, and claims that need verification.', ['objections'], [
      'Skepticism is reasonable when a buyer is considering an unfamiliar business. Ask what would help them evaluate the offer. Share only evidence that exists and that you are permitted to use. A fictional example, an estimate, or your opinion should not be presented as a real testimonial, independent review, or guaranteed result.',
      'Acknowledge limits directly. If a buyer wants time to verify a claim or compare an alternative, that can be a sensible next step. Trust is weakened when a seller invents credentials or pressures someone to decide before checking important information.'
    ], ex('A consumer asks whether other customers have had good experiences.', 'Every customer loves us, and an expert certified this offer.', 'I can share the verified information our company makes available. I do not have a supported claim about every customer, and you should have time to review the details.', 'The improved response keeps evidence limits visible rather than borrowing invented authority.'), exercise('Audit a fictional pitch: mark each claim as verified fact, labeled example, opinion, or requiring confirmation.', ['Remove fabricated testimonials.', 'Do not imply expert endorsement without evidence.', 'Offer time to verify relevant claims.']), [
      q('b2c-proof-q1', 'objections', 'A fictional illustration is what kind of evidence?', ['An illustration that should be labeled, not a real testimonial.', 'A verified customer result.', 'Independent certification.'], 'a', 'An example can explain an idea without proving an outcome.'),
      q('b2c-proof-q2', 'objections', 'The buyer wants to verify an important claim. What is appropriate?', ['Create urgency to prevent the check.', 'Support a reasonable verification step.', 'Say that verification shows distrust.'], 'b', 'A considered decision can include independent checking.'),
      q('b2c-proof-q3', 'objections', 'When may you claim a professional endorsement?', ['When the offer feels professional.', 'When the AI suggests the phrase.', 'Only when a real, applicable endorsement can be supported and used appropriately.'], 'c', 'AI wording is not evidence of an endorsement.')
    ])
  ]},
  { id: 'b2c-next-steps', market: 'b2c', title: 'Decisions and follow-through', summary: 'Confirm the individual’s choice and provide a clear, accurate handoff.', skillIds: ['next_step'], lessons: [
    lesson('b2c-next-steps', 'b2c-choice', 'Offer a clear next step without pressure', 'Separate information, evaluation, and purchase decisions.', ['next_step'], [
      'A consumer may want a written quote, a comparison, or time to discuss a decision before making a purchase. Explain the next action in plain terms and ask whether it is useful. A request for a quote is not acceptance of a service. Avoid treating a friendly conversation as consent to a transaction.',
      'Summarize what is and is not being agreed, including any known obligation attached to the next action. If you are unsure whether a step has a charge or a cancellation condition, verify it before promising otherwise. A responsible close can be an informed decision to continue, wait, or decline.'
    ], ex('A homeowner is considering a fictional garden-maintenance service.', 'I’ll sign you up now and you can ask questions later.', 'Would a written quote be useful? It would let you review the listed work before deciding; I’ll confirm any conditions before asking you to proceed.', 'The improved invitation distinguishes receiving information from purchasing.'), exercise('Practice asking for a quote review, then respond to yes, later, and no.', ['Describe the exact next action.', 'Do not assume transaction consent.', 'State known obligations accurately.']), [
      q('b2c-choice-q1', 'next_step', 'A request for a quote means what?', ['A purchase has been authorized.', 'The person wants information to evaluate.', 'Future contact is unlimited.'], 'b', 'A quote request is an evaluation step, not a completed transaction.'),
      q('b2c-choice-q2', 'next_step', 'You do not know whether a next step has a fee. What next?', ['Promise that it is free.', 'Avoid mentioning it.', 'Verify the condition before asking the person to commit.'], 'c', 'Do not make an unsupported promise about an obligation.'),
      q('b2c-choice-q3', 'next_step', 'Which outcome can be a responsible close?', ['A clear, informed decision to proceed, wait, or decline.', 'Only an immediate purchase.', 'Agreement obtained through a fabricated deadline.'], 'a', 'The goal is an informed choice, not agreement at any cost.')
    ]),
    lesson('b2c-next-steps', 'b2c-handoff', 'Confirm expectations and contact preferences', 'Follow through on the actual agreement and make correction easy.', ['next_step', 'discovery'], [
      'A useful handoff states the agreed service or information, who will do what next, and the relevant timing. Repeat back important details so the buyer can correct a misunderstanding. Do not fill a gap with an assumption about access, attendance, payment, or another household member’s agreement.',
      'Record the person’s relevant contact preference and the action you promised. Use the business’s actual process for questions, changes, and complaints rather than inventing a support policy. Follow-up should help fulfill the agreement, not repeatedly reopen a choice the person already declined.'
    ], ex('A buyer asked for a written estimate before discussing an appointment.', 'Appointment confirmed; arrive whenever convenient.', 'You asked for the estimate first, and no appointment is booked. I’ll send the listed information through the channel we agreed, then you can decide whether to discuss scheduling.', 'The handoff preserves the actual order and avoids inventing permission to attend.'), exercise('Write a short confirmation of a fictional conversation with one unresolved detail clearly marked.', ['Separate agreed facts from open questions.', 'Confirm timing and channel.', 'Provide only the support process you actually know.']), [
      q('b2c-handoff-q1', 'next_step', 'What should a confirmation reflect?', ['What the seller hopes will happen.', 'The agreement actually made and remaining questions.', 'The most convenient assumption.'], 'b', 'A confirmation should make misunderstanding easier to correct.'),
      q('b2c-handoff-q2', 'discovery', 'A household member’s agreement is unknown. What should you do?', ['Assume it has been given.', 'Record it as a completed approval.', 'Clarify it when relevant rather than inventing consent.'], 'c', 'Do not infer another person’s agreement.'),
      q('b2c-handoff-q3', 'next_step', 'What support instructions should be provided?', ['The business’s verified process, with unknowns identified.', 'A policy invented to reassure the buyer.', 'An unrelated personal contact.'], 'a', 'A handoff should not create an unsupported policy or expectation.')
    ])
  ]}
];

const DIAGNOSTIC = [
  q('diagnostic-preparation', 'opening', 'A prospect’s public page suggests a possible use for your service. What is the best preparation?', ['Treat the possible issue as a verified loss.', 'Separate the public fact from a hypothesis and prepare a question.', 'Gather unrelated personal information.'], 'b', 'Prepare a relevant hypothesis that the buyer can confirm or reject.'),
  q('diagnostic-permission', 'opening', 'An unexpected call reaches someone who is busy. What should an opening allow?', ['A genuine choice to continue or decline.', 'No opportunity to interrupt the pitch.', 'The impression that a meeting was already agreed.'], 'a', 'An honest opening identifies purpose and respects the person’s attention.'),
  q('diagnostic-process', 'discovery', 'Which question is most useful before recommending an offer?', ['You want to improve everything, correct?', 'Would you like to purchase today?', 'How do you currently handle the task related to this offer?'], 'c', 'Understanding the existing process makes a recommendation more relevant.'),
  q('diagnostic-followup', 'discovery', 'A buyer describes a specific difficulty. What is a useful follow-up?', ['Ignore it and list features.', 'Ask what happens in that situation and whether it matters to their priority.', 'Declare a financial impact without data.'], 'b', 'Follow the actual answer and avoid inventing its impact.'),
  q('diagnostic-decision', 'discovery', 'A business contact expresses interest. What still needs clarification?', ['How a decision like this is evaluated and who participates.', 'Nothing; interest is approval.', 'Whether their title sounds senior enough.'], 'a', 'Interest does not establish an approval process or a purchase decision.'),
  q('diagnostic-objection', 'objections', 'A buyer says the offer is expensive. What is useful first?', ['Immediately reduce the price.', 'Tell them they cannot afford to wait.', 'Clarify what part of the cost or value concerns them.'], 'c', 'A clarification helps distinguish affordability, comparison, and uncertainty.'),
  q('diagnostic-evidence', 'objections', 'You are asked for a customer result that you cannot verify. What should you do?', ['Invent a representative success story.', 'Explain the evidence limit and propose a suitable way to evaluate the offer.', 'Use an AI-generated testimonial as proof.'], 'b', 'An AI-generated statement is not evidence of a real customer outcome.'),
  q('diagnostic-refusal', 'objections', 'A person clearly asks you to stop the sales conversation. What is appropriate?', ['End respectfully and follow the appropriate contact-preference process.', 'Try a more urgent pitch.', 'Pretend the connection was interrupted and call again.'], 'a', 'A clear refusal should be respected rather than evaded.'),
  q('diagnostic-nextstep', 'next_step', 'What makes a next-step invitation useful?', ['A calendar booking made without asking.', 'A vague promise to follow up somehow.', 'A clear purpose and an explicit choice about the action.'], 'c', 'A useful next step explains what will happen and asks for agreement.'),
  q('diagnostic-record', 'next_step', 'Someone asks for a written quote. What should the record say?', ['The deal is closed.', 'A quote was requested; no purchase is established.', 'The buyer agreed to every future contact.'], 'b', 'Record the action that actually occurred.')
];

const LESSONS = new Map(COURSES.flatMap(course => course.lessons.map(item => [item.id, item])));
const publicQuestion = ({ correctOptionId, explanation, ...question }) => clone(question);
const publicLesson = item => ({ ...clone(item), quiz: { requiredCorrect: item.quiz.requiredCorrect, questions: item.quiz.questions.map(publicQuestion) } });

export function learningCatalog() {
  return {
    version: 1, notice: NOTICE, skills: SKILLS.map(({ id, label }) => ({ id, label })),
    skillLabels: SKILL_LABELS, callTypes: Object.fromEntries(Object.entries(CALL_TYPES).map(([id, entry]) => [id, { label: entry.label, markets: [...entry.markets] }])),
    profileOptions: {
      markets: [{ id: 'b2b', label: 'Selling to businesses' }, { id: 'b2c', label: 'Selling to individuals' }, { id: 'retail', label: 'Retail and customer service' }],
      experiences: [{ id: 'new', label: 'New to sales' }, { id: 'some', label: 'Some sales experience' }, { id: 'experienced', label: 'Experienced in sales' }],
      roles: [{ id: 'individual', label: 'Independent seller' }, { id: 'founder', label: 'Founder or owner' }, { id: 'sales_rep', label: 'Sales representative' }, { id: 'team_lead', label: 'Team lead or manager' }],
      weeklyPracticeGoal: { min: 1, max: 14, default: 3 },
    },
    diagnostic: { id: 'academy-diagnostic-v1', title: 'Sales knowledge check', notice: 'Ten original knowledge questions. This checks the supplied concepts, not your real-call ability.', questions: DIAGNOSTIC.map(publicQuestion) },
    courses: COURSES.map(course => ({ ...clone(course), draft: true, estimatedMinutes: course.lessons.reduce((sum, item) => sum + item.estimatedMinutes, 0), lessons: course.lessons.map(publicLesson) })),
  };
}

export function createAcademyLearning() {
  return { version: 1, onboarding: { market: null, role: '', industry: '', experience: null, goals: [], weeklyPracticeGoal: 3, completedAt: null }, diagnostic: null, lessonProgress: {}, reviewedCallIds: [], scheduledReviews: [], practiceEvents: [] };
}

function text(value, cap, fallback = '') {
  return typeof value === 'string' && value.length <= cap && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value) ? value.trim() : fallback;
}
function timestamp(value) {
  if (typeof value !== 'string' || value.length > 32 || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}
function clock(value = new Date()) {
  const result = value instanceof Date ? (Number.isFinite(value.getTime()) ? value.toISOString() : null) : timestamp(value);
  if (!result) fail('Use a valid learning timestamp.');
  return result;
}
function fullState(state) { if (!plain(state)) fail('The learning workspace could not be read.'); return state; }
function normalizeAnswers(answers, questions, strict = false) {
  if (!plain(answers) || Object.keys(answers).length !== questions.length || Object.keys(answers).some(id => !questions.some(question => question.id === id))) {
    if (strict) fail('Answer every question once using the listed choices.');
    return null;
  }
  const normalized = {};
  for (const question of questions) {
    if (typeof answers[question.id] !== 'string' || !question.options.some(option => option.id === answers[question.id])) {
      if (strict) fail('Choose one listed answer for each question.');
      return null;
    }
    normalized[question.id] = answers[question.id];
  }
  return normalized;
}
function grade(questions, answers) {
  const feedback = questions.map(question => ({ questionId: question.id, selectedOptionId: answers[question.id], correctOptionId: question.correctOptionId, correct: answers[question.id] === question.correctOptionId, explanation: question.explanation }));
  const correctCount = feedback.filter(item => item.correct).length;
  return { correctCount, total: questions.length, percentage: Math.round(correctCount / questions.length * 100), feedback };
}
function diagnosticResult(answers) {
  const result = grade(DIAGNOSTIC, answers);
  const skillBreakdown = SKILLS.map(skill => {
    const ids = DIAGNOSTIC.filter(question => question.skillId === skill.id).map(question => question.id);
    return { skillId: skill.id, correctCount: result.feedback.filter(item => ids.includes(item.questionId) && item.correct).length, total: ids.length };
  });
  const gaps = skillBreakdown.filter(item => item.correctCount < item.total).map(item => item.skillId);
  return { ...result, notice: 'Knowledge-check answers only; these do not rate observed call skills.', skillBreakdown, recommendedCourseIds: COURSES.filter(course => course.skillIds.some(id => gaps.includes(id))).map(course => course.id) };
}
function progressDefault() { return { readAt: null, completedAt: null, attempts: 0, quizPassed: false, bestCorrect: 0, lastQuiz: null, exerciseResponse: null }; }

/** Upgrade old workspaces conservatively; never infer completed courses or knowledge answers. */
export function normalizeAcademyLearning(value) {
  const output = createAcademyLearning();
  if (!plain(value) || value.version !== 1) return output;
  const input = plain(value.onboarding) ? value.onboarding : {};
  output.onboarding = { market: ['b2b', 'b2c', 'retail'].includes(input.market) ? input.market : null, role: text(input.role, 80), industry: text(input.industry, 120), experience: ['new', 'some', 'experienced'].includes(input.experience) ? input.experience : null, goals: Array.isArray(input.goals) ? [...new Set(input.goals.slice(0, 4).filter(id => SKILL_IDS.has(id)))] : [], weeklyPracticeGoal: Number.isInteger(input.weeklyPracticeGoal) && input.weeklyPracticeGoal >= 1 && input.weeklyPracticeGoal <= 14 ? input.weeklyPracticeGoal : 3, completedAt: timestamp(input.completedAt) };
  if (!output.onboarding.market || !output.onboarding.role || !output.onboarding.experience || !output.onboarding.goals.length) output.onboarding.completedAt = null;
  if (plain(value.diagnostic)) {
    const answers = normalizeAnswers(value.diagnostic.answers, DIAGNOSTIC), completedAt = timestamp(value.diagnostic.completedAt);
    if (answers && completedAt) output.diagnostic = { completedAt, answers, result: diagnosticResult(answers) };
  }
  for (const item of LESSONS.values()) {
    const saved = plain(value.lessonProgress) && own(value.lessonProgress, item.id) ? value.lessonProgress[item.id] : null;
    if (!plain(saved)) continue;
    const progress = progressDefault();
    progress.readAt = timestamp(saved.readAt);
    progress.attempts = Number.isInteger(saved.attempts) && saved.attempts >= 0 ? Math.min(saved.attempts, 1000) : 0;
    const quiz = plain(saved.lastQuiz) ? saved.lastQuiz : null;
    const answers = quiz ? normalizeAnswers(quiz.answers, item.quiz.questions) : null;
    const submittedAt = quiz ? timestamp(quiz.submittedAt) : null;
    const bestCorrect = Number.isInteger(saved.bestCorrect) && saved.bestCorrect >= 0 && saved.bestCorrect <= item.quiz.questions.length ? saved.bestCorrect : 0;
    if (answers && submittedAt) {
      const graded = grade(item.quiz.questions, answers);
      progress.bestCorrect = Math.max(bestCorrect, graded.correctCount);
      progress.quizPassed = progress.bestCorrect >= item.quiz.requiredCorrect && saved.quizPassed === true;
      if (graded.correctCount >= item.quiz.requiredCorrect) progress.quizPassed = true;
      progress.lastQuiz = { submittedAt, answers, result: { lessonId: item.id, ...graded, requiredCorrect: item.quiz.requiredCorrect, passed: graded.correctCount >= item.quiz.requiredCorrect } };
    }
    if (progress.readAt && progress.quizPassed) progress.completedAt = timestamp(saved.completedAt);
    if (progress.lastQuiz) { progress.lastQuiz.result.quizPassed = progress.quizPassed; progress.lastQuiz.result.completed = Boolean(progress.completedAt); }
    if (plain(saved.exerciseResponse) && typeof saved.exerciseResponse.text === 'string' && saved.exerciseResponse.text.length <= 4000) progress.exerciseResponse = { text: text(saved.exerciseResponse.text, 4000), updatedAt: timestamp(saved.exerciseResponse.updatedAt) };
    output.lessonProgress[item.id] = progress;
  }
  output.reviewedCallIds = Array.isArray(value.reviewedCallIds) ? [...new Set(value.reviewedCallIds.slice(-MAX_CALLS).filter(id => typeof id === 'string' && idPattern.test(id)))] : [];
  output.scheduledReviews = (Array.isArray(value.scheduledReviews) ? value.scheduledReviews : []).slice(-MAX_REVIEWS).filter(item => plain(item) && typeof item.id === 'string' && item.id.length <= 220 && SKILL_IDS.has(item.skillId) && ['targeted', 'strength_review'].includes(item.kind) && [1, 3, 7].includes(item.intervalDays) && timestamp(item.dueAt) && typeof item.sourceSessionId === 'string' && idPattern.test(item.sourceSessionId)).map(item => ({ id: item.id, skillId: item.skillId, kind: item.kind, intervalDays: item.intervalDays, dueAt: timestamp(item.dueAt), sourceSessionId: item.sourceSessionId, completedAt: timestamp(item.completedAt), completedBySessionId: typeof item.completedBySessionId === 'string' && idPattern.test(item.completedBySessionId) ? item.completedBySessionId : null }));
  output.practiceEvents = (Array.isArray(value.practiceEvents) ? value.practiceEvents : []).slice(-MAX_CALLS).filter(item => plain(item) && typeof item.id === 'string' && idPattern.test(item.id) && timestamp(item.at) && Array.isArray(item.skillIds)).map(item => ({ id: item.id, at: timestamp(item.at), skillIds: [...new Set(item.skillIds.filter(id => SKILL_IDS.has(id)))].slice(0, 4), lessonId: LESSONS.has(item.lessonId) ? item.lessonId : null }));
  return output;
}

export function updateLearningProfile(state, input, now) {
  fullState(state);
  if (!plain(input) || Object.keys(input).some(key => !['market', 'role', 'industry', 'experience', 'goals', 'weeklyPracticeGoal'].includes(key))) fail('Use the listed learner-profile fields.');
  const learning = normalizeAcademyLearning(state.academyLearning), merged = { ...learning.onboarding, ...input };
  if (!['b2b', 'b2c', 'retail'].includes(merged.market) || !['new', 'some', 'experienced'].includes(merged.experience)) fail('Choose a market and experience level.');
  if (typeof merged.role !== 'string' || !merged.role.trim() || merged.role.length > 80 || typeof merged.industry !== 'string' || merged.industry.length > 120 || /[\x00-\x1f]/.test(merged.role + merged.industry)) fail('Use a role under 80 characters and an industry under 120 characters.');
  if (!Array.isArray(merged.goals) || merged.goals.length < 1 || merged.goals.length > 4 || new Set(merged.goals).size !== merged.goals.length || merged.goals.some(id => !SKILL_IDS.has(id))) fail('Choose one to four different practice skills.');
  if (!Number.isInteger(merged.weeklyPracticeGoal) || merged.weeklyPracticeGoal < 1 || merged.weeklyPracticeGoal > 14) fail('Choose a weekly goal between one and fourteen practices.');
  learning.onboarding = { market: merged.market, role: merged.role.trim(), industry: merged.industry.trim(), experience: merged.experience, goals: [...merged.goals], weeklyPracticeGoal: merged.weeklyPracticeGoal, completedAt: learning.onboarding.completedAt ?? clock(now) };
  return { ...state, academyLearning: learning };
}

export function submitDiagnostic(state, input = {}, now) {
  fullState(state);
  if (!plain(input)) fail('Use a knowledge-check answer object.');
  const { answers } = input;
  const normalized = normalizeAnswers(answers, DIAGNOSTIC, true), learning = normalizeAcademyLearning(state.academyLearning);
  if (learning.diagnostic && JSON.stringify(learning.diagnostic.answers) === JSON.stringify(normalized)) return { state, result: clone(learning.diagnostic.result) };
  const result = diagnosticResult(normalized);
  learning.diagnostic = { completedAt: clock(now), answers: normalized, result: clone(result) };
  return { state: { ...state, academyLearning: learning }, result };
}

function knownLesson(id) { const item = typeof id === 'string' ? LESSONS.get(id) : null; if (!item) fail('This lesson could not be found.', 'ACADEMY_NOT_FOUND'); return item; }
export function submitQuiz(state, input = {}, now) {
  fullState(state);
  if (!plain(input)) fail('Use a lesson quiz answer object.');
  const { lessonId, answers } = input;
  const item = knownLesson(lessonId), normalized = normalizeAnswers(answers, item.quiz.questions, true), learning = normalizeAcademyLearning(state.academyLearning);
  const progress = learning.lessonProgress[item.id] ?? progressDefault();
  if (progress.lastQuiz && JSON.stringify(progress.lastQuiz.answers) === JSON.stringify(normalized)) {
    return { state, result: { ...clone(progress.lastQuiz.result), completed: Boolean(progress.completedAt), quizPassed: progress.quizPassed } };
  }
  const graded = grade(item.quiz.questions, normalized), at = clock(now), passed = graded.correctCount >= item.quiz.requiredCorrect;
  progress.attempts = Math.min(progress.attempts + 1, 1000);
  progress.bestCorrect = Math.max(progress.bestCorrect, graded.correctCount);
  progress.quizPassed ||= passed;
  if (progress.readAt && progress.quizPassed) progress.completedAt ??= at;
  const result = { lessonId: item.id, ...graded, requiredCorrect: item.quiz.requiredCorrect, passed, quizPassed: progress.quizPassed, completed: Boolean(progress.completedAt) };
  progress.lastQuiz = { submittedAt: at, answers: normalized, result: clone(result) };
  learning.lessonProgress[item.id] = progress;
  return { state: { ...state, academyLearning: learning }, result };
}

export function completeLesson(state, input = {}, now) {
  fullState(state);
  if (!plain(input)) fail('Use a lesson completion object.');
  const { lessonId, reflection } = input;
  const item = knownLesson(lessonId), learning = normalizeAcademyLearning(state.academyLearning), progress = learning.lessonProgress[item.id] ?? progressDefault();
  if (reflection !== undefined && (typeof reflection !== 'string' || reflection.length > 4000 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(reflection))) fail('Keep exercise notes to 4,000 readable characters or less.');
  const at = clock(now);
  progress.readAt ??= at;
  if (reflection !== undefined && progress.exerciseResponse?.text !== reflection.trim()) progress.exerciseResponse = { text: reflection.trim(), updatedAt: at };
  if (progress.quizPassed) progress.completedAt ??= at;
  if (progress.lastQuiz) { progress.lastQuiz.result.completed = Boolean(progress.completedAt); progress.lastQuiz.result.quizPassed = progress.quizPassed; }
  learning.lessonProgress[item.id] = progress;
  const result = { lessonId: item.id, read: true, completed: Boolean(progress.completedAt), quizRequired: !progress.quizPassed, quizPassed: progress.quizPassed, reflectionSaved: reflection !== undefined };
  return { state: { ...state, academyLearning: learning }, result };
}

function eligibleCall(session) {
  if (!plain(session) || typeof session.id !== 'string' || !idPattern.test(session.id) || session.mode !== 'live' || session.status !== 'complete' || !plain(session.assessment) || session.assessment.illustrative === true || session.assessment.transcriptionConcern !== false || session.transcriptionConcern === true || session.transcriptionUncertain === true || !Array.isArray(session.transcript) || session.transcript.length > 500 || session.transcript.some(turn => turn?.unclear === true || turn?.uncertain === true || turn?.transcriptionConcern === true) || session.transcript.reduce((sum, turn) => sum + (typeof turn?.text === 'string' ? turn.text.length : 0), 0) > 100000) return false;
  if (!Array.isArray(session.assessment.skills) || session.assessment.skills.length !== 4 || session.assessment.skills.some(item => !plain(item) || !SKILL_IDS.has(item.skillId) || !STATUSES.has(item.status))) return false;
  if (session.transcript.filter(turn => turn?.role === 'learner' && typeof turn.text === 'string' && turn.text.trim()).length < 2) return false;
  const checked = validateAssessment(session.assessment, { transcript: session.transcript });
  return checked.valid && !checked.retryRecommended;
}

const PRACTICE_POINTS = Object.freeze({ needs_practice: 0, developing: 1, demonstrated: 2 });
const PRACTICE_SCORE_METHOD = 'Equal weight: needs practice = 0, developing = 1, demonstrated = 2. When all four skills have usable observations, round their total points / 8 × 100. Missing observations are not failures and prevent a numeric score.';
const PRACTICE_SCORE_NOTICE = 'Prototype practice rubric, not a revenue forecast.';
function scorePracticeStatuses(statuses) {
  const observed = statuses.filter(status => own(PRACTICE_POINTS, status));
  return {
    score: observed.length === SKILLS.length ? Math.round(observed.reduce((sum, status) => sum + PRACTICE_POINTS[status], 0) / (SKILLS.length * 2) * 100) : null,
    observedSkills: observed.length,
    totalSkills: SKILLS.length,
    method: PRACTICE_SCORE_METHOD,
    notice: PRACTICE_SCORE_NOTICE,
  };
}

/** A transparent formative rubric, calculated only from validated call evidence.
 * No quiz, self-reported outcome, or model-provided aggregate enters this score.
 */
export function callPracticeScore(session) {
  return scorePracticeStatuses(eligibleCall(session) ? session.assessment.skills.map(skill => skill.status) : []);
}

function callAt(session) { return timestamp(session.updatedAt) ?? timestamp(session.liveCall?.endedAt) ?? timestamp(session.createdAt); }
function realCalls(sessions, now) {
  if (!Array.isArray(sessions) || sessions.length > MAX_CALLS) fail('The saved practice history exceeds this prototype’s learning limit.');
  const limit = Date.parse(now), seen = new Set();
  return sessions.filter(session => {
    if (!eligibleCall(session) || seen.has(session.id) || !callAt(session) || Date.parse(callAt(session)) > limit) return false;
    seen.add(session.id); return true;
  }).sort((a, b) => callAt(a).localeCompare(callAt(b)) || a.id.localeCompare(b.id));
}

export function recordAcademyCall(state, session, now) {
  fullState(state);
  if (!eligibleCall(session)) return state;
  const at = callAt(session) ?? clock(now), learning = normalizeAcademyLearning(state.academyLearning);
  if (learning.reviewedCallIds.includes(session.id)) return state;
  const observations = session.assessment.skills.filter(item => item.status !== 'not_observed');
  if (!observations.length) return state;
  for (const review of learning.scheduledReviews) if (!review.completedAt && Date.parse(review.dueAt) <= Date.parse(at) && observations.some(item => item.skillId === review.skillId)) { review.completedAt = at; review.completedBySessionId = session.id; }
  const focus = observations.find(item => item.skillId === session.focusSkill) ?? observations.find(item => item.skillId === session.assessment.prioritySkillId) ?? observations.find(item => item.status !== 'demonstrated') ?? observations[0];
  const schedules = [{ skillId: focus.skillId, intervals: [1, 3, 7], kind: focus.status === 'demonstrated' ? 'strength_review' : 'targeted' }, ...observations.filter(item => item.skillId !== focus.skillId && item.status === 'demonstrated').map(item => ({ skillId: item.skillId, intervals: [7], kind: 'strength_review' }))].filter(schedule => !learning.practiceEvents.some(event => Date.parse(event.at) > Date.parse(at) && event.skillIds.includes(schedule.skillId)));
  const rescheduled = new Set(schedules.map(item => item.skillId));
  learning.scheduledReviews = learning.scheduledReviews.filter(item => item.completedAt || !rescheduled.has(item.skillId));
  for (const schedule of schedules) for (const intervalDays of schedule.intervals) learning.scheduledReviews.push({ id: `${session.id}:${schedule.skillId}:${intervalDays}`, skillId: schedule.skillId, kind: schedule.kind, intervalDays, dueAt: new Date(Date.parse(at) + intervalDays * DAY).toISOString(), sourceSessionId: session.id, completedAt: null, completedBySessionId: null });
  learning.scheduledReviews = learning.scheduledReviews.slice(-MAX_REVIEWS);
  learning.reviewedCallIds = [...learning.reviewedCallIds, session.id].slice(-MAX_CALLS);
  learning.practiceEvents = [...learning.practiceEvents, { id: session.id, at, skillIds: observations.map(item => item.skillId), lessonId: LESSONS.has(session.learningLessonId) ? session.learningLessonId : null }].slice(-MAX_CALLS);
  return { ...state, academyLearning: learning };
}

export function recommendDifficulty(state, sessions = state?.sessions ?? [], { focusSkill, manualDifficulty, now } = {}) {
  fullState(state);
  if (focusSkill !== undefined && focusSkill !== null && !SKILL_IDS.has(focusSkill)) fail('Choose a known practice skill.');
  if (manualDifficulty !== undefined && !['beginner', 'intermediate', 'advanced'].includes(manualDifficulty)) fail('Choose a listed practice difficulty.');
  if (manualDifficulty !== undefined) return { difficulty: manualDifficulty, source: 'manual', focusSkill: focusSkill ?? null, reason: 'You selected this practice difficulty.' };
  const calls = realCalls(sessions, clock(now));
  const focus = focusSkill ?? calls.at(-1)?.assessment.skills.find(item => ['needs_practice', 'developing'].includes(item.status))?.skillId ?? null;
  const observations = focus ? calls.flatMap(call => call.assessment.skills.filter(item => item.skillId === focus && item.status !== 'not_observed')).slice(-2) : [];
  if (observations.length < 2) return { difficulty: 'intermediate', source: 'automatic', focusSkill: focus, reason: 'Use a balanced starting challenge until two usable observations of this skill are available.' };
  const difficulty = observations.every(item => item.status === 'demonstrated') ? 'advanced' : observations.some(item => item.status === 'needs_practice') ? 'beginner' : 'intermediate';
  return { difficulty, source: 'automatic', focusSkill: focus, reason: difficulty === 'advanced' ? 'Two recent usable observations demonstrated this skill; try a more demanding buyer.' : difficulty === 'beginner' ? 'A recent usable observation identified a practice need; create more room to apply the skill.' : 'Keep a balanced challenge while building consistency across this skill.' };
}

function durationSeconds(call) {
  const start = timestamp(call.liveCall?.startedAt), end = timestamp(call.liveCall?.endedAt);
  if (!start || !end) return null;
  const value = (Date.parse(end) - Date.parse(start)) / 1000;
  return value >= 0 && value <= 1200 ? value : null;
}
function dayString(at) { return at.slice(0, 10); }
function streaks(days, now) {
  const sorted = [...new Set(days)].sort(), today = dayString(now), yesterday = dayString(new Date(Date.parse(now) - DAY).toISOString());
  let longest = 0, run = 0, previous;
  for (const date of sorted) { run = previous && Date.parse(date) - Date.parse(previous) === DAY ? run + 1 : 1; longest = Math.max(longest, run); previous = date; }
  let current = 0;
  if (sorted.at(-1) === today || sorted.at(-1) === yesterday) for (let index = sorted.length - 1; index >= 0; index--) { if (index < sorted.length - 1 && Date.parse(sorted[index + 1]) - Date.parse(sorted[index]) !== DAY) break; current++; }
  return { currentDays: current, longestDays: longest, calendarBasis: 'UTC' };
}

/** Reviews of the learner's own real calls (saved on personal call sources), oldest first. A review with a transcription concern never counts. */
function realCallReviews(state, at) {
  const sources = Array.isArray(state?.academyLibrary?.callSources) ? state.academyLibrary.callSources.slice(0, 50) : [];
  return sources.filter(call => plain(call) && typeof call.id === 'string' && plain(call.skillReview) && call.skillReview.transcriptionConcern !== true && Array.isArray(call.skillReview.skills) && call.skillReview.skills.length === SKILLS.length && call.skillReview.skills.every(item => plain(item) && SKILL_IDS.has(item.skillId) && STATUSES.has(item.status)))
    .map(call => {
      const review = call.skillReview, date = /^\d{4}-\d{2}-\d{2}$/.test(review.callDate || '') ? `${review.callDate}T12:00:00.000Z` : timestamp(review.reviewedAt);
      return { callSourceId: call.id, title: String(call.title || 'Real call').slice(0, 120), date, prioritySkillId: SKILL_IDS.has(review.prioritySkillId) ? review.prioritySkillId : null, skills: review.skills.map(item => ({ skillId: item.skillId, status: item.status })) };
    })
    .filter(review => review.date && Date.parse(review.date) <= Date.parse(at) + DAY)
    .sort((a, b) => a.date.localeCompare(b.date) || a.callSourceId.localeCompare(b.callSourceId));
}
const TREND_POINTS = Object.freeze({ needs_practice: 0, developing: 1, demonstrated: 2 });
/** Compares the two most recent observations with the two before them. Fewer than three observations is not a trend. */
function skillTrend(statuses) {
  if (statuses.length < 3) return null;
  const average = list => list.reduce((sum, status) => sum + TREND_POINTS[status], 0) / list.length;
  const change = average(statuses.slice(-2)) - average(statuses.slice(-4, -2));
  return change > 0.25 ? 'improving' : change < -0.25 ? 'slipping' : 'steady';
}

export function learningDashboard(state, sessions = state?.sessions ?? [], now) {
  fullState(state);
  const at = clock(now), calls = realCalls(sessions, at);
  let reconciled = state;
  for (const call of calls) reconciled = recordAcademyCall(reconciled, call, callAt(call));
  const learning = normalizeAcademyLearning(reconciled.academyLearning), callIds = new Set(calls.map(call => call.id)), reviews = realCallReviews(state, at);
  const skillSignals = SKILLS.map(skill => {
    const observations = calls.flatMap(call => call.assessment.skills.filter(item => item.skillId === skill.id && item.status !== 'not_observed'));
    const latestStatus = observations.at(-1)?.status ?? 'not_observed', demonstratedCount = observations.filter(item => item.status === 'demonstrated').length;
    // Practice and the learner's reviewed real calls form one dated history per skill, so progress and slips show across both.
    const history = [...calls.flatMap(call => call.assessment.skills.filter(item => item.skillId === skill.id && item.status !== 'not_observed').map(item => ({ date: callAt(call), status: item.status, source: 'practice' }))), ...reviews.flatMap(review => review.skills.filter(item => item.skillId === skill.id && item.status !== 'not_observed').map(item => ({ date: review.date, status: item.status, source: 'real_call' })))].sort((a, b) => a.date.localeCompare(b.date));
    const realCall = history.filter(item => item.source === 'real_call');
    return { skillId: skill.id, label: skill.label, trend: skillTrend(history.map(item => item.status)), history: history.slice(-8), latestSource: history.at(-1)?.source ?? null, latestEvidenceStatus: history.at(-1)?.status ?? 'not_observed', realCall: { observedCount: realCall.length, latestStatus: realCall.at(-1)?.status ?? 'not_observed' }, latestStatus, bestStatus: demonstratedCount ? 'demonstrated' : observations.some(item => item.status === 'developing') ? 'developing' : observations.length ? 'needs_practice' : 'not_observed', observedCount: observations.length, demonstratedCount, recentStatuses: observations.slice(-2).map(item => item.status), needsReview: demonstratedCount > 0 && latestStatus !== 'demonstrated' };
  });
  const observedSkillCount = skillSignals.filter(item => item.observedCount).length, repeatDemonstratedSkillCount = skillSignals.filter(item => item.recentStatuses.length === 2 && item.recentStatuses.every(status => status === 'demonstrated')).length;
  const readiness = { label: !observedSkillCount ? 'No call evidence yet' : observedSkillCount < 4 || skillSignals.some(item => item.observedCount < 2) ? 'Gathering practice evidence' : repeatDemonstratedSkillCount >= 3 ? 'Showing more consistency' : 'Building consistency', provisional: true, calibrated: false, basis: 'Observed, transcript-checked practice only. This is an uncalibrated practice signal, not a forecast or certification.', realCallBasis: reviews.length ? `Skill trends also include ${reviews.length} of your own real call${reviews.length === 1 ? '' : 's'}, reviewed with the same rubric. Real calls are not part of the practice score.` : null, observedSkillCount, repeatDemonstratedSkillCount, skills: skillSignals };
  const practiceScore = { ...scorePracticeStatuses(skillSignals.map(item => item.latestStatus)), evidenceLevel: skillSignals.some(item => item.observedCount < 2) ? 'limited' : 'forming', basis: 'Latest usable observation of each skill across saved practice calls.' };
  const practiceScoreTrend = calls.map(session => {
    const { score, observedSkills, totalSkills } = callPracticeScore(session);
    return { sessionId: session.id, date: callAt(session), score, observedSkills, totalSkills };
  });
  const courseProgress = COURSES.map(course => {
    const lessons = course.lessons.map(item => {
      const saved = learning.lessonProgress[item.id];
      return { lessonId: item.id, read: Boolean(saved?.readAt), quizPassed: saved?.quizPassed === true, completed: Boolean(saved?.completedAt && saved?.readAt && saved?.quizPassed), bestCorrect: saved?.bestCorrect ?? 0, totalQuestions: item.quiz.questions.length };
    });
    const completedLessons = lessons.filter(item => item.completed).length;
    return { courseId: course.id, market: course.market, title: course.title, completedLessons, totalLessons: lessons.length, completed: completedLessons === lessons.length, percent: Math.round(completedLessons / lessons.length * 100), lessons };
  });
  const pending = learning.scheduledReviews.filter(item => !item.completedAt && callIds.has(item.sourceSessionId)).sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.id.localeCompare(b.id));
  const duePractice = pending.filter(item => Date.parse(item.dueAt) <= Date.parse(at)), upcomingPractice = pending.filter(item => Date.parse(item.dueAt) > Date.parse(at));
  // When the most recent evidence for a skill is a real call that showed a gap, it leads the practice plan (the call's priority skill first).
  const latestReview = reviews.at(-1);
  const realCallFocus = skillSignals.filter(item => item.latestSource === 'real_call' && ['needs_practice', 'developing'].includes(item.latestEvidenceStatus)).map(item => item.skillId).sort((a, b) => Number(b === latestReview?.prioritySkillId) - Number(a === latestReview?.prioritySkillId));
  const focusSkills = [...new Set([...duePractice.filter(item => item.kind === 'targeted').map(item => item.skillId), ...realCallFocus, ...skillSignals.filter(item => ['needs_practice', 'developing'].includes(item.latestStatus)).map(item => item.skillId), ...duePractice.filter(item => item.kind === 'strength_review').map(item => item.skillId)])];
  const knowledgeFocusSkills = learning.diagnostic?.result.skillBreakdown.filter(item => item.correctCount < item.total).map(item => item.skillId) ?? [];
  const availableCourses = COURSES.filter(course => !learning.onboarding.market || course.market === learning.onboarding.market);
  const courseRank = course => Number(course.skillIds.some(id => focusSkills.includes(id))) * 2 + Number(course.skillIds.some(id => knowledgeFocusSkills.includes(id)));
  const courseIds = availableCourses.filter(course => !courseProgress.find(progress => progress.courseId === course.id).completed).sort((a, b) => courseRank(b) - courseRank(a)).map(course => course.id);
  const nextActions = [];
  if (!learning.onboarding.completedAt) nextActions.push({ type: 'onboarding', label: 'Set your learning preferences', reason: 'Choose a market and practice goal without assuming an ability level.', focusSkillId: null, lessonId: null, courseId: null });
  if (!learning.diagnostic) nextActions.push({ type: 'diagnostic', label: 'Take the sales knowledge check', reason: 'Use concept questions to guide reading; observed call skills remain separate.', focusSkillId: null, lessonId: null, courseId: null });
  for (const review of duePractice.slice(0, 2)) {
    const course = availableCourses.find(item => item.skillIds.includes(review.skillId)), nextLesson = course?.lessons.find(item => item.skillIds.includes(review.skillId));
    nextActions.push({ type: 'review', label: `Practice ${SKILLS.find(item => item.id === review.skillId).label.toLowerCase()}`, reason: review.kind === 'strength_review' ? 'Revisit an observed strength in a new conversation.' : 'Revisit a skill identified in usable call evidence.', focusSkillId: review.skillId, lessonId: nextLesson?.id ?? null, courseId: course?.id ?? null, dueAt: review.dueAt });
  }
  if (focusSkills[0] && !nextActions.some(action => action.type === 'review' && action.focusSkillId === focusSkills[0])) {
    const course = availableCourses.find(item => item.skillIds.includes(focusSkills[0])), nextLesson = course?.lessons.find(item => item.skillIds.includes(focusSkills[0]));
    nextActions.push({ type: 'review', label: `Practice ${SKILLS.find(item => item.id === focusSkills[0]).label.toLowerCase()}`, reason: realCallFocus.includes(focusSkills[0]) ? 'Your latest reviewed real call showed room to grow here. Practice it before your next call.' : 'A usable call observation suggests focused practice. Earlier demonstrated strengths remain in the profile.', focusSkillId: focusSkills[0], lessonId: nextLesson?.id ?? null, courseId: course?.id ?? null, dueAt: null });
  }
  const recommendedCourse = COURSES.find(course => course.id === courseIds[0]), recommendedLesson = recommendedCourse?.lessons.find(item => !learning.lessonProgress[item.id]?.completedAt);
  if (recommendedLesson) nextActions.push({ type: 'lesson', label: recommendedLesson.title, reason: knowledgeFocusSkills.some(id => recommendedLesson.skillIds.includes(id)) ? 'A knowledge-check answer suggests reviewing this concept; it does not establish a call-skill weakness.' : 'Continue the original draft learning material.', focusSkillId: recommendedLesson.skillIds[0], lessonId: recommendedLesson.id, courseId: recommendedCourse.id });
  const weekStart = new Date(at); weekStart.setUTCHours(0, 0, 0, 0); weekStart.setUTCDate(weekStart.getUTCDate() - (weekStart.getUTCDay() + 6) % 7);
  const timeSeries = Array.from({ length: 28 }, (_, index) => {
    const date = dayString(new Date(Date.parse(dayString(at)) - (27 - index) * DAY).toISOString()), entries = calls.filter(call => dayString(callAt(call)) === date), measured = entries.map(durationSeconds).filter(value => value !== null);
    return { date, completedCalls: entries.length, observedSkillEvents: entries.reduce((sum, call) => sum + call.assessment.skills.filter(item => item.status !== 'not_observed').length, 0), practiceMinutes: measured.length ? Math.round(measured.reduce((sum, value) => sum + value, 0) / 6) / 10 : null };
  });
  const measured = calls.map(durationSeconds).filter(value => value !== null);
  return { notice: NOTICE, onboardingComplete: Boolean(learning.onboarding.completedAt), realCallReviews: reviews.slice(-10).reverse().map(review => ({ callSourceId: review.callSourceId, title: review.title, date: review.date, prioritySkillId: review.prioritySkillId, statuses: Object.fromEntries(review.skills.map(item => [item.skillId, item.status])) })), totals: { reviewedRealCalls: reviews.length, completedCalls: calls.length, observedCalls: calls.filter(call => call.assessment.skills.some(item => item.status !== 'not_observed')).length, completedLessons: courseProgress.reduce((sum, course) => sum + course.completedLessons, 0), totalLessons: LESSONS.size, completedCourses: courseProgress.filter(course => course.completed).length, totalCourses: COURSES.length, practiceMinutes: measured.length ? Math.round(measured.reduce((sum, value) => sum + value, 0) / 6) / 10 : null, measuredVoiceCalls: measured.length }, practiceTimeNote: 'Recorded voice segments only; text practice and missing historical durations are not estimated.', week: { start: weekStart.toISOString(), completedCalls: calls.filter(call => Date.parse(callAt(call)) >= weekStart.getTime()).length, goal: learning.onboarding.weeklyPracticeGoal }, streak: streaks(calls.map(call => dayString(callAt(call))), at), readiness, practiceScore, practiceScoreTrend, timeSeries, courseProgress, duePractice, upcomingPractice, nextActions: nextActions.slice(0, 5), recommendations: { courseIds, focusSkills, focusSkill: focusSkills[0] ?? null, knowledgeFocusSkills, difficulty: recommendDifficulty(state, calls, { focusSkill: focusSkills[0] ?? null, now: at }) } };
}
