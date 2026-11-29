import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { createCloudDatabase } from '../cloud-db.mjs';
import { handleScopedAiAdmin } from '../scoped-ai-admin-api.mjs';
import { platformAiDefaults } from '../platform-ai-settings.mjs';

const BASE = '/api/admin/ai/scopes';
const ACCOUNT = BASE + '/account/account-one';
const TEAM = BASE + '/team/team-one';
const owner = { user: { id: 'owner-one', emailVerified: true }, session: { id: 'owner-session' } };
const ownerAccess = { allowed: true, isOwner: true };
const secret = 'local-testing-secret-for-scoped-ai-admin';

function fixture() {
  const defaults = platformAiDefaults();
  const state = {
    platform: { revision: 4, settings: defaults },
    account: { revision: 1, policy: { dailyLimit: 24 } },
    team: { revision: 3, policy: { textModel: 'gemini-2.5-flash-lite', dailyLimit: 18 } },
    activeMember: true,
    saves: [],
  };
  const account = { id: 'account-one', name: 'Fictional learner', email: 'learner@example.invalid' };
  const team = { id: 'team-one', name: 'Fictional team' };
  const database = {
    getPlatformAiSettings: async () => state.platform,
    getScopedAiPolicy: async type => state[type],
    listAiPolicyContexts: async () => state.activeMember ? [team] : [],
    getAiPolicyTarget: async (type, id) => ({ account, team })[type].id === id ? ({ account, team })[type] : null,
    listAiPolicyTargets: async options => {
      state.directory = options;
      return { targets: [({ account, team })[options.type]], total: 42 };
    },
    getAiPolicyUsage: async () => ({ requests: 15, accountRequests: 6, teamRequests: 10 }),
    saveScopedAiPolicy: async args => {
      state.saves.push(args);
      const { type, id, policy, revision } = args;
      assert.equal(id, ({ account, team })[type].id);
      return state[type] = { revision: revision + 1, policy };
    },
  };
  return { database, defaults, state };
}

async function send(fixture, { method = 'GET', url = ACCOUNT, body, headers = {}, ...overrides } = {}) {
  const request = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
  Object.assign(request, { method, url, headers: { 'content-type': 'application/json', ...headers } });
  const result = {};
  const response = {
    writeHead(status, responseHeaders) { Object.assign(result, { status, headers: responseHeaders }); },
    end(bodyText) { result.body = JSON.parse(bodyText); },
  };
  await handleScopedAiAdmin(request, response, {
    database: fixture.database, defaults: fixture.defaults, identity: owner, access: ownerAccess, secret,
    csrfValid: true, exactOrigin: true, confirmOwner: async () => true, rateWrite: async () => {}, ...overrides,
  });
  return result;
}

test('verified owners can find policy targets and read a personal or team policy', async () => {
  const f = fixture();
  const directory = await send(f, { url: BASE + '?type=team&search=fictional&page=2' });
  assert.equal(directory.status, 200);
  assert.deepEqual(f.state.directory, { type: 'team', search: 'fictional', limit: 20, offset: 20 });
  assert.deepEqual(directory.body, {
    targets: [{ id: 'team-one', name: 'Fictional team' }], page: 2, pages: 3, total: 42,
  });
  const account = await send(f);
  assert.equal(account.status, 200);
  assert.equal(account.headers['Cache-Control'], 'no-store');
  assert.equal(account.body.revision, 1);
  assert.deepEqual(account.body.contexts, [{ id: 'team-one', name: 'Fictional team' }]);
  assert.equal(account.body.effective.accountDailyLimit, 24);
  assert.equal(account.body.effective.teamDailyLimit, null);
  assert.equal(account.body.effective.sources.accountDailyLimit, 'account');
  const team = await send(f, { url: TEAM });
  assert.equal(team.body.effective.teamDailyLimit, 18);
  assert.equal(team.body.effective.textModel, 'gemini-2.5-flash-lite');
  assert.equal(team.body.effective.sources.textModel, 'team');
});

test('preview shows inherited team models and layered limits without saving, then saves only the reviewed account policy', async () => {
  const f = fixture();
  const draft = { revision: 1, policy: { liveEnabled: false, dailyLimit: 8, toolsModel: 'gemini-flash-lite-latest' }, teamId: 'team-one' };
  const preview = await send(f, { method: 'POST', url: ACCOUNT + '/preview', body: draft });
  assert.equal(preview.status, 200);
  assert.equal(preview.body.effective.textModel, 'gemini-2.5-flash-lite');
  assert.equal(preview.body.effective.sources.textModel, 'team');
  assert.equal(preview.body.effective.liveEnabled, false);
  assert.equal(preview.body.effective.sources.liveEnabled, 'account');
  assert.equal(preview.body.effective.accountDailyLimit, 8);
  assert.equal(preview.body.effective.teamDailyLimit, 18);
  assert.equal(f.state.saves.length, 0);
  const saved = await send(f, { method: 'PUT', body: { ...draft, previewToken: preview.body.previewToken } });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.revision, 2);
  assert.deepEqual(saved.body.policy, draft.policy);
  assert.deepEqual(saved.body.effective, preview.body.effective);
  assert.deepEqual(f.state.saves, [{
    type: 'account', id: 'account-one', revision: 1, policy: draft.policy, actorId: 'owner-one',
    platformRevision: 4, contextTeamId: 'team-one', contextTeamRevision: 3,
  }]);
  assert.equal(f.state.team.revision, 3);
});

