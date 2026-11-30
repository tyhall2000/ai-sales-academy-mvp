(function installFeatures() {
  'use strict';
  const core = window.AcademyCore;
  const el = id => document.getElementById(id);
  const safe = core.escapeHTML;
  const feature = { kind: 'sop', tools: [], selectedTool: null, workspace: null, editingAssignment: null, voiceEnabled: true, muted: false, voiceState: null, uploading: false, uploadVersion: 0, legacyVoiceHidden: false, launch: null, toolRequest: null, completedAssignments: new Set(), configured: false };
  const state = () => core.getState();
  const kinds = { sop: 'SOP generator', script: 'Script improvement', preparation: 'Call preparation' };
  const objections = {
    price: 'That sounds expensive. Why should I spend money on this?',
    timing: 'This is not a priority right now. Try me again in a few months.',
    incumbent: 'We already have a provider, and we are happy with them.',
    trust: 'I have heard promises like this before. Why should I trust you?'
  };
  const request = (path, body, method = 'POST') => core.api(path, { method, ...(body ? { body } : {}) });
  function errorAt(id, error) { core.fieldError(`#${id}`, error?.message || String(error)); }
  function status(message, error = false) { core.notice(message, error); }
  function context() { return { sessionId: state().session?.id || null, view: state().view }; }
  function voiceOptions() { return { voice: 'Kore' }; }
  const voice = window.AcademyVoice.create({
    request, getContext: context,
    onTranscript: () => {},
    onStatus: next => {
      feature.voiceState = next;
      if (state().view === 'feedback' && el('read-coach')) {
        el('read-coach').textContent = next.state === 'playing' ? 'Stop coaching feedback' : next.playbackBlocked ? 'Play coaching feedback' : next.state === 'synthesizing' ? 'Generating coaching voice…' : 'Hear coaching feedback';
        el('read-coach').disabled = next.state === 'synthesizing' || state().session?.mode === 'walkthrough' || !state().settings.keyConfigured;
        if (next.playbackBlocked) status('Coaching audio is ready. Click Play coaching feedback to start playback.');
      }
      core.renderCallState();
    },
    onError: error => status(error.message, true)
  });

  function paintVoice() {
    const session = state().session;
    if (!session) return;
    const legacyControls = document.querySelector('.compose-area .voice-controls');
    if (legacyControls) { legacyControls.hidden = feature.voiceEnabled; legacyControls.inert = feature.voiceEnabled; }
    if (feature.voiceEnabled) { core.stopListening?.(); window.speechSynthesis?.cancel(); el('speak-replies').checked = false; }
    window.AcademyCallStudio?.show(feature.voiceEnabled);
    el('voice-mode-toggle').textContent = feature.voiceEnabled ? 'Use text practice' : 'Open live call';
    el('voice-mode-toggle').disabled = session.mode === 'walkthrough' || Boolean(session.assessment) || Boolean(window.AcademyCallStudio?.active());
  }
  async function say(text) {
    if (!text || feature.muted) return;
    await voice.speak(String(text).slice(0, state().hosted ? 500 : 1600), voiceOptions());
  }
  function documentText(tool) {
    if (typeof tool.editedText === 'string') return tool.editedText;
    const doc = tool.document;
    return [doc.title, 'AI-generated working draft — review before use.', doc.summary,
      ...(doc.sections || []).map(section => [section.heading, section.body, ...(section.bullets || []).map(line => `• ${line}`)].filter(Boolean).join('\n')),
      ...(doc.nextSteps?.length ? ['NEXT STEPS', ...doc.nextSteps.map(line => `• ${line}`)] : [])].filter(Boolean).join('\n\n');
  }
  function renderTool(tool) {
    feature.selectedTool = tool;
    const doc = tool.document;
    const body = typeof tool.editedText === 'string' ? `<section class="tool-section"><p class="eyebrow">Your saved version</p><div style="white-space:pre-wrap;overflow-wrap:anywhere">${safe(tool.editedText || '(Empty draft)')}</div></section>` : `${(doc.sections || []).map(section => `<section class="tool-section"><h3>${safe(section.heading)}</h3><p>${safe(section.body)}</p>${section.bullets?.length ? `<ul>${section.bullets.map(item => `<li>${safe(item)}</li>`).join('')}</ul>` : ''}</section>`).join('')}${doc.nextSteps?.length ? `<section class="tool-section"><h3>Next steps</h3><ul>${doc.nextSteps.map(item => `<li>${safe(item)}</li>`).join('')}</ul></section>` : ''}`;
    el('tool-output').innerHTML = `<article class="panel tool-result"><p class="eyebrow">${safe(kinds[tool.kind])} · Working draft</p><h2>${safe(doc.title)}</h2>${typeof tool.editedText === 'string' ? '' : `<p>${safe(doc.summary)}</p>`}${body}<details class="tool-section"><summary>Edit before using or exporting</summary><label for="tool-editor" class="sr-only">Edit generated document</label><textarea id="tool-editor" rows="15" maxlength="20000">${safe(documentText(tool))}</textarea><button type="button" class="button button-secondary" data-feature="save-tool">Save edits</button></details><div class="feature-actions"><button type="button" class="button button-primary" data-feature="download-tool">Download Word (.docx)</button><button type="button" class="button button-primary" data-feature="print-tool">Print or save as PDF</button><button type="button" class="button button-secondary" data-feature="copy-tool">Copy document</button></div><p class="fine-print">AI-generated draft based on the details you supplied. Review accuracy, company policy, and suitability before using it with customers.</p></article>`;
  }
  function renderToolHistory() {
    el('tool-history').innerHTML = feature.tools.length ? `<h2>Saved drafts</h2>${feature.tools.map(tool => `<article class="panel tool-history-card"><div><p class="eyebrow">${safe(kinds[tool.kind])}</p><h3>${safe(tool.document.title)}</h3><p>${safe(new Date(tool.createdAt).toLocaleString())}${tool.userEditedAt ? ' · Edited draft saved' : ''}</p></div><button type="button" class="button button-secondary" data-tool-id="${safe(tool.id)}">Open draft</button></article>`).join('')}` : `<p class="section-description">${state().hosted ? state().account ? 'Generated drafts will be saved here in your private account workspace.' : 'Generated drafts will be saved here in this browser’s private demo workspace.' : 'Generated drafts will be saved here on this Mac.'}</p>`;
  }
  async function loadTools() {
    const result = await core.api('/api/tools/history'); feature.tools = result.tools || []; renderToolHistory();
  }
  function chooseTool(kind) {
    if (!kinds[kind]) return;
    feature.kind = kind;
    document.querySelectorAll('[data-tool]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.tool === kind)));
    el('tool-kind-title').textContent = kinds[kind];
    el('tool-process-field').hidden = kind === 'script';
    el('tool-original-field').hidden = kind !== 'script';
    el('tool-original').required = kind === 'script';
    el('generate-tool').textContent = `Generate ${kind === 'sop' ? 'SOP' : kind === 'script' ? 'improved script' : 'call plan'}`;
    errorAt('tool-error', '');
  }
  async function generateTool(event) {
    event.preventDefault(); errorAt('tool-error', '');
    if (!state().settings.keyConfigured) { core.openSettings(); return; }
    const inputs = { offer: el('tool-offer').value.trim(), buyer: el('tool-buyer').value.trim(), goal: el('tool-goal').value.trim(), channel: 'Phone and follow-up', process: feature.kind === 'script' ? '' : el('tool-process').value.trim(), original: feature.kind === 'script' ? el('tool-original').value.trim() : '' };
    const signature = JSON.stringify({ kind: feature.kind, inputs });
    if (feature.toolRequest?.signature !== signature) feature.toolRequest = { signature, requestId: core.requestId() };
    el('generate-tool').disabled = true; core.busy(true, 'Building your working draft…', 'Using your supplied context and saved playbook. No prospect facts or research are assumed.');
    try {
      const result = await request('/api/tools/generate', { kind: feature.kind, inputs, requestId: feature.toolRequest.requestId });
      feature.toolRequest = null; renderTool(result.tool); await loadTools();
      status('Your draft is ready. Review it, save edits, or download it.');
    } catch (error) { errorAt('tool-error', error); }
    finally { core.busy(false); el('generate-tool').disabled = false; }
  }
  async function launchSession(payload, voiceMode = feature.voiceEnabled) {
    if (!state().settings.keyConfigured) { core.openSettings(); return; }
    core.rememberDraft(); voice.stop(); feature.voiceEnabled = voiceMode;
    const signature = JSON.stringify(payload);
    if (feature.launch?.signature !== signature) feature.launch = { signature, requestId: core.requestId() };
    core.busy(true, 'Preparing your practice…', 'Your buyer will use this scenario and the selected learning focus.');
    try {
      const result = await request('/api/sessions', { ...payload, mode: 'live', requestId: feature.launch.requestId });
      feature.launch = null; launchSessionResponse(result, { voice: feature.voiceEnabled });
    } finally { core.busy(false); }
  }
  function launchSessionResponse(result, { voice: voiceMode = false } = {}) {
    core.rememberDraft(); voice.stop(); feature.voiceEnabled = voiceMode === true;
    core.updateEnvelope(result); core.renderSession(); core.showView('session');
    window.AcademyCallStudio?.show(feature.voiceEnabled);
  }
  async function startObjection(event) {
    event.preventDefault(); errorAt('objection-error', '');
    try {
      await launchSession({ exercise: 'objection', buyerSettings: core.buyerSettingsFromForm('objection'), objectionText: el('objection-text').value.trim(), context: { offer: el('objection-offer').value.trim(), buyer: el('objection-buyer').value.trim(), objective: el('objection-objective').value.trim() } }, el('objection-voice')?.checked || false);
    } catch (error) { errorAt('objection-error', error); }
  }
  function renderManager() {
    const workspace = feature.workspace;
    if (!workspace) return;
    el('manager-team-name').value = workspace.name || '';
    el('manager-playbook').value = workspace.playbook || '';
    el('manager-rubric').value = workspace.rubricGuidance || '';
    const assignments = workspace.assignments || [];
    el('manager-summary').innerHTML = `<div class="manager-stat"><strong>${assignments.length}</strong><span>Saved assignments</span></div><div class="manager-stat"><strong>${assignments.filter(item => item.status === 'complete' || item.completedSessionId).length}</strong><span>Completed with call evidence</span></div><div class="manager-stat"><strong>${state().profile?.sessionCount || 0}</strong><span>Completed practice calls</span></div>`;
    el('assignment-list').innerHTML = assignments.length ? assignments.map(item => `<article class="panel assignment-card"><p class="eyebrow">${safe(core.skillName(item.focusSkill || item.focusSkillId))} · ${item.completedSessionId ? 'COMPLETED' : 'READY TO PRACTICE'}</p><h3>${safe(item.title)}</h3><p>${safe(item.scenarioContext.objective)}</p><div class="feature-actions"><button type="button" class="button button-primary" ${item.completedSessionId ? `data-session="${safe(item.completedSessionId)}"` : `data-assignment-start="${safe(item.id)}"`}>${item.completedSessionId ? 'Review completed call' : 'Start assignment'}</button><button type="button" class="button button-secondary" ${item.completedSessionId ? `data-assignment-copy="${safe(item.id)}"` : `data-assignment-edit="${safe(item.id)}"`}>${item.completedSessionId ? 'Copy as new' : 'Edit assignment'}</button></div>${item.completedSessionId ? '<p class="fine-print">Completion is linked to a saved, assessed practice conversation.</p>' : ''}</article>`).join('') : '<div class="panel empty-state"><h3>Create your first practice assignment.</h3><p>Assignments launch actual calls. Completion is recorded after a linked call receives valid feedback.</p></div>';
  }
  async function loadManager() {
    const result = await core.api('/api/workspace'); feature.workspace = result.workspace; renderManager();
  }
  async function saveManager(event) {
    event.preventDefault(); errorAt('manager-error', ''); el('save-manager').disabled = true;
    try {
      const result = await request('/api/workspace', { name: el('manager-team-name').value.trim(), playbook: el('manager-playbook').value.trim(), rubricGuidance: el('manager-rubric').value.trim() }, 'PUT');
      feature.workspace = result.workspace; renderManager(); status('Workspace guidance saved. It will be used in new practice calls and generated drafts.');
    } catch (error) { errorAt('manager-error', error); }
    finally { el('save-manager').disabled = false; }
  }
  function fillAssignment(item) {
    feature.editingAssignment = item?.id || null;
    el('assignment-title').value = item?.title || '';
    el('assignment-focus').value = item?.focusSkill || item?.focusSkillId || 'objections';
    el('assignment-offer').value = item?.scenarioContext.offer || el('offer').value;
    el('assignment-buyer').value = item?.scenarioContext.buyer || el('buyer').value;
    el('assignment-objective').value = item?.scenarioContext.objective || el('objective').value;
    el('assignment-attitude').value = item?.buyerSettings?.attitude || 'neutral';
    el('assignment-difficulty').value = item?.buyerSettings?.difficulty || 'intermediate';
    el('assignment-background').value = item?.buyerSettings?.background || '';
    el('save-assignment').textContent = item ? 'Save assignment changes' : 'Create assignment';
  }
  async function saveAssignment(event) {
    event.preventDefault(); errorAt('assignment-error', ''); el('save-assignment').disabled = true;
    try {
      const payload = { title: el('assignment-title').value.trim(), buyerSettings: core.buyerSettingsFromForm('assignment'), focusSkill: el('assignment-focus').value, scenarioContext: { offer: el('assignment-offer').value.trim(), buyer: el('assignment-buyer').value.trim(), objective: el('assignment-objective').value.trim() } };
      const result = await request(`/api/workspace/assignments${feature.editingAssignment ? `/${encodeURIComponent(feature.editingAssignment)}` : ''}`, payload, feature.editingAssignment ? 'PUT' : 'POST');
      feature.workspace = result.workspace; renderManager(); fillAssignment(null); status('Practice assignment saved. Start it below to run the actual exercise.');
    } catch (error) { errorAt('assignment-error', error); }
    finally { el('save-assignment').disabled = false; }
  }
  function onFeedback() {
    const session = state().session;
    const actions = document.querySelector('.feedback-actions');
    if (actions && !el('read-coach')) actions.insertAdjacentHTML('afterbegin', '<button type="button" class="button button-secondary" id="read-coach">Hear coaching feedback</button>');
    if (el('read-coach')) {
      el('read-coach').disabled = session?.mode === 'walkthrough' || !state().settings.keyConfigured;
      el('read-coach').title = session?.mode === 'walkthrough' ? 'AI voice coaching is available after a live practice call.' : '';
    }
    if (session?.assignmentId && session.assessment && !session.assessment.transcriptionConcern && session.mode === 'live' && !feature.completedAssignments.has(session.id)) {
      feature.completedAssignments.add(session.id);
      request(`/api/workspace/assignments/${encodeURIComponent(session.assignmentId)}/complete`, { sessionId: session.id }).then(result => { feature.workspace = result.workspace; if (state().view === 'manager') renderManager(); }).catch(error => { feature.completedAssignments.delete(session.id); status(`Feedback is saved; assignment completion needs another attempt. ${error.message}`, true); });
    }
  }
  async function open(name) {
    core.showView(name);
    try {
      if (name === 'toolkit') await loadTools();
      if (name === 'manager') await loadManager();
    } catch (error) { status(error.message, true); }
  }
  function configure() {
    if (feature.configured) return;
    feature.configured = true;
    ['tool-offer', 'objection-offer'].forEach(id => { el(id).value = el('offer').value; });
    ['tool-buyer', 'objection-buyer'].forEach(id => { el(id).value = el('buyer').value; });
    ['tool-goal', 'objection-objective'].forEach(id => { el(id).value = el('objective').value; });
    el('objection-text').value = objections.price;
    chooseTool('sop'); fillAssignment(null);
  }
  function exportText() { return el('tool-editor')?.value ?? (feature.selectedTool ? documentText(feature.selectedTool) : ''); }
  document.addEventListener('click', async event => {
    try {
      const preset = event.target.closest('[data-objection-preset]');
      if (preset) { el('objection-text').value = objections[preset.dataset.objectionPreset] || objections.price; return; }
      const tool = event.target.closest('[data-tool]'); if (tool) { chooseTool(tool.dataset.tool); return; }
      const saved = event.target.closest('[data-tool-id]'); if (saved) { const draft = feature.tools.find(item => item.id === saved.dataset.toolId); if (draft) renderTool(draft); return; }
      const assignmentStart = event.target.closest('[data-assignment-start]'); if (assignmentStart) { await launchSession({ assignmentId: assignmentStart.dataset.assignmentStart }); return; }
      const assignmentCopy = event.target.closest('[data-assignment-copy]'); if (assignmentCopy) { const original = feature.workspace.assignments.find(item => item.id === assignmentCopy.dataset.assignmentCopy); fillAssignment({ ...original, id: null, title: `${original.title} — new practice` }); el('save-assignment').textContent = 'Create assignment'; el('assignment-title').focus(); return; }
      const assignmentEdit = event.target.closest('[data-assignment-edit]'); if (assignmentEdit) { fillAssignment(feature.workspace.assignments.find(item => item.id === assignmentEdit.dataset.assignmentEdit)); el('assignment-title').focus(); return; }
      const action = event.target.closest('[data-feature]')?.dataset.feature;
      // A real Word document (built in the browser), with print or save-as-PDF alongside.
      if (action === 'download-tool') { const title = feature.selectedTool.document?.title || `AI Sales Academy ${kinds[feature.selectedTool.kind] || 'document'}`; if (window.AcademyDocExport) window.AcademyDocExport.downloadDocx(title, exportText()); else { const blob = new Blob([exportText()], { type: 'text/plain;charset=utf-8' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `AI-Sales-Academy-${feature.selectedTool.kind}.txt`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); } }
      if (action === 'print-tool') window.AcademyDocExport?.printDocument(feature.selectedTool.document?.title || 'Document', exportText());
      if (action === 'copy-tool') { await navigator.clipboard.writeText(exportText()); status('Document copied.'); }
      if (action === 'save-tool') { const result = await request(`/api/tools/${encodeURIComponent(feature.selectedTool.id)}`, { editedText: exportText() }, 'PUT'); renderTool(result.tool); await loadTools(); status(state().hosted ? state().account ? 'Your edited draft is saved to your private account workspace.' : 'Your edited draft is saved in this browser’s private demo workspace.' : 'Your edited draft is saved on this Mac.'); }
      if (event.target.closest('#read-coach')) {
        const a = state().session?.assessment;
        if (!a || state().session?.mode === 'walkthrough' || !state().settings.keyConfigured) return;
        if (feature.voiceState?.state === 'playing') { voice.stop(); return; }
        if (feature.voiceState?.busy) return;
        feature.muted = false;
        if (feature.voiceState?.playbackBlocked) await voice.playLast();
        else await say(`Here is your coaching feedback. ${a.summary} ${a.nextAction || ''}`);
      }
    } catch (error) { status(error.message, true); }
  });
  el('objection-form').addEventListener('submit', startObjection);
  el('tool-form').addEventListener('submit', generateTool);
  el('manager-form').addEventListener('submit', saveManager);
  el('assignment-form').addEventListener('submit', saveAssignment);
  el('start-button').addEventListener('click', () => { feature.voiceEnabled = false; });
  el('start-voice-practice').addEventListener('click', () => { feature.voiceEnabled = true; el('scenario-form').requestSubmit(); });
  el('voice-mode-toggle').addEventListener('click', () => { if (state().sending || feature.uploading) return; feature.voiceEnabled = !feature.voiceEnabled; if (!feature.voiceEnabled) voice.stop(); paintVoice(); });
  core.addViews({ objections: 'Objection lab', toolkit: 'Sales toolkit', manager: 'Personal playbook' });
  window.AcademyFeatures = Object.freeze({
    open, launchSessionResponse, onBootstrap: configure, onSession: paintVoice, onFeedback,
    onSessionStarted: () => { paintVoice(); window.AcademyCallStudio?.show(feature.voiceEnabled); },
    onBuyerReply: () => {}, isVoiceEnabled: () => false,
    onViewChange: name => { if (name !== 'session') { voice.stop(); window.AcademyCallStudio?.leave(); } }, stopVoice: () => voice.stop(),
    getCallState: () => window.AcademyCallStudio?.getCallState() || null
  });
  if (state().booted) configure();
})();
