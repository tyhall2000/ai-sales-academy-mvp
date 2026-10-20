import test from 'node:test';
import assert from 'node:assert/strict';
import { MIGRATION_TABLES, MigrationError, inspectMigrationSchema, copyAcademyData, hardenAcademyTarget } from '../migration-support.mjs';

const syntheticSecret = 'invented-password-hash-and-oauth-ciphertext';
const payload = `{"id": "synthetic-account", "password": "${syntheticSecret}", "lastRequest": 9007199254740993123, "createdAt": "2026-10-20T12:13:14.123456+00:00"}`;
const clone = value => structuredClone(value);
function catalog(owner) {
  return {
    relations: MIGRATION_TABLES.map(name => ({ name, kind: 'r', partitioned: false, rls: false, force_rls: false, owner, full_read: true, triggers: 0, policies: 0, rules: 0, sequences: 0 })),
    columns: MIGRATION_TABLES.flatMap(table_name => [
      { table_name, name: 'id', position: 1, type: 'text', base_type: 'text', type_schema: 'pg_catalog', not_null: true, identity: '', generated: '', default_expression: null, collation: 'pg_catalog.default' },
      ...(table_name === 'academy_auth_account' ? [
        { table_name, name: 'password', position: 2, type: 'text', base_type: 'text', type_schema: 'pg_catalog', not_null: false, identity: '', generated: '', default_expression: null, collation: 'pg_catalog.default' },
        { table_name, name: 'lastRequest', position: 3, type: 'bigint', base_type: 'int8', type_schema: 'pg_catalog', not_null: false, identity: '', generated: '', default_expression: null, collation: null },
        { table_name, name: 'createdAt', position: 4, type: 'timestamp with time zone', base_type: 'timestamptz', type_schema: 'pg_catalog', not_null: false, identity: '', generated: '', default_expression: null, collation: null },
      ] : []),
    ]),
    constraints: MIGRATION_TABLES.map(table_name => ({ table_name, name: `${table_name}_pkey`, type: 'p', validated: true, definition: 'PRIMARY KEY (id)', primary_columns: ['id'] })),
    indexes: MIGRATION_TABLES.map(table_name => ({ table_name, name: `${table_name}_pkey`, definition: `CREATE UNIQUE INDEX ${table_name}_pkey ON public.${table_name} USING btree (id)`, valid: true, ready: true })),
  };
}
function database(kind, options = {}) {
  const metadata = catalog(`${kind}_owner`), calls = [], committed = [], data = new Map(MIGRATION_TABLES.map(name => [name, kind === 'source' ? [{ payload: name === 'academy_auth_account' ? payload : `{"id": "synthetic-${name}"}` }] : []]));
  const secure = new Set(), rls = new Set();
  let snapshot;
  const client = {
    metadata, calls, data, committed, secure, rls,
    async query(text, values = []) {
      calls.push({ text, values });
      if (options.fail?.(text)) throw new Error(`Provider secret=${syntheticSecret} postgres://synthetic:password@example.invalid/db`);
      if (text.startsWith('SHOW')) return { rows: [{ default_transaction_read_only: options.unfrozen ? 'off' : 'on' }] };
      if (text.startsWith('BEGIN')) { snapshot = { data: clone(data), secure: clone(secure), rls: clone(rls) }; return { rows: [] }; }
      if (text === 'ROLLBACK') { if (snapshot) { for (const [name, rows] of snapshot.data) data.set(name, rows); secure.clear(); for (const name of snapshot.secure) secure.add(name); rls.clear(); for (const name of snapshot.rls) rls.add(name); } snapshot = null; return { rows: [] }; }
      if (text === 'COMMIT') { committed.push(true); snapshot = null; return { rows: [] }; }
      if (text.startsWith('SET ') || text.startsWith('LOCK ') || text.startsWith('ALTER DEFAULT')) return { rows: [] };
      for (const part of ['relations', 'columns', 'constraints', 'indexes']) if (text.includes(`academy-migration:${part}`)) {
        const rows = clone(metadata[part]);
        // node-postgres leaves PostgreSQL name[] as a string; text[] is parsed.
        if (part === 'constraints' && options.postgresNameArrays && !text.includes('a.attname::text')) {
          for (const row of rows) if (row.primary_columns) row.primary_columns = `{${row.primary_columns.join(',')}}`;
        }
        return { rows };
      }
      const empty = /academy-migration:empty:(\w+)/.exec(text);
      if (empty) return { rows: [{ count: String(data.get(empty[1]).length) }] };
      if (text.includes('academy-migration:active')) return { rows: [{ leases: options.activeLease ? '1' : '0', tickets: options.activeTicket ? '1' : '0' }] };
      if (text.includes('academy-migration:invariants')) return { rows: [{ orphan_sessions: '0', orphan_accounts: '0', orphan_mappings: options.orphanMapping ? '1' : '0', orphan_owner: '0', populated_mappings: options.mappingDrift ? '0' : '1', invalid_workspaces: '0' }] };
      if (text.includes('academy-migration:roles')) return { rows: options.missingRole ? [{ rolname: 'anon' }] : ['anon', 'authenticated', 'service_role'].map(rolname => ({ rolname })) };
      if (text.includes('academy-migration:current-role')) return { rows: [{ role: `${kind}_owner` }] };
      if (text.startsWith('REVOKE ')) { const table = /"public"\."(\w+)"/.exec(text)?.[1]; assert.ok(table); secure.add(table); return { rows: [] }; }
      if (text.startsWith('ALTER TABLE ')) { const table = /"public"\."(\w+)"/.exec(text)?.[1]; assert.ok(table); rls.add(table); return { rows: [] }; }
      if (text.includes('academy-migration:security')) return { rows: MIGRATION_TABLES.map(name => ({ name, rls: rls.has(name), clients_denied: secure.has(name) && !options.permissionLeak, no_policies: true })) };
      if (text.includes('academy-migration:default-security')) return { rows: [{ exposed: options.globalDefaultGrant ? '1' : '0' }] };
      const rows = /academy-migration:rows:(\w+)/.exec(text);
      if (rows) return { rows: clone(data.get(rows[1])) };
      const insert = /academy-migration:insert:(\w+)/.exec(text);
      if (insert) {
        assert.ok(secure.has(insert[1]) && rls.has(insert[1]), 'Client grants and RLS must be secured before the first row is inserted.');
        assert.equal(values.length, 1); assert.equal(typeof values[0], 'string');
        assert.match(text, /jsonb_populate_record\(NULL::"public"\."\w+", \$1::jsonb\)/);
        data.get(insert[1]).push({ payload: options.corruptCopy && insert[1] === 'academy_auth_account' ? values[0].replace(syntheticSecret, 'corrupted-ciphertext') : values[0] });
        return { rows: [] };
      }
      throw new Error('Unexpected mock database operation');
    },
  };
  return client;
}
const failsWith = code => error => {
  assert.ok(error instanceof MigrationError); assert.equal(error.code, code);
  assert.ok(!error.message.includes(syntheticSecret)); assert.ok(!error.message.includes('postgres://'));
  assert.equal(error.cause, undefined); return true;
};
const transfer = (source, target, options = {}) => copyAcademyData({ source, target, quiesced: true, ...options });

