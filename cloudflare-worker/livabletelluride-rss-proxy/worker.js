/**
 * livabletelluride-rss-proxy
 *
 * A small Cloudflare Worker that proxies a fixed allow-list of news / RSS
 * feeds. The Telluride Gov Hub's content-refresh GitHub Action gets blocked
 * at the IP level when it tries to scrape those feeds directly:
 *
 *   - Telluride Times    -> HTTP 429 (rate-limit on AWS/Azure egress IPs)
 *   - KOTO Community Radio -> HTTP 403 (Cloudflare bot-detection)
 *
 * Cloudflare Workers fetch from CF's edge with a clean residential-style
 * fingerprint, so they sail through both. The Action calls this worker
 * (e.g. /proxy?url=https%3A%2F%2Fwww.telluridenews.com%2Fsearch%2F...) and
 * gets the raw RSS/HTML back.
 *
 * Endpoints:
 *   GET /health          -> {"ok":true,"version":"…"}
 *   GET /proxy?url=…     -> 200 with origin's body (or 4xx if not allow-listed)
 *
 * Security:
 *   - Hard allow-list of host suffixes (extend ALLOWED_HOSTS as needed).
 *   - 60-second edge cache to be a good citizen toward the origins.
 *   - Optional shared-secret header (set X-RSS-PROXY-KEY in env) — if set,
 *     callers must send the same value as ?key= or as the X-Proxy-Key header.
 */

const VERSION = "1.0.0";

const ALLOWED_HOSTS = [
  "telluridenews.com",
  "www.telluridenews.com",
  "koto.org",
  "www.koto.org",
  "sanmiguelcountyco.gov",
  "www.sanmiguelcountyco.gov",
  "telluride.gov",
  "www.telluride.gov",
  "telluride-co.civicweb.net",
  "townofmountainvillage.com",
  "www.townofmountainvillage.com",
  "smarttelluride.colorado.gov",
  "www.tellurideschool.org",
  "ouraycountyco.gov",
  "www.ouraycountyco.gov",
  "www.norwoodtown.com",
  "townofridgway.colorado.gov",
  "www.townofridgway.colorado.gov",
  "events.ourayridgwayevents.com",
  // Direct-PDF agenda hosts (Med / Fire / Ophir). Their agendas are plain
  // .pdf links and these origins can block GH-runner IPs; route via the
  // Worker so content-refresh can fetch + parse them. Added 2026-05-28.
  "tellmed.org",
  "www.tellmed.org",
  "telluridefire.com",
  "www.telluridefire.com",
  "townofophir.colorado.gov",
  "www.townofophir.colorado.gov",
  "townofrico.colorado.gov",
  "www.townofrico.colorado.gov",
  // San Miguel Basin Forum (West End news) — Creative Circle CMS, same
  // as Telluride Times. Direct fetches from GH runners get 403/429.
  "sanmiguelbasinforum.com",
  "www.sanmiguelbasinforum.com",
  // Sheridan Opera House — WordPress + Modern Events Calendar Lite.
  // /events/ landing page parsed for the 3 upcoming events. Direct
  // fetch works as of 2026-05-29 but added defensively in case nginx
  // / Yoast / a future WAF rule starts blocking GH runner IPs.
  "sheridanoperahouse.com",
  "www.sheridanoperahouse.com",
  // Alibi Telluride — events served by Event Calendar App (the
  // alibi.com Squarespace native calendar is dormant; the live
  // events are in the embedded ECA widget). Parser hits ECA API.
  "alibitelluride.com",
  "www.alibitelluride.com",
  "api.eventcalendarapp.com",
  // Telluride.com — community calendar. /festivals-events/events/
  // ships all events inline as fcEventsData (300+ entries).
  "telluride.com",
  "www.telluride.com",
];

// Realistic Safari UA that is known to clear both Telluride Times' rate-limit
// and Cloudflare's bot mode on koto.org.
const REAL_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 " +
  "(KHTML, like Gecko) Version/17.0 Safari/605.1.15";

function isAllowed(target) {
  let u;
  try {
    u = new URL(target);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  const host = u.hostname.toLowerCase();
  return ALLOWED_HOSTS.some((h) => host === h || host.endsWith("." + h));
}

// SSRF guard for endpoints that must fetch arbitrary user-supplied URLs (e.g.
// /og link previews, where an allow-list would defeat the feature). Rejects
// non-http(s), non-standard ports, and hostnames that resolve to loopback /
// link-local / RFC-1918 private space or cloud metadata. Literal-IP checks
// only (can't resolve DNS here), but that blocks the common SSRF probes; pair
// with origin-scoped CORS so browsers other than our site can't read results.
function isPublicHttpUrl(target) {
  let u;
  try { u = new URL(target); } catch { return false; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  if (u.port && u.port !== "80" && u.port !== "443") return false;
  const host = u.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) return false;
  // Literal IPv4?
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10) return false;                         // 10.0.0.0/8
    if (a === 127) return false;                        // loopback
    if (a === 0) return false;                          // 0.0.0.0/8
    if (a === 169 && b === 254) return false;           // link-local / metadata
    if (a === 172 && b >= 16 && b <= 31) return false;  // 172.16.0.0/12
    if (a === 192 && b === 168) return false;           // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT 100.64.0.0/10
    if (a >= 224) return false;                         // multicast / reserved
  }
  // Literal IPv6 loopback / link-local / unique-local.
  if (host === "::1" || host === "[::1]") return false;
  if (/^\[?(fe80|fc|fd)/i.test(host)) return false;
  return true;
}

function authOk(request, url, env) {
  const need = env.PROXY_KEY || "";
  if (!need) return true; // no key configured -> open
  const got =
    url.searchParams.get("key") ||
    request.headers.get("x-proxy-key") ||
    "";
  return got === need;
}

async function handleProxy(request, url, env) {
  if (!authOk(request, url, env)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const target = url.searchParams.get("url");
  if (!target) {
    return new Response("Missing url= query param", { status: 400 });
  }
  if (!isAllowed(target)) {
    return new Response(`Host not in allow-list: ${target}`, { status: 403 });
  }

  // Edge-cache for 60 seconds so we don't hammer origins on every cron tick.
  const cache = caches.default;
  const cacheKey = new Request(`https://rss-proxy/cache?u=${encodeURIComponent(target)}`, {
    method: "GET",
  });
  let resp = await cache.match(cacheKey);
  if (!resp) {
    const upstream = await fetch(target, {
      method: "GET",
      redirect: "follow",
      cf: { cacheEverything: false },
      headers: {
        "User-Agent": REAL_UA,
        "Accept": "application/rss+xml, application/xml, text/xml, text/html, */*",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });

    // Pass body + content-type; clamp absurd sizes (RSS is small).
    const body = await upstream.arrayBuffer();
    const ct =
      upstream.headers.get("Content-Type") ||
      (target.toLowerCase().endsWith(".xml") ? "application/xml" : "text/plain");

    resp = new Response(body, {
      status: upstream.status,
      headers: {
        "Content-Type": ct,
        "Cache-Control": "public, max-age=60",
        "X-Proxied-Status": String(upstream.status),
        "X-Proxied-Url": target,
        "X-Proxy-Version": VERSION,
      },
    });

    if (upstream.status === 200) {
      // Only cache successful responses so transient blocks don't poison cache.
      // event.waitUntil-style: in module-syntax we need ctx.waitUntil
      // but cache.put without await will still work; we let it race.
      cache.put(cacheKey, resp.clone()).catch(() => {});
    }
  }
  return resp;
}

// ── Customer.io "Update your profile" + "Read your profile" endpoints ──
// POST /update-profile { email, fields:{FNAME,LNAME,MMERGE6,MMERGE10,
// MMERGE11}, interests:{ "<interestId>": bool } }. PATCHes the subscriber
// (update-only — a non-member returns a friendly "subscribe first", so this
// can't be used to inject arbitrary contacts). Only non-empty fields are
// sent, so it never blanks data the person didn't touch. Needs the Customer.io
// credentials (SITE_ID/TRACK_API_KEY for writes; APP_API_KEY for /profile-read).
const PROFILE_ALLOWED_ORIGINS = [
  "https://livabletelluride.org",
  "https://www.livabletelluride.org",
];
const PROFILE_MERGE_FIELDS = ["FNAME", "LNAME", "MMERGE6", "MMERGE10", "MMERGE11"];

// Customer.io is the system of record. Maps the signup/profile inputs onto the
// Customer.io attribute schema (also used by the one-time import). subs[] keys
// are the name-based subscription keys the site sends (weekly/newsletter/past +
// the four Event Topics); fields[] are the profile field names the form posts.
// `past` = the Monday "Past Meetings" recap email (opt-in, added 2026-10-04).
const CIO_SUBS_TO_ATTR = {
  weekly:     "sub_weekly_update",
  newsletter: "sub_newsletter",
  past:       "sub_past_meetings",
  arts:       "topic_music_arts",
  civic:      "topic_gov_meetings",
  family:     "topic_family_kids",
  outdoors:   "topic_outdoors_rec",
};
const CIO_FIELDS_TO_ATTR = { FNAME: "first_name", LNAME: "last_name", MMERGE6: "region" };

// Identify (upsert) a person in Customer.io via the Track API, keyed by email
// (lowercased) — matches the import's identifier. Best-effort: returns a status
// string and never throws, so a Customer.io hiccup can't break the signup flow.
// No-ops silently until the two Worker secrets are set.
async function cioIdentify(env, email, attrs) {
  if (!env.CUSTOMERIO_SITE_ID || !env.CUSTOMERIO_TRACK_API_KEY) return "skipped";
  if (!attrs || !Object.keys(attrs).length) return "empty";
  const auth = "Basic " + btoa(env.CUSTOMERIO_SITE_ID + ":" + env.CUSTOMERIO_TRACK_API_KEY);
  try {
    const r = await fetch("https://track.customer.io/api/v1/customers/" + encodeURIComponent(email), {
      method: "PUT",
      headers: { "Authorization": auth, "Content-Type": "application/json" },
      body: JSON.stringify({ email, ...attrs }),
    });
    return r.ok ? "ok" : "http " + r.status;
  } catch (e) {
    return "error";
  }
}

function profileCorsHeaders(origin) {
  const allow = PROFILE_ALLOWED_ORIGINS.includes(origin) ? origin : PROFILE_ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json",
  };
}

// Firebase project (public client key — safe to embed). Used to verify a
// caller's ID token via the Identity Toolkit so a person can only read THEIR
// OWN profile (the email comes from the verified token, never from input).
const FIREBASE_API_KEY = "AIzaSyCyAjB0RA_LtoETyRqxVJor0lRB4NRyXF0";

async function verifyFirebaseEmail(idToken) {
  try {
    const r = await fetch(
      "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + FIREBASE_API_KEY,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken }) }
    );
    if (!r.ok) return null;
    const j = await r.json();
    const u = j.users && j.users[0];
    return u && u.email ? String(u.email).toLowerCase() : null;
  } catch (_) { return null; }
}

// The embedded signup form uses Mailchimp "web IDs" (group[7915][24641]); the
// POST /interests — which subscription groups exist. Post-Mailchimp these are a
// fixed Customer.io attribute set, so they're always available.
async function handleInterests(request, env) {
  const cors = profileCorsHeaders(request.headers.get("Origin") || "");
  const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: cors });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  return json({ ok: true, available: { weekly: true, newsletter: true, past: true, arts: true, civic: true, family: true, outdoors: true } });
}

