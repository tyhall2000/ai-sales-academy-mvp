# AI Sales Academy: product direction for AI models, voice, pricing and the founding offer

Set by Ty on 30 November 2026. This is the **target** direction. Unless the "Status today" notes say otherwise, none of it is built yet. Until each part ships, the "Truthful limits" in `AGENTS.md` stay in force: no paid subscriptions or seat billing, and only Google Gemini as the AI provider. Do not describe any planned item below as available, on the website or anywhere else.

## AI models and voice

| Role | Target | Status today |
|---|---|---|
| Default live voice: the buyer's spoken conversation, including listening, pauses, interruptions and natural replies | OpenAI `gpt-live-1.1` | Not integrated. Live voice uses Google only (`live.mjs`, default `gemini-3.8-live`). |
| Reasoning and coaching: harder in-call reasoning when needed, plus the separate post-call review | OpenAI `gpt-6-sol` | Not integrated. Text practice and feedback use Gemini (`provider.mjs`). |
| Alternate voice engine | Google `gemini-3.8-live`, the existing baseline, evaluated alongside OpenAI | Live in production today. |
| Premium voice candidate | ElevenAgents with Eleven v4 Turbo for full calls, priced separately after its cost is measured. Verified, consented custom voices are a future premium option. | Not integrated. |

The post-call review must:
- cite specific transcript turns (the current feedback already requires exact quotes tied to turn IDs);
- explain how the learner handled each objection;
- suggest a targeted next drill.

**Voice choice:**
- Learners choose an approved buyer voice.
- Solo owners and team admins choose an approved voice engine within their workspace's usage policy.
- A customer-funded provider connection, where a customer brings their own provider account, is a future Team or Enterprise option. Its pricing is still open.

Status today: four Gemini buyer voices exist. The owner, account and team AI policies (Owner Dashboard) choose Gemini models. There is no engine choice and no per-workspace voice policy yet.

## Monthly pricing (USD)

200 minutes is the entry allowance. The 300- and 400-minute plans add practice time with the same features, within Solo or Team. Solo users have their own allowance. Teams have a **three-seat minimum** and pool all included minutes.

| Minutes per paid seat | Solo or Team, per seat | Founding, per seat | Three-seat team pool | Three-seat team, standard / founding |
|---|---:|---:|---:|---:|
| 200 | $69/month | $59/month | 600 minutes | $207 / $177 |
| 300 | $99/month | $89/month | 900 minutes | $297 / $267 |
| 400 | $129/month | $119/month | 1,200 minutes | $387 / $357 |

Enterprise pricing is quoted separately, based on usage, simultaneous calls, onboarding and support.

**Delivery cost estimate:** $0.08 per connected minute is the base case and $0.12 the stress case. Both cover voice, reasoning, coaching, retries and variable delivery. Validate them against real 15–20-minute calls.

**Upgrades:**
- An immediate upgrade costs $30 per paid seat for +100 minutes per seat, or $60 per paid seat to go straight from 200 to 400.
- Minutes are added after payment, and the renewal date stays the same.
- Minutes already used count toward the new total.
- Customers can instead schedule an upgrade or downgrade for renewal.
- Unused minutes expire when the billing cycle ends.
- Team billing admins approve team purchases.

## Founding cohort

- **$10 off per paid seat for the first three billing cycles.** Upgrading keeps the discount for the remaining founding cycles. The plan renews at its selected standard rate in cycle four.
- Founding enrollment opens on the 200-minute plan. Larger allowances are offered as upgrades.
- **One guided setup session:**
  - Solo: 15 minutes to build one relevant scenario.
  - Team: 45 minutes to build up to two scenarios, assign the first practice, and configure shared usage.
- **One 45-minute group office hour each month.**
- **Opt-in early access** with a direct product feedback channel.

## Margin check at the stated delivery estimates

Delivery cost per seat if every included minute is used, against the price. This leaves out payment processing fees, hosting, the database, support time, and founding sessions and office hours.

