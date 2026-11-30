/* Interviews & presentations → Presentation rehearsal → Full rehearsal.
   Set up (topic, audience, slides, the professor's rubric or guidelines, time
   limit), present out loud while the AI audience listens silently, check the
   transcript, get a critique against the rubric, then take the Q&A by voice or
   in text. Speech is recorded in parts of under a minute, each transcribed and
   discarded; only the text is saved. */
(function installRehearsal() {
  'use strict';
  const core = window.AcademyCore;
  if (!core) return;
  const h = core.escapeHTML;
  const PART_MS = 55000;
  const AUDIENCES = [['professor', 'Professors or examiners'], ['investors', 'Investors'], ['judges', 'Competition judges'], ['experts', 'Industry experts'], ['classmates', 'Classmates']];
  const LIMITS = [[null, 'No limit'], [3, '3 min'], [5, '5 min'], [10, '10 min'], [15, '15 min'], [20, '20 min']];
  const STYLES = [['friendly', 'Supportive'], ['neutral', 'Neutral'], ['skeptical', 'Challenging']];
  const LEVELS = [['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']];
  const LEVEL_TEXT = { strong: 'Strong', solid: 'Solid', developing: 'Developing', missing: 'Missing', not_assessable: 'Not shown in a rehearsal' };
  const AREA_TEXT = { content: 'Content', structure: 'Structure', slides: 'Slides', delivery: 'Delivery', timing: 'Timing', audience: 'Audience fit' };
  const KIND_TEXT = { presentation: 'Presentation', rubric: 'Rubric or guidelines', resume: 'Resume', job_description: 'Job or program description', sop: 'SOP', script: 'Script', call_plan: 'Call plan', offer: 'Offer', playbook: 'Playbook' };

  const setup = { title: '', audience: ['professor'], documentIds: [], rubricDocumentIds: [], rubricText: '', timeLimitMinutes: null };
  const qa = { attitude: 'neutral', difficulty: 'intermediate' };
  const m = { step: 'setup', list: null, docs: null, current: null, busy: false, error: '', notice: '', typing: false, typed: '', typedMinutes: '', edited: null };
  const rec = { stream: null, recorder: null, mime: '', index: 0, partStarted: 0, startedAt: 0, pausedMs: 0, pauseAt: 0, paused: false, finishing: false, queue: Promise.resolve(), pending: 0, failed: 0, partTimer: null, tick: null };
  let root = null;

  const api = (path, options) => core.api(path, options);
  const docName = (id) => m.docs?.find((d) => d.id === id)?.title || 'Removed document';
  const clock = (seconds) => { const s = Math.max(0, Math.round(seconds || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const pills = (name, options, isOn) => `<div class="studio-pills" role="group">${options.map(([id, label]) => `<button type="button" class="studio-pill" data-rh="${name}" data-value="${id ?? ''}" aria-pressed="${isOn(id)}">${h(label)}</button>`).join('')}</div>`;

  async function load() {
    try {
      const [list, docs] = await Promise.all([api('/api/academy/rehearsals'), api('/api/academy/documents')]);
      m.list = list.rehearsals || []; m.docs = docs.documents || [];
    } catch (err) { m.list = m.list || []; m.docs = m.docs || []; m.error = err.message; }
    paint();
  }
  async function run(work) {
    m.busy = true; m.error = ''; paint();
    try { await work(); } catch (err) { m.error = err.message || 'Something went wrong. Try again.'; }
    m.busy = false; paint();
  }
  function readFile(file) {
    if (file.size > 3 * 1024 * 1024) return Promise.reject(new Error('Upload a file of 3 MB or less, or paste the text instead.'));
    return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1] || ''); reader.onerror = () => reject(new Error('That file could not be read.')); reader.readAsDataURL(file); });
  }
  async function upload(file, kind) {
    await run(async () => {
      m.notice = `Reading ${file.name}…`; paint();
      const result = await api('/api/academy/documents', { method: 'POST', body: { title: file.name.replace(/\.[^.]+$/, '').slice(0, 120) || 'My document', kind, file: { name: file.name, type: file.type, data: await readFile(file) } } });
      m.docs = result.documents || m.docs;
      const id = result.document?.id, list = kind === 'rubric' ? 'rubricDocumentIds' : 'documentIds', max = kind === 'rubric' ? 2 : 3;
      if (id && setup[list].length < max) setup[list].push(id);
      m.notice = `Added “${result.document?.title || file.name}”.`;
    });
  }

  // ---- recording ----
  const supported = () => Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
  const elapsed = () => rec.startedAt ? (Date.now() - rec.startedAt - rec.pausedMs - (rec.paused ? Date.now() - rec.pauseAt : 0)) / 1000 : 0;
  function startPart() {
    const chunks = [], index = rec.index++, started = Date.now();
    const recorder = new MediaRecorder(rec.stream, rec.mime ? { mimeType: rec.mime, audioBitsPerSecond: 32000 } : undefined);
    recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
    recorder.onstop = () => { const ms = Date.now() - started; if (ms >= 800 && chunks.length) sendPart(index, new Blob(chunks, { type: recorder.mimeType || rec.mime || 'audio/webm' }), ms); };
    recorder.start();
    rec.recorder = recorder;
    clearTimeout(rec.partTimer);
    rec.partTimer = setTimeout(() => { if (recorder.state === 'recording') { recorder.stop(); if (!rec.paused && !rec.finishing) startPart(); } }, PART_MS);
  }
  function sendPart(index, blob, ms) {
    rec.pending += 1; paintStatus();
    rec.queue = rec.queue.then(async () => {
      try {
        const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1] || ''); reader.onerror = reject; reader.readAsDataURL(blob); });
        const result = await api(`/api/academy/rehearsals/${encodeURIComponent(m.current.id)}/audio`, { method: 'POST', body: { index, audioBase64: data, mimeType: blob.type, durationMs: Math.min(ms, 61000) } });
        m.current = result.rehearsal;
      } catch (err) { rec.failed += 1; m.error = `Part ${index + 1} could not be transcribed (${err.message}). You can add anything missing to the transcript before the critique.`; }
      rec.pending -= 1; paintStatus();
    });
  }
  async function startPresenting() {
    if (!supported()) { m.error = 'This browser cannot record audio. Use a current version of Chrome or Safari, or type what you would say.'; m.typing = true; paint(); return; }
    try { rec.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { m.error = 'Microphone access was blocked. Allow the microphone for this site, or type what you would say instead.'; paint(); return; }
    rec.mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((type) => MediaRecorder.isTypeSupported?.(type)) || '';
    Object.assign(rec, { index: 0, startedAt: Date.now(), pausedMs: 0, paused: false, finishing: false, failed: 0, queue: Promise.resolve(), pending: 0 });
    m.step = 'presenting'; m.error = ''; paint();
    startPart();
    rec.tick = setInterval(paintStatus, 500);
  }
  function togglePause() {
    if (rec.paused) { rec.pausedMs += Date.now() - rec.pauseAt; rec.paused = false; startPart(); }
    else { rec.paused = true; rec.pauseAt = Date.now(); clearTimeout(rec.partTimer); if (rec.recorder?.state === 'recording') rec.recorder.stop(); }
    paint();
  }
  async function finishPresenting() {
    rec.finishing = true; clearTimeout(rec.partTimer); clearInterval(rec.tick);
    if (rec.paused) { rec.pausedMs += Date.now() - rec.pauseAt; rec.paused = false; }
    if (rec.recorder?.state === 'recording') rec.recorder.stop();
    rec.stream?.getTracks().forEach((track) => track.stop()); rec.stream = null;
    m.step = 'transcribing'; paint();
    await new Promise((resolve) => setTimeout(resolve, 300));
    await rec.queue;
    m.step = 'review'; m.edited = null; paint();
  }
  function stopEverything() {
    clearTimeout(rec.partTimer); clearInterval(rec.tick); rec.finishing = true;
    try { if (rec.recorder?.state === 'recording') rec.recorder.stop(); } catch {}
    rec.stream?.getTracks().forEach((track) => track.stop()); rec.stream = null;
  }

  // ---- actions ----
  async function create(typing) {
    await run(async () => {
      const result = await api('/api/academy/rehearsals', { method: 'POST', body: { ...setup, title: setup.title.trim() } });
      m.current = result.rehearsal; m.list = [summary(result.rehearsal), ...(m.list || [])];
    });
    if (m.error) return;
    if (typing) { m.step = 'presenting'; m.typing = true; paint(); } else { m.typing = false; await startPresenting(); }
  }
  const summary = (r) => ({ id: r.id, title: r.title, audience: r.audience, seconds: r.delivery?.seconds || 0, hasDelivery: Boolean(r.delivery?.text), hasCritique: Boolean(r.critique), updatedAt: r.updatedAt, createdAt: r.createdAt });
  async function saveTyped() {
    const minutes = Number(m.typedMinutes);
    await run(async () => {
      const result = await api(`/api/academy/rehearsals/${encodeURIComponent(m.current.id)}/delivery`, { method: 'PUT', body: { text: m.typed, ...(minutes > 0 ? { seconds: Math.round(minutes * 60) } : {}) } });
      m.current = result.rehearsal; m.step = 'review'; m.typing = false; m.edited = null;
    });
  }
  async function critique() {
    await run(async () => {
      if (m.edited !== null && m.edited !== m.current.delivery?.text) m.current = (await api(`/api/academy/rehearsals/${encodeURIComponent(m.current.id)}/delivery`, { method: 'PUT', body: { text: m.edited } })).rehearsal;
      m.notice = 'Your audience is reviewing the presentation…'; paint();
      m.current = (await api(`/api/academy/rehearsals/${encodeURIComponent(m.current.id)}/critique`, { method: 'POST', body: {} })).rehearsal;
      m.step = 'critique'; m.edited = null; m.notice = '';
      const i = (m.list || []).findIndex((r) => r.id === m.current.id); if (i >= 0) m.list[i] = summary(m.current);
      window.dispatchEvent(new Event('academy-usage-changed'));
    });
    m.notice = '';
  }
  async function startQa(how) {
    if (!core.getState().settings?.keyConfigured) { core.openSettings(); return; }
    core.busy(true, 'Preparing your Q&A panel…', 'The panel has your slides, what you said and the likely questions.');
    try {
      const result = await api(`/api/academy/rehearsals/${encodeURIComponent(m.current.id)}/qa`, { method: 'POST', body: { ...qa, requestId: core.requestId() } });
      core.updateEnvelope(result); core.renderSession(); core.showView('session');
      window.AcademyFeatures?.onSessionStarted?.();
      if (how === 'voice') setTimeout(() => document.getElementById('dial-call')?.click(), 0);
      else document.getElementById('message-input')?.focus({ preventScroll: true });
    } catch (err) { m.error = err.message; paint(); }
    finally { core.busy(false); }
  }
  async function open(id) {
    await run(async () => {
      m.current = (await api(`/api/academy/rehearsals/${encodeURIComponent(id)}`)).rehearsal;
      m.step = m.current.critique ? 'critique' : m.current.delivery?.text ? 'review' : 'presenting';
      m.typing = m.step === 'presenting'; m.edited = null;
    });
  }
  function again() {
    const r = m.current;
    Object.assign(setup, { title: r.title, audience: [...r.audience], documentIds: [...(r.documentIds || [])], rubricDocumentIds: [...(r.rubricDocumentIds || [])], rubricText: r.rubricText || '', timeLimitMinutes: r.timeLimitMinutes });
    m.current = null; m.step = 'setup'; paint();
  }
  function downloadCritique() {
    const r = m.current, c = r.critique; if (!c) return;
    const lines = [`# ${r.title}`, `Audience: ${r.audience.map((a) => AUDIENCES.find(([id]) => id === a)?.[1] || a).join(', ')}`, '', '## Summary', c.summary, '', '## How this audience would react', c.audienceReaction, '', `## ${c.rubricSource === 'supplied' ? 'Against your rubric' : 'Against general presentation criteria'}`,
      ...c.rubric.flatMap((x) => [`**${x.criterion}: ${LEVEL_TEXT[x.level] || x.level}**`, `- Evidence: ${x.evidence}`, `- Improve: ${x.improve}`, '']),
      '## What worked', ...c.strengths.map((x) => `- ${x}`), '', '## What to improve first', ...c.improvements.flatMap((x, i) => [`${i + 1}. **${AREA_TEXT[x.area] || x.area}:** ${x.issue}`, `- ${x.suggestion}`, ...(x.example ? [`- Example: ${x.example}`] : [])]), '',
      ...(c.slideNotes.length ? ['## Slide notes', ...c.slideNotes.map((x) => `- **${x.slide}:** ${x.note}`), ''] : []), '## Questions to prepare for', ...c.likelyQuestions.map((x) => `- ${x}`), '', 'Practice feedback from AI Sales Academy. Not a grade.'];
    window.AcademyDocExport?.downloadDocx(`${r.title} – rehearsal critique`, lines.join('\n'));
  }

  // ---- rendering ----
  function docPicker(listName, max, preferKinds) {
    if (m.docs === null) return '<p class="sx-hint">Loading your documents…</p>';
    const chosen = setup[listName], sorted = [...m.docs.filter((d) => preferKinds.includes(d.kind)), ...m.docs.filter((d) => !preferKinds.includes(d.kind))].slice(0, 12);
    if (!sorted.length) return '<p class="sx-hint">No saved documents yet. Upload one below.</p>';
    return `<div class="sx-docs">${sorted.map((d) => { const on = chosen.includes(d.id), full = !on && chosen.length >= max; return `<button type="button" class="sx-doc" data-rh="doc" data-list="${listName}" data-value="${h(d.id)}" aria-pressed="${on}"${full ? ' disabled' : ''}><span class="sx-doc-check" aria-hidden="true">${on ? '✓' : ''}</span><span><strong>${h(d.title)}</strong><small>${h(KIND_TEXT[d.kind] || 'Document')}</small></span></button>`; }).join('')}</div>`;
  }
  function uploader(kind, label) {
    return `<div class="sx-upload"><label class="button button-secondary sx-upload-button"><input type="file" data-rh-upload="${kind}" accept=".docx,.pptx,.pdf,.txt,.md,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation" hidden${m.busy ? ' disabled' : ''}>${h(label)}</label><span class="sx-hint">Word, PowerPoint, PDF or text, up to 3 MB. Only the text is kept.</span></div>`;
  }
  function setupView() {
    const ready = setup.title.trim().length > 1 && setup.audience.length;
    const past = (m.list || []).slice(0, 6);
    return `<div class="panel sx-setup">
      <div class="studio-step"><p class="studio-step-label">1. Your presentation</p><div class="field"><label for="rh-title">Title or topic</label><input id="rh-title" maxlength="200" value="${h(setup.title)}" placeholder="e.g. Reducing food waste in university dining halls"></div></div>
      <div class="studio-step"><p class="studio-step-label">2. Who are you presenting to?</p><p class="sx-help">Choose one or more. The main audience asks most of the questions; classmates add the occasional simpler one.</p>${pills('audience', AUDIENCES, (id) => setup.audience.includes(id))}</div>
      <div class="studio-step"><p class="studio-step-label">3. Your slides or notes <span class="field-optional">recommended</span></p><p class="sx-help">The audience follows along with these, and the critique can comment slide by slide. Up to 3.</p>${docPicker('documentIds', 3, ['presentation'])}${uploader('presentation', 'Upload slides or notes')}</div>
      <div class="studio-step"><p class="studio-step-label">4. Your rubric or guidelines <span class="field-optional">optional</span></p><p class="sx-help">Add what your professor, competition or investor gave you. The critique uses its criteria, in its wording. Up to 2.</p>${docPicker('rubricDocumentIds', 2, ['rubric'])}${uploader('rubric', 'Upload a rubric or guidelines')}
        <div class="field"><label for="rh-rubric">Or paste the criteria</label><textarea id="rh-rubric" rows="3" maxlength="6000" placeholder="e.g. 10 minutes max. Clear research question. Method justified. Findings supported by data. Professional slides.">${h(setup.rubricText)}</textarea></div></div>
      <div class="studio-step"><p class="studio-step-label">5. Time limit</p>${pills('limit', LIMITS, (id) => setup.timeLimitMinutes === id)}</div>
      <p class="ws-privacy" role="note"><strong>Privacy:</strong> while you present, your voice is sent to Google in short parts to be written down, and isn’t stored. Your slides, rubric and transcript are sent to the AI for the critique. Leave out anything you wouldn’t want shared.</p>
      ${m.notice ? `<p class="sx-notice" role="status">${h(m.notice)}</p>` : ''}${m.error ? `<p class="inline-error" role="alert">${h(m.error)}</p>` : ''}
      <div class="sx-start"><button type="button" class="button button-primary" data-rh="present"${!ready || m.busy ? ' disabled' : ''}>Start presenting</button><button type="button" class="button button-secondary" data-rh="type"${!ready || m.busy ? ' disabled' : ''}>Type or paste it instead</button>${ready ? '' : '<span class="sx-hint">Add your topic to start.</span>'}</div>
      <p class="sx-hint sx-limit">The critique is practice feedback against your rubric. It is not a grade, an admissions decision or an investment decision.</p>
    </div>
    ${past.length ? `<section class="panel rh-past"><h2>Your rehearsals</h2><ul>${past.map((r) => `<li><button type="button" class="rh-past-item" data-rh="open" data-value="${h(r.id)}"><strong>${h(r.title)}</strong><span>${h(new Date(r.updatedAt || r.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))}${r.seconds ? ` · ${clock(r.seconds)}` : ''} · ${r.hasCritique ? 'Critique ready' : r.hasDelivery ? 'Ready for critique' : 'Not presented yet'}</span></button></li>`).join('')}</ul></section>` : ''}`;
  }
  function presentingView() {
    const r = m.current;
    if (m.typing) return `<div class="panel sx-setup"><p class="eyebrow">${h(r.title)}</p><h2 class="rh-h2">Type or paste what you would say</h2><p class="sx-help">Write it the way you would say it out loud, or paste your script. Speaking pace can only be measured when you present by voice.</p>
      <div class="field"><label for="rh-typed">Your presentation</label><textarea id="rh-typed" rows="14" maxlength="40000">${h(m.typed)}</textarea></div>
      <div class="field rh-minutes"><label for="rh-minutes">How long would it take? <span class="field-optional">minutes, optional</span></label><input id="rh-minutes" type="number" min="1" max="45" step="1" value="${h(m.typedMinutes)}"></div>
      ${m.error ? `<p class="inline-error" role="alert">${h(m.error)}</p>` : ''}
      <div class="sx-start"><button type="button" class="button button-primary" data-rh="save-typed"${m.busy ? ' disabled' : ''}>Continue</button>${supported() ? '<button type="button" class="button button-secondary" data-rh="present-now">Present by voice instead</button>' : ''}</div></div>`;
    const limit = r.timeLimitMinutes ? r.timeLimitMinutes * 60 : null;
    return `<div class="panel rh-stage" aria-live="off"><p class="eyebrow">Presenting to ${h(r.audience.map((a) => AUDIENCES.find(([id]) => id === a)?.[1] || a).join(' and '))}</p><h2 class="rh-h2">${h(r.title)}</h2>
      <div class="rh-clock"><span id="rh-time">${clock(elapsed())}</span>${limit ? `<small>of ${clock(limit)}</small>` : ''}</div>
      <p class="rh-state" id="rh-state">${rec.paused ? 'Paused. Your audience is waiting.' : 'Your audience is listening silently. Present as you would in the room.'}</p>
      <p class="sx-hint" id="rh-parts" role="status"></p>
      <div class="sx-start rh-controls"><button type="button" class="button button-primary" data-rh="finish">I’ve finished presenting</button><button type="button" class="button button-secondary" data-rh="pause">${rec.paused ? 'Resume' : 'Pause'}</button></div>
      ${m.error ? `<p class="inline-error" role="alert">${h(m.error)}</p>` : ''}</div>`;
  }
  function paintStatus() {
    const time = root?.querySelector('#rh-time'), parts = root?.querySelector('#rh-parts');
    if (time) {
      time.textContent = clock(elapsed());
      const limit = m.current?.timeLimitMinutes ? m.current.timeLimitMinutes * 60 : null;
      time.parentElement.dataset.over = String(Boolean(limit && elapsed() > limit));
    }
    if (parts) parts.textContent = rec.pending ? `Writing down part ${rec.index - rec.pending + 1}…` : m.current?.delivery?.segments?.length ? `${m.current.delivery.segments.length} ${m.current.delivery.segments.length === 1 ? 'part' : 'parts'} written down so far.` : '';
  }
  function statsLine(stats) {
    const items = [stats.source === 'voice' && stats.seconds ? `Length ${clock(stats.seconds)}${stats.timeLimitMinutes ? ` (limit ${stats.timeLimitMinutes} min${stats.overTimeSeconds ? `, ${clock(stats.overTimeSeconds)} over` : ''})` : ''}` : stats.seconds ? `About ${Math.round(stats.seconds / 60)} min (your estimate)` : null, `${stats.words} words`, stats.wordsPerMinute ? `${stats.wordsPerMinute} words a minute${stats.wordsPerMinute > 170 ? ' (fast)' : stats.wordsPerMinute < 110 ? ' (slow)' : ''}` : null, `${stats.fillerWords} filler ${stats.fillerWords === 1 ? 'word' : 'words'} (um, uh, you know…)`].filter(Boolean);
    return `<ul class="rh-stats">${items.map((x) => `<li>${h(x)}</li>`).join('')}</ul>`;
  }
  function reviewView() {
    const r = m.current, text = m.edited ?? r.delivery?.text ?? '';
    return `<div class="panel sx-setup"><p class="eyebrow">${h(r.title)}</p><h2 class="rh-h2">Check what you said</h2>${statsLine(r.stats || {})}
      <p class="sx-help">This is what the AI heard. Fix anything that was mis-heard or missed, then ask for your critique.${rec.failed ? ' Some parts could not be written down, so add what’s missing.' : ''}</p>
      <div class="field"><label for="rh-transcript">Transcript</label><textarea id="rh-transcript" rows="14" maxlength="40000">${h(text)}</textarea></div>
      ${m.notice ? `<p class="sx-notice" role="status">${h(m.notice)}</p>` : ''}${m.error ? `<p class="inline-error" role="alert">${h(m.error)}</p>` : ''}
      <div class="sx-start"><button type="button" class="button button-primary" data-rh="critique"${m.busy || text.trim().length < 20 ? ' disabled' : ''}>Get my critique</button><button type="button" class="button button-secondary" data-rh="redo"${m.busy ? ' disabled' : ''}>Present again</button></div></div>`;
  }
  function critiqueView() {
    const r = m.current, c = r.critique;
    return `<div class="rh-critique">
      <section class="panel rh-summary"><p class="eyebrow">Critique · ${h(r.audience.map((a) => AUDIENCES.find(([id]) => id === a)?.[1] || a).join(' and '))}</p><h2 class="rh-h2">${h(r.title)}</h2><p>${h(c.summary)}</p>${statsLine(r.stats || {})}<p class="rh-reaction"><strong>How this audience would react:</strong> ${h(c.audienceReaction)}</p></section>
      <section class="panel"><h2>${c.rubricSource === 'supplied' ? 'Against your rubric' : 'Against general presentation criteria'}</h2>${c.rubricSource === 'general' ? '<p class="sx-hint">Add your professor’s rubric next time to be critiqued against its own criteria.</p>' : ''}
        <ul class="rh-rubric">${c.rubric.map((x) => `<li data-level="${h(x.level)}"><div class="rh-rubric-head"><strong>${h(x.criterion)}</strong><span class="rh-level">${h(LEVEL_TEXT[x.level] || x.level)}</span></div>${x.evidence ? `<p><span class="rh-k">Evidence</span> ${h(x.evidence)}</p>` : ''}${x.improve ? `<p><span class="rh-k">Improve</span> ${h(x.improve)}</p>` : ''}</li>`).join('')}</ul></section>
      <div class="rh-two"><section class="panel"><h2>What worked</h2><ul class="rh-list">${c.strengths.map((x) => `<li>${h(x)}</li>`).join('') || '<li>Nothing specific was noted.</li>'}</ul></section>
        <section class="panel"><h2>Questions to prepare for</h2><ul class="rh-list">${c.likelyQuestions.map((x) => `<li>${h(x)}</li>`).join('')}</ul></section></div>
      <section class="panel"><h2>What to improve first</h2><ol class="rh-improve">${c.improvements.map((x) => `<li><p><span class="rh-area">${h(AREA_TEXT[x.area] || x.area)}</span> ${h(x.issue)}</p><p>${h(x.suggestion)}</p>${x.example ? `<p class="rh-example">${h(x.example)}</p>` : ''}</li>`).join('')}</ol></section>
      ${c.slideNotes.length ? `<section class="panel"><h2>Slide by slide</h2><ul class="rh-list">${c.slideNotes.map((x) => `<li><strong>${h(x.slide)}:</strong> ${h(x.note)}</li>`).join('')}</ul></section>` : ''}
      <section class="panel rh-next"><h2>Now take the questions</h2><p class="sx-help">The panel has your slides, what you said and the questions above.</p>
        <div class="sx-row"><div><p class="studio-step-label">Panel style</p>${pills('attitude', STYLES, (id) => qa.attitude === id)}</div><div><p class="studio-step-label">Difficulty</p>${pills('difficulty', LEVELS, (id) => qa.difficulty === id)}</div></div>
        ${m.error ? `<p class="inline-error" role="alert">${h(m.error)}</p>` : ''}
        <div class="sx-start"><button type="button" class="button button-primary" data-rh="qa-voice">Start voice Q&amp;A</button><button type="button" class="button button-secondary" data-rh="qa-text">Q&amp;A in text</button><button type="button" class="button button-secondary" data-rh="download">Download critique (Word)</button><button type="button" class="text-button" data-rh="again">Rehearse again</button><button type="button" class="text-button" data-rh="back">All rehearsals</button></div>
        <p class="sx-hint sx-limit">Practice feedback, not a grade. Check it against your own judgment and your professor’s guidance.</p></section>
    </div>`;
  }
  function paint() {
    if (!root?.isConnected) return;
    const focusId = document.activeElement?.id, pos = document.activeElement?.selectionStart;
    root.innerHTML = m.step === 'setup' ? setupView() : m.step === 'presenting' ? presentingView() : m.step === 'transcribing' ? '<div class="panel rh-stage"><h2 class="rh-h2">Writing down the last part…</h2><p class="sx-help">This takes a few seconds.</p></div>' : m.step === 'review' ? reviewView() : critiqueView();
    if (focusId) { const el = root.querySelector(`#${CSS.escape(focusId)}`); if (el) { el.focus(); if (typeof pos === 'number' && el.setSelectionRange) try { el.setSelectionRange(pos, pos); } catch {} } }
    paintStatus();
  }

  function bind(container) {
    container.addEventListener('input', (event) => {
      const id = event.target.id, value = event.target.value;
      if (id === 'rh-title') { setup.title = value; const ready = value.trim().length > 1 && setup.audience.length; container.querySelectorAll('[data-rh="present"],[data-rh="type"]').forEach((b) => { b.disabled = !ready || m.busy; }); }
      else if (id === 'rh-rubric') setup.rubricText = value;
      else if (id === 'rh-typed') m.typed = value;
      else if (id === 'rh-minutes') m.typedMinutes = value;
      else if (id === 'rh-transcript') { m.edited = value; const b = container.querySelector('[data-rh="critique"]'); if (b) b.disabled = m.busy || value.trim().length < 20; }
    });
    container.addEventListener('change', (event) => { const kind = event.target.dataset?.rhUpload; if (kind && event.target.files?.[0]) upload(event.target.files[0], kind); });
    container.addEventListener('click', (event) => {
      const button = event.target.closest('[data-rh]'); if (!button || button.disabled) return;
      const action = button.dataset.rh, value = button.dataset.value;
      if (action === 'audience') { setup.audience = setup.audience.includes(value) ? setup.audience.filter((a) => a !== value) : [...setup.audience, value]; if (!setup.audience.length) setup.audience = [value]; }
      else if (action === 'limit') setup.timeLimitMinutes = value ? Number(value) : null;
      else if (action === 'doc') { const list = button.dataset.list, max = list === 'rubricDocumentIds' ? 2 : 3; setup[list] = setup[list].includes(value) ? setup[list].filter((x) => x !== value) : [...setup[list], value].slice(0, max); }
      else if (action === 'attitude' || action === 'difficulty') qa[action] = value;
      else if (action === 'present') { create(false); return; }
      else if (action === 'type') { create(true); return; }
      else if (action === 'present-now') { m.typing = false; startPresenting(); return; }
      else if (action === 'save-typed') { saveTyped(); return; }
      else if (action === 'pause') { togglePause(); return; }
      else if (action === 'finish') { finishPresenting(); return; }
      else if (action === 'critique') { critique(); return; }
      else if (action === 'redo') { again(); create(false); return; }
      else if (action === 'qa-voice' || action === 'qa-text') { startQa(action === 'qa-voice' ? 'voice' : 'text'); return; }
      else if (action === 'download') { downloadCritique(); return; }
      else if (action === 'again') { again(); return; }
      else if (action === 'back') { m.current = null; m.step = 'setup'; m.error = ''; load(); return; }
      else if (action === 'open') { open(value); return; }
      else return;
      m.notice = ''; paint();
      container.querySelector(`[data-rh="${action}"][data-value="${CSS.escape(value ?? '')}"]`)?.focus();
    });
  }

  /** Render into the Presentation page. Keeps its place (and any recording) when the page re-renders. */
  function mount(container) {
    if (!container) return;
    root = container;
    if (!container.dataset.bound) { bind(container); container.dataset.bound = '1'; }
    paint();
    if (m.list === null || m.step === 'setup') load();
  }
  window.addEventListener('hashchange', () => { if (m.step === 'presenting' && !m.typing && !location.hash.startsWith('#/prep/presentation')) { stopEverything(); m.step = 'review'; } });
  window.AcademyRehearsal = Object.freeze({ mount });
})();