// POST /profile-read { idToken } — returns the signed-in user's own Customer.io
// attributes (name, region, subscription flags) so the profile page can pre-fill.
// Token-verified; the email comes from the verified token, never from input. A
// contact Customer.io doesn't have yet returns { ok:true, found:false }.
// Personal profile-link code (2026-10-05). Each subscriber's emails carry
// "&key=<code>" on the "Update preferences" link; the code is an HMAC of their
// lowercased email under PROFILE_LINK_SECRET, stored on the person as the
// Customer.io attribute `profile_key` (backfilled by scripts/customerio-
// profile-keys.js, stamped on every /update-profile) and inserted by the
// broadcast templates as *|PKEY|*. Email + matching code lets /profile-read
// show that person's switches without a Hub-Bub sign-in, and nobody can look
// up someone else by typing their address. 128 bits, base64url.
async function profileKey(env, email) {
  const secret = env.PROFILE_LINK_SECRET || "";
  if (!secret) return "";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(email).trim().toLowerCase())));
  return btoa(String.fromCharCode(...mac.slice(0, 16))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function sameString(a, b) {   // constant-time compare
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function handleProfileRead(request, env) {
  const cors = profileCorsHeaders(request.headers.get("Origin") || "");
  const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: cors });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ ok: false, msg: "POST only" }, 405);
  if (!env.CUSTOMERIO_APP_API_KEY) return json({ ok: false, msg: "Profile lookup isn't configured yet." }, 500);

  let data; try { data = await request.json(); } catch { return json({ ok: false, msg: "Bad request." }, 400); }
  // Either a Hub-Bub sign-in (Firebase ID token) or an email plus its personal
  // link code from one of our emails.
  let email = null;
  if (data && data.idToken) {
    email = await verifyFirebaseEmail(data.idToken);
    if (!email) return json({ ok: false, msg: "We couldn't verify your sign-in." }, 401);
  } else if (data && data.email && data.key) {
    const e = String(data.email).trim().toLowerCase();
    const expect = await profileKey(env, e);
    if (!expect || !sameString(expect, String(data.key).trim())) return json({ ok: false, msg: "This link can't show your settings." }, 401);
    email = e;
  } else {
    return json({ ok: false, msg: "Not signed in." }, 401);
  }

  // Find the contact by EMAIL, then read its attributes by cio_id. Most people
  // were imported with an email but no `id`, so GET /customers/{email}/attributes
  // (which matches on id) 404'd for them and every real subscriber was told
  // "we don't have a subscription for you" (fixed 2026-10-26).
  const H = { Authorization: "Bearer " + env.CUSTOMERIO_APP_API_KEY };
  let resp;
  try {
    const s = await fetch("https://api.customer.io/v1/customers?email=" + encodeURIComponent(email), { headers: H });
    if (!s.ok) return json({ ok: false, msg: "Lookup failed (" + s.status + ")." });
    const hits = (((await s.json()) || {}).results || []).filter((r) => String(r.email || "").toLowerCase() === email);
    if (!hits.length) return json({ ok: true, found: false, email });
    resp = await fetch("https://api.customer.io/v1/customers/" + encodeURIComponent(hits[0].cio_id) + "/attributes?id_type=cio_id", { headers: H });
  } catch { return json({ ok: false, msg: "Couldn't reach Customer.io." }, 502); }
  if (!(resp.status >= 200 && resp.status < 300)) return json({ ok: false, msg: "Lookup failed (" + resp.status + ")." });

  let a = {};
  try { const j = await resp.json(); a = (j.customer && j.customer.attributes) || j.attributes || {}; } catch (_) {}
  const truthy = (v) => v === true || v === 1 || v === "true" || v === "1";
  // Customer.io's own footer unsubscribe sets a GLOBAL `unsubscribed` flag and
  // does NOT touch our sub_* attributes, so someone who opted out that way still
  // reads sub_weekly_update=true. Report the flag so the profile page can show
  // them as unsubscribed instead of a green switch that contradicts their choice.
  const globallyUnsubscribed = truthy(a.unsubscribed);
  return json({
    ok: true, found: true, email,
    unsubscribed: globallyUnsubscribed,
    fields: { FNAME: a.first_name || "", LNAME: a.last_name || "", MMERGE6: a.region || "" },
    subs: {
      // A global opt-out overrides every per-list attribute — Customer.io
      // suppresses delivery regardless of what these say.
      weekly:     !globallyUnsubscribed && truthy(a.sub_weekly_update),
      newsletter: !globallyUnsubscribed && truthy(a.sub_newsletter),
      past:       !globallyUnsubscribed && truthy(a.sub_past_meetings),
      arts:       !globallyUnsubscribed && truthy(a.topic_music_arts),
      civic:      !globallyUnsubscribed && truthy(a.topic_gov_meetings),
      family:     !globallyUnsubscribed && truthy(a.topic_family_kids),
      outdoors:   !globallyUnsubscribed && truthy(a.topic_outdoors_rec),
    },
  });
}

async function handleUpdateProfile(request, env) {
  const cors = profileCorsHeaders(request.headers.get("Origin") || "");
  const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: cors });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ ok: false, msg: "POST only" }, 405);
  if (!env.CUSTOMERIO_SITE_ID || !env.CUSTOMERIO_TRACK_API_KEY) return json({ ok: false, msg: "Profile updates aren't configured yet." }, 500);

  let data;
  try { data = await request.json(); } catch { return json({ ok: false, msg: "Bad request." }, 400); }
  const email = String(data.email || "").trim().toLowerCase();
  if (!email || !email.includes("@")) return json({ ok: false, msg: "Please enter a valid email address." }, 400);

  // Customer.io is the system of record (Mailchimp retired 2026-07-06). Map the
  // inputs onto the Customer.io attribute schema, then cioIdentify PUT-upserts the
  // contact by email — creating it on signup, updating it on a profile edit.
  // This is an intentionally-unauthenticated by-email endpoint (the weekly-email
  // manage-preferences link + pre-account signup both call it without a Firebase
  // token) — same posture as any public newsletter form; the abuse ceiling is
  // "opt in / edit a known email" (low-harm, one-click unsubscribe). HMAC-signed
  // email links remain the future hardening (see audit).
  const merge_fields = {};
  const inFields = data.fields && typeof data.fields === "object" ? data.fields : {};
  for (const k of PROFILE_MERGE_FIELDS) {
    if (inFields[k] != null && String(inFields[k]).trim() !== "") merge_fields[k] = String(inFields[k]).trim();
  }
  const cioAttrs = {};
  for (const [k, attr] of Object.entries(CIO_FIELDS_TO_ATTR)) {
    if (merge_fields[k]) cioAttrs[attr] = merge_fields[k];
  }
  let optingIn = false;
  if (data.subs && typeof data.subs === "object") {
    for (const [k, v] of Object.entries(data.subs)) {
      if (CIO_SUBS_TO_ATTR[k] && typeof v === "boolean") {
        cioAttrs[CIO_SUBS_TO_ATTR[k]] = v;
        if (v === true) optingIn = true;
      }
    }
  }
  // Someone who used Customer.io's footer unsubscribe carries a GLOBAL
  // `unsubscribed` flag that suppresses delivery no matter what the sub_*
  // attributes say. If they now deliberately switch a list back ON, clear it —
  // otherwise they'd re-subscribe on paper and still receive nothing. Only ever
  // cleared by an explicit opt-in action; turning everything off does NOT set it
  // (attribute-level off is enough).
  if (optingIn) cioAttrs.unsubscribed = false;
  // Keep the person's profile-link code current (new signups get theirs here).
  const pk = await profileKey(env, email);
  if (pk) cioAttrs.profile_key = pk;
  if (!Object.keys(cioAttrs).length) return json({ ok: false, msg: "Nothing to update." }, 400);

  const cioStatus = await cioIdentify(env, email, cioAttrs);
  if (cioStatus === "ok") {
    return json({ ok: true, msg: "Your info has been updated — thank you!", cio: cioStatus });
  }
  return json({ ok: false, msg: "Couldn't save your info right now — please try again.", cio: cioStatus }, 502);
}


/* ── Anthropic usage metering ────────────────────────────────────────
   The three AI endpoints below are visitor-triggered, so unlike every other
   Claude call in this project they appear in no GitHub Actions log and no
   local log file. That made them the one unmeasured line item during the
   2026-08-07 cost triage — "probably the Worker" was a guess, and guesses are
   a bad basis for deciding whether to move an endpoint to a cheaper model.

   Each call records tokens + computed cost into a per-day KV counter, read
   back at GET /ai-usage. Metering must never break a user-facing request:
   every failure path here is swallowed, and the write runs in waitUntil() so
   it can't add latency to the response.

   Prices are USD per million tokens, verified 2026-08-07. Cache reads bill at
   0.1x the input rate and 5-minute cache writes at 1.25x. */
const AI_PRICES = {
  "claude-opus-5":          { in: 5,  out: 25 },
  "claude-opus-4-8":        { in: 5,  out: 25 },
  "claude-sonnet-5":        { in: 3,  out: 15 },
  "claude-sonnet-4-6":      { in: 3,  out: 15 },
  "claude-haiku-4-5":       { in: 1,  out: 5  },
  "claude-haiku-4-5-20251001": { in: 1, out: 5 },
};

function aiCostUsd(model, u) {
  const p = AI_PRICES[model];
  if (!p || !u) return 0;
  return (
    (u.input_tokens || 0) * p.in / 1e6 +
    (u.output_tokens || 0) * p.out / 1e6 +
    (u.cache_read_input_tokens || 0) * p.in * 0.1 / 1e6 +
    (u.cache_creation_input_tokens || 0) * p.in * 1.25 / 1e6
  );
}

// Read-modify-write on a daily key. These endpoints are human-triggered (a
// flyer upload, a letter submission, a forum post), so concurrent writes to
// the same day+endpoint are rare; a lost increment costs one data point, not
// correctness of the overall picture. Not worth a Durable Object.
async function recordAiUsage(env, endpoint, model, out) {
  if (!env.AI_USAGE) return;               // binding absent — metering is optional
  const u = out && out.usage;
  if (!u) return;
  const day = new Date().toISOString().slice(0, 10);
  const key = `ai:${day}`;
  try {
    const prior = JSON.parse((await env.AI_USAGE.get(key)) || "{}");
    const e = prior[endpoint] || { calls: 0, model, in: 0, out: 0, cacheRead: 0, cacheWrite: 0, usd: 0 };
    e.calls      += 1;
    e.model       = model;
    e.in         += u.input_tokens || 0;
    e.out        += u.output_tokens || 0;
    e.cacheRead  += u.cache_read_input_tokens || 0;
    e.cacheWrite += u.cache_creation_input_tokens || 0;
    e.usd         = Math.round((e.usd + aiCostUsd(model, u)) * 1e6) / 1e6;
    prior[endpoint] = e;
    // 90-day TTL: long enough to compare against a monthly invoice, short
    // enough that the namespace prunes itself.
    await env.AI_USAGE.put(key, JSON.stringify(prior), { expirationTtl: 90 * 86400 });
  } catch (_) { /* metering must never fail a request */ }
}

// GET /ai-usage?days=30 → per-day, per-endpoint token + cost rollup.
async function handleAiUsage(request, env) {
  const cors = profileCorsHeaders(request.headers.get("Origin") || "");
  const json = (obj, status) => new Response(JSON.stringify(obj, null, 2), {
    status: status || 200,
    headers: { ...cors, "Content-Type": "application/json" },
  });
  if (!env.AI_USAGE) return json({ ok: false, msg: "AI_USAGE KV binding not configured" }, 500);

  const days = Math.min(90, Math.max(1, parseInt(new URL(request.url).searchParams.get("days") || "30", 10) || 30));
  const today = new Date();
  const out = {};
  let totalUsd = 0, totalCalls = 0;
  for (let i = 0; i < days; i++) {
    const d = new Date(today.getTime() - i * 86400000).toISOString().slice(0, 10);
    let row;
    try { row = JSON.parse((await env.AI_USAGE.get(`ai:${d}`)) || "null"); } catch (_) { row = null; }
    if (!row) continue;
    out[d] = row;
    for (const k of Object.keys(row)) { totalUsd += row[k].usd || 0; totalCalls += row[k].calls || 0; }
  }
  return json({
    ok: true,
    days,
    totalCalls,
    totalUsd: Math.round(totalUsd * 1e4) / 1e4,
    avgUsdPerDay: Math.round((totalUsd / days) * 1e4) / 1e4,
    byDay: out,
  });
}


// POST /summarize-flyer { imageUrl } → { ok, summary }. Reads the flyer image
// with Claude (vision) and returns a short factual event summary for the
// admin event-review page. Needs the ANTHROPIC_API_KEY Worker secret.
async function handleSummarizeFlyer(request, env, ctx) {
  const cors = profileCorsHeaders(request.headers.get("Origin") || "");
  const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: cors });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ ok: false, msg: "POST only" }, 405);
  if (!env.ANTHROPIC_API_KEY) return json({ ok: false, msg: "Flyer summaries aren't configured yet (missing ANTHROPIC_API_KEY)." }, 500);

  let data;
  try { data = await request.json(); } catch { return json({ ok: false, msg: "Bad request." }, 400); }
  const imageUrl = String(data.imageUrl || "").trim();
  if (!/^https:\/\//i.test(imageUrl)) return json({ ok: false, msg: "A flyer image URL is required." }, 400);

  const prompt = "This is a flyer for a community event in the Telluride, Colorado region. "
    + "Read the text in the image and write a concise, factual 2-3 sentence summary for a community events calendar. "
    + "State what the event is, plus the date, time, and location if they appear on the flyer. "
    + "Do NOT invent or infer any detail that is not visibly on the flyer. "
    + "Write plain prose only - no preamble, no markdown, and do not start with phrases like 'This flyer' or 'The event'.";

  let resp;
  try {
    resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-opus-4-8",
        max_tokens: 400,
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "url", url: imageUrl } },
            { type: "text", text: prompt },
          ],
        }],
      }),
    });
  } catch (e) {
    return json({ ok: false, msg: "Couldn't reach the summarizer - please try again." }, 502);
  }
  if (!resp.ok) {
    const detail = await resp.text().catch(() => "");
    return json({ ok: false, msg: "Summary failed (" + resp.status + ").", detail: detail.slice(0, 200) }, 502);
  }
  const out = await resp.json().catch(() => ({}));
  if (ctx) ctx.waitUntil(recordAiUsage(env, "summarize-flyer", "claude-opus-4-8", out));
  const summary = (out.content || []).filter(b => b && b.type === "text").map(b => b.text).join("").trim();
  if (!summary) return json({ ok: false, msg: "No summary was returned." }, 502);
  return json({ ok: true, summary });
}

