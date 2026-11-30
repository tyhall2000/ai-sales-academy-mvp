/* Offers & scripts → AI coach: a document workspace. The coach chat sits beside
   the user's working draft (an SOP, script, call plan or offer). Uploading a
   document starts a full review straight away; asking for a rewrite replaces the
   draft (with every earlier version restorable); the user can edit the draft
   directly, act on a selection, and export or save it. All AI and user text is
   escaped before display. */
(function installDocWorkspace() {
  'use strict';
  const core = window.AcademyCore, kit = window.AcademyCoachKit;
  const panel = document.getElementById('wc-chat-panel');
  if (!core || !kit || !panel) return;
  const h = core.escapeHTML;
  const list = (value) => (Array.isArray(value) ? value : []);
  const snapshot = () => window.AcademyLearning?.getSnapshot?.() || {};
  const KINDS = { sop: 'SOP', script: 'Sales script', call_plan: 'Call plan', offer: 'Offer', playbook: 'Playbook', other: 'Document' };
  const START = [
    { kind: 'sop', title: 'Write an SOP', text: 'A step-by-step process your team can follow', prompt: 'Help me create a complete, ready-to-use SOP. Ask me at most two quick questions about the process, then draft the full SOP with owners, steps, decision points and a quality checklist.' },
    { kind: 'script', title: 'Write a sales script', text: 'An opening, questions, objections and a close', prompt: 'Help me write a complete sales script. Ask me at most two quick questions about what I sell and who I call, then draft the full script with an opening, discovery questions, objection handling and a clear next step.' },
    { kind: 'call_plan', title: 'Build a call plan', text: 'Prepare for a specific meeting', prompt: 'Help me build a complete call plan for an upcoming meeting. Ask me at most two quick questions, then draft the full plan: objective, hypotheses, agenda, questions, likely objections, next step and after-call notes.' },
    { kind: 'offer', title: 'Sharpen an offer', text: 'Who it’s for, the outcome, proof and price', prompt: 'Help me build a strong, specific offer. Ask me at most two quick questions about what I sell and who it’s for, then draft the full offer: ideal customer, problem, outcome, what’s included, proof, pricing and risk, and the call to action.' },
  ];
  const ACTIONS = {
    common: [
      { label: 'Full review & scorecard', prompt: 'Give me a full review of the current draft: overall verdict, a 1–5 scorecard for each dimension with evidence, what’s working, the top fixes in priority order with exact rewritten wording, and what’s missing.' },
      { label: 'Apply the top fixes', prompt: 'Rewrite the whole draft applying your top fixes. Return the complete improved document between the markers, then list what you changed and why.' },
      { label: 'Make it shorter & clearer', prompt: 'Rewrite the whole draft so it is shorter, clearer and easier to use, without losing anything important. Return the complete document between the markers.' },
      { label: 'Fix the tone', prompt: 'Rewrite the whole draft so it sounds confident, warm and natural, never pushy or salesy. Return the complete document between the markers.' },
    ],
    sop: [{ label: 'Add owners & decision points', prompt: 'Improve the draft so every step has a clear owner, timing and decision points for exceptions. Return the complete SOP between the markers.' }, { label: 'Add a quality checklist', prompt: 'Add a practical quality checklist and handoff/record-keeping steps to the SOP. Return the complete SOP between the markers.' }],
    script: [{ label: 'Add objection handling', prompt: 'Add strong handling for the four most likely objections to this script, with natural wording for each. Return the complete script between the markers.' }, { label: 'Make it sound natural out loud', prompt: 'Rewrite the script so it sounds natural when spoken, with short sentences and room for the other person to talk. Return the complete script between the markers.' }],
    call_plan: [{ label: 'Strengthen the questions', prompt: 'Strengthen the discovery questions and add follow-ups for the likely answers. Return the complete call plan between the markers.' }, { label: 'Plan the next step', prompt: 'Add a clear next-step plan with two fallback options and what to send after the call. Return the complete call plan between the markers.' }],
    offer: [{ label: 'Sharpen the ideal customer & value', prompt: 'Sharpen who this offer is for and the specific outcome they get, in plain language. Return the complete offer between the markers.' }, { label: 'Strengthen proof & risk reversal', prompt: 'Strengthen the proof and risk-reversal sections using only facts I gave you, with [check] placeholders where I need to supply evidence. Return the complete offer between the markers.' }],
    playbook: [], other: [],
  };
  // One workspace per tool: the SOP builder, Script improver and Call preparation each show only their own work.
  let currentKind = 'sop';
  const NOUN = { sop: 'SOP', script: 'script', call_plan: 'call plan' };
  const EXAMPLES = {
    sop: ['Handling a new inbound lead from first call to booked meeting', 'Following up after a sales call that went quiet', 'Processing a return outside the normal policy window'],
    script: ['A cold call to a busy small-business owner', 'Offering our loyalty programme at the checkout', 'Re-engaging a customer who went quiet after a quote'],
    call_plan: ['A first discovery meeting with an operations manager', 'A renewal conversation with a customer who is shopping around', 'A follow-up call after sending a proposal'],
  };
  const model = { threads: [], thread: null, docs: [], loaded: false, busy: false, error: '', notice: '', input: '', market: '', kind: 'other', showVersions: false, uploadOpen: false, selection: '', saveState: '', dropping: false, sidebarOpen: false };
  let saveTimer = null;
  const market = () => model.thread?.market || model.market || snapshot().learning?.onboarding?.market || 'b2b';
  const draft = () => model.thread?.draft || null;

  function aiReady() { if (core.getState().settings?.keyConfigured) return true; core.openSettings(); return false; }
  async function run(task) {
    model.busy = true; model.error = ''; render();
    try { await task(); } catch (error) { model.error = error?.message || 'Something went wrong. Try again.'; }
    finally { model.busy = false; render(); }
  }
  async function load() {
    try {
      const [threads, docs] = await Promise.all([core.api('/api/academy/coach/threads?topic=work'), core.api('/api/academy/documents')]);
      model.allThreads = list(threads.threads); model.allDocs = list(docs.documents); applyKindFilter();
    } catch (error) { model.error = error.message; }
    model.loaded = true; render();
  }
  function applyKindFilter() {
    model.threads = list(model.allThreads).filter((t) => (t.kind || 'other') === currentKind);
    model.docs = list(model.allDocs).filter((d) => d.kind === currentKind);
  }
  async function flushDraft() {
    if (!saveTimer) return;
    clearTimeout(saveTimer); saveTimer = null;
    await saveDraftNow();
  }
  async function saveDraftNow() {
    const box = document.getElementById('wc-draft'), title = document.getElementById('wc-draft-title');
    if (!model.thread || !box) return;
    model.saveState = 'Saving…'; paintSaveState();
    try {
      const result = await core.api(`/api/academy/coach/threads/${encodeURIComponent(model.thread.id)}/draft`, { method: 'PUT', body: { text: box.value, title: title?.value || draft()?.title } });
      model.thread = { ...model.thread, draft: result.thread.draft }; model.saveState = 'Saved';
    } catch (error) { model.saveState = ''; model.error = error.message; render(); }
    paintSaveState();
  }
  function paintSaveState() { const el = document.getElementById('wc-save-state'); if (el) el.textContent = model.saveState; }

  async function send(message, extra = {}) {
    const text = String(message || '').trim();
    if (!text || model.busy) return;
    if (text.length > 4000) { model.error = 'Keep each message to 4,000 characters or fewer.'; render(); return; }
    if (!aiReady()) return;
    await flushDraft();
    model.input = ''; model.notice = '';
    const before = draft()?.text;
    const pending = { id: 'pending', role: 'user', text };
    if (model.thread) model.thread.messages = [...model.thread.messages, pending]; else model.pending = pending;
    await run(async () => {
      const body = { message: text, requestId: core.requestId() };
      const result = model.thread
        ? await core.api(`/api/academy/coach/threads/${encodeURIComponent(model.thread.id)}/messages`, { method: 'POST', body })
        : await core.api('/api/academy/coach/threads', { method: 'POST', body: { ...body, topic: 'work', market: market(), kind: extra.kind || currentKind, ...(extra.documentId ? { documentId: extra.documentId } : {}) } });
      model.thread = result.thread; model.allThreads = list(result.threads).filter((t) => t.topic === 'work'); applyKindFilter(); model.pending = null;
      if (draft()?.text && draft().text !== before && draft().source === 'ai') model.notice = 'The coach updated your draft. Earlier versions are in Version history.';
    });
    if (model.thread) model.thread.messages = model.thread.messages.filter((m) => m.id !== 'pending');
    if (model.error) { model.input = text; model.pending = null; } else window.dispatchEvent(new Event('academy-usage-changed'));
    render(); document.getElementById('wc-input')?.focus();
  }
  async function openThread(threadId) {
    await flushDraft();
    await run(async () => { model.thread = (await core.api(`/api/academy/coach/threads/${encodeURIComponent(threadId)}`)).thread; model.showVersions = false; model.sidebarOpen = false; model.notice = ''; });
  }
  async function restore(versionId) {
    await flushDraft();
    await run(async () => { model.thread = (await core.api(`/api/academy/coach/threads/${encodeURIComponent(model.thread.id)}/draft/restore`, { method: 'POST', body: { versionId } })).thread; model.notice = 'Restored an earlier version. The version you replaced is in Version history.'; });
  }
  async function readFile(file) {
    if (file.size > 3 * 1024 * 1024) throw new Error('Upload a file of 3 MB or less, or paste the text into a new chat.');
    return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1] || ''); reader.onerror = () => reject(new Error('That file could not be read.')); reader.readAsDataURL(file); });
  }
  const guessKind = (name) => /sop|procedure|process/i.test(name) ? 'sop' : /script/i.test(name) ? 'script' : /call.?plan|prep|agenda/i.test(name) ? 'call_plan' : /offer|pricing|proposal|one.?pager/i.test(name) ? 'offer' : /playbook/i.test(name) ? 'playbook' : 'other';
  /** Upload a file (or pasted text) and immediately start a full baseline review of it. */
  async function uploadAndReview({ file, text, title, kind }) {
    if (!aiReady()) return;
    await run(async () => {
      const name = title || (file ? file.name.replace(/\.[^.]+$/, '') : 'My document');
      const docKind = kind || currentKind;
      const body = file ? { title: name.slice(0, 120), kind: docKind, file: { name: file.name, type: file.type, data: await readFile(file) } } : { title: name.slice(0, 120), kind: docKind, text };
      const result = await core.api('/api/academy/documents', { method: 'POST', body });
      model.allDocs = list(result.documents); applyKindFilter(); model.uploadOpen = false;
      model.thread = null;
      if (result.document.truncated) model.notice = 'This is a long document, so the first 20,000 characters were kept.';
    });
    const doc = model.docs[0];
    if (!model.error && doc) await send(`Review my ${KINDS[doc.kind] || 'document'} “${doc.title}” in full: overall verdict, a 1–5 scorecard with evidence, what’s working, the top fixes in priority order with rewritten wording, and what’s missing.`, { documentId: doc.id, kind: doc.kind });
  }
  function download(format) {
    const d = draft(); if (!d?.text?.trim()) { model.error = 'The draft is still empty.'; render(); return; }
    if (format === 'print') window.AcademyDocExport?.printDocument(d.title, d.text);
    else window.AcademyDocExport?.downloadDocx(d.title, d.text);
  }
  async function saveToDocuments() {
    await flushDraft();
    const d = draft(); if (!d?.text || d.text.trim().length < 20) { model.error = 'The draft is still empty.'; render(); return; }
    const parent = model.thread.attachments?.documentId;
    await run(async () => {
      const title = `${d.title || 'Document'} (${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })})`.slice(0, 120);
      const result = await core.api('/api/academy/documents', { method: 'POST', body: { title, kind: d.kind || 'other', text: d.text, ...(parent ? { parentId: parent } : {}) } });
      model.allDocs = list(result.documents); applyKindFilter(); model.notice = `Saved “${title}” to your ${NOUN[currentKind]} library.${parent ? ' The original upload is unchanged.' : ''}`;
    });
  }

  // ---------- rendering ----------
  function replyHTML(m) {
    let body = kit.format(m.text);
    // The full revised document lives in the draft; keep the chat readable with a short card instead.
    body = body.replace(/<div class="cc-revision">[\s\S]*?<\/div>/, '<div class="wc-applied"><strong>Revised version applied to your draft →</strong><span>Open Version history to compare or restore the previous version.</span></div>');
    return `<div class="oc-msg oc-coach cc-reply"><span class="oc-who">Coach${m.provider === 'openai' ? ' · OpenAI' : m.provider === 'gemini' ? ' · Gemini' : ''}</span><div class="cc-text">${body}</div><div class="cc-msg-actions"><button type="button" class="text-button" data-wc="copy-reply" data-id="${h(m.id)}">Copy</button>${Number.isFinite(m.seconds) ? `<span class="cc-used">Used ${m.seconds < 1 ? 'under 1' : m.seconds} sec${m.model ? ` · ${h(window.AcademyModelPicker?.nameOf(m.model) || m.model)}` : ''}</span>` : ''}</div></div>`;
  }
  function messages() {
    const all = [...list(model.thread?.messages), ...(model.pending && !model.thread ? [model.pending] : [])];
    return all.map((m) => (m.role === 'user' ? `<div class="oc-msg oc-me"><span class="oc-who">You</span><p>${h(m.text)}</p></div>` : replyHTML(m))).join('');
  }
  function sidebar() {
    const threads = model.threads.map((t) => `<li class="cc-thread${model.thread?.id === t.id ? ' current' : ''}"><button type="button" class="cc-thread-open" data-wc="open" data-id="${h(t.id)}"><span>${h(t.title)}</span><small>${h(KINDS[t.kind] || 'Document')} · ${h(kit.when(t.updatedAt))}</small></button>${model.confirm === t.id ? `<span class="cc-confirm"><button type="button" class="text-button danger" data-wc="delete-yes" data-id="${h(t.id)}">Delete</button><button type="button" class="text-button" data-wc="delete-no">Keep</button></span>` : `<button type="button" class="cc-thread-delete" data-wc="delete" data-id="${h(t.id)}" aria-label="Delete: ${h(t.title)}">×</button>`}</li>`).join('');
    const docs = model.docs.map((d) => `<li class="cc-doc"><button type="button" class="cc-thread-open" data-wc="use-doc" data-id="${h(d.id)}" title="Open a new workspace with this document"><span>${h(d.title)}</span><small>${h(KINDS[d.kind] || 'Document')}${d.parentId ? ' · improved version' : ''}</small></button>${model.confirm === `doc:${d.id}` ? `<span class="cc-confirm"><button type="button" class="text-button danger" data-wc="doc-delete-yes" data-id="${h(d.id)}">Delete</button><button type="button" class="text-button" data-wc="delete-no">Keep</button></span>` : `<button type="button" class="cc-thread-delete" data-wc="doc-delete" data-id="${h(d.id)}" aria-label="Delete document: ${h(d.title)}">×</button>`}</li>`).join('');
    return `<aside class="wc-sidebar${model.sidebarOpen ? ' open' : ''}" aria-label="Your work"><button type="button" class="button button-primary wc-new" data-wc="new">+ New ${h(NOUN[currentKind])}</button>
      <p class="wc-side-label">Recent work</p>${model.threads.length ? `<ul class="cc-threads">${threads}</ul>` : `<p class="oc-empty">${model.loaded ? 'Your sessions will appear here.' : 'Loading…'}</p>`}
      <p class="wc-side-label">Library</p>${model.docs.length ? `<ul class="cc-threads cc-doc-list">${docs}</ul>` : `<p class="oc-empty">Uploaded and saved ${h(NOUN[currentKind])}s appear here.</p>`}</aside>`;
  }
  function startScreen() {
    const noun = NOUN[currentKind], card = START.find((c) => c.kind === currentKind);
    return `<div class="wc-start">
      <div class="wc-hero"><span class="wc-mark" aria-hidden="true">✦</span><h3>Let’s build a ${h(noun)} your team will actually use</h3><p>Your AI partner can write one from scratch with you, or review the ${h(noun)} you use today, show you exactly what’s weak, and rewrite it into a polished document you can download.</p></div>
      <div class="wc-paths">
        <button type="button" class="wc-path" data-wc="start" data-kind="${h(currentKind)}"><span class="wc-path-icon" aria-hidden="true">＋</span><strong>Start a new ${h(noun)}</strong><span>${h(card ? card.text : 'Build it together, step by step')}</span></button>
        <label class="wc-path wc-drop${model.dropping ? ' over' : ''}" for="wc-file" data-wc-drop><input id="wc-file" type="file" accept=".docx,.pdf,.txt,.md,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"><span class="wc-path-icon" aria-hidden="true">↑</span><strong>Improve my current ${h(noun)}</strong><span>Drop a Word, PDF or text file here, or click to upload. You’ll get a full review straight away.</span></label>
      </div>
      <button type="button" class="text-button wc-paste-link" data-wc="paste">${model.uploadOpen ? 'Hide' : 'Or paste the text instead'}</button>
      ${model.uploadOpen ? `<form class="wc-paste" data-wc-form="paste"><label class="sr-only" for="wc-paste-text">Paste your ${h(noun)}</label><textarea id="wc-paste-text" rows="7" maxlength="20000" placeholder="Paste your current ${h(noun)}…"></textarea><div class="oc-actions"><input id="wc-paste-title" maxlength="120" placeholder="Title (optional)" aria-label="Title"><button type="submit" class="button button-primary">Review it</button></div></form>` : ''}
      <div class="wc-examples"><p>Or start from an example situation</p>${EXAMPLES[currentKind].map((e) => `<button type="button" class="oc-chip" data-wc="example" data-text="${h(e)}">${h(e)}</button>`).join('')}</div>
      <p class="wc-privacy">Remove real customer names and anything confidential before uploading. Only the text is kept, and your original file is never changed.</p>
    </div>`;
  }
  function canvas() {
    const d = draft() || { title: model.thread?.title || '', kind: 'other', text: '' };
    const actions = [...ACTIONS.common, ...(ACTIONS[d.kind] || [])];
    const versions = list(d.versions);
    const words = d.text.trim() ? d.text.trim().split(/\s+/).length : 0;
    return `<section class="wc-canvas" aria-label="Working draft">
      <div class="wc-canvas-head"><input id="wc-draft-title" class="wc-title" maxlength="120" value="${h(d.title)}" aria-label="Draft title"><span class="ws-badge">${h(KINDS[d.kind] || 'Document')}</span><span id="wc-save-state" class="wc-save" role="status">${h(model.saveState)}</span></div>
      <div class="wc-actions" role="group" aria-label="Ask the coach">${actions.map((a, i) => `<button type="button" class="oc-chip" data-wc="action" data-index="${i}"${model.busy ? ' disabled' : ''}>${h(a.label)}</button>`).join('')}<button type="button" class="oc-chip wc-selection" data-wc="improve-selection" disabled title="Select part of the draft first">Improve selected text</button></div>
      <p class="wc-estimate">${h(window.AcademyModelPicker?.estimateText() || '')}</p>
      <label class="sr-only" for="wc-draft">Working draft</label>
      <textarea id="wc-draft" class="wc-draft" spellcheck="true" maxlength="16000" placeholder="Your draft appears here. Ask the coach to write it, or type and paste here directly.">${h(d.text)}</textarea>
      <div class="wc-canvas-foot"><span class="cc-hint">${words.toLocaleString()} words · your edits save automatically and the coach always sees the latest version</span>
        <div class="wc-foot-actions"><button type="button" class="text-button" data-wc="versions"${versions.length ? '' : ' disabled'}>Version history (${versions.length})</button><button type="button" class="text-button" data-wc="copy-draft">Copy</button><button type="button" class="text-button" data-wc="save-doc">Save to library</button><button type="button" class="button button-secondary" data-wc="print">Print or save as PDF</button><button type="button" class="button button-primary" data-wc="download">Download Word (.docx)</button></div></div>
      ${model.showVersions ? `<ul class="wc-versions">${versions.map((v) => `<li><span><strong>${h(v.source === 'ai' ? 'Coach revision' : v.source === 'upload' ? 'Original upload' : v.source === 'restore' ? 'Restored version' : 'Your edit')}</strong> · ${h(new Date(v.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))} · ${v.text.trim().split(/\s+/).length.toLocaleString()} words</span><button type="button" class="text-button" data-wc="restore" data-id="${h(v.id)}">Restore</button></li>`).join('')}</ul>` : ''}
    </section>`;
  }
  function render() {
    const active = model.thread || model.pending;
    panel.innerHTML = `<div class="wc-layout${active ? ' has-canvas' : ''}">
      <button type="button" class="wc-sidebar-toggle" data-wc="toggle-sidebar" aria-expanded="${model.sidebarOpen}">Recent work & library</button>
      ${sidebar()}
      <div class="wc-chat">
        ${active ? `<div class="oc-log cc-log wc-log" role="log" aria-live="polite" aria-label="Conversation with the coach">${messages()}${model.busy ? '<p class="oc-typing">The coach is working on it… thorough reviews and full rewrites can take up to a minute.</p>' : ''}</div>` : `${startScreen()}${model.busy ? '<p class="oc-typing">Working… a full review can take up to a minute.</p>' : ''}`}
        ${model.notice ? `<p class="cc-notice" role="status">${h(model.notice)}</p>` : ''}
        ${model.error ? `<p class="inline-error" role="alert">${h(model.error)}${/key|connect/i.test(model.error) ? ' <button type="button" class="text-button" data-wc="connect">Connect AI</button>' : ''}</p>` : ''}
        <form class="cc-composer" data-wc-form="send"><label class="sr-only" for="wc-input">Message the coach</label><textarea id="wc-input" rows="2" maxlength="4000" placeholder="${active ? 'Ask anything: “why is step 3 weak?”, “rewrite the opening”, “make it fit retail”…' : `Or describe the ${NOUN[currentKind]} you need, in your own words…`}"${model.busy ? ' disabled' : ''}>${h(model.input)}</textarea><div class="cc-composer-row">${window.AcademyModelPicker?.chipHTML() || ''}<span class="cc-hint">Enter sends · Shift+Enter new line</span><button type="submit" class="button button-primary"${model.busy ? ' disabled' : ''}>Send</button></div></form>
        <p class="cc-disclaimer">AI drafts need your review. Check facts, prices, policies and legal requirements before you use them. Uploaded originals are never changed.</p>
      </div>
      ${active ? canvas() : ''}
    </div>`;
    const log = panel.querySelector('.wc-log');
    if (log) log.scrollTop = log.scrollHeight;
  }

  // ---------- events ----------
  panel.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-wc]');
    if (!button) return;
    const action = button.dataset.wc, itemId = button.dataset.id;
    if (action === 'new') { await flushDraft(); model.thread = null; model.pending = null; model.notice = ''; model.error = ''; model.showVersions = false; render(); return; }
    if (action === 'toggle-sidebar') { model.sidebarOpen = !model.sidebarOpen; render(); return; }
    if (action === 'open' && !model.busy) { openThread(itemId); return; }
    if (action === 'delete') { model.confirm = itemId; render(); return; }
    if (action === 'doc-delete') { model.confirm = `doc:${itemId}`; render(); return; }
    if (action === 'delete-no') { model.confirm = null; render(); return; }
    if (action === 'delete-yes') { run(async () => { const result = await core.api(`/api/academy/coach/threads/${encodeURIComponent(itemId)}`, { method: 'DELETE' }); model.allThreads = list(result.threads).filter((t) => t.topic === 'work'); applyKindFilter(); if (model.thread?.id === itemId) model.thread = null; model.confirm = null; }); return; }
    if (action === 'doc-delete-yes') { run(async () => { model.allDocs = list((await core.api(`/api/academy/documents/${encodeURIComponent(itemId)}`, { method: 'DELETE' })).documents); applyKindFilter(); model.confirm = null; }); return; }
    if (action === 'use-doc') { const doc = model.docs.find((d) => d.id === itemId); if (doc) { await flushDraft(); model.thread = null; send(`Review my ${KINDS[doc.kind] || 'document'} “${doc.title}” in full: overall verdict, a 1–5 scorecard with evidence, what’s working, the top fixes in priority order with rewritten wording, and what’s missing.`, { documentId: doc.id, kind: doc.kind }); } return; }
    if (action === 'paste') { model.uploadOpen = !model.uploadOpen; render(); document.getElementById('wc-paste-text')?.focus(); return; }
    if (action === 'start') { const card = START.find((c) => c.kind === currentKind); if (card) send(card.prompt, { kind: currentKind }); return; }
    if (action === 'example') { send(`Create a complete, ready-to-use ${NOUN[currentKind]} for this situation: ${button.dataset.text}. Make sensible assumptions and mark them [check] instead of asking questions first.`, { kind: currentKind }); return; }
    if (action === 'action') { const d = draft(); const all = [...ACTIONS.common, ...(ACTIONS[d?.kind || 'other'] || [])]; const chosen = all[Number(button.dataset.index)]; if (chosen) send(chosen.prompt); return; }
    if (action === 'improve-selection') { const sel = model.selection.trim(); if (sel) send(`Improve this part of the draft and return the complete document with it improved:\n"""\n${sel.slice(0, 2500)}\n"""`); return; }
    if (action === 'versions') { model.showVersions = !model.showVersions; render(); return; }
    if (action === 'restore') { restore(itemId); return; }
    if (action === 'copy-draft' || action === 'copy-reply') {
      const text = action === 'copy-draft' ? document.getElementById('wc-draft')?.value : model.thread?.messages.find((m) => m.id === itemId)?.text;
      try { await navigator.clipboard.writeText(text || ''); model.notice = 'Copied.'; } catch { model.error = 'Copy did not work in this browser. Select the text and copy it instead.'; }
      render(); return;
    }
    if (action === 'download') { await flushDraft(); download('docx'); return; }
    if (action === 'print') { await flushDraft(); download('print'); return; }
    if (action === 'save-doc') { saveToDocuments(); return; }
    if (action === 'connect') core.openSettings();
  });
  panel.addEventListener('input', (event) => {
    if (event.target.id === 'wc-input') model.input = event.target.value;
    if (event.target.id === 'wc-draft' || event.target.id === 'wc-draft-title') {
      model.saveState = 'Unsaved changes'; paintSaveState();
      clearTimeout(saveTimer); saveTimer = setTimeout(() => { saveTimer = null; saveDraftNow(); }, 1200);
    }
  });
  const trackSelection = () => {
    const box = document.getElementById('wc-draft'); if (!box) return;
    model.selection = box.value.slice(box.selectionStart, box.selectionEnd);
    const button = panel.querySelector('[data-wc="improve-selection"]'); if (button) button.disabled = !model.selection.trim() || model.busy;
  };
  panel.addEventListener('mouseup', trackSelection); panel.addEventListener('keyup', trackSelection);
  panel.addEventListener('change', (event) => {
    if (event.target.id === 'wc-market') model.market = event.target.value;
    if (event.target.id === 'wc-file' && event.target.files?.[0]) uploadAndReview({ file: event.target.files[0] }).catch((error) => { model.error = error.message; render(); });
  });
  panel.addEventListener('submit', (event) => {
    event.preventDefault();
    if (event.target.matches('[data-wc-form="send"]')) send(document.getElementById('wc-input')?.value);
    if (event.target.matches('[data-wc-form="paste"]')) {
      const text = document.getElementById('wc-paste-text')?.value || '';
      if (text.trim().length < 20) { model.error = 'Paste at least a few sentences.'; render(); return; }
      uploadAndReview({ text, title: document.getElementById('wc-paste-title')?.value.trim() }).catch((error) => { model.error = error.message; render(); });
    }
  });
  panel.addEventListener('keydown', (event) => { if (event.target.id === 'wc-input' && event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); event.target.form?.requestSubmit(); } });
  panel.addEventListener('dragover', (event) => { if (event.target.closest('[data-wc-drop]')) { event.preventDefault(); if (!model.dropping) { model.dropping = true; event.target.closest('[data-wc-drop]').classList.add('over'); } } });
  panel.addEventListener('dragleave', (event) => { if (event.target.closest('[data-wc-drop]')) { model.dropping = false; event.target.closest('[data-wc-drop]').classList.remove('over'); } });
  panel.addEventListener('drop', (event) => {
    if (!event.target.closest('[data-wc-drop]')) return;
    event.preventDefault(); model.dropping = false;
    const file = event.dataTransfer?.files?.[0];
    if (file) uploadAndReview({ file }).catch((error) => { model.error = error.message; render(); });
  });
  window.addEventListener('beforeunload', () => { if (saveTimer) saveDraftNow(); });

  const TOOL_PATHS = ['/workspace/sop', '/workspace/script', '/workspace/prep'];
  window.AcademyModelPicker?.onChange(() => { if (TOOL_PATHS.includes(document.body.dataset.destination) && !saveTimer) render(); });
  const sync = () => { if (TOOL_PATHS.includes(document.body.dataset.destination) && !model.loaded) { render(); load(); } };
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['data-destination'] });
  sync();
  window.AcademyDocWorkspace = Object.freeze({
    /** Switch to the SOP builder, Script improver or Call preparation workspace. */
    async setKind(kind) {
      const next = kind === 'preparation' ? 'call_plan' : kind;
      if (!NOUN[next] || next === currentKind && model.loaded) { render(); return; }
      await flushDraft();
      currentKind = next;
      Object.assign(model, { thread: null, pending: null, notice: '', error: '', showVersions: false, uploadOpen: false, sidebarOpen: false });
      applyKindFilter(); render();
      if (!model.loaded) load();
    },
  });
})();
