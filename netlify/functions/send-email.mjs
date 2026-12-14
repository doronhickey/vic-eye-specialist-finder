// Netlify Function wrapper around the shared email service (see ../lib/send-email-core.mjs).
// Settings (Site configuration > Environment variables):
//   RESEND_API_KEY (secret), FROM_EMAIL, and optionally TURNSTILE_SECRET.   SITE_ORIGIN is automatic (the site's own address).
import core from "../lib/send-email-core.mjs";
export default async (request) => {
  const env = { SITE_ORIGIN: new URL(request.url).origin, RESEND_API_KEY: process.env.RESEND_API_KEY, FROM_EMAIL: process.env.FROM_EMAIL, TURNSTILE_SECRET: process.env.TURNSTILE_SECRET };
  return core.fetch(request, env);
};
export const config = { path: "/api/send-email" };
