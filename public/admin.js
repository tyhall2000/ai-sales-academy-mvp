'use strict';
(() => {
  const actions = {
    suspend: ['Suspend access', 'Pauses Academy access and revokes existing sessions. The saved account and workspace are retained.'],
    reinstate: ['Reinstate access', 'Allows this account to sign in and use the Academy again.'],
    'cancel-access': ['Cancel Academy access', 'Blocks Academy access and revokes existing sessions. This does not cancel any external payment or billing subscription.'],
    'revoke-sessions': ['Revoke all sessions', 'Signs the user out of existing sessions. They may sign in again if their Academy access is active.'],
    'send-password-reset': ['Send password reset', 'Requests a reset email through the configured sender. You will not see or set this user’s password.'],
    'set-plan-label': ['Change plan label', 'Updates the prototype label shown in account management. Billing and paid entitlements are unchanged.'],
    'delete-user': ['Permanently delete account', 'Permanently deletes the account, linked credentials, sessions, reset tokens, and saved workspace. A security audit entry is retained. This cannot be undone.'],
  };
  const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  function canManage(access) { return access?.isOwner === true && access.allowed === true; }
  function validateAction({ action, target, reason = '', planLabel = '', confirmation = '', currentPassword = '' }) {
    if (!actions[action] || !target?.id || target.isOwner) return 'Choose an eligible account and action.';
    if (['suspend', 'cancel-access', 'delete-user'].includes(action) && (!reason.trim() || reason.trim().length > 500)) return 'Give a reason using up to 500 characters.';
    if (action === 'set-plan-label' && (!planLabel.trim() || planLabel.trim().length > 60)) return 'Use a plan label with 1–60 characters.';
    if (action === 'delete-user' && confirmation !== `DELETE ${target.email}`) return 'Type DELETE followed by the account email exactly as shown.';
    if (action === 'delete-user' && (!currentPassword || currentPassword.length > 128)) return 'Confirm your current Academy password.';
    return '';
  }
  window.AcademyAdmin = Object.freeze({ canManage, validateAction, escapeHTML: safe });
  const el = id => document.getElementById(id);
  if (!el('admin-console')) return;
  const state = { access: null, csrfToken: '', emailEnabled: false, users: [], page: 1, pages: 1, auditPage: 1, auditPages: 1, search: '', target: null, action: null, loading: false, mutating: false, sequence: 0, auditSequence: 0, epoch: 0 };
  const aiAction = 'update-ai-settings';
  const scopedAiAction = 'update-scoped-ai-policy';
  const refreshHistory = () => { void loadAudit(1).catch(() => {}); };
  const ownerAI = window.AcademyOwnerAI?.create({ api, onSaved: refreshHistory });
  const scopedAI = window.AcademyScopedAI?.create({ api, onSaved: refreshHistory });
  const notice = (message = '', failure = false) => { const node = el(failure ? 'admin-error' : 'admin-status'); node.textContent = message; node.hidden = !message; };
  const dialogError = message => { el('admin-action-error').textContent = message; el('admin-action-error').hidden = !message; };
  function hidePrivateView({ preserveAIDraft = false } = {}) {
    if (preserveAIDraft) {
      ownerAI?.suspend();
      scopedAI?.suspend();
    } else {
      ownerAI?.reset();
      scopedAI?.reset();
    }
    state.access = null; state.csrfToken = ''; state.users = []; state.target = null; state.action = null;
    el('admin-console').hidden = true; el('admin-gate').hidden = false; el('owner-setup-panel').hidden = true;
    el('admin-gate-title').textContent = 'Checking owner access…'; el('admin-gate-description').textContent = 'Account details stay hidden until your owner permissions are confirmed.';
    el('admin-users').innerHTML = ''; el('admin-audit').innerHTML = '';
    for (const id of ['admin-reauth-password', 'admin-delete-confirmation', 'owner-setup-code', 'owner-current-password']) el(id).value = '';
    if (el('admin-action-dialog').open) el('admin-action-dialog').close();
  }
  function messageFor(error) {
    return ({ OWNER_REQUIRED: 'This account does not have owner access.', OWNER_PROTECTED: 'Owner accounts cannot be changed through account management.', ACCOUNT_BUSY: 'This account has an active call or save in progress. End it before deleting the account.', RECENT_REAUTH_REQUIRED: 'Your password could not confirm recent owner identity. Check your Academy password and try again.', DELETE_CONFIRMATION_REQUIRED: 'Type the exact deletion confirmation shown above.', PASSWORD_RESET_UNAVAILABLE: 'Password-reset email is not configured yet.', CSRF_REJECTED: 'Refresh this page before making account changes.', OWNER_ALREADY_ASSIGNED: 'An owner is already assigned. Refresh to check your access.', EMAIL_NOT_VERIFIED: 'Verify this account’s email before activating owner access.' })[error?.code] || (error?.status === 429 ? 'Too many requests. Wait before trying again.' : error?.status >= 500 ? 'Account management is temporarily unavailable. Try again shortly.' : 'We could not complete that action. Refresh and try again.');
  }
  async function api(path, body, method = 'GET') {
    const response = await fetch(path, { method, credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json', ...(method !== 'GET' ? { 'X-CSRF-Token': state.csrfToken } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    let data; try { data = await response.json(); } catch { data = null; }
    if (!response.ok) { if (response.status === 401) window.location.replace('/login'); const error = new Error('Account request failed'); error.code = data?.error?.code || data?.code; error.detail = data?.error?.message; error.status = response.status; throw error; }
    return data;
  }
  function date(value) { const parsed = new Date(value); return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); }
  function aiAuditSummary(details, { scoped = false } = {}) {
    if (!details || typeof details !== 'object') return [];
    const modelEntries = [
      ['Text practice', details.textModel],
      ['Coaching', details.coachingModel === null ? 'uses text practice model' : details.coachingModel],
      ['Tools', details.toolsModel === null ? 'uses text practice model' : details.toolsModel],
      ['Live voice', details.liveModel],
    ];
    const models = modelEntries
      .filter(([, value]) => typeof value === 'string' && value)
      .map(([name, value]) => `${name} · ${value}`);
    const controls = [];
    if (Number.isInteger(details.dailyLimit)) controls.push(`${details.dailyLimit} ${scoped ? '' : 'shared '}requests/day`);
    if (Number.isInteger(details.perAccountDailyLimit)) {
      controls.push(details.perAccountDailyLimit === 0 ? 'accounts use the shared cap' : `${details.perAccountDailyLimit} requests/account/day`);
    }
    if (Number.isInteger(details.maxCallSeconds)) controls.push(`${details.maxCallSeconds}s voice max`);
    if (typeof details.textEnabled === 'boolean') controls.push(details.textEnabled ? 'text AI allowed' : 'text AI paused');
    if (typeof details.liveEnabled === 'boolean') controls.push(details.liveEnabled ? 'live voice allowed' : 'live voice paused');
    if (typeof details.coachingEnabled === 'boolean') controls.push(details.coachingEnabled ? 'coaching allowed' : 'coaching paused');
    if (typeof details.toolsEnabled === 'boolean') controls.push(details.toolsEnabled ? 'AI tools allowed' : 'AI tools paused');
    if (Number.isInteger(details.scenarioCount)) controls.push(`${details.scenarioCount} default scenarios`);
    return [models.join(' / '), controls.join(' · ')].filter(Boolean);
  }
  function renderAccountControls(user) {
    const settings = scopedAI ? `<button class="admin-button" type="button" data-user-policy="${safe(user.id)}" aria-label="Edit AI policy for ${safe(user.name || user.email)}">Edit AI policy</button>` : '';
    if (user.isOwner) return `<div class="admin-account-actions">${settings}</div><span class="admin-note">Protected owner account</span>`;
    const menuOptions = Object.entries(actions).map(([key, label]) => {
      const noResetEmail = key === 'send-password-reset' && !state.emailEnabled;
      return `<option value="${key}"${noResetEmail ? ' disabled' : ''}>${safe(label[0])}${noResetEmail ? ' · setup pending' : ''}</option>`;
    }).join('');
    return `<div class="admin-account-actions">${settings}</div><div class="admin-account-actions"><select class="admin-row-action" aria-label="Action for ${safe(user.email)}" data-action-select="${safe(user.id)}"><option value="">Choose an action</option>${menuOptions}</select><button class="admin-button" type="button" data-user-action="${safe(user.id)}">Review action</button></div>`;
  }
  function renderUsers(result) {
    state.users = result.users || []; state.page = result.page || 1; state.pages = Math.max(1, result.pages || 1);
    el('admin-user-count').textContent = `${result.total || 0} matching account${result.total === 1 ? '' : 's'}`;
    el('admin-users').innerHTML = state.users.length ? state.users.map(user => `<tr><td><strong class="admin-user-name">${safe(user.name || 'Unnamed account')}</strong><span class="admin-user-id">${safe(user.id)}</span>${user.isOwner ? '<span class="admin-badge">Owner · protected</span>' : ''}</td><td>${safe(user.email)}<br><span class="admin-badge ${user.emailVerified ? '' : 'warning'}">${user.emailVerified ? 'Verified' : 'Unverified'}</span></td><td>${safe(date(user.createdAt))}</td><td><span class="admin-badge ${user.status === 'active' ? '' : 'warning'}">${safe(user.status || 'active')}</span><br>${safe(user.planLabel || 'Prototype demo')}${user.reason ? `<p class="admin-note">${safe(user.reason)}</p>` : ''}</td><td>${renderAccountControls(user)}</td></tr>`).join('') : '<tr><td colspan="5" class="admin-empty">No matching accounts.</td></tr>';
    el('admin-page-label').textContent = `Page ${state.page} of ${state.pages}`; el('admin-prev').disabled = state.page <= 1; el('admin-next').disabled = state.page >= state.pages;
  }
  async function loadUsers(page = state.page) {
    if (!canManage(state.access)) return;
    const epoch = state.epoch, sequence = ++state.sequence; el('admin-users').setAttribute('aria-busy', 'true');
    try { const result = await api(`/api/admin/users?${new URLSearchParams({ search: state.search, page: String(page), pageSize: '25' })}`); if (epoch === state.epoch && sequence === state.sequence && canManage(state.access)) renderUsers(result); }
    finally { if (epoch === state.epoch && sequence === state.sequence) el('admin-users').setAttribute('aria-busy', 'false'); }
  }
  async function loadAudit(page = state.auditPage) {
    if (!canManage(state.access)) return;
    const epoch = state.epoch, sequence = ++state.auditSequence;
    const result = await api(`/api/admin/audit?${new URLSearchParams({ page: String(page), pageSize: '15' })}`);
    if (epoch !== state.epoch || sequence !== state.auditSequence || !canManage(state.access)) return;
    state.auditPage = result.page || 1; state.auditPages = Math.max(1, result.pages || 1);
    el('admin-audit').innerHTML = result.events?.length ? result.events.map(event => {
      const aiUpdate = event.action === aiAction;
      const scopedUpdate = event.action === scopedAiAction;
      const scope = event.details?.scopeType === 'team' ? 'Team' : 'Account';
      const title = aiUpdate ? 'Updated AI controls' : scopedUpdate ? `Updated ${scope.toLowerCase()} AI policy` : actions[event.action]?.[0] || event.action;
      const target = aiUpdate ? 'Sitewide settings' : scopedUpdate && event.details?.scopeId
        ? `${scope} · ${event.details.scopeId}` : event.targetUserId || 'Owner activation';
      let lines = aiUpdate ? aiAuditSummary(event.details) : scopedUpdate ? aiAuditSummary(event.details?.policy, { scoped: true }) : [];
      if (scopedUpdate && !lines.length) lines = ['All settings inherit their defaults.'];
      const summary = lines.map(line => `<p>${safe(line)}</p>`).join('');
      return `<article><strong>${safe(title)}</strong><p>${safe(date(event.createdAt))} · Target: ${safe(target)}</p>${event.reason ? `<p>Reason: ${safe(event.reason)}</p>` : ''}${summary}</article>`;
    }).join('') : '<p class="admin-note">No owner actions have been recorded.</p>';
    el('admin-audit-page').textContent = `Page ${state.auditPage} of ${state.auditPages}`; el('admin-audit-prev').disabled = state.auditPage <= 1; el('admin-audit-next').disabled = state.auditPage >= state.auditPages;
  }
  async function initialize() {
    const epoch = ++state.epoch; state.loading = true; hidePrivateView({ preserveAIDraft: true }); el('admin-refresh').disabled = true; notice('', true); notice('Checking owner access…');
    try {
      const result = await api('/api/admin/access'); if (epoch !== state.epoch) return; state.access = result.access || {};
      el('admin-console').hidden = !canManage(state.access); el('admin-gate').hidden = canManage(state.access);
      el('owner-setup-panel').hidden = state.access.ownerSetupAvailable !== true || state.access.ownerAssigned === true;
      el('owner-setup-submit').disabled = !state.access.canClaimOwner;
      el('owner-setup-note').textContent = state.access.canClaimOwner ? 'The server has enabled private activation. Enter the setup code supplied privately by the project owner.' : 'Verify your email before activating owner access. An activation code alone is not enough.';
      if (!canManage(state.access)) { el('admin-gate-title').textContent = state.access.ownerAssigned ? 'Owner access is required.' : 'Owner access is not activated.'; el('admin-gate-description').textContent = state.access.ownerAssigned ? 'You are signed in, but this account is not the Academy owner. Your normal Academy access is separate.' : state.access.ownerSetupAvailable ? 'A private, one-time activation is available below. Creating an account does not make it the owner.' : 'The owner has not been assigned. Private activation is not configured yet; no account can grant itself owner access.'; }
      if (canManage(state.access) || state.access.canClaimOwner) {
        const bootstrap = await api('/api/bootstrap'); if (epoch !== state.epoch) return; state.csrfToken = bootstrap.csrfToken;
        if (canManage(state.access)) {
          ownerAI?.show(bootstrap.account?.id);
          scopedAI?.show(bootstrap.account?.id);
        }
      }
      if (canManage(state.access)) { const config = await api('/api/auth-config'); if (epoch !== state.epoch) return; state.emailEnabled = config.email?.enabled === true; el('admin-email-note').textContent = state.emailEnabled ? 'Password-reset email is connected. Reset links go to the account’s email address.' : 'Email delivery setup is pending. Password-reset actions are disabled until a verified sender is connected.'; await Promise.all([loadUsers(1), loadAudit(1)]); if (epoch === state.epoch) notice('Owner account management is ready.'); }
      else { ownerAI?.reset(); scopedAI?.reset(); notice('Owner permissions have been checked.'); }
    } catch (error) { if (epoch === state.epoch) { hidePrivateView(); notice(messageFor(error), true); notice(''); } }
    finally { if (epoch === state.epoch) { state.loading = false; el('admin-refresh').disabled = false; } }
  }
  function openAction(target, action) {
    if (!canManage(state.access) || !actions[action] || target.isOwner) return;
    state.target = target; state.action = action;
    el('admin-action-title').textContent = actions[action][0]; el('admin-action-target').textContent = `${target.name || 'Account'} · ${target.email}`; el('admin-action-description').textContent = actions[action][1];
    const needsReason = ['suspend', 'cancel-access', 'delete-user'].includes(action);
    el('admin-reason-field').hidden = !needsReason; el('admin-action-reason').required = needsReason; el('admin-action-reason').value = '';
    el('admin-plan-field').hidden = action !== 'set-plan-label'; el('admin-plan-label').required = action === 'set-plan-label'; el('admin-plan-label').value = target.planLabel || '';
    el('admin-delete-fields').hidden = action !== 'delete-user'; el('admin-delete-confirmation').value = ''; el('admin-reauth-password').value = '';
    el('admin-delete-confirmation').required = action === 'delete-user'; el('admin-reauth-password').required = action === 'delete-user';
    el('admin-confirmation-label').textContent = `Type DELETE ${target.email} exactly`;
    el('admin-action-submit').textContent = actions[action][0]; el('admin-action-submit').classList.toggle('danger', action === 'delete-user'); dialogError(''); el('admin-action-dialog').showModal();
  }
  function closeAction() { if (state.mutating) return; el('admin-reauth-password').value = ''; el('admin-delete-confirmation').value = ''; el('admin-action-dialog').close(); state.target = null; state.action = null; }
  document.addEventListener('click', event => {
    const policyId = scopedAI && event.target.closest('[data-user-policy]')?.dataset.userPolicy;
    if (policyId) {
      const account = state.users.find(user => user.id === policyId);
      if (account && canManage(state.access)) void scopedAI.open('account', account.id, account.name || account.email);
      return;
    }
    const button = event.target.closest('[data-user-action]');
    if (!button) return;
    const target = state.users.find(user => user.id === button.dataset.userAction);
    const select = document.querySelector(`[data-action-select="${CSS.escape(button.dataset.userAction)}"]`);
    if (!select?.value) { notice('Choose an action before reviewing it.', true); return; }
    if (target) openAction(target, select.value);
  });
  el('admin-action-form').addEventListener('submit', async event => {
    event.preventDefault(); if (state.mutating || !canManage(state.access)) return; const epoch = state.epoch, target = state.target, action = state.action;
    const payload = { action, reason: el('admin-action-reason').value.trim(), planLabel: el('admin-plan-label').value.trim(), confirmation: el('admin-delete-confirmation').value, currentPassword: el('admin-reauth-password').value };
    const invalid = validateAction({ ...payload, target }); if (invalid) { dialogError(invalid); return; }
    state.mutating = true; el('admin-action-submit').disabled = true; el('admin-action-cancel').disabled = true; el('admin-action-close').disabled = true; dialogError('');
    let success = false;
    try { await api(`/api/admin/users/${encodeURIComponent(target.id)}/actions`, payload, 'POST'); if (epoch === state.epoch) { success = true; notice(`${actions[action][0]} completed for ${target.email}.`); notice('', true); } }
    catch (error) { if (epoch === state.epoch) dialogError(messageFor(error)); }
    finally { el('admin-reauth-password').value = ''; state.mutating = false; el('admin-action-submit').disabled = false; el('admin-action-cancel').disabled = false; el('admin-action-close').disabled = false; }
    if (success) { closeAction(); try { await Promise.all([loadUsers(), loadAudit(1)]); } catch (error) { notice(`The action completed. ${messageFor(error)}`, true); } }
  });
  el('owner-setup-form').addEventListener('submit', async event => {
    event.preventDefault(); if (state.mutating || state.access?.ownerSetupAvailable !== true || state.access?.canClaimOwner !== true) return;
    const epoch = state.epoch, setupCode = el('owner-setup-code').value, currentPassword = el('owner-current-password').value;
    const errorNode = el('owner-setup-error'); errorNode.hidden = true;
    if (!setupCode || !currentPassword) { errorNode.textContent = 'Enter the private activation code and your current Academy password.'; errorNode.hidden = false; return; }
    state.mutating = true; el('owner-setup-submit').disabled = true;
    try { await api('/api/admin/claim-owner', { setupCode, currentPassword }, 'POST'); if (epoch === state.epoch) { notice('Owner activation completed.'); await initialize(); } }
    catch (error) { if (epoch === state.epoch) { errorNode.textContent = messageFor(error); errorNode.hidden = false; } }
    finally { el('owner-setup-code').value = ''; el('owner-current-password').value = ''; state.mutating = false; el('owner-setup-submit').disabled = !state.access?.canClaimOwner; }
  });
  el('admin-search-form').addEventListener('submit', event => { event.preventDefault(); state.search = el('admin-search').value.trim(); loadUsers(1).catch(error => notice(messageFor(error), true)); });
  el('admin-prev').addEventListener('click', () => loadUsers(state.page - 1).catch(error => notice(messageFor(error), true)));
  el('admin-next').addEventListener('click', () => loadUsers(state.page + 1).catch(error => notice(messageFor(error), true)));
  el('admin-audit-prev').addEventListener('click', () => loadAudit(state.auditPage - 1).catch(error => notice(messageFor(error), true)));
  el('admin-audit-next').addEventListener('click', () => loadAudit(state.auditPage + 1).catch(error => notice(messageFor(error), true)));
  el('admin-audit-refresh').addEventListener('click', () => loadAudit(1).catch(error => notice(messageFor(error), true)));
  el('admin-refresh').addEventListener('click', initialize); el('admin-action-close').addEventListener('click', closeAction); el('admin-action-cancel').addEventListener('click', closeAction);
  el('admin-action-dialog').addEventListener('cancel', event => { if (state.mutating) event.preventDefault(); });
  el('admin-action-dialog').addEventListener('close', () => { el('admin-reauth-password').value = ''; el('admin-delete-confirmation').value = ''; });
  try {
    const channel = new window.BroadcastChannel('academy-auth');
    channel.onmessage = event => { if (event.data?.type === 'auth-changed') { ++state.epoch; hidePrivateView(); window.location.reload(); } };
  } catch { /* Owner permissions are also rechecked whenever this page regains focus. */ }
  window.addEventListener('focus', initialize);
  window.addEventListener('pagehide', () => { ++state.epoch; hidePrivateView(); });
  window.addEventListener('pageshow', event => { if (event.persisted) initialize(); });
  initialize();
})();
