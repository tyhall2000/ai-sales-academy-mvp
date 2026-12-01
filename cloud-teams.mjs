import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createCloudPostgresPool } from './cloud-pg.mjs';
import { validateAssessment } from './learning.mjs';
import { normalizeAcademyLibrary } from './academy-library.mjs';
import { MARKETS, ALL_CALL_TYPES, ATTITUDES, callTypeFits, defaultCallType } from './practice-tracks.mjs';

export class AcademyTeamsError extends Error {
  constructor(status = 503, code = 'TEAM_UNAVAILABLE', message = 'Team practice is temporarily unavailable. Your personal practice is unchanged.') { super(message); this.name = 'AcademyTeamsError'; this.status = status; this.code = code; }
}
const fail = (status, code, message) => { throw new AcademyTeamsError(status, code, message); };
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
const SKILLS = ['opening', 'discovery', 'objections', 'next_step'];
const STATUSES = ['not_observed', 'needs_practice', 'developing', 'demonstrated'];
const TABLES = ['academy_teams', 'academy_team_members', 'academy_team_invites', 'academy_team_assignments', 'academy_team_submissions'];
const CLIENT_ROLES = ['anon', 'authenticated', 'service_role'];
const LIMITS = Object.freeze({ ownedTeams: 6, members: 25, assignments: 50 });
// A class is a team with classroom settings: more students, a reusable class code, and student practice for its members.
const CLASS_LIMITS = Object.freeze({ members: 150, pending: 150 });
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_DAYS = 180;
const quote = value => '"' + value.replaceAll('"', '""') + '"';
const clone = value => structuredClone(value);
function canonicalJSON(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJSON).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalJSON(value[key])).join(',') + '}';
  return JSON.stringify(value);
}
function id(value) { if (typeof value !== 'string' || !ID.test(value) || RESERVED.has(value)) fail(400, 'TEAM_INVALID_ID', 'Choose a valid team item.'); return value; }
function object(value) { if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Object.keys(value).some(key => RESERVED.has(key))) fail(400, 'TEAM_INVALID_INPUT', 'Provide an ordinary team request.'); return value; }
function user(value) { object(value); if (!value.id) fail(401, 'TEAM_AUTH_REQUIRED', 'Sign in to use shared team practice.'); return { id: id(value.id) }; }
function text(value, label, max, fallback = '', required = false) { if (value === undefined) value = fallback; if (typeof value !== 'string' || value.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value) || (required && !value.trim())) fail(400, 'TEAM_INVALID_INPUT', `${label} must be ${required ? 'nonempty ' : ''}text of at most ${max} characters.`); return value.trim(); }
function option(value, allowed, fallback) { if (value === undefined) return fallback; if (!allowed.includes(value)) fail(400, 'TEAM_INVALID_INPUT', 'Choose a supported team option.'); return value; }
const iso = value => value instanceof Date ? value.toISOString() : typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
function snapshot(input, previous = {}) {
  object(input);
  const context = input.scenarioContext === undefined ? input.context === undefined ? {} : object(input.context) : object(input.scenarioContext);
  const settings = input.buyerSettings === undefined ? {} : object(input.buyerSettings);
  const oldContext = previous.context || {}, oldSettings = previous.buyerSettings || {};
  const focusSkill = input.focusSkill === undefined ? previous.focusSkill : input.focusSkill;
  if (!SKILLS.includes(focusSkill)) fail(400, 'TEAM_INVALID_ASSIGNMENT', 'Choose one of the four practice skills.');
  const exercise = input.exercise === undefined ? previous.exercise : input.exercise;
  if (exercise !== undefined && exercise !== 'objection') fail(400, 'TEAM_INVALID_ASSIGNMENT', 'Choose a call scenario or objection drill.');
  const suppliedBuyer = input.buyerProfile === undefined ? previous.buyerProfile : input.buyerProfile;
  const buyerProfile = suppliedBuyer === undefined ? undefined : object(suppliedBuyer);
  const suppliedApproach = input.responseApproach === undefined ? previous.responseApproach : input.responseApproach;
  const responseApproach = suppliedApproach === undefined ? undefined : object(suppliedApproach);
  if (responseApproach && exercise !== 'objection') fail(400, 'TEAM_INVALID_ASSIGNMENT', 'Response approaches belong to an objection drill.');
  const market = option(input.market, MARKETS, previous.market || 'b2b');
  const callType = option(input.callType ?? (callTypeFits(market, previous.callType) ? previous.callType : undefined), ALL_CALL_TYPES, defaultCallType(market));
  if (!callTypeFits(market, callType)) fail(400, 'TEAM_INVALID_ASSIGNMENT', 'Choose a conversation type that matches the practice track.');
  return {
    title: text(input.title, 'Assignment title', 120, previous.title, true), focusSkill,
    market,
    callType,
    context: {
      offer: text(context.offer, 'Offer', 600, oldContext.offer, true),
      buyer: text(context.buyer, 'Buyer', 400, oldContext.buyer, true),
      objective: text(context.objective, 'Call objective', 400, oldContext.objective, true),
    },
    buyerSettings: {
      attitude: option(settings.attitude, ATTITUDES, oldSettings.attitude || 'neutral'),
      difficulty: option(settings.difficulty, ['beginner', 'intermediate', 'advanced'], oldSettings.difficulty || 'intermediate'),
      background: text(settings.background, 'Buyer background', 1200, oldSettings.background || ''),
    },
    ...(exercise === 'objection' ? { exercise, objectionText: text(input.objectionText, 'Saved buyer objection', 1000, previous.objectionText, true) } : {}),
    ...(buyerProfile ? { buyerProfile: { name: text(buyerProfile.name, 'Fictional buyer name', 120, '', true), role: text(buyerProfile.role, 'Fictional buyer role', 120), companyName: text(buyerProfile.companyName, 'Fictional company name', 120), fictional: true } } : {}),
    ...(() => { const work = classwork(input.classwork, previous.classwork); return work ? { classwork: work } : {}; })(),
    ...(responseApproach ? { responseApproach: { label: text(responseApproach.label, 'Response approach label', 80, '', true), text: text(responseApproach.text, 'Published response approach', 1500, '', true) } } : {}),
  };
}
const isPlain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const short = (value, max) => typeof value === 'string' && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value) ? value.trim().slice(0, max) : '';
/** Classroom settings live with the team's JSON library column, so no new column is needed. */
function classroomOf(team) {
  const value = team?.training_library?.classroom;
  if (!isPlain(value) || value.kind !== 'class') return null;
  return { kind: 'class', term: short(value.term, 60), section: short(value.section, 60), joinCodeHash: /^[0-9a-f]{64}$/.test(value.joinCodeHash || '') ? value.joinCodeHash : null, joinCodeExpiresAt: iso(value.joinCodeExpiresAt) };
}
const publicClassroom = classroom => classroom ? { kind: 'class', term: classroom.term, section: classroom.section, joinCodeActive: Boolean(classroom.joinCodeHash && classroom.joinCodeExpiresAt && Date.parse(classroom.joinCodeExpiresAt) > Date.now()), joinCodeExpiresAt: classroom.joinCodeExpiresAt } : null;
const memberLimit = team => classroomOf(team) ? CLASS_LIMITS.members : LIMITS.members;
/** A class code: 12 characters from an unambiguous alphabet (about 60 bits), shown as XXXX-XXXX-XXXX. */
function newClassCode() { const bytes = randomBytes(12); return Array.from(bytes, byte => CODE_ALPHABET[byte % 32]).join('').replace(/(.{4})(?=.)/g, '$1-'); }
function classCodeHash(code) {
  const clean = typeof code === 'string' ? code.toUpperCase().replace(/[\s-]/g, '') : '';
  if (!/^[A-HJ-NP-Z2-9]{12}$/.test(clean)) fail(400, 'TEAM_INVALID_CLASS_CODE', 'Enter the 12-character class code from your instructor.');
  return createHash('sha256').update(`class:${clean}`).digest('hex');
}
/** Optional classwork on any assignment: a due date, instructions, and the instructor's guidelines or rubric. */
function classwork(input, previous) {
  const value = input === undefined ? previous : input;
  if (value === undefined || value === null) return undefined;
  object(value);
  const dueAt = value.dueAt === undefined || value.dueAt === null || value.dueAt === '' ? null : iso(value.dueAt);
  if (value.dueAt && !dueAt) fail(400, 'TEAM_INVALID_ASSIGNMENT', 'Use a valid due date.');
  const result = { dueAt, instructions: text(value.instructions, 'Assignment instructions', 2000, ''), guidelines: text(value.guidelines, 'Instructor guidelines or rubric', 3000, '') };
  return result.dueAt || result.instructions || result.guidelines ? result : undefined;
}
function assignmentView(row) {
  return { id: row.id, teamId: row.team_id, title: row.snapshot.title, assigneeId: row.assignee_id || null, version: Number(row.version), archived: row.archived === true,
    focusSkill: row.snapshot.focusSkill, market: row.snapshot.market, callType: row.snapshot.callType, scenarioContext: clone(row.snapshot.context), buyerSettings: clone(row.snapshot.buyerSettings), ...(row.snapshot.exercise ? { exercise: row.snapshot.exercise, objectionText: row.snapshot.objectionText } : {}), ...(row.snapshot.buyerProfile ? { buyerProfile: clone(row.snapshot.buyerProfile) } : {}), ...(row.snapshot.responseApproach ? { responseApproach: clone(row.snapshot.responseApproach) } : {}), ...(row.snapshot.classwork ? { classwork: clone(row.snapshot.classwork) } : {}), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at) };
}
function submissionView(row) {
  return { id: row.id, teamId: row.team_id, assignmentId: row.assignment_id, userId: row.user_id, userName: row.user_name || 'Team member', sessionId: row.session_id, assignmentVersion: Number(row.assignment_version), shareTranscript: row.share_transcript === true, payload: clone(row.payload), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), revokedAt: iso(row.revoked_at) };
}