| Plan | Cost at $0.08 / $0.12 | Standard price → gross margin | Founding price → gross margin |
|---|---:|---:|---:|
| 200 minutes | $16 / $24 | $69 → 77% / 65% | $59 → 73% / 59% |
| 300 minutes | $24 / $36 | $99 → 76% / 64% | $89 → 73% / 60% |
| 400 minutes | $32 / $48 | $129 → 75% / 63% | $119 → 73% / 60% |

Each +100-minute upgrade at $30 costs $8–$12 to deliver.

## Gaps between this direction and the current app

1. **Call length.** The hosted call limit is 240 seconds; the owner setting maxes out at `PLATFORM_CALL_SECONDS.max`, and local calls allow 300. Real 15–20-minute calls can't be measured until that limit is raised for the evaluation.
2. **Minutes metering.** Today's limits count AI requests per day, not connected voice minutes per seat per billing cycle. Pooled team minutes, expiry and upgrade top-ups all need a minutes ledger in the database. That is a schema change to production, so it needs Ty's explicit approval.
3. **Billing.** There is no payment provider, no subscriptions, no seats, no proration rules, and no billing-admin role. Choosing a payment provider is a paid-service decision for Ty.
4. **New AI providers.** OpenAI and ElevenLabs each need:
   - their own server-only keys, kept separate from the Gemini key;
   - a provider adapter with an allowlist of models;
   - bounded input and output sizes;
   - the same prompt-injection boundaries;
   - revocation checks during calls;
   - a privacy page update naming each company that processes user text or audio.

   Model names should be checked against each provider's current documentation before integration.
5. **Custom voices.** Only verified voices with documented consent. Never clone a real person's voice without that person's recorded permission.
6. **The website.** The public FAQ currently says final plans and pricing have not been announced. Keep it that way until billing actually works.

## Decisions (30 November 2026)

- **How a minute is counted:** connected voice time, metered **per second** with no rounding per call.
- **Running out of minutes mid-cycle:** practice stops. The app then:
  - prompts the workspace's billing approver to buy overage;
  - tells learners that more minutes need the approver's OK.

  Email delivery is still off, so the prompt is in-app until a sender domain is verified.
- **Who approves purchases:** each business decides. A workspace setting names the billing approver. It defaults to the team owner, who can assign it to another member.
- **Payment provider:** Stripe or Whop. Recommendation: **Stripe** (see the comparison below).
- **Free trial:** wanted, but not yet decided. The cost estimate is below.
- **Text practice:** it costs money, so it counts against the allowance. It is charged by actual AI cost, converted to seconds at the voice rate (see below).

## Text practice cost (estimated 30 November 2026)

Measured from the app's real prompts, a typical 8-reply text practice uses about **13,700 input and 2,000 output tokens**, including the feedback. The hard cap of 12 replies uses about 25,000 input tokens. Reasoning models may bill extra hidden "thinking" output tokens on top of this.

