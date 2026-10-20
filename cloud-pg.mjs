import pg from 'pg';
import { attachDatabasePool } from '@vercel/functions';

const unavailable = () => new Error('The server database connection is unavailable.');

/** Each long-lived facade owns a small pool; admin callbacks must not share it with auth. */
export function cloudPostgresOptions(env = process.env) {
  try {
    if (typeof env.DATABASE_URL !== 'string' || !env.DATABASE_URL) throw unavailable();
    const url = new URL(env.DATABASE_URL);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || url.hash) throw unavailable();
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    const verifiedTLS = !loopback || env.NODE_ENV === 'production';
    const options = { max: 1, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000, allowExitOnIdle: true };
    if (env.DATABASE_SSL_CA) {
      if (typeof env.DATABASE_SSL_CA !== 'string' || env.DATABASE_SSL_CA.length > 262144) throw unavailable();
      const ca = env.DATABASE_SSL_CA.replace(/\\n/g, '\n');
      if (!ca.includes('-----BEGIN CERTIFICATE-----') || !ca.includes('-----END CERTIFICATE-----')) throw unavailable();
      // pg connection-string SSL parameters replace the ssl object. Remove
      // them only when an explicitly configured CA must be passed as PEM.
      for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(key);
      options.ssl = { ca, rejectUnauthorized: true };
    } else if (verifiedTLS) url.searchParams.set('sslmode', 'verify-full');
    options.connectionString = url.href;
    return options;
  } catch { throw unavailable(); }
}

export function createCloudPostgresPool({ env = process.env, Pool = pg.Pool, attach = attachDatabasePool } = {}) {
  try {
    const pool = new Pool(cloudPostgresOptions(env));
    // Driver errors may include connection details. Request boundaries expose
    // their existing generic errors; never log a raw pool error or credentials.
    pool.on('error', () => {});
    if (env.VERCEL) attach(pool);
    return pool;
  } catch { throw unavailable(); }
}

/** Parameterized values only: no raw fragments, dynamic identifiers, or named prepared statements. */
export function postgresSql(pool) {
  return async (strings, ...values) => {
    if (!Array.isArray(strings) || !Object.hasOwn(strings, 'raw') || strings.length !== values.length + 1 || !strings.every(value => typeof value === 'string')) throw unavailable();
    const text = strings.reduce((sql, fragment, index) => sql + (index ? `$${index}` : '') + fragment, '');
    const result = await pool.query(text, values);
    return result.rows;
  };
}
