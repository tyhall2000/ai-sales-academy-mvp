(function installNextUp() {
  'use strict';
  // One "Next up" recommendation, shared by Home, each call's feedback and the
  // Practice focus page, so they never disagree. Nothing is scored here: the
  // skill and its reason come from the server's learning dashboard (due
  // practice and focus skills from transcript-checked calls). Only when the
  // dashboard has no recommendation yet does it fall back to the viewed call's
  // own priority skill.
  const core = window.AcademyCore;
  if (!core) return;
  const list = value => Array.isArray(value) ? value : [];
  const h = value => core.escapeHTML(String(value ?? ''));
  const LEVELS = { demonstrated: 'Demonstrated', developing: 'Developing', needs_practice: 'Needs practice', not_observed: 'Not observed' };
  const TRENDS = { improving: 'Improving', steady: 'Steady', slipping: 'Slipping' };
  const snapshot = () => window.AcademyLearning?.getSnapshot?.() || core.getState().academy || {};
  const isSample = session => session?.mode === 'walkthrough' || session?.assessment?.illustrative === true;
  const reviewedCalls = () => list(core.getState().sessions).filter(session => session.mode === 'live' && session.assessment && !isSample(session));
  const skillLabel = (id, market) => core.skillName(id, market);

  /** Short name for a saved call: its scenario, then its buyer. */
  function callTitle(session) {
    const scenario = list(core.getState().scenarios).find(item => item.id === session?.scenarioId);
    const buyer = session?.persona?.name || session?.buyerName || scenario?.buyerName || '';
    const title = session?.scenarioTitle || '';
    if (title && buyer) return `${title} · ${buyer}`;
    return title || (buyer ? `Call with ${buyer}` : 'Practice call');
  }

  function pick(session) {
    const d = snapshot().dashboard || {};
    const call = session?.assessment && session.mode === 'live' && !isSample(session) ? session : reviewedCalls()[0] || null;
    const review = list(d.nextActions).find(action => action.type === 'review' && action.focusSkillId);
    let skillId = review?.focusSkillId || d.recommendations?.focusSkill || null;
    let reason = review?.reason || (skillId ? 'Your saved practice calls point to this skill next.' : '');
    if (!skillId && call?.assessment?.prioritySkillId && call.assessment.transcriptionConcern !== true) {
      skillId = call.assessment.prioritySkillId;
      reason = 'This call’s feedback points here first.';
    }
    return { skillId, reason, dueAt: review?.dueAt || null, dueCount: list(d.duePractice).length, call };
  }

  /** The Next up card. `context` is 'home' or 'feedback'; `bare` drops the panel wrapper for use inside the feedback overview. */
  function card({ session = null, context = 'home', bare = false } = {}) {
    const choice = pick(session), call = choice.call, viewing = context === 'feedback' && session ? session : null;
    const checkWords = viewing?.assessment?.transcriptionConcern === true;
    const sample = isSample(viewing);
    let heading, reason, primary;
    if (sample) {
      heading = 'Try a call of your own';
      reason = 'This sample does not count toward your practice. Choose a saved scenario to get feedback on your own words.';
      primary = '<button type="button" class="button button-primary" data-action="new-practice">Choose a saved scenario <span aria-hidden="true">→</span></button>';
    } else if (checkWords) {
      heading = 'Check the words first';
      reason = 'Some speech may have been missed, so this call did not change your practice profile. Try the scenario again when the audio is clearer.';
      primary = `<button type="button" class="button button-primary" data-next-up-practice="${h(viewing.id)}">Practice this scenario again <span aria-hidden="true">→</span></button>`;
    } else if (!call) {
      heading = 'Have your first practice call';
      reason = 'Choose a saved scenario and talk it through. After the feedback, your next focus appears here.';
      primary = '<a class="button button-primary" href="#/practice/scenarios" data-route="/practice/scenarios">Open saved scenarios <span aria-hidden="true">→</span></a>';
    } else {
      heading = choice.skillId ? `Practice ${skillLabel(choice.skillId, call.market).toLowerCase()}` : 'Practice this scenario again';
      reason = choice.reason || 'Another attempt builds more evidence across the four skills.';
      const target = viewing || call;
      primary = `<button type="button" class="button button-primary" data-next-up-practice="${h(target.id)}">Practice this scenario again <span aria-hidden="true">→</span></button>`;
    }
    const tip = viewing && !sample && !checkWords && viewing.assessment?.nextAction ? `<p class="next-up-tip"><span>From this call</span>${h(viewing.assessment.nextAction)}</p>` : '';
    const where = !viewing && call && !sample ? `<p class="next-up-where">Last call: ${h(callTitle(call))}</p>` : '';
    const due = context === 'home' && choice.dueCount && call ? `<span class="next-up-due">${choice.dueCount} due</span>` : '';
    const secondary = sample ? '' : `${call || viewing ? '<button type="button" class="text-button" data-action="new-practice">Choose another scenario</button>' : ''}${context === 'feedback' && !checkWords ? '<button type="button" class="text-button" data-action="show-plan">More on this focus</button>' : ''}`;
    const body = `<div class="next-up-head"><p class="next-up-kicker">Next up</p>${due}</div><h2 class="next-up-title">${h(heading)}</h2><p class="next-up-reason">${h(reason)}</p>${tip}${where}<div class="next-up-actions">${primary}${secondary}</div>`;
    return bare ? `<div class="next-up next-up-bare">${body}</div>` : `<section class="panel next-up" aria-label="Next up">${body}</section>`;
  }

  /** How each of the four skills has moved across saved calls, from the dashboard's existing history. */
  function skillStrip({ market } = {}) {
    const d = snapshot().dashboard || {}, rows = list(d.readiness?.skills);
    if (!rows.some(row => list(row.history).length)) return '';
    const items = rows.map(row => {
      const status = row.latestEvidenceStatus || row.latestStatus || 'not_observed', history = list(row.history);
      const dots = history.length ? `<span class="ws-skill-history" aria-hidden="true">${history.map(item => `<span class="ws-dot ws-dot-${h(item.status)}${item.source === 'real_call' ? ' ws-dot-real' : ''}"></span>`).join('')}</span>` : '';
      const trend = row.trend ? TRENDS[row.trend] : history.length ? 'Trend after 3 observations' : 'No evidence yet';
      return `<li data-status="${h(status)}"><strong>${h(skillLabel(row.skillId, market) || row.label)}</strong><span class="skill-moves-level">${h(LEVELS[status] || 'Not observed')}</span><span class="skill-moves-trend">${h(trend)}</span>${dots}</li>`;
    }).join('');
    return `<section class="panel skill-moves" aria-labelledby="skill-moves-title"><div class="skill-moves-head"><h2 id="skill-moves-title">How your skills are moving</h2><a class="text-button" href="#/review/progress" data-route="/review/progress">See progress →</a></div><ul class="skill-moves-list">${items}</ul><p class="skill-moves-note">Latest level across your saved practice calls${d.readiness?.realCallBasis ? ' and reviewed real calls' : ''}, with recent observations oldest to newest. Levels describe evidence, not a grade.</p></section>`;
  }

  async function practiceAgain(id) {
    const state = core.getState();
    if (state.sending || document.body.getAttribute('aria-busy') === 'true') return;
    if (state.session?.id !== id || !state.session?.assessment) {
      core.busy(true, 'Opening your call…');
      try { core.updateEnvelope(await core.api(`/api/sessions/${encodeURIComponent(id)}`)); }
      catch (error) { core.notice(error.message, true); return; }
      finally { core.busy(false); }
    }
    await core.retrySession();
  }

  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-next-up-practice]');
    if (!button) return;
    event.preventDefault();
    practiceAgain(button.dataset.nextUpPractice).catch(error => core.notice(error.message, true));
  });

  window.AcademyNextUp = Object.freeze({ pick, card, skillStrip, callTitle, practiceAgain });
})();
