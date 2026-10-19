import { getMigrations } from 'better-auth/db/migration';

export const AUTH_TABLES = Object.freeze({
  user: 'academy_auth_user', session: 'academy_auth_session', account: 'academy_auth_account',
  verification: 'academy_auth_verification', rateLimit: 'academy_auth_rate_limit',
});

/** Generate/apply the installed Better Auth version's schema, including DB rate limits. */
export async function migrateAcademyAuth(options) {
  const migration = await getMigrations(options);
  const created = migration.toBeCreated?.length ?? 0;
  const added = migration.toBeAdded?.length ?? 0;
  await migration.runMigrations();
  return { created, added };
}
