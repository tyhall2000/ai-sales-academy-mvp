'use strict';

const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const state = { csrfToken: '', settings: {}, skills: [], lessons: [], scenarios: [], profile: null, sessions: [], nextExercise: null, studioNextExercise: null, session: null, activeSession: null, drafts: new Map(), view: 'setup', sending: false, booted: false, hosted: false, account: null, accountAccess: null, workspaceAccess: null, connectionChecked: false, pendingStart: null, pendingMessage: null, pendingAssessment: null, pendingRetry: null };
state.demoRequested = new URLSearchParams(window.location.search).getAll('demo').includes('1');
state.demoMode = false;
const statusLabels = { not_observed: 'Not observed', needs_practice: 'Needs practice', developing: 'Developing', demonstrated: 'Demonstrated' };
const viewNames = { setup: 'Your next conversation', session: 'Practice conversation', feedback: 'Your call feedback', plan: 'Your practice focus', history: 'Your practice history' };
const requestId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
let recognition = null;
let speechDraft = '';
let dictationSessionId = null;
let accountCheckPromise = null;
let authReloading = false;
let authChannel = null;
try { if (typeof window.BroadcastChannel === 'function') authChannel = new window.BroadcastChannel('academy-auth'); } catch { /* Focus checks still protect browsers without cross-tab messages. */ }

async function api(path, options = {}) {
  const method = options.method || 'GET';
  const headers = { 'Content-Type': 'application/json' };
  if (state.demoRequested) headers['X-Academy-Demo'] = '1';
  if (method !== 'GET') headers['X-CSRF-Token'] = state.csrfToken;
  const response = await fetch(path, { method, headers, credentials: 'same-origin', ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}) });
  if (state.demoRequested && response.ok && response.headers.get('X-Academy-Demo') !== '1') {
    const message = 'The server could not verify a separate demo workspace. Try again or exit the demo.';
    showDemoUnavailable(message, { retry: true });
    throw new Error(message);
  }
  let result;
  try { result = await response.json(); } catch { throw new Error('The app returned an unreadable response. Please try again.'); }
  if (!response.ok) {
    const error = new Error(result.error?.message || result.message || 'That request could not be completed. Please try again.');
    error.code = result.error?.code || result.code;
    const accountBlocked = ['EMAIL_NOT_VERIFIED','ACCOUNT_SUSPENDED','ACCOUNT_ACCESS_CANCELED'].includes(error.code);
    if (state.demoRequested) {
      if (response.status === 401) showDemoUnavailable('Your owner session ended. Sign in again to reopen the demo.', { signIn: true });
      else if (response.status === 403 && (accountBlocked || error.code === 'OWNER_REQUIRED')) showDemoUnavailable('Demo mode requires access from the verified owner account.');
    } else {
      if (response.status === 401 && error.code === 'AUTH_REQUIRED') redirectToLogin();
      if (response.status === 403 && accountBlocked) redirectToAccountPage(error.code === 'EMAIL_NOT_VERIFIED' ? '/verify-email' : '/access-restricted');
    }
    throw error;
  }
  return result;
}

function notice(message, error = false) {
  const element = $('#notice');
  element.textContent = message;
  element.classList.toggle('error', error);
  element.hidden = !message;
}

function fieldError(id, message) {
  const element = $(id);
  element.textContent = message || '';
  element.hidden = !message;
}

function busy(active, title = 'Getting ready…', description = 'This can take a few seconds.') {
  $('#busy-title').textContent = title;
  $('#busy-description').textContent = description;
  $('#busy-overlay').hidden = !active;
  $('.app-shell').inert = active;
  document.body.setAttribute('aria-busy', String(active));
  if (!active) {
    if (state.view === 'session' && state.session?.mode !== 'walkthrough' && !state.session?.assessment) $('#message-input').focus({ preventScroll: true });
    else $('#main').focus({ preventScroll: true });
  }
}

function showView(name, { keepNotice = false } = {}) {
  stopListening();
  window.AcademyFeatures?.onViewChange?.(name);
  window.AcademyLearning?.onViewChange?.(name);
  window.AcademyTeams?.onViewChange?.(name);
  if (name !== 'session') globalThis.speechSynthesis?.cancel();
  state.view = name;
  document.body.dataset.view = name;
  $$('.view').forEach(view => { view.hidden = view.id !== `${name}-view`; });
  const navigation = ['plan', 'history', 'objections', 'toolkit', 'manager', 'learning', 'teams'].includes(name) ? name : 'practice';
  $$('.nav-item').forEach(item => {
    const active = item.dataset.nav === navigation || (item.id === 'learning-center-nav' && navigation === 'learning') || (item.id === 'teams-nav' && navigation === 'teams');
    item.classList.toggle('active', active);
    if (active) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current');
  });
  $('#breadcrumb-current').textContent = viewNames[name];
  if (!keepNotice) notice('');
  window.scrollTo({ top: 0, behavior: 'auto' });
  $('#main').focus({ preventScroll: true });
  window.AcademyNavigation?.onViewChange?.(name);
}

function rememberDraft() {
  if (state.view === 'session' && state.session?.mode === 'live' && !state.session.assessment) {
    state.drafts.set(state.session.id, $('#message-input').value);
  }
}

function newestFirst(sessions) {
  return [...sessions].sort((a, b) => Date.parse(b.createdAt || b.updatedAt || 0) - Date.parse(a.createdAt || a.updatedAt || 0));
}

function renderStudio() {
  const count = state.profile?.sessionCount ?? state.sessions.filter(item => item.mode === 'live' && item.assessment).length;
  if ($('#studio-session-count')) $('#studio-session-count').textContent = String(count).padStart(2, '0');
  const next = state.studioNextExercise;
  if ($('#studio-next-focus')) $('#studio-next-focus').textContent = next?.focusSkillId ? skillName(next.focusSkillId) : 'Your baseline';
  if ($('#studio-progress-track')) $('#studio-progress-track').innerHTML = state.skills.map(skill => {
    const observation = state.profile?.skills?.find(item => item.skillId === skill.id);
    const status = observation?.status || 'not_observed';
    const label = observation?.needsReview ? 'Shown before · revisit' : statusLabels[status] || 'Not observed';
    return `<div class="signal-skill" data-status="${escapeHTML(status)}"><span class="signal-dot" aria-hidden="true"></span><span>${escapeHTML(skill.label)}</span><small>${escapeHTML(label)}</small></div>`;
  }).join('');
  let resume = $('#resume-call-banner');
  if (!resume) {
    resume = document.createElement('div');
    resume.id = 'resume-call-banner'; resume.className = 'resume-call-banner';
    $('#setup-view .setup-grid').before(resume);
  }
  resume.hidden = !state.activeSession;
  if (state.activeSession) resume.innerHTML = `<div class="resume-call-copy"><span class="eyebrow">Pick up where you left off</span><p>Your unfinished practice is saved.</p></div><button class="button button-secondary" data-session="${escapeHTML(state.activeSession.id)}">Resume call <span aria-hidden="true">↗</span></button>`;
}

function learningLoop(session, next) {
  const stages = [['baseline', 'Baseline'], ['practice', 'Targeted practice'], ['reassessment', 'New-buyer test'], ['review', 'Mixed review']];
  const current = Math.max(0, stages.findIndex(([id]) => id === (next?.stage || session?.stage)));
  return `<ol class="learning-loop" aria-label="Your adaptive learning loop">${stages.map(([id, label], index) => `<li class="loop-step ${index === current ? 'current' : index < current ? 'complete' : ''}"${index === current ? ' aria-current="step"' : ''}><span class="loop-index">${String(index + 1).padStart(2, '0')}</span><span>${label}</span></li>`).join('')}</ol>`;
}

function renderCallState() {
  const session = state.session;
  const listening = $('#mic-button').classList.contains('recording');
  const completed = Boolean(session?.assessment);
  const sample = session?.mode === 'walkthrough';
  let label = state.sending ? `The ${trackWords().short} is thinking` : listening ? 'Listening to you' : sample ? 'Sample conversation' : completed ? 'Practice complete' : 'Your turn';
  const voiceState = window.AcademyFeatures?.getCallState?.();
  if (!state.sending && voiceState?.label) label = voiceState.label;
  const detail = voiceState?.detail || (state.sending ? 'Building a response to what you said.' : listening ? 'Review the transcript before sending.' : sample ? 'Fixed illustration · no personal progress recorded.' : completed ? 'Feedback is ready to explore.' : 'Type a reply or use the microphone.');
  if ($('#call-state-label')) $('#call-state-label').textContent = label;
  if ($('#call-state-detail')) $('#call-state-detail').textContent = detail;
  if ($('#call-turn-count')) $('#call-turn-count').textContent = String((session?.transcript || []).filter(turn => turn.role === 'learner').length).padStart(2, '0');
  $('#session-view').dataset.callState = state.sending ? 'thinking' : listening ? 'listening' : completed ? 'complete' : 'ready';
}