/** Server-only shared teams. The caller must supply its server-verified Better Auth user. */
export function createAcademyTeams({ env = process.env, pool: suppliedPool, sql, createPool = createCloudPostgresPool } = {}) {
  // sql may be a Pool-compatible test adapter; a bare tagged SQL function cannot
  // provide the dedicated transactional connection these authorization locks need.
  const externalPool = suppliedPool || sql;
  let pool = externalPool, initialized, closing, closed = false;
  const getPool = () => {
    if (closed) throw new AcademyTeamsError();
    pool ??= createPool({ env });
    if (typeof pool.query !== 'function' || typeof pool.connect !== 'function') throw new AcademyTeamsError();
    return pool;
  };
  const protect = async operation => {
    try { return await operation(); }
    catch (error) {
      if (error instanceof AcademyTeamsError) throw error;
      // Never forward SQL, connection credentials, row values, or driver details.
      if (error?.code === '23505') fail(409, 'TEAM_CONFLICT', 'This team item changed. Refresh before trying again.');
      throw new AcademyTeamsError();
    }
  };

  function initialize() {
    if (closed) return Promise.reject(new AcademyTeamsError());
    if (!initialized) initialized = protect(async () => {
      const connection = await getPool().connect();
      let opened = false;
      try {
        await connection.query('BEGIN'); opened = true;
        await connection.query('SET LOCAL search_path = pg_catalog, public');
        const roles = await connection.query('/* teams:init-roles */ SELECT rolname FROM pg_roles WHERE rolname=ANY($1::text[])', [CLIENT_ROLES]);
        if (CLIENT_ROLES.some(role => !roles.rows.some(row => row.rolname === role))) throw new AcademyTeamsError();
        await connection.query(`CREATE TABLE IF NOT EXISTS public.academy_teams (
          id text PRIMARY KEY, owner_id text NOT NULL REFERENCES public.academy_auth_user(id) ON DELETE CASCADE,
          name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 120), playbook text NOT NULL DEFAULT '' CHECK(char_length(playbook)<=4000),
          created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
        )`);
        await connection.query(`ALTER TABLE public.academy_teams ADD COLUMN IF NOT EXISTS training_library jsonb NOT NULL DEFAULT '{}'::jsonb`);
        await connection.query(`ALTER TABLE public.academy_teams ADD COLUMN IF NOT EXISTS library_revision integer NOT NULL DEFAULT 0`);
        await connection.query(`CREATE TABLE IF NOT EXISTS public.academy_team_members (
          team_id text NOT NULL REFERENCES public.academy_teams(id) ON DELETE CASCADE,
          user_id text NOT NULL REFERENCES public.academy_auth_user(id) ON DELETE CASCADE,
          role text NOT NULL CHECK(role IN ('manager','learner')), status text NOT NULL CHECK(status IN ('pending','active','removed')),
          joined_at timestamptz NOT NULL DEFAULT clock_timestamp(), approved_at timestamptz,
          PRIMARY KEY(team_id,user_id)
        )`);
        await connection.query(`CREATE TABLE IF NOT EXISTS public.academy_team_invites (
          id text PRIMARY KEY, team_id text NOT NULL REFERENCES public.academy_teams(id) ON DELETE CASCADE,
          token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[0-9a-f]{64}$'),
          created_by text REFERENCES public.academy_auth_user(id) ON DELETE SET NULL,
          role text NOT NULL DEFAULT 'learner' CHECK(role='learner'),
          created_at timestamptz NOT NULL DEFAULT clock_timestamp(), expires_at timestamptz NOT NULL,
          used_by text REFERENCES public.academy_auth_user(id) ON DELETE SET NULL, used_at timestamptz
        )`);
        await connection.query(`CREATE TABLE IF NOT EXISTS public.academy_team_assignments (
          id text PRIMARY KEY, team_id text NOT NULL REFERENCES public.academy_teams(id) ON DELETE CASCADE,
          assignee_id text, created_by text REFERENCES public.academy_auth_user(id) ON DELETE SET NULL,
          snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'), version integer NOT NULL DEFAULT 1 CHECK(version>0),
          archived boolean NOT NULL DEFAULT false,
          created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
          UNIQUE(team_id,id), FOREIGN KEY(team_id,assignee_id) REFERENCES public.academy_team_members(team_id,user_id) ON DELETE CASCADE
        )`);
        await connection.query(`CREATE TABLE IF NOT EXISTS public.academy_team_submissions (
          id text PRIMARY KEY, team_id text NOT NULL REFERENCES public.academy_teams(id) ON DELETE CASCADE,
          assignment_id text NOT NULL, user_id text NOT NULL, session_id text NOT NULL,
          assignment_version integer NOT NULL CHECK(assignment_version>0), share_transcript boolean NOT NULL,
          payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
          created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), revoked_at timestamptz,
          UNIQUE(assignment_id,user_id,session_id),
          FOREIGN KEY(team_id,assignment_id) REFERENCES public.academy_team_assignments(team_id,id) ON DELETE CASCADE,
          FOREIGN KEY(team_id,user_id) REFERENCES public.academy_team_members(team_id,user_id) ON DELETE CASCADE
        )`);
        await connection.query('CREATE INDEX IF NOT EXISTS academy_team_members_user ON public.academy_team_members(user_id,status)');
        await connection.query('CREATE INDEX IF NOT EXISTS academy_teams_owner ON public.academy_teams(owner_id)');
        await connection.query('CREATE INDEX IF NOT EXISTS academy_team_invites_expiry ON public.academy_team_invites(team_id,expires_at)');
        await connection.query('CREATE INDEX IF NOT EXISTS academy_team_invites_creator ON public.academy_team_invites(created_by) WHERE created_by IS NOT NULL');
        await connection.query('CREATE INDEX IF NOT EXISTS academy_team_invites_user ON public.academy_team_invites(used_by) WHERE used_by IS NOT NULL');
        await connection.query('CREATE INDEX IF NOT EXISTS academy_team_assignments_creator ON public.academy_team_assignments(created_by) WHERE created_by IS NOT NULL');
        await connection.query('CREATE INDEX IF NOT EXISTS academy_team_assignments_member ON public.academy_team_assignments(team_id,assignee_id) WHERE assignee_id IS NOT NULL');
        await connection.query('CREATE INDEX IF NOT EXISTS academy_team_submissions_team ON public.academy_team_submissions(team_id,created_at DESC)');
        await connection.query('CREATE INDEX IF NOT EXISTS academy_team_submissions_member ON public.academy_team_submissions(team_id,user_id)');
        const columns = await connection.query(`/* teams:init-columns */ SELECT c.relname,a.attname::text AS name
          FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
          WHERE n.nspname='public' AND c.relname=ANY($1::text[])`, [TABLES]);
        const grantees = 'PUBLIC, "anon", "authenticated", "service_role"';
        for (const table of TABLES) {
          const names = columns.rows.filter(row => row.relname === table).map(row => quote(row.name));
          if (!names.length) throw new AcademyTeamsError();
          await connection.query(`REVOKE ALL PRIVILEGES ON TABLE public.${quote(table)} FROM ${grantees}`);
          await connection.query(`REVOKE SELECT (${names.join(',')}), INSERT (${names.join(',')}), UPDATE (${names.join(',')}), REFERENCES (${names.join(',')}) ON TABLE public.${quote(table)} FROM ${grantees}`);
          await connection.query(`ALTER TABLE public.${quote(table)} ENABLE ROW LEVEL SECURITY`);
        }
        const secured = await connection.query(`/* teams:init-security */ SELECT c.relname, c.relrowsecurity AS rls,
          NOT EXISTS(SELECT 1 FROM unnest($2::text[]) AS r(role) WHERE
            has_table_privilege(r.role,c.oid,'SELECT') OR has_table_privilege(r.role,c.oid,'INSERT') OR has_table_privilege(r.role,c.oid,'UPDATE') OR
            has_table_privilege(r.role,c.oid,'DELETE') OR has_table_privilege(r.role,c.oid,'TRUNCATE') OR has_table_privilege(r.role,c.oid,'REFERENCES') OR
            has_table_privilege(r.role,c.oid,'TRIGGER') OR has_any_column_privilege(r.role,c.oid,'SELECT') OR has_any_column_privilege(r.role,c.oid,'INSERT') OR
            has_any_column_privilege(r.role,c.oid,'UPDATE') OR has_any_column_privilege(r.role,c.oid,'REFERENCES')) AS denied
          FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=ANY($1::text[])`, [TABLES, CLIENT_ROLES]);
        if (secured.rows.length !== TABLES.length || secured.rows.some(row => !row.rls || !row.denied)) throw new AcademyTeamsError();
        await connection.query('COMMIT'); opened = false;
      } finally {
        if (opened) await connection.query('ROLLBACK').catch(() => {});
        connection.release();
      }
    }).catch(error => { initialized = undefined; throw error; });
    return initialized;
  }

  async function transaction(operation) {
    return protect(async () => {
      await initialize();
      const connection = await getPool().connect();
      try {
        await connection.query('BEGIN');
        await connection.query('SET LOCAL search_path = pg_catalog, public');
        const result = await operation(connection);
        await connection.query('COMMIT');
        return result;
      } catch (error) { await connection.query('ROLLBACK').catch(() => {}); throw error; }
      finally { connection.release(); }
    });
  }
  async function access(connection, actor, teamId, { active = true, manager = false, owner = false } = {}) {
    const found = await connection.query('/* teams:team */ SELECT * FROM public.academy_teams WHERE id=$1 FOR UPDATE', [id(teamId)]);
    const team = found.rows[0];
    if (!team) fail(404, 'TEAM_NOT_FOUND', 'This team was not found.');
    const foundMember = await connection.query('/* teams:actor */ SELECT * FROM public.academy_team_members WHERE team_id=$1 AND user_id=$2 FOR UPDATE', [team.id, actor.id]);
    const member = foundMember.rows[0];
    const role = team.owner_id === actor.id ? 'owner' : member?.role;
    const status = role === 'owner' ? 'active' : member?.status;
    if (!role || !['active', 'pending'].includes(status)) fail(404, 'TEAM_NOT_FOUND', 'This team was not found.');
    if (active && status !== 'active') fail(403, 'TEAM_APPROVAL_REQUIRED', 'The team owner must approve your membership first.');
    if ((owner && role !== 'owner') || (manager && !['owner', 'manager'].includes(role))) fail(403, 'TEAM_ROLE_REQUIRED', 'Your team role cannot perform this action.');
    return { team, role, status };
  }
  async function assignment(connection, teamId, assignmentId) {
    const found = await connection.query('/* teams:assignment */ SELECT * FROM public.academy_team_assignments WHERE team_id=$1 AND id=$2 FOR UPDATE', [teamId, id(assignmentId)]);
    if (!found.rows[0]) fail(404, 'TEAM_ASSIGNMENT_NOT_FOUND', 'This team assignment was not found.');
    return found.rows[0];
  }
  function assignedTo(row, actor) { if (row.assignee_id && row.assignee_id !== actor.id) fail(404, 'TEAM_ASSIGNMENT_NOT_FOUND', 'This team assignment was not found.'); }
  async function detailIn(connection, actor, context) {
    const { team, role, status } = context;
    const membership = { role, status };
    const classroom = publicClassroom(classroomOf(team));
    if (status !== 'active') return { team: { id: team.id, name: team.name, ...(classroom ? { classroom: { kind: 'class', term: classroom.term, section: classroom.section } } : {}) }, membership, members: [], assignments: [], submissions: [] };
    const privileged = ['owner', 'manager'].includes(role);
    let members = [];
    if (privileged) {
      const result = await connection.query(`/* teams:roster */ SELECT m.*,u.name,u.email,u."emailVerified" AS email_verified FROM public.academy_team_members m
        JOIN public.academy_auth_user u ON u.id=m.user_id WHERE m.team_id=$1 AND ($2::boolean OR m.status='active') ORDER BY CASE m.status WHEN 'active' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,m.joined_at,m.user_id LIMIT 200`, [team.id, role === 'owner']);
      members = result.rows.map(row => ({ userId: row.user_id, name: row.name, role: row.user_id === team.owner_id ? 'owner' : row.role, status: row.status, joinedAt: iso(row.joined_at), approvedAt: iso(row.approved_at), ...(role === 'owner' ? { email: row.email, emailVerified: row.email_verified === true } : {}) }));
    }
    const assignments = await connection.query(`/* teams:assignments */ SELECT * FROM public.academy_team_assignments WHERE team_id=$1
      AND ($2::boolean OR assignee_id IS NULL OR assignee_id=$3) ORDER BY archived,updated_at DESC,id LIMIT 200`, [team.id, privileged, actor.id]);
    const submissions = await connection.query(`/* teams:submissions */ SELECT s.*,u.name AS user_name FROM public.academy_team_submissions s
      JOIN public.academy_auth_user u ON u.id=s.user_id WHERE s.team_id=$1 AND (($2::boolean AND s.revoked_at IS NULL) OR (NOT $2::boolean AND s.user_id=$3)) ORDER BY s.created_at DESC,s.id LIMIT 200`, [team.id, privileged, actor.id]);
    return { team: { id: team.id, name: team.name, ownerId: team.owner_id, playbook: team.playbook, ...(classroom ? { classroom: privileged ? classroom : { kind: 'class', term: classroom.term, section: classroom.section } } : {}), createdAt: iso(team.created_at), updatedAt: iso(team.updated_at) }, membership, members, assignments: assignments.rows.map(assignmentView), submissions: submissions.rows.map(submissionView) };
  }

  async function list(verifiedUser) {
    const actor = user(verifiedUser);
    return protect(async () => {
      await initialize();
      const result = await getPool().query(`/* teams:list */ SELECT t.id,t.name,t.created_at,t.updated_at,t.training_library->'classroom'->>'kind' AS kind,t.training_library->'classroom'->>'term' AS term,
        CASE WHEN t.owner_id=$1 THEN 'owner' ELSE m.role END AS role, CASE WHEN t.owner_id=$1 THEN 'active' ELSE m.status END AS status
        FROM public.academy_teams t LEFT JOIN public.academy_team_members m ON m.team_id=t.id AND m.user_id=$1
        WHERE t.owner_id=$1 OR m.status IN ('active','pending') ORDER BY t.updated_at DESC,t.id LIMIT 100`, [actor.id]);
      return { teams: result.rows.map(row => ({ id: row.id, name: row.name, role: row.role, status: row.status, kind: (row.kind ?? row.training_library?.classroom?.kind) === 'class' ? 'class' : 'team', ...((row.kind ?? row.training_library?.classroom?.kind) === 'class' ? { term: short(row.term ?? row.training_library?.classroom?.term, 60) } : {}), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at) })), limits: { ...LIMITS } };
    });
  }
  async function create(verifiedUser, input) {
    const actor = user(verifiedUser); object(input); const name = text(input.name, input.kind === 'class' ? 'Class name' : 'Team name', 120, '', true);
    const kind = option(input.kind, ['team', 'class'], 'team'), term = kind === 'class' ? text(input.term, 'Term', 60, '') : '', section = kind === 'class' ? text(input.section, 'Section', 60, '') : '';
    return transaction(async connection => {
      const auth = await connection.query('/* teams:creator-lock */ SELECT id FROM public.academy_auth_user WHERE id=$1 FOR UPDATE', [actor.id]);
      if (!auth.rows.length) fail(401, 'TEAM_AUTH_REQUIRED', 'Sign in to create a team.');
      const owned = await connection.query('/* teams:owned-count */ SELECT count(*)::int AS count FROM public.academy_teams WHERE owner_id=$1', [actor.id]);
      if (owned.rows[0].count >= LIMITS.ownedTeams) fail(409, 'TEAM_LIMIT', 'This prototype supports up to six owned teams and classes per account.');
      const found = await connection.query('/* teams:create */ INSERT INTO public.academy_teams(id,owner_id,name) VALUES($1,$2,$3) RETURNING *', [randomUUID(), actor.id, name]);
      let team = found.rows[0];
      if (kind === 'class') {
        const settings = { library: {}, operations: [], classroom: { kind: 'class', term, section } };
        await connection.query('/* teams:replace-library */ UPDATE public.academy_teams SET training_library=$2::jsonb,library_revision=library_revision+1,updated_at=clock_timestamp() WHERE id=$1 RETURNING library_revision', [team.id, JSON.stringify(settings)]);
        team = { ...team, training_library: settings };
      }
      await connection.query(`/* teams:create-owner */ INSERT INTO public.academy_team_members(team_id,user_id,role,status,approved_at) VALUES($1,$2,'manager','active',clock_timestamp())`, [team.id, actor.id]);
      return detailIn(connection, actor, { team, role: 'owner', status: 'active' });
    });
  }
  async function detail(verifiedUser, teamId) { const actor = user(verifiedUser); return transaction(async connection => detailIn(connection, actor, await access(connection, actor, teamId, { active: false }))); }
  async function library(verifiedUser, teamId) {
    const actor = user(verifiedUser);
    return transaction(async connection => {
      const { team } = await access(connection, actor, teamId, { manager: true });
      const stored = team.training_library || {};
      return { library: normalizeAcademyLibrary(stored.library), operations: Array.isArray(stored.operations) ? clone(stored.operations).slice(-400) : [], revision: Number(team.library_revision) || 0 };
    });
  }
  async function replaceLibrary(verifiedUser, teamId, input) {
    const actor = user(verifiedUser); object(input);
    if (!Number.isSafeInteger(input.revision) || input.revision < 0) fail(400, 'TEAM_INVALID_INPUT', 'Refresh the shared library before saving.');
    const selected = normalizeAcademyLibrary(input.library);
    const operations = Array.isArray(input.operations) ? clone(input.operations).slice(-400).filter(item => item && typeof item.id === 'string' && typeof item.signature === 'string' && typeof item.resultId === 'string') : [];
    const serialized = JSON.stringify({ library: selected, operations });
    if (Buffer.byteLength(serialized, 'utf8') > 2_000_000) fail(409, 'TEAM_LIBRARY_LIMIT', 'Remove older call sources or library items before adding more.');
    return transaction(async connection => {
      const { team } = await access(connection, actor, teamId, { manager: true });
      if ((Number(team.library_revision) || 0) !== input.revision) fail(409, 'TEAM_LIBRARY_CHANGED', 'Another team admin changed the library. Refresh before saving your changes.');
      const classroom = team.training_library?.classroom;
      const saved = await connection.query('/* teams:replace-library */ UPDATE public.academy_teams SET training_library=$2::jsonb,library_revision=library_revision+1,updated_at=clock_timestamp() WHERE id=$1 RETURNING library_revision', [team.id, classroom ? JSON.stringify({ library: selected, operations, classroom }) : serialized]);
      return { library: clone(selected), revision: Number(saved.rows[0].library_revision) };
    });
  }
  async function update(verifiedUser, teamId, input) {
    const actor = user(verifiedUser); object(input);
    return transaction(async connection => {
      const context = await access(connection, actor, teamId, { owner: true });
      const name = text(input.name, 'Team name', 120, context.team.name, true), playbook = text(input.playbook, 'Shared team playbook', 4000, context.team.playbook);
      const result = await connection.query('/* teams:update */ UPDATE public.academy_teams SET name=$2,playbook=$3,updated_at=clock_timestamp() WHERE id=$1 RETURNING *', [context.team.id, name, playbook]);
      return detailIn(connection, actor, { ...context, team: result.rows[0] });
    });
  }
  async function invite(verifiedUser, teamId) {
    const actor = user(verifiedUser);
    return transaction(async connection => {
      const { team } = await access(connection, actor, teamId, { manager: true });
      await connection.query(`/* teams:expire-invites */ DELETE FROM public.academy_team_invites WHERE team_id=$1 AND expires_at<=clock_timestamp()`, [team.id]);
      const open = await connection.query('/* teams:invite-count */ SELECT count(*)::int AS count FROM public.academy_team_invites WHERE team_id=$1 AND used_at IS NULL AND expires_at>clock_timestamp()', [team.id]);
      if (open.rows[0].count >= 25) fail(409, 'TEAM_INVITE_LIMIT', 'Use or wait for existing team invitations to expire before creating more.');
      const token = randomBytes(32).toString('base64url'), hash = createHash('sha256').update(token).digest('hex');
      const result = await connection.query(`/* teams:invite */ INSERT INTO public.academy_team_invites(id,team_id,token_hash,created_by,expires_at)
        VALUES($1,$2,$3,$4,clock_timestamp()+INTERVAL '7 days') RETURNING expires_at`, [randomUUID(), team.id, hash, actor.id]);
      return { teamId: team.id, token, expiresAt: iso(result.rows[0].expires_at) };
    });
  }
  async function join(verifiedUser, input) {
    const actor = user(verifiedUser); object(input);
    const token = input.token;
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token) || Buffer.from(token, 'base64url').toString('base64url') !== token) fail(400, 'TEAM_INVALID_INVITE', 'Use a valid team invitation.');
    const hash = createHash('sha256').update(token).digest('hex');
    return transaction(async connection => {
      // Discover without a row lock, then use the same team-first lock order as
      // approvals/removals/assignments. The token is rechecked under that lock.
      const discovered = await connection.query('/* teams:invite-discover */ SELECT team_id FROM public.academy_team_invites WHERE token_hash=$1', [hash]);
      if (!discovered.rows[0]) fail(404, 'TEAM_INVITE_NOT_FOUND', 'This invitation is unavailable or expired.');
      const found = await connection.query('/* teams:team */ SELECT * FROM public.academy_teams WHERE id=$1 FOR UPDATE', [discovered.rows[0].team_id]);
      const team = found.rows[0]; if (!team) fail(404, 'TEAM_INVITE_NOT_FOUND', 'This invitation is unavailable or expired.');
      const invitation = await connection.query(`/* teams:invite-lock */ SELECT * FROM public.academy_team_invites
        WHERE token_hash=$1 AND team_id=$2 AND used_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE`, [hash, team.id]);
      if (!invitation.rows[0]) fail(404, 'TEAM_INVITE_NOT_FOUND', 'This invitation is unavailable or expired.');
      const existing = await connection.query('/* teams:actor */ SELECT * FROM public.academy_team_members WHERE team_id=$1 AND user_id=$2 FOR UPDATE', [team.id, actor.id]);
      if (team.owner_id === actor.id || ['active', 'pending'].includes(existing.rows[0]?.status)) fail(409, 'TEAM_ALREADY_MEMBER', 'Your account already has a membership request or access to this team.');
      const pending = await connection.query(`/* teams:pending-count */ SELECT count(*)::int AS count FROM public.academy_team_members WHERE team_id=$1 AND status='pending'`, [team.id]);
      if (pending.rows[0].count >= (classroomOf(team) ? CLASS_LIMITS.pending : 25)) fail(409, 'TEAM_PENDING_LIMIT', 'The owner needs to review existing requests before accepting more.');
      await connection.query(`/* teams:join */ INSERT INTO public.academy_team_members(team_id,user_id,role,status) VALUES($1,$2,'learner','pending')
        ON CONFLICT(team_id,user_id) DO UPDATE SET role='learner',status='pending',joined_at=clock_timestamp(),approved_at=NULL`, [team.id, actor.id]);
      await connection.query('/* teams:consume-invite */ UPDATE public.academy_team_invites SET used_at=clock_timestamp(),used_by=$2 WHERE id=$1', [invitation.rows[0].id, actor.id]);
      return detailIn(connection, actor, { team, role: 'learner', status: 'pending' });
    });
  }
  /** Creates or replaces a class's join code. Only its hash is stored; the code is shown once to the instructor. */
  async function classCode(verifiedUser, teamId) {
    const actor = user(verifiedUser);
    return transaction(async connection => {
      const { team } = await access(connection, actor, teamId, { manager: true });
      const classroom = classroomOf(team);
      if (!classroom) fail(400, 'TEAM_NOT_A_CLASS', 'Class codes are for classes. Use an invitation link for a company team.');
      const code = newClassCode(), expiresAt = new Date(Date.now() + CODE_DAYS * 86400000).toISOString();
      const stored = isPlain(team.training_library) ? team.training_library : {};
      const settings = { ...stored, classroom: { ...stored.classroom, joinCodeHash: classCodeHash(code), joinCodeExpiresAt: expiresAt } };
      await connection.query('/* teams:replace-library */ UPDATE public.academy_teams SET training_library=$2::jsonb,library_revision=library_revision+1,updated_at=clock_timestamp() WHERE id=$1 RETURNING library_revision', [team.id, JSON.stringify(settings)]);
      return { teamId: team.id, code, expiresAt };
    });
  }
  /** Joins a class by code. A verified account joins straight away; an unverified one waits for the instructor's approval. */
  async function joinClass(verifiedUser, input) {
    const actor = user(verifiedUser); object(input);
    const hash = classCodeHash(input.code), verified = verifiedUser.emailVerified === true;
    return transaction(async connection => {
      const discovered = await connection.query("/* teams:class-code-discover */ SELECT id FROM public.academy_teams WHERE training_library->'classroom'->>'joinCodeHash'=$1 LIMIT 1", [hash]);
      if (!discovered.rows[0]) fail(404, 'TEAM_CLASS_CODE_NOT_FOUND', 'This class code is not valid. Check it with your instructor.');
      const found = await connection.query('/* teams:team */ SELECT * FROM public.academy_teams WHERE id=$1 FOR UPDATE', [discovered.rows[0].id]);
      const team = found.rows[0], classroom = classroomOf(team);
      if (!classroom || classroom.joinCodeHash !== hash || !classroom.joinCodeExpiresAt || Date.parse(classroom.joinCodeExpiresAt) <= Date.now()) fail(404, 'TEAM_CLASS_CODE_NOT_FOUND', 'This class code is not valid or has expired. Ask your instructor for the current code.');
      const existing = await connection.query('/* teams:actor */ SELECT * FROM public.academy_team_members WHERE team_id=$1 AND user_id=$2 FOR UPDATE', [team.id, actor.id]);
      if (team.owner_id === actor.id || ['active', 'pending'].includes(existing.rows[0]?.status)) fail(409, 'TEAM_ALREADY_MEMBER', 'You have already joined or asked to join this class.');
      const counted = verified ? await connection.query('/* teams:active-count */ SELECT count(*)::int AS count FROM public.academy_team_members WHERE team_id=$1 AND status=\'active\'', [team.id])
        : await connection.query("/* teams:pending-count */ SELECT count(*)::int AS count FROM public.academy_team_members WHERE team_id=$1 AND status='pending'", [team.id]);
      if (counted.rows[0].count >= (verified ? CLASS_LIMITS.members : CLASS_LIMITS.pending)) fail(409, verified ? 'TEAM_MEMBER_LIMIT' : 'TEAM_PENDING_LIMIT', verified ? 'This class is full. Ask your instructor.' : 'Your instructor needs to review existing requests first.');
      await connection.query(`/* teams:join */ INSERT INTO public.academy_team_members(team_id,user_id,role,status) VALUES($1,$2,'learner','pending')
        ON CONFLICT(team_id,user_id) DO UPDATE SET role='learner',status='pending',joined_at=clock_timestamp(),approved_at=NULL`, [team.id, actor.id]);
      if (verified) await connection.query(`/* teams:change-member */ UPDATE public.academy_team_members SET role=$3,status=$4,
        approved_at=CASE WHEN $4='active' THEN COALESCE(approved_at,clock_timestamp()) ELSE approved_at END WHERE team_id=$1 AND user_id=$2`, [team.id, actor.id, 'learner', 'active']);
      return detailIn(connection, actor, { team, role: 'learner', status: verified ? 'active' : 'pending' });
    });
  }
  async function member(verifiedUser, teamId, memberId, input) {
    const actor = user(verifiedUser); id(memberId); object(input);
    return transaction(async connection => {
      const context = await access(connection, actor, teamId, { owner: true });
      if (memberId === context.team.owner_id) fail(403, 'TEAM_OWNER_PROTECTED', 'The team owner cannot be removed or reassigned here.');
      const found = await connection.query('/* teams:member */ SELECT * FROM public.academy_team_members WHERE team_id=$1 AND user_id=$2 FOR UPDATE', [context.team.id, memberId]);
      const target = found.rows[0]; if (!target) fail(404, 'TEAM_MEMBER_NOT_FOUND', 'This team member was not found.');
      const role = option(input.role, ['manager', 'learner'], target.role);
      const status = option(input.status, ['active', 'removed'], target.status);
      if (status === 'active' && target.status !== 'active') {
        const active = await connection.query('/* teams:active-count */ SELECT count(*)::int AS count FROM public.academy_team_members WHERE team_id=$1 AND status=\'active\'', [context.team.id]);
        if (active.rows[0].count >= memberLimit(context.team)) fail(409, 'TEAM_MEMBER_LIMIT', classroomOf(context.team) ? 'This class has reached 150 active members, including the instructor.' : 'This prototype supports up to 25 active team members including the owner.');
      }
      await connection.query(`/* teams:change-member */ UPDATE public.academy_team_members SET role=$3,status=$4,
        approved_at=CASE WHEN $4='active' THEN COALESCE(approved_at,clock_timestamp()) ELSE approved_at END WHERE team_id=$1 AND user_id=$2`, [context.team.id, memberId, role, status]);
      if (status === 'removed') await connection.query(`/* teams:revoke-member-submissions */ UPDATE public.academy_team_submissions SET payload='{}'::jsonb,revoked_at=COALESCE(revoked_at,clock_timestamp()),updated_at=clock_timestamp() WHERE team_id=$1 AND user_id=$2`, [context.team.id, memberId]);
      return detailIn(connection, actor, context);
    });
  }
  async function saveAssignment(verifiedUser, teamId, input) {
    const actor = user(verifiedUser); object(input);
    return transaction(async connection => {
      const { team } = await access(connection, actor, teamId, { manager: true });
      const previous = input.id === undefined ? null : await assignment(connection, team.id, input.id);
      if (previous?.archived) fail(409, 'TEAM_ASSIGNMENT_ARCHIVED', 'Archived assignments cannot be edited.');
      const selected = snapshot(input, previous?.snapshot);
      const assigneeId = input.assigneeId === undefined ? previous?.assignee_id || null : input.assigneeId === null ? null : id(input.assigneeId);
      if (assigneeId) {
        const found = await connection.query('/* teams:assignee */ SELECT user_id FROM public.academy_team_members WHERE team_id=$1 AND user_id=$2 AND status=\'active\' FOR UPDATE', [team.id, assigneeId]);
        if (!found.rows.length) fail(404, 'TEAM_MEMBER_NOT_FOUND', 'Choose an active member of this team.');
      }
      let result;
      if (previous) {
        const changed = canonicalJSON(selected) !== canonicalJSON(previous.snapshot) || assigneeId !== previous.assignee_id;
        result = await connection.query('/* teams:update-assignment */ UPDATE public.academy_team_assignments SET snapshot=$3::jsonb,assignee_id=$4,version=version+$5,updated_at=clock_timestamp() WHERE team_id=$1 AND id=$2 RETURNING *', [team.id, previous.id, JSON.stringify(selected), assigneeId, changed ? 1 : 0]);
      } else {
        if (input.reuseExisting === true) {
          const reusable = await connection.query('/* teams:reusable-assignment */ SELECT * FROM public.academy_team_assignments WHERE team_id=$1 AND assignee_id IS NOT DISTINCT FROM $2::text AND archived=false AND snapshot=$3::jsonb ORDER BY created_at,id LIMIT 1', [team.id, assigneeId, JSON.stringify(selected)]);
          if (reusable.rows[0]) return { assignment: assignmentView(reusable.rows[0]) };
        }
        const count = await connection.query('/* teams:assignment-count */ SELECT count(*)::int AS count FROM public.academy_team_assignments WHERE team_id=$1 AND archived=false', [team.id]);
        if (count.rows[0].count >= LIMITS.assignments) fail(409, 'TEAM_ASSIGNMENT_LIMIT', 'Archive an old assignment before creating more than 50 active assignments.');
        result = await connection.query('/* teams:create-assignment */ INSERT INTO public.academy_team_assignments(id,team_id,assignee_id,created_by,snapshot) VALUES($1,$2,$3,$4,$5::jsonb) RETURNING *', [randomUUID(), team.id, assigneeId, actor.id, JSON.stringify(selected)]);
      }
      return { assignment: assignmentView(result.rows[0]) };
    });
  }
  async function archiveAssignment(verifiedUser, teamId, assignmentId) {
    const actor = user(verifiedUser);
    return transaction(async connection => {
      const { team } = await access(connection, actor, teamId, { manager: true });
      await assignment(connection, team.id, assignmentId);
      await connection.query('/* teams:archive-assignment */ UPDATE public.academy_team_assignments SET archived=true,version=version+1,updated_at=clock_timestamp() WHERE team_id=$1 AND id=$2 AND archived=false', [team.id, assignmentId]);
      return { archived: true, id: assignmentId };
    });
  }
  async function assignmentForPractice(verifiedUser, teamId, assignmentId) {
    const actor = user(verifiedUser);
    return transaction(async connection => {
      const { team } = await access(connection, actor, teamId);
      const row = await assignment(connection, team.id, assignmentId); assignedTo(row, actor);
      if (row.archived) fail(409, 'TEAM_ASSIGNMENT_ARCHIVED', 'This assignment is archived. Choose an active assignment.');
      return { teamId: team.id, assignmentId: row.id, assignmentVersion: Number(row.version), teamPlaybook: text(team.playbook, 'Shared team playbook', 4000), assignment: assignmentView(row), practice: {
        scenarioTitle: row.snapshot.title, context: clone(row.snapshot.context), buyerSettings: clone(row.snapshot.buyerSettings), focusSkill: row.snapshot.focusSkill, callType: row.snapshot.callType, market: row.snapshot.market, ...(row.snapshot.exercise ? { exercise: row.snapshot.exercise, objectionText: row.snapshot.objectionText } : {}), ...(row.snapshot.buyerProfile ? { buyerProfile: clone(row.snapshot.buyerProfile) } : {}), ...(row.snapshot.responseApproach ? { responseApproach: clone(row.snapshot.responseApproach) } : {}),
        teamAssignment: { teamId: team.id, assignmentId: row.id, version: Number(row.version) }, teamAssignmentSnapshot: clone(row.snapshot),
      } };
    });
  }
  function sharedPayload(session, row, shareTranscript) {
    if (!session || session.mode !== 'live' || session.status !== 'complete' || !session.assessment || session.assessment.illustrative === true || session.assessment.transcriptionConcern !== false || session.liveCall?.active === true) fail(400, 'TEAM_COMPLETED_PRACTICE_REQUIRED', 'Share a completed, assessed real practice with a reliable transcript.');
    const link = session.teamAssignment;
    if (!link || link.teamId !== row.team_id || link.assignmentId !== row.id || link.version !== Number(row.version) || canonicalJSON(session.teamAssignmentSnapshot) !== canonicalJSON(row.snapshot)) fail(409, 'TEAM_ASSIGNMENT_CHANGED', 'This practice belongs to a different assignment version. Start a fresh assigned practice.');
    const adaptation = session.teamAdaptation;
    if (adaptation !== undefined && (!adaptation || typeof adaptation !== 'object' || Array.isArray(adaptation) || Object.keys(adaptation).sort().join(',') !== 'baseFocusSkill,focusSkill' || adaptation.baseFocusSkill !== row.snapshot.focusSkill || adaptation.focusSkill !== session.focusSkill || !SKILLS.includes(adaptation.focusSkill) || (row.snapshot.exercise === 'objection' && adaptation.focusSkill !== 'objections'))) fail(409, 'TEAM_ASSIGNMENT_CHANGED', 'This practice adaptation does not match its approved team scenario.');
    const actual = snapshot({ title: row.snapshot.title, focusSkill: adaptation ? adaptation.baseFocusSkill : session.focusSkill, market: session.market || row.snapshot.market, callType: session.callType, context: session.context, buyerSettings: session.buyerSettings, ...(session.exercise === 'objection' ? { exercise: session.exercise, objectionText: session.objectionText } : {}), ...(row.snapshot.buyerProfile ? { buyerProfile: row.snapshot.buyerProfile } : {}), ...(session.responseApproach !== undefined ? { responseApproach: session.responseApproach } : {}) });
    if (canonicalJSON(actual) !== canonicalJSON(row.snapshot)) fail(409, 'TEAM_ASSIGNMENT_CHANGED', 'The saved call does not match this assignment’s context and buyer settings.');
    if (!Array.isArray(session.transcript) || session.transcript.length > 200 || session.transcript.some(turn => !turn || !['learner', 'buyer'].includes(turn.role) || typeof turn.id !== 'string' || !ID.test(turn.id) || typeof turn.text !== 'string' || !turn.text.trim() || turn.text.length > 12000) || session.transcript.reduce((sum, turn) => sum + turn.text.length, 0) > 60000 || session.transcript.filter(turn => turn.role === 'learner').length < 2) fail(400, 'TEAM_INVALID_ASSESSMENT', 'Share an assessed practice with a bounded, complete saved transcript.');
    const checked = validateAssessment(session.assessment, { transcript: session.transcript });
    if (!checked.valid || checked.assessment?.transcriptionConcern || checked.assessment?.illustrative) fail(400, 'TEAM_INVALID_ASSESSMENT', 'The saved coaching does not match the evidence in this private call.');
    const assessment = checked.assessment;
    const rawSkills = assessment.skills;
    if (!Array.isArray(rawSkills) || rawSkills.length !== SKILLS.length || new Set(rawSkills.map(skill => skill?.skillId)).size !== SKILLS.length || rawSkills.some(skill => !SKILLS.includes(skill?.skillId) || !STATUSES.includes(skill?.status))) fail(400, 'TEAM_INVALID_ASSESSMENT', 'This call does not have a valid saved skill assessment.');
    const payload = { completion: 'Assessed assigned practice completed.', skills: rawSkills.map(skill => ({ skillId: skill.skillId, status: skill.status })), sharedTranscript: shareTranscript };
    if (!shareTranscript) return payload;
    let remaining = 60000, truncated = session.transcript.length > 60;
    payload.transcript = session.transcript.slice(0, 60).flatMap(turn => {
      if (!turn || !['learner', 'buyer'].includes(turn.role) || typeof turn.text !== 'string' || !ID.test(turn.id || '')) return [];
      const selected = turn.text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').slice(0, Math.min(4000, remaining));
      if (selected.length !== turn.text.length) truncated = true;
      remaining -= selected.length;
      return selected ? [{ id: turn.id, role: turn.role, text: selected }] : [];
    });
    const bounded = (value, max) => typeof value === 'string' ? value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').slice(0, max) : '';
    payload.transcriptTruncated = truncated;
    payload.assessment = { summary: bounded(assessment.summary, 1500), nextAction: bounded(assessment.nextAction, 1000), prioritySkillId: SKILLS.includes(assessment.prioritySkillId) ? assessment.prioritySkillId : null,
      skills: rawSkills.map(skill => ({ skillId: skill.skillId, status: skill.status, rationale: bounded(skill.rationale, 1500), evidence: (Array.isArray(skill.evidence) ? skill.evidence : []).slice(0, 3).filter(item => typeof item?.quote === 'string' && item.quote.length <= 500 && payload.transcript.some(turn => turn.id === item.turnId && turn.role === 'learner' && turn.text.includes(item.quote))).map(item => ({ turnId: item.turnId, quote: item.quote })) })) };
    return payload;
  }
  async function submit(verifiedUser, teamId, assignmentId, input) {
    const actor = user(verifiedUser); object(input);
    if (typeof input.shareTranscript !== 'boolean') fail(400, 'TEAM_SHARING_CHOICE_REQUIRED', 'Choose explicitly whether this submission includes its transcript.');
    const session = input.session; id(session?.id);
    return transaction(async connection => {
      const { team } = await access(connection, actor, teamId);
      const row = await assignment(connection, team.id, assignmentId); assignedTo(row, actor);
      if (row.archived) fail(409, 'TEAM_ASSIGNMENT_ARCHIVED', 'This assignment is archived.');
      const payload = sharedPayload(session, row, input.shareTranscript);
      const existing = await connection.query('/* teams:existing-submission */ SELECT * FROM public.academy_team_submissions WHERE team_id=$1 AND assignment_id=$2 AND user_id=$3 AND session_id=$4 FOR UPDATE', [team.id, row.id, actor.id, session.id]);
      if (existing.rows[0]?.revoked_at) fail(409, 'TEAM_SUBMISSION_WITHDRAWN', 'This shared practice was withdrawn. Use a fresh assigned call to share again.');
      if (existing.rows[0]) {
        if (existing.rows[0].share_transcript !== input.shareTranscript) fail(409, 'TEAM_SHARING_CHOICE_CHANGED', 'Withdraw the existing submission before changing its sharing choice.');
        return { submission: submissionView(existing.rows[0]) };
      }
      const result = await connection.query(`/* teams:submit */ INSERT INTO public.academy_team_submissions(id,team_id,assignment_id,user_id,session_id,assignment_version,share_transcript,payload)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb) RETURNING *`, [randomUUID(), team.id, row.id, actor.id, session.id, Number(row.version), input.shareTranscript, JSON.stringify(payload)]);
      return { submission: submissionView(result.rows[0]) };
    });
  }
  async function revokeSubmission(verifiedUser, teamId, submissionId) {
    const actor = user(verifiedUser);
    return transaction(async connection => {
      const { team, role } = await access(connection, actor, teamId);
      const found = await connection.query('/* teams:submission */ SELECT * FROM public.academy_team_submissions WHERE team_id=$1 AND id=$2 FOR UPDATE', [team.id, id(submissionId)]);
      const selected = found.rows[0]; if (!selected || (selected.user_id !== actor.id && role !== 'owner')) fail(404, 'TEAM_SUBMISSION_NOT_FOUND', 'This shared submission was not found.');
      await connection.query(`/* teams:revoke-submission */ UPDATE public.academy_team_submissions SET payload='{}'::jsonb,revoked_at=COALESCE(revoked_at,clock_timestamp()),updated_at=clock_timestamp() WHERE team_id=$1 AND id=$2`, [team.id, selected.id]);
      return { revoked: true, id: selected.id };
    });
  }
  function close() {
    if (!closing) { closed = true; closing = (async () => { if (initialized) await initialized.catch(() => {}); if (!externalPool && pool) await pool.end(); })(); }
    return closing;
  }
  return { initialize, list, create, detail, library, replaceLibrary, update, invite, join, classCode, joinClass, member, saveAssignment, archiveAssignment, assignmentForPractice, submit, revokeSubmission, close };
}