// POST /translate-survey { texts: [string, ...] } → { ok, translations: [string, ...] }
// Translates Shandoka survey free-text answers into English for the CSV export
// on shandoka-results.html. Only q8 (the open comment) and the "Other:" text in
// q5 are free-form — every multiple-choice value is stored in English already,
// so this is the whole translation surface for the survey.
//
// Translations are returned aligned to the input array by index; an entry the
// model couldn't translate comes back as an empty string rather than shifting
// every later row. English input is echoed back unchanged (the prompt says so),
// which keeps the caller from having to language-detect before sending.
const TRANSLATE_SYS =
  "You translate short public-comment survey responses from Spanish into English for a "
  + "town government record. Translate faithfully and plainly: keep the writer's meaning, "
  + "tone, and strength of feeling, including profanity or criticism. Do not soften, "
  + "summarize, expand, or add commentary. Preserve proper nouns (Shandoka, Telluride, "
  + "Lot L) as written. If an item is already in English, return it unchanged. If an item "
  + "is empty or untranslatable, return an empty string for it. Return exactly one "
  + "translation per input item, in the same order.";

const TRANSLATE_MODEL = "claude-opus-5";
const TRANSLATE_MAX_TEXTS = 25;   // per request from the browser
const TRANSLATE_MAX_CHARS = 4000; // matches the survey's own q8 cap
const TRANSLATE_CHUNK = 5;        // items per Anthropic call

const TRANSLATE_SCHEMA = {
  type: "object",
  properties: {
    translations: { type: "array", items: { type: "string" } },
  },
  required: ["translations"],
  additionalProperties: false,
};

// One Anthropic call for up to TRANSLATE_CHUNK items. Returns an array the same
// length as `chunk` (padded/truncated), or null if the call failed — the caller
// decides whether a failed chunk is fatal or just blanks those rows.
async function translateChunk(chunk, env, ctx) {
  const numbered = chunk
    .map((t, i) => "<item index=\"" + i + "\">\n" + t + "\n</item>")
    .join("\n");

  let resp;
  try {
    resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: TRANSLATE_MODEL,
        max_tokens: 12000,
        system: TRANSLATE_SYS,
        // Effort low: this is mechanical translation, not analysis. Thinking is
        // on by default on Opus 5 and max_tokens caps thinking + output
        // together, hence the generous ceiling above.
        output_config: {
          effort: "low",
          format: { type: "json_schema", schema: TRANSLATE_SCHEMA },
        },
        messages: [{
          role: "user",
          content: "Translate each item into English.\n\n" + numbered,
        }],
      }),
    });
  } catch (e) {
    return null;
  }
  if (!resp.ok) return null;

  const out = await resp.json().catch(() => null);
  if (!out) return null;
  if (ctx) ctx.waitUntil(recordAiUsage(env, "translate-survey", TRANSLATE_MODEL, out));

  const text = (out.content || [])
    .filter(b => b && b.type === "text").map(b => b.text).join("").trim();
  let parsed;
  try { parsed = JSON.parse(text); } catch (e) { return null; }
  const list = parsed && Array.isArray(parsed.translations) ? parsed.translations : null;
  if (!list) return null;

  // Structured outputs guarantees the shape, not the count — normalize length
  // so index alignment holds no matter what came back.
  return chunk.map((_, i) => (typeof list[i] === "string" ? list[i] : ""));
}

async function handleTranslateSurvey(request, env, ctx) {
  const cors = profileCorsHeaders(request.headers.get("Origin") || "");
  const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: cors });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ ok: false, msg: "POST only" }, 405);
  if (!env.ANTHROPIC_API_KEY) return json({ ok: false, msg: "Translation isn't configured (missing ANTHROPIC_API_KEY)." }, 500);

  let data;
  try { data = await request.json(); } catch { return json({ ok: false, msg: "Bad request." }, 400); }
  if (!Array.isArray(data.texts)) return json({ ok: false, msg: "texts must be an array." }, 400);
  if (data.texts.length > TRANSLATE_MAX_TEXTS) {
    return json({ ok: false, msg: "At most " + TRANSLATE_MAX_TEXTS + " texts per request." }, 400);
  }

  const texts = data.texts.map(t => String(t == null ? "" : t).slice(0, TRANSLATE_MAX_CHARS));
  const translations = new Array(texts.length).fill("");

  // Indices with actual content — blanks never reach the model.
  const todo = [];
  texts.forEach((t, i) => { if (t.trim()) todo.push(i); });
  if (!todo.length) return json({ ok: true, translations });

  let failed = 0;
  for (let i = 0; i < todo.length; i += TRANSLATE_CHUNK) {
    const idx = todo.slice(i, i + TRANSLATE_CHUNK);
    const got = await translateChunk(idx.map(j => texts[j]), env, ctx);
    if (!got) { failed += idx.length; continue; }
    idx.forEach((j, k) => { translations[j] = got[k]; });
  }

  if (failed === todo.length) {
    return json({ ok: false, msg: "Translation failed - please try again." }, 502);
  }
  return json({ ok: true, translations, failed });
}

// POST /review-letter { text?, docUrl?, title?, name? } → { ok, cleanedText,
// wordCount, notes, needsManual }. Runs a copyedit pass over a submitted
// Letter to the Editor: fixes spelling/grammar/completeness WITHOUT changing
// the writer's views, and returns a clean word count. Called at submit time
// by /submit-letter.html so the admin review desk shows a polished draft.
//   - typed letter  → review the text directly
//   - .txt upload    → fetch + review
//   - .pdf upload    → Claude reads the PDF (document block) + reviews
//   - other docs     → needsManual:true (admin reviews the file by hand)
// Best-effort: any failure returns needsManual so the submission is never lost.
const LETTER_SYS = "You are copyediting a reader's Letter to the Editor for a "
  + "community news site in the Telluride, Colorado region. Fix spelling, grammar, "
  + "punctuation, and obvious typos, and lightly smooth wording ONLY where needed "
  + "for clarity or completeness of thought. You MUST NOT change the writer's "
  + "opinions, arguments, claims, tone, or meaning — preserve their voice and views "
  + "exactly. Do not add new points or remove their points. Return ONLY minified "
  + "JSON, no preamble, no markdown: {\"cleanedText\":\"<the corrected letter as "
  + "plain text, paragraphs separated by \\n\\n>\",\"notes\":\"<one short line on what "
  + "you changed, or 'No changes needed'>\"}.";

function countWords(s) { s = String(s || "").trim(); return s ? s.split(/\s+/).filter(Boolean).length : 0; }
function isOurStorageUrl(u) {
  try { const h = new URL(u).hostname.toLowerCase();
    return h === "firebasestorage.googleapis.com" || h.endsWith(".firebasestorage.app") || h === "storage.googleapis.com";
  } catch { return false; }
}
function parseFirstJson(s) {
  const t = String(s || "");
  const i = t.indexOf("{"), j = t.lastIndexOf("}");
  if (i === -1 || j <= i) return null;
  try { return JSON.parse(t.slice(i, j + 1)); } catch { return null; }
}

async function handleReviewLetter(request, env, ctx) {
  const cors = profileCorsHeaders(request.headers.get("Origin") || "");
  const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: cors });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ ok: false, msg: "POST only" }, 405);
  // Never block the submission: if the reviewer is unconfigured, ask the
  // client to store the letter and flag it for manual review.
  if (!env.ANTHROPIC_API_KEY) return json({ ok: true, needsManual: true, cleanedText: "", wordCount: 0, notes: "" });

  let data;
  try { data = await request.json(); } catch { return json({ ok: false, msg: "Bad request." }, 400); }
  const text = String(data.text || "").trim();
  const docUrl = String(data.docUrl || "").trim();

  // Build the Claude message content: prefer typed text; else a supported doc.
  let content = null, manual = false;
  if (text) {
    content = [{ type: "text", text: "Copyedit this Letter to the Editor:\n\n" + text.slice(0, 20000) }];
  } else if (docUrl && isOurStorageUrl(docUrl)) {
    const lower = docUrl.toLowerCase();
    if (/\.txt(\?|$)/.test(lower)) {
      let raw = "";
      try { const r = await fetch(docUrl); if (r.ok) raw = (await r.text()).slice(0, 20000); } catch {}
      if (raw.trim()) content = [{ type: "text", text: "Copyedit this Letter to the Editor:\n\n" + raw }];
      else manual = true;
    } else if (/\.pdf(\?|$)/.test(lower)) {
      content = [
        { type: "document", source: { type: "url", url: docUrl } },
        { type: "text", text: "Extract the letter text from this document, then apply the copyedit rules." },
      ];
    } else {
      manual = true;   // .docx/.rtf/.odt — no reliable in-Worker extraction
    }
  } else {
    manual = true;
  }
  if (manual || !content) return json({ ok: true, needsManual: true, cleanedText: "", wordCount: 0, notes: "" });

  let resp;
  try {
    resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: "claude-opus-4-8", max_tokens: 2500, system: LETTER_SYS, messages: [{ role: "user", content }] }),
    });
  } catch (e) {
    return json({ ok: true, needsManual: true, cleanedText: "", wordCount: 0, notes: "" });
  }
  if (!resp.ok) return json({ ok: true, needsManual: true, cleanedText: "", wordCount: 0, notes: "" });
  const out = await resp.json().catch(() => ({}));
  if (ctx) ctx.waitUntil(recordAiUsage(env, "review-letter", "claude-opus-4-8", out));
  const raw = (out.content || []).filter(b => b && b.type === "text").map(b => b.text).join("").trim();
  const parsed = parseFirstJson(raw);
  const cleaned = parsed && typeof parsed.cleanedText === "string" ? parsed.cleanedText.trim() : "";
  if (!cleaned) return json({ ok: true, needsManual: true, cleanedText: "", wordCount: countWords(text), notes: "" });
  return json({ ok: true, needsManual: false, cleanedText: cleaned, wordCount: countWords(cleaned), notes: (parsed.notes || "").toString().slice(0, 300) });
}

// ════════════════════ HUB-BUB POST MODERATION ════════════════════
// /moderate  — POST {postId,title,body,authorName}. Claude judges the post; if
//   it's a personal attack/harassment/threat/slur (NOT mere criticism of
//   policy/officials), email info@ with one-click Accept/Deny links back to
//   /moderation-action. Reuses ANTHROPIC_API_KEY. Best-effort: returns ok even
//   when nothing is configured, so a flag never blocks posting.
// /moderation-action — GET from the emailed buttons. HMAC-verified. "deny"
//   deletes the post from Firestore via the FIREBASE_SERVICE_ACCOUNT secret.
const MOD_PROJECT = "telluride-gov-hub";
const MOD_RECIPIENT = "info@livabletelluride.org";

