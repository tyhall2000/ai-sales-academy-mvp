(function installNavigation() {
  'use strict';
  const core = window.AcademyCore;
  if (!core || !document.getElementById('primary-navigation')) return;
  const $ = id => document.getElementById(id), h = core.escapeHTML;
  const groups = [
    { id: 'today', label: 'Today', path: '/today', icon: 'M4 5h16v15H4V5Zm4-3v6m8-6v6M4 10h16' },
    { id: 'practice', label: 'Practice', path: '/practice/new', icon: 'M7 3 3 7c1 7 7 13 14 14l4-4-5-4-3 2-4-4 2-3-4-5Z' },
    { id: 'learn', label: 'Learn', path: '/learn/courses', icon: 'M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3V4Zm9 2v15' },
    { id: 'review', label: 'Review', path: '/review/history', icon: 'M5 3h14v18H5V3Zm4 5h6m-6 4h6m-6 4h3' },
    { id: 'workspace', label: 'Workspace', path: '/workspace/toolkit', icon: 'M3 7h18v14H3V7Zm5 0V3h8v4M3 12h18' },
    { id: 'teams', label: 'Teams', path: '/teams', icon: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 22v-3a7 7 0 0 1 14 0v3m1-18a3 3 0 0 1 0 6m2 5a5 5 0 0 1 3 4v3' },
  ];
  const destinations = [
    { path: '/today', group: 'today', title: 'Today', view: 'today' },
    { path: '/practice/new', group: 'practice', title: 'New call', view: 'setup' },
    { path: '/practice/scenarios', group: 'practice', title: 'Scenarios', view: 'learning', section: 'scenarios' },
    { path: '/practice/objections', group: 'practice', title: 'Objection lab', view: 'objections' },
    { path: '/practice/call', group: 'practice', title: 'Current call', view: 'session', contextual: true },
    { path: '/learn/courses', group: 'learn', title: 'Courses', view: 'learning', section: 'courses' },
    { path: '/learn/plan', group: 'learn', title: 'Focused plan', view: 'plan' },
    { path: '/learn/assessment', group: 'learn', title: 'Knowledge check', view: 'learning', section: 'assessment' },
    { path: '/learn/profile', group: 'learn', title: 'Preferences', view: 'learning', section: 'profile' },
    { path: '/review/history', group: 'review', title: 'Call history', view: 'history' },
    { path: '/review/bookmarks', group: 'review', title: 'Saved moments', view: 'learning', section: 'feedback' },
    { path: '/review/progress', group: 'review', title: 'Progress', view: 'learning', section: 'progress' },
    { path: '/review/call', group: 'review', title: 'Call review', view: 'feedback', contextual: true },
    { path: '/workspace/toolkit', group: 'workspace', title: 'Toolkit', view: 'toolkit' },
    { path: '/workspace/playbook', group: 'workspace', title: 'Personal playbook', view: 'manager' },
    { path: '/workspace/references', group: 'workspace', title: 'Reference notes', view: 'learning', section: 'library' },
    { path: '/teams', group: 'teams', title: 'Your teams', view: 'teams' },
  ];
  const routes = new Map(destinations.map(route => [route.path, route]));
  let ready = false, applying = false, current = null, drawerOpen = false, returnFocus = null, queued = null;
  const mobile = window.matchMedia('(max-width: 900px)');
  function parsedHash(hash = window.location.hash) {
    if (!hash || hash === '#') return null;
    if (hash === '#scenario-form') return '/practice/new';
    if (!hash.startsWith('#/')) return /^#[a-zA-Z][a-zA-Z0-9_-]*$/.test(hash) && document.getElementById(hash.slice(1)) ? null : false;
    const path = hash.slice(1).replace(/\/$/, '');
    return routes.has(path) ? path : false;
  }
  function isBusy() { return core.getState().sending || document.body.getAttribute('aria-busy') === 'true'; }
  function setHash(path, replace = false) {
    const hash = `#${path}`;
    if (window.location.hash === hash && !window.location.search) return;
    window.history[replace ? 'replaceState' : 'pushState'](null, '', `${window.location.pathname}${hash}`);
  }
  function updateNavigation(route) {
    current = route;
    document.body.dataset.destination = route.path;
    document.body.classList.add('task-navigation');
    document.body.dataset.navigationGroup = route.group;
    const group = groups.find(g => g.id === route.group);
    for (const link of document.querySelectorAll('[data-primary-group]')) {
      const selected = link.dataset.primaryGroup === route.group;
      link.classList.toggle('selected', selected);
      if (selected) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    }
    $('navigation-group-label').textContent = group?.label || 'Academy';
    $('navigation-breadcrumb-group').textContent = group?.label || 'Academy';
    const singleCrumb = route.title === group?.label;
    $('navigation-breadcrumb-group').hidden = singleCrumb;
    if ($('navigation-breadcrumb-divider')) $('navigation-breadcrumb-divider').hidden = singleCrumb;
    $('breadcrumb-current').textContent = route.title;
    const context = destinations.filter(item => item.group === route.group && (!item.contextual || item.path === route.path));
    $('context-navigation').hidden = context.length < 2;
    $('context-navigation').innerHTML = context.map(item => `<a href="#${item.path}" data-route="${item.path}"${item.path === route.path ? ' aria-current="page"' : ''}>${h(item.title)}</a>`).join('');
    $('al-tabs')?.setAttribute('aria-hidden', 'true');
  }
  function setDrawer(open) {
    drawerOpen = mobile.matches && open;
    const panel = $('app-navigation');
    document.body.classList.toggle('navigation-open', drawerOpen);
    $('navigation-menu').setAttribute('aria-expanded', String(drawerOpen));
    $('navigation-backdrop').hidden = !drawerOpen;
    const workspace = document.querySelector('.workspace'); if (workspace) workspace.inert = drawerOpen;
    if (mobile.matches) {
      panel.inert = !drawerOpen;
      if (drawerOpen) { panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', 'Academy navigation'); returnFocus = $('navigation-menu'); panel.querySelector('a').focus(); }
      else { panel.removeAttribute('role'); panel.removeAttribute('aria-modal'); if (returnFocus?.isConnected) returnFocus.focus(); returnFocus = null; }
    } else { panel.inert = false; panel.removeAttribute('role'); panel.removeAttribute('aria-modal'); }
  }
  function snapshot() { return window.AcademyLearning?.getSnapshot?.() || core.getState().academy || {}; }
  function nextRoute(action) { if (action.type === 'onboarding') return '/learn/profile'; if (action.type === 'diagnostic') return '/learn/assessment'; if (action.courseId) return '/learn/courses'; return '/practice/scenarios'; }
  function renderToday() {
    const state = core.getState(), snap = snapshot(), d = snap.dashboard || {}, actions = Array.isArray(d.nextActions) ? d.nextActions : [];
    const action = actions[0], resume = state.activeSession, goal = Math.max(1, Number(d.week?.goal) || 3), completed = Number(d.week?.completedCalls) || 0;
    const resumeBuyer = resume?.buyerName || resume?.persona?.name || '';
    if ($('today-title')) $('today-title').textContent = resume ? 'Continue your practice.' : 'Choose your next session.';
    if ($('today-description')) $('today-description').textContent = resume ? 'Your saved conversation is ready when you are.' : 'Follow a learning step or set up a conversation.';
    const focus = d.recommendations?.focusSkill || state.studioNextExercise?.focusSkillId;
    const focusLabel = (snap.catalog?.skills || []).find(s => s.id === focus)?.label || 'Gather a baseline';
    $('today-content').innerHTML = `<div class="today-layout"><section class="panel today-next"><p class="eyebrow">${resume ? 'Continue your conversation' : 'Suggested next step'}</p><h2>${h(resume ? resumeBuyer ? `Continue your call with ${resumeBuyer}.` : 'Continue your saved call.' : action?.label || 'Choose a conversation to practice.')}</h2><p>${h(resume ? resume.context?.objective ? `Goal: ${resume.context.objective}` : 'Continue with the offer and buyer context saved in this conversation.' : action?.reason || 'Use your own offer and a fictional buyer. You can choose voice or text.')}</p><div class="today-actions">${resume ? '<button type="button" class="button button-primary" id="today-resume">Resume saved call</button>' : `<button type="button" class="button button-primary" id="today-next-action">${h(action?.type === 'diagnostic' ? 'Start knowledge check' : action?.type === 'onboarding' ? 'Set my preferences' : action?.courseId ? 'Open focused lesson' : 'Set up a call')} <span aria-hidden="true">→</span></button>`}<a class="text-button" href="#/practice/new" data-route="/practice/new">Start a new call</a></div></section><aside class="panel today-focus"><p class="eyebrow">Your practice this week</p><h2>${completed} <span>/ ${goal} calls</span></h2><progress max="${goal}" value="${Math.min(completed, goal)}" aria-label="Completed calls toward your weekly practice goal"></progress><p class="today-small">Weekly goals use UTC weeks. A goal tracks practice, not sales competence.</p><div class="today-focus-label"><span>Next practice focus</span><strong>${h(focusLabel)}</strong></div><a class="text-button" href="#/review/progress" data-route="/review/progress">See practice progress →</a></aside></div>${!resume && actions.length > 1 ? `<section class="today-following"><h2>After that</h2>${actions.slice(1, 3).map((a, i) => `<button type="button" class="today-following-action" data-today-action="${i + 1}"><span>${h(a.label)}</span><span aria-hidden="true">→</span></button>`).join('')}</section>` : ''}`;
  }
  async function apply(path, { replace = false, writeHash = true } = {}) {
    if (!ready) return;
    if (applying) { queued = { path, replace, writeHash }; return; }
    const route = routes.get(path);
    if (!route) return;
    if (isBusy()) { core.notice('Wait for the current response to finish before changing sections.'); if (current) setHash(current.path, true); return; }
    const scenarioAnchor = window.location.hash === '#scenario-form' && path === '/practice/new';
    core.rememberDraft(); setDrawer(false); applying = true;
    try {
      if (route.view === 'learning') await window.AcademyLearning.open(route.section);
      else if (route.view === 'teams') await window.AcademyTeams.open();
      else if (['objections', 'toolkit', 'manager'].includes(route.view)) await window.AcademyFeatures.open(route.view);
      else if (route.view === 'plan') await core.openPlan({ fromFeedback: false });
      else if (route.view === 'history') { core.renderHistory(); core.showView('history'); }
      else if (route.view === 'session') {
        const session = core.getState().session || core.getState().activeSession;
        if (!session || session.assessment) { await applyFallback('/practice/new'); return; }
        if (core.getState().session?.id === session.id) { core.renderSession(); core.showView('session'); }
        else await core.openSession(session.id);
      } else if (route.view === 'feedback') {
        if (!core.getState().session?.assessment) { await applyFallback('/review/history'); return; }
        core.renderFeedback(); core.showView('feedback');
      } else if (route.view === 'today') { renderToday(); core.showView('today'); }
      else core.showView('setup');
      updateNavigation(route); if (writeHash) setHash(route.path, replace); else if (window.location.hash !== `#${route.path}` && !scenarioAnchor) setHash(route.path, true);
      if (scenarioAnchor) $('scenario-form')?.scrollIntoView();
    } catch (err) { core.notice(err.message || 'That section could not be opened. Try again.', true); if (current) setHash(current.path, true); }
    finally { applying = false; if (queued) { const pending = queued; queued = null; apply(pending.path, pending).catch(err => core.notice(err.message, true)); } }
  }
  async function applyFallback(path) { applying = false; await apply(path, { replace: true }); }
  function reflectView(view) {
    if (!ready || applying) return;
    let route;
    if (view === 'learning') route = destinations.find(r => r.view === 'learning' && r.section === window.AcademyLearning?.getSection?.());
    else route = destinations.find(r => r.view === view);
    if (!route) return;
    updateNavigation(route); setHash(route.path);
  }
  function onSubsectionChange(view, section) { if (!ready || applying || view !== 'learning') return; const route = destinations.find(r => r.view === view && r.section === section); if (route) { updateNavigation(route); setHash(route.path); } }
  async function onBootstrap() {
    if (ready) { if (core.getState().view === 'today') renderToday(); return; }
    ready = true; document.body.classList.add('task-navigation');
    const parsed = parsedHash();
    const preserved = core.getState().view === 'session' && core.getState().session && !core.getState().session.assessment;
    const initial = parsed || (preserved || core.getState().activeSession ? '/practice/call' : '/today');
    if (parsed === false && preserved) { const route = routes.get('/practice/call'); updateNavigation(route); setHash(route.path, true); return; }
    await apply(initial, { replace: true });
  }
  $('primary-navigation').innerHTML = groups.map(g => `<a href="#${g.path}" class="primary-nav-link" data-route="${g.path}" data-primary-group="${g.id}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${g.icon}"/></svg><span>${g.label}</span></a>`).join('');
  document.addEventListener('click', event => {
    const route = event.target.closest('[data-route]');
    if (route && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && (!event.button || event.button === 0)) { event.preventDefault(); apply(route.dataset.route).catch(err => core.notice(err.message, true)); return; }
    if (event.target.closest('#today-resume')) { apply('/practice/call').catch(err => core.notice(err.message, true)); return; }
    const actionButton = event.target.closest('#today-next-action,[data-today-action]');
    if (actionButton) {
      const actions = snapshot().dashboard?.nextActions || [], index = actionButton.dataset.todayAction === undefined ? 0 : Number(actionButton.dataset.todayAction), action = actions[index];
      if (action?.courseId && action.lessonId) { window.AcademyLearning.openLesson?.(action.courseId, action.lessonId); }
      else apply(action ? nextRoute(action) : '/practice/new').catch(err => core.notice(err.message, true));
    }
  });
  $('navigation-menu').addEventListener('click', () => setDrawer(!drawerOpen));
  $('navigation-backdrop').addEventListener('click', () => setDrawer(false));
  document.addEventListener('keydown', event => {
    if (!drawerOpen) return;
    if (event.key === 'Escape') { event.preventDefault(); setDrawer(false); }
    else if (event.key === 'Tab') {
      const focusable = [...$('app-navigation').querySelectorAll('a,button')].filter(e => !e.disabled), first = focusable[0], last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });
  mobile.addEventListener('change', () => setDrawer(false)); setDrawer(false);
  window.addEventListener('hashchange', () => {
    if (!ready) return;
    if (window.location.hash === '#scenario-form') { if (core.getState().view !== 'setup') apply('/practice/new', { writeHash: false }).then(() => $('scenario-form')?.scrollIntoView()); return; }
    const path = parsedHash();
    if (path) apply(path, { writeHash: false }).catch(err => core.notice(err.message, true));
    else if (path === false) { if (core.getState().view === 'session' && core.getState().session && !core.getState().session.assessment) { const route = routes.get('/practice/call'); updateNavigation(route); setHash(route.path, true); } else apply('/today', { replace: true }); }
  });
  core.addViews({ today: 'Today' });
  window.AcademyNavigation = Object.freeze({ onBootstrap, onViewChange: reflectView, onSubsectionChange, onEnvelope: () => { if (ready && core.getState().view === 'today') renderToday(); }, navigate: path => apply(path), isApplying: () => applying });
  if (core.getState().booted) onBootstrap();
})();
