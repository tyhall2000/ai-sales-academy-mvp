import { createHash } from 'node:crypto';

// Deliberately exclude Supabase-managed schemas, roles, and unrelated tables.
export const MIGRATION_TABLES = Object.freeze([
  'academy_auth_user', 'academy_auth_session', 'academy_auth_account',
  'academy_auth_verification', 'academy_auth_rate_limit',
  'academy_workspaces', 'academy_account_workspaces', 'academy_leases',
  'academy_live_tickets', 'academy_daily_usage', 'academy_rate_usage',
  'academy_owner_binding', 'academy_admin_accounts', 'academy_admin_audit',
]);
const allowedTables = new Set(MIGRATION_TABLES);
const clientRoles = ['anon', 'authenticated', 'service_role'];
const builtinTypes = new Set(['text', 'varchar', 'uuid', 'bool', 'int2', 'int4', 'int8', 'numeric', 'float4', 'float8', 'date', 'timestamp', 'timestamptz', 'jsonb', 'bytea']);

export class MigrationError extends Error {
  constructor(code = 'MIGRATION_FAILED') {
    super('The migration did not complete. Production data was not intentionally changed. Review the migration stage before trying again.');
    this.name = 'MigrationError'; this.code = code;
  }
}
const reject = code => { throw new MigrationError(code); };
const quote = value => `"${String(value).replaceAll('"', '""')}"`;
const tableSQL = name => `"public".${quote(name)}`;

function tablesFor(input = MIGRATION_TABLES) {
  if (!Array.isArray(input) || input.some(name => !allowedTables.has(name))) reject('MIGRATION_TABLE_REJECTED');
  // Input order must never change FK order or permit a partial credential copy.
  const unique = new Set(input);
  if (unique.size !== MIGRATION_TABLES.length) reject('MIGRATION_INCOMPLETE_TABLES');
  return MIGRATION_TABLES.filter(name => unique.has(name));
}
const query = async (client, text, values = []) => {
  const result = await client.query(text, values);
  if (!Array.isArray(result?.rows)) reject('MIGRATION_QUERY_RESULT');
  return result.rows;
};

