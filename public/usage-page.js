/* Review → AI usage, plus a small "used this month" meter in the top bar.
   Shows minutes used (voice one for one; text and coaching by the AI they
   actually used, converted at $0.08 = 1 minute), with a breakdown by feature and
   by model, recent activity, and 50/80/100% alerts once a plan sets an allowance. */
(function installUsagePage() {
  'use strict';
  const core = window.AcademyCore;
  const content = document.getElementById('usage-content');
  if (!core || !content) return;
  const h = core.escapeHTML;
  let summary = null, loading = null;
  const fmt = (seconds) => { const s = Math.max(0, Math.round(seconds || 0)); const m = Math.floor(s / 60), r = s % 60; return m ? `${m} min${r ? ` ${r} sec` : ''}` : `${r} sec`; };
  const fine = (seconds) => (seconds == null ? 'no price' : seconds < 1 ? 'under 1 sec' : fmt(seconds));
  async function refresh() {
    loading ||= core.api('/api/academy/usage').then((data) => { summary = data.usage; paintPill(); if (!document.getElementById('usage-view')?.hidden) paint(); }).catch(() => {}).finally(() => { loading = null; });
    return loading;
  }

  // ---- top-bar meter ----
  const tools = document.querySelector('.topbar-tools');
  const pill = document.createElement('a');
  pill.className = 'usage-pill'; pill.href = '#/review/usage'; pill.dataset.route = '/review/usage';
  pill.title = 'AI minutes used this month';
  if (tools) tools.prepend(pill);
  function paintPill() {
    if (!summary) { pill.hidden = true; return; }
    pill.hidden = false;
    const allowance = summary.allowanceSeconds;
    pill.textContent = allowance ? `${fmt(summary.remainingSeconds)} left` : `${fmt(summary.usedSeconds)} used`;
    pill.dataset.alert = summary.alert || '';
  }

  function bar(part, whole) { const pct = whole ? Math.min(100, Math.round((part / whole) * 100)) : 0; return `<div class="usage-bar" role="img" aria-label="${pct}%"><span style="width:${pct}%"></span></div>`; }
  function paint() {
    const u = summary;
    if (!u) { content.innerHTML = '<p class="empty-hint">Loading your usage…</p>'; return; }
    const month = new Date(`${u.period}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const alert = u.alert ? `<div class="usage-alert usage-alert-${u.alert}" role="status">${u.alert >= 100 ? 'You’ve used all of this month’s minutes.' : `You’ve used ${u.alert}% of this month’s minutes.`} Smaller models use fewer minutes per reply.</div>` : '';
    const total = Math.max(1, u.usedSeconds);
    content.innerHTML = `${alert}
      <div class="usage-grid">
        <section class="panel usage-total"><p class="eyebrow">${h(month)}</p><p class="usage-big">${h(fmt(u.usedSeconds))}</p><p class="usage-sub">${u.allowanceSeconds ? `of ${h(fmt(u.allowanceSeconds))} · ${h(fmt(u.remainingSeconds))} left` : 'used so far this month'}</p>${u.allowanceSeconds ? bar(u.usedSeconds, u.allowanceSeconds) : ''}
          <dl class="usage-split"><div><dt>Voice calls</dt><dd>${h(fmt(u.voiceSeconds))}</dd></div><div><dt>Text, coaching and AI tools</dt><dd>${h(fmt(u.textSeconds))}</dd></div></dl></section>
        <section class="panel"><h2>By feature</h2>${u.byFeature.length ? `<ul class="usage-list">${u.byFeature.map((f) => `<li><span>${h(f.label)}</span><strong>${h(fine(f.seconds))}</strong>${bar(f.seconds, total)}</li>`).join('')}</ul>` : '<p class="empty-hint">Nothing used yet this month.</p>'}</section>
        <section class="panel"><h2>By AI model</h2>${u.byEngine.length ? `<ul class="usage-list">${u.byEngine.map((e) => `<li><span>${h(e.name)} <small>${e.calls} ${e.calls === 1 ? 'request' : 'requests'}</small></span><strong>${h(fine(e.seconds))}</strong>${bar(e.seconds, total)}</li>`).join('')}</ul>` : '<p class="empty-hint">No AI used yet this month.</p>'}
          <p class="cc-hint">Change the model for the AI coaches with the model button next to their message box.</p></section>
      </div>
      <section class="panel usage-recent"><h2>Recent activity</h2>${u.recent.length ? `<ul class="usage-activity">${u.recent.map((r) => `<li><span>${h(new Date(r.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</span><span>${h(r.featureLabel)}${r.engineName ? ` · ${h(r.engineName)}` : ''}</span><strong>${h(fine(r.seconds))}</strong></li>`).join('')}</ul>` : '<p class="empty-hint">Your AI activity will appear here.</p>'}</section>
      <section class="panel usage-how"><h2>How minutes are counted</h2><ul>
        <li><strong>Voice calls</strong> count one for one: a 10-minute call uses 10 minutes.</li>
        <li><strong>Text practice, AI coaches and AI tools</strong> are charged by the AI they actually use. Each model has a price per word-piece (token); every <strong>$0.08 of AI use counts as 1 minute</strong>. Bigger models use minutes faster, and the model picker shows how much.</li>
        <li>Exact amounts are kept and only the month’s total is rounded, so lots of small replies are never rounded up one by one.</li>
        <li>Answers that fail or can’t be shown aren’t charged.</li>
      </ul>${u.unpricedCalls ? `<p class="cc-hint">${u.unpricedCalls} request${u.unpricedCalls === 1 ? '' : 's'} used a model without a listed price and ${u.unpricedCalls === 1 ? 'was' : 'were'} not counted.</p>` : ''}<p class="cc-hint">Plans and allowances aren’t live yet, so this shows usage only.</p></section>`;
  }
  window.addEventListener('academy-usage-changed', () => refresh());
  window.AcademyUsage = Object.freeze({ render: () => { paint(); refresh(); }, refresh });
  if (core.getState().booted) refresh(); else setTimeout(refresh, 1500);
})();
