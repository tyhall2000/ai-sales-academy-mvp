(function installHome() {
  'use strict';
  // Home: one page of real practice numbers. Every figure comes from the
  // server-computed learning dashboard or the saved library; nothing is
  // estimated here, and an unmeasured value is shown as a dash.
  const core = window.AcademyCore;
  if (!core || !document.getElementById('home-view')) return;
  const $ = id => document.getElementById(id), h = value => core.escapeHTML(String(value ?? '')), list = value => Array.isArray(value) ? value : [];
  const STATUS = { demonstrated: 'Demonstrated', developing: 'Developing', needs_practice: 'Needs practice', not_observed: 'Not observed' };
  const teams = { loaded: false, loading: false, rows: [], error: '' };
  const snapshot = () => window.AcademyLearning?.getSnapshot?.() || core.getState().academy || {};
  const link = (path, text, primary = false) => `<a class="button ${primary ? 'button-primary' : 'button-secondary'}" href="#${path}" data-route="${path}">${text}</a>`;
  const tile = (label, value, detail, extra = '') => `<div class="home-tile"><p class="home-tile-label">${label}</p><p class="home-tile-value">${value}</p><p class="home-tile-detail">${detail}</p>${extra}</div>`;
  const when = value => { const d = new Date(value); return Number.isFinite(d.getTime()) ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''; };
  const minutes = value => value === null || value === undefined ? '—' : value >= 60 ? `${Math.floor(value / 60)}h ${Math.round(value % 60)}m` : `${value} min`;

  function activity(series) {
    const days = list(series).slice(-28), peak = Math.max(1, ...days.map(day => Number(day.completedCalls) || 0)), total = days.reduce((sum, day) => sum + (Number(day.completedCalls) || 0), 0);
    if (!days.length) return '';
    return `<section class="panel home-panel"><div class="home-panel-head"><h2>Practice calls, last ${days.length} days</h2><span>${total} ${total === 1 ? 'call' : 'calls'}</span></div><div class="home-bars" role="img" aria-label="${total} practice calls in the last ${days.length} days">${days.map(day => { const count = Number(day.completedCalls) || 0; return `<span class="home-bar${count ? '' : ' empty'}" style="height:${count ? Math.max(12, Math.round(count / peak * 100)) : 4}%" title="${h(day.date)}: ${count} ${count === 1 ? 'call' : 'calls'}"></span>`; }).join('')}</div><div class="home-bars-axis"><span>${h(when(days[0].date))}</span><span>${h(when(days.at(-1).date))}</span></div></section>`;
  }
  function skills(readiness) {
    const rows = list(readiness?.skills);
    return `<section class="panel home-panel"><div class="home-panel-head"><h2>Skill evidence</h2>${link('/review/progress', 'Progress')}</div><ul class="home-skills">${rows.map(skill => { const observed = Number(skill.observedCount) || 0, shown = Number(skill.demonstratedCount) || 0; return `<li data-status="${h(skill.latestStatus)}"><div class="home-skill-top"><strong>${h(skill.label)}</strong><span class="home-status">${h(STATUS[skill.latestStatus] || 'Not observed')}</span></div><div class="home-track"><span style="width:${observed ? Math.round(shown / observed * 100) : 0}%"></span></div><p>${observed ? `Demonstrated in ${shown} of ${observed} observed ${observed === 1 ? 'call' : 'calls'}` : 'No usable observation yet'}</p></li>`; }).join('')}</ul><p class="home-note">${h(readiness?.label || 'No call evidence yet')}. Based on transcript-checked practice only; it is not a forecast or a certification.</p></section>`;
  }
  function next(d, resume) {
    const actions = list(d.nextActions).slice(0, 3), due = list(d.duePractice).length;
    const items = actions.map(item => `<li><strong>${h(item.label)}</strong><span>${h(item.reason || '')}</span></li>`).join('');
    const primary = resume ? '<button type="button" class="button button-primary" id="home-resume">Resume your call</button>' : link('/practice/scenarios', 'Start a practice call', true);
    return `<section class="panel home-panel home-next"><div class="home-panel-head"><h2>${resume ? 'A call is in progress' : 'Next step'}</h2>${due ? `<span>${due} due</span>` : ''}</div>${resume ? `<p class="home-lead">${h(resume.context?.objective || 'Pick the conversation back up where you left it.')}</p>` : items ? `<ul class="home-actions-list">${items}</ul>` : '<p class="home-lead">Choose a saved scenario and have a conversation. Your next focus appears here after the review.</p>'}<div class="home-buttons">${primary}${link('/learn/plan', 'Practice focus')}</div></section>`;
  }
  function recent() {
    const calls = list(core.getState().sessions).filter(session => session.assessment).slice(0, 5);
    const body = calls.length ? `<ul class="home-calls">${calls.map(call => { const sample = call.mode === 'walkthrough', observed = list(call.assessment?.skills).filter(skill => skill.status !== 'not_observed'), shown = observed.filter(skill => skill.status === 'demonstrated').length; return `<li><div><strong>${h(sample ? 'Sample walkthrough' : call.scenarioTitle || call.buyerName || 'Practice call')}</strong><span>${h(when(call.updatedAt || call.createdAt))}${sample ? ' · fixed illustration, not counted' : ` · ${shown} of ${observed.length} observed skills demonstrated`}</span></div><button type="button" class="button button-secondary" data-home-call="${h(call.id)}">Review</button></li>`; }).join('')}</ul>` : '<p class="home-lead">Reviewed calls appear here.</p>';
    return `<section class="panel home-panel"><div class="home-panel-head"><h2>Recent calls</h2>${link('/review/history', 'All calls')}</div>${body}</section>`;
  }
  function libraryPanel(library) {
    const count = key => list(library[key]).length;
    const rows = [['/practice/scenarios', 'Scenarios', count('scenarios')], ['/practice/objections', 'Objections', count('objections')], ['/practice/scenarios', 'Folders', count('folders')], ['/offers', 'Offers', count('offers')], ['/library/buyers', 'Buyers', count('buyers')], ['/library/calls', 'Call sources', count('callSources')]];
    return `<section class="panel home-panel"><div class="home-panel-head"><h2>Your library</h2></div><ul class="home-library">${rows.map(([path, label, value]) => `<li><a href="#${path}" data-route="${path}"><span>${label}</span><strong>${value}</strong></a></li>`).join('')}</ul></section>`;
  }
  function teamPanel() {
    const access = window.AcademyLearning?.getAccess?.() || {}, admin = list(access.teams).filter(team => team.status === 'active' && ['owner', 'manager'].includes(team.role));
    if (!admin.length) return '';
    const body = teams.error ? `<p class="home-lead">${h(teams.error)}</p>` : !teams.loaded ? '<p class="home-lead">Loading team practice…</p>' : `<table class="home-table"><thead><tr><th scope="col">Team</th><th scope="col">Active members</th><th scope="col">Members who shared</th><th scope="col">Shared results</th><th scope="col">Active assignments</th><th scope="col">Last shared</th></tr></thead><tbody>${teams.rows.map(row => `<tr><th scope="row">${h(row.name)}</th><td>${row.members}</td><td>${row.sharing} of ${row.members}</td><td>${row.shared}</td><td>${row.assignments}</td><td>${row.last ? h(when(row.last)) : '—'}</td></tr>`).join('')}</tbody></table><p class="home-note">Counts only assigned results that learners chose to share. Personal practice is never included. Open a team for skill evidence by member and assignment.</p>`;
    return `<section class="panel home-panel home-wide"><div class="home-panel-head"><h2>Team practice</h2>${link('/teams', 'Team analytics')}</div>${body}</section>`;
  }
  async function loadTeams() {
    const access = window.AcademyLearning?.getAccess?.() || {}, admin = list(access.teams).filter(team => team.status === 'active' && ['owner', 'manager'].includes(team.role));
    if (!admin.length || teams.loaded || teams.loading) return;
    teams.loading = true;
    try {
      const rows = [];
      for (const team of admin) { const totals = (await core.api(`/api/teams/${encodeURIComponent(team.id)}/analytics`)).analytics?.totals || {}; rows.push({ name: team.name, members: Number(totals.activeMembers) || 0, sharing: Number(totals.membersWhoShared) || 0, shared: Number(totals.sharedResults) || 0, assignments: Number(totals.activeAssignments) || 0, last: totals.lastSharedAt || null }); }
      teams.rows = rows; teams.loaded = true;
    } catch (err) { teams.error = err?.message || 'Team practice could not be loaded.'; teams.loaded = true; }
    finally { teams.loading = false; if (core.getState().view === 'home') render(); }
  }
  function render() {
    const state = core.getState(), snap = snapshot(), d = snap.dashboard || {}, library = snap.library || {}, resume = state.activeSession;
    const totals = d.totals || {}, week = d.week || {}, score = d.practiceScore || {}, goal = Math.max(1, Number(week.goal) || 3), done = Number(week.completedCalls) || 0, streak = Number(d.streak?.currentDays) || 0;
    $('home-content').innerHTML = `<div class="home-tiles">${
      tile('Calls this week', `${done}<span> / ${goal}</span>`, streak ? `${streak}-day streak` : 'Weekly goal from your preferences', `<div class="home-track"><span style="width:${Math.min(100, Math.round(done / goal * 100))}%"></span></div>`)}${
      tile('Practice calls reviewed', String(Number(totals.completedCalls) || 0), `${Number(totals.observedCalls) || 0} with usable skill evidence`)}${
      tile('Voice practice time', minutes(totals.practiceMinutes), totals.practiceMinutes === null || totals.practiceMinutes === undefined ? 'Measured on voice calls only' : `Across ${Number(totals.measuredVoiceCalls) || 0} measured voice ${totals.measuredVoiceCalls === 1 ? 'call' : 'calls'}`)}${
      tile('Practice score', score.score === null || score.score === undefined ? '—' : `${score.score}<span> / 100</span>`, score.score === null || score.score === undefined ? `Needs all four skills observed (${Number(score.observedSkills) || 0} of 4 so far)` : `${score.evidenceLevel === 'limited' ? 'Limited evidence' : 'Evidence forming'} · a practice rubric, not a revenue forecast`)}
    </div><div class="home-grid"><div class="home-col">${next(d, resume)}${activity(d.timeSeries)}${libraryPanel(library)}</div><div class="home-col">${skills(d.readiness)}${recent()}</div>${teamPanel()}</div>`;
    loadTeams();
  }
  $('home-view').addEventListener('click', event => {
    const call = event.target.closest('[data-home-call]');
    if (call) { core.openSession(call.dataset.homeCall).catch(err => core.notice(err.message, true)); return; }
    if (event.target.closest('#home-resume')) window.AcademyNavigation?.navigate('/practice/call');
  });
  core.addViews({ home: 'Home' });
  window.AcademyHome = Object.freeze({ render });
})();
