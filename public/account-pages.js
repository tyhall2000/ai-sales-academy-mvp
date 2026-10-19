'use strict';
(() => {
  function validEmail(email) { return typeof email === 'string' && email.trim().length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()); }
  function validatePassword(password, confirmation) { if (typeof password !== 'string' || password.length < 10 || password.length > 128) return 'Use a password with 10–128 characters.'; return password === confirmation ? '' : 'The passwords do not match.'; }
  function verificationURL(token, origin) { if (typeof token !== 'string' || !token || token.length > 2000 || /[\s\x00-\x1f]/.test(token)) return null; const url = new URL('/api/auth/verify-email', origin); url.searchParams.set('token', token); url.searchParams.set('callbackURL', `${origin}/login?verified=1`); return url.href; }
  window.AcademyAccountPages = Object.freeze({ validEmail, validatePassword, verificationURL });
  const form = document.getElementById('account-form'); if (!form) return;
  const el = id => document.getElementById(id), page = document.body.dataset.accountPage;
  const origin = window.location.origin, params = new URLSearchParams(window.location.search), token = params.get('token');
  let config = null, pending = false, completed = false;
  const error = message => { el('account-error').textContent = message; el('account-error').hidden = !message; };
  const status = message => { el('account-status').textContent = message; el('account-status').hidden = !message; };
  if (page === 'restricted') {
    fetch('/api/admin/access', { credentials: 'same-origin', cache: 'no-store' }).then(async response => {
      if (response.status === 401) { el('account-setup').textContent = 'You are not logged in. Return home or log in with your account.'; return; }
      if (!response.ok) throw new Error();
      const data = await response.json(), access = data.access || {};
      const canceled = ['canceled', 'cancelled', 'access_canceled'].includes(access.status);
      el('account-title').textContent = access.status === 'active' ? 'Your account is active.' : canceled ? 'Your Academy access is canceled.' : 'Your Academy access is paused.';
      el('access-description').textContent = access.status === 'active' ? 'Your account status is active. Try opening the Academy again. Administrator privileges are separate from Academy access.' : 'Contact the project owner to discuss this account’s access. Logging in again does not change an access restriction.';
      el('account-setup').textContent = `Account status: ${access.status === 'active' ? 'active' : canceled ? 'access canceled' : 'paused'}.`;
    }).catch(() => { el('account-setup').textContent = 'We could not confirm the latest status. You can log out or try opening the Academy again.'; });
    form.addEventListener('submit', async event => {
      event.preventDefault(); if (pending) return; pending = true; el('account-submit').disabled = true; error('');
      try { const response = await fetch('/api/auth/sign-out', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' }); if (!response.ok) throw new Error(); try { const channel = new window.BroadcastChannel('academy-auth'); channel.postMessage({ type: 'auth-changed' }); channel.close(); } catch { /* Other tabs check on focus. */ } window.location.replace('/login'); }
      catch { error('We could not log you out. Check your connection and try again.'); pending = false; el('account-submit').disabled = false; }
    });
    return;
  }
  function availability() {
    const canUse = page === 'reset' ? Boolean(verificationURL(token, origin)) && !params.get('error') : config?.email?.enabled === true;
    el('account-submit').disabled = pending || completed || !canUse;
    if (page === 'reset') el('account-setup').textContent = canUse ? 'Your link is ready to submit. The server will confirm it is still valid when you save.' : 'This reset link is missing or invalid. Request a new link below.';
    else el('account-setup').textContent = !config ? 'Checking email availability…' : config.email?.enabled ? 'Email delivery is available. Links expire; use the most recent email.' : 'Email delivery is not configured yet. This action will be available after the project owner connects a verified sender.';
  }
  async function loadConfig() { try { const response = await fetch('/api/auth-config', { credentials: 'same-origin', cache: 'no-store' }); if (!response.ok) throw new Error(); config = await response.json(); } catch { config = { email: { enabled: false } }; } availability(); }
  if (page === 'verify' && verificationURL(token, origin)) { el('verification-action').href = verificationURL(token, origin); el('verification-action').hidden = false; }
  if (page === 'reset') availability(); else loadConfig();
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (pending || completed) return; error(''); status('');
    let path, payload;
    if (page === 'reset') {
      if (!verificationURL(token, origin) || params.get('error')) { error('Request a new reset link before choosing a password.'); return; }
      const passwordError = validatePassword(el('account-password').value, el('account-confirm').value); if (passwordError) { error(passwordError); return; }
      path = '/api/auth/reset-password'; payload = { newPassword: el('account-password').value, token };
    } else {
      if (config?.email?.enabled !== true) { error('Email delivery is not configured yet. No email request was sent.'); return; }
      const email = el('account-email').value.trim(); if (!validEmail(email)) { error('Enter a valid account email address.'); return; }
      path = page === 'forgot' ? '/api/auth/request-password-reset' : '/api/auth/send-verification-email';
      payload = page === 'forgot' ? { email, redirectTo: `${origin}/reset-password` } : { email, callbackURL: `${origin}/login?verified=1` };
    }
    pending = true; availability(); form.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      let data; try { data = await response.json(); } catch { data = null; }
      if (!response.ok) { const code = data?.error?.code || data?.code; if (response.status === 429) error('Too many requests. Wait a moment before trying again.'); else if (page === 'reset' && ['INVALID_TOKEN', 'TOKEN_EXPIRED', 'RESET_PASSWORD_TOKEN_EXPIRED', 'INVALID_RESET_TOKEN'].includes(code)) error('This reset link is invalid or expired. Request a new link below.'); else error('We could not complete that request. Try again, or request a fresh link.'); return; }
      if (page === 'reset') { el('account-password').value = ''; el('account-confirm').value = ''; completed = true; status('Password updated. You can now return to log in with your new password.'); }
      else status(page === 'forgot' ? 'Request received. If an account uses this email, look for password-reset instructions in your inbox or spam folder. If none arrive, try again later.' : 'Request received. If this account needs verification, look for a link in your inbox or spam folder. If none arrives, try again later.');
    } catch { error('We could not connect. Check your connection and try again.'); }
    finally { pending = false; form.setAttribute('aria-busy', 'false'); availability(); }
  });
  el('account-show-password')?.addEventListener('click', () => { const show = el('account-password').type === 'password'; for (const id of ['account-password', 'account-confirm']) el(id).type = show ? 'text' : 'password'; el('account-show-password').textContent = show ? 'Hide' : 'Show'; el('account-show-password').setAttribute('aria-label', show ? 'Hide passwords' : 'Show passwords'); el('account-show-password').setAttribute('aria-pressed', String(show)); });
})();
