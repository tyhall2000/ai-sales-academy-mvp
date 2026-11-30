/**
 * Who can use the student tracks (interview practice and presentation
 * rehearsal / Q&A), and which pages an account is shown.
 *
 * Student access turns on in any of three ways: the platform owner's switch
 * on the account (which can also turn it off), a verified school email, or
 * the learner choosing a student experience. The platform owner, the owner's
 * demo workspace and the single-user local app always have it.
 *
 * The experience ("sales", "student" or "both") is the learner's own choice
 * of which pages to see. It stands in for dedicated student plans until
 * billing exists: it is a preference, not a paid entitlement.
 */
export const EXPERIENCES = Object.freeze(['sales', 'student', 'both']);

const SCHOOL_DOMAIN = /(^|\.)(edu|edu\.[a-z]{2}|ac\.[a-z]{2}|k12\.[a-z]{2}\.us|sch\.[a-z]{2})$/i;

export function isSchoolEmail(email) {
  const at = typeof email === 'string' ? email.lastIndexOf('@') : -1;
  if (at < 1) return false;
  return SCHOOL_DOMAIN.test(email.slice(at + 1).trim());
}

export function validExperience(value) { return EXPERIENCES.includes(value) ? value : null; }

/** Returns { enabled, source }, where source says why: local, owner, switch, school-email, self or none. */
export function studentAccess({ hosted = false, demoMode = false, isOwner = false, account = null, accountPolicy = {}, experience = null } = {}) {
  if (!hosted) return { enabled: true, source: 'local' };
  if (demoMode || isOwner === true) return { enabled: true, source: 'owner' };
  if (accountPolicy?.studentPractice === false) return { enabled: false, source: 'switch' };
  if (accountPolicy?.studentPractice === true) return { enabled: true, source: 'switch' };
  if (account?.emailVerified === true && isSchoolEmail(account.email)) return { enabled: true, source: 'school-email' };
  if (experience === 'student' || experience === 'both') return { enabled: true, source: 'self' };
  return { enabled: false, source: 'none' };
}
