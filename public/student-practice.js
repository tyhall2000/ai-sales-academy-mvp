/* Interviews & presentations → Interview practice and Presentation Q&A.
   A short setup (choice cards and pills, no dropdowns) with the learner's own
   materials: a job or program description, a resume, or a slide deck (saved to
   "Your documents", so only the extracted text is kept) and pasted notes. It
   then starts the same call studio as sales practice, by voice or in text. */
(function installStudentPractice() {
  'use strict';
  const core = window.AcademyCore;
  const content = document.getElementById('student-content');
  if (!core || !content) return;
  const h = core.escapeHTML;
  const MAX_DOCS = 3;
  const TRACKS = {
    interview: {
      eyebrow: 'Interviews & presentations', title: 'Interview practice',
      lead: 'Rehearse a job, internship or program interview with an AI interviewer that asks about your background and follows up the way real interviewers do.',
      noun: 'interview', start: 'Start voice interview',
      kinds: ['job_description', 'resume'],
    },
    presentation: {
      eyebrow: 'Interviews & presentations', title: 'Presentation rehearsal',
      lead: 'Present to an AI professor, investor or panel, get a critique against your rubric, then practise the Q&A. Or go straight to the questions.',
      noun: 'Q&A', start: 'Start voice Q&A',
      kinds: ['presentation'],
    },
  };
  const INTERVIEW_TYPES = [
    ['job', 'Job interview', 'A role you’re applying for'],
    ['internship', 'Internship', 'A student or early-career placement'],
    ['program', 'School or program', 'Admissions, scholarship or selection panel'],
  ];
  const AUDIENCES = ['Classmates and teacher', 'Professors or examiners', 'Industry experts', 'Judges or investors'];
  const STYLES = {
    interview: [['friendly', 'Warm'], ['neutral', 'Neutral'], ['skeptical', 'Tough']],
    presentation: [['friendly', 'Supportive'], ['neutral', 'Neutral'], ['skeptical', 'Challenging']],
  };
  const LEVELS = [['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']];
  const blank = () => ({ callType: 'job', role: '', organisation: '', topic: '', audience: AUDIENCES[0], notes: '', documentIds: [], attitude: 'neutral', difficulty: 'intermediate' });
  const forms = { interview: blank(), presentation: { ...blank(), callType: 'qa' } };
  let track = 'interview', docs = null, busy = false, error = '', notice = '', presentationMode = 'rehearsal';

  const form = () => forms[track];
  const kindLabel = { job_description: 'Job or program description', resume: 'Resume', presentation: 'Presentation', sop: 'SOP', script: 'Script', call_plan: 'Call plan', offer: 'Offer', playbook: 'Playbook' };
  function guessKind(name) {
    if (track === 'presentation') return 'presentation';
    return /resume|résumé|\bcv\b|curriculum/i.test(name) ? 'resume' : 'job_description';
  }

  async function loadDocs() {
    try { docs = (await core.api('/api/academy/documents')).documents || []; }
    catch (err) { docs = []; error = err.message; }
    render();
  }
  function readFile(file) {
    if (file.size > 3 * 1024 * 1024) return Promise.reject(new Error('Upload a file of 3 MB or less, or paste the text instead.'));
    return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1] || ''); reader.onerror = () => reject(new Error('That file could not be read.')); reader.readAsDataURL(file); });
  }
  async function upload(file) {
    busy = true; error = ''; notice = `Reading ${file.name}…`; render();
    try {
      const body = { title: file.name.replace(/\.[^.]+$/, '').slice(0, 120) || 'My document', kind: guessKind(file.name), file: { name: file.name, type: file.type, data: await readFile(file) } };
      const result = await core.api('/api/academy/documents', { method: 'POST', body });
      docs = result.documents || docs;
      const f = form();
      if (result.document?.id && f.documentIds.length < MAX_DOCS) f.documentIds.push(result.document.id);
      notice = result.document?.truncated ? `Added “${result.document.title}”. It’s long, so the first 20,000 characters were kept.` : `Added “${result.document?.title || file.name}”.`;
    } catch (err) { error = err.message; notice = ''; }
    busy = false; render();
  }

  function pills(name, options, value) {
    return `<div class="studio-pills" role="group">${options.map(([id, label]) => `<button type="button" class="studio-pill" data-sx="${name}" data-value="${h(id)}" aria-pressed="${value === id}">${h(label)}</button>`).join('')}</div>`;
  }
  function docList() {
    const f = form(), info = TRACKS[track];
    if (docs === null) return '<p class="sx-hint">Loading your documents…</p>';
    const relevant = docs.filter((d) => info.kinds.includes(d.kind)), others = docs.filter((d) => !info.kinds.includes(d.kind));
    const card = (d) => {
      const on = f.documentIds.includes(d.id), full = !on && f.documentIds.length >= MAX_DOCS;
      return `<button type="button" class="sx-doc" data-sx="doc" data-value="${h(d.id)}" aria-pressed="${on}"${full ? ' disabled' : ''}><span class="sx-doc-check" aria-hidden="true">${on ? '✓' : ''}</span><span><strong>${h(d.title)}</strong><small>${h(kindLabel[d.kind] || 'Document')}${d.characters ? ` · ${d.characters < 1000 ? `${d.characters} characters` : `${Math.round(d.characters / 1000)}k characters`}` : ''}</small></span></button>`;
    };
    const shown = [...relevant, ...others].slice(0, 12);
    return `${shown.length ? `<div class="sx-docs">${shown.map(card).join('')}</div>` : `<p class="sx-hint">No saved documents yet. Upload one below.</p>`}
      ${f.documentIds.length >= MAX_DOCS ? `<p class="sx-hint">You can use up to ${MAX_DOCS} documents in one practice.</p>` : ''}`;
  }

  function render() {
    const info = TRACKS[track], f = form(), interview = track === 'interview';
    document.getElementById('student-eyebrow').textContent = info.eyebrow;
    document.getElementById('student-title').textContent = info.title;
    document.getElementById('student-lead').textContent = info.lead;
    const ready = interview ? f.role.trim().length > 1 : f.topic.trim().length > 1;
    const modes = interview ? '' : `<div class="studio-modes sx-modes" role="tablist" aria-label="Presentation practice">${[['rehearsal', 'Full rehearsal', 'Present, get a critique, then Q&A'], ['qa', 'Q&A only', 'Jump straight to the questions']].map(([id, label, hint]) => `<button type="button" role="tab" data-sx="mode" data-value="${id}" aria-selected="${presentationMode === id}" tabindex="${presentationMode === id ? 0 : -1}"><strong>${h(label)}</strong><span>${h(hint)}</span></button>`).join('')}</div>`;
    if (!interview && presentationMode === 'rehearsal') {
      content.innerHTML = `${modes}<div id="rehearsal-root"></div>`;
      window.AcademyRehearsal?.mount(document.getElementById('rehearsal-root'));
      return;
    }
    content.innerHTML = `${modes}<div class="panel sx-setup">
      ${interview ? `<div class="studio-step"><p class="studio-step-label">1. What are you preparing for?</p><div class="sx-choice" role="group" aria-label="Interview type">${INTERVIEW_TYPES.map(([id, label, hint]) => `<button type="button" class="studio-choice-card" data-sx="callType" data-value="${id}" aria-pressed="${f.callType === id}"><strong>${h(label)}</strong><span>${h(hint)}</span></button>`).join('')}</div></div>
      <div class="studio-step"><p class="studio-step-label">2. The role or program</p><div class="sx-fields">
        <div class="field"><label for="sx-role">${f.callType === 'program' ? 'Program, school or scholarship' : 'Role or position'}</label><input id="sx-role" maxlength="160" value="${h(f.role)}" placeholder="${f.callType === 'program' ? 'e.g. BSc Computer Science, Honors College' : f.callType === 'internship' ? 'e.g. Summer marketing intern' : 'e.g. Junior account manager'}"></div>
        <div class="field"><label for="sx-org">Organisation <span class="field-optional">optional</span></label><input id="sx-org" maxlength="120" value="${h(f.organisation)}" placeholder="A real or fictional name"></div></div></div>`
      : `<div class="studio-step"><p class="studio-step-label">1. Your presentation</p><div class="field"><label for="sx-topic">Title or topic</label><input id="sx-topic" maxlength="200" value="${h(f.topic)}" placeholder="e.g. Reducing food waste in university dining halls"></div></div>
      <div class="studio-step"><p class="studio-step-label">2. Who will be asking questions?</p>${pills('audience', AUDIENCES.map((a) => [a, a]), f.audience)}</div>`}
      <div class="studio-step"><p class="studio-step-label">3. Your materials <span class="field-optional">recommended</span></p>
        <p class="sx-help">${interview ? 'Choose the job or program description and your resume, so the interviewer asks about this role and your real experience.' : 'Choose your slides or notes, so the questions are about what you actually presented.'} Select up to ${MAX_DOCS}.</p>
        ${docList()}
        <div class="sx-upload"><label class="button button-secondary sx-upload-button"><input type="file" id="sx-file" accept=".docx,.pptx,.pdf,.txt,.md,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation" hidden${busy ? ' disabled' : ''}>Upload ${interview ? 'a description or resume' : 'slides or notes'}</label><span class="sx-hint">Word, PowerPoint, PDF or text, up to 3 MB. Only the text is kept, as one of your saved documents.</span></div>
        <div class="field"><label for="sx-notes">Or paste notes <span class="field-optional">optional</span></label><textarea id="sx-notes" rows="4" maxlength="6000" placeholder="${interview ? 'Key points from the job posting, your strongest examples, anything you want them to ask about…' : 'Your main claims, data and sources, or the parts you expect to be challenged on…'}">${h(f.notes)}</textarea></div>
        <p class="ws-privacy" role="note"><strong>Privacy:</strong> your materials are sent to the AI provider to run this practice. Leave out contact details, ID numbers and anything you would not want shared.</p>
      </div>
      <div class="studio-step sx-row"><div><p class="studio-step-label">4. ${interview ? 'Interviewer style' : 'Audience style'}</p>${pills('attitude', STYLES[track], f.attitude)}</div><div><p class="studio-step-label">Difficulty</p>${pills('difficulty', LEVELS, f.difficulty)}</div></div>
      ${notice ? `<p class="sx-notice" role="status">${h(notice)}</p>` : ''}
      ${error ? `<p class="inline-error" role="alert">${h(error)}</p>` : ''}
      <div class="sx-start"><button type="button" class="button button-primary" data-sx="start" data-value="voice"${!ready || busy ? ' disabled' : ''}>${h(info.start)}</button><button type="button" class="button button-secondary" data-sx="start" data-value="text"${!ready || busy ? ' disabled' : ''}>Practise in text</button>
        ${ready ? '' : `<span class="sx-hint">${interview ? 'Add the role or program to start.' : 'Add your presentation topic to start.'}</span>`}</div>
      <p class="sx-hint sx-limit">Feedback is practice coaching on your answers. It is not a hiring, admissions or grading decision.</p>
    </div>`;
  }

  function contextFor() {
    const f = form();
    if (track === 'interview') {
      const label = INTERVIEW_TYPES.find(([id]) => id === f.callType)?.[1] || 'Interview';
      const role = f.role.trim(), org = f.organisation.trim();
      return {
        offer: `${label}: ${role}${org ? ` at ${org}` : ''}`.slice(0, 600),
        buyer: (f.callType === 'program' ? `Admissions or selection panel for ${role}` : `Interviewer for the ${role} position${org ? ` at ${org}` : ''}`).slice(0, 400),
        objective: 'Make a strong first impression, give structured and specific answers, handle tough follow-ups honestly, ask good questions and close with a clear statement of fit.',
      };
    }
    return {
      offer: `Presentation: ${f.topic.trim()}`.slice(0, 600),
      buyer: `${f.audience} asking questions after the presentation`.slice(0, 400),
      objective: 'Understand each question, answer accurately and concisely with evidence, handle challenges and unknowns honestly, and keep the Q&A on track.',
    };
  }
  async function start(how) {
    const state = core.getState();
    if (!state.settings?.keyConfigured) { core.openSettings(); return; }
    const f = form();
    busy = true; error = ''; render();
    core.busy(true, track === 'interview' ? 'Preparing your interviewer…' : 'Preparing your Q&A panel…', 'Reading your materials and planning the questions.');
    try {
      const body = {
        ...contextFor(), market: track, callType: track === 'interview' ? f.callType : 'qa',
        buyerSettings: { attitude: f.attitude, difficulty: f.difficulty, background: '' },
        mode: 'live', stage: 'baseline', requestId: core.requestId(),
        materials: { text: f.notes.trim(), documentIds: f.documentIds.filter((id) => docs?.some((d) => d.id === id)) },
      };
      const result = await core.api('/api/sessions', { method: 'POST', body });
      core.updateEnvelope(result);
      core.renderSession();
      core.showView('session');
      window.AcademyFeatures?.onSessionStarted?.();
      if (how === 'voice') setTimeout(() => document.getElementById('dial-call')?.click(), 0);
      else document.getElementById('message-input')?.focus({ preventScroll: true });
    } catch (err) { error = err.message; }
    finally { core.busy(false); busy = false; if (core.getState().view === 'student') render(); }
  }

  content.addEventListener('input', (event) => {
    const f = form(), id = event.target.id;
    if (id === 'sx-role') f.role = event.target.value;
    else if (id === 'sx-org') f.organisation = event.target.value;
    else if (id === 'sx-topic') f.topic = event.target.value;
    else if (id === 'sx-notes') { f.notes = event.target.value; return; }
    else return;
    const ready = track === 'interview' ? f.role.trim().length > 1 : f.topic.trim().length > 1;
    for (const button of content.querySelectorAll('[data-sx="start"]')) button.disabled = !ready || busy;
  });
  content.addEventListener('change', (event) => {
    if (event.target.id === 'sx-file' && event.target.files?.[0]) upload(event.target.files[0]);
  });
  content.addEventListener('click', (event) => {
    const button = event.target.closest('[data-sx]'); if (!button || button.disabled) return;
    const f = form(), action = button.dataset.sx, value = button.dataset.value;
    if (action === 'start') { start(value); return; }
    if (action === 'mode') { presentationMode = value === 'qa' ? 'qa' : 'rehearsal'; error = ''; notice = ''; render(); content.querySelector(`[data-sx="mode"][data-value="${presentationMode}"]`)?.focus(); return; }
    if (action === 'doc') { f.documentIds = f.documentIds.includes(value) ? f.documentIds.filter((id) => id !== value) : [...f.documentIds, value].slice(0, MAX_DOCS); }
    else if (['callType', 'audience', 'attitude', 'difficulty'].includes(action)) f[action] = value;
    else return;
    notice = ''; render();
    content.querySelector(`[data-sx="${action}"][data-value="${CSS.escape(value)}"]`)?.focus();
  });

  async function open(which) {
    track = TRACKS[which] ? which : 'interview';
    error = ''; notice = '';
    render();
    core.showView('student');
    await loadDocs();
  }
  core.addViews({ student: 'Interview and presentation practice' });
  window.AcademyStudentPractice = Object.freeze({ open });
})();