test('copies all fourteen tables atomically while preserving opaque hashes, microseconds and bigint digits', async () => {
  const source = database('source'), target = database('target');
  const result = await transfer(source, target, { tables: [...MIGRATION_TABLES].reverse().concat(MIGRATION_TABLES[0]) });
  assert.equal(result.copied, true); assert.equal(result.tables.length, 14);
  assert.ok(result.tables.every(item => item.sourceCount === 1 && item.targetCount === 1 && item.fingerprintMatches));
  assert.equal(result.integrityMatches, true); assert.equal(result.sourceReadOnlyVerified, true);
  assert.equal(target.data.get('academy_auth_account')[0].payload, payload);
  const binding = target.calls.find(call => call.text.includes('academy-migration:insert:academy_auth_account')).values[0];
  assert.equal(binding, payload); assert.ok(binding.includes('9007199254740993123')); assert.ok(binding.includes('.123456+00:00'));
  assert.ok(!JSON.stringify(result).includes(syntheticSecret)); assert.ok(!JSON.stringify(result).includes('synthetic-account'));
  assert.deepEqual(target.committed, [true]); assert.deepEqual(source.committed, []);
  assert.equal(source.calls.at(-1).text, 'ROLLBACK');
  assert.ok(source.calls.every(call => /^(SHOW|BEGIN|SET|\/\*|ROLLBACK)/.test(call.text)), 'Source operations must be read-only.');
  const inserted = target.calls.filter(call => call.text.includes('academy-migration:insert:')).map(call => /insert:(\w+)/.exec(call.text)[1]);
  assert.deepEqual(inserted, [...MIGRATION_TABLES]);
});

