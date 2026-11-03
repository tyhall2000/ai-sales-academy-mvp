import { AcademyTeamsError } from './cloud-teams.mjs';

export class TeamsApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export const isTeamsError = error => error instanceof TeamsApiError || error instanceof AcademyTeamsError;
const fail = (status, code, message) => { throw new TeamsApiError(status, code, message); };
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);

/** The verified identity and private saved call come from the server, never a
 * browser-supplied user, transcript, assessment, role or workspace identifier. */
export function createTeamsApi({ getTeams, account, getState, setState, persist, createSession, publicSession, nextExercise, academySnapshot, locked, isPracticeActive = () => false }) {
  const actor = account ? { id: account.id, name: account.name, email: account.email, emailVerified: account.emailVerified === true } : null;
  async function service() {
    if (!actor || typeof getTeams !== 'function') fail(409, 'TEAM_LOGIN_REQUIRED', 'Shared teams are available in your signed-in online Academy profile. Open the hosted Academy and sign in to create or join a team.');
    return getTeams();
  }
  async function practice(teams, teamId, assignmentId, body) {
    if (!validId(body.requestId)) fail(400, 'TEAM_REQUEST_ID_REQUIRED', 'Refresh the page and try this action again.');
    // Every attempt is authorized before joining any identical in-flight work.
    const allowed = await teams.assignmentForPractice(actor, teamId, assignmentId);
    const signature = JSON.stringify({ action: 'team-practice', teamId, assignmentId, version: allowed.assignmentVersion });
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
      const session = createSession({ ...allowed.practice, mode: 'live', stage: 'practice', adaptiveDifficulty: false });
      session.teamAssignment = structuredClone(allowed.practice.teamAssignment);
      session.teamAssignmentSnapshot = structuredClone(allowed.practice.teamAssignmentSnapshot);
      session.workspaceGuidance = { playbook: typeof allowed.teamPlaybook === 'string' ? allowed.teamPlaybook.slice(0, 4000) : '', rubricGuidance: '' };
      session.creationRequestId = `team:${body.requestId}`;
      const state = getState();
      setState({ ...state, sessions: [...state.sessions, session], academyOperations: [...(state.academyOperations ?? []), { id: body.requestId, signature, resultId: session.id }].slice(-400) });
      await persist();
      return { status: 201, body: envelope(session) };
    });
  }
  async function authorizeSession(session) {
    if (!session.teamAssignment) return;
    const teams = await service();
    const { teamId, assignmentId, version } = session.teamAssignment;
    const allowed = await teams.assignmentForPractice(actor, teamId, assignmentId);
    if (allowed.assignmentVersion !== version) fail(409, 'TEAM_ASSIGNMENT_CHANGED', 'This team exercise changed. Start its current version from Teams. Your earlier transcript remains in your private history.');
  }
  async function handle({ pathname, method, body = {} }) {
    const teams = await service();
    if (method !== 'GET' && isPracticeActive()) fail(409, 'LIVE_CALL_ACTIVE', 'Hang up the current call before changing your team workspace.');
    if (pathname === '/api/teams' && method === 'GET') return { status: 200, body: await teams.list(actor) };
    if (pathname === '/api/teams' && method === 'POST') return { status: 201, body: await teams.create(actor, { name: body.name }) };
    if (pathname === '/api/teams/join' && method === 'POST') return { status: 200, body: await teams.join(actor, { token: body.token }) };
    const route = /^\/api\/teams\/([a-zA-Z0-9_-]+)(?:\/(invites|members|assignments|submissions)(?:\/([a-zA-Z0-9_-]+))?(?:\/(practice|submissions))?)?$/.exec(pathname);
    if (!route) fail(404, 'TEAM_NOT_FOUND', 'This team action could not be found.');
    const [, teamId, area, itemId, action] = route;
    if (!area && method === 'GET') return { status: 200, body: await teams.detail(actor, teamId) };
    if (!area && method === 'PUT') return { status: 200, body: await teams.update(actor, teamId, { name: body.name, playbook: body.playbook }) };
    if (area === 'invites' && !itemId && !action && method === 'POST') return { status: 201, body: await teams.invite(actor, teamId) };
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
  return { handle, authorizeSession };
}
