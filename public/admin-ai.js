'use strict';
(() => {
  const section = document.getElementById('admin-ai-controls');
  if (!section) return;

  const ENDPOINT = '/api/admin/ai';
  const MAX_SCENARIOS = 32;
  const el = suffix => document.getElementById(`admin-ai-${suffix}`);
  const field = suffix => el(suffix).value.trim();
  const optionalModel = model => model === null || typeof model === 'string';

  function create({ api, onSaved }) {
    const dialog = el('dialog');
    const modelForm = el('form');
    const scenarioForm = el('scenario-form');
    const list = el('scenario-list');
    const rowButtons = new Map();
    let snapshot = null;
    let ownerId = null;
    let generation = 0;
    let unlocked = false;
    let busy = false;
    let conflict = false;
    let editor = null;
    let reloadNeeded = false;

    function feedback(suffix, message = '') {
      const node = el(suffix);
      node.textContent = message;
      node.hidden = !message;
    }

    function modelValues() {
      return {
        textModel: field('text-model'),
        coachingModel: field('coaching-model') || null,
        toolsModel: field('tools-model') || null,
        liveModel: field('live-model'),
        textEnabled: el('text-enabled').checked,
        liveEnabled: el('live-enabled').checked,
        dailyLimit: el('daily-limit').valueAsNumber,
        perAccountDailyLimit: el('account-limit').valueAsNumber,
        maxCallSeconds: el('call-limit').valueAsNumber,
      };
    }

    function modelsChanged() {
      if (!snapshot) return false;
      return Object.entries(modelValues()).some(([key, value]) => value !== snapshot.settings[key]);
    }

    function setButtons() {
      const locked = !unlocked || busy || conflict || !snapshot;
      el('save').disabled = locked || !modelsChanged();
      el('reload').disabled = !unlocked || busy;
      el('reload').hidden = !reloadNeeded;
      el('add').disabled = locked || (snapshot?.settings.scenarios.length ?? 0) >= MAX_SCENARIOS;
      el('restore').disabled = locked;
      el('scenario-save').disabled = locked;
      el('cancel').disabled = busy;
      el('dialog-close').disabled = busy;
      for (const control of modelForm.querySelectorAll('input,select')) control.disabled = busy;
      const fields = el('scenario-fields');
      for (const control of fields.querySelectorAll('input,select,textarea')) control.disabled = busy || fields.hidden;
      for (const button of list.querySelectorAll('button')) button.disabled = locked || button.dataset.unavailable === 'true';
      section.setAttribute('aria-busy', String(busy));
    }

    function modelOptions(suffix, models, selected, canInherit = false) {
      const select = el(suffix);
      select.replaceChildren();
      if (canInherit) {
        const inherited = document.createElement('option');
        inherited.value = '';
        inherited.textContent = 'Use text practice model';
        select.append(inherited);
      }
      for (const model of models) {
        const option = document.createElement('option');
        option.value = model.id;
        option.textContent = model.name || model.id;
        select.append(option);
      }
      select.value = selected ?? '';
    }

    function renderModels() {
      const { settings, choices } = snapshot;
      modelOptions('text-model', choices.textModels, settings.textModel);
      modelOptions('coaching-model', choices.textModels, settings.coachingModel, true);
      modelOptions('tools-model', choices.textModels, settings.toolsModel, true);
      modelOptions('live-model', choices.liveModels, settings.liveModel);
      el('text-enabled').checked = settings.textEnabled;
      el('live-enabled').checked = settings.liveEnabled;
      el('daily-limit').value = settings.dailyLimit;
      el('account-limit').value = settings.perAccountDailyLimit;
      el('call-limit').value = settings.maxCallSeconds;
    }

    function renderScenarios() {
      list.replaceChildren();
      rowButtons.clear();
      const scenarios = snapshot.settings.scenarios;
      for (const [index, scenario] of scenarios.entries()) {
        const row = document.createElement('li');
        const copy = document.createElement('div');
        const title = document.createElement('strong');
        const details = document.createElement('p');
        title.textContent = scenario.title;
        details.textContent = [
          scenario.market === 'b2c' ? 'B2C' : 'B2B',
          scenario.callType === 'discovery' ? 'Discovery call' : 'Cold call',
          scenario.enabled ? 'Visible' : 'Hidden',
        ].join(' · ');
        copy.append(title, details);
        if (scenario.summary) {
          const summary = document.createElement('p');
          summary.textContent = scenario.summary;
          copy.append(summary);
        }

        const actions = document.createElement('div');
        actions.className = 'admin-ai-list-actions';
        const buttons = {};
        function addAction({ key, label, accessibleLabel, unavailable = false, onClick, compact = false }) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = compact ? 'admin-button admin-ai-move' : 'admin-button';
          button.textContent = label;
          button.setAttribute('aria-label', accessibleLabel);
          if (compact) button.title = accessibleLabel;
          if (unavailable) button.dataset.unavailable = 'true';
          button.addEventListener('click', onClick);
          actions.append(button);
          buttons[key] = button;
        }
        addAction({ key: 'up', label: '↑', accessibleLabel: `Move ${scenario.title} up`, unavailable: index === 0, onClick: () => moveScenario(scenario.id, -1), compact: true });
        addAction({ key: 'down', label: '↓', accessibleLabel: `Move ${scenario.title} down`, unavailable: index === scenarios.length - 1, onClick: () => moveScenario(scenario.id, 1), compact: true });
        for (const [action, label] of [['edit', 'Edit'], ['duplicate', 'Duplicate'], ['remove', 'Remove']]) {
          addAction({ key: action, label, accessibleLabel: `${label} ${scenario.title}`, unavailable: action === 'duplicate' && scenarios.length >= MAX_SCENARIOS, onClick: () => openEditor(action, scenario) });
        }
        rowButtons.set(scenario.id, buttons);
        row.append(copy, actions);
        list.append(row);
      }
      el('empty').hidden = snapshot.settings.scenarios.length !== 0;
    }

    function render(result, { keepModelDraft = false } = {}) {
      const settings = result?.settings;
      if (!Number.isInteger(result?.revision) || !settings || !Array.isArray(settings.scenarios) ||
          typeof settings.textEnabled !== 'boolean' || typeof settings.liveEnabled !== 'boolean' ||
          !Number.isInteger(settings.perAccountDailyLimit) ||
          !optionalModel(settings.coachingModel) || !optionalModel(settings.toolsModel) ||
          !Array.isArray(result.defaults?.scenarios) || !result.choices?.textModels?.length || !result.choices?.liveModels?.length) {
        throw new Error('Settings response did not match the displayed controls.');
      }
      snapshot = result;
      if (!keepModelDraft) renderModels();
      renderScenarios();
      const used = result.usage?.requestsToday;
      const status = [];
      if (Number.isInteger(used)) {
        const requests = settings.dailyLimit === 0 ? used : `${used} of ${settings.dailyLimit}`;
        status.push(`${requests} shared requests used today`);
      }
      if (settings.dailyLimit === 0 || (!settings.textEnabled && !settings.liveEnabled)) status.push('AI paused');
      else if (!settings.textEnabled) status.push('Text AI paused');
      else if (!settings.liveEnabled) status.push('Live voice paused');
      el('usage').textContent = status.join(' · ');
      el('content').hidden = false;
    }

    function reportError(error, target, fallback) {
      if (error?.status === 409) {
        conflict = true;
        reloadNeeded = true;
        feedback('error', 'AI settings changed in another tab. Reload latest settings before saving again.');
        if (target === 'dialog-error') feedback(target, 'Close this dialog, then reload the latest settings before editing again.');
        return;
      }
      if (error?.status === 403 && error.code !== 'CSRF_REJECTED') {
        reset();
        section.hidden = false;
        feedback('error', 'A verified owner account is required to manage AI settings.');
        return;
      }
      const message = error?.code === 'CSRF_REJECTED'
        ? 'Refresh the Owner Dashboard before saving again.'
        : error?.status === 429 ? 'Too many requests. Try again in a minute.'
          : [400, 422].includes(error?.status) && error.detail ? error.detail : fallback;
      feedback(target, message);
    }

    async function load() {
      if (!unlocked || busy) return;
      const operation = generation;
      busy = true;
      feedback('status', 'Loading AI settings…');
      feedback('error');
      setButtons();
      try {
        const result = await api(ENDPOINT);
        if (operation !== generation) return;
        render(result);
        conflict = false;
        reloadNeeded = false;
        feedback('status');
      } catch (error) {
        if (operation !== generation) return;
        reloadNeeded = true;
        feedback('status');
        reportError(error, 'error', 'Could not load AI settings. Try reloading.');
      } finally {
        if (operation === generation) {
          busy = false;
          setButtons();
        }
      }
    }

    async function commit(settings, message, { target = 'error', saveModels = false } = {}) {
      if (!unlocked || busy || conflict || !snapshot) return false;
      const operation = generation;
      const keepModelDraft = !saveModels && modelsChanged();
      busy = true;
      feedback('error');
      feedback(target);
      feedback('status', 'Saving AI settings…');
      setButtons();
      try {
        const result = await api(ENDPOINT, { revision: snapshot.revision, settings }, 'PUT');
        if (operation !== generation) return false;
        render(result, { keepModelDraft });
        if (target === 'dialog-error') closeEditor();
        feedback('status', message);
        onSaved?.();
        return true;
      } catch (error) {
        if (operation !== generation) return false;
        feedback('status');
        reportError(error, target, 'Could not save these changes. Your settings are still available to edit.');
        return false;
      } finally {
        if (operation === generation) {
          busy = false;
          setButtons();
        }
      }
    }

    async function moveScenario(id, step) {
      if (!unlocked || busy || conflict || !snapshot) return;
      const scenarios = [...snapshot.settings.scenarios];
      const from = scenarios.findIndex(item => item.id === id);
      const to = from + step;
      if (from < 0 || to < 0 || to >= scenarios.length) return;
      const [scenario] = scenarios.splice(from, 1);
      scenarios.splice(to, 0, scenario);
      const saved = await commit({ ...snapshot.settings, scenarios }, `Moved “${scenario.title}” ${step < 0 ? 'up' : 'down'}.`);
      if (!saved || !unlocked) return;
      const buttons = rowButtons.get(id);
      const requested = step < 0 ? buttons?.up : buttons?.down;
      const fallback = step < 0 ? buttons?.down : buttons?.up;
      (requested?.disabled ? fallback : requested)?.focus();
    }

    function openEditor(action, scenario = null) {
      if (!unlocked || busy || conflict || !snapshot) return;
      if (['create', 'duplicate'].includes(action) && snapshot.settings.scenarios.length >= MAX_SCENARIOS) return;
      editor = { action, scenario };
      scenarioForm.reset();
      feedback('dialog-error');
      const editing = ['edit', 'create', 'duplicate'].includes(action);
      const fields = el('scenario-fields');
      fields.hidden = !editing;
      for (const control of fields.querySelectorAll('input,select,textarea')) control.disabled = !editing;
      const submit = el('scenario-save');
      submit.classList.toggle('danger', action === 'remove');
      submit.textContent = action === 'restore' ? 'Restore templates' : action === 'remove' ? 'Remove scenario' : action === 'duplicate' ? 'Save copy' : 'Save scenario';
      el('dialog-title').textContent = {
        create: 'Add default scenario',
        edit: 'Edit default scenario',
        duplicate: 'Duplicate default scenario',
        remove: 'Remove default scenario',
        restore: 'Restore built-in templates',
      }[action];
      const confirmation = action === 'restore'
        ? 'Replace the current starter library with the original templates? Learners keep scenarios they have already saved.'
        : action === 'remove' ? `Remove “${scenario.title}” from the starter library? Learners keep their saved copies.` : '';
      feedback('confirm-message', confirmation);

      if (editing) {
        el('scenario-title').value = action === 'duplicate' ? `${scenario.title.slice(0, 113)} (copy)` : scenario?.title || '';
        el('summary').value = scenario?.summary || '';
        el('market').value = scenario?.market || 'b2b';
        el('call-type').value = scenario?.callType || 'cold';
        el('skill').value = scenario?.focusSkill || 'opening';
        el('attitude').value = scenario?.buyerSettings.attitude || 'neutral';
        el('difficulty').value = scenario?.buyerSettings.difficulty || 'beginner';
        el('offer').value = scenario?.context.offer || '';
        el('buyer').value = scenario?.context.buyer || '';
        el('objective').value = scenario?.context.objective || '';
        el('background').value = scenario?.buyerSettings.background || '';
        el('enabled').checked = action !== 'duplicate' && scenario?.enabled !== false;
      }
      dialog.showModal();
      el(editing ? 'scenario-title' : 'cancel').focus();
      setButtons();
    }

    function closeEditor() {
      editor = null;
      if (dialog.open) dialog.close();
      scenarioForm.reset();
      feedback('dialog-error');
      feedback('confirm-message');
    }

    async function saveScenario(event) {
      event.preventDefault();
      if (!editor || !snapshot || !unlocked || busy || conflict) return;
      const { action, scenario } = editor;
      const current = snapshot.settings.scenarios;
      const options = { target: 'dialog-error' };
      if (action === 'restore') return commit({ ...snapshot.settings, scenarios: snapshot.defaults.scenarios }, 'Built-in templates restored.', options);
      if (action === 'remove') return commit({ ...snapshot.settings, scenarios: current.filter(item => item.id !== scenario.id) }, 'Scenario removed from the starter library.', options);

      const next = {
        ...(action === 'edit' ? { id: scenario.id } : {}),
        title: field('scenario-title'),
        summary: field('summary'),
        market: field('market'),
        callType: field('call-type'),
        focusSkill: field('skill'),
        context: { offer: field('offer'), buyer: field('buyer'), objective: field('objective') },
        buyerSettings: { attitude: field('attitude'), difficulty: field('difficulty'), background: field('background') },
        enabled: el('enabled').checked,
      };
      if (![next.title, ...Object.values(next.context)].every(Boolean)) {
        feedback('dialog-error', 'Enter a title, fictional offer, buyer, and practice objective.');
        return;
      }
      let scenarios;
      if (action === 'edit') scenarios = current.map(item => item.id === scenario.id ? next : item);
      else if (action === 'duplicate') scenarios = current.flatMap(item => item.id === scenario.id ? [item, next] : [item]);
      else scenarios = [...current, next];
      await commit({ ...snapshot.settings, scenarios }, action === 'duplicate' ? 'Scenario copy saved.' : 'Default scenario saved.', options);
    }

    function suspend() {
      unlocked = false;
      section.hidden = true;
      if (dialog.open) dialog.close();
      setButtons();
    }

    function reset() {
      ++generation;
      ownerId = null;
      snapshot = null;
      busy = false;
      conflict = false;
      reloadNeeded = false;
      suspend();
      closeEditor();
      modelForm.reset();
      list.replaceChildren();
      rowButtons.clear();
      for (const suffix of ['text-model', 'coaching-model', 'tools-model', 'live-model']) el(suffix).replaceChildren();
      el('usage').textContent = '';
      el('content').hidden = true;
      feedback('status');
      feedback('error');
    }

    function show(accountId) {
      if (typeof accountId !== 'string' || !accountId) return;
      if (accountId !== ownerId) reset();
      ownerId = accountId;
      unlocked = true;
      section.hidden = false;
      setButtons();
      if (editor && !dialog.open) dialog.showModal();
      if (!snapshot && !busy && !reloadNeeded) void load();
    }

    modelForm.addEventListener('input', setButtons);
    modelForm.addEventListener('change', setButtons);
    modelForm.addEventListener('submit', event => {
      event.preventDefault();
      if (!snapshot || !modelsChanged()) return;
      const next = modelValues();
      if (!Number.isInteger(next.dailyLimit) || next.dailyLimit < 0 || next.dailyLimit > 1000 ||
          !Number.isInteger(next.perAccountDailyLimit) || next.perAccountDailyLimit < 0 || next.perAccountDailyLimit > 1000 ||
          !Number.isInteger(next.maxCallSeconds) || next.maxCallSeconds < 30 || next.maxCallSeconds > 240) {
        feedback('error', 'Use whole numbers from 0 to 1,000 for both request caps and 30 to 240 seconds for call length.');
        return;
      }
      void commit({ ...snapshot.settings, ...next }, 'AI controls saved.', { saveModels: true });
    });
    scenarioForm.addEventListener('submit', saveScenario);
    el('reload').addEventListener('click', load);
    el('add').addEventListener('click', () => openEditor('create'));
    el('restore').addEventListener('click', () => openEditor('restore'));
    for (const suffix of ['cancel', 'dialog-close']) el(suffix).addEventListener('click', () => { if (!busy) closeEditor(); });
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      if (!busy) closeEditor();
    });
    return Object.freeze({ show, suspend, reset });
  }

  window.AcademyOwnerAI = Object.freeze({ create });
})();