test('requires explicit quiescence, a frozen source and a complete static allowlist before reading data', async () => {
  const source = database('source'), target = database('target');
  await assert.rejects(copyAcademyData({ source, target }), failsWith('MIGRATION_QUIESCENCE_REQUIRED'));
  await assert.rejects(transfer(source, target, { tables: MIGRATION_TABLES.slice(1) }), failsWith('MIGRATION_INCOMPLETE_TABLES'));
  await assert.rejects(transfer(source, target, { tables: [...MIGRATION_TABLES, 'auth.users'] }), failsWith('MIGRATION_TABLE_REJECTED'));
  assert.equal(source.calls.length, 0); assert.equal(target.calls.length, 0);
  await assert.rejects(transfer(database('source', { unfrozen: true }), target), failsWith('MIGRATION_SOURCE_NOT_FROZEN'));
  assert.equal(target.calls.length, 0);
});

test('PG18 name-array keys and catalog NOT NULL constraints migrate to equivalent PG17 columns', async () => {
  const source = database('source', { postgresNameArrays: true }), target = database('target', { postgresNameArrays: true });
  source.metadata.constraints.push(...MIGRATION_TABLES.map(table_name => ({ table_name, name: `${table_name}_id_not_null`, type: 'n', validated: true, definition: 'NOT NULL id', primary_columns: null })));
  const result = await transfer(source, target);
  assert.equal(result.copied, true); assert.equal(result.tables.length, 14);
  const sourceMismatch = database('source', { postgresNameArrays: true }), targetMismatch = database('target', { postgresNameArrays: true });
  sourceMismatch.metadata.constraints.push({ table_name: MIGRATION_TABLES[0], name: 'pg18_not_null', type: 'n', validated: true, definition: 'NOT NULL id', primary_columns: null });
  targetMismatch.metadata.columns[0].not_null = false;
  await assert.rejects(transfer(sourceMismatch, targetMismatch), failsWith('MIGRATION_SCHEMA_DRIFT'));
  assert.equal(targetMismatch.calls.some(call => call.text.includes('academy-migration:insert:')), false);
});

