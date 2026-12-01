(function installTeamAnalytics() {
  'use strict';
  // Renders the server's team analytics report. It only formats what the
  // server returned for the signed-in owner or manager; it decides no access.
  const core = window.AcademyCore;
  if (!core) return;
  const h = value => core.escapeHTML(String(value ?? '')), list = value => Array.isArray(value) ? value : [];
  const STATUS = { demonstrated: 'Demonstrated', developing: 'Developing', needs_practice: 'Needs practice', not_observed: 'Not observed' };
  const ROLE = { owner: 'Owner', manager: 'Manager', learner: 'Learner' };
  const SKILL = { opening: 'Opening', discovery: 'Discovery', objections: 'Objections', next_step: 'Next step' };
  const day = value => { const d = new Date(value); return Number.isFinite(d.getTime()) ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '—'; };
  const tile = (label, value, detail) => `<div class="home-tile"><p class="home-tile-label">${label}</p><p class="home-tile-value">${value}</p><p class="home-tile-detail">${detail}</p></div>`;
  const status = value => `<span class="ta-status" data-status="${h(value || 'none')}">${h(STATUS[value] || '—')}</span>`;

  function html(report) {
    if (!report?.totals) return '<p class="teams-empty">Team analytics are not available.</p>';
    const t = report.totals, weeks = list(report.weekly), peak = Math.max(1, ...weeks.map(week => Number(week.sharedResults) || 0));
    const tiles = `<div class="home-tiles">${tile('Active members', Number(t.activeMembers) || 0, 'Owners, managers and learners')}${tile('Members who shared', `${Number(t.membersWhoShared) || 0}<span> / ${Number(t.activeMembers) || 0}</span>`, 'At least one shared result')}${tile('Shared results', Number(t.sharedResults) || 0, t.lastSharedAt ? `Most recent ${h(day(t.lastSharedAt))} · ${Number(t.sharedWithTranscript) || 0} with a transcript` : 'None shared yet')}${tile('Active assignments', Number(t.activeAssignments) || 0, 'Published and not archived')}</div>`;
    const weekly = weeks.length ? `<section class="ta-block"><h3>Shared results per week</h3><div class="home-bars" role="img" aria-label="Shared results in each of the last ${weeks.length} weeks">${weeks.map(week => { const count = Number(week.sharedResults) || 0; return `<span class="home-bar${count ? '' : ' empty'}" style="height:${count ? Math.max(12, Math.round(count / peak * 100)) : 4}%" title="Week of ${h(week.weekStart)}: ${count}"></span>`; }).join('')}</div><div class="home-bars-axis"><span>Week of ${h(day(weeks[0].weekStart))}</span><span>This week</span></div></section>` : '';
    const skills = `<section class="ta-block"><h3>Skill evidence in shared results</h3><ul class="ta-skills">${list(report.skills).map(skill => { const observed = Number(skill.observed) || 0, part = value => observed ? (Number(value) || 0) / observed * 100 : 0; return `<li><div class="ta-skill-top"><strong>${h(skill.label)}</strong><span>${observed ? `Demonstrated in ${Number(skill.demonstrated) || 0} of ${observed} observed` : 'Not observed in any shared result'}</span></div><div class="ta-stack" aria-hidden="true"><span class="ta-seg-demonstrated" style="width:${part(skill.demonstrated)}%"></span><span class="ta-seg-developing" style="width:${part(skill.developing)}%"></span><span class="ta-seg-needs" style="width:${part(skill.needsPractice)}%"></span></div><p>${Number(skill.demonstrated) || 0} demonstrated · ${Number(skill.developing) || 0} developing · ${Number(skill.needsPractice) || 0} needs practice · ${Number(skill.notObserved) || 0} not observed</p></li>`; }).join('')}</ul></section>`;
    const members = `<section class="ta-block"><h3>Members</h3><div class="ta-scroll"><table class="home-table ta-table"><thead><tr><th scope="col">Member</th><th scope="col">Shared results</th><th scope="col">Assignments</th><th scope="col">Last shared</th>${Object.values(SKILL).map(name => `<th scope="col">${name}</th>`).join('')}</tr></thead><tbody>${list(report.members).map(member => `<tr><th scope="row">${h(member.name)}<span class="ta-role">${h(ROLE[member.role] || 'Member')}</span></th><td>${Number(member.sharedResults) || 0}</td><td>${Number(member.assignmentsShared) || 0}</td><td>${member.lastSharedAt ? h(day(member.lastSharedAt)) : '—'}</td>${Object.keys(SKILL).map(id => `<td>${status(member.latestSkills?.[id])}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="8">No active members.</td></tr>'}</tbody></table></div><p class="home-note">Skill columns show each member’s most recent shared result. Listed by name, not ranked.</p></section>`;
    const assignments = `<section class="ta-block"><h3>Assignments</h3><div class="ta-scroll"><table class="home-table ta-table"><thead><tr><th scope="col">Assignment</th><th scope="col">Assigned to</th><th scope="col">Focus</th><th scope="col">Members who shared</th><th scope="col">Shared results</th><th scope="col">Last shared</th></tr></thead><tbody>${list(report.assignments).map(item => `<tr><th scope="row">${h(item.title)}${item.archived ? '<span class="ta-role">Archived</span>' : ''}</th><td>${h(item.assignedTo)}</td><td>${h(SKILL[item.focusSkill] || 'Mixed')}</td><td>${Number(item.membersShared) || 0} of ${Number(item.eligibleMembers) || 0}</td><td>${Number(item.sharedResults) || 0}</td><td>${item.lastSharedAt ? h(day(item.lastSharedAt)) : '—'}</td></tr>`).join('') || '<tr><td colspan="6">No assignments have been published.</td></tr>'}</tbody></table></div></section>`;
    lastReport = report;
    return `<div class="ta-report">${tiles}<div class="ta-two">${weekly}${skills}</div>${completionHTML(report)}${members}${assignments}<p class="home-note">${h(report.basis || '')}${report.bounded ? ' Based on the most recent 200 shared results.' : ''}</p></div>`;
  }
  // Completion: when each student first shared a result, against the due date. It records practice done, not a grade.
  const DONE = { on_time: 'On time', late: 'Late', shared: 'Shared', missing: 'Missing', not_yet: 'Not yet' };
  let lastReport = null;
  function completionHTML(report) {
    const rows = list(report.completion), items = list(report.assignments).filter(item => !item.archived);
    if (!rows.length || !items.length) return '';
    const head = items.map(item => `<th scope="col">${h(item.title)}${item.dueAt ? `<span class="ta-role">Due ${h(day(item.dueAt))}</span>` : ''}</th>`).join('');
    const body = rows.map(row => `<tr><th scope="row">${h(row.name)}</th>${items.map(item => { const value = row.byAssignment?.[item.id]; return `<td><span class="ta-done" data-done="${h(value || 'na')}">${h(value ? DONE[value] || value : 'Not assigned')}</span></td>`; }).join('')}</tr>`).join('');
    return `<section class="ta-block"><h3>Completion</h3><p class="home-note">When each student first shared a result for each assignment, compared with its due date. This records practice done, not a grade or a skill level.</p><div class="ta-scroll"><table class="home-table ta-table"><thead><tr><th scope="col">Student</th>${head}</tr></thead><tbody>${body}</tbody></table></div><button type="button" class="button button-secondary ta-csv" data-ta-csv>Download completion (CSV)</button></section>`;
  }
  // Spreadsheet-safe CSV: every cell quoted, and a leading apostrophe on anything a spreadsheet could read as a formula.
  const cell = value => { let text = String(value ?? ''); if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; return `"${text.replaceAll('"', '""')}"`; };
  function completionCSV(report) {
    const items = list(report.assignments).filter(item => !item.archived);
    const lines = [['Student', ...items.map(item => item.dueAt ? `${item.title} (due ${new Date(item.dueAt).toISOString().slice(0, 10)})` : item.title)].map(cell).join(',')];
    for (const row of list(report.completion)) lines.push([row.name, ...items.map(item => { const value = row.byAssignment?.[item.id]; return value ? DONE[value] || value : 'Not assigned'; })].map(cell).join(','));
    return lines.join('\r\n');
  }
  function downloadCSV() {
    if (!lastReport) return;
    const blob = new Blob([`\ufeff${completionCSV(lastReport)}`], { type: 'text/csv;charset=utf-8' }), link = document.createElement('a');
    link.href = URL.createObjectURL(blob); link.download = `completion-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  if (typeof document !== 'undefined') document.addEventListener('click', event => { if (event.target.closest?.('[data-ta-csv]')) downloadCSV(); });
  const load = teamId => core.api(`/api/teams/${encodeURIComponent(teamId)}/analytics`).then(result => result.analytics);
  window.AcademyTeamAnalytics = Object.freeze({ html, load, completionCSV });
})();
