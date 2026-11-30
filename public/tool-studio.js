/* Offers & scripts → SOP builder, Script improver, Call preparation. Each tool has
   three separate ways to use it: Build with AI (a chat partner beside a live
   document), Quick generator (the original form), and Prompt for your AI (a
   ready-made prompt to take to ChatGPT, Claude, Gemini or Copilot). */
(function installToolStudio() {
  'use strict';
  const core = window.AcademyCore;
  const view = document.getElementById('toolkit-view');
  const promptPanel = document.getElementById('studio-prompt');
  if (!core || !view || !promptPanel) return;
  const h = core.escapeHTML;
  const TOOLS = {
    sop: { title: 'SOP builder', noun: 'SOP', lead: 'Build a new SOP with your AI partner, or bring the one you use today and make it stronger. Download it as a Word document when it’s ready.', detailsHint: 'What process is this for? Who does it, when does it start and end, and what tools or systems are involved?' },
    script: { title: 'Script improver', noun: 'script', lead: 'Write a new sales script with your AI partner, or improve the one you use today: stronger openings, better questions, real objection handling.', detailsHint: 'What do you sell, who do you call or serve, and what is the goal of the conversation?' },
    preparation: { title: 'Call preparation', noun: 'call plan', lead: 'Plan your next important conversation with your AI partner, or sharpen a plan you already have, then download it to take into the call.', detailsHint: 'Who is the meeting with, what do you know about them, and what outcome do you want?' },
  };
  const TARGETS = [['chatgpt', 'ChatGPT'], ['claude', 'Claude'], ['gemini', 'Gemini'], ['copilot', 'Microsoft Copilot']];
  const state = { tool: 'sop', mode: 'ai', target: 'chatgpt', purpose: 'create', details: '', existing: '', result: null, error: '', busy: false, copied: false };

  function selectMode(mode) {
    state.mode = mode;
    for (const tab of view.querySelectorAll('[data-studio-mode]')) {
      const on = tab.dataset.studioMode === mode;
      tab.setAttribute('aria-selected', String(on)); tab.tabIndex = on ? 0 : -1;
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !on;
    }
    if (mode === 'prompt') renderPrompt();
  }
  function select(tool) {
    if (!TOOLS[tool]) return;
    const changed = state.tool !== tool;
    state.tool = tool;
    const info = TOOLS[tool];
    document.getElementById('toolkit-title').textContent = info.title;
    document.getElementById('studio-lead').textContent = info.lead;
    // The quick generator keeps working as before; choose its tool without showing the old tool switcher.
    view.querySelector(`.tool-tabs [data-tool="${tool}"]`)?.click();
    window.AcademyDocWorkspace?.setKind(tool);
    if (changed) Object.assign(state, { result: null, error: '', existing: '', details: '' });
    renderPrompt();
  }

  function renderPrompt() {
    const info = TOOLS[state.tool], r = state.result;
    promptPanel.innerHTML = `<div class="panel studio-prompt">
      <div class="studio-prompt-intro"><h2>Take this to your own AI</h2><p>Prefer working in ChatGPT, Claude, Gemini or Copilot? Get a prompt that follows each assistant’s own published guidance and carries your context, so it can build or improve your ${h(info.noun)} there. It uses none of your practice minutes.</p></div>
      <div class="studio-step"><p class="studio-step-label">1. Which assistant?</p><div class="studio-pills" role="group" aria-label="Assistant">${TARGETS.map(([id, label]) => `<button type="button" class="studio-pill" data-sp="target" data-value="${id}" aria-pressed="${state.target === id}">${h(label)}</button>`).join('')}</div></div>
      <div class="studio-step"><p class="studio-step-label">2. What do you want?</p><div class="studio-choice" role="group" aria-label="Goal">
        <button type="button" class="studio-choice-card" data-sp="purpose" data-value="create" aria-pressed="${state.purpose === 'create'}"><strong>Build a new ${h(info.noun)}</strong><span>From a short description of your situation</span></button>
        <button type="button" class="studio-choice-card" data-sp="purpose" data-value="improve" aria-pressed="${state.purpose === 'improve'}"><strong>Improve my current ${h(info.noun)}</strong><span>Paste it and get a review and a full rewrite</span></button></div></div>
      <div class="studio-step"><p class="studio-step-label">3. Your context</p>
        <div class="field"><label for="sp-details">${h(info.detailsHint)}</label><textarea id="sp-details" rows="3" maxlength="2000">${h(state.details)}</textarea></div>
        ${state.purpose === 'improve' ? `<div class="field"><label for="sp-existing">Paste your current ${h(info.noun)}</label><textarea id="sp-existing" rows="7" maxlength="12000">${h(state.existing)}</textarea></div>` : ''}
        <p class="ws-privacy" role="note"><strong>Before you copy:</strong> this prompt will leave AI Sales Academy. Remove real customer names, contact details, and anything confidential or sensitive to your company. The other service’s terms and your company’s own policies apply.</p>
        <button type="button" class="button button-primary" data-sp="create"${state.busy ? ' disabled' : ''}>Create my prompt</button>
        ${state.error ? `<p class="inline-error" role="alert">${h(state.error)}</p>` : ''}</div>
      ${r ? `<div class="studio-step studio-result">${r.warnings?.length ? `<div class="inline-error" role="alert"><strong>Check before copying:</strong><ul>${r.warnings.map((w) => `<li>${h(w)}</li>`).join('')}</ul></div>` : ''}
        <label for="sp-result" class="studio-step-label">Your prompt for ${h(r.open.label)}</label><textarea id="sp-result" readonly rows="14">${h(r.prompt)}</textarea>
        <div class="oc-actions"><button type="button" class="button button-primary" data-sp="copy">${state.copied ? 'Copied ✓' : 'Copy prompt'}</button><a class="button button-secondary" href="${h(r.open.url)}" target="_blank" rel="noopener noreferrer">Open ${h(r.open.label)} ↗</a></div>
        <p class="cc-hint">Paste it into ${h(r.open.label)}. When you have a version you like, bring it back to <strong>Build with AI</strong> to refine it and download it as a Word document.</p></div>` : ''}
    </div>`;
  }
  promptPanel.addEventListener('input', (event) => {
    if (event.target.id === 'sp-details') state.details = event.target.value;
    if (event.target.id === 'sp-existing') state.existing = event.target.value;
  });
  promptPanel.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-sp]'); if (!button) return;
    const action = button.dataset.sp;
    if (action === 'target') { state.target = button.dataset.value; state.result = null; renderPrompt(); return; }
    if (action === 'purpose') { state.purpose = button.dataset.value; state.result = null; renderPrompt(); return; }
    if (action === 'copy') {
      try { await navigator.clipboard.writeText(state.result.prompt); state.copied = true; }
      catch { const box = document.getElementById('sp-result'); box?.focus(); box?.select(); try { state.copied = document.execCommand('copy'); } catch { state.copied = false; } }
      renderPrompt(); setTimeout(() => { state.copied = false; renderPrompt(); }, 2500); return;
    }
    if (action === 'create') {
      state.busy = true; state.error = ''; renderPrompt();
      try {
        const result = await core.api('/api/academy/document-prompt', { method: 'POST', body: { target: state.target, kind: state.tool, purpose: state.purpose, details: state.details, ...(state.purpose === 'improve' ? { existingText: state.existing } : {}) } });
        state.result = result.result;
      } catch (error) { state.error = error.message; }
      state.busy = false; renderPrompt();
      document.getElementById('sp-result')?.focus();
    }
  });
  view.addEventListener('click', (event) => { const tab = event.target.closest('[data-studio-mode]'); if (tab) selectMode(tab.dataset.studioMode); });
  view.addEventListener('keydown', (event) => {
    const tab = event.target.closest('[data-studio-mode]');
    if (!tab || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const tabs = [...view.querySelectorAll('[data-studio-mode]')], next = tabs[(tabs.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    selectMode(next.dataset.studioMode); next.focus();
  });
  renderPrompt();
  window.AcademyToolStudio = Object.freeze({ select, selectMode });
})();
