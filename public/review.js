'use strict';

(() => {
  const skillIds = ['opening', 'discovery', 'objections', 'next_step'];
  const statusLabels = { not_observed: 'Not observed', needs_practice: 'Needs practice', developing: 'Developing', demonstrated: 'Demonstrated' };
  let activeReview = null;

  // Only a real turn ID, the correct speaker, and an exact quote can make a link.
  function linkedQuote(turns, turnId, quote, role) {
    if (typeof turnId !== 'string' || typeof quote !== 'string' || !quote.trim()) return null;
    const matches = turns.filter(turn => turn.id === turnId);
    const turn = matches.length === 1 ? matches[0] : null;
    return turn && turn.role === role && turn.text.includes(quote) ? { turnId, quote, index: turn.index } : null;
  }

  function buildModel(session = {}, skills = []) {
    const assessment = session.assessment || {};
    const turns = (Array.isArray(session.transcript) ? session.transcript : []).map((turn, index) => ({
      id: typeof turn.id === 'string' ? turn.id : '', role: turn.role, text: String(turn.text ?? ''), index,
      speaker: turn.role === 'learner' ? 'You' : turn.role === 'buyer' ? (globalThis.AcademyCore?.trackWords?.(session?.market)?.partner || 'AI buyer') : 'Call note',
      elementId: `review-turn-${index + 1}`,
    }));
    const observations = Array.isArray(assessment.skills) ? assessment.skills : [];
    const cards = skillIds.map(skillId => {
      const skill = observations.find(item => item?.skillId === skillId);
      const status = Object.hasOwn(statusLabels, skill?.status) ? skill.status : 'not_observed';
      return {
        skillId, status, label: skills.find(item => item.id === skillId)?.label || skillId,
        rationale: skill?.rationale || 'This call did not provide enough evidence for this skill.',
        evidence: status === 'not_observed' ? [] : (Array.isArray(skill?.evidence) ? skill.evidence : []).map(item => ({
          quote: typeof item?.quote === 'string' ? item.quote : '',
          link: linkedQuote(turns, item?.turnId, item?.quote, 'learner'),
        })).filter(item => item.quote),
      };
    });
    const objectionsAvailable = assessment.transcriptionConcern !== true && assessment.objectionsAvailable !== false && Array.isArray(assessment.objections);
    const objections = objectionsAvailable ? assessment.objections.map(item => ({
      buyerQuote: String(item?.buyerQuote ?? ''), learnerQuote: typeof item?.learnerQuote === 'string' ? item.learnerQuote : null,
      coaching: String(item?.coaching ?? ''),
      buyerLink: linkedQuote(turns, item?.buyerTurnId, item?.buyerQuote, 'buyer'),
      learnerLink: linkedQuote(turns, item?.learnerTurnId, item?.learnerQuote, 'learner'),
    })) : [];
    return { session, assessment, turns, cards, objectionsAvailable, objections, sample: session.mode === 'walkthrough' || assessment.illustrative === true };
  }

  function searchMatches(turn, query) {
    const needle = String(query ?? '').trim().toLocaleLowerCase();
    return !needle || `${turn.speaker} ${turn.text}`.toLocaleLowerCase().includes(needle);
  }

  function bookmarksOf(state) {
    const snap = window.AcademyLearning?.getSnapshot?.() || state?.academy || {};
    return Array.isArray(snap.bookmarks) ? snap.bookmarks : [];
  }
  function savedTurnIds(state, sessionId) { return new Set(bookmarksOf(state).filter(item => item?.sessionId === sessionId).map(item => item.turnId)); }
  function savedCountHTML(count) { return count ? `· <a href="#/review/bookmarks" data-route="/review/bookmarks">${count} saved moment${count === 1 ? '' : 's'} from this call</a>` : '· Save any line as a moment to revisit it later.'; }

  function render() {
    const core = window.AcademyCore;
    const state = core?.getState?.();
    const container = document.querySelector('#feedback-content');
    if (!state?.session?.assessment || !container) return false;
    const e = core.escapeHTML;
    const model = buildModel(state.session, state.skills);
    const { session, assessment, turns, cards, objections, sample } = model;
    const focus = state.nextExercise?.focusSkillId || session.focusSkill || assessment.prioritySkillId;
    const label = id => core.skillName(id);
    const words = core.trackWords?.(session.market) || { concern: 'AI BUYER’S CONCERN', concerns: 'buyer objections', short: 'buyer' };
    activeReview = { model, selectedIndex: null, selectedQuote: '', activeTab: 'coaching' };
    const nextUp = window.AcademyNextUp;
    const when = new Date(session.updatedAt || session.createdAt);
    const callDate = Number.isNaN(when.getTime()) ? '' : when.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    // Saved moments: any real line of your own practice call can be bookmarked here, with an optional note.
    const canSave = !sample && session.mode === 'live' && typeof session.id === 'string' && typeof core.api === 'function';
    const savedTurns = savedTurnIds(state, session.id);
    const saveControl = turn => !canSave || !turn.id || !['learner', 'buyer'].includes(turn.role) ? ''
      : savedTurns.has(turn.id) ? '<span class="review-saved-mark">Saved moment</span>'
      : `<button type="button" class="review-save-moment" data-review-save="${e(turn.id)}" aria-label="Save turn ${turn.index + 1} as a moment">Save moment</button>`;
    const evidenceButton = (link, quote, prefix = 'See transcript') => link
      ? `<button type="button" class="review-evidence-link" data-review-turn="${e(link.turnId)}" data-review-quote="${e(quote)}"><span>${prefix} · Turn ${link.index + 1}</span><span aria-hidden="true">↗</span></button>`
      : '<p class="review-unlinked">This excerpt cannot be linked to a verified transcript turn.</p>';
    const intro = document.querySelector('#feedback-intro');
    if (intro) intro.textContent = sample ? 'Explore a sample call. Its feedback is illustrative and does not measure your ability.' : 'Follow each coaching point back to the words behind it, then take your next practice step.';
    const stages = [['baseline', 'Baseline'], ['practice', 'Targeted practice'], ['reassessment', 'New-buyer test'], ['review', 'Mixed review']];
    const stageIndex = Math.max(0, stages.findIndex(([id]) => id === (state.nextExercise?.stage || session.stage)));
    const parent = (state.sessions || []).find(item => item.id === session.parentSessionId);
    const previous = parent?.assessment?.skills?.find(item => item.skillId === session.focusSkill);
    const current = assessment.skills?.find(item => item.skillId === session.focusSkill);
    const comparison = previous && current && !sample && !assessment.transcriptionConcern
      ? `<div class="result-ribbon"><strong>${e(label(session.focusSkill))}</strong><span>Previous attempt: ${e(statusLabels[previous.status] || 'Not observed')} → This call: ${e(statusLabels[current.status] || 'Not observed')}</span></div>` : '';
    container.innerHTML = `${sample ? '<div class="sample-banner"><strong>SAMPLE WALKTHROUGH</strong> · Fixed illustrative feedback. This is not your performance and does not update your learner profile.</div>' : ''}
      <ol class="learning-loop" aria-label="Your adaptive learning loop">${stages.map(([id, text], index) => `<li class="loop-step ${index === stageIndex ? 'current' : index < stageIndex ? 'complete' : ''}"${index === stageIndex ? ' aria-current="step"' : ''}><span class="loop-index">${String(index + 1).padStart(2, '0')}</span><span>${text}</span></li>`).join('')}</ol>
      ${session.stage === 'reassessment' && !sample && !assessment.transcriptionConcern ? '<div class="result-ribbon"><strong>New-buyer reassessment complete.</strong><span>Review what carried over into this situation.</span></div>' : ''}${comparison}
      ${nextUp ? `<section class="review-overview"><div class="review-overview-copy"><p class="eyebrow">This call${callDate ? ` · ${e(callDate)}` : ''}</p><h2>${e(sample ? 'Sample walkthrough' : nextUp.callTitle(session))}</h2><p>${e(assessment.summary || 'Review the specific observations in this conversation.')}</p></div><div class="review-next">${nextUp.card({ session, context: 'feedback', bare: true })}</div></section>${sample ? '' : nextUp.skillStrip({ market: session.market })}` : `<section class="review-overview"><div class="review-overview-copy"><p class="eyebrow">${focus ? 'Your next practice focus' : 'KEEP BUILDING EVIDENCE'}</p><h2>${e(focus ? label(focus) : 'A more complete conversation')}</h2><p>${e(assessment.summary || 'Review the specific observations in this conversation.')}</p></div><div class="review-next"><span class="review-kicker">YOUR NEXT MOVE</span><p>${e(assessment.nextAction || 'Practice this skill in a fresh situation.')}</p><button type="button" class="button button-primary" data-action="show-plan">Review my practice focus <span aria-hidden="true">↗</span></button></div></section>`}
      ${assessment.transcriptionConcern ? '<div class="result-ribbon warning"><strong>Check the words first.</strong><span>Some speech may have been missed. Assessment is deferred; this attempt does not lower your practice profile.</span></div>' : ''}
      <div class="review-workspace"><section class="panel review-transcript-panel" aria-labelledby="review-transcript-title"><header class="review-panel-header"><div><p class="eyebrow">The conversation</p><h2 id="review-transcript-title">Every word. In context.</h2></div><span class="review-count">${turns.length} turns</span></header><div class="review-search"><label for="review-transcript-search">Search the transcript</label><div><input type="search" id="review-transcript-search" placeholder="Find an objection or a phrase…" autocomplete="off" maxlength="300"><button type="button" id="review-clear-search" class="review-clear" hidden>Clear</button></div></div><p class="review-transcript-status" id="review-transcript-status" role="status" aria-live="polite">Select a coaching excerpt to find its turn.</p><div class="review-timeline" id="review-timeline" tabindex="0" aria-label="Call transcript">${turns.length ? turns.map(turn => `<article class="review-turn ${turn.role === 'learner' ? 'review-turn-learner' : ''}" id="${turn.elementId}" data-turn-index="${turn.index}" tabindex="-1" aria-label="Turn ${turn.index + 1}, ${e(turn.speaker)}"><div class="review-turn-meta"><span class="review-turn-speaker">${e(turn.speaker)}</span><span>Turn ${turn.index + 1}</span><span class="review-selected-indicator" hidden>Selected evidence</span>${saveControl(turn)}</div><p class="review-turn-words">${e(turn.text)}</p></article>`).join('') : '<p class="review-empty">No transcript was saved for this call.</p>'}<p id="review-no-search-results" class="review-empty" hidden>No turns match that search.</p></div><p class="review-audio-note">Transcript review · Audio recordings are not stored.${canSave ? ` <span id="review-saved-count">${savedCountHTML(savedTurns.size)}</span>` : ''}</p></section>
      <section class="panel review-insights" aria-label="Connected call coaching"><div class="review-tablist" role="tablist" aria-label="Review focus"><button type="button" class="review-tab" id="review-tab-coaching" role="tab" aria-selected="true" aria-controls="review-panel-coaching" tabindex="0" data-review-tab="coaching">Coaching <span>${cards.length}</span></button><button type="button" class="review-tab" id="review-tab-objections" role="tab" aria-selected="false" aria-controls="review-panel-objections" tabindex="-1" data-review-tab="objections">Objections <span>${model.objectionsAvailable ? objections.length : '—'}</span></button></div>
      <div id="review-panel-coaching" class="review-tab-panel" role="tabpanel" aria-labelledby="review-tab-coaching"><p class="review-section-intro">Four skills. Evidence from this call. Choose an excerpt to see what led to the feedback.</p><div class="review-skill-list">${cards.map((card, index) => `<article class="review-skill" data-status="${e(card.status)}"><div class="review-skill-heading"><span class="review-skill-index">${String(index + 1).padStart(2, '0')}</span><h3>${e(label(card.skillId))}</h3><span class="review-skill-status">${e(statusLabels[card.status])}</span></div><p class="review-skill-rationale">${e(card.rationale)}</p>${card.evidence.length ? card.evidence.map(item => `<div class="review-evidence"><blockquote>“${e(item.quote)}”</blockquote>${evidenceButton(item.link, item.quote)}</div>`).join('') : '<p class="review-evidence-absent">No rated evidence for this skill in this call.</p>'}</article>`).join('')}</div></div>
      <div id="review-panel-objections" class="review-tab-panel" role="tabpanel" aria-labelledby="review-tab-objections" hidden>${assessment.transcriptionConcern ? '<div class="review-empty-state"><span class="review-empty-icon" aria-hidden="true">○</span><h3>Objection review is deferred.</h3><p>The transcript needs checking before this call can provide reliable objection evidence.</p></div>' : !model.objectionsAvailable ? '<div class="review-empty-state"><span class="review-empty-icon" aria-hidden="true">↗</span><h3>Objection breakdown unavailable for this older call.</h3><p>The transcript and skill coaching are still here. Complete a new call to get concerns, responses, and coaching connected in this view.</p></div>' : !objections.length ? '<div class="review-empty-state"><span class="review-empty-icon" aria-hidden="true">○</span><h3>No ' + e(words.concerns) + ' were identified.</h3>' + (['interview', 'presentation'].includes(session.market) ? '<p>That describes this conversation. Try a harder difficulty or a tougher style for more challenging questions.</p></div>' : '<p>That describes this conversation. Try the Objection Lab to practice handling a specific concern.</p><button type="button" class="button button-secondary" data-review-open-objections>Open Objection Lab <span aria-hidden="true">↗</span></button></div>') : `<p class="review-section-intro">The buyer’s concern, your response, and one useful adjustment. Follow either excerpt to the conversation.</p><div class="review-objection-list">${objections.map((objection, index) => `<article class="review-objection"><div class="review-objection-heading"><span class="review-skill-index">${String(index + 1).padStart(2, '0')}</span><h3>Concern & response</h3></div><div class="review-objection-excerpt"><p class="review-kicker">${e(words.concern)}</p><blockquote>“${e(objection.buyerQuote)}”</blockquote>${evidenceButton(objection.buyerLink, objection.buyerQuote, 'See concern')}</div><div class="review-objection-excerpt review-response"><p class="review-kicker">YOUR RESPONSE</p>${objection.learnerQuote ? `<blockquote>“${e(objection.learnerQuote)}”</blockquote>${evidenceButton(objection.learnerLink, objection.learnerQuote, 'See response')}` : '<p class="review-response-missing">No response was observed before the ${e(words.short)} spoke again or the call ended.</p>'}</div><div class="review-objection-coaching"><p class="review-kicker">COACHING TO TRY NEXT</p><p>${e(objection.coaching || 'No coaching note was saved for this concern.')}</p></div></article>`).join('')}</div>`}</div></section></div>
      <p class="feedback-footnote review-footnote">Feedback describes this call. Your practice profile keeps earlier strengths. “Not observed” means this conversation did not provide enough evidence; it does not mean you lack the skill. AI feedback can be wrong—use the transcript to check it.</p><div class="feedback-actions review-actions">${!sample && state.workspaceAccess?.canAuthor !== false ? '<button type="button" class="button button-secondary" data-review-call-source>Use this call as a source</button>' : ''}<button type="button" class="text-button" data-action="history">All your calls</button><button type="button" class="button button-secondary" data-action="new-practice">Choose another saved scenario <span aria-hidden="true">→</span></button></div>`;
    bindInteractions(container, model, core);
    window.AcademyFeatures?.onFeedback?.();
    return true;
  }

  function bindInteractions(container, model, core) {
    const search = container.querySelector('#review-transcript-search');
    const clear = container.querySelector('#review-clear-search');
    const status = container.querySelector('#review-transcript-status');
    const timeline = container.querySelector('#review-timeline');
    const elementFor = turn => container.querySelector(`#${turn.elementId}`);
    function filter() {
      let visible = 0;
      for (const turn of model.turns) {
        const match = searchMatches(turn, search.value);
        elementFor(turn).hidden = !match;
        if (match) visible++;
      }
      clear.hidden = !search.value;
      container.querySelector('#review-no-search-results').hidden = visible > 0 || !model.turns.length;
      status.textContent = search.value.trim() ? `${visible} of ${model.turns.length} transcript turns match.` : 'Select a coaching excerpt to find its turn.';
    }
    function jump(turnId, quote) {
      const matches = model.turns.filter(turn => turn.id === turnId);
      if (matches.length !== 1) return;
      const targetTurn = matches[0];
      if (!targetTurn.text.includes(quote)) return;
      const filteredOut = !searchMatches(targetTurn, search.value);
      if (filteredOut) { search.value = ''; filter(); }
      for (const turn of model.turns) {
        const element = elementFor(turn);
        element.classList.remove('review-turn-selected');
        element.querySelector('.review-selected-indicator').hidden = true;
        element.querySelector('.review-turn-words').textContent = turn.text;
      }
      const target = elementFor(targetTurn);
      target.classList.add('review-turn-selected');
      target.querySelector('.review-selected-indicator').hidden = false;
      const location = targetTurn.text.indexOf(quote);
      target.querySelector('.review-turn-words').innerHTML = `${core.escapeHTML(targetTurn.text.slice(0, location))}<mark>${core.escapeHTML(quote)}</mark>${core.escapeHTML(targetTurn.text.slice(location + quote.length))}`;
      activeReview.selectedIndex = targetTurn.index;
      activeReview.selectedQuote = quote;
      target.focus({ preventScroll: true });
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (target.scrollIntoView) target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'nearest' });
      status.textContent = `Showing selected evidence in turn ${targetTurn.index + 1}${filteredOut ? '. Search cleared so the turn is visible' : ''}.`;
    }
    function switchTab(name, focus = false) {
      if (!['coaching', 'objections'].includes(name)) return;
      activeReview.activeTab = name;
      for (const tab of container.querySelectorAll('[data-review-tab]')) {
        const selected = tab.dataset.reviewTab === name;
        tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1;
        if (selected && focus) tab.focus();
      }
      container.querySelector('#review-panel-coaching').hidden = name !== 'coaching';
      container.querySelector('#review-panel-objections').hidden = name !== 'objections';
    }
    search.addEventListener('input', filter);
    clear.addEventListener('click', () => { search.value = ''; filter(); search.focus(); });
    container.onclick = event => {
      const save = event.target.closest('[data-review-save]');
      if (save) { openSaveForm(save); return; }
      const cancel = event.target.closest('[data-review-save-cancel]');
      if (cancel) { const turn = cancel.closest('.review-turn'); cancel.closest('form')?.remove(); turn?.querySelector('[data-review-save]')?.focus(); return; }
      const evidence = event.target.closest('[data-review-turn]');
      if (evidence) { jump(evidence.dataset.reviewTurn, evidence.dataset.reviewQuote); return; }
      const tab = event.target.closest('[data-review-tab]');
      if (tab) { switchTab(tab.dataset.reviewTab); return; }
      if (event.target.closest('[data-review-open-objections]')) window.AcademyLearning?.open?.('objections');
      if (event.target.closest('[data-review-call-source]')) window.AcademyLearning?.fromSession?.(model.session);
    };
    function openSaveForm(button) {
      const turnElement = button.closest('.review-turn'), turnId = button.dataset.reviewSave;
      if (!turnElement || !model.turns.some(turn => turn.id === turnId)) return;
      const existing = turnElement.querySelector('.review-save-form');
      if (existing) { existing.querySelector('textarea')?.focus(); return; }
      const field = `review-save-note-${turnElement.dataset.turnIndex}`;
      turnElement.insertAdjacentHTML('beforeend', `<form class="review-save-form" data-turn-id="${core.escapeHTML(turnId)}"><label for="${field}">Your note (optional)</label><textarea id="${field}" maxlength="1000" rows="2" placeholder="What do you want to remember about this moment?"></textarea><p class="review-save-error inline-error" role="alert" hidden></p><div class="review-save-actions"><button type="submit" class="button button-primary">Save moment</button><button type="button" class="text-button" data-review-save-cancel>Cancel</button></div></form>`);
      turnElement.querySelector('textarea')?.focus();
    }
    async function saveMoment(form) {
      const turn = model.turns.find(item => item.id === form.dataset.turnId), submit = form.querySelector('[type="submit"]'), problem = form.querySelector('.review-save-error');
      if (!turn || submit.disabled) return;
      submit.disabled = true; problem.hidden = true;
      try {
        const result = await core.api('/api/academy/bookmarks', { method: 'POST', body: { sessionId: model.session.id, turnId: turn.id, quote: turn.text.slice(0, 1500), notes: form.querySelector('textarea').value.slice(0, 1000), requestId: core.requestId() } });
        window.AcademyLearning?.onEnvelope?.(result);
        const turnElement = form.closest('.review-turn'), button = turnElement?.querySelector('[data-review-save]');
        form.remove();
        if (button) button.outerHTML = '<span class="review-saved-mark">Saved moment</span>';
        const count = container.querySelector('#review-saved-count');
        if (count) count.innerHTML = savedCountHTML(savedTurnIds(core.getState(), model.session.id).size || 1);
        status.textContent = `Saved turn ${turn.index + 1} to your saved moments.`;
      } catch (error) { problem.textContent = error.message || 'That moment could not be saved. Try again.'; problem.hidden = false; submit.disabled = false; }
    }
    container.onsubmit = event => {
      const form = event.target.closest?.('.review-save-form');
      if (!form) return;
      event.preventDefault();
      saveMoment(form);
    };
    container.onkeydown = event => {
      const tab = event.target.closest('[data-review-tab]');
      if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const name = event.key === 'Home' ? 'coaching' : event.key === 'End' ? 'objections' : tab.dataset.reviewTab === 'coaching' ? 'objections' : 'coaching';
      switchTab(name, true);
    };
    timeline.addEventListener('keydown', event => { if (event.key === 'Escape') search.focus(); });
  }

  window.AcademyReview = Object.freeze({ render, buildModel, linkedQuote, searchMatches });
})();