function b64url(buf) {
  let s = ""; const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
// HMAC key derived from a stable secret (no extra secret to manage). The
// Accept/Deny links are unforgeable because only the Worker holds this seed.
async function modHmacKey(env) {
  // Seed from a STABLE secret only — NOT FIREBASE_SERVICE_ACCOUNT, so adding or
  // rotating that key doesn't invalidate outstanding Accept/Deny links.
  const seed = (env.MODERATION_SECRET || env.ANTHROPIC_API_KEY || "fallback") + "|hubbub-moderation-v1";
  return crypto.subtle.importKey("raw", new TextEncoder().encode(seed),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function modSign(env, payload) {
  const key = await modHmacKey(env);
  return b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
}

function modEmailHtml(o) {
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1a2e29">
  <div style="background:#21443c;color:#fff;padding:18px 22px;border-radius:8px 8px 0 0">
    <div style="font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#e7b24a">Hub-Bub moderation</div>
    <div style="font-size:18px;font-weight:700;margin-top:3px">A post was flagged for review</div></div>
  <div style="border:1px solid #e6e9e6;border-top:0;border-radius:0 0 8px 8px;padding:20px 22px">
    <p style="margin:0 0 4px;font-size:13px;color:#7a8a85">Reason: <strong style="color:#a8401f">${esc(o.reason || "possible personal attack")}</strong>${o.severity ? " (" + esc(o.severity) + ")" : ""}</p>
    <p style="margin:14px 0 4px;font-size:12px;color:#7a8a85;text-transform:uppercase;letter-spacing:.06em">Posted by ${esc(o.author)}</p>
    <div style="font-weight:700;font-size:16px;margin:2px 0 8px">${esc(o.title)}</div>
    <div style="font-size:14px;line-height:1.6;color:#41514b;white-space:pre-wrap;background:#f7faf8;border:1px solid #eef1ee;border-radius:8px;padding:12px 14px">${esc(o.body)}</div>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 6px"><tr>
      <td style="padding-right:10px"><a href="${o.acceptUrl}" style="display:inline-block;background:#e7efe9;color:#21443c;font-weight:700;font-size:14px;text-decoration:none;padding:11px 22px;border-radius:8px">&#10003; Accept (keep)</a></td>
      <td><a href="${o.denyUrl}" style="display:inline-block;background:#a8401f;color:#fff;font-weight:700;font-size:14px;text-decoration:none;padding:11px 22px;border-radius:8px">&#10007; Deny (remove)</a></td>
    </tr></table>
    <p style="font-size:12px;color:#9aa7a1;margin-top:10px">&ldquo;Deny&rdquo; deletes the post immediately. Links expire in 7 days.</p>
  </div></div>`;
}

async function handleModerate(request, env, ctx) {
  const cors = profileCorsHeaders(request.headers.get("Origin") || "");
  const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: cors });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ ok: false }, 405);
  if (!env.ANTHROPIC_API_KEY) return json({ ok: true, skipped: "no anthropic key" });

  let d; try { d = await request.json(); } catch { return json({ ok: false }, 400); }
  const postId = String(d.postId || "").trim();
  const title = String(d.title || "").slice(0, 300);
  const body = String(d.body || "").slice(0, 4000);
  const author = String(d.authorName || "a neighbor").slice(0, 80);
  if (!postId || !body) return json({ ok: true, skipped: "missing fields" });

  const sys = "You are a content-moderation assistant for a small-town civic forum in Telluride, Colorado. "
    + "Neighbors discuss local government, housing, land use, and events. Vigorous criticism of policies, public officials, "
    + "decisions, and institutions is WELCOME and must NOT be flagged, even when blunt or angry. "
    + "Flag a post ONLY if it contains a personal attack on a private individual, harassment, threats of violence, "
    + "slurs or hate toward a protected group, or doxxing (sharing private personal info). "
    + "Respond with ONLY a compact JSON object and nothing else: "
    + "{\"flag\": true|false, \"reason\": \"<=8 words\", \"severity\": \"low|medium|high\"}.";
  let verdict = { flag: false };
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: "claude-opus-4-8", max_tokens: 150, system: sys,
        messages: [{ role: "user", content: "POST TITLE: " + title + "\n\nPOST BODY:\n" + body }] }),
    });
    const out = await r.json();
    if (ctx) ctx.waitUntil(recordAiUsage(env, "moderate", "claude-opus-4-8", out));
    const txt = (out.content || []).filter(b => b && b.type === "text").map(b => b.text).join("");
    const m = txt.match(/\{[\s\S]*\}/);
    if (m) verdict = JSON.parse(m[0]);
  } catch (e) { return json({ ok: false, msg: "classify failed" }); }

  if (!verdict.flag) return json({ ok: true, flagged: false });

  const exp = Date.now() + 7 * 24 * 3600 * 1000;
  const origin = new URL(request.url).origin;
  const mkLink = async (action) => {
    const sig = await modSign(env, postId + "|" + action + "|" + exp);
    return origin + "/moderation-action?id=" + encodeURIComponent(postId) + "&a=" + action + "&exp=" + exp + "&sig=" + sig;
  };
  const html = modEmailHtml({
    title, body, author, reason: verdict.reason, severity: verdict.severity,
    acceptUrl: await mkLink("accept"), denyUrl: await mkLink("deny"),
  });

  if (env.MAIL_RELAY_URL) {
    try {
      await fetch(env.MAIL_RELAY_URL, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "moderation", to: MOD_RECIPIENT, subject: "⚠️ Hub-Bub post flagged for review", html, secret: env.MAIL_RELAY_SECRET || "" }) });
    } catch (e) { /* email best-effort */ }
  }
  return json({ ok: true, flagged: true });
}

// Service-account → Google OAuth token → Firestore REST (per-isolate token cache)
function pemToPkcs8(pem) {
  const b64 = String(pem).replace(/-----BEGIN [^-]+-----/, "").replace(/-----END [^-]+-----/, "").replace(/\\n/g, "").replace(/\s+/g, "");
  const bin = atob(b64); const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}
// Pull the FIRST complete, brace-balanced {…} object out of a string, ignoring
// anything before or after it (handles a duplicate paste or trailing text).
// String-aware so braces inside JSON string values don't fool the depth count.
function firstJsonObject(s) {
  const start = s.indexOf("{");
  if (start < 0) return s;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}") { depth--; if (depth === 0) return s.slice(start, i + 1); }
  }
  return s.slice(start);
}
// Parse FIREBASE_SERVICE_ACCOUNT tolerantly: strip a BOM, then take just the
// first complete {…} object (so stray/duplicate content around it is ignored).
// Throws a clear, non-sensitive error if it still isn't valid JSON.
function getServiceAccount(env) {
  const raw = firstJsonObject((env.FIREBASE_SERVICE_ACCOUNT || "").replace(/^﻿/, "").trim());
  try { return JSON.parse(raw); }
  catch (e) { throw new Error("FIREBASE_SERVICE_ACCOUNT isn't valid JSON (" + String(e.message || "").slice(0, 50) + "). Re-paste the entire .json file as the secret."); }
}
let _gToken = null, _gTokenExp = 0;
async function googleAccessToken(env, scope) {
  if (_gToken && Date.now() < _gTokenExp - 60000) return _gToken;
  const sa = getServiceAccount(env);
  const now = Math.floor(Date.now() / 1000);
  const enc = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const signingInput = enc({ alg: "RS256", typ: "JWT" }) + "." +
    enc({ iss: sa.client_email, scope, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const key = await crypto.subtle.importKey("pkcs8", pemToPkcs8(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = b64url(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput)));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=" + signingInput + "." + sig,
  });
  const j = await r.json();
  if (!j.access_token) throw new Error("token: " + (j.error_description || j.error || "unknown"));
  _gToken = j.access_token; _gTokenExp = Date.now() + (j.expires_in || 3600) * 1000;
  return _gToken;
}
async function firestoreDelete(env, docPath) {
  const sa = getServiceAccount(env);
  const token = await googleAccessToken(env, "https://www.googleapis.com/auth/datastore");
  const url = "https://firestore.googleapis.com/v1/projects/" + (sa.project_id || MOD_PROJECT) +
    "/databases/(default)/documents/" + docPath;
  const r = await fetch(url, { method: "DELETE", headers: { Authorization: "Bearer " + token } });
  if (!r.ok) throw new Error("firestore " + r.status + " " + (await r.text().catch(() => "")).slice(0, 120));
}

async function handleModerationAction(request, env) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") || "", a = url.searchParams.get("a") || "";
  const exp = url.searchParams.get("exp") || "", sig = url.searchParams.get("sig") || "";
  const page = (title, msg) => new Response(
    "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>" +
    "<body style='font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;margin:60px auto;padding:0 24px;color:#1a2e29'>" +
    "<h2 style='color:#21443c'>" + title + "</h2><p style='font-size:16px;line-height:1.6;color:#41514b'>" + msg + "</p>" +
    "<p style='margin-top:24px'><a href='https://livabletelluride.org/hub-bub.html' style='color:#2f7a5f'>Open Hub-Bub &rarr;</a></p></body>",
    { headers: { "Content-Type": "text/html; charset=utf-8" } });
  if (!id || !a || !exp || !sig) return page("Invalid link", "This moderation link is missing information.");
  if (Date.now() > Number(exp)) return page("Link expired", "This moderation link has expired. Open Hub-Bub to moderate directly.");
  if ((await modSign(env, id + "|" + a + "|" + exp)) !== sig) return page("Invalid link", "This moderation link couldn't be verified.");
  if (a === "accept") return page("Post kept", "No action taken — the post stays published. Thanks for reviewing.");
  if (a === "deny") {
    if (!env.FIREBASE_SERVICE_ACCOUNT) return page("Not configured yet", "Post removal isn't set up yet (missing FIREBASE_SERVICE_ACCOUNT). You can remove the post directly in Hub-Bub.");
    try { await firestoreDelete(env, "posts/" + id); return page("Post removed", "The flagged post has been deleted from Hub-Bub."); }
    catch (e) { return page("Couldn't remove it", "Deletion failed: " + String((e && e.message) || e).slice(0, 140) + ". You can remove it directly in Hub-Bub."); }
  }
  return page("Unknown action", "That action isn't recognized.");
}

// (The EDITORIAL and PULSE sections that lived here were retired 2026-07-22
//  per Morgan — never activated; see git history for the full implementation.)

// ════════════════════ PLAN PAGE COMMENTS ════════════════════
// Shared comments for /plan/ (Community Discussion). No accounts and no names:
// a visitor gives an email address, and EVERY comment or reply is confirmed
// from an email that quotes it back (Morgan, 2026-12-21). An address alone
// proves nothing, so there is no "already verified" shortcut.
//
//   POST /plan-comment          {email, body, site, proposal, topic, stance,
//                                feature, parentId} → Claude checks the tone,
//                                the comment is stored as status:"pending" and
//                                the confirmation email goes out.
//   GET  /plan-comment-confirm  the emailed link. Shows the text and one button;
//                                nothing is published on GET, because mail
//                                scanners follow links in incoming mail.
//   POST /plan-comment-confirm  the button: publishes (or discards) it.
//   GET  /plan-comments         published comments, for the page.
//   POST /plan-comment-delete   {id, idToken} moderator removal. Only a Firebase
//                                sign-in as info@livabletelluride.org (verified)
//                                is accepted; the comment becomes status:"removed".
//   POST /plan-comment-agree    {id, on, kind} bumps the shared "Agree" (or
//                                "Same question") count, or "Disagree".
//
// A comment that reads as mean, or as aimed at a person rather than at a plan
// or a decision, is never posted as written. The email offers a reworded
// version instead; the writer posts that one or posts nothing.
//
// Storage is Firestore `plan_comments/{id}`, written only by this Worker's
// service account (the rules' catch-all denies browsers). Email addresses are
// kept on the record for the administrator and are never returned by
// /plan-comments.
const PC_COLLECTION = "plan_comments";
const PC_SITE = "https://livabletelluride.org/plan/discussion.html";
const PC_FROM = "Livable Telluride <news@news.livabletelluride.org>";
const PC_MAX = 900;
const PC_TTL_MS = 7 * 86400000;
const PC_SITES = ["shandoka", "carhenge", "both"];
const PC_PROPOSALS = ["Livable Telluride", "Town’s plans", "Both proposals"];
const PC_TOPICS = ["housing", "parking", "cost", "schedule", "engineering", "contract", "general"];
const PC_STANCES = ["Like", "Concern", "Suggestion", "Question"];
// Where the commenter lives: required on every comment and reply (Morgan, 2026-12-22).
const PC_LIVES = ["Telluride", "Mountain Village", "Lawson Hill", "Deep Creek and Down Valley", "San Miguel County", "Other"];
const PC_MODEL = "claude-opus-4-8";

const pcEsc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pcPick = (v, list, dflt) => (list.includes(v) ? v : dflt);

// ── Firestore REST (service account) ──
function pcFsBase(env) {
  const sa = getServiceAccount(env);
  return "https://firestore.googleapis.com/v1/projects/" + (sa.project_id || MOD_PROJECT) + "/databases/(default)/documents";
}
async function pcFs(env, path, init) {
  const token = await googleAccessToken(env, "https://www.googleapis.com/auth/datastore");
  const r = await fetch(pcFsBase(env) + path, {
    ...(init || {}),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", ...((init && init.headers) || {}) },
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("firestore " + r.status + " " + (await r.text().catch(() => "")).slice(0, 160));
  return r.json();
}
function pcEncode(o) {
  const f = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === null || v === undefined) continue;
    if (typeof v === "boolean") f[k] = { booleanValue: v };
    else if (typeof v === "number") f[k] = { integerValue: String(Math.round(v)) };
    else f[k] = { stringValue: String(v) };
  }
  return f;
}
function pcDecode(doc) {
  const o = {};
  for (const [k, v] of Object.entries((doc && doc.fields) || {})) {
    if ("stringValue" in v) o[k] = v.stringValue;
    else if ("integerValue" in v) o[k] = Number(v.integerValue);
    else if ("doubleValue" in v) o[k] = Number(v.doubleValue);
    else if ("booleanValue" in v) o[k] = v.booleanValue;
  }
  return o;
}
const pcGet = async (env, id) => { const d = await pcFs(env, "/" + PC_COLLECTION + "/" + id); return d ? pcDecode(d) : null; };
const pcCreate = (env, id, data) => pcFs(env, "/" + PC_COLLECTION + "/" + id, { method: "PATCH", body: JSON.stringify({ fields: pcEncode(data) }) });
const pcUpdate = (env, id, data) => pcFs(env,
  "/" + PC_COLLECTION + "/" + id + "?" + Object.keys(data).map(k => "updateMask.fieldPaths=" + encodeURIComponent(k)).join("&"),
  { method: "PATCH", body: JSON.stringify({ fields: pcEncode(data) }) });

// ── Daily caps (KV; skipped when the binding is absent) ──
async function pcOverLimit(env, bucket, max) {
  if (!env.AI_USAGE) return false;
  const key = "pc:" + new Date().toISOString().slice(0, 10) + ":" + bucket;
  try {
    const n = parseInt((await env.AI_USAGE.get(key)) || "0", 10) || 0;
    if (n >= max) return true;
    await env.AI_USAGE.put(key, String(n + 1), { expirationTtl: 2 * 86400 });
  } catch (e) { /* a counter problem never blocks a comment */ }
  return false;
}
async function pcHash(s) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return b64url(d).slice(0, 22);
}

// ── Tone check. Returns {flag, reason, alternative} or null if it couldn't run. ──
async function pcReview(env, ctx, body, name) {
  if (!env.ANTHROPIC_API_KEY) return null;
  const sys = "You review comments for a small-town public discussion page in Telluride, Colorado, about two housing and "
    + "parking proposals (Shandoka Lot L and Carhenge). Blunt disagreement with a plan, a design, a cost, a decision, the Town "
    + "as an institution, or a board acting as a body is welcome and must NOT be flagged, however strongly worded. "
    + "Flag a comment when it is mean (insults, name-calling, contempt, sarcasm meant to wound, threats, slurs), or when it is "
    + "aimed at a person: it criticises, blames, mocks or speculates about the motives or character of an identifiable "
    + "individual, whether named or pointed to by role (a council member, a staff member, a developer, an architect, a "
    + "neighbor, another commenter). Naming a person neutrally, for example to cite what they said or to ask them a question, "
    + "is fine. When you flag, write an alternative that keeps the writer's whole point, facts, requests and plain voice, at "
    + "about the same length, with the meanness removed and the criticism redirected from the person to the plan, decision or "
    + "action. If a display name is given and it is itself an insult, a slur or obscene, flag the comment and say so in the reason. "
    + "Do not add opinions, facts or politeness padding the writer did not express, and do not use dashes as "
    + "punctuation. Reply with ONLY a JSON object: {\"flag\": true|false, \"reason\": \"one plain sentence addressed to the "
    + "writer, 20 words or fewer, empty when not flagged\", \"alternative\": \"the reworded comment, empty when not flagged\"}.";
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: PC_MODEL, max_tokens: 900, system: sys,
        messages: [{ role: "user", content: (name ? "NAME THE WRITER WANTS SHOWN: " + name + "\n\n" : "") + "COMMENT:\n" + body }] }),
    });
    if (!r.ok) return null;
    const out = await r.json();
    if (ctx) ctx.waitUntil(recordAiUsage(env, "plan-comment", PC_MODEL, out));
    const txt = (out.content || []).filter(b => b && b.type === "text").map(b => b.text).join("");
    const v = parseFirstJson(txt);
    if (!v || typeof v.flag !== "boolean") return null;
    const alt = String(v.alternative || "").trim().slice(0, PC_MAX);
    if (v.flag && !alt) return null;
    return { flag: v.flag, reason: String(v.reason || "").trim().slice(0, 240), alternative: v.flag ? alt : "" };
  } catch (e) { return null; }
}

// ── Signed links ──
async function pcSign(env, id, exp) { return modSign(env, "plan-comment|" + id + "|" + exp); }
async function pcLink(env, request, id, exp) {
  return new URL(request.url).origin + "/plan-comment-confirm?id=" + encodeURIComponent(id) + "&exp=" + exp + "&sig=" + (await pcSign(env, id, exp));
}

// ── Email ──
function pcEmailHtml(o) {
  const quote = (t) => `<div style="border-left:4px solid #2f7a5f;background:#f4f7f4;padding:14px 18px;margin:12px 0 20px;font-size:17px;line-height:1.55;color:#1a2e29;white-space:pre-wrap">${pcEsc(t)}</div>`;
  const btn = (label) => `<a href="${pcEsc(o.link)}" style="display:inline-block;background:#21443c;color:#ffffff;text-decoration:none;font-weight:700;font-size:17px;padding:14px 26px;border-radius:8px">${label}</a>`;
  const where = pcEsc(o.where);
  const head = `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:580px;margin:0 auto;color:#1a2e29;font-size:16px;line-height:1.55">
  <div style="background:#21443c;color:#ffffff;padding:20px 24px;border-radius:8px 8px 0 0">
    <div style="font-size:16px;letter-spacing:.06em;text-transform:uppercase;color:#e7b24a">Livable Telluride Plan</div>
    <div style="font-size:21px;font-weight:700;margin-top:4px">${o.flagged ? "A suggested rewording of your " + o.kind : "Confirm your " + o.kind}</div></div>
  <div style="border:1px solid #e6e9e6;border-top:0;border-radius:0 0 8px 8px;padding:22px 24px">`;
  const as = `<p style="margin:0 0 18px">It will be shown as: <b>${o.name ? pcEsc(o.name) : "Community member (anonymous)"}</b></p>`;
  const foot = `<p style="font-size:16px;color:#41514b;margin:22px 0 0">Nothing is posted until you choose. Your email address is never shown on the site. If you did not write this, ignore this message and nothing will be posted. The link works for seven days.</p></div></div>`;
  if (!o.flagged) {
    return head + `<p style="margin:0 0 4px">You wrote this ${o.kind} in Community Discussion (${where}):</p>${quote(o.body)}${as}
    <p style="margin:0 0 18px">${btn("Review and post")}</p>` + foot;
  }
  return head + `<p style="margin:0 0 4px">You wrote this ${o.kind} in Community Discussion (${where}):</p>${quote(o.body)}
    <p style="margin:0 0 4px">We do not post comments that are harsh in tone or aimed at a person. ${pcEsc(o.reason)}</p>
    <p style="margin:14px 0 4px"><b>Here is a version that keeps your point:</b></p>${quote(o.alt)}${as}
    <p style="margin:0 0 18px">${btn("Accept or reject this version")}</p>
    <p style="margin:0">Accept it and it is posted. Reject it and nothing is posted; you are welcome to write a new comment.</p>` + foot;
}
async function pcSendEmail(env, to, subject, html) {
  const appKey = (env.CUSTOMERIO_APP_API_KEY || "").trim();
  if (!appKey) throw new Error("email not configured");
  const H = { Authorization: "Bearer " + appKey, "Content-Type": "application/json" };
  // A transactional send creates a Customer.io person for an address it has
  // never seen. Commenting is not a newsletter sign-up, so a NEW address is
  // created unsubscribed first; an existing person is left exactly as they are.
  try {
    const s = await fetch("https://api.customer.io/v1/customers?email=" + encodeURIComponent(to), { headers: H });
    const hits = s.ok ? ((await s.json()).results || []) : null;
    if (hits && !hits.length) await cioIdentify(env, to, { unsubscribed: true, source: "plan-comment" });
  } catch (e) { /* lookup is best-effort */ }
  const r = await fetch("https://api.customer.io/v1/send/email", {
    method: "POST", headers: H,
    body: JSON.stringify({ to, identifiers: { email: to }, from: PC_FROM, subject, body: html, send_to_unsubscribed: true, tracked: false }),
  });
  if (!r.ok) throw new Error("customer.io " + r.status + " " + (await r.text().catch(() => "")).slice(0, 160));
}

// ── POST /plan-comment ──
async function handlePlanComment(request, env, ctx) {
  const cors = profileCorsHeaders(request.headers.get("Origin") || "");
  const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: cors });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ ok: false }, 405);
  if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ ok: false, msg: "Comments are not set up yet." }, 503);

  let d; try { d = await request.json(); } catch { return json({ ok: false, msg: "We couldn't read that." }, 400); }
  const email = String((d && d.email) || "").trim().toLowerCase();
  const body = String((d && d.body) || "").replace(/\r\n/g, "\n").trim();
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email) || email.length > 200) return json({ ok: false, msg: "Enter a valid email address." }, 400);
  if (!body) return json({ ok: false, msg: "Write a comment first." }, 400);
  if (body.length > PC_MAX) return json({ ok: false, msg: "Comments are limited to " + PC_MAX + " characters." }, 400);
  // Display name: required. Do not tell people it can be a made-up name (Morgan, 2026-12-22).
  const name = String((d && d.name) || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!name) return json({ ok: false, msg: "Add a name to show with your comment." }, 400);
  const lives = PC_LIVES.includes(String((d && d.lives) || "")) ? String(d.lives) : "";
  if (!lives) return json({ ok: false, msg: "Choose where you live. If the choices are missing, reload the page." }, 400);
  if (d.website) return json({ ok: true }); // honeypot field: bots fill it, people never see it

  const parentId = /^[A-Za-z0-9_-]{8,40}$/.test(String(d.parentId || "")) ? String(d.parentId) : "";
  let parent = null;
  if (d.parentId) {
    parent = parentId ? await pcGet(env, parentId).catch(() => null) : null;
    if (!parent || parent.status !== "published" || parent.parentId) return json({ ok: false, msg: "That comment is no longer available to reply to." }, 400);
  }

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (await pcOverLimit(env, "e:" + (await pcHash(email)), 12) || await pcOverLimit(env, "i:" + (await pcHash(ip)), 30)) {
    return json({ ok: false, msg: "That's a lot of comments for one day. Please try again tomorrow." }, 429);
  }

  const verdict = await pcReview(env, ctx, body, name);
  if (!verdict) return json({ ok: false, msg: "We couldn't process your comment just now. Please try again in a few minutes." }, 503);

  const id = b64url(crypto.getRandomValues(new Uint8Array(15)));
  const now = Date.now(), exp = now + PC_TTL_MS;
  const rec = {
    status: "pending", email, name, lives, body, flagged: verdict.flag, alt: verdict.alternative, reason: verdict.reason,
    site: parent ? parent.site : pcPick(d.site, PC_SITES, "both"),
    proposal: parent ? parent.proposal : pcPick(d.proposal, PC_PROPOSALS, "Both proposals"),
    topic: parent ? parent.topic : pcPick(d.topic, PC_TOPICS, "general"),
    stance: parent ? "" : pcPick(d.stance, PC_STANCES, "Like"),
    feature: parent ? "" : String(d.feature || "").slice(0, 160),
    parentId, createdAt: now, expiresAt: exp, agrees: 0,
  };
  const kind = parent ? "reply" : "comment";
  const where = (rec.site === "shandoka" ? "Shandoka Lot L" : rec.site === "carhenge" ? "Carhenge" : "Both sites");
  try {
    await pcCreate(env, id, rec);
    await pcSendEmail(env, email,
      verdict.flag ? "A suggested rewording of your " + kind : "Confirm your " + kind + " on the Livable Telluride Plan",
      pcEmailHtml({ kind, where, name, body, flagged: verdict.flag, alt: verdict.alternative, reason: verdict.reason, link: await pcLink(env, request, id, exp) }));
  } catch (e) {
    return json({ ok: false, msg: "We couldn't send the confirmation email. Please check the address and try again." }, 502);
  }
  return json({ ok: true, flagged: verdict.flag });
}

// ── GET/POST /plan-comment-confirm ──
function pcPage(title, inner, lang = "en") {
  return new Response(
    "<!doctype html><html lang=" + lang + "><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>" +
    "<meta name=robots content=noindex><title>" + pcEsc(title) + " | Livable Telluride Plan</title>" +
    "<body style='font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:600px;margin:48px auto;padding:0 22px;color:#1a2e29;font-size:17px;line-height:1.6'>" +
    "<p style='font-size:16px;letter-spacing:.06em;text-transform:uppercase;color:#2f7a5f;font-weight:700;margin:0'>Livable Telluride Plan</p>" +
    "<h1 style='color:#21443c;font-size:28px;line-height:1.2;margin:6px 0 18px'>" + pcEsc(title) + "</h1>" + inner +
    "<p style='margin-top:30px'><a href='" + PC_SITE + "' style='color:#2f7a5f;font-size:17px'>" + (lang === "es" ? "Abrir la discusión comunitaria (en inglés)" : "Open Community Discussion") + " &rarr;</a></p></body></html>",
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
async function handlePlanCommentConfirm(request, env) {
  const url = new URL(request.url);
  const quote = (t) => "<div style='border-left:4px solid #2f7a5f;background:#f4f7f4;padding:14px 18px;margin:10px 0 20px;white-space:pre-wrap'>" + pcEsc(t) + "</div>";
  const btn = (a, label, primary) => "<button name=a value=" + a + " style='font:inherit;font-weight:700;cursor:pointer;padding:13px 24px;border-radius:8px;margin:0 10px 10px 0;" +
    (primary ? "background:#21443c;color:#fff;border:2px solid #21443c" : "background:#fff;color:#21443c;border:2px solid #9fb3ab") + "'>" + label + "</button>";
  let id = url.searchParams.get("id") || "", exp = url.searchParams.get("exp") || "", sig = url.searchParams.get("sig") || "", action = "";
  if (request.method === "POST") {
    const f = await request.formData().catch(() => null);
    if (f) { id = String(f.get("id") || ""); exp = String(f.get("exp") || ""); sig = String(f.get("sig") || ""); action = String(f.get("a") || ""); }
  } else if (request.method !== "GET") return new Response("Method Not Allowed", { status: 405 });

  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id) || !exp || !sig || (await pcSign(env, id, exp)) !== sig) {
    return pcPage("This link didn't work", "<p>The link is incomplete or has been changed. Open the confirmation email again and use its button.</p>");
  }
  let c;
  try { c = await pcGet(env, id); }
  catch (e) { return pcPage("Something went wrong", "<p>We couldn't load your comment. Please try the link again in a few minutes.</p>"); }
  if (!c) return pcPage("Comment not found", "<p>This comment is no longer waiting to be posted.</p>");
  const kind = c.parentId ? "reply" : "comment";
  const threadUrl = PC_SITE + "?site=" + encodeURIComponent(c.site || "both") + "&topic=" + encodeURIComponent(c.topic || "general") + "#thread-" + encodeURIComponent(c.parentId || id);
  if (c.status === "published") return pcPage("Already posted", "<p>Your " + kind + " is on the page.</p><p><a href='" + pcEsc(threadUrl) + "' style='color:#2f7a5f'>See it in the discussion &rarr;</a></p>");
  if (c.status !== "pending") return pcPage("Not posted", "<p>This " + kind + " was withdrawn, so nothing was posted. You are welcome to write a new one.</p>");
  if (Date.now() > Number(exp)) return pcPage("This link has expired", "<p>Confirmation links work for seven days. Please write your " + kind + " again.</p>");

  const shownAs = "<p style='margin:0 0 18px'>It will be shown as: <b>" + (c.name ? pcEsc(c.name) : "Community member (anonymous)") + "</b></p>";
  const hidden = "<input type=hidden name=id value='" + pcEsc(id) + "'><input type=hidden name=exp value='" + pcEsc(exp) + "'><input type=hidden name=sig value='" + pcEsc(sig) + "'>";
  if (request.method === "GET") {
    if (!c.flagged) {
      return pcPage("Post this " + kind + "?", "<p style='margin:0'>You wrote:</p>" + quote(c.body) + shownAs +
        "<form method=post>" + hidden + btn("post", "Post my " + kind, true) + btn("cancel", "Don't post it", false) + "</form>" +
        "<p style='color:#41514b'>Your email address is never shown.</p>");
    }
    return pcPage("Post the suggested version?", "<p style='margin:0'>You wrote:</p>" + quote(c.body) +
      "<p style='margin:0'>We do not post comments that are harsh in tone or aimed at a person. " + pcEsc(c.reason || "") + "</p>" +
      "<p style='margin:16px 0 0'><b>Suggested version:</b></p>" + quote(c.alt) + shownAs +
      "<form method=post>" + hidden + btn("alt", "Accept and post this version", true) + btn("cancel", "Reject, post nothing", false) + "</form>" +
      "<p style='color:#41514b'>Your email address is never shown.</p>");
  }

  // POST: the person pressed a button.
  try {
    if (action === "cancel") {
      await pcUpdate(env, id, { status: "withdrawn", decidedAt: Date.now() });
      return pcPage("Nothing was posted", "<p>Your " + kind + " was discarded. You are welcome to write a new one.</p>");
    }
    // A flagged comment can only ever be posted as the suggested version.
    if ((c.flagged && action === "alt") || (!c.flagged && action === "post")) {
      await pcUpdate(env, id, { status: "published", body: c.flagged ? c.alt : c.body, original: c.flagged ? c.body : "", publishedAt: Date.now() });
      return pcPage("Posted", "<p>Thank you. Your " + kind + " is now on the page.</p><p><a href='" + pcEsc(threadUrl) + "' style='color:#2f7a5f'>See it in the discussion &rarr;</a></p>");
    }
  } catch (e) {
    return pcPage("Something went wrong", "<p>We couldn't save that. Please use the link in your email again in a few minutes.</p>");
  }
  return pcPage("This link didn't work", "<p>Open the confirmation email again and use its button.</p>");
}

// ── GET /plan-comments ──
async function handlePlanComments(request, env) {
  const cors = { ...profileCorsHeaders(request.headers.get("Origin") || ""), "Access-Control-Allow-Methods": "GET, OPTIONS" };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (!env.FIREBASE_SERVICE_ACCOUNT) return new Response(JSON.stringify({ ok: true, posts: [] }), { headers: cors });
  try {
    const rows = await pcFs(env, ":runQuery", { method: "POST", body: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: PC_COLLECTION }],
      where: { fieldFilter: { field: { fieldPath: "status" }, op: "EQUAL", value: { stringValue: "published" } } },
      limit: 1000,
    } }) });
    const posts = (rows || []).filter(r => r.document).map(r => {
      const c = pcDecode(r.document);
      return { id: r.document.name.split("/").pop(), name: c.name || "", lives: c.lives || "", body: c.body || "", site: c.site, proposal: c.proposal, topic: c.topic,
        stance: c.stance || "", feature: c.feature || "", parentId: c.parentId || "", createdAt: c.publishedAt || c.createdAt || 0, agrees: c.agrees || 0, disagrees: c.disagrees || 0 };
    });
    return new Response(JSON.stringify({ ok: true, posts }), { headers: { ...cors, "Cache-Control": "public, max-age=20" } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, posts: [] }), { status: 502, headers: cors });
  }
}

// ── POST /plan-comment-delete ──
// The page only SHOWS the trash icon to a signed-in moderator; this is the check
// that counts. The email comes from the verified token, never from the request.
const PC_MODERATOR = "info@livabletelluride.org";
async function pcModeratorEmail(idToken) {
  try {
    const r = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + FIREBASE_API_KEY,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken }) });
    if (!r.ok) return null;
    const u = ((await r.json()).users || [])[0];
    return u && u.email && u.emailVerified === true ? String(u.email).toLowerCase() : null;
  } catch (_) { return null; }
}
async function handlePlanCommentDelete(request, env) {
  const cors = profileCorsHeaders(request.headers.get("Origin") || "");
  const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: cors });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ ok: false }, 405);
  let d; try { d = await request.json(); } catch { return json({ ok: false }, 400); }
  const id = String((d && d.id) || "");
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id)) return json({ ok: false, msg: "Unknown comment." }, 400);
  if (!d.idToken || (await pcModeratorEmail(String(d.idToken))) !== PC_MODERATOR) return json({ ok: false, msg: "Moderator sign-in required." }, 403);
  try {
    const c = await pcGet(env, id);
    if (!c) return json({ ok: false, msg: "Unknown comment." }, 404);
    await pcUpdate(env, id, { status: "removed", removedAt: Date.now() });
    return json({ ok: true });
  } catch (e) { return json({ ok: false, msg: "Couldn't remove it. Try again." }, 502); }
}

// ── POST /plan-comment-agree ──
async function handlePlanCommentAgree(request, env) {
  const cors = profileCorsHeaders(request.headers.get("Origin") || "");
  const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: cors });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ ok: false }, 405);
  let d; try { d = await request.json(); } catch { return json({ ok: false }, 400); }
  const id = String((d && d.id) || "");
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id) || !env.FIREBASE_SERVICE_ACCOUNT) return json({ ok: false }, 400);
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (await pcOverLimit(env, "a:" + (await pcHash(ip)), 200)) return json({ ok: false }, 429);
  try {
    const c = await pcGet(env, id);
    if (!c || c.status !== "published") return json({ ok: false }, 404);
    const on = d.on !== false;
    // "agrees" also counts "Same question" on question comments; "disagrees" is its own tally.
    const field = d.kind === "disagree" ? "disagrees" : "agrees";
    if (!on && !(c[field] > 0)) return json({ ok: true, [field]: 0 });
    const sa = getServiceAccount(env);
    const name = "projects/" + (sa.project_id || MOD_PROJECT) + "/databases/(default)/documents/" + PC_COLLECTION + "/" + id;
    await pcFs(env, ":commit", { method: "POST", body: JSON.stringify({ writes: [{ transform: { document: name,
      fieldTransforms: [{ fieldPath: field, increment: { integerValue: on ? "1" : "-1" } }] } }] }) });
    return json({ ok: true, [field]: Math.max(0, (c[field] || 0) + (on ? 1 : -1)) });
  } catch (e) { return json({ ok: false }, 502); }
}

// ════════════════════ PLAN SURVEY ════════════════════
// Answers from /plan/survey.html (Carhenge and Shandoka Lot L), 2026-12-26.
//
//   POST /plan-survey          {id, answers, order}. Anonymous answers are stored
//                               as status:"anonymous". Answers given with a name
//                               are stored as "pending" until the emailed link is
//                               confirmed, then become "verified".
//   GET  /plan-survey-confirm  the emailed link: shows one button, changes nothing
//                               (mail scanners follow links in incoming mail).
//   POST /plan-survey-confirm  the button. A person's earlier verified answers
//                               become "replaced", so each address counts once.
//   POST /plan-survey-results  {idToken} every response, for the info@ sign-in only.
//
// Stored in Firestore `plan_survey/{id}`, which browsers cannot read or write (the
// rules' catch-all). No IP address, or anything derived from one, is kept on a
// response; the daily caps use a separate counter that expires after two days.
const PS_COLLECTION = "plan_survey";
const PS_SCALES = ["b_housing", "b_intown", "b_parking", "b_cost", "car_fit_lt", "car_fit_town", "sh_fit_lt", "sh_fit_town"];
const PS_REQUIRED = ["lives", "age", "housing", "affordable_amount", "car_choice", "sh_parking", "support_carhenge", "support_shandoka", "identity"];
const PS_SINGLE = [...PS_REQUIRED, ...PS_SCALES, "years", "work", "travel", "affordable_support", "budget_first", "covenant_shandoka", "covenant_carhenge", "pk_days", "pk_where", "pk_time", "pk_full", "lang"];
const PS_MULTI = ["car_factors", "sh_factors", "pk_when", "pk_silverjack"];
const PS_POINTS = ["a_housing", "a_parking", "a_gondola", "a_wastewater", "a_parks_rec", "a_heritage_arts", "a_childcare_programs", "a_save_debt"];
const PS_TEXT = ["open_right", "open_worry", "open_bias"];

// Keeps only known questions, trims lengths; returns null when a required one is missing.
function psClean(a) {
  const o = {};
  if (!a || typeof a !== "object") return null;
  for (const k of PS_SINGLE) if (typeof a[k] === "string" && a[k].trim()) o[k] = a[k].trim().slice(0, 160);
  for (const k of PS_MULTI) {
    const l = [].concat(a[k] == null ? [] : a[k]).filter(v => typeof v === "string" && v.trim()).slice(0, 15).map(v => v.trim().slice(0, 160));
    if (l.length) o[k] = l;
  }
  for (const k of PS_TEXT) if (typeof a[k] === "string" && a[k].trim()) o[k] = a[k].replace(/\r\n/g, "\n").trim().slice(0, PC_MAX);
  const pts = PS_POINTS.map(k => Math.round(Number(a[k]) || 0));
  if (pts.every(n => n >= 0 && n <= 100) && pts.reduce((t, n) => t + n, 0) === 100) PS_POINTS.forEach((k, i) => { o[k] = pts[i]; });
  return PS_REQUIRED.every(k => o[k]) ? o : null;
}
const psGet = async (env, id) => { const d = await pcFs(env, "/" + PS_COLLECTION + "/" + id); return d ? pcDecode(d) : null; };
const psUpdate = (env, id, data) => pcFs(env,
  "/" + PS_COLLECTION + "/" + id + "?" + Object.keys(data).map(k => "updateMask.fieldPaths=" + k).join("&"),
  { method: "PATCH", body: JSON.stringify({ fields: pcEncode(data) }) });
const psSign = (env, id, exp) => modSign(env, "plan-survey|" + id + "|" + exp);

// Email and confirmation-page text, English and Spanish ("lang" on the response picks one).
const PS_MSG = {
  en: { subject: "Confirm your survey answers", hello: "Hello", ask: "Thank you for taking the Carhenge and Shandoka Lot L survey. Please confirm that these answers came from you, so they can be counted as verified.",
    button: "Confirm my answers", small: "The link works for seven days. If you did not take this survey, ignore this message and the answers will not be counted. Your email address is never shown or shared.",
    already: ["Already confirmed", "Your answers are counted as verified. Thank you."], replaced: ["Replaced by newer answers", "You confirmed a newer set of answers, and those are the ones we count."],
    expired: ["This link has expired", "Confirmation links work for seven days. You are welcome to take the survey again."], confirm: ["Confirm your survey answers", "Press the button to count your answers as verified. Your email address is never shown or shared."],
    done: ["Your answers are confirmed", "Thank you. Your answers are now counted as verified."] },
  es: { subject: "Confirme sus respuestas a la encuesta", hello: "Hola", ask: "Gracias por responder la encuesta sobre Carhenge y Shandoka Lote L. Por favor, confirme que estas respuestas son suyas para que podamos contarlas como verificadas.",
    button: "Confirmar mis respuestas", small: "El enlace funciona durante siete días. Si usted no respondió esta encuesta, ignore este mensaje y las respuestas no se contarán. Su correo electrónico nunca se muestra ni se comparte.",
    already: ["Ya confirmadas", "Sus respuestas se cuentan como verificadas. Gracias."], replaced: ["Reemplazadas por respuestas más recientes", "Usted confirmó otras respuestas más recientes, y esas son las que contamos."],
    expired: ["Este enlace ha vencido", "Los enlaces de confirmación funcionan durante siete días. Puede responder la encuesta otra vez si lo desea."], confirm: ["Confirme sus respuestas a la encuesta", "Presione el botón para que sus respuestas se cuenten como verificadas. Su correo electrónico nunca se muestra ni se comparte."],
    done: ["Sus respuestas están confirmadas", "Gracias. Sus respuestas ahora se cuentan como verificadas."] },
};
const psMsg = (answers) => PS_MSG[answers && answers.lang === "Spanish" ? "es" : "en"];

function psEmailHtml(name, link, m = PS_MSG.en) {
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:580px;margin:0 auto;color:#1a2e29;font-size:17px;line-height:1.55">
  <div style="background:#21443c;color:#ffffff;padding:20px 24px;border-radius:8px 8px 0 0">
    <div style="font-size:16px;letter-spacing:.06em;text-transform:uppercase;color:#e7b24a">Livable Telluride Plan</div>
    <div style="font-size:21px;font-weight:700;margin-top:4px">${m.subject}</div></div>
  <div style="border:1px solid #e6e9e6;border-top:0;border-radius:0 0 8px 8px;padding:22px 24px">
    <p style="margin:0 0 16px">${m.hello} ${pcEsc(name)},</p>
    <p style="margin:0 0 18px">${m.ask}</p>
    <p style="margin:0 0 18px"><a href="${pcEsc(link)}" style="display:inline-block;background:#21443c;color:#ffffff;text-decoration:none;font-weight:700;font-size:17px;padding:14px 26px;border-radius:8px">${m.button}</a></p>
    <p style="font-size:16px;color:#41514b;margin:22px 0 0">${m.small}</p>
  </div></div>`;
}

async function handlePlanSurvey(request, env) {
  const cors = profileCorsHeaders(request.headers.get("Origin") || "");
  const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: cors });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ ok: false }, 405);
  if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ ok: false, msg: "The survey is not taking answers yet." }, 503);
  const raw = await request.text().catch(() => "");
  let d; try { d = raw.length < 30000 ? JSON.parse(raw) : null; } catch { d = null; }
  if (!d) return json({ ok: false, msg: "We couldn't read your answers. Please try again." }, 400);
  if (d.website) return json({ ok: true }); // honeypot field: bots fill it, people never see it
  // The page makes the id once, so pressing Finish again after a dropped connection cannot count twice.
  const id = String(d.id || "");
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(id)) return json({ ok: false, msg: "Please reload the page and try again." }, 400);
  const answers = psClean(d.answers);
  if (!answers) return json({ ok: false, msg: "A required question is missing an answer." }, 400);
  const named = answers.identity === "With my name";
  if (!named && answers.identity !== "Anonymously") return json({ ok: false, msg: "Choose how to count your answers." }, 400);
  const name = named ? String(d.answers.name || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 80) : "";
  const email = named ? String(d.answers.email || "").trim().toLowerCase() : "";
  if (named && (!name || email.length > 200 || !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email))) return json({ ok: false, msg: "Enter your name and a valid email address." }, 400);

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (await pcOverLimit(env, "s:" + (await pcHash("survey|" + ip)), 40) || (named && await pcOverLimit(env, "se:" + (await pcHash("survey|" + email)), 6))) {
    return json({ ok: false, msg: "We've had a lot of answers from this connection today. Please try again tomorrow." }, 429);
  }
  const now = Date.now(), exp = now + PC_TTL_MS;
  const rec = {
    status: named ? "pending" : "anonymous", submittedAt: now, answers: JSON.stringify(answers),
    order: JSON.stringify(d.order && typeof d.order === "object" ? d.order : {}).slice(0, 6000),
    ...(named ? { name, email, quoteOk: d.answers.quote_ok === "yes", panelOk: d.answers.panel_ok === "yes" } : {}),
  };
  try {
    await pcFs(env, "/" + PS_COLLECTION + "/" + id + "?currentDocument.exists=false", { method: "PATCH", body: JSON.stringify({ fields: pcEncode(rec) }) });
  } catch (e) {
    if (!/^firestore (409|400) .*(ALREADY_EXISTS|already exists|FAILED_PRECONDITION)/is.test(String(e && e.message))) return json({ ok: false, msg: "We couldn't save your answers just now. They are still on this page. Please try again in a minute." }, 502);
    // Already saved by an earlier press. Only a named response still waiting on its email needs anything more.
    const old = await psGet(env, id).catch(() => null);
    if (!old) return json({ ok: false, msg: "We couldn't save your answers just now. Please try again in a minute." }, 502);
    if (old.status !== "pending") return json({ ok: true, pending: false });
    if (!named) return json({ ok: false, msg: "These answers were already saved with your name. Check your email for the link." }, 409);
    try { await psUpdate(env, id, rec); } catch (_) { return json({ ok: false, msg: "We couldn't save your answers just now. Please try again in a minute." }, 502); }
  }
  if (!named) return json({ ok: true, pending: false });
  try {
    const link = new URL(request.url).origin + "/plan-survey-confirm?id=" + id + "&exp=" + exp + "&sig=" + (await psSign(env, id, exp));
    const m = psMsg(answers);
    await pcSendEmail(env, email, m.subject, psEmailHtml(name, link, m));
  } catch (e) {
    return json({ ok: false, msg: "We couldn't send the confirmation email. Please check the address and press Finish again." }, 502);
  }
  return json({ ok: true, pending: true });
}

