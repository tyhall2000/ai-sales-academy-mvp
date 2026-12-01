import { AcademyTeamsError } from './cloud-teams.mjs';
import { createAcademyApi } from './academy-api.mjs';
import { scenarioForPractice, objectionForPractice } from './academy-library.mjs';
import { teamAnalytics } from './team-analytics.mjs';

export class TeamsApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export const isTeamsError = error => error instanceof TeamsApiError || error instanceof AcademyTeamsError;
const fail = (status, code, message) => { throw new TeamsApiError(status, code, message); };
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const TEAM_SKILLS = new Set(['opening', 'discovery', 'objections', 'next_step']);

/** The verified identity and private saved call come from the server, never a
 * browser-supplied user, transcript, assessment, role or workspace identifier. */
export function createTeamsApi({ getTeams, account, getState, setState, persist, createSession, publicSession, nextExercise, academySnapshot, providerCall, locked, isPracticeActive = () => false }) {
  const actor = account ? { id: account.id, name: account.name, email: account.email, emailVerified: account.emailVerified === true } : null;
  async function service() {
    if (!actor || typeof getTeams !== 'function') fail(409, 'TEAM_LOGIN_REQUIRED', 'Shared teams are available in your signed-in online Academy profile. Open the hosted Academy and sign in to create or join a team.');
    return getTeams();
  }
  async function capabilities() {
    if (!actor) return { mode: 'solo', role: 'owner', canAuthor: true, teams: [], billingEnabled: false };
    const teams = await service();
    const result = await teams.list(actor);
    const available = (result.teams || []).map(team => ({ id: team.id, name: team.name, role: team.role, status: team.status, kind: team.kind === 'class' ? 'class' : 'team', ...(team.kind === 'class' ? { term: team.term || '' } : {}) }));
    const active = available.filter(team => team.status === 'active');
    const author = active.find(team => team.role === 'owner') || active.find(team => team.role === 'manager');
    // A student in a class still owns their personal practice. Only company-team membership makes someone a learner-only member.
    const learnerOnly = !author && active.some(team => team.kind !== 'class');
    const classMember = active.some(team => team.kind === 'class');
    return { mode: author ? 'team_admin' : learnerOnly ? 'team_learner' : 'solo', role: author?.role || (learnerOnly ? 'learner' : 'owner'), canAuthor: Boolean(author) || !learnerOnly, classMember, teams: available, billingEnabled: false };
  }
  async function authorizeAuthoring() {
    const access = await capabilities();
    if (!access.canAuthor) fail(403, 'WORKSPACE_AUTHOR_REQUIRED', 'Your team administrator manages offers, buyers, and scenarios. Choose an assigned scenario to practice.');
    return access;
  }
  async function practice(teams, teamId, assignmentId, body) {
    if (!validId(body.requestId)) fail(400, 'TEAM_REQUEST_ID_REQUIRED', 'Refresh the page and try this action again.');
    if (body.adaptiveFocus !== undefined && typeof body.adaptiveFocus !== 'boolean') fail(400, 'TEAM_INVALID_INPUT', 'Choose standard or adaptive practice.');
    // Every attempt is authorized before joining any identical in-flight work.
    const allowed = await teams.assignmentForPractice(actor, teamId, assignmentId);
    const base = { action: 'team-practice', teamId, assignmentId, version: allowed.assignmentVersion };
    let focusSkill = allowed.practice.focusSkill;
    if (body.adaptiveFocus === true) {
      const next = nextExercise(), recommended = academySnapshot()?.dashboard?.recommendations?.focusSkill || next?.focusSkillId || next?.focusSkill;
      if (allowed.practice.exercise !== 'objection' && TEAM_SKILLS.has(recommended)) focusSkill = recommended;
      const prior = (getState().academyOperations ?? []).find(item => item.id === body.requestId);
      if (prior) {
        try {
          const original = JSON.parse(prior.signature);
          if (original.action === base.action && original.teamId === teamId && original.assignmentId === assignmentId && original.version === allowed.assignmentVersion && original.adaptiveFocus === true && TEAM_SKILLS.has(original.focusSkill)) focusSkill = original.focusSkill;
        } catch { /* An unrelated receipt is rejected by the signature check. */ }
      }
    }
    const signature = JSON.stringify({ ...base, ...(body.adaptiveFocus === true ? { adaptiveFocus: true, focusSkill } : {}) });
    return locked('teams-practice', `${body.requestId}:${signature}`, async () => {
      const previous = (getState().academyOperations ?? []).find(item => item.id === body.requestId);
      if (previous && previous.signature !== signature) fail(409, 'TEAM_REQUEST_REUSED', 'That request belongs to a different practice. Start a new practice.');
      const envelope = session => ({ session: publicSession(session), profile: getState().profile, nextExercise: nextExercise(session), academy: academySnapshot() });
      if (previous) {
        const session = getState().sessions.find(item => item.id === previous.resultId);
        if (!session) fail(409, 'TEAM_REQUEST_EXPIRED', 'That practice was removed. Start a new practice.');
        return { status: 200, body: envelope(session) };
      }
      if (getState().sessions.length >= 200) fail(409, 'HISTORY_LIMIT', 'This prototype holds 200 practices. Clear practice history in Settings before adding more.');
      // The assignment was just authorized, so a class's interview or presentation work needs no separate student access.
      const session = createSession({ ...allowed.practice, focusSkill, mode: 'live', stage: 'practice', adaptiveDifficulty: false }, { teamAuthorized: true });
      session.teamAssignment = structuredClone(allowed.practice.teamAssignment);
      session.teamAssignmentSnapshot = structuredClone(allowed.practice.teamAssignmentSnapshot);
      if (allowed.practice.responseApproach) session.responseApproach = structuredClone(allowed.practice.responseApproach);
      if (body.adaptiveFocus === true) session.teamAdaptation = { baseFocusSkill: allowed.practice.focusSkill, focusSkill: session.focusSkill };
      // The instructor's guidelines or rubric reach the buyer and the feedback as reference data; the fixed four-skill rubric still decides the levels.
      session.workspaceGuidance = { playbook: typeof allowed.teamPlaybook === 'string' ? allowed.teamPlaybook.slice(0, 4000) : '', rubricGuidance: typeof allowed.assignment?.classwork?.guidelines === 'string' ? allowed.assignment.classwork.guidelines.slice(0, 3000) : '' };
      session.creationRequestId = `team:${body.requestId}`;
      const state = getState();
      setState({ ...state, sessions: [...state.sessions, session], academyOperations: [...(state.academyOperations ?? []), { id: body.requestId, signature, resultId: session.id }].slice(-400) });
      await persist();
      return { status: 201, body: envelope(session) };
    });
  }
  async function authorizeSession(session) {
    if (!session.teamAssignment) return authorizeAuthoring();
    const teams = await service();
    const { teamId, assignmentId, version } = session.teamAssignment;
    const allowed = await teams.assignmentForPractice(actor, teamId, assignmentId);
    if (allowed.assignmentVersion !== version) fail(409, 'TEAM_ASSIGNMENT_CHANGED', 'This team exercise changed. Start its current version from Teams. Your earlier transcript remains in your private history.');
  }
  async function authorizeLibrary(teamId) {
    const teams = await service();
    await teams.library(actor, teamId);
  }
  async function practiceSession(session, body) {
    if (!session?.teamAssignment) fail(400, 'TEAM_ASSIGNMENT_REQUIRED', 'Choose a saved team scenario.');
    const teams = await service();
    return practice(teams, session.teamAssignment.teamId, session.teamAssignment.assignmentId, { ...body, ...(session.teamAdaptation ? { adaptiveFocus: true } : {}) });
  }
  async function libraryAction(teams, teamId, suffix, method, body) {
    suffix = suffix.replace(/^\/callSources(?=\/|$)/, '/calls');
    const saved = await teams.library(actor, teamId);
    if (!suffix && method === 'GET') return { status: 200, body: { library: saved.library, revision: saved.revision } };
    // Owners and managers (the only roles that reach the team library) decide whether its content may be turned into prompts for outside AI assistants.
    if (suffix === '/policy' && method === 'PUT') {
      if (!body || typeof body !== 'object' || typeof body.externalPrompts !== 'boolean') fail(400, 'TEAM_INVALID_INPUT', 'Choose whether prompts for outside AI assistants are allowed.');
      const result = await teams.replaceLibrary(actor, teamId, { library: { ...saved.library, policy: { externalPrompts: body.externalPrompts } }, operations: saved.operations, revision: saved.revision });
      return { status: 200, body: { library: result.library, revision: result.revision } };
    }
    if (/^\/objections\/[A-Za-z0-9_-]+\/prompt$/.test(suffix) && saved.library.policy?.externalPrompts === false) fail(403, 'TEAM_EXTERNAL_PROMPTS_OFF', 'Your team has turned off prompts for outside AI assistants for company library content.');
    if (!/^\/(offers|companies|buyers|calls|objections|folders|scenarios|references)(?:\/|$)/.test(suffix)) fail(404, 'TEAM_NOT_FOUND', 'Choose a supported shared library action.');
    const assign = /^\/(scenarios|objections)\/([A-Za-z0-9_-]+)\/assign$/.exec(suffix);
    if (assign && method === 'POST') {
      const scenario = assign[1] === 'objections' ? objectionForPractice({ academyLibrary: saved.library }, assign[2], { responseIndex: body.responseIndex, market: body.market }) : scenarioForPractice({ academyLibrary: saved.library }, assign[2]);
      const source = saved.library[assign[1]].find(item => item.id === assign[2]);
      const approach = assign[1] === 'objections' && Number.isInteger(body.responseIndex) ? source.responses[body.responseIndex] : null;
      const title = approach ? `${source.title.slice(0, 36)} · ${approach.label}`.slice(0, 120) : source.title;
      const result = await teams.saveAssignment(actor, teamId, { ...scenario, title, ...(approach ? { responseApproach: { label: approach.label, text: approach.text } } : {}), focusSkill: scenario.focusSkill || 'opening', scenarioContext: scenario.context, assigneeId: body.assigneeId ?? null, reuseExisting: true });
      return { status: 201, body: result };
    }
    // A shared AI draft is prepared outside the database transaction. Commit
    // rechecks the admin role and revision so removal or concurrent changes
    // cannot publish a stale draft over another administrator's work.
    let scoped = { academyLibrary: saved.library, academyOperations: saved.operations, sessions: [] }, revision = saved.revision;
    const adapter = createAcademyApi({
      getState: () => scoped, setState: state => { scoped = state; },
      persist: async () => { const result = await teams.replaceLibrary(actor, teamId, { library: scoped.academyLibrary, operations: scoped.academyOperations, revision }); revision = result.revision; },
      providerCall: (options, task) => providerCall(options, task, teamId),
      createSession: () => fail(403, 'TEAM_PUBLISH_REQUIRED', 'Publish this saved scenario to the team before starting a practice.'), publicSession, nextExercise,
      locked: (name, key, operation) => locked(`team-library:${teamId}:${name}`, key, operation),
      authorizeAuthoring: async () => { await teams.library(actor, teamId); }, isPracticeActive, libraryScope: 'team',
    });
    const response = await adapter.handle({ pathname: `/api/academy${suffix}`, method, body });
    const current = await teams.library(actor, teamId);
    return { status: response.status, body: { library: current.library, revision: current.revision, ...(response.body.result === undefined ? {} : { result: response.body.result }) } };
  }
  async function handle({ pathname, method, body = {} }) {
    const teams = await service();
    if (method !== 'GET' && isPracticeActive()) fail(409, 'LIVE_CALL_ACTIVE', 'Hang up the current call before changing your team workspace.');
    if (pathname === '/api/teams' && method === 'GET') return { status: 200, body: await teams.list(actor) };
    if (pathname === '/api/teams' && method === 'POST') { await authorizeAuthoring(); return { status: 201, body: await teams.create(actor, { name: body.name, ...(body.kind === 'class' ? { kind: 'class', term: body.term, section: body.section } : {}) }) }; }
    if (pathname === '/api/teams/join' && method === 'POST') return { status: 200, body: typeof body.code === 'string' ? await teams.joinClass(actor, { code: body.code }) : await teams.join(actor, { token: body.token }) };
    const libraryRoute = /^\/api\/teams\/([a-zA-Z0-9_-]+)\/library(\/.*)?$/.exec(pathname);
    if (libraryRoute) return libraryAction(teams, libraryRoute[1], libraryRoute[2] || '', method, body);
    const route = /^\/api\/teams\/([a-zA-Z0-9_-]+)(?:\/(invites|members|assignments|submissions|analytics|class-code)(?:\/([a-zA-Z0-9_-]+))?(?:\/(practice|submissions))?)?$/.exec(pathname);
    if (!route) fail(404, 'TEAM_NOT_FOUND', 'This team action could not be found.');
    const [, teamId, area, itemId, action] = route;
    if (!area && method === 'GET') return { status: 200, body: await teams.detail(actor, teamId) };
    if (area === 'analytics' && !itemId && !action && method === 'GET') {
      // The roster and shared results come from the team service, which applies
      // the caller's current role. The role is re-read here on every request, so
      // a demoted or removed manager loses the report immediately.
      const detail = await teams.detail(actor, teamId);
      if (detail?.membership?.status !== 'active' || !['owner', 'manager'].includes(detail.membership.role)) fail(403, 'TEAM_ROLE_REQUIRED', 'Team analytics are available to team owners and managers.');
      return { status: 200, body: { analytics: teamAnalytics(detail) } };
    }
    if (!area && method === 'PUT') return { status: 200, body: await teams.update(actor, teamId, { name: body.name, playbook: body.playbook }) };
    if (area === 'invites' && !itemId && !action && method === 'POST') return { status: 201, body: await teams.invite(actor, teamId) };
    if (area === 'class-code' && !itemId && !action && method === 'POST') return { status: 201, body: await teams.classCode(actor, teamId) };
    if (area === 'members' && itemId && !action && method === 'PUT') return { status: 200, body: await teams.member(actor, teamId, itemId, { status: body.status, role: body.role }) };
    if (area === 'assignments' && !itemId && !action && method === 'POST') return { status: 201, body: await teams.saveAssignment(actor, teamId, body) };
    if (area === 'assignments' && itemId && !action && method === 'DELETE') return { status: 200, body: await teams.archiveAssignment(actor, teamId, itemId) };
    if (area === 'assignments' && itemId && action === 'practice' && method === 'POST') return practice(teams, teamId, itemId, body);
    if (area === 'assignments' && itemId && action === 'submissions' && method === 'POST') {
      if (!validId(body.sessionId) || typeof body.shareTranscript !== 'boolean') fail(400, 'TEAM_INVALID_INPUT', 'Choose one of your completed practices and whether to share its transcript.');
      const session = getState().sessions.find(item => item.id === body.sessionId);
      if (!session) fail(404, 'SESSION_NOT_FOUND', 'This saved call could not be found in your workspace.');
      return { status: 201, body: await teams.submit(actor, teamId, itemId, { session: structuredClone(session), shareTranscript: body.shareTranscript }) };
    }
    if (area === 'submissions' && itemId && !action && method === 'DELETE') return { status: 200, body: await teams.revokeSubmission(actor, teamId, itemId) };
    fail(404, 'TEAM_NOT_FOUND', 'This team action could not be found.');
  }
  return { handle, authorizeSession, authorizeAuthoring, authorizeLibrary, capabilities, practiceSession };
}
