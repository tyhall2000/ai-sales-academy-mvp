'use strict';

(() => {
  function validateSubmission({ mode, name = '', email = '', password = '', confirmation = '' }) {
    const signup = mode === 'signup';
    const cleanedName = name.trim(), cleanedEmail = email.trim();
    if (signup && (!cleanedName || cleanedName.length > 100)) return { valid: false, field: 'auth-name', message: 'Enter your name using up to 100 characters.' };
    if (!cleanedEmail || cleanedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedEmail)) return { valid: false, field: 'auth-email', message: 'Enter a valid email address.' };
    if (!password) return { valid: false, field: 'auth-password', message: 'Enter your password.' };
    if (password.length > 128 || (signup && password.length < 10)) return { valid: false, field: 'auth-password', message: signup ? 'Create a password with 10–128 characters.' : 'Your password must be no longer than 128 characters.' };
    if (signup && password !== confirmation) return { valid: false, field: 'auth-confirm-password', message: 'The passwords do not match. Enter the same password again.' };
    return { valid: true, path: signup ? '/api/auth/sign-up/email' : '/api/auth/sign-in/email', payload: { email: cleanedEmail, password, ...(signup ? { name: cleanedName } : {}) } };
  }

  function messageForError(data, status) {
    const code = data?.error?.code || data?.code;
    if (['INVALID_EMAIL_OR_PASSWORD', 'INVALID_PASSWORD', 'INVALID_CREDENTIALS', 'USER_NOT_FOUND'].includes(code)) return 'The email or password is incorrect. Check both and try again.';
    if (['USER_ALREADY_EXISTS', 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL', 'EMAIL_ALREADY_EXISTS'].includes(code)) return 'An account already uses this email. Choose Log in to use it.';
    if (code === 'PASSWORD_TOO_SHORT' || code === 'PASSWORD_TOO_LONG') return 'Create a password with 10–128 characters.';
    if (code === 'INVALID_EMAIL') return 'Enter a valid email address.';
    if (status === 429) return 'Too many attempts. Wait a moment before trying again.';
    if (status === 403) return 'This request could not be verified. Refresh this page and try again.';
    if (status >= 500) return 'Account access is temporarily unavailable. Please try again shortly.';
    return 'We could not complete that request. Check your details and try again.';
  }

  window.AcademyAuthPage = Object.freeze({ validateSubmission, messageForError });
  const form = document.querySelector('#auth-form');
  if (!form) return;
  const el = id => document.getElementById(id);
  let mode = new URLSearchParams(window.location.search).get('mode') === 'signup' || window.location.pathname === '/signup' ? 'signup' : 'login';
  let pending = false, visible = false, sessionCheck = null;
  let authChannel = null;
  try { if (typeof window.BroadcastChannel === 'function') authChannel = new window.BroadcastChannel('academy-auth'); } catch { /* Session checks still work without a cross-tab channel. */ }
  function error(message = '', field) {
    el('auth-error').textContent = message; el('auth-error').hidden = !message;
    for (const input of form.querySelectorAll('input')) input.removeAttribute('aria-invalid');
    if (field) { el(field).setAttribute('aria-invalid', 'true'); el(field).focus(); }
  }
  function setMode(next, focus = false) {
    if (pending) return;
    mode = next === 'signup' ? 'signup' : 'login';
    const signup = mode === 'signup';
    for (const tab of document.querySelectorAll('[data-auth-mode]')) {
      const selected = tab.dataset.authMode === mode;
      tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1;
      if (selected && focus) tab.focus();
    }
    el('auth-form-panel').setAttribute('aria-labelledby', `auth-tab-${mode}`);
    el('auth-name-field').hidden = !signup; el('auth-confirm-field').hidden = !signup;
    el('auth-name').disabled = !signup; el('auth-name').required = signup;
    el('auth-confirm-password').disabled = !signup; el('auth-confirm-password').required = signup;
    el('auth-password').autocomplete = signup ? 'new-password' : 'current-password';
    el('auth-password-help').hidden = !signup;
    el('auth-recovery-note').hidden = !signup;
    if (signup) el('auth-password').setAttribute('aria-describedby', 'auth-password-help'); else el('auth-password').removeAttribute('aria-describedby');
    el('auth-title').textContent = signup ? 'Make your next move.' : 'Welcome back.';
    el('auth-description').textContent = signup ? 'Create your profile and start building stronger sales skills.' : 'Log in to pick up where you left off.';
    el('auth-submit-label').textContent = signup ? 'Create account' : 'Log in';
    el('auth-password').value = ''; el('auth-confirm-password').value = ''; visible = false; paintPassword(); error();
  }
  function paintPassword() {
    for (const id of ['auth-password', 'auth-confirm-password']) el(id).type = visible ? 'text' : 'password';
    el('auth-show-password').textContent = visible ? 'Hide' : 'Show';
    el('auth-show-password').setAttribute('aria-pressed', String(visible));
    el('auth-show-password').setAttribute('aria-label', `${visible ? 'Hide' : 'Show'} ${mode === 'signup' ? 'passwords' : 'password'}`);
  }
  function setPending(value) {
    pending = value;
    form.setAttribute('aria-busy', String(value)); el('auth-submit').disabled = value;
    for (const tab of document.querySelectorAll('[data-auth-mode]')) tab.disabled = value;
    el('auth-status').hidden = !value;
    el('auth-status').textContent = value ? mode === 'signup' ? 'Creating your account…' : 'Logging in…' : '';
    el('auth-submit-label').textContent = value ? mode === 'signup' ? 'Creating account…' : 'Logging in…' : mode === 'signup' ? 'Create account' : 'Log in';
  }
  function checkSession() {
    if (sessionCheck) return sessionCheck;
    sessionCheck = (async () => {
      try {
        const response = await fetch('/api/auth/get-session', { credentials: 'same-origin', cache: 'no-store' });
        const data = response.ok ? await response.json() : null;
        if (data?.user?.id) window.location.replace('/');
      } catch { /* A visitor can still use the form when a session check fails. */ }
      finally { sessionCheck = null; }
    })();
    return sessionCheck;
  }
  if (authChannel) authChannel.onmessage = event => {
    if (event.data?.type === 'auth-changed') {
      el('auth-password').value = ''; el('auth-confirm-password').value = '';
      checkSession();
    }
  };

  form.addEventListener('submit', async event => {
    event.preventDefault(); if (pending) return; error();
    const submission = validateSubmission({ mode, name: el('auth-name').value, email: el('auth-email').value, password: el('auth-password').value, confirmation: el('auth-confirm-password').value });
    if (!submission.valid) { error(submission.message, submission.field); return; }
    setPending(true);
    let navigating = false;
    try {
      const response = await fetch(submission.path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(submission.payload) });
      let data; try { data = await response.json(); } catch { data = null; }
      if (!response.ok) { error(messageForError(data, response.status)); return; }
      if (!data?.user?.id) { error('We could not confirm your account session. Please try logging in.'); return; }
      el('auth-password').value = ''; el('auth-confirm-password').value = '';
      el('auth-status').textContent = 'Opening your practice workspace…';
      try { authChannel?.postMessage({ type: 'auth-changed' }); } catch { /* Other tabs will recheck when focused. */ }
      navigating = true;
      window.location.replace('/');
    } catch { error('We couldn’t connect. Check your connection and try again.'); }
    finally { if (!navigating) setPending(false); }
  });
  el('auth-show-password').addEventListener('click', () => { visible = !visible; paintPassword(); });
  form.addEventListener('input', () => error());
  for (const tab of document.querySelectorAll('[data-auth-mode]')) {
    tab.addEventListener('click', () => setMode(tab.dataset.authMode));
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault(); setMode(event.key === 'Home' ? 'login' : event.key === 'End' ? 'signup' : mode === 'login' ? 'signup' : 'login', true);
    });
  }
  window.addEventListener('pageshow', event => { if (event.persisted) { el('auth-password').value = ''; el('auth-confirm-password').value = ''; checkSession(); } });
  setMode(mode); checkSession();
})();