async function handlePlanSurveyConfirm(request, env) {
  const url = new URL(request.url);
  let id = url.searchParams.get("id") || "", exp = url.searchParams.get("exp") || "", sig = url.searchParams.get("sig") || "";
  if (request.method === "POST") {
    const f = await request.formData().catch(() => null);
    if (f) { id = String(f.get("id") || ""); exp = String(f.get("exp") || ""); sig = String(f.get("sig") || ""); }
  } else if (request.method !== "GET") return new Response("Method Not Allowed", { status: 405 });
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(id) || !exp || !sig || (await psSign(env, id, exp)) !== sig) {
    return pcPage("This link didn't work", "<p>The link is incomplete or has been changed. Open the confirmation email again and use its button.</p>");
  }
  try {
    const r = await psGet(env, id);
    if (!r) return pcPage("Answers not found", "<p>These answers are no longer waiting to be confirmed.</p>");
    let a; try { a = JSON.parse(r.answers); } catch (_) { a = null; }
    const m = psMsg(a), page = ([title, text], extra) => pcPage(title, "<p>" + text + "</p>" + (extra || ""), m === PS_MSG.es ? "es" : "en");
    if (r.status === "verified") return page(m.already);
    if (r.status !== "pending") return page(m.replaced);
    if (Date.now() > Number(exp)) return page(m.expired);
    if (request.method === "GET") {
      return page(m.confirm, "<form method=post>" +
        "<input type=hidden name=id value='" + pcEsc(id) + "'><input type=hidden name=exp value='" + pcEsc(exp) + "'><input type=hidden name=sig value='" + pcEsc(sig) + "'>" +
        "<button style='font:inherit;font-weight:700;cursor:pointer;padding:13px 24px;border-radius:8px;background:#21443c;color:#fff;border:2px solid #21443c'>" + m.button + "</button></form>");
    }
    const same = await pcFs(env, ":runQuery", { method: "POST", body: JSON.stringify({ structuredQuery: { from: [{ collectionId: PS_COLLECTION }],
      where: { fieldFilter: { field: { fieldPath: "email" }, op: "EQUAL", value: { stringValue: r.email } } }, limit: 50 } }) });
    await psUpdate(env, id, { status: "verified", confirmedAt: Date.now() });
    for (const x of same || []) {
      const other = x.document && x.document.name.split("/").pop();
      if (other && other !== id && pcDecode(x.document).status === "verified") await psUpdate(env, other, { status: "replaced" });
    }
    return page(m.done);
  } catch (e) {
    return pcPage("Something went wrong", "<p>We couldn't confirm your answers. Please use the link in your email again in a few minutes.</p>");
  }
}