test('catalog inspection is read-only and rejects missing tables, triggers, identities, sequences and inaccessible RLS data', async () => {
  const cases = [
    [db => db.metadata.relations.pop(), 'MIGRATION_TABLE_MISSING'],
    [db => { db.metadata.relations[0].triggers = 1; }, 'MIGRATION_UNSUPPORTED_SCHEMA'],
    [db => { db.metadata.relations[0].sequences = 1; }, 'MIGRATION_UNSUPPORTED_SCHEMA'],
    [db => { db.metadata.relations[0].full_read = false; }, 'MIGRATION_UNSUPPORTED_SCHEMA'],
    [db => { db.metadata.relations[0].policies = 1; }, 'MIGRATION_UNSUPPORTED_SCHEMA'],
    [db => { db.metadata.columns[0].identity = 'a'; }, 'MIGRATION_UNSUPPORTED_SCHEMA'],
    [db => { db.metadata.columns[0].generated = 's'; }, 'MIGRATION_UNSUPPORTED_SCHEMA'],
    [db => { db.metadata.columns[0].default_expression = "nextval('synthetic_seq'::regclass)"; }, 'MIGRATION_UNSUPPORTED_SCHEMA'],
    [db => { db.metadata.indexes[0].valid = false; }, 'MIGRATION_UNSUPPORTED_SCHEMA'],
  ];
  for (const [change, code] of cases) {
    const source = database('source'); change(source);
    await assert.rejects(inspectMigrationSchema(source), failsWith(code));
    assert.ok(source.calls.every(call => call.text.startsWith('/* academy-migration:')));
  }
});

test('schema drift in types, nullability, defaults, constraints or indexes rejects before copy and rolls back', async () => {
  for (const change of [
    db => { db.metadata.columns[0].type = 'character varying(100)'; },
    db => { db.metadata.columns[0].not_null = false; },
    db => { db.metadata.columns[0].default_expression = "'unexpected'::text"; },
    db => { db.metadata.constraints[0].definition = 'PRIMARY KEY (unexpected)'; },
    db => { db.metadata.indexes[0].definition += ' WHERE id IS NOT NULL'; },
  ]) {
    const source = database('source'), target = database('target'); change(target);
    await assert.rejects(transfer(source, target), failsWith('MIGRATION_SCHEMA_DRIFT'));
    assert.equal(target.calls.some(call => call.text.includes('academy-migration:insert:')), false);
    assert.equal(target.calls.at(-1).text, 'ROLLBACK'); assert.equal(source.calls.at(-1).text, 'ROLLBACK');
  }
});

test('a nonempty target is never merged, truncated or overwritten', async () => {
  const source = database('source'), target = database('target');
  const existing = { payload: '{"id":"existing-private-account"}' };
  target.data.get('academy_auth_user').push(existing);
  await assert.rejects(transfer(source, target), failsWith('MIGRATION_TARGET_NOT_EMPTY'));
  assert.deepEqual(target.data.get('academy_auth_user'), [existing]);
  assert.equal(target.calls.some(call => /^(DELETE|TRUNCATE|UPDATE|DROP)/.test(call.text)), false);
  assert.equal(target.calls.some(call => call.text.includes('academy-migration:insert:')), false);
});

test('unexpired call leases or tickets and orphaned account mappings prevent the migration', async () => {
  for (const options of [{ activeLease: true }, { activeTicket: true }, { orphanMapping: true }]) {
    const source = database('source', options), target = database('target');
    await assert.rejects(transfer(source, target), failsWith(options.orphanMapping ? 'MIGRATION_SOURCE_INTEGRITY' : 'MIGRATION_SOURCE_BUSY'));
    assert.equal(target.calls.some(call => call.text.includes('academy-migration:insert:')), false);
    assert.equal(target.committed.length, 0);
  }
});

test('RLS and all client grants/defaults are verified, not assumed from a Data API toggle', async () => {
  for (const [options, code] of [[{ missingRole: true }, 'MIGRATION_SECURITY_ROLES_MISSING'], [{ permissionLeak: true }, 'MIGRATION_SECURITY_CHECK_FAILED'], [{ globalDefaultGrant: true }, 'MIGRATION_DEFAULT_PRIVILEGES_EXPOSED']]) {
    const source = database('source'), target = database('target', options);
    await assert.rejects(transfer(source, target), failsWith(code));
    assert.equal(target.calls.some(call => call.text.includes('academy-migration:insert:')), false);
    assert.equal(target.committed.length, 0);
  }
  const source = database('source'), target = database('target');
  const result = await transfer(source, target);
  assert.deepEqual(result.security, { rlsEnabled: true, clientRolesDenied: true, defaultTableGrantsDenied: true });
  const revokes = target.calls.filter(call => call.text.startsWith('REVOKE '));
  assert.equal(revokes.length, 14); assert.ok(revokes.every(call => /PUBLIC, "anon", "authenticated", "service_role"/.test(call.text)));
  assert.ok(target.calls.some(call => call.text.startsWith('ALTER DEFAULT PRIVILEGES FOR ROLE "target_owner" IN SCHEMA "public" REVOKE')));
  assert.ok(target.calls.every(call => !/"auth"\.|"storage"\.|"realtime"\./.test(call.text)));
});

