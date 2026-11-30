import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../server.mjs';
import { studentAccess, isSchoolEmail, validExperience } from '../student-access.mjs';
import { validateScopedAiPolicy } from '../scoped-ai-policy.mjs';

const ORIGIN = 'https://demo.example';
const CSRF = 'b'.repeat(64);
const KEY = 'AQ.hosted_test_key_not_a_real_secret_12345';

function memoryPersistence() {
  let state;
  return { async readState(fallback) { return structuredClone(state ?? fallback); }, async writeState(snapshot) { state = structuredClone(snapshot); } };
}
async function hostedApp(t, options = {}) {
  const server = await createAppServer({ hosted: true, persistence: memoryPersistence(), allowedOrigins: [ORIGIN], csrfToken: CSRF, envKey: KEY, dataDir: path.join(os.tmpdir(), `academy-unused-${randomUUID()}`), reserveExternalRequest: async () => {}, getTeams: () => ({ list: async () => [] }), ...options });
  t.after(async () => { await server.closeLiveCalls(); server.closeAllConnections(); });
  return (route, body, method = 'POST') => new Promise((resolve, reject) => {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    req.method = method; req.url = route;
    req.headers = { host: 'demo.example', origin: ORIGIN, 'content-type': 'application/json', 'x-csrf-token': CSRF };
    const timer = setTimeout(() => reject(new Error('Request did not complete.')), 3000);
    const res = { headersSent: false, setHeader() {}, writeHead(status) { this.status = status; this.headersSent = true; }, end(value) { clearTimeout(timer); resolve({ status: this.status, data: JSON.parse(value) }); } };
    server.emit('request', req, res);
  });
}
const interview = { mode: 'live', market: 'interview', callType: 'job', offer: 'Job interview: Junior analyst', buyer: 'Interviewer', objective: 'Practise answers' };

test('school emails are recognised by domain only, and only when verified', () => {
  for (const email of ['sam@stanford.edu', 'a.b@mail.ox.ac.uk', 'kid@district.k12.ca.us', 'x@uni.edu.au']) assert.equal(isSchoolEmail(email), true, email);
  for (const email of ['sam@gmail.com', 'edu@example.com', 'sam@education.com', 'nobody', '']) assert.equal(isSchoolEmail(email), false, email);
  assert.equal(studentAccess({ hosted: true, account: { email: 'sam@stanford.edu', emailVerified: false } }).enabled, false);
  assert.deepEqual(studentAccess({ hosted: true, account: { email: 'sam@stanford.edu', emailVerified: true } }), { enabled: true, source: 'school-email' });
});

test('the owner switch wins, then school email, then the learner’s own choice; the owner and local app always have access', () => {
  assert.equal(studentAccess({ hosted: false }).source, 'local');
  assert.equal(studentAccess({ hosted: true, isOwner: true, accountPolicy: { studentPractice: false } }).enabled, true);
  assert.equal(studentAccess({ hosted: true, demoMode: true }).enabled, true);
  assert.deepEqual(studentAccess({ hosted: true, accountPolicy: { studentPractice: false }, experience: 'student', account: { email: 's@mit.edu', emailVerified: true } }), { enabled: false, source: 'switch' });
  assert.deepEqual(studentAccess({ hosted: true, accountPolicy: { studentPractice: true } }), { enabled: true, source: 'switch' });
  assert.deepEqual(studentAccess({ hosted: true, experience: 'both' }), { enabled: true, source: 'self' });
  assert.deepEqual(studentAccess({ hosted: true, experience: 'sales' }), { enabled: false, source: 'none' });
  assert.equal(validExperience('student'), 'student'); assert.equal(validExperience('admin'), null);
  assert.deepEqual(validateScopedAiPolicy({ studentPractice: true }), { studentPractice: true });
  assert.throws(() => validateScopedAiPolicy({ studentPractice: 'yes' }), /available/);
});

test('a hosted account without student access cannot start interview practice until it chooses the student experience', async t => {
  const api = await hostedApp(t, { account: { id: 'user-1', name: 'Pat', email: 'pat@example.com', emailVerified: true }, accountAccess: { isOwner: false, status: 'active' } });
  const boot = await api('/api/bootstrap', undefined, 'GET');
  assert.deepEqual(boot.data.studentAccess, { enabled: false, source: 'none' }); assert.equal(boot.data.experience, null);
  const refused = await api('/api/sessions', { ...interview, requestId: 'refused-1' });
  assert.equal(refused.status, 403); assert.equal(refused.data.error.code, 'STUDENT_ACCESS_REQUIRED');
  assert.equal((await api('/api/academy/experience', { experience: 'owner' }, 'PUT')).status, 400);
  const chosen = await api('/api/academy/experience', { experience: 'student' }, 'PUT');
  assert.equal(chosen.status, 200); assert.deepEqual(chosen.data.studentAccess, { enabled: true, source: 'self' });
  const started = await api('/api/sessions', { ...interview, requestId: 'allowed-1' });
  assert.equal(started.status, 201); assert.equal(started.data.session.market, 'interview');
});

test('the owner’s switch can turn student practice off, and the platform owner always keeps it', async t => {
  const off = await hostedApp(t, { account: { id: 'user-2', name: 'Lee', email: 'lee@uni.edu', emailVerified: true }, accountAccess: { isOwner: false, status: 'active' }, accountPolicy: { studentPractice: false } });
  await off('/api/academy/experience', { experience: 'student' }, 'PUT');
  assert.equal((await off('/api/sessions', { ...interview, requestId: 'off-1' })).status, 403);
  const owner = await hostedApp(t, { account: { id: 'owner', name: 'Owner', email: 'owner@example.com', emailVerified: true }, accountAccess: { isOwner: true, status: 'active' } });
  assert.equal((await owner('/api/sessions', { ...interview, requestId: 'owner-1' })).status, 201);
});