async function handlePlanSurveyResults(request, env) {
  const cors = { ...profileCorsHeaders(request.headers.get("Origin") || ""), "Cache-Control": "no-store" };
  const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: cors });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ ok: false }, 405);
  let d; try { d = await request.json(); } catch { return json({ ok: false }, 400); }
  if (!d || !d.idToken || (await pcModeratorEmail(String(d.idToken))) !== PC_MODERATOR) return json({ ok: false, msg: "Sign-in required." }, 403);
  try {
    const rows = await pcFs(env, ":runQuery", { method: "POST", body: JSON.stringify({ structuredQuery: { from: [{ collectionId: PS_COLLECTION }], limit: 10000 } }) });
    const parse = (t) => { try { return JSON.parse(t); } catch (_) { return {}; } };
    return json({ ok: true, rows: (rows || []).filter(r => r.document).map(r => { const c = pcDecode(r.document); return { ...c, id: r.document.name.split("/").pop(), answers: parse(c.answers), order: parse(c.order) }; }) });
  } catch (e) { return json({ ok: false, msg: "Couldn't load the answers. Try again." }, 502); }
}

// ════════════════════════════════════════════════════════════════════════════
// Email the Town Council (ask-council.html), 2026-12-29. See docs/council-email.md
//   POST /council-email          {name, email, lives, subject, body}. Saved as
//                                pending; the writer is emailed a link.
//   GET  /council-email-confirm  the emailed link: shows the message and one
//                                button. Sends nothing (mail scanners open links).
//   POST /council-email-confirm  the button: sends it to the Town, once.
// CC_LIVE = false is TEST MODE: the final email goes only to CC_TEST_TO.
// ════════════════════════════════════════════════════════════════════════════
const CC_LIVE = false;
const CC_TEST_TO = "info@livabletelluride.org";
// Also listed in ask-council.html; change both together.
const CC_TO = ["terrico@telluride.gov", "elevin@telluride.gov", "ashleyvons@telluride.gov", "cdalton@telluride.gov",
  "denright@telluride.gov", "mstark@telluride.gov", "kpermakoff@telluride.gov", "zdohnal@telluride.gov"];