| Model (published price per 1M tokens, input / output) | Cost per text practice |
|---|---:|
| OpenAI `gpt-6-sol`: $2 / $10 (third-party listings; confirm on OpenAI's pricing page) | about $0.05, up to about $0.12 with 12 replies or reasoning tokens |
| Google Gemini 3.8 Flash: $0.75 / $3.75 (reported introductory price) | about $0.02 |
| Google Gemini 3.5 Flash-Lite: $0.30 / $2.50 | about $0.01 |

**Proposal (revised): charge text by actual AI cost, converted to seconds.**

A flat "1 minute per text practice" overcharges cheaper models. Instead:

1. **Meter the real tokens on every AI request.** The providers report them with each response: input, cached input, output, and reasoning ("thinking") output. `provider.mjs` already records input and output tokens. It also needs cached and thinking tokens.
2. **Price them** with a server-side price table per model. The owner can update the table when providers change their prices.
3. **Convert the cost to seconds at the voice rate:** 1 minute of allowance = $0.08 of AI cost, so 1 second = $0.00133. Add up the exact cost of every request in one practice (or one tool run) and round up **once**, at the end, to the whole second. Rounding or a minimum on each request would overcharge: one Gemini Flash reply costs about 0.8 seconds, so a 2-second minimum per reply would almost double a practice's charge.
4. **Deduct from the same pool as voice minutes,** which are already metered per second.
5. **Show users the effect:** an estimate before they start ("about 15–40 seconds of your allowance"), and the actual seconds used afterwards.

Text then costs the same margin as voice, and cheaper engines cost users less.

Typical 8-reply text practice with feedback (about 13,700 input and 2,000 output tokens):

| Engine | AI cost | Allowance used |
|---|---:|---:|
| OpenAI `gpt-6-sol`, no prompt caching | $0.048 | about 36 seconds |
| OpenAI `gpt-6-sol`, with prompt caching (cached input is $0.20/M vs $2/M; most of each request repeats the previous one) | about $0.026 | about 20 seconds |
| OpenAI `gpt-6-sol`, 12 replies, no caching | about $0.073 | about 55 seconds |
| Gemini 3.8 Flash | $0.018 | about 13 seconds |
| Gemini 3.5 Flash-Lite | $0.009 | about 7 seconds |

Reasoning tokens add to these: for example, 3,000 extra on `gpt-6-sol` feedback is about $0.03, or about 23 seconds. On a 200-minute plan, that is roughly 330–600 OpenAI text practices, or 900+ on Gemini Flash.

**What one text practice means in these estimates:**
- The buyer's opening line is pre-written, so it makes no AI request.
- There are **8 back-and-forth exchanges**. Each time the learner sends a reply of about 20 words, one AI request produces the buyer's 1–2 sentence answer.
- **One feedback report** is a single AI request.

That makes 9 AI requests. Each reply request re-sends the instructions (about 1,200 tokens) plus the whole conversation so far. Input therefore grows from about 1,270 tokens on the first reply to about 1,610 on the eighth, and each reply produces only about 20 output tokens.

On OpenAI `gpt-6-sol` without caching:
- each learner message costs about $0.003, or 2–3 seconds;
- the feedback report costs about $0.022, or 17 seconds, because written feedback is mostly output tokens, which cost 5× more.

That totals about 36 seconds. Longer messages, more replies (up to 12), or more Reference notes raise it. Shorter practices lower it (feedback needs at least 2 replies).

**How the plan totals work:** 200 minutes × $0.08 = $16 of AI budget. That buys about 333 practices at $0.048, 615 at $0.026 (with caching), 889 on Gemini Flash, or about 1,780 on Gemini Flash-Lite. For example, 333 OpenAI practices is about 2,660 learner messages plus 333 feedback reports.

**Why not price per typed word?** The learner's own words are a small share of the cost, about 200 of 13,700 input tokens in the example. Most of it is the instructions and conversation history that are re-sent with every reply, plus the written feedback. Real token metering is fairer and harder to game.

The AI tools (SOPs, scripts, call plans, offer and objection help) use the same metering.

## Usage metering: turning AI usage into seconds (all engines)

One rule covers every AI feature and every engine (Gemini, OpenAI, Claude, and others added later): **charge the real AI cost of each action, converted into seconds of the same minute allowance.** Users can choose a cheaper or premium engine and see how fast it uses their allowance.

**1. Measure.** Every provider reports the tokens used on each request. Record, per request:
- uncached input tokens;
- cached input tokens (the cheaper rate for repeated text);
- output tokens;
- reasoning ("thinking") tokens, billed as output;
- any per-request fee, such as web search, if one is ever enabled.

**2. Price.** Multiply by the engine's rates from a price table in the Owner Dashboard (per million tokens):

> AI cost ($) = (uncached input × input rate + cached input × cached rate + (output + reasoning) × output rate) ÷ 1,000,000

**3. Convert.** Each allowance minute is worth $0.08 of AI cost, so:

> seconds charged = AI cost ÷ $0.08 × 60 = **AI cost × 750**

In other words, every 1¢ of AI cost uses 7.5 seconds of allowance.

**4. Round only the monthly total.** Store the exact cost of every call and round only the month's total, up to a whole second. This replaces the earlier per-action rounding, which could overcharge many small replies.

**5. Voice is simpler.** A connected call is charged second for second (1 second of call = 1 second of allowance). The $0.08 per minute already covers the voice engine plus the post-call review.

**Worked examples** (typical sizes, at current list prices):

| Engine (input / output per million tokens) | Coach reply, about 6K in / 1.5K out | Full review or rewrite, about 10K in / 4K out | 8-reply text practice with feedback |
|---|---|---|---|
| Claude Haiku 5.5 ($0.10 / $0.50) | $0.0014 → **2 s** | $0.003 → **3 s** | $0.0024 → **2 s** |
| Gemini 3.8 Flash ($0.75 / $3.75, introductory) | $0.0101 → **8 s** | $0.0225 → **17 s** | $0.018 → **14 s** |
| OpenAI `gpt-6-sol` ($2 / $10) | $0.027 → **21 s** | $0.060 → **45 s** | $0.048 → **36 s** |
| Claude Sonnet 5.5 ($2 / $10) | $0.027 → **21 s** | $0.060 → **45 s** | $0.048 → **36 s** |
| Claude Opus 5.5 ($4 / $20) | $0.054 → **41 s** | $0.120 → **90 s** | $0.095 → **72 s** |

Reasoning tokens and prompt caching move these numbers up or down. The charge always follows the actual usage.

**Rules for edge cases:**
- **Failed, blocked, empty or invalid AI answers** (for example, a review that fails its checks) are not charged. We absorb that cost.
- **A retry the user asks for** is a new action and is charged.
- **Caching discounts** are passed on automatically, because cached tokens are priced at the cached rate.
- **Price changes:** each usage record stores the rate it was charged at. Updating the price table changes future actions only.
- **Guardrails:**
  - each action has a maximum output size;
  - users see an estimate range before a long action ("about 15–45 seconds");
  - teams can set a per-person daily cap so one user can't drain the shared pool;
  - users get a warning at 80% of their allowance.

**What users see:**
- the engine picker shows a plain label (*uses less*, *standard*, or *uses about 3× more*);
- after each action, a small note shows the seconds used;
- the usage page breaks down minutes by voice and text, and by engine.

**Records for billing and support:** one usage row per action, holding the account, team, feature, engine and model, the token counts by type, the rate version, the dollar cost, the seconds charged and the time. Plans include minutes; a team's rows draw from its shared pool. Overage packs top up the pool. The same rows can be reported to Stripe if usage-based invoices are ever needed.

**Optional knobs:**
- **The $0.08-per-minute conversion can be set separately for text and voice.** Raising the text figure (for example to $0.10) makes text use less allowance than voice.
- **The owner and team admins choose which engines are offered.** For example, Claude Opus could be limited to Team or Enterprise plans.

Status: designed, not built. Token usage is already recorded on each coach reply (`usage` in `coach-chat.mjs`), and `provider.mjs` reads Gemini input and output tokens. Still needed:
- cached and reasoning token counts;
- the price table in the Owner Dashboard;
- the usage ledger (a database change that needs Ty's approval);
- the per-action rounding and charging;
- the usage display.

## Pricing fairness rules (agreed 30 November 2026)

- **Text and coaching** are charged by actual token cost converted to allowance (cost × 750 seconds). **Users see seconds and minutes, never tokens.**
- **No rounding per action.** The exact cost of every AI call is stored, and only the monthly total is rounded, up to a whole second. Per-action notes show tenths ("used 0.8 sec"), so frequent small replies are never rounded up.
- **Voice** is charged second for second, so "200 minutes" means 200 minutes of talking. **Premium voice engines that cost more than $0.08 per minute** (for example ElevenLabs) must show a multiplier before use, such as "Premium voice uses 1.5 minutes per minute".
- **The margin comes from the plan price, not the conversion rate:** about $0.35 of revenue per allowance minute on the $69 / 200-minute plan, against $0.08 of AI cost. The per-token rate is never marked up quietly.
- **Monthly check against invoices.** Each month, compare the AI providers' invoices (Google, OpenAI, and later Anthropic) with the allowance deducted (total seconds × $0.08 ÷ 60).
  - Costs we absorb on purpose include failed answers that weren't charged, PDF reading and price rises.
  - If absorbed costs stay under about 5–10%, leave the rate alone.
  - If they grow, change the $0.08 rate openly, with notice, for future usage only.
- **So nobody is blindsided:**
  - model picker labels (*uses less*, *standard*, *uses about N× more*);
  - a one-time confirmation when switching to a pricier model;
  - an estimate before big jobs;
  - the exact seconds after each reply;
  - a usage meter with alerts at 50%, 80% and 100% (once plan allowances exist);
  - a breakdown by voice, text and model;
  - team controls over which models are allowed, and per-person caps (still to build).

## Engine catalog (checked 30 November 2026)

`ai-engines.mjs` lists every text model the app can offer, with list prices per 1M tokens (input / cached input / output) and dated price changes. It also contains the metering helpers `usageCost`, `allowanceSeconds` (cost × 750) and `usageLabel`. All Gemini models below can be chosen in the Owner Dashboard. OpenAI models are limited to this list and are used once `OPENAI_COACH_API_KEY` is set.

| Provider | Model | Price per 1M tokens (input / cached input / output) | Picker label |
|---|---|---|---|
| Gemini | `gemini-4-carbon` (most capable) | $2 / $0.10 / $10, **then $4 / $0.20 / $20 from 1 Dec 2026** | about 3× more now, about 5× more from 1 Dec |
| Gemini | `gemini-4-neon` | $3 / $0.15 / $15 | uses about 4× more |
| Gemini | `gemini-4-argon` | $2 / $0.10 / $10, **then $4 / $0.20 / $20 from 1 Dec 2026** | about 3× more now, about 5× more from 1 Dec |
| Gemini | `gemini-4-hydrogen` | $1.50 / $0.075 / $7.50 | uses about 2× more |
| Gemini | `gemini-3.8-flash` (recommended coach default) | $0.75 / $0.075 / $3.75, **then $1.50 / $0.15 / $7.50 from 1 Jan 2027** | standard |
| Gemini | `gemini-3.6-flash` | same as 3.8 Flash | standard |
| Gemini | `gemini-3.5-flash-lite` | $0.30 / $0.03 / $2.50 | uses less |
| Gemini | `gemini-flash-lite-latest` (practice default) | priced as 3.5 Flash-Lite | uses less |
| Gemini | `gemini-2.5-flash-lite` (compatibility) | $0.10 / $0.01 / $0.40 | uses less |
| OpenAI | `gpt-6.2-astra` (flagship) | $8 / $0.40 / $40 | uses about 11× more |
| OpenAI | `gpt-6.2-sol` (balanced) | $2 / $0.10 / $10 | uses about 3× more |
| OpenAI | `gpt-6.1-sol` | $2 / $0.10 / $10 | uses about 3× more |
| OpenAI | `gpt-6-sol` (current coach default) | $2 / $0.20 / $10 | uses about 3× more |
| OpenAI | `gpt-6.1-terra` (fast) | $1 / $0.05 / $5 | standard (about 1.3×) |
| OpenAI | `gpt-6-luna` (lowest cost) | $0.10 / $0.01 / $0.50 | uses less |

"Picker label" compares a typical coach reply with Gemini 3.8 Flash at today's prices. The worked examples above use today's prices. From 1 January 2027, Gemini 3.8 Flash doubles in price, so the default coach will use about twice as many seconds per reply. That makes the $0.08-per-minute figure worth reviewing before launch.

**Notes:**
- `gpt-6.2-sol` costs the same as `gpt-6-sol` with cheaper caching, so it could become the OpenAI coach default.
- All the OpenAI models listed are reasoning models. Their hidden reasoning tokens are charged as output.
- Google is retiring `gemini-2.5-flash` and `gemini-2.5-pro` on 1 December 2026; requests to them will be redirected to newer models. Neither is in the catalog.
- Live voice models are listed separately, in `live.mjs`.

## Voice cost check

- OpenAI `gpt-live-1.1` is billed by duration: $0.05 per active minute, per second. Some reports mention $0.02 per minute on standby for WebRTC sessions. The backend reasoning and post-call review are billed separately as tokens.
- A 15-minute call is about $0.75 of voice plus about $0.05 for the review, which is roughly $0.053 per minute. That is below the $0.08 base estimate.
- Gemini Live prices for `gemini-3.8-live` are inconsistent across third-party sources. Confirm them on Google's pricing page.
- One report says the Gemini 3.1 Flash Live Preview and 2.5 native-audio preview models shut down on 17 November 2026. Both are still listed as options in `live.mjs` and should be checked.

## Students: access, plans and an AI avatar (30 November 2026)

**Built (on branch `student-practice`):**

- **Access:** interview practice and presentation rehearsal turn on through any of:
  - the owner's per-account switch, which can also turn them off;
  - a verified school email;
  - the learner choosing "Interviews & presentations" or "Both" on Home.

  The owner and the owner's demo always have access.
- **Pages:** the Home choice also decides which pages are shown. It stands in for student plans until billing exists. It is a preference, not something the learner has paid for.
- **Presentation rehearsal:**
  - the student presents out loud to a silent AI audience;
  - the AI writes down what was said;
  - the critique uses the professor's rubric or guidelines;
  - the Q&A follows by voice or text.

**Planned, not built:**

- **Student plans:** a dedicated plan that shows only student pages and includes only what it pays for (for example, interview practice and rehearsals, with a minute allowance). This needs billing (Stripe recommended above). The Home choice and the owner switch become the plan check.
- **Team switch:** turning student practice on for a whole class or school team. Today the switch is per account.
- **AI avatar (HeyGen):** a video avatar that plays the professor, investor or judge: listening while the student presents, then giving the critique and asking the Q&A. Notes for the decision:
  - Third-party sources say HeyGen's real-time avatars are now sold as **LiveAvatar**, separate from its video API. The estimates I found:
    - about $0.08–$0.10 a minute where we supply the conversation and the avatar only speaks ("LITE");
    - about $0.16–$0.20 a minute for its full mode;
    - one outlier lists about $3 a minute.
  - None of this is from HeyGen's own pricing page. Confirm it there before budgeting.
  - LITE fits our design: the avatar is a face and voice on top of the existing rehearsal, critique and Q&A logic. It would add roughly 1–2.5× the cost of a voice minute ($0.08), so under the fairness rules it needs a minute multiplier, a premium plan, or both.
  - It needs Ty's HeyGen account and API key (server-only), a privacy note (video and voice go to HeyGen), and a check that their avatars can be used to represent a "professor" or "investor" without implying a real person.
  - Nothing has been built or connected.

## Free trial cost

At $0.08 / $0.12 per minute:
- **20 voice minutes plus 5 text practices** (25 minutes in all) costs about **$2.00 / $3.00** per trial account.
- **30 minutes in all** costs about **$2.40 / $3.60**.

At a 10% trial-to-paid rate, the trial cost per paying customer is about $20–$36, against a first payment of $59–$69. Requiring a card up front at sign-up (a Stripe-supported trial) and verified Google sign-in limits abuse.

## Stripe or Whop

| | Stripe | Whop |
|---|---|---|
| Card fees (as reported) | 2.9% + 30¢; Stripe Billing adds a separate fee on billing volume (confirm the current rate) | about 2.7% + 30¢ headline, plus payout, FX and instant-payout fees |
| Per-seat team plans, mid-cycle upgrades, renewal-dated changes | Built in (subscription quantity, proration controls, customer portal) | Oriented to creator memberships and digital products |
| Per-second metered usage and overage | Built in (usage meters and events) | Limited |
| B2B invoices, tax and enterprise quotes | Built in (Stripe Tax and Invoicing are paid add-ons) | Limited |

**Recommendation:** Stripe, because per-seat Team pricing, pooled metered minutes, upgrades that keep the renewal date, and overage purchases are exactly what Stripe Billing is built for. On a $59 seat, card fees are about $2.01, plus the Billing fee.

Both providers' fees come from third-party and vendor pages. Confirm on [Stripe's pricing page](https://stripe.com/pricing) and [Whop's fee docs](https://docs.whop.com/fees.md) before launch.

## Open decisions

- Free trial: length and allowance (for example, 7 days and 25 minutes), and whether a card is required up front.
- Text and tool use: confirm the $0.08-per-minute conversion rate, rounding once per practice, and whether text should cost less than voice (a lower rate than $0.08).
- Overage price, for example a 100-minute pack per workspace at the $30 upgrade rate.
- Student plans: price, what each includes, and whether a school email gets a discount.
- HeyGen LiveAvatar: whether to add it, on which plan, and the minute multiplier, after the official price is confirmed.
