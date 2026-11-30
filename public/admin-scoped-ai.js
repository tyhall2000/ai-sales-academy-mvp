'use strict';
(() => {
  const byId = id => document.getElementById(id);
  const endpoint = '/api/admin/ai/scopes';
  const models = [
    ['textModel', 'Text practice model', 'textModels'],
    ['coachingModel', 'Coaching model', 'textModels'],
    ['toolsModel', 'Tools model', 'textModels'],
    ['liveModel', 'Live voice model', 'liveModels'],
  ];
  const limits = [
    ['dailyLimit', 'Requests per day', 0, 1000],
    ['maxCallSeconds', 'Maximum call length (seconds)', 30, 240],
  ];
  const permissions = [
    ['textEnabled', 'Text practice'],
    ['liveEnabled', 'Live voice'],
    ['coachingEnabled', 'AI coaching'],
    ['toolsEnabled', 'AI tools'],
  ];
  const sourceNames = { platform: 'Sitewide', account: 'Account', team: 'Team' };
  const descriptions = {
    account: 'Account model choices apply to personal practice and the owner demo. Account limits and pauses also apply in teams. For team practice, the team chooses the models.',
    team: 'Team model choices apply to practice in this team. The daily budget is shared by its members. Each member’s account limits and permissions still apply.',
  };

  function feedback(node, message = '') {
    node.textContent = message;
    node.hidden = !message;
  }

  function makeOption(value, label) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    return option;
  }

  function create({ api, onSaved }) {
    const el = suffix => byId('admin-policy-' + suffix);
    const teamEl = suffix => byId('admin-team-' + suffix);
    const dialog = el('dialog');
    const form = el('form');
    const editor = el('editor');
    const context = el('context');
    const drafts = new Map();
    const controls = new Map();
    let ownerId;
    let active = false;
    let selection;
    let resume;
    let state;
    let listingSequence = 0;
    let editorSequence = 0;
    let previewSequence = 0;
    let teamPage = 1;
    let teamPages = 1;
    let teamSearch = '';

    function setButtons() {
      const lock = !state || state.saving;
      const changed = Boolean(state && Object.keys(getEdits()).length);
      el('preview-button').disabled = lock || state.conflict || state.previewing;
      el('save').disabled = lock || !changed || !state.previewToken;
      el('close').disabled = Boolean(state?.saving);
      el('cancel').disabled = Boolean(state?.saving);
      context.disabled = lock;
      for (const control of controls.values()) control.disabled = lock;
      editor.setAttribute('aria-busy', String(Boolean(state?.saving)));
    }

    function showError(error) {
      if (error.code === 'AI_POLICY_CONFLICT' || (error.status === 409 && error.code !== 'AI_POLICY_PREVIEW_REQUIRED')) {
        if (state) state.conflict = true;
        el('reload').hidden = false;
        feedback(el('error'), 'This policy or its team memberships changed. Reload the latest settings. Your edits will be kept for a new preview.');
      } else if (error.code === 'AI_POLICY_PREVIEW_REQUIRED') {
        feedback(el('error'), 'That preview has expired or the applied policy changed. Preview your edits again before saving.');
      } else {
        feedback(el('error'), ({
          INVALID_SCOPED_AI_POLICY: 'Check the selected models and the limits, then try again.',
          CSRF_REJECTED: 'Refresh the Owner Dashboard before saving changes.',
          OWNER_REQUIRED: 'Your current session does not have owner access.',
          RATE_LIMITED: 'Wait a minute before checking or saving the policy again.',
        })[error.code] || (error.status === 404 ? 'This account or team is no longer available.' : 'The policy could not be loaded or saved. Try again.'));
      }
    }

    function formatCap(value) {
      if (value === 0) return 'Paused · 0 requests/day';
      return Number.isInteger(value) ? value.toLocaleString() + ' requests/day' : 'No separate cap';
    }

    function addPreviewValue(label, value, source) {
      const term = document.createElement('dt');
      term.textContent = label;
      const definition = document.createElement('dd');
      definition.textContent = value;
      if (sourceNames[source]) {
        const from = document.createElement('small');
        from.textContent = sourceNames[source];
        definition.append(from);
      }
      el('preview-values').append(term, definition);
    }

    function showPreview(effective, message, usage) {
      el('preview-help').textContent = message;
      el('preview-values').replaceChildren();
      if (!effective) return;
      const sources = effective.sources || {};
      for (const [key, label, collection] of models) {
        const model = state.choices[collection]?.find(choice => choice.id === effective[key]);
        addPreviewValue(label, model?.name || effective[key] || 'Unavailable', sources[key]);
      }
      const contextIsTeam = selection.type === 'team' || context.value !== '';
      const caps = [
        ['Sitewide shared limit', effective.dailyLimit, 'platform', usage?.requests],
        ...(selection.type === 'account'
          ? [['Account limit', effective.accountDailyLimit, sources.accountDailyLimit || 'account', usage?.accountRequests]]
          : []),
        ...(contextIsTeam ? [['Team shared limit', effective.teamDailyLimit, sources.teamDailyLimit || 'team', usage?.teamRequests]] : []),
      ];
      for (const [label, cap, source, used] of caps) {
        const consumption = Number.isInteger(used) && Number.isInteger(cap) ? ' · ' + used.toLocaleString() + ' used today' : '';
        addPreviewValue(label, formatCap(cap) + consumption, source);
      }
      addPreviewValue('Maximum call length', effective.maxCallSeconds + ' seconds', sources.maxCallSeconds);
      const allAiPaused = caps.some(([, cap]) => cap === 0);
      for (const [key, label] of permissions) {
        addPreviewValue(label, effective[key] ? (allAiPaused ? 'Allowed by rule · budget paused' : 'Allowed') : 'Paused', sources[key]);
      }
    }

    function renderControl(container, key, label, control, value) {
      const row = document.createElement('div');
      row.className = 'admin-field';
      const title = document.createElement('label');
      control.id = 'admin-policy-' + key;
      title.htmlFor = control.id;
      title.textContent = label;
      control.value = value ?? '';
      row.append(title, control);
      container.append(row);
      controls.set(key, control);
    }

    function renderFields(draft, choices) {
      const modelGroup = el('models');
      const limitGroup = el('limits');
      const permissionGroup = el('permissions');
      for (const group of [modelGroup, limitGroup, permissionGroup]) group.replaceChildren();
      controls.clear();
      for (const [key, label, collection] of models) {
        const select = document.createElement('select');
        const options = choices[collection] || [];
        select.append(makeOption('', 'Inherit model'));
        for (const model of options) select.append(makeOption(model.id, model.name || model.id));
        if (draft[key] && !options.some(model => model.id === draft[key])) {
          select.append(makeOption(draft[key], draft[key] + ' (unavailable)'));
        }
        renderControl(modelGroup, key, label, select, draft[key]);
      }
      for (const [key, label, min, max] of limits) {
        const input = document.createElement('input');
        input.type = 'number';
        input.inputMode = 'numeric';
        input.min = min;
        input.max = max;
        input.step = '1';
        input.placeholder = 'Inherit';
        renderControl(limitGroup, key, label, input, draft[key]);
      }
      for (const [key, label] of permissions) {
        const select = document.createElement('select');
        select.append(makeOption('', 'Inherit'), makeOption('true', 'Allow'), makeOption('false', 'Pause'));
        renderControl(permissionGroup, key, label, select, draft[key]);
      }
      if (selection.type === 'account') {
        const select = document.createElement('select');
        select.append(makeOption('', 'Automatic: school email or their choice'), makeOption('true', 'On'), makeOption('false', 'Off'));
        renderControl(permissionGroup, 'studentPractice', 'Student practice (interviews & presentations)', select, draft.studentPractice === undefined || draft.studentPractice === null ? '' : String(draft.studentPractice));
      }
    }

    function readPolicy() {
      const pairs = [];
      for (const [key] of models) pairs.push([key, controls.get(key).value || null]);
      for (const [key] of limits) {
        const input = controls.get(key);
        pairs.push([key, input.value ? input.valueAsNumber : null]);
      }
      for (const key of [...permissions.map(([key]) => key), ...(controls.has('studentPractice') ? ['studentPractice'] : [])]) {
        const value = controls.get(key).value;
        pairs.push([key, value === '' ? null : value === 'true']);
      }
      return Object.fromEntries(pairs);
    }

    function getEdits() {
      return Object.fromEntries(Object.entries(readPolicy()).filter(([key, value]) => value !== (state.policy[key] ?? null)));
    }

    function draftKey({ type, id }) {
      return type + '/' + id;
    }

    function rememberDraft() {
      if (!state || !selection || [...controls.values()].some(control => !control.validity.valid)) return;
      const edits = getEdits();
      const key = draftKey(selection);
      if (Object.keys(edits).length || context.value) drafts.set(key, { edits, contextId: context.value, revision: state.revision });
      else drafts.delete(key);
    }

    function renderResult(result) {
      const { target, policy, choices, contexts, effective, revision, usage } = result;
      const cached = drafts.get(draftKey(selection));
      state = { policy, choices, revision, previewToken: null, previewing: false, saving: false, conflict: false };
      el('title').textContent = target.name || target.email || (selection.type === 'team' ? 'Team AI policy' : 'Account AI policy');
      el('target').textContent = target.email || '';
      context.replaceChildren(makeOption('', 'Personal practice'));
      for (const team of contexts || []) context.append(makeOption(team.id, team.name));
      if (cached?.contextId && (contexts || []).some(team => team.id === cached.contextId)) context.value = cached.contextId;
      el('context-field').hidden = selection.type !== 'account' || !contexts?.length;
      renderFields({ ...policy, ...cached?.edits }, choices);
      const changed = Object.keys(getEdits()).length > 0;
      if (changed || context.value) {
        showPreview(null, 'Preview this workspace to see what applies.');
        const message = changed && cached.revision !== revision
          ? 'The saved policy changed. Your edits were kept. Preview them against the latest policy.'
          : changed ? 'Your unsaved edits are restored.' : '';
        feedback(el('status'), message);
      } else {
        showPreview(effective, selection.type === 'team'
          ? 'Current saved team settings before any member-specific restrictions.'
          : 'Current saved policy for personal practice.', usage);
        feedback(el('status'));
      }
      el('reload').hidden = true;
      editor.hidden = false;
      setButtons();
    }

    async function open(type, id, name) {
      if (!active) return;
      rememberDraft();
      state = null;
      selection = { type, id, name };
      const request = ++editorSequence;
      el('kind').textContent = type === 'team' ? 'TEAM AI POLICY' : 'ACCOUNT AI POLICY';
      el('title').textContent = name || 'AI policy';
      el('target').textContent = '';
      el('description').textContent = descriptions[type];
      el('reload').hidden = true;
      editor.hidden = true;
      feedback(el('error'));
      feedback(el('status'), 'Loading saved policy…');
      if (!dialog.open) dialog.showModal();
      setButtons();
      try {
        const result = await api(endpoint + '/' + type + '/' + encodeURIComponent(id));
        if (request === editorSequence && active) renderResult(result);
      } catch (error) {
        if (request !== editorSequence || !active) return;
        feedback(el('status'));
        el('reload').hidden = error.status === 404;
        showError(error);
      }
    }

    function invalidatePreview() {
      if (!state || state.saving) return;
      ++previewSequence;
      state.previewing = false;
      state.previewToken = null;
      feedback(el('status'));
      if (!state.conflict) feedback(el('error'));
      rememberDraft();
      showPreview(null, 'Preview your current selections to see what applies.');
      setButtons();
    }

    async function preview() {
      if (!state || state.previewing || state.saving || state.conflict || !form.reportValidity()) return;
      const request = ++previewSequence;
      const generation = editorSequence;
      const { type, id } = selection;
      state.previewing = true;
      state.previewToken = null;
      feedback(el('error'));
      feedback(el('status'), 'Checking how these settings apply…');
      showPreview(null, 'Checking against the current sitewide and workspace settings.');
      setButtons();
      try {
        const result = await api(endpoint + '/' + type + '/' + encodeURIComponent(id) + '/preview', {
          revision: state.revision,
          policy: readPolicy(),
          teamId: context.value || null,
        }, 'POST');
        if (generation !== editorSequence || request !== previewSequence) return;
        state.previewToken = result.previewToken;
        showPreview(result.effective, type === 'team'
          ? 'Team draft preview before any member-specific restrictions.'
          : 'Draft preview for ' + context.selectedOptions[0].textContent + '.', result.usage);
        feedback(el('status'), 'Preview ready. Review the effective settings before saving.');
      } catch (error) {
        if (generation !== editorSequence || request !== previewSequence) return;
        feedback(el('status'));
        showPreview(null, 'Preview the draft before saving.');
        showError(error);
      } finally {
        if (generation === editorSequence && request === previewSequence) {
          state.previewing = false;
          setButtons();
        }
      }
    }

    async function save(event) {
      event.preventDefault();
      if (!state?.previewToken || state.saving || !Object.keys(getEdits()).length || !form.reportValidity()) return;
      const generation = editorSequence;
      const { type, id } = selection;
      const teamId = context.value;
      const draft = { revision: state.revision, policy: readPolicy(), teamId: teamId || null, previewToken: state.previewToken };
      state.saving = true;
      feedback(el('error'));
      feedback(el('status'), 'Saving AI policy…');
      setButtons();
      try {
        const result = await api(endpoint + '/' + type + '/' + encodeURIComponent(id), draft, 'PUT');
        onSaved?.();
        if (generation !== editorSequence) return;
        const key = draftKey(selection);
        if (teamId) drafts.set(key, { edits: {}, contextId: teamId, revision: result.revision });
        else drafts.delete(key);
        renderResult(result);
        if (teamId && context.value && result.effective) {
          showPreview(result.effective, 'Saved policy for ' + context.selectedOptions[0].textContent + '.', result.usage);
        }
        feedback(el('status'), 'AI policy saved.');
      } catch (error) {
        if (generation !== editorSequence) return;
        state.previewToken = null;
        feedback(el('status'));
        showPreview(null, 'Preview the draft again before saving.');
        showError(error);
      } finally {
        if (generation === editorSequence) {
          state.saving = false;
          setButtons();
        }
      }
    }

    async function loadTeams(page = 1) {
      if (!active) return;
      const request = ++listingSequence;
      const list = teamEl('list');
      list.replaceChildren();
      list.setAttribute('aria-busy', 'true');
      teamEl('pagination').hidden = true;
      feedback(teamEl('error'));
      teamEl('count').textContent = 'Loading teams…';
      try {
        const query = new URLSearchParams({ type: 'team', search: teamSearch, page: String(page) });
        const result = await api(endpoint + '?' + query);
        if (request !== listingSequence || !active) return;
        teamPage = result.page;
        teamPages = result.pages;
        teamEl('count').textContent = result.total + ' matching ' + (result.total === 1 ? 'team' : 'teams');
        if (!result.targets.length) {
          const empty = document.createElement('li');
          empty.className = 'admin-note';
          empty.textContent = 'No matching teams.';
          list.append(empty);
        }
        for (const team of result.targets) {
          const row = document.createElement('li');
          const title = document.createElement('strong');
          title.textContent = team.name;
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'admin-button';
          button.textContent = 'Edit AI policy';
          button.setAttribute('aria-label', 'Edit AI policy for ' + team.name);
          button.addEventListener('click', () => { void open('team', team.id, team.name); });
          row.append(title, button);
          list.append(row);
        }
        teamEl('pagination').hidden = teamPages <= 1;
        teamEl('page').textContent = 'Page ' + teamPage + ' of ' + teamPages;
        teamEl('prev').disabled = teamPage <= 1;
        teamEl('next').disabled = teamPage >= teamPages;
      } catch {
        if (request !== listingSequence || !active) return;
        teamEl('count').textContent = '';
        feedback(teamEl('error'), 'The team list could not be loaded. Search again to retry.');
      } finally {
        if (request === listingSequence) list.setAttribute('aria-busy', 'false');
      }
    }

    function closeEditor() {
      rememberDraft();
      ++editorSequence;
      state = null;
      selection = null;
      if (dialog.open) dialog.close();
      el('title').textContent = 'AI policy';
      el('target').textContent = '';
      el('description').textContent = '';
      for (const suffix of ['models', 'limits', 'permissions', 'preview-values', 'context']) el(suffix).replaceChildren();
      controls.clear();
      editor.hidden = true;
      feedback(el('status'));
      feedback(el('error'));
      el('reload').hidden = true;
      setButtons();
    }

    function suspend() {
      active = false;
      ++listingSequence;
      if (selection && dialog.open) resume = selection;
      closeEditor();
      byId('admin-team-policies').hidden = true;
      teamEl('list').replaceChildren();
      teamEl('count').textContent = '';
      feedback(teamEl('error'));
    }

    function reset() {
      suspend();
      drafts.clear();
      ownerId = null;
      resume = null;
      teamPage = 1;
      teamSearch = '';
      teamEl('search').value = '';
    }

    function show(id) {
      if (!id) {
        reset();
        return;
      }
      if (ownerId !== id) reset();
      ownerId = id;
      active = true;
      byId('admin-team-policies').hidden = false;
      void loadTeams(teamPage);
      if (resume) {
        const { type, id: targetId, name } = resume;
        resume = null;
        void open(type, targetId, name);
      }
    }

    teamEl('search-form').addEventListener('submit', event => {
      event.preventDefault();
      teamSearch = teamEl('search').value.trim();
      void loadTeams();
    });
    teamEl('prev').addEventListener('click', () => { if (teamPage > 1) void loadTeams(teamPage - 1); });
    teamEl('next').addEventListener('click', () => { if (teamPage < teamPages) void loadTeams(teamPage + 1); });
    form.addEventListener('input', event => { if (event.target !== context) invalidatePreview(); });
    context.addEventListener('change', invalidatePreview);
    form.addEventListener('submit', save);
    el('preview-button').addEventListener('click', preview);
    el('reload').addEventListener('click', () => {
      if (selection) void open(selection.type, selection.id, selection.name);
    });
    for (const suffix of ['close', 'cancel']) el(suffix).addEventListener('click', closeEditor);
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      if (!state?.saving) closeEditor();
    });
    return { open, show, suspend, reset };
  }

  window.AcademyScopedAI = Object.freeze({ create });
})();