test('destination preflight hardening is idempotent and never reads or changes application rows', async () => {
  const target = database('target');
  const existing = { payload: '{"id":"private-existing-row"}' };
  target.data.get('academy_auth_user').push(existing);
  const before = clone(target.data);
  const expected = { rlsEnabled: true, clientRolesDenied: true, defaultTableGrantsDenied: true };
  assert.deepEqual(await hardenAcademyTarget(target), expected);
  assert.deepEqual(await hardenAcademyTarget(target), expected);
  assert.deepEqual(target.data, before); assert.equal(target.committed.length, 2);
  assert.equal(target.secure.size, 14); assert.equal(target.rls.size, 14);
  assert.ok(target.calls.every(call => !/academy-migration:(?:rows|empty|insert|invariants|active):?/.test(call.text)));
  assert.ok(target.calls.every(call => !/^(INSERT|UPDATE|DELETE|TRUNCATE|DROP)/.test(call.text)));
});

test('a hardening preflight privilege failure rolls back all partial ACL changes without touching rows', async () => {
  const target = database('target', { permissionLeak: true });
  const existing = { payload: '{"id":"retained-existing-row"}' };
  target.data.get('academy_auth_user').push(existing);
  await assert.rejects(hardenAcademyTarget(target), failsWith('MIGRATION_SECURITY_CHECK_FAILED'));
  assert.equal(target.calls.at(-1).text, 'ROLLBACK'); assert.equal(target.committed.length, 0);
  assert.equal(target.secure.size, 0); assert.equal(target.rls.size, 0);
  assert.deepEqual(target.data.get('academy_auth_user'), [existing]);
  const networkFailure = database('target', { fail: text => text.startsWith('ALTER TABLE') });
  await assert.rejects(hardenAcademyTarget(networkFailure), failsWith('MIGRATION_HARDEN_FAILED'));
  assert.equal(networkFailure.secure.size, 0); assert.equal(networkFailure.committed.length, 0);
});

test('fingerprint corruption or a changed mapping aborts every target insert as one transaction', async () => {
  for (const [options, code] of [[{ corruptCopy: true }, 'MIGRATION_FINGERPRINT_MISMATCH'], [{ mappingDrift: true }, 'MIGRATION_INVARIANT_MISMATCH']]) {
    const source = database('source'), target = database('target', options);
    await assert.rejects(transfer(source, target), failsWith(code));
    assert.equal(target.committed.length, 0);
    assert.ok([...target.data.values()].every(rows => rows.length === 0));
    assert.equal(target.secure.size, 0, 'Transactional security changes roll back with the failed import.');
    assert.equal(source.data.get('academy_auth_account')[0].payload, payload);
  }
});

test('database failures do not leak credential-bearing error details or row values', async () => {
  const source = database('source'), target = database('target', { fail: text => text.includes('academy-migration:insert:academy_auth_account') });
  await assert.rejects(transfer(source, target), failsWith('MIGRATION_FAILED'));
  assert.ok([...target.data.values()].every(rows => rows.length === 0));
  assert.equal(source.calls.at(-1).text, 'ROLLBACK');
  const catalogFailure = database('source', { fail: text => text.includes('academy-migration:relations') });
  await assert.rejects(inspectMigrationSchema(catalogFailure), failsWith('MIGRATION_CATALOG_FAILED'));
});
