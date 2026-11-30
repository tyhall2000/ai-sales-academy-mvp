/* AI model picker for the coaches. Shows every model in the catalog with a plain
   usage label ("uses less", "standard", "uses about 3× more") and typical seconds
   per reply; models whose provider isn't set up yet are shown but disabled.
   Switching to a model that uses noticeably more asks for confirmation first. */
(function installModelPicker() {
  'use strict';
  const core = window.AcademyCore;
  if (!core) return;
  const h = core.escapeHTML;
  const state = { data: null, loading: null, open: false, anchor: null, confirm: null, error: '' };
  const listeners = new Set();
  const PROVIDERS = { gemini: 'Google Gemini', openai: 'OpenAI' };
  const pop = document.createElement('div');
  pop.className = 'mp-pop'; pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Choose an AI model');
  document.body.append(pop);

  const engine = (id) => state.data?.engines.find((e) => e.id === id) || null;
  const current = () => engine(state.data?.current);
  const secs = (n) => (n == null ? '' : n < 60 ? `${n} sec` : `${Math.floor(n / 60)} min ${n % 60 ? `${n % 60} sec` : ''}`.trim());
  async function load(force = false) {
    if (state.data && !force) return state.data;
    state.loading ||= core.api('/api/academy/engines').then((data) => { state.data = data; return data; }).finally(() => { state.loading = null; });
    return state.loading;
  }
  const notify = () => listeners.forEach((fn) => { try { fn(); } catch { /* a closed view */ } });

  /** The chip a coach shows next to its message box. */
  function chipHTML() {
    const e = current();
    if (!e) { load().then(notify).catch(() => {}); return '<button type="button" class="mp-chip" data-mp-open disabled>AI model…</button>'; }
    return `<button type="button" class="mp-chip" data-mp-open aria-haspopup="dialog" title="Choose the AI model. Bigger models use your minutes faster.">${h(e.name)} · ${h(e.label || 'standard')} <span aria-hidden="true">▾</span></button>`;
  }
  /** "Each full review or rewrite uses about … on …" for big jobs. */
  function estimateText() {
    const e = current();
    return e ? `On ${e.name}, a full review or rewrite uses about ${secs(e.fullRewriteSeconds)} of your minutes (at most ${secs(e.maxReplySeconds)}).` : '';
  }
  const nameOf = (id) => engine(id)?.name || id || '';

  function render() {
    if (!state.open || !state.data) { pop.hidden = true; return; }
    const cur = current();
    const groups = Object.entries(PROVIDERS).map(([provider, title]) => {
      const items = state.data.engines.filter((e) => e.provider === provider);
      const ready = items.some((e) => e.available);
      return `<div class="mp-group"><p class="mp-group-title">${h(title)}${ready ? '' : ' · <span>not set up on this site yet</span>'}</p>${items.map((e) => `<button type="button" class="mp-item${e.id === cur?.id ? ' current' : ''}" data-mp-pick="${h(e.id)}"${e.available ? '' : ' disabled'} aria-pressed="${e.id === cur?.id}">
        <span class="mp-name">${h(e.name)}${e.id === state.data.defaultEngine ? ' <small>default</small>' : ''}</span><span class="mp-label mp-${(e.label || 'standard').startsWith('uses about') ? 'more' : (e.label || 'standard').replace(/\s+/g, '-')}">${h(e.label || '')}</span>
        <span class="mp-note">${h(e.note)} · about ${h(secs(e.typicalReplySeconds))} per reply</span></button>`).join('')}</div>`;
    }).join('');
    const confirm = state.confirm ? (() => { const next = engine(state.confirm); const ratio = cur && cur.typicalReplySeconds ? Math.round((next.typicalReplySeconds / cur.typicalReplySeconds) * 10) / 10 : null;
      return `<div class="mp-confirm" role="alertdialog" aria-label="Confirm model change"><p><strong>${h(next.name)} uses ${ratio ? `about ${ratio}× as many` : 'more'} of your minutes per reply</strong> as ${h(cur?.name || 'your current model')}: about ${h(secs(next.typicalReplySeconds))} for a typical reply and ${h(secs(next.fullRewriteSeconds))} for a full rewrite.</p><div class="oc-actions"><button type="button" class="button button-primary" data-mp-confirm="${h(next.id)}">Switch</button><button type="button" class="button button-secondary" data-mp-cancel>Cancel</button></div></div>`; })() : '';
    pop.innerHTML = `<div class="mp-head"><strong>AI model</strong><button type="button" class="mp-close" data-mp-close aria-label="Close">×</button></div>
      <p class="mp-intro">Bigger models write more thoroughly but use your minutes faster. Text is charged by the AI it actually uses: $0.08 of AI = 1 minute. Voice calls always count one for one.</p>
      ${confirm}${groups}${state.error ? `<p class="inline-error" role="alert">${h(state.error)}</p>` : ''}
      <button type="button" class="text-button mp-reset" data-mp-pick="">Use the site default</button>`;
    pop.hidden = false;
    const rect = state.anchor?.getBoundingClientRect();
    if (rect) {
      const width = Math.min(380, window.innerWidth - 24);
      pop.style.width = `${width}px`;
      pop.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))}px`;
      const below = rect.bottom + 8, height = Math.min(pop.scrollHeight, 520);
      pop.style.top = `${below + height < window.innerHeight ? below : Math.max(12, rect.top - height - 8)}px`;
    }
  }
  async function choose(id) {
    state.error = '';
    try { state.data = await core.api('/api/academy/engines', { method: 'PUT', body: { engineId: id || null } }); state.confirm = null; state.open = false; render(); notify(); }
    catch (error) { state.error = error.message; render(); }
  }
  document.addEventListener('click', async (event) => {
    const open = event.target.closest('[data-mp-open]');
    if (open) { event.preventDefault(); state.anchor = open; state.open = !state.open || state.anchor !== open; state.confirm = null; await load().catch((error) => { state.error = error.message; }); render(); pop.querySelector('.mp-item.current, .mp-item:not([disabled])')?.focus(); return; }
    if (!event.composedPath().includes(pop)) { if (state.open) { state.open = false; render(); } return; }
    const pick = event.target.closest('[data-mp-pick]');
    if (pick) {
      const id = pick.dataset.mpPick, next = engine(id), cur = current();
      // Ask first when the new model uses noticeably more (more than 1.5× the current one per reply).
      if (next && cur && next.typicalReplySeconds > cur.typicalReplySeconds * 1.5) { state.confirm = id; render(); pop.querySelector('[data-mp-confirm]')?.focus(); return; }
      choose(id); return;
    }
    if (event.target.closest('[data-mp-confirm]')) { choose(event.target.closest('[data-mp-confirm]').dataset.mpConfirm); return; }
    if (event.target.closest('[data-mp-cancel]')) { state.confirm = null; render(); return; }
    if (event.target.closest('[data-mp-close]')) { state.open = false; render(); state.anchor?.focus(); }
  });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && state.open) { state.open = false; render(); state.anchor?.focus(); } });
  window.addEventListener('resize', () => { if (state.open) render(); });
  window.AcademyModelPicker = Object.freeze({ chipHTML, estimateText, nameOf, load, onChange: (fn) => listeners.add(fn), secs });
})();