const CC_COLLECTION = "council_emails";
const CC_PAGE = "https://livabletelluride.org/ask-council.html";
const CC_ADDR = "news@news.livabletelluride.org";
const CC_BODY_MAX = 4000;
// Customer.io template "Site email - no unsubscribe link". Without it, Customer.io's default
// layout adds an Unsubscribe link and a mailing-list header to every message.
const CC_TEMPLATE = 2;
// The Town's copy is filed under this record, never the writer's, so nothing a recipient
// clicks can change a reader's own subscription.
const CC_PERSON = { id: "council-email-sender" };
const ccSign = (env, id, exp) => modSign(env, "council-email|" + id + "|" + exp);
// Customer.io runs Liquid over what we send, so braces from a visitor must never reach it as braces.
const ccEsc = (s) => pcEsc(s).replace(/\{/g, "&#123;").replace(/\}/g, "&#125;");
const ccLine = (s, max) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f\u2028\u2029<>{}"\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const ccWrap = (inner) => `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:620px;color:#1a2e29;font-size:17px;line-height:1.55">${inner}</div>`;

async function ccSend(env, msg) {
  const appKey = (env.CUSTOMERIO_APP_API_KEY || "").trim();
  if (!appKey) throw Object.assign(new Error("email not configured"), { rejected: true });
  const r = await fetch("https://api.customer.io/v1/send/email", {
    method: "POST", headers: { Authorization: "Bearer " + appKey, "Content-Type": "application/json" },
    body: JSON.stringify({ transactional_message_id: CC_TEMPLATE, send_to_unsubscribed: true, tracked: false, disable_message_retention: true, fake_bcc: false, ...msg }),
  });
  // rejected = Customer.io answered no, so nothing went out and it is safe to try again.
  if (!r.ok) throw Object.assign(new Error("customer.io " + r.status), { rejected: r.status < 500 });
}

function ccPage(title, inner, status) {
  return new Response("<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>" +
    "<meta name=robots content=noindex><title>" + pcEsc(title) + " | Livable Telluride</title>" +
    "<body style='font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:620px;margin:40px auto;padding:0 20px;color:#1a2e29;font-size:17px;line-height:1.6'>" +
    "<p style='color:#21443c;font-weight:700;margin:0'>Livable Telluride</p><h1 style='color:#21443c;font:700 30px/1.2 Georgia,serif;margin:6px 0 18px'>" + pcEsc(title) + "</h1>" + inner + "</body></html>",
    { status: status || 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY" } });
}

async function handleCouncilEmail(request, env) {
  const cors = profileCorsHeaders(request.headers.get("Origin") || "");
  const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: cors });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ ok: false }, 405);
  if (!env.FIREBASE_SERVICE_ACCOUNT) return json({ ok: false, msg: "Sending is not set up yet. Use Copy instead." }, 503);
  const raw = await request.text().catch(() => "");
  let d; try { d = raw.length < 20000 ? JSON.parse(raw) : null; } catch { d = null; }
  if (!d || typeof d !== "object") return json({ ok: false, msg: "We couldn't read that. Please try again." }, 400);
  if (d.website) return json({ ok: true }); // honeypot field: bots fill it, people never see it
  const name = ccLine(d.name, 60), email = String(d.email || "").trim().toLowerCase(), subject = ccLine(d.subject, 150);
  const body = String(d.body || "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim();
  const lives = PC_LIVES.includes(d.lives) ? d.lives : "";
  if (!name) return json({ ok: false, field: "name", msg: "Please add your name." }, 400);
  if (email.length > 200 || !/^[a-z0-9.!#$%&'*+\/=?^_`|~-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) return json({ ok: false, field: "email", msg: "Please enter a valid email address." }, 400);
  if (!lives) return json({ ok: false, field: "lives", msg: "Please choose where you live." }, 400);
  if (!subject) return json({ ok: false, field: "subject", msg: "Please add a subject." }, 400);
  if (!body) return json({ ok: false, field: "body", msg: "Please write your email first." }, 400);
  if (body.length > CC_BODY_MAX) return json({ ok: false, field: "body", msg: "Please keep your email under " + CC_BODY_MAX + " characters." }, 400);

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (await pcOverLimit(env, "ci:" + (await pcHash("council|" + ip)), 20) || await pcOverLimit(env, "ce:" + (await pcHash("council|" + email)), 4) || await pcOverLimit(env, "call", 500)) {
    return json({ ok: false, msg: "That is the limit for today. Use Copy to send it from your own email, or try again tomorrow." }, 429);
  }
  const id = crypto.randomUUID().replace(/-/g, ""), now = Date.now(), exp = now + PC_TTL_MS;
  try {
    await pcFs(env, "/" + CC_COLLECTION + "/" + id, { method: "PATCH", body: JSON.stringify({ fields: pcEncode({ status: "pending", name, email, lives, subject, body, createdAt: now, test: !CC_LIVE }) }) });
    // Writing to the Council is not a newsletter sign-up: a NEW address is created unsubscribed, anyone already known is left alone.
    try {
      const s = await fetch("https://api.customer.io/v1/customers?email=" + encodeURIComponent(email), { headers: { Authorization: "Bearer " + (env.CUSTOMERIO_APP_API_KEY || "").trim() } });
      const hits = s.ok ? ((await s.json()).results || []) : null;
      if (hits && !hits.length) await cioIdentify(env, email, { unsubscribed: true, source: "council-email" });
    } catch (e) { /* lookup is best-effort */ }
    const link = new URL(request.url).origin + "/council-email-confirm?id=" + id + "&exp=" + exp + "&sig=" + (await ccSign(env, id, exp));
    await ccSend(env, { to: email, identifiers: { email }, from: "Livable Telluride <" + CC_ADDR + ">", subject: "One more step: confirm your email to Town Council",
      body: ccWrap(`<p>Hello ${ccEsc(name)},</p><p>Your email to the Telluride Town Council and Town Manager is ready. <b>It has not been sent yet.</b></p>
<p style="margin:24px 0"><a href="${pcEsc(link)}" style="display:inline-block;background:#21443c;color:#ffffff;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:999px">Review and send</a></p>
<p>If you did not write this, ignore this message and nothing will be sent. The link works for seven days.</p>`) });
  } catch (e) {
    console.log("council-email", String(e && e.message).slice(0, 200));
    return json({ ok: false, msg: "We couldn't send the confirmation email just now. Please try again in a minute, or use Copy." }, 502);
  }
  return json({ ok: true });
}

