/* Objection coach chat: a saved, back-and-forth conversation with an AI coach on
   the Objection map, like a ChatGPT or Claude chat. Every message is escaped
   before display; only simple bullets and **bold** are formatted afterwards. */
(function installCoachChat() {
  'use strict';
  const core = window.AcademyCore;
  const section = document.getElementById('objection-chat');
  const panel = document.getElementById('oc-chat-panel');
  if (!core || !section || !panel) return;
  const h = core.escapeHTML;
  const STARTERS = {
    sales: ['What objections will I most likely hear for my offer?', 'A prospect said “It’s too expensive.” How should I respond?', 'How do I answer “Just send me some information” without losing the call?', 'Role-play a skeptical buyer with me. I’ll go first.'],
    retail: ['What pushback do cashiers hear most when offering a loyalty card?', 'A customer says their coupon expired yesterday and they’re upset. What do I say?', 'How do I suggest an add-on without sounding pushy?', 'Role-play an upset customer at the service desk with me.'],
  };
  const model = { threads: [], thread: null, loaded: false, busy: false, error: '', draft: '', attach: { objectionId: '', offerId: '', market: '' }, confirmDelete: null, copied: null, saved: {} };
  const snapshot = () => window.AcademyLearning?.getSnapshot?.() || {};
  const library = () => snapshot().library || {};
  const list = (value) => (Array.isArray(value) ? value : []);
  const marketDefault = () => snapshot().learning?.onboarding?.market || 'b2b';
  const currentMarket = () => model.thread?.market || model.attach.market || marketDefault();
  const retail = () => currentMarket() === 'retail';

  /** Escape first, then add only paragraphs, "- " bullets, numbered items and **bold**. */
  function format(text) {
    const lines = h(text).split('\n');
    const out = []; let listType = null;
    const close = () => { if (listType) { out.push(`</${listType}>`); listType = null; } };
    const inline = (line) => line.replace(/\*\*([^*]{1,200})\*\*/g, '<strong>$1</strong>');
    for (const raw of lines) {
      const line = raw.trimEnd();
      const bullet = /^\s*[-•]\s+(.*)$/.exec(line), numbered = /^\s*\d{1,2}[.)]\s+(.*)$/.exec(line);
      if (bullet || numbered) {
        const type = bullet ? 'ul' : 'ol';
        if (listType !== type) { close(); out.push(`<${type}>`); listType = type; }
        out.push(`<li>${inline((bullet || numbered)[1])}</li>`);
      } else if (!line.trim()) { close(); }
      else { close(); out.push(`<p>${inline(line)}</p>`); }
    }
    close();
    return out.join('');
  }
  const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };

  function aiReady() {
    if (core.getState().settings?.keyConfigured) return true;
    core.openSettings();
    return false;
  }
  async function call(task) {
    model.busy = true; model.error = ''; render();
    try { await task(); } catch (error) { model.error = error?.message || 'Something went wrong. Try again.'; }
    finally { model.busy = false; render(); }
  }
  async function loadThreads() {
    try { const result = await core.api('/api/academy/coach/threads'); model.threads = list(result.threads); } catch (error) { model.error = error.message; }
    model.loaded = true; render();
  }
  async function openThread(id) {
    await call(async () => { const result = await core.api(`/api/academy/coach/threads/${encodeURIComponent(id)}`); model.thread = result.thread; model.confirmDelete = null; });
    focusComposer();
  }
  async function send(text) {
    const message = String(text || '').trim();
    if (!message || model.busy) return;
    if (message.length > 2000) { model.error = 'Keep each message to 2,000 characters or fewer.'; render(); return; }
    if (!aiReady()) return;
    model.draft = '';
    const pending = { id: 'pending', role: 'user', text: message };
    const thread = model.thread;
    if (thread) thread.messages = [...thread.messages, pending];
    else model.pendingFirst = pending;
    await call(async () => {
      const body = { message, requestId: core.requestId() };
      const result = thread
        ? await core.api(`/api/academy/coach/threads/${encodeURIComponent(thread.id)}/messages`, { method: 'POST', body })
        : await core.api('/api/academy/coach/threads', { method: 'POST', body: { ...body, market: model.attach.market || marketDefault(), ...(model.attach.objectionId ? { objectionId: model.attach.objectionId } : {}), ...(model.attach.offerId ? { offerId: model.attach.offerId } : {}) } });
      model.thread = result.thread; model.threads = list(result.threads); model.pendingFirst = null;
    }).finally(() => {
      if (model.thread) model.thread.messages = model.thread.messages.filter((m) => m.id !== 'pending');
      if (model.error) { model.draft = message; model.pendingFirst = null; }
      render(); focusComposer();
    });
  }
  async function saveApproach(messageId) {
    const thread = model.thread, objectionId = thread?.attachments?.objectionId;
    const objection = list(library().objections).find((o) => o.id === objectionId);
    const message = thread?.messages.find((m) => m.id === messageId);
    if (!objection || !message) return;
    if (list(objection.responses).length >= 8) { model.error = 'That objection already has eight response approaches. Remove one in the Objection map first.'; render(); return; }
    await call(async () => {
      await core.api('/api/academy/objections', { method: 'POST', body: { id: objection.id, responses: [...list(objection.responses).map((r) => ({ label: r.label, text: r.text })), { label: 'From the coach chat', text: message.text.slice(0, 1500) }] } });
      model.saved[messageId] = true;
      await window.AcademyLearning?.load?.();
    });
  }
  async function copy(messageId, button) {
    const message = model.thread?.messages.find((m) => m.id === messageId);
    if (!message) return;
    try { await navigator.clipboard.writeText(message.text); model.copied = messageId; } catch { model.error = 'Copy did not work in this browser. Select the text and copy it instead.'; }
    render(); setTimeout(() => { if (model.copied === messageId) { model.copied = null; render(); } }, 2000);
  }
  function focusComposer() { requestAnimationFrame(() => document.getElementById('cc-input')?.focus()); }

  function attachmentChips(thread) {
    const lib = library(), a = thread?.attachments || {};
    const objection = list(lib.objections).find((o) => o.id === a.objectionId), offer = list(lib.offers).find((o) => o.id === a.offerId);
    const chips = [objection && `Objection: ${objection.title}`, offer && `Offer: ${offer.title}`, `Track: ${retail() ? 'Retail' : currentMarket() === 'b2c' ? 'B2C sales' : 'B2B sales'}`].filter(Boolean);
    return `<div class="cc-chips">${chips.map((c) => `<span class="ws-badge">${h(c)}</span>`).join('')}</div>`;
  }
  function newChatSetup() {
    const lib = library(), objections = list(lib.objections), offers = list(lib.offers);
    const option = (items, value, labelOf) => items.map((item) => `<option value="${h(item.id)}"${item.id === value ? ' selected' : ''}>${h(labelOf(item))}</option>`).join('');
    return `<div class="cc-welcome"><h3>Ask the coach anything about objections</h3><p>Paste what a ${retail() ? 'customer' : 'buyer'} said, ask what objections to expect, get better wording, or ask it to role-play. Conversations are saved here so you can come back to them.</p>
      <div class="cc-attach"><div class="field"><label for="cc-market">Practice type</label><select id="cc-market"><option value="b2b"${currentMarket() === 'b2b' ? ' selected' : ''}>Sales: business to business</option><option value="b2c"${currentMarket() === 'b2c' ? ' selected' : ''}>Sales: business to consumer</option><option value="retail"${currentMarket() === 'retail' ? ' selected' : ''}>Retail and customer service</option></select></div>
      ${objections.length ? `<div class="field"><label for="cc-objection">Bring in a saved objection (optional)</label><select id="cc-objection"><option value="">None</option>${option(objections, model.attach.objectionId, (o) => o.title)}</select></div>` : ''}
      ${offers.length ? `<div class="field"><label for="cc-offer">Bring in a saved offer (optional)</label><select id="cc-offer"><option value="">None</option>${option(offers, model.attach.offerId, (o) => o.title)}</select></div>` : ''}</div>
      <div class="cc-starters" role="group" aria-label="Conversation starters">${STARTERS[retail() ? 'retail' : 'sales'].map((s) => `<button type="button" class="oc-chip" data-cc="starter" data-text="${h(s)}">${h(s)}</button>`).join('')}</div></div>`;
  }
  function messagesHTML(thread) {
    const messages = [...list(thread?.messages), ...(model.pendingFirst && !thread ? [model.pendingFirst] : [])];
    const canSave = Boolean(thread?.attachments?.objectionId) && window.AcademyLearning?.getAccess?.().canAuthor !== false;
    return messages.map((m) => m.role === 'user'
      ? `<div class="oc-msg oc-me"><span class="oc-who">You</span><p>${h(m.text)}</p></div>`
      : `<div class="oc-msg oc-coach cc-reply"><span class="oc-who">Coach${m.provider === 'openai' ? ' · OpenAI' : m.provider === 'gemini' ? ' · Gemini' : ''}</span><div class="cc-text">${format(m.text)}</div><div class="cc-msg-actions"><button type="button" class="text-button" data-cc="copy" data-id="${h(m.id)}">${model.copied === m.id ? 'Copied' : 'Copy'}</button>${canSave ? `<button type="button" class="text-button" data-cc="save" data-id="${h(m.id)}"${model.saved[m.id] ? ' disabled' : ''}>${model.saved[m.id] ? 'Saved to the objection' : 'Save as a response approach'}</button>` : ''}<button type="button" class="text-button" data-cc="roleplay" data-id="${h(m.id)}">Practise in role-play</button></div></div>`).join('');
  }
  function render() {
    const thread = model.thread;
    const threads = model.threads.map((t) => `<li class="cc-thread${thread?.id === t.id ? ' current' : ''}"><button type="button" class="cc-thread-open" data-cc="open" data-id="${h(t.id)}"><span>${h(t.title)}</span><small>${h(when(t.updatedAt))} · ${t.messageCount} messages</small></button>${model.confirmDelete === t.id ? `<span class="cc-confirm"><button type="button" class="text-button danger" data-cc="delete-yes" data-id="${h(t.id)}">Delete</button><button type="button" class="text-button" data-cc="delete-no">Keep</button></span>` : `<button type="button" class="cc-thread-delete" data-cc="delete" data-id="${h(t.id)}" aria-label="Delete conversation: ${h(t.title)}">×</button>`}</li>`).join('');
    panel.innerHTML = `<div class="cc-layout">
      <aside class="cc-sidebar" aria-label="Saved conversations"><button type="button" class="button button-secondary cc-new" data-cc="new">+ New chat</button>${model.threads.length ? `<ul class="cc-threads">${threads}</ul>` : `<p class="oc-empty">${model.loaded ? 'Your saved conversations will appear here.' : 'Loading…'}</p>`}</aside>
      <div class="cc-main">
        ${thread ? `<div class="cc-thread-head"><strong>${h(thread.title)}</strong>${attachmentChips(thread)}</div>` : ''}
        <div class="oc-log cc-log" role="log" aria-live="polite" aria-label="Conversation with the objection coach">${thread || model.pendingFirst ? messagesHTML(thread) : newChatSetup()}${model.busy ? '<p class="oc-typing">The coach is thinking…</p>' : ''}</div>
        ${model.error ? `<p class="inline-error" role="alert">${h(model.error)}${/key|connect/i.test(model.error) ? ' <button type="button" class="text-button" data-cc="connect">Connect AI</button>' : ''}</p>` : ''}
        <form class="cc-composer" data-cc-form="send"><label class="sr-only" for="cc-input">Message the coach</label><textarea id="cc-input" rows="2" maxlength="2000" placeholder="${thread ? 'Ask a follow-up, paste your wording, or type “role-play”…' : 'Type an objection or a question for the coach…'}"${model.busy ? ' disabled' : ''}>${h(model.draft)}</textarea><div class="cc-composer-row"><span class="cc-hint">Enter sends · Shift+Enter for a new line · uses the site’s AI and counts toward today’s AI limit</span><button type="submit" class="button button-primary"${model.busy ? ' disabled' : ''}>Send</button></div></form>
        <p class="cc-disclaimer">AI suggestions are drafts. Check them against your real offer, prices and policies, and keep customer details fictional.</p>
      </div></div>`;
    const log = panel.querySelector('.cc-log');
    if (log) log.scrollTop = log.scrollHeight;
  }

  panel.addEventListener('click', (event) => {
    const button = event.target.closest('[data-cc]');
    if (!button) return;
    const action = button.dataset.cc, id = button.dataset.id;
    if (action === 'starter') { send(button.dataset.text); return; }
    if (action === 'new') { model.thread = null; model.pendingFirst = null; model.error = ''; model.draft = ''; render(); focusComposer(); return; }
    if (action === 'open' && !model.busy) { openThread(id); return; }
    if (action === 'delete') { model.confirmDelete = id; render(); return; }
    if (action === 'delete-no') { model.confirmDelete = null; render(); return; }
    if (action === 'delete-yes') {
      call(async () => { const result = await core.api(`/api/academy/coach/threads/${encodeURIComponent(id)}`, { method: 'DELETE' }); model.threads = list(result.threads); if (model.thread?.id === id) model.thread = null; model.confirmDelete = null; });
      return;
    }
    if (action === 'copy') { copy(id, button); return; }
    if (action === 'save') { saveApproach(id); return; }
    if (action === 'connect') { core.openSettings(); return; }
    if (action === 'roleplay') {
      const thread = model.thread;
      const objection = list(library().objections).find((o) => o.id === thread?.attachments?.objectionId);
      const firstUser = thread?.messages.find((m) => m.role === 'user')?.text || '';
      selectTab('practice');
      window.AcademyObjectionChat?.roleplay?.(objection?.statement || firstUser, thread?.market);
    }
  });
  panel.addEventListener('change', (event) => {
    if (event.target.id === 'cc-market') { model.attach.market = event.target.value; render(); }
    if (event.target.id === 'cc-objection') model.attach.objectionId = event.target.value;
    if (event.target.id === 'cc-offer') model.attach.offerId = event.target.value;
  });
  panel.addEventListener('input', (event) => { if (event.target.id === 'cc-input') model.draft = event.target.value; });
  panel.addEventListener('submit', (event) => { if (!event.target.matches('[data-cc-form="send"]')) return; event.preventDefault(); send(document.getElementById('cc-input')?.value); });
  panel.addEventListener('keydown', (event) => { if (event.target.id === 'cc-input' && event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); event.target.form?.requestSubmit(); } });

  // Tabs: "Chat with the coach" and "Role-play and quick breakdown".
  const tabs = [...section.querySelectorAll('[data-oc-tab]')];
  function selectTab(name) {
    for (const tab of tabs) {
      const on = tab.dataset.ocTab === name;
      tab.setAttribute('aria-selected', String(on)); tab.tabIndex = on ? 0 : -1;
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !on;
    }
    if (name === 'practice') window.AcademyObjectionChat?.render?.();
  }
  section.addEventListener('click', (event) => { const tab = event.target.closest('[data-oc-tab]'); if (tab) selectTab(tab.dataset.ocTab); });
  section.addEventListener('keydown', (event) => {
    const tab = event.target.closest('[data-oc-tab]');
    if (!tab || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const next = tabs[(tabs.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    selectTab(next.dataset.ocTab); next.focus();
  });

  const sync = () => { if (document.body.dataset.destination === '/practice/objections/coach' && !model.loaded) { render(); loadThreads(); } };
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['data-destination'] });
  sync();
})();