/** Track-specific skill names and call-studio wording; every track shares the same four skill slots. */
const TRACK_SKILL_NAMES = {
  retail: { opening: 'Greeting & rapport', discovery: 'Understanding the need', objections: 'Pushback & upset customers', next_step: 'Recommendation & close' },
  interview: { opening: 'First impression & introduction', discovery: 'Structured, specific answers', objections: 'Tough & follow-up questions', next_step: 'Your questions & close' },
  presentation: { opening: 'Understanding the question', discovery: 'Accuracy & evidence', objections: 'Challenges & unknowns', next_step: 'Clear, concise answers' },
};
const TRACK_WORDS = {
  sales: { title: 'Practice call', partner: 'AI buyer', short: 'buyer', brief: 'Buyer brief', offer: 'YOUR OFFER', who: 'YOUR BUYER', dial: 'Call buyer', meet: 'Meet your AI buyer.', fresh: 'New buyer. Same skill.', concern: 'AI BUYER’S CONCERN', concerns: 'buyer objections', tagline: 'A simulated prospect · practice conversation' },
  retail: { title: 'Practice conversation', partner: 'AI customer', short: 'customer', brief: 'Customer brief', offer: 'PRODUCTS & POLICIES', who: 'YOUR CUSTOMER', dial: 'Start conversation', meet: 'Meet your AI customer.', fresh: 'New customer. Same skill.', concern: 'CUSTOMER’S CONCERN', concerns: 'customer concerns', tagline: 'A simulated customer · practice conversation' },
  interview: { title: 'Interview practice', partner: 'AI interviewer', short: 'interviewer', brief: 'Interview brief', offer: 'THE ROLE OR PROGRAM', who: 'YOUR INTERVIEWER', dial: 'Start interview', meet: 'Meet your interviewer.', fresh: 'New interview. Same skill.', concern: 'TOUGH QUESTION', concerns: 'tough questions', tagline: 'A simulated interviewer · practice interview' },
  presentation: { title: 'Presentation Q&A', partner: 'AI panelist', short: 'panelist', brief: 'Q&A brief', offer: 'YOUR PRESENTATION', who: 'WHO’S ASKING', dial: 'Start Q&A', meet: 'Your Q&A is ready.', fresh: 'New panel. Same skill.', concern: 'CHALLENGING QUESTION', concerns: 'challenging questions', tagline: 'A simulated expert · practice Q&A' },
};
function trackWords(market = state.session?.market) { return TRACK_WORDS[market] || TRACK_WORDS.sales; }
function skillName(id, market = state.session?.market) {
  if (TRACK_SKILL_NAMES[market]?.[id]) return TRACK_SKILL_NAMES[market][id];
  return state.skills.find(skill => skill.id === id)?.label || ({ opening: 'Opening', discovery: 'Discovery', objections: 'Objection handling', next_step: 'Securing a next step' }[id]) || 'Sales conversation';
}

function settingsChanged(settings) {
  state.settings = settings || {};
  const configured = Boolean(state.settings.keyConfigured);
  const managed = state.hosted || state.settings.adminManaged === true;
  $('#status-dot').className = `status-dot${configured ? ' connected' : ''}`;
  $('#connection-label').textContent = configured ? (state.connectionChecked ? 'AI connected' : 'AI configured') : managed ? 'AI unavailable' : 'Connect your AI';
  $('#start-button').innerHTML = `${configured ? 'Text practice' : managed ? 'AI connection needed' : 'Connect & start practice'} <span aria-hidden="true">↗</span>`;
  $('#saved-connection-actions').hidden = !configured || managed;
  $('#connection-summary').textContent = managed ? (configured ? 'AI is provided by the demo owner. No personal API key is needed. The connection and models are managed for this hosted demo.' : 'The demo owner has not connected AI yet. You can still explore the labeled sample walkthrough.') : configured ? `A key is saved${state.settings.environmentKey ? ' in the local environment' : ' on this Mac'}. ${state.connectionChecked ? 'Your connection check passed.' : 'Check the connection before your first live practice.'}` : 'No AI key is connected yet. The labeled sample walkthrough is available without one.';
  const models = state.settings.models || [];
  let field = $('#model-field');
  if (!field && models.length) {
    field = document.createElement('div');
    field.className = 'field'; field.id = 'model-field';
    field.innerHTML = '<label for="model-select">AI model</label><select id="model-select" name="model"></select><span class="field-hint">Available free-tier quotas can differ. Try another model if Google reports a quota limit.</span>';
    $('#api-key').closest('.field').after(field);
  }
  if (field) {
    $('#model-select').innerHTML = models.map(model => `<option value="${escapeHTML(model.id)}">${escapeHTML(model.name || model.id)}</option>`).join('');
    $('#model-select').value = state.settings.model || models[0]?.id;
    $('#model-select').disabled = managed;
    field.hidden = managed;
  }
  $('#api-key').disabled = managed;
  $('#api-key').closest('.field').hidden = managed;
  for (const id of ['save-connection', 'test-connection', 'remove-connection']) {
    $(`#${id}`).hidden = managed; $(`#${id}`).disabled = managed;
  }
  $('#settings-dialog .dialog-actions').hidden = managed;
}

function configureHostedCopy() {
  if (!state.hosted) return;
  document.body.dataset.hostedDemo = 'true';
  const account = Boolean(state.account);
  const text = (selector, value) => { const element = $(selector); if (element) element.textContent = value; };
  text('.local-label', 'HOSTED DEMO');
  text('.footer-local', account ? 'YOUR ACCOUNT WORKSPACE' : 'PRIVATE DEMO WORKSPACE');
  text('.call-privacy', `Microphone audio streams to Google during the call. Transcripts are stored by the hosted app in ${account ? 'your private account workspace' : 'this browser’s private demo workspace'}; audio is not stored by this app. Use fictional details. Headphones help prevent echo.`);
  text('#manager-view .page-heading .lead', 'Keep a personal playbook and create exercises for your own practice. Shared assignments live in Teams.');
  text('.manager-scope > span', account ? '[ YOUR ACCOUNT ]' : '[ PRIVATE DEMO ]');
  text('.manager-scope > p', account ? 'These notes and exercises belong to your private account workspace. To invite members, assign team practice, or review explicitly shared results, open Teams.' : 'These notes and exercises belong to this private demo workspace. Sign in online and open Teams for shared practice.');
  text('#manager-form .panel-heading .eyebrow', '01 / YOUR PRACTICE CONTEXT');
  text('#settings-title', 'Your demo AI connection.');
  text('#settings-dialog .dialog-description', 'The demo owner manages the AI connection on the server. The API key is never sent to this browser or included in your call history.');
  text('#reset-title', account ? 'Clear your practice history?' : 'Clear this demo’s practice history?');
  text('#reset-dialog .dialog-description', `This clears ${account ? 'your' : 'this demo’s'} conversations, assessments, transcript bookmarks, and call-derived progress. Your saved offers, buyers, companies, scenarios, call sources, and documents stay saved. Results already shared with a team must be withdrawn from Teams separately.`);
  text('#reset-dialog [data-action=confirm-reset]', 'Clear my practice history');
}

function setAppVisibility(visible, message = 'Opening your practice studio…') {
  $('.app-shell').hidden = !visible;
  $('#app-startup').hidden = visible;
  $('#app-startup-message').textContent = message;
  $('#app-startup-retry').hidden = true;
  $('#demo-startup-actions').hidden = !state.demoRequested;
}

function showDemoUnavailable(message, { retry = false, signIn = false } = {}) {
  authReloading = true;
  state.booted = false;
  state.csrfToken = '';
  window.AcademyFeatures?.stopVoice?.();
  window.AcademyCallStudio?.leave?.();
  setAppVisibility(false, message);
  $('#app-startup-retry').hidden = !retry;
  $('#demo-sign-in').hidden = !signIn;
}

