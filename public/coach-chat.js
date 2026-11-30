/* AI coach chats: saved, back-and-forth conversations with an AI coach, like a
   ChatGPT or Claude chat. One component powers the Objection coach and the
   Offer & Script coach. Every message is escaped before display; only simple
   bullets, numbered items and **bold** are formatted afterwards. */
(function installCoachChats() {
  'use strict';
  const core = window.AcademyCore;
  if (!core) return;
  const h = core.escapeHTML;
  const list = (value) => (Array.isArray(value) ? value : []);
  const snapshot = () => window.AcademyLearning?.getSnapshot?.() || {};
  const library = () => snapshot().library || {};
  const marketDefault = () => snapshot().learning?.onboarding?.market || 'b2b';
  const canAuthor = () => window.AcademyLearning?.getAccess?.().canAuthor !== false;
  const KIND_LABELS = { sop: 'SOP', script: 'Script', call_plan: 'Call plan', offer: 'Offer', playbook: 'Playbook', other: 'Other' };

  /** Escape first, then add only paragraphs, "- " bullets, numbered items and **bold**. */
  function format(text) {
    const lines = h(text).split('\n');
    const out = []; let listType = null;
    const close = () => { if (listType) { out.push(`</${listType}>`); listType = null; } };
    const inline = (line) => line.replace(/\*\*([^*]{1,200})\*\*/g, '<strong>$1</strong>');
    let inRevision = false;
    for (const raw of lines) {
      const line = raw.trimEnd();
      if (/^=== Revised version ===$/.test(line.trim())) { close(); out.push('<div class="cc-revision"><p class="cc-revision-label">Revised version</p>'); inRevision = true; continue; }
      if (/^=== End ===$/.test(line.trim()) && inRevision) { close(); out.push('</div>'); inRevision = false; continue; }
      const heading = /^\s*#{2,4}\s+(.*)$/.exec(line);
      if (heading) { close(); out.push(`<h4 class="cc-h">${inline(heading[1])}</h4>`); continue; }
      const bullet = /^\s*[-•]\s+(.*)$/.exec(line), numbered = /^\s*\d{1,2}[.)]\s+(.*)$/.exec(line);
      if (bullet || numbered) {
        const type = bullet ? 'ul' : 'ol';
        if (listType !== type) { close(); out.push(`<${type}>`); listType = type; }
        out.push(`<li>${inline((bullet || numbered)[1])}</li>`);
      } else if (!line.trim()) { close(); }
      else { close(); out.push(`<p>${inline(line)}</p>`); }
    }
    close();
    if (inRevision) out.push('</div>');
    return out.join('');
  }
  /** The text between the revision markers, or null. */
  function revisedText(text) {
    const match = /^=== Revised version ===\s*\n([\s\S]*?)\n=== End ===\s*$/m.exec(String(text));
    return match ? match[1].trim() : null;
  }
  const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };

  function createCoach(config) {
    const { panel, topic, destination, prefix } = config;
    if (!panel) return null;
    const id = (name) => `${prefix}-${name}`;
    const model = { threads: [], thread: null, loaded: false, busy: false, error: '', draft: '', attach: { objectionId: '', offerId: '', documentId: '', market: '' }, confirmDelete: null, copied: null, saved: {}, pendingFirst: null, docs: [], docsOpen: false, docKind: 'sop', notice: '' };
    const currentMarket = () => model.thread?.market || model.attach.market || marketDefault();
    const retail = () => currentMarket() === 'retail';

    function aiReady() { if (core.getState().settings?.keyConfigured) return true; core.openSettings(); return false; }
    async function call(task) {
      model.busy = true; model.error = ''; model.notice = ''; render();
      try { await task(); } catch (error) { model.error = error?.message || 'Something went wrong. Try again.'; }
      finally { model.busy = false; render(); }
    }
    async function loadThreads() {
      try {
        const result = await core.api(`/api/academy/coach/threads?topic=${encodeURIComponent(topic)}`);
        model.threads = list(result.threads);
        if (config.documents) model.docs = list((await core.api('/api/academy/documents')).documents);
      } catch (error) { model.error = error.message; }
      model.loaded = true; render();
    }
    async function openThread(threadId) {
      await call(async () => { const result = await core.api(`/api/academy/coach/threads/${encodeURIComponent(threadId)}`); model.thread = result.thread; model.confirmDelete = null; });
      focusComposer();
    }
    async function send(text) {
      const message = String(text || '').trim();
      if (!message || model.busy) return;
      if (message.length > 4000) { model.error = 'Keep each message to 4,000 characters or fewer.'; render(); return; }
      if (!aiReady()) return;
      model.draft = '';
      const pending = { id: 'pending', role: 'user', text: message };
      const thread = model.thread;
      if (thread) thread.messages = [...thread.messages, pending]; else model.pendingFirst = pending;
      const attach = Object.fromEntries(Object.entries(model.attach).filter(([k, v]) => k !== 'market' && v));
      await call(async () => {
        const body = { message, requestId: core.requestId() };
        const result = thread
          ? await core.api(`/api/academy/coach/threads/${encodeURIComponent(thread.id)}/messages`, { method: 'POST', body })
          : await core.api('/api/academy/coach/threads', { method: 'POST', body: { ...body, topic, market: model.attach.market || marketDefault(), ...attach } });
        model.thread = result.thread; model.threads = list(result.threads).filter((t) => t.topic === topic); model.pendingFirst = null;
      });
      if (model.thread) model.thread.messages = model.thread.messages.filter((m) => m.id !== 'pending');
      if (model.error) { model.draft = message; model.pendingFirst = null; } else window.dispatchEvent(new Event('academy-usage-changed'));
      render(); focusComposer();
    }
    async function copy(messageId) {
      const message = model.thread?.messages.find((m) => m.id === messageId);
      if (!message) return;
      const text = revisedText(message.text) || message.text;
      try { await navigator.clipboard.writeText(text); model.copied = messageId; } catch { model.error = 'Copy did not work in this browser. Select the text and copy it instead.'; }
      render(); setTimeout(() => { if (model.copied === messageId) { model.copied = null; render(); } }, 2000);
    }
    async function saveApproach(messageId) {
      const objection = list(library().objections).find((o) => o.id === model.thread?.attachments?.objectionId);
      const message = model.thread?.messages.find((m) => m.id === messageId);
      if (!objection || !message) return;
      if (list(objection.responses).length >= 8) { model.error = 'That objection already has eight response approaches. Remove one in the Objection map first.'; render(); return; }
      await call(async () => {
        await core.api('/api/academy/objections', { method: 'POST', body: { id: objection.id, responses: [...list(objection.responses).map((r) => ({ label: r.label, text: r.text })), { label: 'From the coach chat', text: message.text.slice(0, 1500) }] } });
        model.saved[messageId] = 'Saved to the objection';
        await window.AcademyLearning?.load?.();
      });
    }
    async function saveDocument(messageId) {
      const message = model.thread?.messages.find((m) => m.id === messageId);
      if (!message) return;
      const text = revisedText(message.text) || message.text;
      const source = model.docs.find((d) => d.id === model.thread?.attachments?.documentId);
      const kind = source?.kind || 'other';
      const title = `${source ? source.title : model.thread.title} (improved ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })})`.slice(0, 120);
      await call(async () => {
        const result = await core.api('/api/academy/documents', { method: 'POST', body: { title, kind, text, ...(source ? { parentId: source.id } : {}) } });
        model.docs = list(result.documents); model.saved[messageId] = 'Saved to Your documents';
        model.notice = `Saved “${title}” to Your documents. Your original is unchanged.`;
      });
    }
    async function uploadDocument(form) {
      const title = form.querySelector(`#${id('doc-title')}`).value.trim();
      const kind = form.querySelector(`#${id('doc-kind')}`).value;
      const text = form.querySelector(`#${id('doc-text')}`).value;
      const file = form.querySelector(`#${id('doc-file')}`).files?.[0];
      if (!title) { model.error = 'Give the document a title.'; render(); return; }
      if (!file && text.trim().length < 20) { model.error = 'Choose a file or paste at least a few sentences.'; render(); return; }
      if (file && file.size > 3 * 1024 * 1024) { model.error = 'Upload a file of 3 MB or less, or paste the text instead.'; render(); return; }
      if (file && /\.pdf$/i.test(file.name) && !aiReady()) return;
      let payload = { title, kind };
      if (file) {
        const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1] || ''); reader.onerror = () => reject(new Error('That file could not be read.')); reader.readAsDataURL(file); });
        payload = { ...payload, file: { name: file.name, type: file.type, data } };
      } else payload.text = text;
      await call(async () => {
        const result = await core.api('/api/academy/documents', { method: 'POST', body: payload });
        model.docs = list(result.documents); model.docsOpen = false;
        model.attach.documentId = result.document.id;
        model.notice = `Added “${result.document.title}”${result.document.truncated ? ' (long document: the first 20,000 characters were kept)' : ''}. It’s attached to your next chat.`;
      });
    }
    function focusComposer() { requestAnimationFrame(() => document.getElementById(id('input'))?.focus()); }

    function attachmentChips(thread) {
      const lib = library(), a = thread?.attachments || {};
      const objection = list(lib.objections).find((o) => o.id === a.objectionId), offer = list(lib.offers).find((o) => o.id === a.offerId), doc = model.docs.find((d) => d.id === a.documentId);
      const chips = [doc && `Document: ${doc.title}`, objection && `Objection: ${objection.title}`, offer && `Offer: ${offer.title}`, `Track: ${retail() ? 'Retail' : currentMarket() === 'b2c' ? 'B2C sales' : 'B2B sales'}`].filter(Boolean);
      return `<div class="cc-chips">${chips.map((c) => `<span class="ws-badge">${h(c)}</span>`).join('')}</div>`;
    }
    function selectField(key, label, items, labelOf) {
      if (!items.length) return '';
      return `<div class="field"><label for="${id(key)}">${label}</label><select id="${id(key)}" data-attach="${key}"><option value="">None</option>${items.map((item) => `<option value="${h(item.id)}"${item.id === model.attach[key] ? ' selected' : ''}>${h(labelOf(item))}</option>`).join('')}</select></div>`;
    }
    function newChatSetup() {
      const starters = config.starters(retail(), Boolean(model.attach.documentId || model.attach.offerId));
      return `<div class="cc-welcome">
        <span class="cc-mark" aria-hidden="true">✦</span>
        <h3>${h(config.welcomeTitle)}</h3><p>${h(config.welcomeText(retail()))}</p>
        <div class="cc-suggest" role="group" aria-label="Ideas to start with">${starters.map((s) => `<button type="button" class="cc-suggest-card" data-cc="starter" data-text="${h(s)}">${h(s)}</button>`).join('')}</div>
      </div>`;
    }
    /** Context for a new chat lives in a "+" menu in the message box, shown as removable chips, instead of form dropdowns. */
    function contextChips() {
      const lib = library(), a = model.attach;
      const objection = list(lib.objections).find((o) => o.id === a.objectionId), offer = list(lib.offers).find((o) => o.id === a.offerId);
      const track = { b2b: 'B2B sales', b2c: 'B2C sales', retail: 'Retail & customer service' }[currentMarket()];
      return [
        `<button type="button" class="cc-ctx-chip" data-cc="menu" title="Change the practice type">${h(track)}</button>`,
        objection ? `<span class="cc-ctx-chip">Objection: ${h(objection.title)}<button type="button" data-cc="detach" data-key="objectionId" aria-label="Remove objection">×</button></span>` : '',
        offer ? `<span class="cc-ctx-chip">Offer: ${h(offer.title)}<button type="button" data-cc="detach" data-key="offerId" aria-label="Remove offer">×</button></span>` : '',
      ].join('');
    }
    function contextMenu() {
      if (!model.menuOpen) return '';
      const lib = library();
      const item = (key, value, label, on) => `<button type="button" role="menuitemradio" aria-checked="${on}" class="cc-menu-item" data-cc="attach" data-key="${key}" data-value="${h(value)}">${on ? '✓ ' : ''}${h(label)}</button>`;
      const objections = config.attachObjection ? list(lib.objections).slice(0, 12) : [], offers = list(lib.offers).slice(0, 12);
      return `<div class="cc-menu" role="menu" aria-label="Add context">
        <p class="cc-menu-label">Practice type</p>${[['b2b', 'B2B sales'], ['b2c', 'B2C sales'], ['retail', 'Retail & customer service']].map(([v, l]) => item('market', v, l, currentMarket() === v)).join('')}
        ${objections.length ? `<p class="cc-menu-label">Bring in a saved objection</p>${objections.map((o) => item('objectionId', o.id, o.title, model.attach.objectionId === o.id)).join('')}` : ''}
        ${offers.length ? `<p class="cc-menu-label">Bring in a saved offer</p>${offers.map((o) => item('offerId', o.id, o.title, model.attach.offerId === o.id)).join('')}` : ''}
      </div>`;
    }
    function replyActions(m) {
      const actions = [`<button type="button" class="text-button" data-cc="copy" data-id="${h(m.id)}">${model.copied === m.id ? 'Copied' : revisedText(m.text) ? 'Copy revised version' : 'Copy'}</button>`];
      if (config.attachObjection && model.thread?.attachments?.objectionId && canAuthor()) actions.push(`<button type="button" class="text-button" data-cc="save-approach" data-id="${h(m.id)}"${model.saved[m.id] ? ' disabled' : ''}>${model.saved[m.id] || 'Save as a response approach'}</button>`);
      if (config.documents) actions.push(`<button type="button" class="text-button" data-cc="save-document" data-id="${h(m.id)}"${model.saved[m.id] ? ' disabled' : ''}>${model.saved[m.id] || (revisedText(m.text) ? 'Save revised version to Your documents' : 'Save to Your documents')}</button>`);
      if (config.roleplay) actions.push(`<button type="button" class="text-button" data-cc="roleplay" data-id="${h(m.id)}">Practise in role-play</button>`);
      const used = Number.isFinite(m.seconds) ? `<span class="cc-used" title="Text is charged by the AI it actually uses: $0.08 of AI = 1 minute">Used ${m.seconds < 1 ? 'under 1' : m.seconds} sec${m.model ? ` · ${h(window.AcademyModelPicker?.nameOf(m.model) || m.model)}` : ''}</span>` : '';
      return `<div class="cc-msg-actions">${actions.join('')}${used}</div>`;
    }
    function messagesHTML(thread) {
      const messages = [...list(thread?.messages), ...(model.pendingFirst && !thread ? [model.pendingFirst] : [])];
      return messages.map((m) => m.role === 'user'
        ? `<div class="oc-msg oc-me"><span class="oc-who">You</span><p>${h(m.text)}</p></div>`
        : `<div class="oc-msg oc-coach cc-reply"><span class="oc-who"><span class="cc-avatar" aria-hidden="true">✦</span>${h(config.coachName || 'Coach')}${m.provider === 'openai' ? ' · OpenAI' : m.provider === 'gemini' ? ' · Gemini' : ''}</span><div class="cc-text">${format(m.text)}</div>${replyActions(m)}</div>`).join('');
    }
    function documentsPanel() {
      if (!config.documents) return '';
      const kinds = Object.entries({ sop: 'SOP', script: 'Script', call_plan: 'Call plan', offer: 'Offer', playbook: 'Playbook', other: 'Other' });
      const docs = model.docs.map((d) => `<li class="cc-doc"><button type="button" class="cc-thread-open" data-cc="use-doc" data-id="${h(d.id)}" title="Start a new chat with this document"><span>${h(d.title)}</span><small>${h((Object.fromEntries(kinds))[d.kind] || d.kind)} · ${Math.max(1, Math.round(d.characters / 6)).toLocaleString()} words${d.parentId ? ' · coach revision' : ''}</small></button>${model.confirmDelete === `doc:${d.id}` ? `<span class="cc-confirm"><button type="button" class="text-button danger" data-cc="doc-delete-yes" data-id="${h(d.id)}">Delete</button><button type="button" class="text-button" data-cc="delete-no">Keep</button></span>` : `<button type="button" class="cc-thread-delete" data-cc="doc-delete" data-id="${h(d.id)}" aria-label="Delete document: ${h(d.title)}">×</button>`}</li>`).join('');
      const form = model.docsOpen ? `<form class="cc-upload" data-cc-form="upload"><div class="field"><label for="${id('doc-title')}">Title</label><input id="${id('doc-title')}" maxlength="120" placeholder="e.g. Inbound call SOP"></div><div class="field"><label for="${id('doc-kind')}">What is it?</label><select id="${id('doc-kind')}">${kinds.map(([k, v]) => `<option value="${k}"${k === model.docKind ? ' selected' : ''}>${v}</option>`).join('')}</select></div><div class="field"><label for="${id('doc-file')}">Upload a file</label><input id="${id('doc-file')}" type="file" accept=".docx,.pdf,.txt,.md,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"><small class="cc-hint">Word, PDF or text, up to 3 MB. Google Docs: File → Download → Microsoft Word. PDFs are read by the AI and count toward today’s AI limit.</small></div><div class="field"><label for="${id('doc-text')}">…or paste the text</label><textarea id="${id('doc-text')}" rows="4" maxlength="20000"></textarea></div><p class="ws-privacy">Remove real customer names and anything confidential you don’t want stored. Only the text is kept, not the file.</p><div class="oc-actions"><button type="submit" class="button button-primary"${model.busy ? ' disabled' : ''}>Add document</button><button type="button" class="button button-secondary" data-cc="docs-cancel">Cancel</button></div></form>` : '';
      return `<div class="cc-docs"><div class="cc-docs-head"><strong>Your documents</strong><button type="button" class="text-button" data-cc="docs-add">+ Add</button></div>${form}${model.docs.length ? `<ul class="cc-threads cc-doc-list">${docs}</ul>` : model.docsOpen ? '' : '<p class="oc-empty">Upload your current SOPs, scripts, call plans or offer docs so the coach starts from what you already have.</p>'}</div>`;
    }
    function render() {
      const thread = model.thread;
      const threads = model.threads.map((t) => `<li class="cc-thread${thread?.id === t.id ? ' current' : ''}"><button type="button" class="cc-thread-open" data-cc="open" data-id="${h(t.id)}"><span>${h(t.title)}</span><small>${h(when(t.updatedAt))} · ${t.messageCount} messages</small></button>${model.confirmDelete === t.id ? `<span class="cc-confirm"><button type="button" class="text-button danger" data-cc="delete-yes" data-id="${h(t.id)}">Delete</button><button type="button" class="text-button" data-cc="delete-no">Keep</button></span>` : `<button type="button" class="cc-thread-delete" data-cc="delete" data-id="${h(t.id)}" aria-label="Delete conversation: ${h(t.title)}">×</button>`}</li>`).join('');
      panel.innerHTML = `<div class="cc-layout">
        <aside class="cc-sidebar" aria-label="Saved conversations and documents"><button type="button" class="button button-secondary cc-new" data-cc="new">+ New chat</button>${model.threads.length ? `<ul class="cc-threads">${threads}</ul>` : `<p class="oc-empty">${model.loaded ? 'Your saved conversations will appear here.' : 'Loading…'}</p>`}${documentsPanel()}</aside>
        <div class="cc-main">
          ${thread ? `<div class="cc-thread-head"><strong>${h(thread.title)}</strong>${attachmentChips(thread)}</div>` : ''}
          <div class="oc-log cc-log" role="log" aria-live="polite" aria-label="Conversation with the coach">${thread || model.pendingFirst ? messagesHTML(thread) : newChatSetup()}${model.busy ? '<p class="oc-typing">Working…</p>' : ''}</div>
          ${model.notice ? `<p class="cc-notice" role="status">${h(model.notice)}</p>` : ''}
          ${model.error ? `<p class="inline-error" role="alert">${h(model.error)}${/key|connect/i.test(model.error) ? ' <button type="button" class="text-button" data-cc="connect">Connect AI</button>' : ''}</p>` : ''}
          <form class="cc-composer cc-composer-pro" data-cc-form="send">${thread ? '' : `<div class="cc-ctx">${config.attachObjection || list(library().offers).length ? `<span class="cc-menu-wrap"><button type="button" class="cc-plus" data-cc="menu" aria-haspopup="menu" aria-expanded="${Boolean(model.menuOpen)}" aria-label="Add context">+</button>${contextMenu()}</span>` : ''}${contextChips()}</div>`}<label class="sr-only" for="${id('input')}">Message the coach</label><textarea id="${id('input')}" rows="2" maxlength="4000" placeholder="${h(thread ? config.followUpPlaceholder : config.placeholder)}"${model.busy ? ' disabled' : ''}>${h(model.draft)}</textarea><div class="cc-composer-row">${window.AcademyModelPicker?.chipHTML() || ''}<span class="cc-hint">Enter sends · Shift+Enter for a new line</span><button type="submit" class="button button-primary"${model.busy ? ' disabled' : ''}>Send</button></div></form>
          <p class="cc-disclaimer">${h(config.disclaimer)}</p>
        </div></div>`;
      const log = panel.querySelector('.cc-log');
      if (log) log.scrollTop = log.scrollHeight;
    }

    panel.addEventListener('click', (event) => {
      const button = event.target.closest('[data-cc]');
      if (!button) return;
      const action = button.dataset.cc, itemId = button.dataset.id;
      if (action === 'starter') { send(button.dataset.text); return; }
      if (action === 'menu') { model.menuOpen = !model.menuOpen; render(); return; }
      if (action === 'attach') { const key = button.dataset.key; model.attach[key] = key !== 'market' && model.attach[key] === button.dataset.value ? '' : button.dataset.value; if (key === 'market') model.menuOpen = false; render(); return; }
      if (action === 'detach') { model.attach[button.dataset.key] = ''; render(); return; }
      if (action === 'new') { model.thread = null; model.pendingFirst = null; model.error = ''; model.notice = ''; model.draft = ''; render(); focusComposer(); return; }
      if (action === 'open' && !model.busy) { openThread(itemId); return; }
      if (action === 'delete') { model.confirmDelete = itemId; render(); return; }
      if (action === 'doc-delete') { model.confirmDelete = `doc:${itemId}`; render(); return; }
      if (action === 'delete-no') { model.confirmDelete = null; render(); return; }
      if (action === 'delete-yes') { call(async () => { const result = await core.api(`/api/academy/coach/threads/${encodeURIComponent(itemId)}`, { method: 'DELETE' }); model.threads = list(result.threads).filter((t) => t.topic === topic); if (model.thread?.id === itemId) model.thread = null; model.confirmDelete = null; }); return; }
      if (action === 'doc-delete-yes') { call(async () => { const result = await core.api(`/api/academy/documents/${encodeURIComponent(itemId)}`, { method: 'DELETE' }); model.docs = list(result.documents); if (model.attach.documentId === itemId) model.attach.documentId = ''; model.confirmDelete = null; }); return; }
      if (action === 'docs-add') { model.docsOpen = true; render(); document.getElementById(id('doc-title'))?.focus(); return; }
      if (action === 'docs-cancel') { model.docsOpen = false; render(); return; }
      if (action === 'use-doc') { model.thread = null; model.pendingFirst = null; model.attach.documentId = itemId; model.notice = ''; render(); focusComposer(); return; }
      if (action === 'copy') { copy(itemId); return; }
      if (action === 'save-approach') { saveApproach(itemId); return; }
      if (action === 'save-document') { saveDocument(itemId); return; }
      if (action === 'connect') { core.openSettings(); return; }
      if (action === 'roleplay') config.onRoleplay?.(model.thread);
    });
    panel.addEventListener('change', (event) => {
      const key = event.target.dataset?.attach;
      if (key) { model.attach[key] = event.target.value; if (key === 'market' || key === 'documentId' || key === 'offerId') render(); }
    });
    panel.addEventListener('input', (event) => { if (event.target.id === id('input')) model.draft = event.target.value; });
    panel.addEventListener('submit', (event) => {
      event.preventDefault();
      if (event.target.matches('[data-cc-form="send"]')) send(document.getElementById(id('input'))?.value);
      if (event.target.matches('[data-cc-form="upload"]')) uploadDocument(event.target).catch((error) => { model.error = error.message; render(); });
    });
    panel.addEventListener('keydown', (event) => { if (event.target.id === id('input') && event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); event.target.form?.requestSubmit(); } });

    document.addEventListener('click', (event) => { if (model.menuOpen && !event.composedPath().includes(panel)) { model.menuOpen = false; render(); } });
    panel.addEventListener('keydown', (event) => { if (event.key === 'Escape' && model.menuOpen) { model.menuOpen = false; render(); panel.querySelector('.cc-plus')?.focus(); } });
    window.AcademyModelPicker?.onChange(() => { if (document.body.dataset.destination === destination) render(); });
    const sync = () => { if (document.body.dataset.destination === destination && !model.loaded) { render(); loadThreads(); } };
    new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['data-destination'] });
    sync();
    return { render };
  }

  // ---- Objection coach (Objections → AI coach) ----
  const objectionSection = document.getElementById('objection-chat');
  if (objectionSection) {
    const tabs = [...objectionSection.querySelectorAll('[data-oc-tab]')];
    const selectTab = (name) => {
      for (const tab of tabs) { const on = tab.dataset.ocTab === name; tab.setAttribute('aria-selected', String(on)); tab.tabIndex = on ? 0 : -1; document.getElementById(tab.getAttribute('aria-controls')).hidden = !on; }
      if (name === 'practice') window.AcademyObjectionChat?.render?.();
    };
    objectionSection.addEventListener('click', (event) => { const tab = event.target.closest('[data-oc-tab]'); if (tab) selectTab(tab.dataset.ocTab); });
    objectionSection.addEventListener('keydown', (event) => {
      const tab = event.target.closest('[data-oc-tab]');
      if (!tab || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      const next = tabs[(tabs.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      selectTab(next.dataset.ocTab); next.focus();
    });
    createCoach({
      panel: document.getElementById('oc-chat-panel'), topic: 'objections', destination: '/practice/objections/coach', prefix: 'cc',
      attachObjection: true, roleplay: true,
      coachName: 'Objection coach',
      welcomeTitle: 'Your objection coach',
      welcomeText: (retail) => `Think of it as a sales manager who’s always free: tell it what a ${retail ? 'customer' : 'buyer'} said, brainstorm better answers, map out the objections you keep hearing, or have it play a tough ${retail ? 'customer' : 'buyer'} while you practise. Use + to bring in a saved objection or offer.`,
      starters: (retail) => retail
        ? ['What pushback do cashiers hear most when offering a loyalty card?', 'A customer says their coupon expired yesterday and they’re upset. What do I say?', 'How do I suggest an add-on without sounding pushy?', 'Role-play an upset customer at the service desk with me.']
        : ['What objections will I most likely hear for my offer?', 'A prospect said “It’s too expensive.” How should I respond?', 'How do I answer “Just send me some information” without losing the call?', 'Role-play a skeptical buyer with me. I’ll go first.'],
      placeholder: 'Type an objection or a question for the coach…', followUpPlaceholder: 'Ask a follow-up, paste your wording, or type “role-play”…',
      disclaimer: 'AI suggestions are drafts. Check them against your real offer, prices and policies, and keep customer details fictional.',
      onRoleplay: (thread) => {
        const objection = list(library().objections).find((o) => o.id === thread?.attachments?.objectionId);
        selectTab('practice');
        window.AcademyObjectionChat?.roleplay?.(objection?.statement || thread?.messages.find((m) => m.role === 'user')?.text || '', thread?.market);
      },
    });
  }

  // Shared helpers for the Offers & scripts document workspace (public/doc-workspace.js).
  window.AcademyCoachKit = Object.freeze({ format, revisedText, when });
})();
