(function installNavigation() {
  'use strict';
  const core = window.AcademyCore;
  if (!core || !document.getElementById('primary-navigation')) return;
  const $ = id => document.getElementById(id), h = core.escapeHTML;
  const groups = [
    { id: 'home', label: 'Home', path: '/home', icon: 'M3 11 12 3l9 8v10h-6v-6H9v6H3V11Z' },
    { id: 'practice', label: 'Practice', path: '/practice/scenarios', icon: 'M7 3 3 7c1 7 7 13 14 14l4-4-5-4-3 2-4-4 2-3-4-5Z' },
    { id: 'student', label: 'Interviews & presentations', path: '/prep/interview', icon: 'M4 5h16v10H4V5Zm8 10v4m-4 2h8M8 9h8m-8 3h5' },
    { id: 'objections', label: 'Objections', path: '/practice/objections/coach', icon: 'M4 4h16v12H9l-5 4V4Zm4 4h8m-8 4h5' },
    { id: 'offers', label: 'Offers & scripts', path: '/offers', icon: 'M3 8V3h5l13 13-5 5L3 8Zm4-2h.1M13 10l4 4' },
    { id: 'library', label: 'Library', path: '/library/buyers', icon: 'M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3V4Zm9 2v15' },
    { id: 'review', label: 'Feedback & progress', path: '/review/history', icon: 'M5 3h14v18H5V3Zm4 5h6m-6 4h6m-6 4h3' },
    { id: 'teams', label: 'Team', path: '/teams', icon: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 22v-3a7 7 0 0 1 14 0v3m1-18a3 3 0 0 1 0 6m2 5a5 5 0 0 1 3 4v3' },
  ];
  const destinations = [
    { path: '/home', group: 'home', title: 'Overview', view: 'home' },
    { path: '/practice/scenarios', group: 'practice', title: 'Saved scenarios', view: 'learning', section: 'scenarios' },
    { path: '/today', group: 'practice', title: 'Overview', view: 'today', contextual: true },
    { path: '/practice/new', group: 'practice', title: 'Quick practice', view: 'setup', authorOnly: true },
    { path: '/practice/call', group: 'practice', title: 'Current call', view: 'session', contextual: true },
    { path: '/prep/interview', group: 'student', title: 'Interview practice', view: 'student', track: 'interview', authorOnly: true },
    { path: '/prep/presentation', group: 'student', title: 'Presentation rehearsal', view: 'student', track: 'presentation', authorOnly: true },
    { path: '/practice/objections/coach', group: 'objections', title: 'AI coach', view: 'coach' },
    { path: '/practice/objections', group: 'objections', title: 'Objection map', view: 'learning', section: 'objections' },
    { path: '/practice/objections/quick', group: 'objections', title: 'Quick drill', view: 'objections', authorOnly: true },
    { path: '/offers', group: 'offers', title: 'Saved offers', view: 'learning', section: 'offers' },
    { path: '/workspace/sop', group: 'offers', title: 'SOP builder', view: 'toolkit', tool: 'sop' },
    { path: '/workspace/script', group: 'offers', title: 'Script improver', view: 'toolkit', tool: 'script' },
    { path: '/workspace/prep', group: 'offers', title: 'Call preparation', view: 'toolkit', tool: 'preparation' },
    { path: '/library/buyers', group: 'library', title: 'Buyers', view: 'learning', section: 'buyers', authorOnly: true },
    { path: '/library/companies', group: 'library', title: 'Companies', view: 'learning', section: 'companies', authorOnly: true },
    { path: '/library/calls', group: 'library', title: 'Call sources', view: 'learning', section: 'calls', authorOnly: true },
    { path: '/workspace/references', group: 'library', title: 'Reference notes', view: 'learning', section: 'library', authorOnly: true },
    { path: '/workspace/playbook', group: 'library', title: 'Playbook', view: 'manager', authorOnly: true },
    { path: '/review/history', group: 'review', title: 'Your calls', view: 'history' },
    { path: '/review/progress', group: 'review', title: 'Progress', view: 'learning', section: 'progress' },
    { path: '/learn/plan', group: 'review', title: 'Practice focus', view: 'plan' },
    { path: '/review/bookmarks', group: 'review', title: 'Saved moments', view: 'learning', section: 'feedback' },
    { path: '/review/usage', group: 'review', title: 'AI usage', view: 'usage' },
    { path: '/learn/profile', group: 'review', title: 'Preferences', view: 'learning', section: 'profile' },
    { path: '/review/call', group: 'review', title: 'Call review', view: 'feedback', contextual: true },
    { path: '/teams', group: 'teams', title: 'Team management', view: 'teams' },
  ];
  const routes = new Map(destinations.map(route => [route.path, route]));
  let ready = false, applying = false, current = null, drawerOpen = false, returnFocus = null, queued = null;
  const mobile = window.matchMedia('(max-width: 900px)');
  function parsedHash(hash = window.location.hash) {
    if (!hash || hash === '#') return null;
    if (hash === '#scenario-form') return '/practice/new';
    if (!hash.startsWith('#/')) return /^#[a-zA-Z][a-zA-Z0-9_-]*$/.test(hash) && document.getElementById(hash.slice(1)) ? null : false;
    let path = hash.slice(1).replace(/\/$/, '');
    if (['/learn/courses', '/learn/assessment'].includes(path)) path = '/practice/scenarios';
    // Older links: the combined toolkit page and the removed Offers coach now open the SOP builder.
    if (['/workspace/toolkit', '/offers/coach'].includes(path)) path = '/workspace/sop';
    return routes.has(path) ? path : false;
  }
  function rememberedReviewCall() { try { return window.sessionStorage?.getItem('academy.reviewCall') || ''; } catch { return ''; } }
  function isBusy() { return core.getState().sending || document.body.getAttribute('aria-busy') === 'true'; }
  function setHash(path, replace = false) {
    const hash = `#${path}`;
    const search = core.getState().demoRequested ? '?demo=1' : '';
    if (window.location.hash === hash && window.location.search === search) return;
    window.history[replace ? 'replaceState' : 'pushState'](null, '', `${window.location.pathname}${search}${hash}`);
  }
  /** Which sidebar groups this account sees: student pages need student access, and the chosen experience narrows the rest. */
  function groupVisible(groupId) {
    const state = core.getState(), author = window.AcademyLearning?.getAccess?.().canAuthor !== false;
    if (groupId === 'teams' && state.demoMode === true) return false;
    if (!author && ['offers', 'library', 'student'].includes(groupId)) return false;
    if (groupId === 'student' && state.studentAccess && state.studentAccess.enabled === false) return false;
    if (state.experience === 'sales' && groupId === 'student') return false;
    if (state.experience === 'student' && state.studentAccess?.enabled !== false && ['practice', 'objections', 'offers', 'library'].includes(groupId)) return false;
    return true;
  }
  const studentCall = route => route.path === '/practice/call' && ['interview', 'presentation'].includes((core.getState().session || core.getState().activeSession)?.market);
  function updateNavigation(route) {
    current = route;
    // A student's current interview or Q&A belongs with the student pages, not sales practice.
    const groupId = studentCall(route) ? 'student' : route.group;
    document.body.dataset.destination = route.path;
    document.body.classList.add('task-navigation');
    document.body.dataset.navigationGroup = groupId;
    const group = groups.find(g => g.id === groupId);
    for (const link of document.querySelectorAll('[data-primary-group]')) {
      const selected = link.dataset.primaryGroup === groupId;
      link.classList.toggle('selected', selected);
      if (selected) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    }
    $('navigation-group-label').textContent = group?.label || 'Academy';
    $('navigation-breadcrumb-group').textContent = group?.label || 'Academy';
    const singleCrumb = route.title === group?.label;
    $('navigation-breadcrumb-group').hidden = singleCrumb;
    if ($('navigation-breadcrumb-divider')) $('navigation-breadcrumb-divider').hidden = singleCrumb;
    $('breadcrumb-current').textContent = route.title;
    const author = window.AcademyLearning?.getAccess?.().canAuthor !== false;
    const context = destinations.filter(item => (item.group === groupId || item.path === route.path) && (!item.authorOnly || author) && (!item.contextual || item.path === route.path)).sort((a, b) => (a.group === groupId ? 0 : 1) - (b.group === groupId ? 0 : 1));
    for (const link of document.querySelectorAll('[data-primary-group]')) link.hidden = !groupVisible(link.dataset.primaryGroup);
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
  function renderToday() {
    const state = core.getState(), snap = snapshot(), d = snap.dashboard || {}, resume = state.activeSession;
    const completed = Number(d.week?.completedCalls) || 0, goal = Math.max(1, Number(d.week?.goal) || 3);
    if ($('today-title')) $('today-title').textContent = resume ? 'Continue your practice.' : 'Your practice, at a glance.';
    if ($('today-description')) $('today-description').textContent = 'Your saved scenarios and recent practice stay ready between sessions.';
    $('today-content').innerHTML = `<div class="today-layout"><section class="panel today-next"><p class="eyebrow">${resume ? 'In progress' : 'Saved practice library'}</p><h2>${h(resume ? `Continue your call${resume.buyerName ? ` with ${resume.buyerName}` : ''}.` : 'Pick up where you left off.')}</h2><p>${h(resume?.context?.objective || 'Choose a saved buyer and situation. Start a voice call, practice in text, or create a focused variation when you want a new challenge.')}</p><div class="today-actions">${resume ? '<button type="button" class="button button-primary" id="today-resume">Resume saved call</button>' : '<a class="button button-primary" href="#/practice/scenarios" data-route="/practice/scenarios">Open saved scenarios</a>'}<a class="text-button" href="#/review/history" data-route="/review/history">Recent calls →</a></div></section><aside class="panel today-focus"><p class="eyebrow">Practice this week</p><h2>${completed} <span>/ ${goal} calls</span></h2><progress max="${goal}" value="${Math.min(completed,goal)}" aria-label="Completed calls toward weekly goal"></progress><p class="today-small">A practice goal tracks activity, not sales competence. UTC weeks.</p><a class="text-button" href="#/review/progress" data-route="/review/progress">See progress →</a></aside></div>`;
  }
  async function apply(path, { replace = false, writeHash = true } = {}) {
    if (!ready) return;
    if (applying) { queued = { path, replace, writeHash }; return; }
    let route = routes.get(path);
    if (!route) return;
    if (!groupVisible(route.group) && !route.contextual) route = routes.get('/home');
    if (route.authorOnly && window.AcademyLearning?.getAccess?.().canAuthor === false) route = routes.get('/practice/scenarios');
    if (isBusy()) { core.notice('Wait for the current response to finish before changing sections.'); if (current) setHash(current.path, true); return; }
    const scenarioAnchor = window.location.hash === '#scenario-form' && path === '/practice/new';
    core.rememberDraft(); setDrawer(false); applying = true;
    const previous = current;
    try {
      // Mark the destination before awaiting its data, so the sidebar and tabs never lag behind the page content.
      updateNavigation(route);
      if (route.view === 'learning') await window.AcademyLearning.open(route.section);
      else if (route.view === 'teams') await window.AcademyTeams.open();
      else if (['objections', 'toolkit', 'manager'].includes(route.view)) { await window.AcademyFeatures.open(route.view); if (route.tool) window.AcademyToolStudio?.select(route.tool); }
      else if (route.view === 'plan') await core.openPlan({ fromFeedback: false });
      else if (route.view === 'history') { core.renderHistory(); core.showView('history'); }
      else if (route.view === 'session') {
        const session = core.getState().session || core.getState().activeSession;
        if (!session || session.assessment) { await applyFallback('/practice/scenarios'); return; }
        if (core.getState().session?.id === session.id) { core.renderSession(); core.showView('session'); }
        else await core.openSession(session.id);
      } else if (route.view === 'feedback') {
        // After a refresh, reopen the call this tab last reviewed (its ID is kept out of the URL).
        if (!core.getState().session?.assessment) {
          const id = rememberedReviewCall();
          if (id && core.getState().sessions?.some(item => item.id === id && item.assessment)) await core.openSession(id);
        }
        if (!core.getState().session?.assessment) { await applyFallback('/review/history'); return; }
        core.renderFeedback(); core.showView('feedback');
      } else if (route.view === 'today') { renderToday(); core.showView('today'); }
      else if (route.view === 'home') { window.AcademyHome?.render(); core.showView('home'); }
      else if (route.view === 'coach') core.showView('coach');
      else if (route.view === 'usage') { window.AcademyUsage?.render(); core.showView('usage'); }
      else if (route.view === 'student') await window.AcademyStudentPractice?.open(route.track);
      else core.showView('setup');
      updateNavigation(route); if (writeHash) setHash(route.path, replace); else if (window.location.hash !== `#${route.path}` && !scenarioAnchor) setHash(route.path, true);
      if (scenarioAnchor) $('scenario-form')?.scrollIntoView();
    } catch (err) { core.notice(err.message || 'That section could not be opened. Try again.', true); if (previous) updateNavigation(previous); if (current) setHash(current.path, true); }
    finally { applying = false; if (queued) { const pending = queued; queued = null; apply(pending.path, pending).catch(err => core.notice(err.message, true)); } }
  }
  async function applyFallback(path) { applying = false; await apply(path, { replace: true }); }
  function reflectView(view) {
    if (!ready || applying) return;
    let route;
    if (view === 'learning') route = destinations.find(r => r.view === 'learning' && r.section === window.AcademyLearning?.getSection?.());
    else if (view === 'student') route = current?.view === 'student' ? current : routes.get('/prep/interview');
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
    const initial = parsed || (preserved || core.getState().activeSession ? '/practice/call' : '/home');
    if (parsed === false && preserved) { const route = routes.get('/practice/call'); updateNavigation(route); setHash(route.path, true); return; }
    await apply(initial, { replace: true });
  }
  $('primary-navigation').innerHTML = groups.map(g => `<a href="#${g.path}" class="primary-nav-link" data-route="${g.path}" data-primary-group="${g.id}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${g.icon}"/></svg><span>${g.label}</span></a>`).join('');
  document.addEventListener('click', event => {
    const route = event.target.closest('[data-route]');
    if (route && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && (!event.button || event.button === 0)) { event.preventDefault(); apply(route.dataset.route).catch(err => core.notice(err.message, true)); return; }
    if (event.target.closest('#today-resume')) { apply('/practice/call').catch(err => core.notice(err.message, true)); return; }

  });
  $('navigation-menu').addEventListener('click', () => setDrawer(!drawerOpen));
  $('navigation-backdrop').addEventListener('click', () => setDrawer(false));
  document.addEventListener('keydown', event => {
    if (!drawerOpen) return;
    if (event.key === 'Escape') { event.preventDefault(); setDrawer(false); }
    else if (event.key === 'Tab') {
      const focusable = [...$('app-navigation').querySelectorAll('a,button')].filter(e => !e.disabled && !e.hidden), first = focusable[0], last = focusable.at(-1);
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
    else if (path === false) { if (core.getState().view === 'session' && core.getState().session && !core.getState().session.assessment) { const route = routes.get('/practice/call'); updateNavigation(route); setHash(route.path, true); } else apply('/practice/scenarios', { replace: true }); }
  });
  core.addViews({ today: 'Today', coach: 'AI coach', usage: 'AI usage' });
  window.AcademyNavigation = Object.freeze({ onBootstrap, onViewChange: reflectView, onSubsectionChange, onEnvelope: () => { if (ready && core.getState().view === 'today') renderToday(); if (ready && core.getState().view === 'home') window.AcademyHome?.render(); }, navigate: path => apply(path), isApplying: () => applying, refresh: () => { if (!ready || !current) return; if (!groupVisible(current.group) && !current.contextual) apply('/home', { replace: true }); else updateNavigation(current); } });
  if (core.getState().booted) onBootstrap();
})();
