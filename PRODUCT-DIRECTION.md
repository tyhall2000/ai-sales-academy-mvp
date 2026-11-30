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

## Open decisions

- Does text practice use the minute allowance, or only connected voice time?
- Is there a free trial or a free tier?
- How is a "connected minute" counted: from when the buyer answers until hang-up, rounded per call or per second?
- When a team's pool runs out mid-cycle, does practice stop, or is there an overage price?
- Which payment provider, and who is the billing admin on a Team: the owner only, or a separate role?