/** Catalog-only inspection. Does not initialize schema or read application rows. */
export async function inspectMigrationSchema(client, { tables = MIGRATION_TABLES } = {}) {
  try {
    const names = tablesFor(tables);
    const relations = await query(client, `/* academy-migration:relations */
      SELECT c.relname AS name, c.relkind AS kind, c.relispartition AS partitioned,
        c.relrowsecurity AS rls, c.relforcerowsecurity AS force_rls,
        pg_get_userbyid(c.relowner) AS owner,
        (NOT c.relrowsecurity OR (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user)
          OR (pg_has_role(current_user, c.relowner, 'USAGE') AND NOT c.relforcerowsecurity)) AS full_read,
        (SELECT count(*)::int FROM pg_trigger tr WHERE tr.tgrelid = c.oid AND NOT tr.tgisinternal) AS triggers,
        (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies,
        (SELECT count(*)::int FROM pg_rewrite rw WHERE rw.ev_class = c.oid) AS rules,
        (SELECT count(*)::int FROM pg_depend dep JOIN pg_class seq ON seq.oid = dep.objid AND seq.relkind = 'S'
          WHERE dep.refobjid = c.oid AND dep.classid = 'pg_class'::regclass) AS sequences
      FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
      WHERE ns.nspname = 'public' AND c.relname = ANY($1::text[]) ORDER BY c.relname`, [names]);
    const columns = await query(client, `/* academy-migration:columns */
      SELECT c.relname AS table_name, a.attname AS name, a.attnum AS position,
        format_type(a.atttypid, a.atttypmod) AS type, t.typname AS base_type, tn.nspname AS type_schema,
        a.attnotnull AS not_null, a.attidentity AS identity, a.attgenerated AS generated,
        pg_get_expr(d.adbin, d.adrelid) AS default_expression,
        CASE WHEN a.attcollation = 0 THEN NULL ELSE cn.nspname || '.' || co.collname END AS collation
      FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      JOIN pg_type t ON t.oid = a.atttypid JOIN pg_namespace tn ON tn.oid = t.typnamespace
      LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
      LEFT JOIN pg_collation co ON co.oid = a.attcollation LEFT JOIN pg_namespace cn ON cn.oid = co.collnamespace
      WHERE ns.nspname = 'public' AND c.relname = ANY($1::text[]) ORDER BY c.relname, a.attnum`, [names]);
    const constraints = await query(client, `/* academy-migration:constraints */
      SELECT c.relname AS table_name, con.conname AS name, con.contype AS type,
        con.convalidated AS validated, pg_get_constraintdef(con.oid, true) AS definition,
        CASE WHEN con.contype = 'p' THEN ARRAY(SELECT a.attname::text FROM unnest(con.conkey) WITH ORDINALITY k(num, position)
          JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.num ORDER BY k.position) ELSE NULL END AS primary_columns
      FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid JOIN pg_namespace ns ON ns.oid = c.relnamespace
      WHERE ns.nspname = 'public' AND c.relname = ANY($1::text[]) AND con.contype <> 'n' ORDER BY c.relname, con.conname`, [names]);
    const indexes = await query(client, `/* academy-migration:indexes */
      SELECT c.relname AS table_name, ic.relname AS name, pg_get_indexdef(i.indexrelid) AS definition,
        i.indisvalid AS valid, i.indisready AS ready
      FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid JOIN pg_namespace ns ON ns.oid = c.relnamespace
      JOIN pg_class ic ON ic.oid = i.indexrelid
      WHERE ns.nspname = 'public' AND c.relname = ANY($1::text[]) ORDER BY c.relname, ic.relname`, [names]);
    if (relations.length !== names.length || names.some(name => !relations.some(item => item.name === name))) reject('MIGRATION_TABLE_MISSING');
    const schema = names.map(name => {
      const relation = relations.find(item => item.name === name);
      const fields = columns.filter(item => item.table_name === name).map(({ table_name, ...field }) => field);
      // PG18 adds catalog NOT NULL constraints; PG17 represents the same rule
      // only in attnotnull, which is already compared for every column.
      const checks = constraints.filter(item => item.table_name === name && item.type !== 'n').map(({ table_name, ...check }) => check);
      const keys = indexes.filter(item => item.table_name === name).map(({ table_name, ...index }) => index);
      const primary = checks.filter(item => item.type === 'p');
      if (relation.kind !== 'r' || relation.partitioned || !relation.full_read || Number(relation.triggers) || Number(relation.rules) || Number(relation.policies) || Number(relation.sequences)) reject('MIGRATION_UNSUPPORTED_SCHEMA');
      if (!fields.length || fields.some(field => field.identity || field.generated || field.type_schema !== 'pg_catalog' || !builtinTypes.has(field.base_type) || /\bnextval\s*\(/i.test(field.default_expression ?? ''))) reject('MIGRATION_UNSUPPORTED_SCHEMA');
      if (checks.some(check => !check.validated || !['p', 'u', 'f', 'c'].includes(check.type)) || keys.some(index => !index.valid || !index.ready)) reject('MIGRATION_UNSUPPORTED_SCHEMA');
      if (primary.length !== 1 || !Array.isArray(primary[0].primary_columns) || !primary[0].primary_columns.length || primary[0].primary_columns.some(column => !fields.some(field => field.name === column))) reject('MIGRATION_PRIMARY_KEY_REQUIRED');
      return { name, owner: relation.owner, columns: fields, constraints: checks, indexes: keys, primaryKey: primary[0].primary_columns };
    });
    return schema;
  } catch (error) { throw error instanceof MigrationError ? error : new MigrationError('MIGRATION_CATALOG_FAILED'); }
}

/** Ownership and ACL/RLS deliberately differ across providers; stored schema may not. */
export function assertMatchingSchema(source, target) {
  const compare = tables => tables.map(({ owner, ...table }) => table);
  if (JSON.stringify(compare(source)) !== JSON.stringify(compare(target))) reject('MIGRATION_SCHEMA_DRIFT');
}

function rowSQL(table) {
  // C ordering of text-rendered primary keys avoids database-locale differences.
  const order = table.primaryKey.map(column => `t.${quote(column)}::text COLLATE "C"`).join(', ');
  return `/* academy-migration:rows:${table.name} */ SELECT to_jsonb(t)::text AS payload FROM ${tableSQL(table.name)} AS t ORDER BY ${order}`;
}
function fingerprint(rows) {
  const hash = createHash('sha256');
  for (const row of rows) {
    if (typeof row.payload !== 'string') reject('MIGRATION_PAYLOAD_INVALID');
    // Length prefix makes row boundaries unambiguous without parsing JSON/numbers.
    hash.update(String(Buffer.byteLength(row.payload))).update(':').update(row.payload).update('\n');
  }
  return hash.digest('hex');
}

async function secureTarget(target, schema) {
  const roleRows = await query(target, `/* academy-migration:roles */ SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])`, [clientRoles]);
  if (clientRoles.some(role => !roleRows.some(row => row.rolname === role))) reject('MIGRATION_SECURITY_ROLES_MISSING');
  const roles = `PUBLIC, ${clientRoles.map(quote).join(', ')}`;
  for (const table of schema) {
    await query(target, `REVOKE ALL PRIVILEGES ON TABLE ${tableSQL(table.name)} FROM ${roles}`);
    await query(target, `ALTER TABLE ${tableSQL(table.name)} ENABLE ROW LEVEL SECURITY`);
  }
  const current = await query(target, '/* academy-migration:current-role */ SELECT current_user AS role');
  if (typeof current[0]?.role !== 'string') reject('MIGRATION_SECURITY_ROLE_INVALID');
  const owners = [...new Set([...schema.map(table => table.owner), current[0].role])];
  for (const owner of owners) {
    await query(target, `ALTER DEFAULT PRIVILEGES FOR ROLE ${quote(owner)} IN SCHEMA "public" REVOKE ALL PRIVILEGES ON TABLES FROM ${roles}`);
  }
  await verifyTargetSecurity(target, schema.map(table => table.name), owners);
  return owners;
}

async function verifyTargetSecurity(target, names, owners) {
  const rows = await query(target, `/* academy-migration:security */
    SELECT c.relname AS name, c.relrowsecurity AS rls,
      NOT EXISTS (SELECT 1 FROM unnest($2::text[]) r(role) WHERE
        has_table_privilege(r.role, c.oid, 'SELECT') OR has_table_privilege(r.role, c.oid, 'INSERT') OR
        has_table_privilege(r.role, c.oid, 'UPDATE') OR has_table_privilege(r.role, c.oid, 'DELETE') OR
        has_table_privilege(r.role, c.oid, 'TRUNCATE') OR has_table_privilege(r.role, c.oid, 'REFERENCES') OR
        has_table_privilege(r.role, c.oid, 'TRIGGER') OR
        has_any_column_privilege(r.role, c.oid, 'SELECT') OR has_any_column_privilege(r.role, c.oid, 'INSERT') OR
        has_any_column_privilege(r.role, c.oid, 'UPDATE') OR has_any_column_privilege(r.role, c.oid, 'REFERENCES') OR
        EXISTS (SELECT 1 FROM aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
          WHERE CASE WHEN a.grantee = 0 THEN true ELSE pg_has_role(r.role, a.grantee, 'USAGE') END)) AS clients_denied,
      NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid) AS no_policies
    FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
    WHERE ns.nspname = 'public' AND c.relname = ANY($1::text[]) ORDER BY c.relname`, [names, clientRoles]);
  if (rows.length !== names.length || rows.some(row => !row.rls || !row.clients_denied || !row.no_policies)) reject('MIGRATION_SECURITY_CHECK_FAILED');
  // Check inherited PUBLIC privileges and both global and public-schema defaults.
  // A schema-local REVOKE cannot remove an existing global grant; fail closed.
  const defaults = await query(target, `/* academy-migration:default-security */
    SELECT count(*)::text AS exposed FROM pg_default_acl d
    JOIN pg_roles owner ON owner.oid = d.defaclrole
    CROSS JOIN LATERAL aclexplode(d.defaclacl) acl
    LEFT JOIN pg_roles grantee ON grantee.oid = acl.grantee
    WHERE owner.rolname = ANY($1::text[]) AND d.defaclobjtype = 'r'
      AND (d.defaclnamespace = 0 OR d.defaclnamespace = 'public'::regnamespace)
      AND (acl.grantee = 0 OR grantee.rolname = ANY($2::text[]) OR
        EXISTS (SELECT 1 FROM unnest($2::text[]) r(role)
          WHERE CASE WHEN acl.grantee = 0 THEN true ELSE pg_has_role(r.role, acl.grantee, 'USAGE') END))`, [owners, clientRoles]);
  if (defaults[0]?.exposed !== '0') reject('MIGRATION_DEFAULT_PRIVILEGES_EXPOSED');
}

/** Idempotent destination-only hardening; reads catalogs, never application rows. */
export async function hardenAcademyTarget(target, { tables = MIGRATION_TABLES } = {}) {
  const names = tablesFor(tables);
  if (!target?.query) reject('MIGRATION_TARGET_REQUIRED');
  let transactionOpen = false;
  try {
    await query(target, 'BEGIN ISOLATION LEVEL SERIALIZABLE'); transactionOpen = true;
    await query(target, 'SET LOCAL search_path = pg_catalog, public');
    await query(target, "SET LOCAL lock_timeout = '10s'");
    await query(target, "SET LOCAL statement_timeout = '60s'");
    const schema = await inspectMigrationSchema(target, { tables: names });
    await query(target, `LOCK TABLE ${names.map(tableSQL).join(', ')} IN ACCESS EXCLUSIVE MODE`);
    await secureTarget(target, schema);
    await query(target, 'COMMIT'); transactionOpen = false;
    return { rlsEnabled: true, clientRolesDenied: true, defaultTableGrantsDenied: true };
  } catch (error) {
    if (transactionOpen) await target.query('ROLLBACK').catch(() => {});
    throw error instanceof MigrationError ? error : new MigrationError('MIGRATION_HARDEN_FAILED');
  }
}

async function invariants(client) {
  const rows = await query(client, `/* academy-migration:invariants */ SELECT
    (SELECT count(*)::text FROM public.academy_auth_session s LEFT JOIN public.academy_auth_user u ON u.id = s."userId" WHERE u.id IS NULL) AS orphan_sessions,
    (SELECT count(*)::text FROM public.academy_auth_account a LEFT JOIN public.academy_auth_user u ON u.id = a."userId" WHERE u.id IS NULL) AS orphan_accounts,
    (SELECT count(*)::text FROM public.academy_account_workspaces m LEFT JOIN public.academy_auth_user u ON u.id = m.user_id WHERE u.id IS NULL) AS orphan_mappings,
    (SELECT count(*)::text FROM public.academy_owner_binding b LEFT JOIN public.academy_auth_user u ON u.id = b.user_id WHERE u.id IS NULL) AS orphan_owner,
    (SELECT count(*)::text FROM public.academy_account_workspaces m JOIN public.academy_workspaces w ON w.workspace_id = m.workspace_id) AS populated_mappings,
    (SELECT count(*)::text FROM public.academy_workspaces WHERE jsonb_typeof(state) IS DISTINCT FROM 'object' OR jsonb_typeof(state->'profile') IS DISTINCT FROM 'object' OR jsonb_typeof(state->'sessions') IS DISTINCT FROM 'array') AS invalid_workspaces`);
  if (rows.length !== 1 || Object.values(rows[0]).some(value => typeof value !== 'string' || !/^\d+$/.test(value))) reject('MIGRATION_INVARIANTS_INVALID');
  return rows[0];
}

/**
 * Copy exactly the existing app tables; caller supplies two dedicated pg clients.
 * Caller must initialize the empty target using the unchanged installed app and
 * stop/drain all production writes first. This helper never changes source rows.
 * All data stays in memory/parameter bindings; errors/results contain no row data.
 */
export async function copyAcademyData({ source, target, tables = MIGRATION_TABLES, quiesced = false, requireSourceReadOnlyDefault = true } = {}) {
  const names = tablesFor(tables);
  if (!quiesced || !source?.query || !target?.query || source === target) reject('MIGRATION_QUIESCENCE_REQUIRED');
  let sourceOpen = false, targetOpen = false, committed = false;
  try {
    if (requireSourceReadOnlyDefault) {
      const setting = await query(source, 'SHOW default_transaction_read_only');
      if (setting[0]?.default_transaction_read_only !== 'on') reject('MIGRATION_SOURCE_NOT_FROZEN');
    }
    await query(source, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'); sourceOpen = true;
    await query(target, 'BEGIN ISOLATION LEVEL SERIALIZABLE'); targetOpen = true;
    for (const client of [source, target]) {
      await query(client, "SET LOCAL TIME ZONE 'UTC'");
      await query(client, "SET LOCAL DateStyle = 'ISO, YMD'");
      await query(client, "SET LOCAL search_path = pg_catalog, public");
      await query(client, "SET LOCAL lock_timeout = '10s'");
      await query(client, "SET LOCAL statement_timeout = '60s'");
    }
    const sourceSchema = await inspectMigrationSchema(source, { tables: names });
    const targetSchema = await inspectMigrationSchema(target, { tables: names });
    assertMatchingSchema(sourceSchema, targetSchema);
    await query(target, `LOCK TABLE ${names.map(tableSQL).join(', ')} IN ACCESS EXCLUSIVE MODE`);
    for (const name of names) {
      const count = await query(target, `/* academy-migration:empty:${name} */ SELECT count(*)::text AS count FROM ${tableSQL(name)}`);
      if (count[0]?.count !== '0') reject('MIGRATION_TARGET_NOT_EMPTY');
    }
    const active = await query(source, `/* academy-migration:active */ SELECT
      (SELECT count(*)::text FROM public.academy_leases WHERE expires_at > clock_timestamp()) AS leases,
      (SELECT count(*)::text FROM public.academy_live_tickets WHERE expires_at > clock_timestamp()) AS tickets`);
    if (active[0]?.leases !== '0' || active[0]?.tickets !== '0') reject('MIGRATION_SOURCE_BUSY');
    const before = await invariants(source);
    if (['orphan_sessions', 'orphan_accounts', 'orphan_mappings', 'orphan_owner', 'invalid_workspaces'].some(key => before[key] !== '0')) reject('MIGRATION_SOURCE_INTEGRITY');
    const owners = await secureTarget(target, targetSchema);
    const report = [];
    for (const table of sourceSchema) {
      const rows = await query(source, rowSQL(table));
      const originalHash = fingerprint(rows);
      for (const row of rows) {
        await query(target, `/* academy-migration:insert:${table.name} */ INSERT INTO ${tableSQL(table.name)} SELECT p.* FROM jsonb_populate_record(NULL::${tableSQL(table.name)}, $1::jsonb) AS p`, [row.payload]);
      }
      const copied = await query(target, rowSQL(table));
      if (rows.length !== copied.length || originalHash !== fingerprint(copied)) reject('MIGRATION_FINGERPRINT_MISMATCH');
      report.push({ table: table.name, sourceCount: rows.length, targetCount: copied.length, fingerprintMatches: true });
    }
    const after = await invariants(target);
    if (JSON.stringify(before) !== JSON.stringify(after)) reject('MIGRATION_INVARIANT_MISMATCH');
    await verifyTargetSecurity(target, names, owners);
    // Close the read-only source before the target commit; a source error cannot
    // produce a misleading failure after data has already committed at target.
    await query(source, 'ROLLBACK'); sourceOpen = false;
    await query(target, 'COMMIT'); targetOpen = false; committed = true;
    return { copied: true, tables: report, security: { rlsEnabled: true, clientRolesDenied: true, defaultTableGrantsDenied: true }, integrityMatches: true, sourceReadOnlyVerified: requireSourceReadOnlyDefault };
  } catch (error) {
    // Do not forward database messages/details: they may contain row values,
    // authentication tokens, passwords, or connection credentials.
    if (targetOpen && !committed) await target.query('ROLLBACK').catch(() => {});
    if (sourceOpen) await source.query('ROLLBACK').catch(() => {});
    throw error instanceof MigrationError ? error : new MigrationError();
  }
}
