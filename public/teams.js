(function installTeams() {
  'use strict';
  const core = window.AcademyCore;
  if (!core || !document.getElementById('teams-view')) return;
  const $ = id => document.getElementById(id), list = value => Array.isArray(value) ? value : [];
  const h = value => core.escapeHTML(String(value ?? '').slice(0, 16000));
  const model = { teams: null, detail: null, teamId: null, panel: 'overview', pending: false, loading: false, loginRequired: false, invite: null, practice: Object.create(null), assignmentId: null, editAssignmentId: null, analytics: null };
  const label = value => value === 'b2b' ? 'B2B' : value === 'b2c' ? 'B2C' : value === 'retail' ? 'Retail' : String(value || '').replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
  const when = value => { const d = new Date(value); return Number.isFinite(d.getTime()) ? d.toLocaleString() : 'Not recorded'; };
  const value = (form, name) => new FormData(form).get(name)?.toString() || '';
  const userId = () => core.getState().account?.id;
  const team = () => model.detail?.team || {};
  const role = () => model.detail?.membership?.role;
  const active = () => model.detail?.membership?.status === 'active';
  const canManage = () => active() && ['owner', 'manager'].includes(role());
  const error = err => { $('teams-error').textContent = err?.message || String(err || ''); $('teams-error').hidden = !err; };
  const status = text => { $('teams-status').textContent = text || ''; };
  const textField = (id, name, title, content = '', max = 120, required = true) => `<div class="field"><label for="${id}">${title}</label><input id="${id}" name="${name}" value="${h(content)}" maxlength="${max}"${required ? ' required' : ''}></div>`;
  const area = (id, name, title, content = '', max = 1000, required = false) => `<div class="field"><label for="${id}">${title}</label><textarea id="${id}" name="${name}" rows="4" maxlength="${max}"${required ? ' required' : ''}>${h(content)}</textarea></div>`;
  const select = (id, name, title, options, selected = '') => `<div class="field"><label for="${id}">${title}</label><select id="${id}" name="${name}">${options.map(o => `<option value="${h(o.id)}"${o.id === selected ? ' selected' : ''}>${h(o.label)}</option>`).join('')}</select></div>`;
  const note = text => `<p class="teams-note">${h(text)}</p>`;
  const empty = text => `<p class="teams-empty">${h(text)}</p>`;
  function clearInvite() { model.invite = null; if ($('teams-invite-code')) $('teams-invite-code').value = ''; if ($('teams-join-code')) $('teams-join-code').value = ''; if ($('teams-invite-output')) $('teams-invite-output').hidden = true; }
  async function request(path, body, method = 'POST', button) {
    if (model.pending) return null;
    model.pending = true; if (button) button.disabled = true; error(''); status('Saving…');
    try { return await core.api(path, { method, ...(body === undefined ? {} : { body }) }); }
    catch (err) { if (['TEAM_LOGIN_REQUIRED', 'TEAM_AUTH_REQUIRED'].includes(err.code)) model.loginRequired = true; if (['TEAM_NOT_FOUND', 'TEAM_APPROVAL_REQUIRED', 'TEAM_ROLE_REQUIRED', 'TEAM_AUTH_REQUIRED'].includes(err.code)) { clearInvite(); model.detail = null; model.teamId = null; render(); } error(err); return null; }
    finally { model.pending = false; if (button?.isConnected) button.disabled = false; }
  }
  function accept(detail) { if (detail?.team?.id && detail.membership) { model.detail = detail; model.teamId = detail.team.id; model.analytics = null; return true; } return false; }
  async function load() {
    if (model.loading || model.pending) return;
    model.loading = true; $('teams-refresh').disabled = true; error(''); status('Loading your teams…');
    try {
      const result = await core.api('/api/teams'); model.teams = list(result.teams); model.loginRequired = false;
      if (model.teamId && model.teams.some(t => t.id === model.teamId)) accept(await core.api(`/api/teams/${encodeURIComponent(model.teamId)}`));
      else if (model.teamId) { clearInvite(); model.teamId = null; model.detail = null; }
      render(); status('Team information loaded.');
    } catch (err) {
      const needsAccount = ['TEAM_LOGIN_REQUIRED', 'TEAM_AUTH_REQUIRED'].includes(err.code);
      if (needsAccount) model.loginRequired = true;
      clearInvite(); model.detail = null; model.teamId = null; render();
      // Needing an account is an expected state here, not a failure: the panel
      // render already explains it, so it reads as information rather than an
      // error banner. A real failure still goes to the error channel.
      if (needsAccount) { error(''); status(err?.message || ''); }
      else { status(''); error(err); }
    }
    finally { model.loading = false; $('teams-refresh').disabled = false; }
  }
  async function selectTeam(id) {
    if (model.loading || model.pending) return;
    clearInvite(); model.editAssignmentId = null; model.loading = true; error(''); status('Opening team…');
    try { const result = await core.api(`/api/teams/${encodeURIComponent(id)}`); accept(result); model.panel = 'overview'; model.assignmentId = null; render(); status('Team opened.'); }
    catch (err) { clearInvite(); model.detail = null; model.teamId = null; render(); status(''); error(err); }
    finally { model.loading = false; }
  }
  async function refreshDetail(message = 'Saved.') { if (model.teamId) accept(await core.api(`/api/teams/${encodeURIComponent(model.teamId)}`)); render(); status(message); }
  function sidebar() {
    return `<aside class="panel teams-card teams-sidebar"><h2>Your teams</h2>${model.teams?.length ? model.teams.map(t => `<button type="button" class="teams-choice${t.id === model.teamId ? ' selected' : ''}" data-team-open="${h(t.id)}" aria-pressed="${t.id === model.teamId}"><strong>${h(t.name)}</strong><span>${h(label(t.role))} · ${h(label(t.status))}</span></button>`).join('') : empty('You have not joined a team yet. Create one, or ask a team owner for a join code.')}<details class="teams-spaced"${core.getState().workspaceAccess?.canAuthor === false ? ' hidden' : ''}><summary>Create a team</summary><form id="teams-create-form">${textField('teams-new-name', 'name', 'Team name', '', 120)}<button type="submit" class="button button-primary">Create team</button>${note('Free prototype limit: up to 3 teams owned per account. Creating a team makes you its owner, not a site administrator.')}</form></details><details class="teams-spaced"><summary>Join a team</summary><form id="teams-join-form"><div class="field"><label for="teams-join-code">Private join code</label><input id="teams-join-code" name="token" type="password" maxlength="200" autocomplete="off" spellcheck="false" required></div><button type="submit" class="button button-secondary">Request to join</button>${note('Requesting to join shares your profile name and email with the team owner. Approval is required before you can see the playbook or member data.')}</form></details></aside>`;
  }
  function invitation() {
    if (!canManage()) return '';
    return `<section class="teams-invite"><h3>Invite a member</h3>${note('Share a code manually. A new member still needs explicit owner approval. Codes are shown once and cleared when you leave this team or hide this page.')}<button type="button" class="button button-secondary" data-team-action="invite">Generate a join code</button>${model.invite ? `<div class="field" id="teams-invite-output"><label for="teams-invite-code">Private join code · expires ${h(when(model.invite.expiresAt))}</label><input type="password" id="teams-invite-code" value="${h(model.invite.token)}" readonly autocomplete="off"><div class="teams-actions"><button type="button" class="text-button" data-team-action="copy-invite">Copy code</button><button type="button" class="text-button" data-team-action="show-invite">Show / hide code</button></div></div>` : ''}</section>`;
  }
  function overview() {
    return `${role() === 'owner' ? `<form id="teams-settings-form"><h3>Team settings</h3>${textField('teams-name', 'name', 'Team name', team().name, 120)}${area('teams-playbook', 'playbook', 'Team playbook for assigned practice', team().playbook, 4000)}${note('Use original or permissioned material and fictional details. This playbook supplies context for team assignments; it does not expose anyone’s personal history.')}<button type="submit" class="button button-primary">Save team settings</button></form>` : `<h3>Team playbook</h3>${team().playbook ? `<p class="teams-prewrap">${h(team().playbook)}</p>` : empty('The team owner has not added a playbook.')} ${note('Only the team owner can change the shared playbook.')}`}${invitation()}<div class="teams-boundary"><h3>What is shared?</h3><p>Assigned practice is saved in your own account. Sharing is a separate action. By default, a shared result contains skill statuses only. Transcript and detailed feedback sharing require an additional choice.</p><p>Owners and managers cannot browse your other practice history through Teams. Team access and site-wide account administration are separate.</p></div>`;
  }
  function membersPanel() {
    const members = list(model.detail.members);
    if (!members.length) return empty('Member details are restricted for your role.');
    return `<h3>Members and access</h3>${note(role() === 'owner' ? 'Approve join requests and choose a role. Removing access does not delete the person’s personal Academy account.' : 'Managers can assign practice and invite members. Only the owner can approve members or change access.')}<div class="teams-records">${members.map(m => `<article class="teams-record"><div><h4>${h(m.name || 'Team member')}</h4>${role() === 'owner' ? `<p>${h(m.email)} · ${m.emailVerified ? 'Verified identity' : 'Email not verified'}</p>` : ''}<p class="teams-note">${h(label(m.role))}${m.status ? ` · ${h(label(m.status))}` : ''}</p></div>${role() === 'owner' && m.role !== 'owner' ? `<form class="teams-member-form" data-user-id="${h(m.userId)}">${select(`teams-role-${h(m.userId)}`, 'role', 'Team role', [{ id: 'learner', label: 'Learner' }, { id: 'manager', label: 'Manager' }], m.role)}<div class="teams-actions"><button type="submit" class="button button-secondary">${m.status === 'pending' ? 'Approve membership' : m.status === 'removed' ? 'Restore access' : 'Save role'}</button>${m.status === 'active' ? `<button type="button" class="text-button danger" data-team-remove-member="${h(m.userId)}">Remove access</button>` : ''}</div></form>` : ''}</article>`).join('')}</div>`;
  }
  const skillOptions = [{ id: 'opening', label: 'Opening' }, { id: 'discovery', label: 'Discovery questions' }, { id: 'objections', label: 'Objection handling' }, { id: 'next_step', label: 'Clear next step' }];
  function assignmentForm() {
    if (!canManage()) return '';
    const learners = list(model.detail.members).filter(m => m.role === 'learner' && (!m.status || m.status === 'active'));
    const edit = list(model.detail.assignments).find(a => a.id === model.editAssignmentId && !a.archived) || {}, context = edit.scenarioContext || {}, buyer = edit.buyerSettings || {};
    return `<details class="teams-spaced"${edit.id ? ' open' : ''}><summary>${edit.id ? 'Edit a practice assignment' : 'Create a practice assignment'}</summary><form id="teams-assignment-form">${textField('teams-assignment-title', 'title', 'Assignment name', edit.title || '', 120)}<div class="teams-form-row">${select('teams-assignee', 'assigneeId', 'Who should practice?', [{ id: '', label: 'All active team members' }, ...learners.map(m => ({ id: m.userId, label: m.name || 'Team learner' }))], edit.assigneeId || '')}${select('teams-focus', 'focusSkill', 'Skill focus', skillOptions, edit.focusSkill || 'discovery')}</div><div class="teams-form-row">${select('teams-market', 'market', 'Practice type', [{ id: 'b2b', label: 'Sales: business to business' }, { id: 'b2c', label: 'Sales: business to consumer' }, { id: 'retail', label: 'Retail and customer service' }], edit.market || 'b2b')}${select('teams-call-type', 'callType', 'Conversation type (sales: cold or discovery; retail: floor, checkout or service desk)', [{ id: 'cold', label: 'Sales · Cold call' }, { id: 'discovery', label: 'Sales · Discovery call' }, { id: 'floor', label: 'Retail · On the sales floor' }, { id: 'checkout', label: 'Retail · At the checkout' }, { id: 'service', label: 'Retail · Service desk or support line' }], edit.callType || 'cold')}</div>${area('teams-offer', 'offer', 'Fictional offer', context.offer || '', 600, true)}${area('teams-buyer', 'buyer', 'Fictional buyer', context.buyer || '', 400, true)}${textField('teams-objective', 'objective', 'Conversation objective', context.objective || '', 400)}<div class="teams-form-row">${select('teams-attitude', 'attitude', 'Buyer attitude', ['friendly', 'neutral', 'skeptical', 'upset'].map(id => ({ id, label: label(id) })), buyer.attitude || 'neutral')}${select('teams-difficulty', 'difficulty', 'Difficulty', ['beginner', 'intermediate', 'advanced'].map(id => ({ id, label: label(id) })), buyer.difficulty || 'intermediate')}</div>${area('teams-background', 'background', 'Buyer background (optional)', buyer.background || '', 1200)}${note('Assigned calls use these settings so the practice matches the assignment. Automatic difficulty adjustment does not override them.')}<button type="submit" class="button button-primary">${edit.id ? 'Save assignment changes' : 'Create assignment'}</button>${edit.id ? '<button type="button" class="text-button" data-team-action="new-assignment">Start a new assignment</button>' : ''}</form></details>`;
  }
  function assignmentsPanel() {
    const assignments = list(model.detail.assignments);
    return `<h3>Team assignments</h3>${canManage()?`<p class="teams-note">Build reusable scenarios, offers, and buyer profiles in the practice library. Select this team from the workspace selector, then publish a scenario here.</p><a href="#/practice/scenarios" data-route="/practice/scenarios" class="button button-secondary">Open scenario library →</a>`:''}${assignmentForm()}${assignments.length ? assignments.map(a => `<article class="teams-record"><p class="eyebrow">${h(label(a.market))} · ${h(label(a.callType))} · ${h(skillOptions.find(s => s.id === a.focusSkill)?.label || a.focusSkill)}</p><h4>${h(a.title)}${a.archived ? ' · Archived' : ''}</h4><p>${h(a.scenarioContext?.buyer)}</p><p class="teams-note">${a.assigneeId ? a.assigneeId === userId() ? 'Assigned to you' : `Assigned to ${h(list(model.detail.members).find(m => m.userId === a.assigneeId)?.name || 'a team learner')}` : 'Assigned to all active members'} · Version ${Number(a.version) || 1} · ${h(label(a.buyerSettings?.difficulty))}</p>${!a.archived ? `<div class="teams-actions">${!a.assigneeId || a.assigneeId === userId() ? `<button type="button" class="button button-primary" data-team-practice="${h(a.id)}" data-voice="true">Voice practice</button><button type="button" class="button button-secondary" data-team-practice="${h(a.id)}" data-voice="false">Text practice</button>` : ''}${canManage() ? `<button type="button" class="text-button" data-team-edit-assignment="${h(a.id)}">Edit assignment</button><button type="button" class="text-button danger" data-team-archive="${h(a.id)}">Archive assignment</button>` : ''}</div>` : ''}</article>`).join('') : empty('No assignments are available. A team owner or manager can create one.')}`;
  }
  function matchingCalls(assignmentId) {
    const a = list(model.detail?.assignments).find(a => a.id === assignmentId);
    return list(core.getState().sessions).filter(s => a && !a.archived && s.mode === 'live' && Boolean(s.assessment || s.hasAssessment) && s.teamAssignment?.teamId === model.teamId && s.teamAssignment?.assignmentId === a.id && s.teamAssignment?.version === a.version);
  }
  function sharingForm() {
    const assignments = list(model.detail.assignments).filter(a => !a.archived && (!a.assigneeId || a.assigneeId === userId()));
    let selected = assignments.find(a => a.id === model.assignmentId) || assignments[0]; model.assignmentId = selected?.id || null;
    const calls = matchingCalls(model.assignmentId);
    return `<form id="teams-share-form"><h3>Share an assigned result</h3>${note('Nothing is shared automatically. Only assessed calls started from this assignment and matching its current version can be selected. Your unrelated personal calls are excluded.')} ${assignments.length ? `${select('teams-share-assignment', 'assignmentId', 'Assignment', assignments.map(a => ({ id: a.id, label: a.title })), model.assignmentId)}${calls.length ? `${select('teams-share-session', 'sessionId', 'Your completed assigned practice', calls.map(s => ({ id: s.id, label: `${s.buyerName || s.title || 'Assigned call'} · ${when(s.createdAt)}` })))}<label class="teams-checkbox"><input type="checkbox" id="teams-share-transcript" name="shareTranscript">Include this call’s transcript and detailed coaching, which the team owner and managers can read.</label>${note('Unchecked: share skill statuses only. Checked: include transcript and coaching within prototype size limits.')}<button type="submit" class="button button-primary">Share selected result</button>` : empty('Complete one of your assigned practices first, then return here. An assessed personal call cannot be attached to an assignment after the fact.')}` : empty('No active assignment is available for your account.')}</form>`;
  }
  function submissionHTML(s) {
    const a = list(model.detail.assignments).find(a => a.id === s.assignmentId), p = s.payload || {};
    return `<article class="teams-record"><h4>${h(a?.title || 'Assigned practice')}</h4><p>${h(s.userName || 'Team member')} · ${h(when(s.createdAt))}</p>${s.revokedAt ? note(`Sharing withdrawn ${when(s.revokedAt)}. A new practice is needed to share a fresh result.`) : `<div class="teams-shared-skills">${list(p.skills).map(k => `<span><strong>${h(skillOptions.find(x => x.id === k.skillId)?.label || k.skillId)}</strong> ${h(label(k.status))}</span>`).join('')}</div>${s.shareTranscript || p.sharedTranscript ? `<details class="teams-spaced"><summary>Shared transcript and coaching</summary>${p.assessment?.summary ? `<p>${h(p.assessment.summary)}</p>` : ''}${list(p.assessment?.skills).map(k => `<section class="teams-coaching"><strong>${h(skillOptions.find(x => x.id === k.skillId)?.label || k.skillId)} · ${h(label(k.status))}</strong><p>${h(k.rationale)}</p></section>`).join('')}<div class="teams-transcript">${list(p.transcript).slice(0, 200).map(t => `<div><span>${h(label(t.role))}</span><p>${h(t.text)}</p></div>`).join('')}</div></details>` : note('Skill-status summary only. The transcript and detailed feedback were not shared.')}${s.userId === userId() ? `<button type="button" class="text-button danger" data-team-withdraw="${h(s.id)}">Withdraw sharing</button>` : ''}`}</article>`;
  }
  function sharedPanel() {
    return `${sharingForm()}<section class="teams-spaced"><h3>${canManage() ? 'Explicitly shared assigned results' : 'Your sharing history'}</h3>${note(canManage() ? 'These results were explicitly shared by their learners. Personal call histories are not available to team managers.' : 'You can withdraw your own share. Withdrawing clears the stored shared payload, but cannot remove copies someone already made.')} ${list(model.detail.submissions).length ? model.detail.submissions.map(submissionHTML).join('') : empty('No results have been shared.')}</section>`;
  }
  function analyticsPanel() {
    const teamId = model.teamId, cached = model.analytics;
    if (!window.AcademyTeamAnalytics) return empty('Team analytics could not be loaded.');
    if (!cached || cached.teamId !== teamId) {
      model.analytics = { teamId, loading: true };
      window.AcademyTeamAnalytics.load(teamId).then(report => { if (model.teamId === teamId && model.analytics?.loading) { model.analytics = { teamId, report }; if (model.panel === 'analytics') render(); } })
        .catch(err => { if (model.teamId === teamId) { model.analytics = { teamId, error: err?.message || 'Team analytics could not be loaded.' }; if (model.panel === 'analytics') render(); } });
    }
    const current = model.analytics;
    if (current.error) return `${empty(current.error)}<button type="button" class="button button-secondary" data-team-action="analytics-retry">Try again</button>`;
    if (current.loading) return empty('Loading team analytics…');
    return window.AcademyTeamAnalytics.html(current.report);
  }
  function detailHTML() {
    if (!model.detail) return `<div class="panel teams-card"><h2>Choose a team</h2>${empty('Open a team on the left to see its playbook, assignments, and sharing options. The personal Manager sandbox remains a separate tool.')}</div>`;
    if (!active()) return `<div class="panel teams-card"><p class="eyebrow">Membership pending</p><h2>${h(team().name)}</h2><p class="section-description">Your join request is waiting for owner approval. The team playbook, roster, assignments, and shared results remain private until then.</p><button type="button" class="button button-secondary" data-team-action="refresh">Check approval status</button></div>`;
    const panels = [['overview', 'Overview'], ...(canManage() ? [['analytics', 'Analytics'], ['members', 'Members']] : []), ['assignments', 'Assignments'], ['shared', 'Shared results']];
    if (!panels.some(([id]) => id === model.panel)) model.panel = 'overview';
    return `<div class="panel teams-card"><div class="teams-detail-heading"><div><p class="eyebrow">${h(label(role()))} for this team</p><h2>${h(team().name)}</h2></div></div><div class="teams-tabs" role="tablist" aria-label="Team sections">${panels.map(([id, title]) => `<button type="button" role="tab" id="team-tab-${id}" aria-controls="team-panel-${id}" aria-selected="${id === model.panel}" tabindex="${id === model.panel ? 0 : -1}" data-team-panel="${id}">${title}</button>`).join('')}</div>${panels.map(([id]) => `<section id="team-panel-${id}" role="tabpanel" aria-labelledby="team-tab-${id}"${id !== model.panel ? ' hidden' : ''}>${id === model.panel ? ({ overview, analytics: analyticsPanel, members: membersPanel, assignments: assignmentsPanel, shared: sharedPanel }[id])() : ''}</section>`).join('')}</div>`;
  }
  function render() {
    if (model.loginRequired) { $('teams-content').innerHTML = `<div class="panel teams-card"><h2>Teams need a signed-in account</h2><p class="section-description">The local prototype does not simulate team access. Use the hosted Academy so memberships and sharing are connected to real signed-in users.</p><a class="button button-primary" href="https://ai-sales-academy-mvp.vercel.app/login" target="_blank" rel="noopener noreferrer">Open the hosted Academy</a></div>`; return; }
    $('teams-content').innerHTML = `<div class="teams-layout">${sidebar()}<div class="teams-detail">${detailHTML()}</div></div>`;
  }
  async function submit(event) {
    const form = event.target.closest('form'); if (!form || !$('teams-view').contains(form)) return;
    event.preventDefault(); if (model.pending || !form.reportValidity()) return;
    const button = form.querySelector('[type=submit]'); let result;
    if (form.id === 'teams-create-form') { result = await request('/api/teams', { name: value(form, 'name') }, 'POST', button); if (result) { accept(result); model.panel = 'overview'; await load(); status('Team created. You own this team only.'); } }
    else if (form.id === 'teams-join-form') { result = await request('/api/teams/join', { token: value(form, 'token').trim() }, 'POST', button); if (result) { clearInvite(); accept(result); model.panel = 'overview'; await load(); status('Join request saved. Owner approval is required.'); } }
    else if (form.id === 'teams-settings-form') { result = await request(`/api/teams/${encodeURIComponent(model.teamId)}`, { name: value(form, 'name'), playbook: value(form, 'playbook') }, 'PUT', button); if (result) { accept(result); render(); status('Team settings saved.'); } }
    else if (form.classList.contains('teams-member-form')) { result = await request(`/api/teams/${encodeURIComponent(model.teamId)}/members/${encodeURIComponent(form.dataset.userId)}`, { role: value(form, 'role'), status: 'active' }, 'PUT', button); if (result) { accept(result); await refreshDetail('Member access updated.'); } }
    else if (form.id === 'teams-assignment-form') { result = await request(`/api/teams/${encodeURIComponent(model.teamId)}/assignments`, { ...(model.editAssignmentId ? { id: model.editAssignmentId } : {}), title: value(form, 'title'), assigneeId: value(form, 'assigneeId') || null, focusSkill: value(form, 'focusSkill'), market: value(form, 'market'), callType: value(form, 'callType'), scenarioContext: { offer: value(form, 'offer'), buyer: value(form, 'buyer'), objective: value(form, 'objective') }, buyerSettings: { attitude: value(form, 'attitude'), difficulty: value(form, 'difficulty'), background: value(form, 'background') } }, 'POST', button); if (result) { model.editAssignmentId = null; await refreshDetail('Assignment saved.'); } }
    else if (form.id === 'teams-share-form') { const sessionId = value(form, 'sessionId'), assignmentId = value(form, 'assignmentId'); if (!matchingCalls(assignmentId).some(s => s.id === sessionId)) { error(new Error('Choose a completed call started from the current assignment.')); return; } result = await request(`/api/teams/${encodeURIComponent(model.teamId)}/assignments/${encodeURIComponent(assignmentId)}/submissions`, { sessionId, shareTranscript: form.elements.shareTranscript.checked === true }, 'POST', button); if (result) await refreshDetail('Assigned result shared with this team’s owner and managers.'); }
  }
  async function click(event) {
    const target = event.target.closest('button'); if (!target || !$('teams-view').contains(target)) return;
    if (target.dataset.teamOpen) { await selectTeam(target.dataset.teamOpen); return; }
    if (target.dataset.teamPanel) { model.panel = target.dataset.teamPanel; render(); return; }
    if (target.dataset.teamAction === 'analytics-retry') { model.analytics = null; render(); return; }
    if (target.dataset.teamEditAssignment) { model.editAssignmentId = target.dataset.teamEditAssignment; model.panel = 'assignments'; render(); $('teams-assignment-title')?.focus(); return; }
    if (target.dataset.teamAction === 'new-assignment') { model.editAssignmentId = null; render(); return; }
    if (target.dataset.teamAction === 'refresh') { await load(); return; }
    if (target.dataset.teamAction === 'invite') { const result = await request(`/api/teams/${encodeURIComponent(model.teamId)}/invites`, {}, 'POST', target); if (result) { model.invite = result; render(); status('A new private join code is ready. Share it manually; owner approval is still required.'); } return; }
    if (target.dataset.teamAction === 'copy-invite') { if (!model.invite?.token) return; try { await navigator.clipboard.writeText(model.invite.token); status('Join code copied. Share it only with the intended person.'); } catch { error(new Error('Clipboard access is unavailable. Show the code, select it, and copy it manually.')); } return; }
    if (target.dataset.teamAction === 'show-invite') { const input = $('teams-invite-code'); if (input) input.type = input.type === 'password' ? 'text' : 'password'; return; }
    if (target.dataset.teamPractice) {
      if (!core.getState().settings?.keyConfigured) { core.openSettings(); return; }
      const key = `${model.teamId}:${target.dataset.teamPractice}`; model.practice[key] ||= core.requestId();
      const result = await request(`/api/teams/${encodeURIComponent(model.teamId)}/assignments/${encodeURIComponent(target.dataset.teamPractice)}/practice`, { requestId: model.practice[key] }, 'POST', target);
      if (result) { delete model.practice[key]; clearInvite(); window.AcademyFeatures?.launchSessionResponse?.(result, { voice: target.dataset.voice === 'true' }); } return;
    }
    if (target.dataset.teamRemoveMember) { if (!window.confirm('Remove this person’s team access? Their personal Academy account stays intact.')) return; const m = list(model.detail?.members).find(m => m.userId === target.dataset.teamRemoveMember); const result = await request(`/api/teams/${encodeURIComponent(model.teamId)}/members/${encodeURIComponent(target.dataset.teamRemoveMember)}`, { status: 'removed', role: m?.role || 'learner' }, 'PUT', target); if (result) await refreshDetail('Team access removed.'); return; }
    if (target.dataset.teamArchive) { if (!window.confirm('Archive this assignment? It will no longer accept new practices.')) return; const result = await request(`/api/teams/${encodeURIComponent(model.teamId)}/assignments/${encodeURIComponent(target.dataset.teamArchive)}`, undefined, 'DELETE', target); if (result) await refreshDetail('Assignment archived.'); return; }
    if (target.dataset.teamWithdraw) { if (!window.confirm('Withdraw this shared result and clear the team’s stored copy? Copies someone already made cannot be removed.')) return; const result = await request(`/api/teams/${encodeURIComponent(model.teamId)}/submissions/${encodeURIComponent(target.dataset.teamWithdraw)}`, undefined, 'DELETE', target); if (result) await refreshDetail('Sharing withdrawn.'); }
  }
  async function open() { core.rememberDraft(); core.showView('teams'); if (model.teams === null) await load(); else render(); }
  $('teams-nav')?.addEventListener('click', () => { open().catch(error); });
  $('teams-refresh').addEventListener('click', () => { load().catch(error); });
  $('teams-view').addEventListener('submit', event => { submit(event).catch(error); });
  $('teams-view').addEventListener('click', event => { click(event).catch(error); });
  $('teams-view').addEventListener('change', event => { if (event.target.id === 'teams-share-assignment') { model.assignmentId = event.target.value; render(); } });
  $('teams-view').addEventListener('keydown', event => { const tabs = [...document.querySelectorAll('[data-team-panel]')], i = tabs.indexOf(event.target); if (i < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; event.preventDefault(); const j = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (i + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length; model.panel = tabs[j].dataset.teamPanel; render(); $(`team-tab-${model.panel}`).focus(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') clearInvite(); });
  window.addEventListener('pagehide', clearInvite);
  core.addViews({ teams: 'Teams' });
  window.AcademyTeams = Object.freeze({ open, load, onBootstrap: () => { clearInvite(); model.teams = null; model.detail = null; model.teamId = null; model.editAssignmentId = null; model.assignmentId = null; model.loginRequired = false; model.practice = Object.create(null); }, onViewChange: name => { if (name !== 'teams') clearInvite(); } });
  render();
})();
