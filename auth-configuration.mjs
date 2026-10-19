/** Only capability flags are public; credentials and sender details remain on the server. */
export function authConfiguration(env = process.env) {
  const emailEnabled = typeof env.RESEND_API_KEY === 'string' && env.RESEND_API_KEY.length > 10 && typeof env.EMAIL_FROM === 'string' && env.EMAIL_FROM.includes('@') && env.ACADEMY_EMAIL_READY === 'true';
  const googleEnabled = typeof env.GOOGLE_CLIENT_ID === 'string' && env.GOOGLE_CLIENT_ID.endsWith('.apps.googleusercontent.com') && typeof env.GOOGLE_CLIENT_SECRET === 'string' && env.GOOGLE_CLIENT_SECRET.length >= 16;
  return { email: { enabled: emailEnabled, verificationRequired: emailEnabled }, socialProviders: { google: googleEnabled } };
}
