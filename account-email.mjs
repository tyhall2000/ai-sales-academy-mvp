import { authConfiguration } from './auth-configuration.mjs';

export class AccountEmailError extends Error {
  constructor(code = 'EMAIL_UNAVAILABLE', message = 'Account email delivery is temporarily unavailable. Please try again later.') { super(message); this.name = 'AccountEmailError'; this.status = 503; this.code = code; }
}
const escapeHTML = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

/** Transactional account messages only; no marketing mail or raw tokens in logs. */
export function createAccountEmailDelivery({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const enabled = authConfiguration(env).email.enabled;
  async function send({ kind, to, name = '', url } = {}) {
    if (!enabled) throw new AccountEmailError('EMAIL_SETUP_REQUIRED', 'Account emails will be enabled after the owner connects a verified sender.');
    if (!['verification', 'password-reset'].includes(kind) || typeof to !== 'string' || to.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new AccountEmailError();
    let link;
    try { link = new URL(url); } catch { throw new AccountEmailError(); }
    const approved = [env.APP_ORIGIN, env.BETTER_AUTH_URL, env.VERCEL_PROJECT_PRODUCTION_URL, env.VERCEL_URL, env.VERCEL_BRANCH_URL].filter(Boolean).map(value => new URL(value.includes('://') ? value : `https://${value}`).origin);
    if (link.protocol !== 'https:' || !approved.includes(link.origin) || (kind === 'verification' ? link.pathname !== '/api/auth/verify-email' : !link.pathname.startsWith('/api/auth/reset-password/'))) throw new AccountEmailError();
    const verify = kind === 'verification';
    const title = verify ? 'Verify your AI Sales Academy email' : 'Reset your AI Sales Academy password';
    const action = verify ? 'Verify email address' : 'Reset password';
    const explanation = verify ? 'Confirm your email address to open your practice workspace.' : 'You requested a password reset. This link expires in 30 minutes and can be used once. If you did not request it, you can ignore this message.';
    const salutation = name ? `Hi ${String(name).slice(0,100)},` : 'Hello,';
    const body = { from: env.EMAIL_FROM, to: [to], subject: title,
      text: `${salutation}\n\n${explanation}\n\n${action}: ${link.href}\n\nAI Sales Academy`,
      html: `<div style="background:#090e14;padding:32px;font-family:Arial,sans-serif;color:#edf7fb"><p style="color:#54dce7;letter-spacing:2px;font-size:12px">AI SALES ACADEMY</p><h1 style="font-size:26px">${escapeHTML(title)}</h1><p>${escapeHTML(salutation)}</p><p style="line-height:1.7;color:#bad0dc">${escapeHTML(explanation)}</p><p style="margin:30px 0"><a href="${escapeHTML(link.href)}" style="display:inline-block;background:#54dce7;color:#09151f;text-decoration:none;padding:14px 22px;border-radius:5px">${action}</a></p><p style="color:#8ca9b9;font-size:12px">Only use this link if you requested this account action.</p></div>` };
    try {
      const response = await fetchImpl('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new AccountEmailError();
      const result = await response.json();
      if (typeof result?.id !== 'string') throw new AccountEmailError();
      return { queued: true };
    } catch { throw new AccountEmailError(); }
  }
  return { enabled, send };
}
