import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../public/admin-scoped-ai.js', import.meta.url), 'utf8');
const root = '/api/admin/ai/scopes';
const account = root + '/account/learner';
const team = root + '/team/studio';

function element(nodes) {
  const listeners = new Map();
  let value = '';
  let id = '';
  return {
    get value() { return value; },
    set value(next) { value = String(next); },
    get id() { return id; },
    set id(next) { id = next; nodes.set(next, this); },
    hidden: false, disabled: false, textContent: '', open: false, children: [], validity: { valid: true },
    addEventListener(type, handler) { listeners.set(type, handler); },
    trigger(type, target = this) { return listeners.get(type)?.({ target, preventDefault() {} }); },
    setAttribute() {},
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; this.value = children[0]?.value ?? ''; },
    showModal() { this.open = true; },
    close() { this.open = false; },
    reportValidity() { return true; },
    get valueAsNumber() { return Number(this.value); },
    get selectedOptions() { return this.children.filter(child => child.value === this.value); },
  };
}

function result(overrides = {}) {
  return {
    target: { id: 'learner', name: 'Fictional learner' }, revision: 1, policy: {},
    choices: { textModels: [{ id: 'text', name: 'Text model' }], liveModels: [{ id: 'live', name: 'Live model' }] },
    contexts: [{ id: 'studio', name: 'Fictional team' }],
    effective: {
      textModel: 'text', liveModel: 'live', coachingModel: 'text', toolsModel: 'text',
      dailyLimit: 50, accountDailyLimit: 20, teamDailyLimit: null, maxCallSeconds: 180,
      textEnabled: true, coachingEnabled: true, toolsEnabled: true, liveEnabled: true,
      sources: { textModel: 'platform', accountDailyLimit: 'platform' },
    },
    ...overrides,
  };
}

function harness(handler) {
  const nodes = new Map();
  const window = {};
  const get = id => {
    if (!nodes.has(id)) nodes.set(id, element(nodes));
    return nodes.get(id);
  };
  const document = { getElementById: get, createElement: () => element(nodes) };
  vm.runInNewContext(source, { document, window, URLSearchParams });
  const calls = [];
  const editor = window.AcademyScopedAI.create({
    api(path, body, method) {
      calls.push({ path, body, method: method || 'GET' });
      if (path.startsWith(root + '?')) return Promise.resolve({
        page: 1, pages: 1, total: 1, targets: [{ id: 'studio', name: 'Fictional team' }],
      });
      return handler(path, body, method);
    },
  });
  const policy = suffix => get('admin-policy-' + suffix);
  const enter = (suffix, value) => {
    policy(suffix).value = value;
    policy('form').trigger('input', policy(suffix));
  };
  editor.show('fictional-owner');
  return { get, policy, enter, editor, calls };
}

test('account edits require a server preview for the current draft and team context before saving', async () => {
  let finishPreview;
  let calls = 0;
  const app = harness((path, draft, method) => {
    if (path.endsWith('/preview')) {
      const effective = { ...result().effective, accountDailyLimit: draft.policy.dailyLimit, teamDailyLimit: 12 };
      if (++calls === 1) return new Promise(resolve => { finishPreview = () => resolve({ previewToken: 'stale', effective }); });
      return Promise.resolve({ previewToken: 'reviewed', effective });
    }
    return Promise.resolve(method === 'PUT'
      ? result({ revision: 2, policy: { dailyLimit: draft.policy.dailyLimit } })
      : result());
  });
  await app.editor.open('account', 'learner');
  assert.equal(app.policy('save').disabled, true);
  app.enter('dailyLimit', '7');
  const oldPreview = app.policy('preview-button').trigger('click');
  app.policy('context').value = 'studio';
  app.policy('context').trigger('change');
  app.enter('dailyLimit', '0');
  finishPreview();
  await oldPreview;
  assert.equal(app.policy('save').disabled, true);
  await app.policy('form').trigger('submit');
  assert.equal(app.calls.some(call => call.method === 'PUT'), false);
  await app.policy('preview-button').trigger('click');
  assert.equal(app.policy('save').disabled, false);
  assert.match(app.policy('preview-help').textContent, /Fictional team/);
  assert.ok(app.policy('preview-values').children.some(node => node.textContent.includes('Paused · 0 requests/day')));
  await app.policy('form').trigger('submit');
  const saved = app.calls.find(call => call.method === 'PUT');
  assert.equal(saved.path, account);
  assert.equal(saved.body.teamId, 'studio');
  assert.equal(saved.body.revision, 1);
  assert.equal(saved.body.previewToken, 'reviewed');
  assert.equal(saved.body.policy.dailyLimit, 0);
  assert.equal(saved.body.policy.textModel, null);
  assert.equal(app.policy('save').disabled, true);
});

test('conflict reload retains edited fields without restoring older values or a preview token', async () => {
  let version = 1;
  const app = harness((path, draft, method) => {
    if (path === team && method === 'PUT') {
      version = 2;
      return Promise.reject(Object.assign(new Error('A newer change exists'), { status: 409, code: 'AI_POLICY_CONFLICT' }));
    }
    if (path.endsWith('/preview')) return Promise.resolve({ previewToken: 'reviewed', effective: result().effective });
    return Promise.resolve(result({ revision: version, policy: { maxCallSeconds: version === 1 ? 90 : 120 }, contexts: [] }));
  });
  await app.editor.open('team', 'studio');
  app.enter('liveEnabled', 'false');
  await app.policy('preview-button').trigger('click');
  await app.policy('form').trigger('submit');
  assert.equal(app.policy('reload').hidden, false);
  assert.equal(app.policy('save').disabled, true);
  app.policy('reload').trigger('click');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.policy('maxCallSeconds').value, '120');
  assert.equal(app.policy('liveEnabled').value, 'false');
  assert.equal(app.policy('save').disabled, true);
  assert.match(app.policy('status').textContent, /edits were kept/);
});
