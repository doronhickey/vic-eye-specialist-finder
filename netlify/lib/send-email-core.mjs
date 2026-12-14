// SpecScout – "email the handout to the patient" service.
// Runs as a Cloudflare Worker (free plan is enough). The browser sends ONLY the patient's email address, an optional
// "from" name, an optional note and the ids of the selected doctors/practices. The email text itself is built HERE from the
// site's own data.json, so this endpoint cannot be used to send arbitrary messages (i.e. it is not an open spam relay).
//
// Settings (Worker > Settings > Variables):
//   SITE_ORIGIN       e.g. https://yourname.pages.dev            (the only website allowed to call this, and where data.json lives)
//   RESEND_API_KEY    secret – from resend.com (or adapt sendMail() for another provider)
//   FROM_EMAIL        e.g. "SpecScout <noreply@yourdomain.com.au>"   (domain must be verified with the provider: SPF/DKIM)
//   TURNSTILE_SECRET  optional secret – Cloudflare Turnstile (free CAPTCHA); then set turnstileSiteKey in index.html too
//   RL                optional KV namespace binding – enables per-IP and per-recipient rate limits
const MAX_ITEMS = 12, MAX_NOTE = 600, MAX_FROM = 80;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

export function buildEmail(data, items, { from, note, photos, origin }) {
  const clinics = Object.fromEntries(data.clinics.map(c => [c.id, c]));
  const doctors = Object.fromEntries(data.doctors.map(d => [d.id, d]));
  const label = {}; (data.subspecialty_groups || []).forEach(g => g.items.forEach(i => label[i.key] = i.label));
  const abs = u => new URL(u, origin + "/").href;
  const dir = c => "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(c.address);
  const F = "font-family:Arial,Helvetica,sans-serif;";
  const rows = [], lines = [];
  items.forEach(({ d: did, c: cid }, i) => {
    const d = doctors[did], c = clinics[cid]; const s = (d.sites || []).find(x => x.clinic === cid) || {};
    const phone = s.phone || c.phone;
    const interests = (d.subspecialties || []).map(k => label[k] || k).slice(0, 8).join(", ");
    const ini = d.name.replace(/^(Dr|A\/Prof|Prof|Associate Professor|Professor)\s+/, "").split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase();
    const pic = !photos ? "" : `<td style="width:96px;vertical-align:top;padding:12px 14px 12px 0">` + (d.photo
      ? `<img src="${esc(abs(d.photo))}" alt="${esc(d.name)}" width="84" height="84" style="width:84px;height:84px;border-radius:50%;display:block">`
      : `<div style="width:84px;height:84px;border-radius:50%;background:#d9ecea;color:#0b7a75;font:bold 26px Arial;line-height:84px;text-align:center">${esc(ini)}</div>`) + `</td>`;
    rows.push(`<tr>${pic}<td style="vertical-align:top;padding:12px 0;border-bottom:1px solid #dfe3e9;${F}font-size:14px;line-height:1.5;color:#1b2430">
      <div style="font-size:17px;font-weight:bold">${esc(d.name)}</div>${d.role ? `<div style="color:#5b6675">${esc(d.role)}</div>` : ""}
      ${interests ? `<div style="color:#5b6675">Special interests: ${esc(interests)}</div>` : ""}${d.languages?.length ? `<div style="color:#5b6675">Also speaks: ${esc(d.languages.join(", "))}</div>` : ""}
      <div style="margin-top:6px"><b>${esc(c.name)}</b><br>${esc(c.address)}</div>
      ${phone ? `<div>Phone: <a href="tel:${esc(String(phone).replace(/[^\d+]/g, ""))}" style="color:#0b7a75">${esc(phone)}</a></div>` : ""}
      ${c.website ? `<div>Website: <a href="${esc(c.website)}" style="color:#0b7a75">${esc(c.website.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a></div>` : ""}
      ${c.hours ? `<div>Hours: ${esc(c.hours)}</div>` : ""}<div><a href="${esc(dir(c))}" style="color:#0b7a75">Get directions</a></div></td></tr>`);
    lines.push([`${i + 1}. ${d.name}${d.role ? " (" + d.role + ")" : ""}`, interests && `   Special interests: ${interests}`, d.languages?.length && `   Also speaks: ${d.languages.join(", ")}`,
      `   Practice: ${c.name}`, `   Address: ${c.address}`, phone && `   Phone: ${phone}`, c.website && `   Website: ${c.website}`, c.hours && `   Hours: ${c.hours}`, `   Directions: ${dir(c)}`].filter(Boolean).join("\n"));
  });
  const foot = "Please phone the practice to confirm availability, fees and what to bring. A GP or optometrist referral is usually needed to claim a Medicare rebate. Details were compiled from practice websites and may have changed.";
  const sent = (from ? `This email was sent on behalf of ${from} using SpecScout, because you agreed to receive it. ` : "This email was sent using SpecScout, because you agreed to receive it. ") + "Replies to this address are not monitored.";
  const html = `<div style="${F}max-width:720px;margin:0 auto;color:#1b2430;background:#fff"><h1 style="font-size:22px;margin:0 0 6px;color:#0b7a75">Eye specialist options for you</h1>
    ${note ? `<p style="font-size:14px;line-height:1.5;white-space:pre-wrap">${esc(note)}</p>` : ""}<table style="width:100%;border-collapse:collapse">${rows.join("")}</table>
    <p style="font-size:12px;color:#5b6675;line-height:1.5;margin-top:14px">${esc(foot)}</p><p style="font-size:11px;color:#8a94a3;line-height:1.5">${esc(sent)}</p></div>`;
  const text = ["Eye specialist options for you", "", note || "", note ? "" : null, lines.join("\n\n"), "", foot, "", sent].filter(x => x !== null).join("\n");
  return { subject: from ? `Eye specialist options from ${from}` : "Eye specialist options", html, text };
}

async function sendMail(env, to, mail) {
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { "Authorization": "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.FROM_EMAIL, to: [to], subject: mail.subject, html: mail.html, text: mail.text }) });
  if (!r.ok) throw new Error("provider " + r.status);
}

async function sha(s) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(b)].slice(0, 12).map(x => x.toString(16).padStart(2, "0")).join(""); }
async function limited(env, key, max, ttl) {
  if (!env.RL) return false;
  const n = parseInt(await env.RL.get(key) || "0", 10); if (n >= max) return true;
  await env.RL.put(key, String(n + 1), { expirationTtl: ttl }); return false;
}

export default {
  async fetch(request, env) {
    const allowed = (env.SITE_ORIGIN || "").replace(/\/$/, "");
    const cors = { "Access-Control-Allow-Origin": allowed, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" };
    const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return json({ ok: false, error: "POST only." }, 405);
    if (!allowed || request.headers.get("Origin") !== allowed) return json({ ok: false, error: "Not allowed from this website." }, 403);
    let b; try { b = await request.json(); } catch { return json({ ok: false, error: "Bad request." }, 400); }
    const to = String(b.to || "").trim().toLowerCase(), from = String(b.from || "").replace(/[\r\n<>]/g, " ").trim().slice(0, MAX_FROM), note = String(b.note || "").trim().slice(0, MAX_NOTE);
    if (!EMAIL_RE.test(to)) return json({ ok: false, error: "Please enter a valid email address." }, 400);
    if (b.consent !== true) return json({ ok: false, error: "Patient agreement is required." }, 400);
    if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > MAX_ITEMS) return json({ ok: false, error: `Select between 1 and ${MAX_ITEMS} doctors.` }, 400);
    if (env.TURNSTILE_SECRET) {
      const v = await (await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: String(b.token || ""), remoteip: request.headers.get("CF-Connecting-IP") || "" }) })).json();
      if (!v.success) return json({ ok: false, error: "Security check failed – please try again." }, 400);
    }
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (await limited(env, "ip:" + await sha(ip) + ":" + new Date().toISOString().slice(0, 13), 30, 3700)) return json({ ok: false, error: "Too many emails from this connection – please try again later." }, 429);
    if (await limited(env, "to:" + await sha(to) + ":" + new Date().toISOString().slice(0, 10), 3, 90000)) return json({ ok: false, error: "That address has already received several emails today." }, 429);
    const data = await (await fetch(allowed + "/data/data.json", { cf: { cacheTtl: 300 } })).json();
    if (b.dataVersion && b.dataVersion !== data.generated) return json({ ok: false, error: "The directory was just updated – please reload the page and try again." }, 409);
    const doctors = new Set(data.doctors.map(d => d.id)), clinics = new Set(data.clinics.map(c => c.id));
    const items = b.items.map(i => ({ d: String(i.d), c: String(i.c) }));
    if (!items.every(i => doctors.has(i.d) && clinics.has(i.c) && data.doctors.find(d => d.id === i.d).sites.some(s => s.clinic === i.c))) return json({ ok: false, error: "Unknown doctor or practice." }, 400);
    try { await sendMail(env, to, buildEmail(data, items, { from, note, photos: b.photos !== false, origin: allowed })); }
    catch (e) { return json({ ok: false, error: "The email service is unavailable – please try again, or use Copy for email." }, 502); }
    return json({ ok: true });   // nothing is stored: the address is used once, to send, and not logged
  }
};