async function handleCouncilEmailConfirm(request, env) {
  const url = new URL(request.url);
  let id = url.searchParams.get("id") || "", exp = url.searchParams.get("exp") || "", sig = url.searchParams.get("sig") || "";
  if (request.method === "POST") {
    const f = await request.formData().catch(() => null);
    if (f) { id = String(f.get("id") || ""); exp = String(f.get("exp") || ""); sig = String(f.get("sig") || ""); }
  } else if (request.method === "HEAD") return new Response(null, { status: 200 });
  else if (request.method !== "GET") return new Response("Method Not Allowed", { status: 405 });
  const back = "<p><a href='" + CC_PAGE + "' style='color:#21443c'>Write a new email</a></p>";
  if (!/^[a-f0-9]{32}$/.test(id) || !/^\d{13}$/.test(exp) || !sig || (await ccSign(env, id, exp)) !== sig) {
    return ccPage("This link didn't work", "<p>The link is incomplete or has been changed. Open the confirmation email again and use its button.</p>", 400);
  }
  const path = "/" + CC_COLLECTION + "/" + id;
  const set = (data, pre) => pcFs(env, path + "?" + Object.keys(data).map(k => "updateMask.fieldPaths=" + k).join("&") + (pre || ""), { method: "PATCH", body: JSON.stringify({ fields: pcEncode(data) }) });
  let doc, m;
  try { doc = await pcFs(env, path); } catch (e) { return ccPage("Something went wrong", "<p>We couldn't load your email. Please try the link again in a few minutes.</p>", 502); }
  if (!doc) return ccPage("Email not found", "<p>This email is no longer waiting to be sent.</p>" + back, 404);
  m = pcDecode(doc);
  if (m.status === "sent") return ccPage("Already sent", "<p>Your email has been sent. There is nothing more to do.</p>");
  if (m.status !== "pending") return ccPage("Already being sent", "<p>We are already handling this email. If no copy reaches you within an hour, please write to info@livabletelluride.org.</p>");
  // Written during testing and confirmed after launch (or the reverse): never send it.
  if (m.test !== !CC_LIVE) return ccPage("This link has expired", back, 410);
  if (Date.now() > Number(exp)) return ccPage("This link has expired", "<p>Confirmation links work for seven days.</p>" + back, 410);
  if (request.method !== "POST") {
    return ccPage("Send this email?", (CC_LIVE ? "" : "<p style='background:#fff3d6;padding:10px 14px'><b>Test mode.</b> This will go only to Livable Telluride, not to the Town.</p>") +
      "<p>To all seven Town Council members and the Town Manager.<br>From: <b>" + pcEsc(m.name) + "</b> (" + pcEsc(m.email) + "), " + pcEsc(m.lives) + "<br>Subject: <b>" + pcEsc(m.subject) + "</b></p>" +
      "<div style='border:1px solid #d6ddd8;background:#f6f8f6;padding:16px 18px;margin:0 0 20px;white-space:pre-wrap;overflow-wrap:anywhere'>" + pcEsc(m.body) + "</div>" +
      "<form method=post action='/council-email-confirm'><input type=hidden name=id value='" + id + "'><input type=hidden name=exp value='" + exp + "'><input type=hidden name=sig value='" + pcEsc(sig) + "'>" +
      "<button style='font:inherit;font-weight:700;cursor:pointer;padding:13px 28px;border-radius:999px;background:#21443c;color:#fff;border:0'>Send my email</button></form>" +
      "<p>The Town can reply to you directly. Emails to the Town are generally public records.</p>");
  }
  // Claim it first, only if nobody has touched it since we read it, so a double click cannot send twice.
  try { await set({ status: "sending" }, "&currentDocument.updateTime=" + encodeURIComponent(doc.updateTime)); }
  catch (e) { return ccPage("Already being sent", "<p>Your email is being sent. A copy will come to you.</p>"); }
  try {
    await ccSend(env, {
      to: (CC_LIVE ? CC_TO : [CC_TEST_TO]).join(","), ...(CC_LIVE || m.email !== CC_TEST_TO ? { bcc: m.email } : {}), identifiers: CC_PERSON,
      from: "\"" + ccLine(m.name, 60).replace(/[,;:@()\[\]]/g, " ") + " via Livable Telluride\" <" + CC_ADDR + ">", reply_to: m.email,
      subject: (CC_LIVE ? "" : "[TEST] ") + ccLine(m.subject, 150),
      body: ccWrap(`<div>${ccEsc(m.body).replace(/\n/g, "<br>")}</div>
<p style="margin-top:28px;padding-top:14px;border-top:1px solid #d6ddd8;font-size:16px;color:#4f5a54">From ${ccEsc(m.name)}, ${ccEsc(m.email)}. Lives in: ${ccEsc(m.lives)}.<br>Sent through livabletelluride.org after the writer confirmed this email address. Replies go to the writer.</p>`),
    });
  } catch (e) {
    console.log("council-email send", String(e && e.message).slice(0, 200));
    if (e && e.rejected) {
      try { await set({ status: "pending" }); } catch (_) { /* stays "sending"; the page then says to write to us */ }
      return ccPage("Not sent yet", "<p>We couldn't send your email just now. Please use the link in your confirmation email again in a few minutes.</p>", 502);
    }
    return ccPage("We're not sure it went", "<p>The connection dropped while we were sending. If no copy reaches you within an hour, please write to info@livabletelluride.org.</p>", 502);
  }
  try { await set({ status: "sent", sentAt: Date.now() }); } catch (e) { /* it went out; "sending" still blocks a second send */ }
  return ccPage(CC_LIVE ? "Sent. Thank you." : "Test sent", CC_LIVE ? "<p>Your email is on its way to all seven Town Council members and the Town Manager. A copy is coming to you.</p>" : "<p>The test went only to Livable Telluride, with a copy to you.</p>");
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/update-profile") {
      return handleUpdateProfile(request, env);
    }
    if (url.pathname === "/profile-read") {
      return handleProfileRead(request, env);
    }
    if (url.pathname === "/interests") {
      return handleInterests(request, env);
    }
    if (url.pathname === "/summarize-flyer") {
      return handleSummarizeFlyer(request, env, ctx);
    }
    if (url.pathname === "/translate-survey") {
      return handleTranslateSurvey(request, env, ctx);
    }
    if (url.pathname === "/review-letter") {
      return handleReviewLetter(request, env, ctx);
    }
    if (url.pathname === "/moderate") {
      return handleModerate(request, env, ctx);
    }
    if (url.pathname === "/moderation-action") {
      return handleModerationAction(request, env);
    }
    if (url.pathname === "/plan-comment") {
      return handlePlanComment(request, env, ctx);
    }
    if (url.pathname === "/plan-comment-confirm") {
      return handlePlanCommentConfirm(request, env);
    }
    if (url.pathname === "/plan-comments") {
      return handlePlanComments(request, env);
    }
    if (url.pathname === "/plan-comment-delete") {
      return handlePlanCommentDelete(request, env);
    }
    if (url.pathname === "/plan-comment-agree") {
      return handlePlanCommentAgree(request, env);
    }
    if (url.pathname === "/council-email") {
      return handleCouncilEmail(request, env);
    }
    if (url.pathname === "/council-email-confirm") {
      return handleCouncilEmailConfirm(request, env);
    }
    if (url.pathname === "/plan-survey") {
      return handlePlanSurvey(request, env);
    }
    if (url.pathname === "/plan-survey-confirm") {
      return handlePlanSurveyConfirm(request, env);
    }
    if (url.pathname === "/plan-survey-results") {
      return handlePlanSurveyResults(request, env);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405 });
    }
    if (url.pathname === "/health") {
      return Response.json({ ok: true, version: VERSION, allowed: ALLOWED_HOSTS });
    }
    if (url.pathname === "/ai-usage") {
      return handleAiUsage(request, env);
    }
    if (url.pathname === "/og") {
      // Open-Graph extractor for Hub-Bub link previews. It legitimately needs to
      // fetch arbitrary user-pasted URLs, so it can't use the proxy allow-list —
      // instead it blocks private/loopback/link-local targets (SSRF guard) and
      // scopes CORS to our own site so the endpoint can't be used as an
      // anonymous cross-origin fetch amplifier.
      const corsH = { ...profileCorsHeaders(request.headers.get("Origin") || ""), "Access-Control-Allow-Methods": "GET, OPTIONS" };
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsH });
      const targetUrl = url.searchParams.get("url");
      if (!targetUrl) return new Response(JSON.stringify({ error: "No url param" }), { status: 400, headers: corsH });
      if (!isPublicHttpUrl(targetUrl)) {
        return new Response(JSON.stringify({ error: "URL not allowed" }), { status: 400, headers: corsH });
      }
      try {
        const resp = await fetch(targetUrl, {
          headers: { "User-Agent": REAL_UA, "Accept": "text/html,application/xhtml+xml,*/*;q=0.8" },
          redirect: "follow",
          cf: { cacheTtl: 3600, cacheEverything: true },
        });
        const html = await resp.text();
        function metaContent(patterns) {
          for (const re of patterns) { const m = html.match(re); if (m) return m[1].trim(); }
          return null;
        }
        const imageUrl = metaContent([
          /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
          /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i,
          /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i,
          /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i,
        ]);
        const title = metaContent([
          /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
          /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i,
          /<title[^>]*>([^<]+)<\/title>/i,
        ]);
        const description = metaContent([
          /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i,
          /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i,
        ]);
        return new Response(
          JSON.stringify({ imageUrl: imageUrl || null, title: title || null, description: description || null }),
          { status: 200, headers: { ...corsH, "Cache-Control": "public, max-age=3600" } }
        );
      } catch (err) {
        return new Response(JSON.stringify({ error: "Fetch failed", detail: String(err) }), { status: 502, headers: corsH });
      }
    }
    if (url.pathname === "/proxy") {
      return handleProxy(request, url, env);
    }
    return new Response("Not Found", { status: 404 });
  },
};
