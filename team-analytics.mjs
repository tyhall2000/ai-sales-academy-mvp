// Team analytics: counts built only from what a team owner or manager is
// already authorised to read (the roster, assignments, and results learners
// chose to share and have not withdrawn). No transcript, quote, rationale or
// email address is copied into the report, and personal practice that was
// never shared is not visible here at all.
const SKILLS = [['opening', 'Opening'], ['discovery', 'Discovery questions'], ['objections', 'Objection handling'], ['next_step', 'Clear next step']];
const STATUSES = ['demonstrated', 'developing', 'needs_practice', 'not_observed'];
const list = value => Array.isArray(value) ? value : [];
const time = value => { const parsed = Date.parse(value); return Number.isFinite(parsed) ? parsed : null; };
const later = (a, b) => (time(a) ?? -Infinity) >= (time(b) ?? -Infinity) ? a : b;

function weekStart(milliseconds) {
  const day = new Date(milliseconds); day.setUTCHours(0, 0, 0, 0);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.getTime();
}

export function teamAnalytics(detail, now = new Date().toISOString()) {
  const members = list(detail?.members).filter(member => member?.status === 'active');
  const memberIds = new Set(members.map(member => member.userId));
  const assignments = list(detail?.assignments);
  const assignmentIds = new Set(assignments.map(item => item.id));
  // Defensive filters: the service already excludes withdrawn results for
  // managers, but a report must never count one if that ever changed.
  const shared = list(detail?.submissions).filter(item => item && !item.revokedAt && memberIds.has(item.userId) && assignmentIds.has(item.assignmentId) && list(item.payload?.skills).length);

  const skills = SKILLS.map(([skillId, label]) => {
    const counts = Object.fromEntries(STATUSES.map(status => [status, 0]));
    for (const result of shared) { const status = list(result.payload.skills).find(skill => skill.skillId === skillId)?.status; if (STATUSES.includes(status)) counts[status]++; }
    const observed = counts.demonstrated + counts.developing + counts.needs_practice;
    return { skillId, label, demonstrated: counts.demonstrated, developing: counts.developing, needsPractice: counts.needs_practice, notObserved: counts.not_observed, observed, demonstratedPercent: observed ? Math.round(counts.demonstrated / observed * 100) : null };
  });

  const memberRows = members.map(member => {
    const own = shared.filter(result => result.userId === member.userId);
    const latest = own.reduce((best, result) => !best || later(result.createdAt, best.createdAt) === result.createdAt ? result : best, null);
    return {
      userId: member.userId, name: member.name || 'Team member', role: member.role, sharedResults: own.length,
      assignmentsShared: new Set(own.map(result => result.assignmentId)).size,
      lastSharedAt: latest?.createdAt ?? null,
      latestSkills: latest ? Object.fromEntries(list(latest.payload.skills).filter(skill => STATUSES.includes(skill.status)).map(skill => [skill.skillId, skill.status])) : null,
    };
  }).sort((a, b) => a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId));

  const assignmentRows = assignments.map(item => {
    const own = shared.filter(result => result.assignmentId === item.id);
    const assignee = item.assigneeId ? members.find(member => member.userId === item.assigneeId) : null;
    return {
      id: item.id, title: item.title, focusSkill: item.focusSkill ?? null, callType: item.callType ?? null, archived: item.archived === true,
      assignedTo: item.assigneeId ? assignee?.name || 'One member' : 'Everyone', eligibleMembers: item.assigneeId ? (assignee ? 1 : 0) : members.length,
      membersShared: new Set(own.map(result => result.userId)).size, sharedResults: own.length, dueAt: item.classwork?.dueAt ?? null,
      onTime: item.classwork?.dueAt ? new Set(own.filter(result => (time(result.createdAt) ?? Infinity) <= time(item.classwork.dueAt)).map(result => result.userId)).size : null,
      lastSharedAt: own.reduce((best, result) => best ? later(result.createdAt, best) : result.createdAt, null),
    };
  }).sort((a, b) => Number(a.archived) - Number(b.archived) || a.title.localeCompare(b.title));

  const current = weekStart(time(now) ?? Date.now()), week = 7 * 24 * 60 * 60 * 1000;
  const weekly = Array.from({ length: 8 }, (_, index) => {
    const start = current - (7 - index) * week;
    return { weekStart: new Date(start).toISOString().slice(0, 10), sharedResults: shared.filter(result => { const at = time(result.createdAt); return at !== null && at >= start && at < start + week; }).length };
  });

  const active = assignmentRows.filter(item => !item.archived);
  // Completion per learner and assignment: when each learner first shared a result, compared with the due date. It records practice done, never a grade.
  const completion = memberRows.filter(member => member.role === 'learner').map(member => ({ userId: member.userId, name: member.name, byAssignment: Object.fromEntries(assignments.filter(item => !item.archived && (!item.assigneeId || item.assigneeId === member.userId)).map(item => {
    const first = shared.filter(result => result.userId === member.userId && result.assignmentId === item.id).map(result => time(result.createdAt)).filter(at => at !== null).sort((a, b) => a - b)[0];
    const due = time(item.classwork?.dueAt);
    return [item.id, first === undefined ? (due !== null && due < (time(now) ?? Date.now()) ? 'missing' : 'not_yet') : due === null ? 'shared' : first <= due ? 'on_time' : 'late'];
  })) }));
  return {
    generatedAt: new Date(time(now) ?? Date.now()).toISOString(),
    basis: 'Counts only assigned practice results that learners chose to share and have not withdrawn. Personal practice is not included, and a skill status is a practice observation, not an employment assessment.',
    bounded: list(detail?.submissions).length >= 200,
    totals: {
      activeMembers: members.length, activeAssignments: active.length, sharedResults: shared.length,
      membersWhoShared: memberRows.filter(member => member.sharedResults).length,
      sharedWithTranscript: shared.filter(result => result.shareTranscript === true).length,
      lastSharedAt: shared.reduce((best, result) => best ? later(result.createdAt, best) : result.createdAt, null),
    },
    classroom: detail?.team?.classroom ? { term: detail.team.classroom.term || '', section: detail.team.classroom.section || '' } : null,
    skills, members: memberRows, assignments: assignmentRows, completion, weekly,
  };
}
