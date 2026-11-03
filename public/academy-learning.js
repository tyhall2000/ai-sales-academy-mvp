(function installAcademyLearning() {
  'use strict';
  const core = window.AcademyCore;
  if (!core || !document.getElementById('learning-view')) return;
  const $ = id => document.getElementById(id);
  const tabs = [['profile', 'Profile'], ['assessment', 'Assessment'], ['courses', 'Courses'], ['scenarios', 'Scenarios'], ['library', 'Library'], ['progress', 'Progress'], ['feedback', 'Feedback']];
  const model = { snapshot: null, tab: 'profile', courseId: null, lessonId: null, scenarioId: null, referenceId: null, feedbackSession: null, sessionId: null, loading: false, pending: false, drafts: Object.create(null), operations: Object.create(null) };
  const h = value => core.escapeHTML(String(value ?? '').slice(0, 12000));
  const list = value => Array.isArray(value) ? value : [];
  const data = () => model.snapshot || {};
  const learning = () => data().learning || {};
  const library = () => data().library || {};
  const catalog = () => data().catalog || {};
  const dashboard = () => data().dashboard || {};
  const skills = () => list(catalog().skills).length ? catalog().skills : list(core.getState().skills).map(s => ({ id: s.id, label: s.label || s.name }));
  const skillLabel = id => skills().find(s => s.id === id)?.label || id || 'Mixed skills';
  const label = value => value === 'b2b' ? 'B2B' : value === 'b2c' ? 'B2C' : String(value || '').replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
  const day = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const date = value => { const d = new Date(value); return Number.isFinite(d.getTime()) ? d.toLocaleDateString() : 'Not recorded'; };
  const n = value => Number.isFinite(Number(value)) ? Number(value) : 0;
  const options = (items, selected) => list(items).map(o => `<option value="${h(o.id)}"${o.id === selected ? ' selected' : ''}>${h(o.label)}</option>`).join('');
  const select = (id, name, title, items, selected, blank = false) => `<div class="field"><label for="${id}">${title}</label><select id="${id}" name="${name}"${blank ? ' required' : ''}>${blank ? '<option value="">Choose one</option>' : ''}${options(items, selected)}</select></div>`;
  const field = (id, name, title, value = '', max = 120, required = false, type = 'text') => `<div class="field"><label for="${id}">${title}</label><input id="${id}" name="${name}" type="${type}" value="${h(value)}" maxlength="${max}"${required ? ' required' : ''}></div>`;
  const area = (id, name, title, value = '', max = 1000, required = false, rows = 3) => `<div class="field"><label for="${id}">${title}</label><textarea id="${id}" name="${name}" rows="${rows}" maxlength="${max}"${required ? ' required' : ''}>${h(value)}</textarea></div>`;
  const empty = text => `<p class="al-empty">${h(text)}</p>`;
  const status = text => { $('al-status').textContent = text || ''; };
  const error = err => { $('al-error').textContent = err?.message || String(err || ''); $('al-error').hidden = !err; };
  const safeURL = value => { try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch { return null; } };
  const formValue = (form, key) => new FormData(form).get(key)?.toString() || '';
  function capture() {
    const panel = $(`al-panel-${model.tab}`);
    if (!panel) return;
    const values = model.tab === 'courses' ? { ...(model.drafts.courses || {}) } : Object.create(null);
    for (const input of panel.querySelectorAll('input[id],textarea[id],select[id]')) if (input.id !== 'al-course-picker') values[input.id] = { value: input.value, checked: input.checked };
    model.drafts[model.tab] = values;
  }
  function restore() {
    for (const [id, item] of Object.entries(model.drafts[model.tab] || {})) {
      const input = $(id);
      if (!input || id === 'al-course-picker') continue;
      if (input.type === 'checkbox' || input.type === 'radio') input.checked = item.checked;
      else input.value = item.value;
    }
  }
  function operation(kind, payload) {
    const signature = JSON.stringify(payload);
    if (model.operations[kind]?.signature !== signature) model.operations[kind] = { signature, requestId: core.requestId() };
    return { ...payload, requestId: model.operations[kind].requestId };
  }
  function accept(snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || !snapshot.learning || !snapshot.catalog) return false;
    model.snapshot = snapshot;
    window.AcademyNavigation?.onEnvelope?.();
    if (core.getState().view === 'learning') renderPanel();
    return true;
  }
  async function load() {
    if (model.loading) return;
    capture(); model.loading = true; $('al-refresh').disabled = true; error(''); status('Loading your saved learning data…');
    try { accept(await core.api('/api/academy')); status('Saved learning data loaded.'); }
    catch (err) { error(err); }
    finally { model.loading = false; $('al-refresh').disabled = false; }
  }
  async function mutate(path, body, method = 'POST', message = 'Saved.', button) {
    if (model.pending) return null;
    capture(); model.pending = true; if (button) button.disabled = true; error(''); status('Saving…');
    try {
      const result = await core.api(path, { method, ...(body === undefined ? {} : { body }) });
      accept(result.academy || result); status(message); return result;
    } catch (err) { error(err); return null; }
    finally { model.pending = false; if (button?.isConnected) button.disabled = false; }
  }
  function setTab(name, focus = false) {
    if (!tabs.some(([id]) => id === name)) return;
    capture(); model.tab = name; error(''); status('');
    for (const [id] of tabs) { const active = name === id; $(`al-tab-${id}`).setAttribute('aria-selected', String(active)); $(`al-tab-${id}`).tabIndex = active ? 0 : -1; $(`al-panel-${id}`).hidden = !active; }
    renderPanel(); if (focus) $(`al-tab-${name}`).focus();
    if (core.getState().view === 'learning') window.AcademyNavigation?.onSubsectionChange?.('learning', name);
  }
  async function open(tab = model.tab) { core.rememberDraft(); setTab(tab); core.showView('learning'); if (!model.snapshot) await load(); }
  function profilePanel() {
    const o = learning().onboarding || {}, p = catalog().profileOptions || {};
    return `<div class="al-columns"><form id="al-profile-form" class="panel al-card"><h2>Your learning profile</h2><p class="section-description">This sets your learning context. It does not judge your skill from your job title or experience.</p><div class="al-form-row">${select('al-market', 'market', 'Who do you sell to?', p.markets, o.market, true)}${select('al-role', 'role', 'Your role', p.roles, o.role, true)}</div>${field('al-industry', 'industry', 'Industry or offer category (optional)', o.industry, 120)}${select('al-experience', 'experience', 'Sales experience', p.experiences, o.experience, true)}<fieldset class="al-check-group"><legend>Skills you want to work on</legend>${skills().map(s => `<label><input type="checkbox" name="goals" value="${h(s.id)}"${list(o.goals).includes(s.id) ? ' checked' : ''}>${h(s.label)}</label>`).join('')}</fieldset><div class="field"><label for="al-weekly-goal">Practice calls per week</label><input id="al-weekly-goal" name="weeklyPracticeGoal" type="number" min="1" max="14" value="${n(o.weeklyPracticeGoal) || 3}" required></div><div class="al-actions"><button class="button button-primary" type="submit">Save learning profile</button>${o.completedAt ? `<span class="al-note">Last saved ${h(date(o.completedAt))}</span>` : ''}</div></form><aside class="panel al-card"><h2>Your practice overview</h2>${overview()}<p class="al-note">Calls and skill evidence come from saved practice. Knowledge checks and self-reported business results are shown separately.</p>${nextActionsHTML()}</aside></div>`;
  }
  function nextActionsHTML() {
    const actions = list(dashboard().nextActions);
    return `<div class="al-next-actions"><h3>Suggested next steps</h3>${actions.length ? actions.map((a, i) => `<article><button type="button" class="text-button" data-al-next="${i}">${h(a.label)} →</button><p class="al-note">${h(a.reason)}</p></article>`).join('') : '<p class="al-note">Choose a lesson or scenario to keep practicing. Future suggestions are based on saved learning and call evidence.</p>'}</div>`;
  }
  function overview() {
    const d = dashboard(), t = d.totals || {}, w = d.week || {}, r = d.readiness || {};
    return `<div class="al-stats"><div><strong>${n(t.completedCalls)}</strong><span>Completed calls</span></div><div><strong>${n(t.completedLessons)} / ${n(t.totalLessons)}</strong><span>Completed lessons</span></div><div><strong>${t.practiceMinutes == null ? '—' : n(t.practiceMinutes)}</strong><span>Measured voice minutes</span></div><div><strong>${n(d.streak?.currentDays)}</strong><span>Current practice streak · UTC days</span></div></div><div class="al-week"><label for="al-week-meter">This week: ${n(w.completedCalls)} of ${n(w.goal) || 3} calls</label><progress id="al-week-meter" max="${n(w.goal) || 3}" value="${Math.min(n(w.completedCalls), n(w.goal) || 3)}"></progress></div><p class="al-note">${h(r.basis || d.notice || 'Practice evidence is provisional. It is not a validated measure of real-world sales readiness.')}</p>`;
  }
  function questionsHTML(questions, prefix, answers = {}) {
    return list(questions).map((q, i) => `<fieldset class="al-question"><legend>${i + 1}. ${h(q.prompt)}</legend>${list(q.options).map(o => `<label for="${prefix}-${h(q.id)}-${h(o.id)}"><input id="${prefix}-${h(q.id)}-${h(o.id)}" type="radio" name="${h(q.id)}" value="${h(o.id)}" required${answers[q.id] === o.id ? ' checked' : ''}><span>${h(o.label)}</span></label>`).join('')}</fieldset>`).join('');
  }
  function resultHTML(result, questions) {
    if (!result) return '';
    return `<div class="al-result" role="region" aria-label="Knowledge check results"><h3>${n(result.correctCount)} of ${n(result.total)} choices correct${typeof result.passed === 'boolean' ? result.passed ? ' · Quiz passed' : ' · Review and try again' : ''}</h3><p class="al-note">${h(result.notice || 'This checks your answers to these questions. It does not establish call performance or a professional qualification.')}</p>${list(result.feedback).map(f => { const q = list(questions).find(q => q.id === f.questionId); const answer = list(q?.options).find(o => o.id === f.correctOptionId); return `<div class="al-answer-feedback"><strong>${h(q?.prompt || f.questionId)}</strong><p>${f.correct ? 'Correct.' : `Review: ${h(answer?.label || 'See the explanation below.')}`}</p><p>${h(f.explanation)}</p></div>`; }).join('')}</div>`;
  }
  function assessmentPanel() {
    const diagnostic = catalog().diagnostic || {}, saved = learning().diagnostic;
    return `<div class="al-reading"><form id="al-diagnostic-form" class="panel al-card"><p class="eyebrow">Baseline knowledge check</p><h2>${h(diagnostic.title || 'Sales knowledge check')}</h2><p class="section-description">${h(diagnostic.notice || 'Choose the approach you would use. This is separate from evidence gathered during practice calls.')}</p>${questionsHTML(diagnostic.questions, 'al-diag', saved?.answers)}<div class="al-actions"><button type="submit" class="button button-primary">${saved ? 'Submit a new knowledge check' : 'Submit knowledge check'}</button></div>${resultHTML(saved?.result, diagnostic.questions)}</form></div>`;
  }
  function coursePanel() {
    const courses = list(catalog().courses), recommended = list(dashboard().recommendations?.courseIds);
    if (!courses.length) return empty('No course catalog is available. Refresh the saved data to try again.');
    let course = courses.find(c => c.id === model.courseId) || courses.find(c => recommended.includes(c.id)) || courses[0]; model.courseId = course.id;
    let lesson = list(course.lessons).find(l => l.id === model.lessonId) || list(course.lessons).find(l => !learning().lessonProgress?.[l.id]?.completedAt) || list(course.lessons)[0]; model.lessonId = lesson?.id;
    const lp = learning().lessonProgress?.[lesson?.id] || {}, cp = list(dashboard().courseProgress).find(c => c.courseId === course.id);
    return `<div class="al-course-layout"><div class="al-mobile-course-picker"><label for="al-course-picker">Course</label><select id="al-course-picker" aria-label="Choose a course">${['b2b', 'b2c'].map(market => `<optgroup label="${market === 'b2b' ? 'B2B · Selling to businesses' : 'B2C · Selling to individuals'}">${courses.filter(c => c.market === market).map(c => `<option value="${h(c.id)}"${c.id === course.id ? ' selected' : ''}>${h(c.title)}</option>`).join('')}</optgroup>`).join('')}</select></div><aside class="panel al-card al-course-nav"><h2>Courses</h2><p class="al-note">Original working lessons. Not expert-validated or accredited.</p>${courses.map(c => `<button type="button" class="al-course-choice${c.id === course.id ? ' selected' : ''}" data-al-course="${h(c.id)}" aria-pressed="${c.id === course.id}"><span>${h(label(c.market))} · ${n(c.estimatedMinutes)} min</span><strong>${h(c.title)}</strong>${recommended.includes(c.id) ? '<small>Suggested from your learning context</small>' : ''}</button>`).join('')}</aside><div class="panel al-card al-lesson"><p class="eyebrow">${h(label(course.market))} · Working course</p><h2>${h(course.title)}</h2><p class="section-description">${h(course.summary)}</p><p class="al-note">${n(cp?.completedLessons)} of ${list(course.lessons).length} lessons completed. Reading and a passed quiz are both needed for completion.</p><div class="al-lesson-tabs" aria-label="Lessons">${list(course.lessons).map((l, i) => `<button type="button" class="button button-secondary${l.id === lesson?.id ? ' selected' : ''}" data-al-lesson="${h(l.id)}" aria-pressed="${l.id === lesson?.id}">${i + 1}. ${h(l.title)}${learning().lessonProgress?.[l.id]?.completedAt ? ' · Complete' : ''}</button>`).join('')}</div>${lesson ? lessonHTML(lesson, lp) : empty('No lesson is available.')}</div></div>`;
  }
  function selectCourse(courseId) {
    if (!list(catalog().courses).some(course => course.id === courseId)) return;
    capture(); model.courseId = courseId; model.lessonId = null; renderPanel();
  }
  function lessonHTML(l, progress) {
    return `<article class="al-lesson-body"><h3>${h(l.title)}</h3>${list(l.body).map(p => `<p>${h(p)}</p>`).join('')}<div class="al-example"><h4>Working example</h4><p>${h(l.example?.context)}</p><dl><dt>Less effective</dt><dd>${h(l.example?.lessEffective)}</dd><dt>An alternative</dt><dd>${h(l.example?.improved)}</dd></dl><p>${h(l.example?.explanation)}</p></div><section class="al-exercise"><h4>Try the exercise</h4><p>${h(l.exercise?.prompt)}</p><ul>${list(l.exercise?.checklist).map(p => `<li>${h(p)}</li>`).join('')}</ul><form id="al-complete-form" data-lesson-id="${h(l.id)}">${area(`al-lesson-reflection-${l.id}`, 'reflection', 'Your exercise notes (optional)', progress.exerciseResponse?.text || '', 4000, false, 4)}<p class="al-note">Your notes are a reflection, not graded proof of skill. Use fictional details.</p><button type="submit" class="button button-secondary">${progress.readAt ? 'Save notes and reading' : 'Save notes and mark as read'}</button></form></section><div class="al-actions"><button type="button" class="button button-secondary" data-al-lesson-practice="${h(l.id)}" data-voice="true">Voice drill for this lesson</button><button type="button" class="button button-secondary" data-al-lesson-practice="${h(l.id)}" data-voice="false">Text drill for this lesson</button></div><form id="al-quiz-form" data-lesson-id="${h(l.id)}"><h4>Check your understanding</h4><p class="al-note">Answer ${n(l.quiz?.requiredCorrect)} of ${list(l.quiz?.questions).length} questions correctly to pass. You can review the explanations and try again.</p>${questionsHTML(l.quiz?.questions, `al-quiz-${l.id}`, progress.lastQuiz?.answers)}<button type="submit" class="button button-primary">Submit lesson quiz</button>${resultHTML(progress.lastQuiz?.result, l.quiz?.questions)}</form></article>`;
  }
  function scenarioPanel() {
    const saved = list(library().scenarios), edit = model.starter || saved.find(s => s.id === model.scenarioId) || {}, c = edit.context || {}, b = edit.buyerSettings || {};
    return `<div class="al-columns"><div><form id="al-scenario-form" class="panel al-card"><h2>${edit.id ? 'Edit scenario' : 'Create a scenario'}</h2>${list(data().starterScenarios).length ? `<div class="al-starters"><p class="al-note">Start from an authored example, then edit and save your own version.</p>${list(data().starterScenarios).map(s => `<button type="button" class="button button-secondary" data-al-starter="${h(s.id)}">${h(label(s.market))} · ${h(s.title)}</button>`).join('')}</div>` : ''}<p class="section-description">Save a fictional buyer situation and run it in the existing call studio or text practice.</p>${field('al-scenario-title', 'title', 'Scenario name', edit.title, 120, true)}<div class="al-form-row">${select('al-scenario-market', 'market', 'Market', [{ id: 'b2b', label: 'Business to business' }, { id: 'b2c', label: 'Business to consumer' }], edit.market || learning().onboarding?.market || 'b2b')}${select('al-scenario-call-type', 'callType', 'Call type', [{ id: 'cold', label: 'Cold call' }, { id: 'discovery', label: 'Discovery call' }], edit.callType || 'cold')}</div>${select('al-scenario-focus', 'focusSkill', 'Practice focus', [{ id: '', label: 'Mixed skills' }, ...skills()], edit.focusSkill || '')}${area('al-scenario-offer', 'offer', 'Your offer', c.offer, 600, true, 2)}${area('al-scenario-buyer', 'buyer', 'Fictional buyer', c.buyer, 400, true, 2)}${field('al-scenario-objective', 'objective', 'Conversation objective', c.objective, 400, true)}<div class="al-form-row">${select('al-scenario-attitude', 'attitude', 'Buyer attitude', ['friendly', 'neutral', 'skeptical'].map(id => ({ id, label: label(id) })), b.attitude || 'neutral')}${select('al-scenario-difficulty', 'difficulty', 'Difficulty', ['beginner', 'intermediate', 'advanced'].map(id => ({ id, label: label(id) })), b.difficulty || 'intermediate')}</div>${area('al-scenario-background', 'background', 'Buyer background (optional)', b.background, 1200)}<div class="al-actions"><button class="button button-primary" type="submit">Save scenario</button><button class="text-button" type="button" data-al-action="new-scenario">Start a new scenario</button></div></form><form id="al-generate-form" class="panel al-card al-spaced"><h2>Generate another situation</h2><p class="section-description">AI creates a fictional scenario from your learning context. Review it before starting. Uses one AI request.</p>${area('al-generate-brief', 'brief', 'What situation do you want to practice?', '', 1000, true)}<div class="al-form-row">${select('al-generate-market', 'market', 'Market', [{ id: 'b2b', label: 'Business to business' }, { id: 'b2c', label: 'Business to consumer' }], learning().onboarding?.market || 'b2b')}${select('al-generate-focus', 'focusSkill', 'Skill to work on', skills(), dashboard().recommendations?.focusSkills?.[0] || 'discovery')}</div><button type="submit" class="button button-secondary">Generate a saved scenario</button></form></div><div class="panel al-card"><h2>Saved scenarios</h2><label class="al-inline-check"><input type="checkbox" id="al-adaptive-difficulty" checked>Adapt difficulty using observed practice</label><p class="section-description">Difficulty can adapt to observed practice. The recommended setting and its reason appear with the new call.</p>${saved.length ? saved.slice().reverse().map(s => `<article class="al-record"><p class="eyebrow">${h(label(s.market))} · ${h(label(s.callType))} · ${h(skillLabel(s.focusSkill))}</p><h3>${h(s.title)}</h3><p>${h(s.context?.buyer)}</p><p class="al-note">${h(label(s.buyerSettings?.attitude))} · ${h(label(s.buyerSettings?.difficulty))}</p><div class="al-actions"><button type="button" class="button button-primary" data-al-practice="${h(s.id)}" data-voice="true">Voice practice</button><button type="button" class="button button-secondary" data-al-practice="${h(s.id)}" data-voice="false">Text practice</button><button type="button" class="text-button" data-al-edit-scenario="${h(s.id)}">Edit</button><button type="button" class="text-button danger" data-al-delete-scenario="${h(s.id)}">Delete</button></div></article>`).join('') : empty('Save your first scenario using the form. Existing quick-start presets remain in the Practice screen.')}</div></div>`;
  }
  function libraryPanel() {
    const refs = list(library().references), edit = refs.find(r => r.id === model.referenceId) || {};
    return `<div class="al-columns"><form id="al-reference-form" class="panel al-card"><h2>${edit.id ? 'Edit reference notes' : 'Add reference notes'}</h2><p class="section-description">Keep your own playbook notes or summaries of permissioned material. The app stores your notes; it does not scrape the linked website.</p>${field('al-reference-title', 'title', 'Title', edit.title, 120, true)}${select('al-reference-type', 'sourceType', 'Type of material', [{ id: 'own_playbook', label: 'My own playbook' }, { id: 'public_reference', label: 'Notes from a public reference' }], edit.sourceType || 'own_playbook')}${field('al-reference-url', 'sourceURL', 'Source link (HTTPS; required for a public reference)', edit.sourceURL, 2000, false, 'url')}${area('al-reference-notes', 'notes', 'Your notes or summary', edit.notes, 4000, true, 7)}${field('al-reference-tags', 'tags', 'Tags, separated by commas (up to 12)', list(edit.tags).join(', '), 370)}<div class="al-check-group"><label><input type="checkbox" id="al-reference-permission" name="permissionConfirmed"${edit.permissionConfirmed ? ' checked' : ''}>I own these notes or have permission to use this material.</label><label><input type="checkbox" id="al-reference-approved" name="approvedForPractice"${edit.approvedForPractice ? ' checked' : ''}>Allow these notes to inform my AI practice.</label></div><p class="al-note">Approval is your choice. Saved material has not been professionally reviewed. Publicly available does not automatically mean permissioned for reuse.</p><div class="al-actions"><button type="submit" class="button button-primary">Save reference notes</button><button type="button" class="text-button" data-al-action="new-reference">Start new notes</button></div></form><div class="panel al-card"><h2>Your reference library</h2>${refs.length ? refs.slice().reverse().map(r => { const url = safeURL(r.sourceURL); return `<article class="al-record"><p class="eyebrow">${h(label(r.sourceType))} · ${r.approvedForPractice ? 'Allowed in practice' : 'Saved only'}</p><h3>${h(r.title)}</h3><p class="al-prewrap">${h(r.notes)}</p>${url ? `<a class="al-link" href="${h(url)}" target="_blank" rel="noopener noreferrer">Open source reference ↗</a>` : ''}<p class="al-note">${list(r.tags).map(h).join(' · ')} · ${h(label(r.reviewStatus || 'unreviewed'))}</p><div class="al-actions"><button type="button" class="button button-secondary" data-al-edit-reference="${h(r.id)}">Edit notes</button><button type="button" class="text-button danger" data-al-delete-reference="${h(r.id)}">Delete</button></div></article>`; }).join('') : empty('Your saved notes will appear here. No shared customer knowledge base is loaded.')}</div></div>`;
  }
  function practiceScoreHTML() {
    const score = dashboard().practiceScore;
    if (!score) return '';
    return `<section class="al-rubric-score"><p class="eyebrow">Practice rubric</p><strong>${typeof score.score === 'number' ? `${score.score} / 100` : 'More evidence needed'}</strong><p>${Number(score.observedSkills) || 0} of ${Number(score.totalSkills) || 4} skills observed.</p><details><summary>How this is calculated</summary><p>${h(score.method)}</p><p>${h(score.basis)}</p><p>${h(score.notice || 'A formative practice measure, not a forecast of sales results.')}</p></details></section>`;
  }
  function progressPanel() {
    const d = dashboard(), p = data().progress || library().progress || {}, entries = list(library().progressEntries).slice().sort((a, b) => b.day.localeCompare(a.day)), totals = p.totals || {}, entry = entries.find(r => r.day === day()) || {};
    return `<div class="panel al-card"><h2>Observed practice</h2>${practiceScoreHTML()}${overview()}<div class="al-skill-list">${list(d.readiness?.skills).map(s => `<div><strong>${h(s.label || skillLabel(s.skillId))}</strong><span>${h(label(s.latestStatus || 'not_observed'))}</span><small>${n(s.observedCount)} observations · ${n(s.demonstratedCount)} demonstrated</small></div>`).join('')}</div><p class="al-note">Evidence is provisional, not a prediction of close rates or a certification. Voice minutes use measured call time; text conversations are not converted into estimated minutes.</p>${list(d.duePractice).length ? `<h3 class="al-spaced">Practice due for review</h3>${list(d.duePractice).map(r => `<div class="al-due"><span>${h(skillLabel(r.skillId))} · ${h(label(r.kind))} · ${h(date(r.dueAt))}</span><button type="button" class="text-button" data-al-focus="${h(r.skillId)}">Choose a practice scenario</button></div>`).join('')}` : '<p class="al-note">No scheduled practice is due. Reviews are based on completed practice evidence.</p>'}<details class="al-spaced"><summary>Recent practice activity</summary><div class="al-table-wrap"><table class="al-table"><thead><tr><th>Date</th><th>Calls</th><th>Voice minutes</th></tr></thead><tbody>${list(d.timeSeries).slice(-14).reverse().map(r => `<tr><td>${h(r.date)}</td><td>${n(r.completedCalls)}</td><td>${r.practiceMinutes == null ? '—' : n(r.practiceMinutes)}</td></tr>`).join('') || '<tr><td colspan="3">No recorded practice activity yet.</td></tr>'}</tbody></table></div></details></div><div class="al-columns al-spaced"><form id="al-progress-form" class="panel al-card"><h2>Your business results</h2><p class="section-description">Optional, self-reported figures. These are not verified and cannot show that the academy caused a business result. Use fictional demonstration figures.</p><div class="al-form-row"><div class="field"><label for="al-progress-day">Day</label><input type="date" id="al-progress-day" name="day" min="2000-01-01" max="${day()}" value="${day()}" required></div><div class="field"><label for="al-progress-confidence">Confidence in making calls</label><select id="al-progress-confidence" name="confidence">${[1, 2, 3, 4, 5].map(v => `<option value="${v}"${v === (entry.confidence || 3) ? ' selected' : ''}>${v} / 5${v === 1 ? ' · Low' : v === 5 ? ' · High' : ''}</option>`).join('')}</select></div></div><div class="al-form-row">${numberField('meetingsBooked', 'Meetings booked', entry.meetingsBooked)}${numberField('meetingsHeld', 'Meetings held', entry.meetingsHeld)}</div><div class="al-form-row">${numberField('dealsWon', 'Deals won', entry.dealsWon)}${numberField('dealsLost', 'Deals lost', entry.dealsLost)}</div><div class="field"><label for="al-progress-revenue">Revenue (optional; use one consistent currency)</label><input id="al-progress-revenue" name="revenue" type="number" value="${entry.revenue == null ? '' : n(entry.revenue)}" min="0" max="1000000" step="0.01"></div>${area('al-progress-notes', 'notes', 'Notes (optional)', entry.notes || '', 1000)}<button type="submit" class="button button-primary">Save day’s results</button><p class="al-note">Saving the same day updates that day’s entry.</p></form><div class="panel al-card"><h2>Self-reported summary</h2><div class="al-stats"><div><strong>${n(totals.meetingsBooked)}</strong><span>Meetings booked</span></div><div><strong>${n(totals.dealsWon)}</strong><span>Deals won</span></div><div><strong>${p.winRatePercent == null ? '—' : `${n(p.winRatePercent).toFixed(1)}%`}</strong><span>Won / (won + lost)</span></div><div><strong>${p.averageConfidence == null ? '—' : `${n(p.averageConfidence).toFixed(1)} / 5`}</strong><span>Average reported confidence</span></div></div><p class="al-note">${h(p.notice || 'Self-reported results; no causal claim or prediction.')}</p>${entries.length ? entries.map(r => `<article class="al-record"><h3>${h(r.day)}</h3><p>Confidence ${n(r.confidence)}/5 · ${n(r.meetingsBooked)} meetings booked · ${n(r.dealsWon)} won · ${n(r.dealsLost)} lost</p>${r.revenue == null ? '' : `<p>Revenue: ${n(r.revenue).toLocaleString()}</p>`}<p class="al-prewrap">${h(r.notes)}</p><button type="button" class="text-button" data-al-edit-progress="${h(r.id)}">Edit entry</button><button type="button" class="text-button danger" data-al-delete-progress="${h(r.id)}">Delete entry</button></article>`).join('') : empty('No results entered yet.')}</div></div>`;
  }
  function numberField(name, title, value = 0) { return `<div class="field"><label for="al-progress-${name}">${title}</label><input id="al-progress-${name}" name="${name}" type="number" min="0" max="1000" step="1" value="${n(value)}" required></div>`; }
  function fillProgress(entry = {}, selectedDay = day()) {
    const form = $('al-progress-form'); if (!form) return;
    const values = { day: entry.day || selectedDay, confidence: entry.confidence || 3, meetingsBooked: entry.meetingsBooked || 0, meetingsHeld: entry.meetingsHeld || 0, dealsWon: entry.dealsWon || 0, dealsLost: entry.dealsLost || 0, revenue: entry.revenue ?? '', notes: entry.notes || '' };
    for (const [name, value] of Object.entries(values)) if (form.elements[name]) form.elements[name].value = String(value);
    capture();
  }
  function feedbackPanel() {
    const calls = list(core.getState().sessions).filter(s => s.mode === 'live'), bookmarks = list(data().bookmarks || library().bookmarks || library().feedbackBookmarks), session = model.feedbackSession;
    return `<div class="al-columns"><div class="panel al-card"><h2>Saved call feedback</h2><p class="section-description">Open a practice to read its transcript and coaching. Bookmark an exact moment to revisit later.</p>${calls.length ? `<div class="field"><label for="al-feedback-session">Choose a saved practice</label><select id="al-feedback-session"><option value="">Choose a call</option>${calls.map(s => `<option value="${h(s.id)}"${s.id === model.sessionId ? ' selected' : ''}>${h(s.buyerName || s.scenarioLabel || s.title || 'Practice call')} · ${h(date(s.createdAt))}${s.hasAssessment || s.assessment ? ' · Reviewed' : ''}</option>`).join('')}</select></div>` : empty('Complete or save a practice call first. The fixed walkthrough is not personal call evidence.')}${session ? `<a href="#" class="al-link" data-al-open-call="${h(session.id)}">Open the complete call review →</a><form id="al-bookmark-form"><div class="field"><label for="al-bookmark-turn">Choose a transcript moment</label><select id="al-bookmark-turn" name="turnId"><option value="">Choose a turn</option>${list(session.transcript).filter(t => t.id && t.text).map(t => `<option value="${h(t.id)}">${h(label(t.role))}: ${h(t.text.slice(0, 95))}${t.text.length > 95 ? '…' : ''}</option>`).join('')}</select></div><blockquote id="al-bookmark-quote" class="al-quote">Choose a turn to see an exact excerpt here.</blockquote>${area('al-bookmark-notes', 'notes', 'What do you want to revisit?', '', 1000)}<button type="submit" class="button button-primary">Bookmark this moment</button></form>` : ''}</div><div class="panel al-card"><h2>Feedback bookmarks</h2>${bookmarks.length ? bookmarks.slice().reverse().map(b => `<article class="al-record"><p class="eyebrow">${h(b.sessionLabel || 'Saved call')} · ${h(label(b.role))}</p><blockquote class="al-quote">${h(b.quote)}</blockquote><p class="al-prewrap">${h(b.notes)}</p><div class="al-actions"><button type="button" class="button button-secondary" data-al-open-call="${h(b.sessionId)}">Open call review</button><button type="button" class="text-button danger" data-al-delete-bookmark="${h(b.id)}">Delete bookmark</button></div></article>`).join('') : empty('Bookmark a real transcript moment from the form to keep it here.')}</div></div>`;
  }
  const renderers = { profile: profilePanel, assessment: assessmentPanel, courses: coursePanel, scenarios: scenarioPanel, library: libraryPanel, progress: progressPanel, feedback: feedbackPanel };
  const sectionCopy = {
    profile: ['Learn', 'Learning preferences', 'Choose your market, goals, and weekly practice target.'],
    assessment: ['Learn', 'Knowledge check', 'Check the concepts you understand before choosing what to study.'],
    courses: ['Learn', 'Courses', 'Read a focused lesson, try the exercise, and check your understanding.'],
    scenarios: ['Practice', 'Scenario library', 'Save a buyer situation, then practice it in voice or text.'],
    library: ['Workspace', 'Reference notes', 'Keep your own notes and choose which ones can inform practice.'],
    progress: ['Review', 'Practice progress', 'Review observed call evidence and keep optional business results separate.'],
    feedback: ['Review', 'Saved moments', 'Revisit your call feedback and bookmark a useful transcript moment.'],
  };
  function renderPanel() {
    const panel = $(`al-panel-${model.tab}`);
    if (!panel) return;
    const copy = sectionCopy[model.tab];
    if ($('learning-title')) $('learning-title').textContent = copy[1];
    if ($('learning-description')) $('learning-description').textContent = copy[2];
    if ($('learning-eyebrow')) $('learning-eyebrow').textContent = copy[0];
    $('learning-view').dataset.section = model.tab;
    panel.innerHTML = model.snapshot ? renderers[model.tab]() : empty('Open the learning center to load your saved data.');
    restore();
  }
  function answers(form, questions) { return Object.fromEntries(list(questions).map(q => [q.id, formValue(form, q.id)])); }
  async function submit(event) {
    const form = event.target.closest('form'); if (!form || !$('learning-view').contains(form)) return;
    event.preventDefault(); if (model.pending || !form.reportValidity()) return;
    const button = form.querySelector('[type=submit]'); let result;
    if (form.id === 'al-profile-form') {
      const goals = new FormData(form).getAll('goals'); if (!goals.length) { error(new Error('Choose at least one skill to work on.')); return; }
      result = await mutate('/api/academy/profile', { market: formValue(form, 'market'), role: formValue(form, 'role'), industry: formValue(form, 'industry'), experience: formValue(form, 'experience'), goals, weeklyPracticeGoal: Number(formValue(form, 'weeklyPracticeGoal')) }, 'PUT', 'Learning profile saved.', button);
    } else if (form.id === 'al-diagnostic-form') {
      const selected = answers(form, catalog().diagnostic?.questions);
      if (JSON.stringify(selected) === JSON.stringify(learning().diagnostic?.answers)) { status('These answers are already saved. Review the explanations below, or change an answer to try again.'); return; }
      result = await mutate('/api/academy/diagnostic', { answers: selected }, 'POST', 'Knowledge check saved. Review the explanations below.', button);
    }
    else if (form.id === 'al-quiz-form') {
      const lesson = list(catalog().courses).flatMap(c => list(c.lessons)).find(l => l.id === form.dataset.lessonId), selected = answers(form, lesson?.quiz?.questions);
      if (JSON.stringify(selected) === JSON.stringify(learning().lessonProgress?.[form.dataset.lessonId]?.lastQuiz?.answers)) { status('These quiz answers are already saved. Review the explanations, or change an answer to try again.'); return; }
      result = await mutate(`/api/academy/lessons/${encodeURIComponent(form.dataset.lessonId)}/quiz`, { answers: selected }, 'POST', 'Quiz saved. Review the result below.', button);
    }
    else if (form.id === 'al-complete-form') result = await mutate(`/api/academy/lessons/${encodeURIComponent(form.dataset.lessonId)}/complete`, { reflection: formValue(form, 'reflection') }, 'POST', 'Reading and exercise notes saved. Lesson completion also requires a passed quiz.', button);
    else if (form.id === 'al-scenario-form') {
      result = await mutate('/api/academy/scenarios', { ...(model.scenarioId ? { id: model.scenarioId } : {}), title: formValue(form, 'title'), market: formValue(form, 'market'), callType: formValue(form, 'callType'), focusSkill: formValue(form, 'focusSkill') || null, context: { offer: formValue(form, 'offer'), buyer: formValue(form, 'buyer'), objective: formValue(form, 'objective') }, buyerSettings: { attitude: formValue(form, 'attitude'), difficulty: formValue(form, 'difficulty'), background: formValue(form, 'background') } }, 'POST', 'Scenario saved. Start it in voice or text from the list.', button);
    } else if (form.id === 'al-generate-form') {
      if (!core.getState().settings?.keyConfigured) { core.openSettings(); return; }
      result = await mutate('/api/academy/scenarios/generate', operation('generate', { buyerSettings: { attitude: 'neutral', difficulty: 'intermediate', background: formValue(form, 'brief') }, market: formValue(form, 'market'), focusSkill: formValue(form, 'focusSkill') }), 'POST', 'AI-generated scenario saved. Review its fictional details before practicing.', button);
      if (result) delete model.operations.generate;
    } else if (form.id === 'al-reference-form') {
      const permissionConfirmed = form.elements.permissionConfirmed.checked, approvedForPractice = form.elements.approvedForPractice.checked;
      if (approvedForPractice && !permissionConfirmed) { error(new Error('Confirm that you own or have permission to use the notes before allowing them in practice.')); return; }
      const sourceType = formValue(form, 'sourceType'), sourceURL = formValue(form, 'sourceURL');
      if ((sourceURL && !safeURL(sourceURL)) || (sourceType === 'public_reference' && !sourceURL)) { error(new Error('Use a complete HTTPS source link for a public reference.')); return; }
      result = await mutate('/api/academy/references', { ...(model.referenceId ? { id: model.referenceId } : {}), title: formValue(form, 'title'), sourceType, sourceURL, notes: formValue(form, 'notes'), tags: formValue(form, 'tags').split(',').map(s => s.trim()).filter(Boolean), permissionConfirmed, approvedForPractice }, 'POST', 'Reference notes saved.', button);
    } else if (form.id === 'al-progress-form') result = await mutate('/api/academy/progress', { day: formValue(form, 'day'), confidence: Number(formValue(form, 'confidence')), meetingsBooked: Number(formValue(form, 'meetingsBooked')), meetingsHeld: Number(formValue(form, 'meetingsHeld')), dealsWon: Number(formValue(form, 'dealsWon')), dealsLost: Number(formValue(form, 'dealsLost')), revenue: formValue(form, 'revenue') === '' ? null : Number(formValue(form, 'revenue')), notes: formValue(form, 'notes') }, 'POST', 'Self-reported results saved.', button);
    else if (form.id === 'al-bookmark-form') {
      const turn = list(model.feedbackSession?.transcript).find(t => t.id === formValue(form, 'turnId'));
      if (!turn) { error(new Error('Choose an actual transcript turn first.')); return; }
      result = await mutate('/api/academy/bookmarks', { sessionId: model.feedbackSession.id, turnId: turn.id, quote: turn.text.slice(0, 1500), notes: formValue(form, 'notes') }, 'POST', 'Transcript moment bookmarked.', button);
    }
    if (result) capture();
  }
  async function handleClick(event) {
    const target = event.target.closest('button,a'); if (!target || !$('learning-view').contains(target)) return;
    if (target.hasAttribute?.('data-al-next')) {
      const action = list(dashboard().nextActions)[Number(target.dataset.alNext)]; if (!action) return;
      if (action.type === 'onboarding') { setTab('profile'); $('al-market')?.focus(); }
      else if (action.type === 'diagnostic') setTab('assessment');
      else if (action.courseId && action.lessonId) { model.courseId = action.courseId; model.lessonId = action.lessonId; setTab('courses'); }
      else { setTab('scenarios'); if (action.focusSkillId) { $('al-scenario-focus').value = action.focusSkillId; $('al-generate-focus').value = action.focusSkillId; } }
      return;
    }
    if (target.dataset.alTab) { setTab(target.dataset.alTab); return; }
    if (target.dataset.alCourse) { selectCourse(target.dataset.alCourse); return; }
    if (target.dataset.alLesson) { capture(); model.lessonId = target.dataset.alLesson; renderPanel(); return; }
    if (target.dataset.alEditScenario) { model.starter = null; model.scenarioId = target.dataset.alEditScenario; model.drafts.scenarios = null; renderPanel(); $('al-scenario-title').focus(); return; }
    if (target.dataset.alEditReference) { model.referenceId = target.dataset.alEditReference; model.drafts.library = null; renderPanel(); $('al-reference-title').focus(); return; }
    if (target.dataset.alAction === 'new-scenario') { model.starter = null; model.scenarioId = null; model.drafts.scenarios = null; renderPanel(); return; }
    if (target.dataset.alAction === 'new-reference') { model.referenceId = null; model.drafts.library = null; renderPanel(); return; }
    if (target.dataset.alEditProgress) { const entry = list(library().progressEntries).find(r => r.id === target.dataset.alEditProgress); if (entry) { fillProgress(entry); $('al-progress-day').focus(); status('Entry loaded. Saving updates the selected day.'); } return; }
    if (target.dataset.alFocus) { setTab('scenarios'); $('al-scenario-focus').value = target.dataset.alFocus; $('al-generate-focus').value = target.dataset.alFocus; status('Choose a saved scenario or generate a new one for this skill.'); return; }
    if (target.dataset.alStarter) { const starter = list(data().starterScenarios).find(s => s.id === target.dataset.alStarter); if (!starter) return; model.starter = { ...starter, id: null }; model.scenarioId = null; model.drafts.scenarios = null; renderPanel(); $('al-scenario-title').focus(); status('Example loaded. Edit the details and save your own scenario.'); return; }
    if (target.dataset.alLessonPractice) {
      if (!core.getState().settings?.keyConfigured) { core.openSettings(); return; }
      const result = await mutate(`/api/academy/lessons/${encodeURIComponent(target.dataset.alLessonPractice)}/practice`, operation(`lesson-practice:${target.dataset.alLessonPractice}`, { adaptiveDifficulty: true }), 'POST', 'Lesson drill prepared.', target);
      if (result) { delete model.operations[`lesson-practice:${target.dataset.alLessonPractice}`]; accept(result.academy); await window.AcademyFeatures?.launchSessionResponse?.(result, { voice: target.dataset.voice === 'true' }); }
      return;
    }
    if (target.dataset.alPractice) {
      if (model.pending) return;
      if (!core.getState().settings?.keyConfigured) { core.openSettings(); return; }
      const result = await mutate(`/api/academy/scenarios/${encodeURIComponent(target.dataset.alPractice)}/practice`, operation(`scenario-practice:${target.dataset.alPractice}`, { adaptiveDifficulty: $('al-adaptive-difficulty')?.checked !== false }), 'POST', 'Scenario prepared.', target);
      if (result) { delete model.operations[`scenario-practice:${target.dataset.alPractice}`]; accept(result.academy); await window.AcademyFeatures?.launchSessionResponse?.(result, { voice: target.dataset.voice === 'true' }); }
      return;
    }
    if (target.dataset.alOpenCall) { event.preventDefault(); const result = await core.api(`/api/sessions/${encodeURIComponent(target.dataset.alOpenCall)}`); core.updateEnvelope(result); if (result.session?.assessment) { core.renderFeedback(); core.showView('feedback'); } else { core.renderSession(); core.showView('session'); window.AcademyCallStudio?.show(false); } return; }
    const removals = [['alDeleteScenario', 'scenarios', 'Delete this saved scenario?'], ['alDeleteReference', 'references', 'Delete these saved reference notes?'], ['alDeleteProgress', 'progress', 'Delete this self-reported results entry?'], ['alDeleteBookmark', 'bookmarks', 'Delete this bookmark?']];
    for (const [key, path, prompt] of removals) if (target.dataset[key]) { if (!window.confirm(prompt)) return; await mutate(`/api/academy/${path}/${encodeURIComponent(target.dataset[key])}`, undefined, 'DELETE', 'Removed.', target); return; }
  }
  $('al-tabs').innerHTML = tabs.map(([id, title], i) => `<button type="button" role="tab" id="al-tab-${id}" aria-controls="al-panel-${id}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${title}</button>`).join('');
  $('al-panels').innerHTML = tabs.map(([id], i) => `<section id="al-panel-${id}" role="tabpanel" aria-labelledby="al-tab-${id}"${i ? ' hidden' : ''}></section>`).join('');
  $('al-tabs').addEventListener('click', e => { const tab = e.target.closest('[role=tab]'); if (tab) setTab(tab.id.slice(7)); });
  $('al-tabs').addEventListener('keydown', e => { const current = tabs.findIndex(([id]) => e.target.id === `al-tab-${id}`); if (current < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return; e.preventDefault(); const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (current + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length; setTab(tabs[next][0], true); });
  $('learning-center-nav')?.addEventListener('click', () => { open().catch(error); });
  $('al-refresh').addEventListener('click', () => { load().catch(error); });
  $('learning-view').addEventListener('submit', e => { submit(e).catch(error); });
  $('learning-view').addEventListener('click', e => { handleClick(e).catch(error); });
  $('learning-view').addEventListener('input', capture);
  $('learning-view').addEventListener('change', async e => {
    capture();
    if (e.target.id === 'al-course-picker') { selectCourse(e.target.value); $('al-course-picker')?.focus(); }
    else if (e.target.id === 'al-progress-day') { const selectedDay = e.target.value; fillProgress(list(library().progressEntries).find(r => r.day === selectedDay) || {}, selectedDay); }
    else if (e.target.id === 'al-feedback-session') {
      model.sessionId = e.target.value; model.feedbackSession = null; model.drafts.feedback = null; if (!model.sessionId) { renderPanel(); return; }
      const selected = model.sessionId; status('Loading the saved transcript…'); error('');
      try { const result = await core.api(`/api/sessions/${encodeURIComponent(selected)}`); if (model.sessionId !== selected) return; model.feedbackSession = result.session; if (model.tab === 'feedback') renderPanel(); status('Saved transcript loaded.'); } catch (err) { error(err); }
    } else if (e.target.id === 'al-bookmark-turn') { const turn = list(model.feedbackSession?.transcript).find(t => t.id === e.target.value); $('al-bookmark-quote').textContent = turn?.text?.slice(0, 1500) || 'Choose a turn to see an exact excerpt here.'; }
  });
  core.addViews({ learning: 'Learning center' });
  window.AcademyLearning = Object.freeze({ load, open, getSnapshot: () => model.snapshot, getSection: () => model.tab, openLesson: async (courseId, lessonId) => { model.courseId = courseId; model.lessonId = lessonId; await open('courses'); }, onBootstrap: snapshot => { model.snapshot = null; model.drafts = Object.create(null); model.operations = Object.create(null); model.feedbackSession = null; model.sessionId = null; accept(snapshot); }, onEnvelope: accept, onViewChange: name => { if (name !== 'learning') capture(); } });
  renderPanel();
  if (core.getState().booted) window.AcademyLearning.onBootstrap(core.getState().academy);
})();