function redirectToAccountPage(path) {
  authReloading = true;
  state.booted = false;
  window.AcademyFeatures?.stopVoice?.();
  window.AcademyCallStudio?.leave?.();
  setAppVisibility(false, 'Opening your account…');
  window.location.replace(path);
}

function redirectToLogin() {
  authReloading = true;
  state.hosted = true;
  state.booted = false;
  window.AcademyFeatures?.stopVoice?.();
  window.AcademyCallStudio?.leave?.();
  setAppVisibility(false, 'Opening login…');
  window.location.replace('/login');
}

function renderAccount() {
  const account = state.account;
  $('#demo-banner').hidden = !state.demoMode;
  document.body.toggleAttribute('data-demo-mode', state.demoMode);
  $('#academy-brand').setAttribute('href', state.demoMode ? '#/home' : '/');
  $('#account-control').hidden = state.demoMode || !state.hosted || !account;
  const ownerLink = $('#owner-dashboard-link'); if (ownerLink) ownerLink.hidden = !state.accountAccess?.isOwner;
  $('#owner-demo-link').hidden = !state.accountAccess?.isOwner;
  $('#online-profile').hidden = state.hosted;
  $('#account-menu').hidden = true;
  $('#account-toggle').setAttribute('aria-expanded', 'false');
  if (!account || state.demoMode) return;
  const name = account.name || account.email || 'Your profile';
  $('#account-initial').textContent = [...name.trim()][0]?.toLocaleUpperCase() || 'A';
  $('#account-toggle-name').textContent = account.name || 'Profile';
  $('#account-name').textContent = account.name || 'Your profile';
  $('#account-email').textContent = account.email || '';
  $('#account-toggle').setAttribute('aria-label', `Your profile, ${name}`);
}

function announceAuthChange() {
  try { authChannel?.postMessage({ type: 'auth-changed' }); } catch { /* Other tabs also verify their session on focus. */ }
}

function refreshForAccountChange() {
  if (authReloading) return;
  authReloading = true;
  state.booted = false;
  window.AcademyFeatures?.stopVoice?.();
  window.AcademyCallStudio?.leave?.();
  setAppVisibility(false, 'Refreshing your profile…');
  window.location.reload();
}