test('save requires a matching review from this owner session and current policy snapshot', async () => {
  const f = fixture();
  const draft = { revision: 1, policy: { dailyLimit: 10 }, teamId: 'team-one' };
  const preview = await send(f, { method: 'POST', url: ACCOUNT + '/preview', body: draft });
  assert.equal(preview.status, 200);
  const body = { ...draft, previewToken: preview.body.previewToken };
  const write = (changes = {}, options = {}) => send(f, { method: 'PUT', body: { ...body, ...changes }, ...options });
  const rejectedReview = async result => {
    const res = await result;
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'AI_POLICY_PREVIEW_REQUIRED');
  };
  await rejectedReview(write({ previewToken: undefined }));
  await rejectedReview(write({ policy: { dailyLimit: 9 } }));
  await rejectedReview(write({ teamId: null }));
  await rejectedReview(write({}, { identity: { ...owner, session: { id: 'another-session' } } }));
  f.state.team.revision++;
  await rejectedReview(write());
  f.state.team.revision--;
  f.state.platform.revision++;
  await rejectedReview(write());
  assert.equal(f.state.saves.length, 0);
});

test('policy writes require a verified owner, correct origin, CSRF, and current active membership', async () => {
  const f = fixture();
  const draft = { revision: 1, policy: { liveEnabled: false }, teamId: 'team-one' };
  const preview = (overrides = {}) => send(f, { method: 'POST', url: ACCOUNT + '/preview', body: draft, ...overrides });
  const rejected = async (options, code) => {
    const result = await preview(options);
    assert.equal(result.status, 403);
    assert.equal(result.body.error.code, code);
  };
  await rejected({ access: { allowed: true, isOwner: false } }, 'OWNER_REQUIRED');
  await rejected({ identity: { ...owner, user: { ...owner.user, emailVerified: false } } }, 'OWNER_REQUIRED');
  await rejected({ exactOrigin: false }, 'CSRF_REJECTED');
  await rejected({ csrfValid: false }, 'CSRF_REJECTED');
  await rejected({ headers: { 'x-academy-demo': '1' } }, 'DEMO_SCOPE_RESTRICTED');
  await rejected({ confirmOwner: async () => false }, 'OWNER_REQUIRED');
  const authorized = await preview();
  f.state.activeMember = false;
  const departed = await send(f, { method: 'PUT', body: { ...draft, previewToken: authorized.body.previewToken } });
  assert.equal(departed.status, 409);
  assert.equal(departed.body.error.code, 'AI_POLICY_CONTEXT_CHANGED');
  assert.equal(f.state.saves.length, 0);
});

test('a save detects a concurrent policy revision and leaves the new settings intact', async () => {
  const f = fixture();
  const draft = { revision: 1, policy: { dailyLimit: 10 } };
  const review = await send(f, { method: 'POST', url: ACCOUNT + '/preview', body: draft });
  assert.equal(review.status, 200);
  f.database.saveScopedAiPolicy = async () => {
    f.state.account = { revision: 2, policy: { dailyLimit: 17 } };
    throw Object.assign(new Error('already updated'), { status: 409, code: 'AI_SETTINGS_CONFLICT' });
  };
  const saved = await send(f, { method: 'PUT', body: { ...draft, previewToken: review.body.previewToken } });
  assert.equal(saved.status, 409);
  assert.equal(saved.body.error.code, 'AI_POLICY_CONFLICT');
  assert.deepEqual(f.state.account, { revision: 2, policy: { dailyLimit: 17 } });
});

test('scoped saves write only to their policy keys and the admin audit, independently of scenario storage', async () => {
  const writes = [];
  const sql = async (strings, ...values) => {
    const query = strings.join('?').replace(/\s+/g, ' ').trim();
    if (query.startsWith('SELECT to_regclass')) return [{ teams: true, members: true }];
    if (query.startsWith('SELECT id, name')) return [{ id: values[0], name: 'Fictional target' }];
    if (!query.startsWith('WITH created AS')) return [];
    writes.push({ query, values });
    return [{ state: JSON.parse(values[1]), version: 1 }];
  };
  const database = createCloudDatabase({ sql, transaction: operation => operation(sql) });
  const policy = { dailyLimit: 6 };
  for (const [type, id] of [['account', 'account-one'], ['team', 'team-one']]) {
    assert.deepEqual(await database.saveScopedAiPolicy({ type, id, revision: 0, policy, actorId: 'owner-one', platformRevision: 0 }), { revision: 1, policy });
  }
  assert.equal(writes.length, 2);
  for (const [{ query, values }, type, id] of [[writes[0], 'account', 'account-one'], [writes[1], 'team', 'team-one']]) {
    const policyKey = 'scoped-ai-policy-v1-' + type + '-' + createHash('sha256').update(id).digest('hex');
    const targets = [...query.matchAll(/(?:INSERT INTO|UPDATE|DELETE FROM) (academy_\w+)/g)].map(match => match[1]);
    assert.deepEqual(targets, ['academy_workspaces', 'academy_workspaces', 'academy_admin_audit']);
    assert.equal(values.filter(value => value === policyKey).length, 2);
    assert.equal(values.includes('platform-ai-settings-v1'), false);
    assert.deepEqual(values.filter(value => value === JSON.stringify(policy)), ['{"dailyLimit":6}', '{"dailyLimit":6}']);
  }
});