function checkAccountSession() {
  if (!state.hosted || !state.booted || !state.account || authReloading) return Promise.resolve();
  if (accountCheckPromise) return accountCheckPromise;
  setAppVisibility(false, 'Checking your profile…');
  accountCheckPromise = (async () => {
    try {
      if (state.demoRequested) {
        const result = await api('/api/bootstrap');
        if (authReloading) return;
        if (result.demoMode !== true || result.account?.id !== state.account.id) {
          showDemoUnavailable('The owner session changed. Retry to verify your demo workspace.', { retry: true });
          return;
        }
        setAppVisibility(true);
        return;
      }
      const response = await fetch('/api/auth/get-session', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error('Session check unavailable.');
      const result = await response.json();
      if (authReloading) return;
      if (!result?.user?.id) { redirectToLogin(); return; }
      if (result.user.id !== state.account.id) { refreshForAccountChange(); return; }
      setAppVisibility(true);
    } catch {
      if (authReloading) return;
      window.AcademyFeatures?.stopVoice?.();
      window.AcademyCallStudio?.leave?.();
      setAppVisibility(false, 'We couldn’t verify your session. Please try again.');
      $('#app-startup-retry').hidden = false;
    } finally { accountCheckPromise = null; }
  })();
  return accountCheckPromise;
}

async function signOut() {
  const button = $('#account-sign-out');
  if (button.disabled || !state.hosted || !state.account) return;
  const activeCall = window.AcademyCallStudio?.active?.();
  if (activeCall && !window.confirm('Sign out and end your current practice call? Completed transcript turns will remain in your profile.')) return;
  button.disabled = true; $('#account-sign-out-label').textContent = 'Signing out…';
  window.AcademyFeatures?.stopVoice?.();
  window.AcademyCallStudio?.leave?.();
  if (activeCall) {
    const deadline = Date.now() + 5000;
    while (window.AcademyCallStudio?.active?.() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
  }
  try {
    const response = await fetch('/api/auth/sign-out', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (!response.ok) throw new Error('Sign out could not finish. Please try again.');
    announceAuthChange();
    state.account = null; state.profile = null; state.academy = null; state.sessions = []; state.session = null; state.activeSession = null; state.drafts.clear();
    redirectToLogin();
  } catch (error) { notice(error.message || 'Sign out could not finish. Please try again.', true); }
  finally { button.disabled = false; $('#account-sign-out-label').textContent = 'Sign out'; }
}

async function bootstrap() {
  try {
    const result = await api('/api/bootstrap');
    if (authReloading) return;
    if (state.demoRequested && (result.demoMode !== true || !result.account?.id)) {
      showDemoUnavailable('The server could not verify a separate demo workspace. Try again or exit the demo.', { retry: true });
      return;
    }
    state.demoMode = result.demoMode === true;
    state.csrfToken = result.csrfToken;
    state.skills = result.skills || [];
    state.lessons = result.lessons || [];
    state.scenarios = result.scenarios || [];
    state.profile = result.profile;
    state.academy = result.academy ?? null;
    state.sessions = newestFirst(result.sessions || []);
    state.nextExercise = result.nextExercise;
    state.studioNextExercise = result.nextExercise;
    state.activeSession = state.sessions.find(session => session.mode === 'live' && !session.assessment) || null;
    state.booted = true;
    state.hosted = result.hosted === true || result.settings?.adminManaged === true;
    state.account = result.account || null;
    state.accountAccess = result.accountAccess || null;
    state.workspaceAccess = result.workspaceAccess || null;
    state.experience = result.experience || null;
    state.studentAccess = result.studentAccess || { enabled: !state.hosted, source: state.hosted ? 'none' : 'local' };
    settingsChanged(result.settings);
    renderAccount();
    configureHostedCopy();
    renderHistory();
    renderStudio();
    window.AcademyFeatures?.onBootstrap?.();
    window.AcademyLearning?.onBootstrap?.(result.academy);
    window.AcademyTeams?.onBootstrap?.();
    await window.AcademyNavigation?.onBootstrap?.();
    if (authReloading) return;
    setAppVisibility(true);
    if (!state.settings.keyConfigured) notice(state.hosted ? 'Your studio is ready. The demo owner needs to connect AI for live practice; you can explore the clearly labeled sample below.' : 'Your studio is ready. Connect a free AI key for live practice, or explore the clearly labeled sample below.');
  } catch (error) {
    if (state.demoRequested) {
      if (!authReloading) showDemoUnavailable('The demo workspace could not be opened. Try again or exit the demo.', { retry: true });
      return;
    }
    if (['AUTH_REQUIRED','EMAIL_NOT_VERIFIED','ACCOUNT_SUSPENDED','ACCOUNT_ACCESS_CANCELED'].includes(error.code)) return;
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname);
    if (local && !state.hosted) { setAppVisibility(true); renderAccount(); }
    else { setAppVisibility(false, 'We couldn’t open your practice workspace. Please try again.'); $('#app-startup-retry').hidden = false; }
    $('#connection-label').textContent = 'App unavailable';
    $('#status-dot').className = 'status-dot error';
    notice(`We couldn’t reach ${state.hosted ? 'the hosted demo' : 'the local app'}. ${error.message} Refresh this page to retry.`, true);
  }
}

const scenarioPresets = {
  agency: ['Website design and automated lead follow-up for small home-service businesses. The service helps turn missed inquiries into booked appointments.', 'A busy plumbing business owner with a small crew. Most work comes from referrals, and they are skeptical about marketing agencies.', 'Book a 15-minute discovery meeting to understand how they currently handle new inquiries.'],
  saas: ['Scheduling software for small service businesses. It helps coordinate jobs and keeps the team updated when a schedule changes.', 'An operations manager who already uses a spreadsheet and worries that switching systems will take too much time.', 'Understand the current scheduling process and, if relevant, agree on a short demonstration.'],
  retail: ['A fictional home-goods store. The customer’s 25%-off coupon expired yesterday and the register cannot accept it. Store policy: expired coupons cannot be honored. Anyone who joins the free loyalty programme today gets 10% off this purchase.', 'A regular customer at the checkout who made a special trip to use the coupon.', 'Explain kindly and clearly that the coupon cannot be used, offer the fair alternative, and keep the customer’s goodwill.'],
  consumer: ['A residential HVAC maintenance plan with routine tune-ups and priority scheduling. It does not guarantee savings or prevent every breakdown.', 'A homeowner who has requested information about maintenance options and wants to understand the cost before deciding.', 'Learn about their maintenance needs and, if useful, agree on a no-pressure estimate appointment.']
};

const salesTypes = [['cold', 'Cold call · an unexpected introduction'], ['discovery', 'Discovery call · a scheduled conversation']];
const retailTypes = [['floor', 'On the sales floor · a browsing customer'], ['checkout', 'At the checkout · promotions, coupons and add-ons'], ['service', 'Service desk or support line · questions and complaints']];
let setupMarket = null;
/** Switch Quick practice between sales and retail wording and conversation types. */
function setSetupTrack(retail) {
  const next = retail ? 'retail' : null;
  if (next === setupMarket && $('#call-type').options.length) return;
  setupMarket = next;
  const types = retail ? retailTypes : salesTypes;
  $('#call-type').innerHTML = types.map(([id, text]) => `<option value="${id}">${escapeHTML(text)}</option>`).join('');
  $('#offer-label').textContent = retail ? 'What’s in play? Products, promotions and store policies' : 'What are you selling?';
  $('#buyer-label').textContent = retail ? 'Who’s the customer?' : 'Who’s on the other end?';
  $('#objective-label').textContent = retail ? 'What’s your goal for this conversation?' : 'What’s your next step?';
}

function useExample(preset = 'agency', focus = true) {
  const selected = scenarioPresets[preset] || scenarioPresets.agency;
  setSetupTrack(preset === 'retail');
  if (preset === 'retail') { $('#call-type').value = 'checkout'; $('#buyer-attitude').value = 'upset'; }
  [$('#offer').value, $('#buyer').value, $('#objective').value] = selected;
  adjustCallObjective();
  $$('[data-preset]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.preset === preset)));
  if (focus) $('#offer').focus();
}

const discoveryObjective = 'Understand the buyer’s needs, decide whether the offer fits, and agree on a relevant next step.';
let previousCallObjective = '';
function adjustCallObjective() {
  const current = $('#objective').value;
  if ($('#call-type').value === 'discovery' && Object.values(scenarioPresets).some(preset => preset[2] === current)) {
    previousCallObjective = current; $('#objective').value = discoveryObjective;
  } else if ($('#call-type').value === 'cold' && current === discoveryObjective && previousCallObjective) {
    $('#objective').value = previousCallObjective;
  }
}

function updateEnvelope(result) {
  if (result.session) state.session = result.session;
  if (result.profile) state.profile = result.profile;
  if (result.nextExercise) state.nextExercise = result.nextExercise;
  if (result.academy) { state.academy = result.academy; window.AcademyLearning?.onEnvelope?.(result.academy); }
  if (result.session) {
    state.sessions = newestFirst([result.session, ...state.sessions.filter(session => session.id !== result.session.id)]);
    if (result.session.mode === 'live') {
      if (!result.session.assessment) state.activeSession = result.session;
      else if (state.activeSession?.id === result.session.id) state.activeSession = state.sessions.find(session => session.mode === 'live' && !session.assessment) || null;
      const latestCompleted = state.sessions.find(session => session.mode === 'live' && session.assessment);
      if (result.session.assessment && latestCompleted?.id === result.session.id) state.studioNextExercise = result.nextExercise;
    }
    renderHistory();
    renderStudio();
  }
  window.AcademyNavigation?.onEnvelope?.(result.academy);
}

async function startSession(event, walkthrough = false) {
  event?.preventDefault();
  if (!state.booted) { notice(state.hosted ? 'The hosted demo is not connected yet. Refresh the page to retry.' : 'The local app is not connected yet. Refresh the page to retry.', true); return; }
  if (!walkthrough && !state.settings.keyConfigured) { openSettings(); return; }
  stopListening();
  rememberDraft();
  globalThis.speechSynthesis?.cancel();
  fieldError('#setup-error', '');
  busy(true, walkthrough ? 'Opening the sample…' : 'Preparing your buyer…', walkthrough ? 'This is a fixed illustration, not a personal assessment.' : 'Your conversation will use the offer, buyer, and objective you entered.');
  try {
    const context = walkthrough ? {} : { offer: $('#offer').value.trim(), buyer: $('#buyer').value.trim(), objective: $('#objective').value.trim() };
    const callType = $('#call-type')?.value || 'cold';
    const market = setupMarket === 'retail' ? { market: 'retail' } : {};
    const buyerSettings = buyerSettingsFromForm();
    const signature = JSON.stringify({ ...context, walkthrough, callType, buyerSettings });
    if (state.pendingStart?.signature !== signature) state.pendingStart = { signature, requestId: requestId() };
    const result = await api('/api/sessions', { method: 'POST', body: { ...context, ...market, callType, buyerSettings, mode: walkthrough ? 'walkthrough' : 'live', stage: 'baseline', requestId: state.pendingStart.requestId } });
    updateEnvelope(result);
    state.pendingStart = null;
    state.pendingMessage = null;
    state.pendingAssessment = null;
    renderSession();
    showView('session');
    window.AcademyFeatures?.onSessionStarted?.();
    if (walkthrough) notice('SAMPLE WALKTHROUGH · This fixed conversation illustrates the experience. Its feedback is not evidence of your ability.');
    else $('#message-input').focus({ preventScroll: true });
  } catch (error) {
    if (state.view === 'setup') fieldError('#setup-error', error.message);
    else notice(error.message, true);
  }
  finally { busy(false); }
}

const attitudeLabels = { friendly: 'Friendly', neutral: 'Neutral', skeptical: 'Skeptical', upset: 'Upset' };
const difficultyLabels = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
function buyerSettingsFromForm(prefix = 'buyer') {
  return { attitude: $(`#${prefix}-attitude`)?.value || 'neutral', difficulty: $(`#${prefix}-difficulty`)?.value || 'intermediate', background: $(`#${prefix}-background`)?.value.trim() || '' };
}
function renderBuyerBrief(session) {
  const options = session.buyerSettings || {};
  const words = trackWords(session.market), student = ['interview', 'presentation'].includes(session.market);
  // Same call studio for every track; only the wording changes.
  if ($('#brief-title')) $('#brief-title').textContent = words.brief;
  if ($('#brief-offer-label')) $('#brief-offer-label').textContent = words.offer;
  if ($('#brief-buyer-label')) $('#brief-buyer-label').textContent = words.who;
  if ($('#dial-call-label')) $('#dial-call-label').textContent = words.dial;
  const attitude = attitudeLabels[options.attitude] || attitudeLabels.neutral;
  const difficulty = difficultyLabels[options.difficulty] || difficultyLabels.intermediate;
  $('#brief-settings').innerHTML = `<span class="brief-chip">${escapeHTML(attitude)}</span><span class="brief-chip">${escapeHTML(difficulty)}</span>`;
  const background = [options.background, session.responseApproach ? `${session.responseApproach.label}: ${session.responseApproach.text}` : ''].filter(Boolean).join('\n\n');
  $('#brief-background').textContent = background;
  $('#brief-background').hidden = !background;
  $('#brief-background-label').hidden = !background;
  const studentApproach = session.market === 'presentation'
    ? { friendly: 'A supportive audience. Answer the question asked, point first, then your evidence.', neutral: 'Restate unclear questions, answer directly, and support it with what you presented.', skeptical: 'Expect challenges. Stay calm, acknowledge limits, and say “I don’t know” honestly rather than bluffing.' }
    : { friendly: 'A warm interviewer. Use specific examples and show why you want this.', neutral: 'Structure your answers: situation, task, action, result. Be specific about your own role.', skeptical: 'Expect probing follow-ups. Stay calm, be honest about gaps, and back claims with examples.' };
  const approach = student ? (studentApproach[options.attitude] || studentApproach.neutral) : { friendly: 'Build on their openness. Ask questions before assuming fit.', neutral: 'Earn their attention with a relevant question and a clear reason for calling.', skeptical: 'Acknowledge their caution. Clarify the concern and offer only supportable evidence.', upset: 'Stay calm. Acknowledge the problem before explaining, and offer what you genuinely can.' }[options.attitude] || 'Earn their attention with a relevant question and a clear reason for calling.';
  $('#brief-approach').textContent = student ? `${approach} ${options.difficulty === 'advanced' ? 'Expect demanding, specific questions.' : options.difficulty === 'beginner' ? 'Questions start approachable, with room to recover.' : 'Expect a realistic mix of standard and probing questions.'}` : `${approach} ${options.difficulty === 'advanced' ? 'Expect layered concerns and requests for specifics.' : options.difficulty === 'beginner' ? 'You have more room to explore and recover.' : 'Expect practical questions and realistic resistance.'}`;
  if (session.teamAdaptation) $('#brief-approach').textContent += ` Personal focus: ${skillName(session.teamAdaptation.focusSkill)}. Your team’s scenario settings stay in place.`;
  if (session.difficultyRecommendation?.source === 'automatic') $('#brief-approach').textContent += ` Automatic level: ${session.difficultyRecommendation.reason}`;
}

function transcriptHTML(transcript = []) {
  if (!transcript.length) return '<p class="section-description">Your conversation will appear here.</p>';
  return transcript.map(turn => `<div class="message${turn.role === 'learner' ? ' user' : ''}"><span class="message-label">${turn.role === 'learner' ? 'You' : trackWords().partner}</span><div class="message-bubble">${escapeHTML(turn.text)}</div></div>`).join('');
}

function renderSession() {
  const session = state.session;
  if (!session) return;
  const sample = session.mode === 'walkthrough';
  const scenario = state.scenarios.find(item => item.id === session.scenarioId);
  const stage = session.stage || 'baseline';
  const stageCopy = {
    baseline: ['BASELINE PRACTICE', trackWords(session.market).meet, 'Start in your own words. After at least two replies, end the call for feedback.'],
    practice: ['TARGETED PRACTICE', 'Build the missing piece.', `A fresh situation with a focus on ${skillName(session.focusSkill).toLowerCase()}.`],
    reassessment: ['UNFAMILIAR REASSESSMENT', trackWords(session.market).fresh, 'See what carries over when the situation changes.'],
    review: ['MIXED PRACTICE', 'Keep the useful skills in play.', 'Revisit your focus while strengthening what is already working.']
  }[stage] || ['PRACTICE', 'Let’s work through a call.', 'Respond as you would in a real conversation.'];
  $('#session-eyebrow').textContent = sample ? 'SAMPLE WALKTHROUGH · NOT YOUR PERFORMANCE' : stageCopy[0];
  $('#session-title').textContent = sample ? 'See a sample practice call.' : session.scenarioTitle || (session.exercise === 'objection' ? 'Objection practice' : trackWords(session.market).title);
  $('#session-subtitle').textContent = sample ? 'A fixed, fictional conversation. No personal skills are recorded.' : `${session.teamAdaptation ? 'Personalized practice from your team’s saved scenario. ' : ''}${session.focusSkill ? `Focus: ${skillName(session.focusSkill)}. ` : ''}${['interview', 'presentation'].includes(session.market) ? `Your ${trackWords(session.market).brief.toLowerCase()} is ready. Review your answers after at least two replies.` : 'Your saved offer and buyer brief are ready. Review the call after at least two replies.'}`;
  const buyerName = session.persona?.name || session.buyerName || scenario?.buyerName;
  $('#buyer-name').textContent = buyerName ? `${buyerName} · ${trackWords(session.market).partner}` : `Your ${trackWords(session.market).partner}`;
  $('#buyer-tagline').textContent = session.persona?.role || session.buyerRole || scenario?.buyerRole || trackWords(session.market).tagline;
  $('.buyer-avatar').textContent = buyerName?.charAt(0) || 'B';
  $('#brief-objective').textContent = session.context?.objective || 'Practice booking a discovery meeting';
  $('#brief-offer').textContent = session.context?.offer || scenario?.description || 'Fictional agency service';
  $('#brief-buyer').textContent = session.context?.buyer || scenario?.buyerRole || 'A fictional business owner';
  renderBuyerBrief(session);
  $('#transcript').innerHTML = transcriptHTML(session.transcript);
  $('.compose-area').hidden = sample || session.status === 'complete';
  $('#end-session').innerHTML = sample || session.status === 'complete' ? 'View the feedback <span aria-hidden="true">↗</span>' : 'End & review call <span aria-hidden="true">↗</span>';
  const enoughEvidence = (session.transcript || []).filter(turn => turn.role === 'learner').length >= 2;
  $('#end-session').disabled = !sample && session.status !== 'complete' && !enoughEvidence;
  $('#end-session').title = !enoughEvidence && !sample ? `Have at least two replies with the ${trackWords(session.market).short} before reviewing your call.` : '';
  $('#leave-session').textContent = 'Back to saved scenarios';
  fieldError('#conversation-error', '');
  $('#message-input').value = state.drafts.get(session.id) || '';
  renderCallState();
  window.AcademyFeatures?.onSession?.();
  scrollTranscript();
}

function scrollTranscript() { const box = $('#transcript'); box.scrollTop = box.scrollHeight; }

function setSending(sending) {
  state.sending = sending;
  $('#send-button').disabled = sending;
  $('#mic-button').disabled = sending || !recognition;
  $('#message-input').readOnly = sending;
  $$('.nav-item').forEach(button => { button.disabled = sending; });
  $('#leave-session').disabled = sending;
  $('#end-session').disabled = sending || ((state.session?.transcript || []).filter(turn => turn.role === 'learner').length < 2 && !state.session?.assessment);
  if (sending) {
    const indicator = document.createElement('div');
    indicator.className = 'message'; indicator.id = 'typing-indicator';
    indicator.innerHTML = `<span class="message-label">${escapeHTML(trackWords().partner)} is replying</span><div class="message-bubble typing-bubble" aria-label="Waiting for the ${escapeHTML(trackWords().short)}’s response"><i></i><i></i><i></i></div>`;
    $('#transcript').append(indicator);
    scrollTranscript();
  } else $('#typing-indicator')?.remove();
  window.AcademyFeatures?.onSession?.();
  renderCallState();
}

async function sendMessage(event) {
  event.preventDefault();
  const text = $('#message-input').value.trim();
  if (!text || !state.session || state.sending) return;
  if (text.length > 2000) { fieldError('#conversation-error', 'Keep each reply under 2,000 characters.'); return; }
  stopListening();
  window.AcademyFeatures?.stopVoice?.();
  globalThis.speechSynthesis?.cancel();
  fieldError('#conversation-error', '');
  if (state.pendingMessage?.text !== text) state.pendingMessage = { text, requestId: requestId() };
  setSending(true);
  try {
    const result = await api(`/api/sessions/${encodeURIComponent(state.session.id)}/message`, { method: 'POST', body: state.pendingMessage });
    state.drafts.delete(state.session.id);
    updateEnvelope(result);
    state.pendingMessage = null;
    state.connectionChecked = true;
    settingsChanged(state.settings);
    renderSession();
    const reply = [...(state.session.transcript || [])].reverse().find(turn => turn.role === 'buyer');
    if (reply && window.AcademyFeatures?.isVoiceEnabled?.()) window.AcademyFeatures.onBuyerReply(reply.text);
    else if (reply && $('#speak-replies').checked) speak(reply.text);
  } catch (error) {
    fieldError('#conversation-error', `${error.message} Your reply is still here; send it again to retry.`);
  } finally {
    setSending(false);
    $('#message-input').focus({ preventScroll: true });
  }
}

async function assessSession() {
  if (!state.session) return;
  if (state.session.assessment) { renderFeedback(); showView('feedback'); return; }
  if (state.sending) return;
  rememberDraft();
  window.AcademyFeatures?.stopVoice?.();
  stopListening();
  globalThis.speechSynthesis?.cancel();
  busy(true, 'Looking for the evidence…', 'Your coach is reviewing the conversation, including what was not observed.');
  if (!state.pendingAssessment) state.pendingAssessment = requestId();
  try {
    const result = await api(`/api/sessions/${encodeURIComponent(state.session.id)}/assess`, { method: 'POST', body: { requestId: state.pendingAssessment } });
    updateEnvelope(result);
    state.pendingAssessment = null;
    renderFeedback();
    showView('feedback');
  } catch (error) { fieldError('#conversation-error', error.message); notice(error.message, true); }
  finally { busy(false); }
}

function sampleBanner(session = state.session) {
  return session?.mode === 'walkthrough' || session?.assessment?.illustrative ? '<div class="sample-banner"><strong>SAMPLE WALKTHROUGH</strong> · Fixed illustrative feedback. This is not your performance and does not update your learner profile.</div>' : '';
}

function skillCards(assessment) {
  return (assessment.skills || []).map(skill => {
    const status = skill.status || 'not_observed';
    const statusClass = status === 'not_observed' ? 'not-observed' : ['needs_practice', 'developing'].includes(status) ? 'developing' : '';
    const evidence = Array.isArray(skill.evidence) ? skill.evidence.filter(item => item?.quote) : [];
    return `<article class="panel skill-card" data-status="${escapeHTML(status)}"><div class="skill-top"><h3>${escapeHTML(skillName(skill.skillId))}</h3><span class="skill-status ${statusClass}">${escapeHTML(statusLabels[status] || status)}</span></div><p>${escapeHTML(skill.rationale)}</p>${evidence.length ? evidence.slice(0, 2).map(item => `<div class="evidence"><p class="evidence-label">FROM THIS TRANSCRIPT</p><blockquote>“${escapeHTML(item.quote)}”</blockquote></div>`).join('') : '<div class="evidence-empty">This call did not provide enough evidence for this skill.</div>'}</article>`;
  }).join('');
}

// The review address carries no call ID (IDs stay out of URLs), so this tab remembers
// which call it last reviewed. A refresh or the back button can then reopen it.
const REVIEW_CALL_KEY = 'academy.reviewCall';
function rememberReviewedCall(id) { try { window.sessionStorage?.setItem(REVIEW_CALL_KEY, id); } catch { /* Storage can be unavailable; the review still shows. */ } }

function renderFeedback() {
  const session = state.session;
  const assessment = session?.assessment;
  if (!assessment) return;
  if (typeof session.id === 'string') rememberReviewedCall(session.id);
  if (window.AcademyReview?.render?.()) return;
  const focus = state.nextExercise?.focusSkillId || session.focusSkill || assessment.prioritySkillId;
  const isSample = session.mode === 'walkthrough';
  $('#feedback-intro').textContent = isSample ? 'An illustration of evidence-based feedback—not an evaluation of you.' : 'A snapshot of this conversation, not a verdict on your ability.';
  const reassessment = session.stage === 'reassessment';
  const parent = state.sessions.find(item => item.id === session.parentSessionId);
  const previous = parent?.assessment?.skills?.find(item => item.skillId === session.focusSkill);
  const current = assessment.skills?.find(item => item.skillId === session.focusSkill);
  const comparison = previous && current && !isSample && !assessment.transcriptionConcern ? `<div class="result-ribbon"><strong>${escapeHTML(skillName(session.focusSkill))}</strong><span>Previous attempt: ${escapeHTML(statusLabels[previous.status])} → This call: ${escapeHTML(statusLabels[current.status])}</span></div>` : '';
  $('#feedback-content').innerHTML = `${sampleBanner()}${learningLoop(session, state.nextExercise)}${reassessment && !isSample && !assessment.transcriptionConcern ? '<div class="result-ribbon"><strong>New-buyer reassessment complete.</strong><span>Review what carried over into this situation.</span></div>' : ''}${comparison}<div class="feedback-summary"><div><p class="eyebrow">${focus ? 'Your next practice focus' : 'KEEP BUILDING EVIDENCE'}</p><h2>${escapeHTML(focus ? skillName(focus) : 'A more complete conversation')}</h2><p>${escapeHTML(assessment.summary || assessment.nextAction || 'Review the specific observations below, then try a new situation.')}</p></div><button class="button" data-action="show-plan">Review my practice focus <span aria-hidden="true">↗</span></button></div><div class="skill-grid">${skillCards(assessment)}</div>${assessment.transcriptionConcern ? `<div class="result-ribbon warning">Some words may need checking. Retry the conversation before drawing conclusions.</div>` : ''}<p class="feedback-footnote">Feedback describes this call. Your practice profile keeps earlier strengths. “Not observed” means there was not enough evidence, not that you lack the skill.</p><div class="feedback-actions"><button class="text-button" data-action="history">View practice history</button><button class="button button-secondary" data-action="new-practice">Choose another saved scenario <span aria-hidden="true">→</span></button></div><details class="panel assessment-transcript"><summary>Read the conversation behind this feedback</summary><div class="transcript">${transcriptHTML(session.transcript)}</div></details>`;
  window.AcademyFeatures?.onFeedback?.();
}

async function openPlan({ fromFeedback = false } = {}) {
  rememberDraft();
  const latest = fromFeedback && state.session?.assessment ? state.session : state.sessions.find(session => session.mode === 'live' && session.assessment);
  if (latest) {
      busy(true, 'Opening your learning plan…');
      try { updateEnvelope(await api(`/api/sessions/${encodeURIComponent(latest.id)}`)); }
      catch (error) { notice(error.message, true); return; }
      finally { busy(false); }
  }
  else state.session = null;
  renderPlan();
  showView('plan');
}

function renderPlan() {
  const session = state.session, assessment = session?.assessment;
  if (!assessment) {
    $('#plan-content').innerHTML = '<div class="panel empty-state"><h2>Start with a saved scenario.</h2><p>After your call, this space connects your feedback to the next attempt.</p><button class="button button-primary" data-action="new-practice">Open scenario library</button></div>';
    return;
  }
  // Same recommendation as Home and the call's feedback (public/next-up.js).
  const focus = window.AcademyNextUp?.pick(session).skillId || state.nextExercise?.focusSkillId || assessment.prioritySkillId || session.focusSkill;
  const observation = (assessment.skills || []).find(item => item.skillId === focus);
  const strength = (assessment.skills || []).find(item => item.skillId !== focus && item.status === 'demonstrated');
  const uncertain = assessment.transcriptionConcern === true;
  $('#plan-content').innerHTML = `${sampleBanner()}<div class="plan-layout"><article class="panel lesson-card"><p class="eyebrow">Your next practice focus</p><h2>${escapeHTML(uncertain ? 'Check the transcript first.' : skillName(focus))}</h2><p>${escapeHTML(uncertain ? 'Some words may be incorrect. Review your saved transcript before drawing conclusions from this call.' : observation?.rationale || assessment.summary || 'Use the transcript to check this provisional feedback.')}</p>${!uncertain && observation?.evidence?.length ? observation.evidence.map(item => `<blockquote class="evidence">“${escapeHTML(item.quote)}”</blockquote>`).join('') : ''}<div class="lesson-example"><p class="eyebrow">Try on your next attempt</p><p>${escapeHTML(uncertain ? 'Repeat the saved scenario when the audio is clearer.' : assessment.nextAction || 'Respond to the buyer’s actual concern and check whether your answer addresses it.')}</p></div><p class="fine-print">AI feedback describes this conversation. Check it against what was actually said.</p></article><aside class="panel"><p class="eyebrow">Build from this scenario</p><h2>Keep the context. Refine the response.</h2><p>Your next attempt reuses the saved offer and buyer brief. Team scenarios retain the settings your admin published.</p><button class="button button-primary" data-action="retry-session">Practice this scenario again</button><button class="text-button" data-action="new-practice">Open saved scenarios</button>${strength ? `<div class="strength-note"><h3>Keep using: ${escapeHTML(skillName(strength.skillId))}</h3><p>${escapeHTML(strength.rationale)}</p></div>` : ''}</aside></div>`;
}

async function retrySession() {
  rememberDraft();
  if (!state.session?.assessment) return;
  if (state.session.mode !== 'walkthrough' && !state.settings.keyConfigured) { openSettings(); return; }
  busy(true, state.session.assessment.transcriptionConcern ? 'Preparing another attempt…' : 'Preparing a new situation…', state.session.assessment.transcriptionConcern ? 'Retry the words before drawing conclusions about the skill.' : 'The buyer changes. Your learning focus carries forward.');
  if (!state.pendingRetry) state.pendingRetry = requestId();
  try {
    const result = await api(`/api/sessions/${encodeURIComponent(state.session.id)}/retry`, { method: 'POST', body: { requestId: state.pendingRetry } });
    updateEnvelope(result);
    state.pendingRetry = null;
    state.pendingAssessment = null;
    state.pendingMessage = null;
    renderSession();
    showView('session');
    if (state.session.mode === 'walkthrough') notice('SAMPLE WALKTHROUGH · This is a fixed illustration, not a personal practice assessment.');
    else $('#message-input').focus({ preventScroll: true });
  } catch (error) { notice(error.message, true); }
  finally { busy(false); }
}

function renderHistory() {
  const completeLive = state.sessions.filter(session => session.mode !== 'walkthrough' && session.assessment);
  const profileSkills = state.profile?.skills || [];
  const profile = completeLive.length ? `<div class="panel learner-profile"><div><h2>Your provisional skill profile</h2><p>${escapeHTML(state.profile?.sessionCount ?? completeLive.length)} completed live practice call${(state.profile?.sessionCount ?? completeLive.length) === 1 ? '' : 's'} · based on observed evidence, not a sales outcome score</p></div><div class="profile-chips">${profileSkills.map(skill => `<span class="profile-chip" data-status="${escapeHTML(skill.status)}">${escapeHTML(skillName(skill.skillId))}: ${escapeHTML(statusLabels[skill.status] || 'Not observed')}${skill.needsReview ? ' · revisit' : ''}</span>`).join('')}</div></div>` : '';
  if (!state.sessions.length) {
    $('#history-content').innerHTML = `<div class="panel empty-state"><div class="empty-illustration" aria-hidden="true">↗</div><h2>A first attempt is a useful first step.</h2><p>${state.hosted ? state.account ? 'Your completed conversations and feedback will appear here. The hosted app saves them to your private account.' : 'Your completed conversations and feedback will appear here. The hosted app saves them in this browser’s private demo workspace.' : 'Your completed conversations and feedback will appear here. They stay on this Mac’s local app.'}</p><button class="button button-primary" data-action="new-practice">Start my first practice <span aria-hidden="true">↗</span></button></div>`;
    return;
  }
  const stageNames = { baseline: 'Baseline', practice: 'Targeted practice', reassessment: 'Reassessment', review: 'Mixed review' };
  const levelRow = session => {
    if (session.assessment?.transcriptionConcern) return '<p class="history-check">Check the words first · this call did not change your profile</p>';
    const skills = Array.isArray(session.assessment?.skills) ? session.assessment.skills : [];
    if (!skills.length) return '';
    return `<ul class="history-levels" aria-label="Skill levels on this call">${['opening', 'discovery', 'objections', 'next_step'].map(id => { const status = skills.find(item => item?.skillId === id)?.status || 'not_observed'; return `<li data-status="${escapeHTML(status)}"><span>${escapeHTML(skillName(id, session.market))}:</span> ${escapeHTML(statusLabels[status] || 'Not observed')}</li>`; }).join('')}</ul>`;
  };
  $('#history-content').innerHTML = `${profile}<div class="history-list">${state.sessions.map((session, index) => {
    const sample = session.mode === 'walkthrough';
    const title = window.AcademyNextUp?.callTitle(session) || session.scenarioTitle || session.buyerName || 'Practice call';
    const date = new Date(session.createdAt || session.updatedAt);
    const dateLabel = Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    return `<article class="panel history-row"><span class="history-index" aria-hidden="true">${String(state.sessions.length - index).padStart(2, '0')}</span><div class="history-text"><h3>${sample ? 'Sample walkthrough' : escapeHTML(title)}</h3><div class="history-meta"><span>${escapeHTML(dateLabel)}</span><span>${escapeHTML(stageNames[session.stage] || 'Practice')}</span><span>${sample ? 'Fixed illustration · excluded from your profile' : session.assessment ? 'Feedback ready' : 'No feedback yet'}</span></div>${sample ? '' : levelRow(session)}</div><button class="button button-secondary" data-session="${escapeHTML(session.id)}">${session.assessment ? 'Open feedback' : 'Resume call'} <span aria-hidden="true">→</span></button></article>`;
  }).join('')}</div><div class="history-footer"><button class="text-button danger" data-action="reset-history">${state.hosted ? 'Clear my practice history' : 'Clear local practice history'}</button></div>`;
}

async function openSession(id) {
  rememberDraft();
  busy(true, 'Opening your call…');
  try {
    updateEnvelope(await api(`/api/sessions/${encodeURIComponent(id)}`));
    if (state.session.assessment) { renderFeedback(); showView('feedback'); }
    else { renderSession(); showView('session'); }
  } catch (error) { notice(error.message, true); }
  finally { busy(false); }
}

function openSettings() {
  fieldError('#connection-error', '');
  $('#api-key').value = '';
  settingsChanged(state.settings);
  $('#settings-dialog').showModal();
  setTimeout(() => (state.hosted || state.settings.adminManaged ? $('#settings-dialog [data-action=close-settings]') : $('#api-key')).focus(), 0);
}

function closeSettings() { $('#api-key').value = ''; $('#settings-dialog').close(); }

async function testConnection() {
  if (state.hosted || state.settings.adminManaged) { fieldError('#connection-error', 'The demo owner manages the AI connection.'); return; }
  $('#test-connection').disabled = true;
  $('#save-connection').disabled = true;
  fieldError('#connection-error', '');
  $('#connection-summary').textContent = 'Checking the saved key with Google…';
  try {
    const result = await api('/api/settings/test', { method: 'POST', body: {} });
    state.connectionChecked = true;
    settingsChanged(result.settings || state.settings);
    $('#connection-summary').textContent = result.message || 'Your AI connection is working. You can start a live practice call.';
    notice('Your AI connection is working. Set up your scenario and start a live practice call.');
  } catch (error) {
    state.connectionChecked = false;
    settingsChanged(state.settings);
    fieldError('#connection-error', error.message);
    $('#connection-summary').textContent = 'Your key is saved, but the live connection has not passed a check.';
  } finally { $('#test-connection').disabled = false; $('#save-connection').disabled = false; }
}

async function saveConnection(event) {
  event.preventDefault();
  if (state.hosted || state.settings.adminManaged) { fieldError('#connection-error', 'The demo owner manages the AI connection.'); return; }
  const apiKey = $('#api-key').value.trim();
  const model = $('#model-select')?.value;
  if (!apiKey && !state.settings.keyConfigured) { fieldError('#connection-error', 'Paste your Google AI Studio key here to connect live practice.'); return; }
  $('#save-connection').disabled = true;
  fieldError('#connection-error', '');
  try {
    const result = await api('/api/settings', { method: 'POST', body: { ...(apiKey ? { apiKey } : {}), ...(model ? { model } : {}) } });
    state.connectionChecked = false;
    settingsChanged(result.settings || state.settings);
    $('#api-key').value = '';
    await testConnection();
    if (state.connectionChecked) closeSettings();
  } catch (error) { fieldError('#connection-error', error.message); }
  finally { $('#api-key').value = ''; $('#save-connection').disabled = false; }
}

async function removeConnection() {
  if (state.hosted || state.settings.adminManaged) { fieldError('#connection-error', 'The demo owner manages the AI connection.'); return; }
  $('#remove-connection').disabled = true;
  try {
    const result = await api('/api/settings', { method: 'DELETE' });
    state.connectionChecked = false;
    settingsChanged(result.settings || { keyConfigured: false });
    $('#api-key').value = '';
    fieldError('#connection-error', '');
    notice('The saved API key has been removed. Your practice history is unchanged.');
  } catch (error) { fieldError('#connection-error', error.message); }
  finally { $('#remove-connection').disabled = false; }
}

function setupVoice() {
  const SpeechRecognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    $('#mic-button').disabled = true;
    $('#mic-button').title = 'Speech input is unavailable in this browser. You can still type every reply.';
    $('#voice-help').textContent = 'Microphone dictation is unavailable in this browser. Type your reply; the full learning cycle still works.';
  } else {
    $('#voice-help').textContent = 'Optional browser dictation may send audio to your browser’s speech service. Review the words before sending; typing always works.';
    recognition = new SpeechRecognition();
    recognition.lang = 'en-US'; recognition.continuous = false; recognition.interimResults = true;
    recognition.onstart = () => { $('#mic-button').classList.add('recording'); $('#mic-button').setAttribute('aria-label', 'Stop microphone'); $('#listening-indicator').hidden = false; renderCallState(); };
    recognition.onresult = event => {
      if (state.view !== 'session' || dictationSessionId !== state.session?.id || !$('#mic-button').classList.contains('recording')) return;
      let text = '';
      for (let index = 0; index < event.results.length; index++) text += event.results[index][0].transcript;
      $('#message-input').value = `${speechDraft}${speechDraft ? ' ' : ''}${text}`.slice(0, 2000);
      rememberDraft();
    };
    recognition.onerror = event => {
      stopListening();
      const message = event.error === 'not-allowed' ? 'Microphone access was not allowed. You can type your reply, or allow microphone access in your browser.' : event.error === 'no-speech' ? 'No speech was detected. Try again or type your reply.' : 'Your browser’s speech service could not finish. Type your reply or try the microphone again.';
      fieldError('#conversation-error', message);
    };
    recognition.onend = () => { dictationSessionId = null; $('#mic-button').classList.remove('recording'); $('#mic-button').setAttribute('aria-label', 'Start microphone'); $('#listening-indicator').hidden = true; renderCallState(); };
  }
  if (!globalThis.speechSynthesis) {
    $('#speak-replies').disabled = true;
    $('#speak-replies').closest('label').title = 'Spoken replies are unavailable in this browser.';
  }
}

function stopListening() {
  dictationSessionId = null;
  if (recognition && $('#mic-button').classList.contains('recording')) {
    try { recognition.stop(); } catch { /* The browser may already have ended speech recognition. */ }
  }
  $('#listening-indicator').hidden = true;
  $('#mic-button').classList.remove('recording');
  $('#mic-button').setAttribute('aria-label', 'Start microphone');
  renderCallState();
}

function toggleMicrophone() {
  if (!recognition || state.sending) return;
  if ($('#mic-button').classList.contains('recording')) { stopListening(); return; }
  globalThis.speechSynthesis?.cancel();
  speechDraft = $('#message-input').value.trim();
  dictationSessionId = state.session?.id || null;
  fieldError('#conversation-error', '');
  try { recognition.start(); } catch { fieldError('#conversation-error', 'The microphone is already starting. Wait a moment, or type your reply.'); }
}

function speak(text) {
  if (!globalThis.speechSynthesis) return;
  globalThis.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US'; utterance.rate = 0.98;
  globalThis.speechSynthesis.speak(utterance);
}

function newPractice() {
  rememberDraft();
  state.session = null;
  state.pendingStart = null;
  state.pendingMessage = null;
  state.pendingAssessment = null;
  state.pendingRetry = null;
  renderStudio();
  if (window.AcademyNavigation) window.AcademyNavigation.navigate('/practice/scenarios');
  else showView('setup');
}

function setupResetDialog() {
  const dialog = document.createElement('dialog');
  dialog.id = 'reset-dialog';
  dialog.setAttribute('aria-labelledby', 'reset-title');
  dialog.innerHTML = '<div class="dialog-header"><h2 id="reset-title">Clear local practice history?</h2></div><p class="dialog-description">This removes all saved conversations, assessments, and your provisional learner profile from this Mac’s app. Your saved API key stays connected.</p><div id="reset-error" class="inline-error" role="alert" hidden></div><div class="dialog-actions"><button class="button button-secondary" data-action="cancel-reset">Keep my history</button><button class="button button-primary" data-action="confirm-reset">Clear practice history</button></div>';
  document.body.append(dialog);
}

async function resetHistory() {
  const button = $('[data-action="confirm-reset"]');
  button.disabled = true;
  try {
    await api('/api/data', { method: 'DELETE' });
    state.session = null; state.activeSession = null; state.drafts.clear(); state.sessions = []; state.profile = null; state.nextExercise = null; state.studioNextExercise = null;
    await bootstrap();
    $('#reset-dialog').close();
    renderHistory(); showView('history');
    notice(state.hosted ? state.account ? 'Your account’s practice history and learner profile have been cleared.' : 'Practice history and the learner profile for this browser’s demo workspace have been cleared.' : 'Your local practice history and learner profile have been cleared.');
  } catch (error) { fieldError('#reset-error', error.message); }
  finally { button.disabled = false; }
}

document.addEventListener('click', async event => {
  const preset = event.target.closest('[data-preset]');
  if (preset) { useExample(preset.dataset.preset, false); return; }
  const navigation = event.target.closest('[data-nav]');
  if (navigation) {
    if (state.sending) return;
    rememberDraft();
    const name = navigation.dataset.nav;
    if (name === 'plan') await openPlan();
    else if (name === 'history') { renderHistory(); showView('history'); }
    else if (['objections', 'toolkit', 'manager'].includes(name)) await window.AcademyFeatures?.open?.(name);
    else if (state.activeSession) await openSession(state.activeSession.id);
    else { renderStudio(); newPractice(); }
    return;
  }
  const sessionButton = event.target.closest('[data-session]');
  if (sessionButton) { await openSession(sessionButton.dataset.session); return; }
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'settings') openSettings();
  else if (action === 'close-settings') closeSettings();
  else if (action === 'show-plan') await openPlan({ fromFeedback: true });
  else if (action === 'retry-session') await retrySession();
  else if (action === 'history') { renderHistory(); showView('history'); }
  else if (action === 'new-practice') newPractice();
  else if (action === 'reset-history') { fieldError('#reset-error', ''); $('#reset-dialog').showModal(); }
  else if (action === 'cancel-reset') $('#reset-dialog').close();
  else if (action === 'confirm-reset') await resetHistory();
});

$('#scenario-form').addEventListener('submit', event => startSession(event));
$('#call-type').addEventListener('change', adjustCallObjective);
$('#use-example').addEventListener('click', () => useExample());
$('#explore-example').addEventListener('click', event => startSession(event, true));
$('#demo-sample-call').addEventListener('click', event => {
  if (window.AcademyCallStudio?.active?.() || state.sending) {
    notice('Finish the current conversation before opening the sample.', true);
    return;
  }
  startSession(event, true);
});
$('#message-form').addEventListener('submit', sendMessage);
$('#end-session').addEventListener('click', assessSession);
$('#new-practice').addEventListener('click', newPractice);
$('#connection-form').addEventListener('submit', saveConnection);
$('#test-connection').addEventListener('click', testConnection);
$('#remove-connection').addEventListener('click', removeConnection);
$('#settings-dialog').addEventListener('close', () => { $('#api-key').value = ''; });
$('#mic-button').addEventListener('click', toggleMicrophone);
$('#speak-replies').addEventListener('change', event => { if (!event.target.checked) globalThis.speechSynthesis?.cancel(); });
$('#leave-session').addEventListener('click', () => {
  rememberDraft();
  if (state.session?.mode === 'walkthrough' || state.session?.status === 'complete') { state.session = null; newPractice(); }
  else $('#confirm-dialog').showModal();
});
$('#keep-practicing').addEventListener('click', () => $('#confirm-dialog').close());
$('#return-to-setup').addEventListener('click', () => { rememberDraft(); $('#confirm-dialog').close(); state.session = null; renderStudio(); newPractice(); notice('Your call is saved. Resume it here whenever you’re ready.'); });
$('#message-input').addEventListener('input', rememberDraft);
['offer', 'buyer', 'objective'].forEach(id => $(`#${id}`).addEventListener('input', () => $$('[data-preset]').forEach(button => button.setAttribute('aria-pressed', 'false'))));
$('#message-input').addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); $('#message-form').requestSubmit(); } });
$('#offer').maxLength = 600; $('#buyer').maxLength = 400; $('#objective').maxLength = 400; $('#message-input').maxLength = 2000;
window.AcademyCore = Object.freeze({
  getState: () => state, api, showView, notice, fieldError, busy, updateEnvelope,
  renderSession, renderFeedback, renderCallState, renderHistory, rememberDraft,
  openSettings, requestId, escapeHTML, skillName, stopListening, assessSession, buyerSettingsFromForm,
  openPlan, renderPlan, openSession, retrySession, trackWords,
  addViews: names => Object.assign(viewNames, names),
});
$('#account-toggle').addEventListener('click', () => {
  const open = $('#account-menu').hidden; $('#account-menu').hidden = !open; $('#account-toggle').setAttribute('aria-expanded', String(open));
  if (open) $('#account-menu').querySelector('a, button')?.focus();
});
$('#account-sign-out').addEventListener('click', signOut);
$('#app-startup-retry').addEventListener('click', () => window.location.reload());
document.addEventListener('click', event => { if (!event.target.closest('#account-control')) { $('#account-menu').hidden = true; $('#account-toggle').setAttribute('aria-expanded', 'false'); } });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !$('#account-menu').hidden) { $('#account-menu').hidden = true; $('#account-toggle').setAttribute('aria-expanded', 'false'); $('#account-toggle').focus(); } });
if (authChannel) authChannel.onmessage = event => {
  if (event.data?.type !== 'auth-changed') return;
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname);
  if (state.hosted || !local) refreshForAccountChange();
};
window.addEventListener('focus', checkAccountSession);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkAccountSession(); });
window.addEventListener('pagehide', () => { setAppVisibility(false, 'Checking your profile…'); window.AcademyFeatures?.stopVoice?.(); window.AcademyCallStudio?.leave?.(); });
window.addEventListener('pageshow', event => { if (event.persisted) { if (state.hosted) window.location.reload(); else bootstrap(); } });
setupResetDialog();
setupVoice();
useExample('agency', false);
bootstrap();
