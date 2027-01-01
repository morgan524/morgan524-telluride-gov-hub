// Source verification for the daily content review (Morgan, 2027-01-01).
//
// The rest of content-review.js checks the site's data against ITSELF:
// duplicates, bad dates, feeds that disagree with each other. None of that
// catches a listing that is wrong in its only source, or one the organizer
// changed or cancelled after we scraped it. These three checks go back to the
// source once a day:
//
//   checkEventSources   — opens each upcoming event's own page and compares
//                         the date, start time and venue with what we list.
//   checkMeetingSources — compares each Gov Hub meeting in the next two weeks
//                         with the body's own calendar page or API.
//   checkDeepDives      — reads what has been reported since each deep dive
//                         was last edited and says what the page is missing.
//
// All three are REPORT-ONLY, like the rest of the review. Findings flow to the
// findings issue, and the non-Low ones to content-review-claude-fix.yml.
//
// Two rules keep the AI honest:
//   1. Every mismatch must carry `evidence`: a short quote copied from the
//      page. quoteFound() checks the quote really is on the page; a mismatch
//      without a real quote is reported as Low ("could not confirm"), never as
//      an error. A model that misreads a page cannot invent a High finding.
//   2. A page we could not read (blocked, empty, JavaScript-only) is
//      "not checked", never "wrong".

'use strict';

const fs = require('fs');
const path = require('path');
const { fetchUrl, htmlToText, callClaudeJson } = require('./scrape.js');
const { HAIKU, SONNET } = require('./claude-model.js');

const EVENT_WINDOW_DAYS = 14;     // how far ahead events are checked
const EVENT_PAGE_CAP = 110;       // distinct event pages opened per run
const EVENT_BATCH = 6;            // pages per Claude call
const EVENT_PAGE_CHARS = 8000;
const MEETING_WINDOW_DAYS = 14;
const MEETING_PAGE_CHARS = 30000;
const DEEP_DIVE_LOOKBACK_DAYS = 30;
const MIN_PAGE_CHARS = 200;       // less text than this = a shell page, unreadable

// ── small pure helpers (unit-tested) ──────────────────────────
const squash = (s) => String(s || '').toLowerCase().replace(/[‘’]/g, "'")
  .replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();

// Is the model's quote really on the page? Whitespace, case and curly quotes
// are ignored; anything under 6 characters is too short to prove anything.
function quoteFound(quote, pageText) {
  const q = squash(quote);
  if (q.length < 6) return false;
  return squash(pageText).includes(q);
}

function daysBetween(aIso, bIso) {
  return Math.round((Date.parse(bIso + 'T00:00:00Z') - Date.parse(aIso + 'T00:00:00Z')) / 86400000);
}
function addDays(iso, n) {
  return new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}

// "7:30 PM", "7pm", "19:30" → minutes after midnight; anything else → null.
function clockMinutes(str) {
  const m = String(str || '').trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?m?\.?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (h > 23 || min > 59) return null;
  if (m[3] === 'p' && h < 12) h += 12;
  if (m[3] === 'a' && h === 12) h = 0;
  return h * 60 + min;
}

// The model's verdict is only a lead. These deterministic rules decide whether
// a date or time "mismatch" is real (first run, 2027-01-01: most were not —
// a date range that included our date, a start time that matched ours, or a
// page time where we publish none).
//   date: real only if the page's own start/end dates exclude every date we list.
//   time: real only if we publish a time AND it differs from the page's by 15+ minutes.
//   `occurrences` are the page's own schema.org dates (jsonLdOccurrences): when
//   they include our date, or our date at our start time, the page agrees with us.
function confirmMismatch(verdict, answer, listings, when, pageText, occurrences = []) {
  if (verdict === 'date') {
    if (listings.some(l => occurrences.some(o => l.date >= o.date && l.date <= o.end))) return false;
    const start = String(answer.pageStartDate || '').slice(0, 10);
    const end = String(answer.pageEndDate || '').slice(0, 10) || start;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return false;               // page date not pinned down
    if (listings.some(l => l.date >= start && l.date <= end)) return false;
    // An opening date before ours with no end date is usually an exhibit or a
    // run still going: unconfirmed, not an error.
    if (!String(answer.pageEndDate || '').trim() && listings.every(l => l.date > start)) return 'soft';
    return true;
  }
  if (verdict === 'time') {
    const ours = clockMinutes((listings.find(l => l.date === when) || listings[0]).time);
    const theirs = clockMinutes(answer.pageStartTime);
    if (ours == null || theirs == null) return false;                     // we list no time, or theirs is unclear
    // The calendar's entry for our date gives our start time; a different hour
    // elsewhere on the page is standing text ("meets first Tuesdays at 6 p.m.").
    if (occurrences.some(o => o.date === when && o.minutes === ours)) return false;
    // "Bar Opens 6pm, Live Music 7-8:30pm": we list the show, not the doors.
    if (/\b(doors?|bar|opens?)\b/i.test(answer.evidence || '') && quotedStartTimes(answer.evidence).includes(ours)) return false;
    // Same, when the model quoted only the page's bare "Time 6pm" field: the
    // page itself says 6 is when doors or the bar open and ours is the show.
    for (const m of String(pageText || '').matchAll(/\b(?:doors?(?:\s+opens?)?|bar\s+opens?)(?:\s+at)?[\s:]*\d[^\n]{0,60}/gi)) {
      const [opens, ...later] = quotedStartTimes(m[0]);
      if (opens === theirs && later.includes(ours)) return false;
    }
    return Math.abs(ours - theirs) >= 15;
  }
  if (verdict === 'venue') {
    //   venue: real only if the distinctive words of OUR venue are nowhere on
    //   the page. "Wilkinson Public Library" vs the same library with its
    //   street address is the same place. A town-only listing proves nothing.
    const ours = (listings.find(l => l.date === when) || listings[0]).location || '';
    const generic = /^(the|and|room|center|centre|hall|house|building|street|avenue|blvd|road|telluride|mountain|village|ridgway|ouray|norwood|colorado|community|public|north|south|east|west)$/;
    const words = squash(ours).replace(/[^a-z0-9 ]/g, ' ').split(' ').filter(w => w.length >= 4 && !generic.test(w) && !/^\d+$/.test(w));
    if (!words.length) return false;
    const page = squash(pageText);
    return !words.some(w => page.includes(w));
  }
  return true;
}

// Start times in a short quote, as minutes after midnight. In "7-8:30pm" the
// first hour borrows its am/pm from the end of the range.
function quotedStartTimes(quote) {
  const re = /(\d{1,2}(?::\d{2})?)\s*([ap])?\.?(?:m\b\.?)?(?:\s*(?:-|–|—|to)\s*\d{1,2}(?::\d{2})?\s*([ap])\.?m\b\.?)?/gi;
  const out = [];
  for (const m of String(quote || '').matchAll(re)) {
    const half = m[2] || m[3];
    if (half) out.push(clockMinutes(`${m[1]} ${half}m`));
  }
  return out.filter(t => t != null);
}

// Every date the page's schema.org markup gives. A recurring Localist event
// lists one Event object per date, far past the excerpt jsonLdText() keeps:
// the 2027-01-01 "Winter Break ended Dec 24" finding was that cut-off.
function jsonLdOccurrences(html) {
  const out = [];
  const walk = (node) => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!node || typeof node !== 'object') return;
    if (node['@graph']) walk(node['@graph']);
    const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z)?)?/.exec(String(node.startDate || ''));
    if (!m || m[4]) return;   // a UTC instant is not a local date; leave it to the model
    const end = String(node.endDate || '').slice(0, 10);
    out.push({ date: m[1], end: /^\d{4}-\d{2}-\d{2}$/.test(end) && end > m[1] ? end : m[1],
      minutes: m[2] ? Number(m[2]) * 60 + Number(m[3]) : null });
  };
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of String(html).matchAll(re)) {
    try { walk(JSON.parse(m[1])); } catch (_) { /* malformed markup: no structured dates */ }
  }
  return out;
}

// schema.org Event markup states the date outright, so keep it in front of the
// page text (htmlToText drops <script> blocks).
function jsonLdText(html) {
  const out = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(String(html))) && out.length < 4) {
    const t = m[1].replace(/\s+/g, ' ').trim();
    if (/startDate|"Event"/i.test(t)) out.push(t.slice(0, 1500));
  }
  return out.join('\n');
}

// `title` lets a page with a long menu start near the event itself: if the
// title first appears deep in the text, the excerpt begins just before it.
function pageDigest(html, maxChars, title) {
  const ld = jsonLdText(html);
  const dates = [...new Set(jsonLdOccurrences(html).map(o => o.date))];
  let text = htmlToText(html);
  const needle = squash(title).slice(0, 24);
  if (needle.length >= 8) {
    const at = text.toLowerCase().replace(/[‘’]/g, "'").indexOf(needle);
    if (at > 1500) text = text.slice(at - 600);
  }
  return ((ld ? 'STRUCTURED DATA: ' + ld + '\n\n' : '') +
    (dates.length > 1 ? 'ALL DATES IN STRUCTURED DATA: ' + dates.slice(0, 60).join(', ') + '\n\n' : '') + text).slice(0, maxChars);
}

// Upcoming events grouped by the page they link to. A series page listed on
// five dates is opened once and all five dates are checked against it.
function groupEventsByPage(events, today, windowDays, cap) {
  const byHref = new Map();
  for (const e of events || []) {
    const href = String(e.href || '').trim();
    const date = String(e.date || '').slice(0, 10);
    if (!/^https?:\/\//i.test(href) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const d = daysBetween(today, date);
    if (d < 0 || d > windowDays) continue;
    if (/\.pdf($|\?)/i.test(href)) continue;
    if (href.includes('#')) continue;   // a #fragment into a script-built calendar (The Alibi): the fetched HTML never holds the event
    if (!byHref.has(href)) byHref.set(href, { href, title: e.title, source: e.source, listings: [] });
    byHref.get(href).listings.push({ date, time: e.time || '', location: e.location || '', town: e.town || '' });
  }
  const groups = [...byHref.values()];
  for (const g of groups) g.listings.sort((a, b) => a.date.localeCompare(b.date));
  groups.sort((a, b) => a.listings[0].date.localeCompare(b.listings[0].date));
  return { groups: groups.slice(0, cap), skipped: Math.max(0, groups.length - cap) };
}

// Trim an API's JSON list to the fields that say what is meeting and when.
function reduceApiList(json) {
  const list = Array.isArray(json) ? json : (json && (json.value || json.items || json.data)) || [];
  if (!Array.isArray(list)) return [];
  const keep = /^(name|title|eventname|meetingname|startdatetime|meetingdatetime|eventdate|date|time|eventnotice|categoryname|isdeleted|iscancelled|cancelled|status|location)$/i;
  return list.map(item => {
    const o = {};
    for (const [k, v] of Object.entries(item || {})) {
      // CivicClerk: publishedFiles is the only honest sign an agenda is out
      // (its hasAgenda flag is true for every templated event).
      if (/^publishedfiles$/i.test(k) && Array.isArray(v)) {
        if (v.length) o.publishedFiles = v.map(f => `${f.type || '?'}: ${f.name || '?'}`).join(' | ').slice(0, 300);
        continue;
      }
      if (!keep.test(k)) continue;
      if (v == null || typeof v === 'object') continue;
      const s = String(v);
      if (s && s.length < 200) o[k] = s;
    }
    return o;
  }).filter(o => Object.keys(o).length);
}

function fillProbeUrl(url, today) {
  return String(url)
    .replace(/\{today\}/g, today)
    .replace(/\{plus30\}/g, addDays(today, 30))
    .replace(/\{year\}/g, today.slice(0, 4));
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      try { out[i] = await fn(items[i], i); } catch (e) { out[i] = { error: e.message }; }
    }
  }));
  return out;
}

function readJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return fallback; }
}

// ══════════════════════════════════════════════════════════════
// 1. EVENTS — each upcoming event against its own page
// ══════════════════════════════════════════════════════════════
const EVENT_SYSTEM =
  'You check a community events calendar against the organizers\' own web pages. ' +
  'Be literal and conservative. Report a problem only when the page plainly states something different. ' +
  'Answer with JSON only.';

function eventPrompt(today, batch) {
  return `Today is ${today} (America/Denver). For each item below, "listing" is what our calendar shows and ` +
    `"page" is the text of the organizer's page the listing links to.\n\n` +
    `Decide one verdict per item:\n` +
    `- "ok": the page agrees with the listing, or does not contradict it. A recurring event ("every Tuesday"), ` +
    `a date range, or a multi-date run that includes our date is "ok". An exhibit or ongoing run that opened before our date ` +
    `is "ok" unless the page says it ended before our date. A page that gives no time or venue is "ok" for that field. ` +
    `If our listing has no time, never answer "time".\n` +
    `- "date": the page gives a different date for this same event and does not include ours.\n` +
    `- "time": same date, but the page gives a different START time (ignore end times; a difference under 10 minutes is "ok"; ` +
    `doors vs. show time is "ok").\n` +
    `- "venue": the page places the event at a DIFFERENT venue or in a different town. The same venue written with more or ` +
    `less detail (a street address added, "The" dropped) is "ok". If our venue is only a town name, answer "venue" only when ` +
    `the page puts the event in another town.\n` +
    `- "cancelled": the page says this event is cancelled, postponed or sold out and closed.\n` +
    `- "not_found": the page is about something else, is an error page, or no longer mentions this event.\n` +
    `- "unclear": the page text is too thin to tell.\n\n` +
    `Times on the page are local Mountain Time unless it says otherwise. If STRUCTURED DATA gives startDate with a UTC ` +
    `offset or Z, convert to Mountain Time before comparing.\n` +
    `For every verdict except "ok" and "unclear", "evidence" MUST be a short phrase copied character-for-character ` +
    `from the page (under 120 characters) that shows the difference. For "not_found" copy any phrase that shows what the page is.\n\n` +
    `Return a JSON array, one object per item: ` +
    `{"id":<id>,"verdict":"...","date":"<which of our dates is affected, YYYY-MM-DD, or \\"\\">",` +
    `"pageSays":"<what the page says, plain words>","evidence":"<verbatim quote or \\"\\">",` +
    `"pageStartDate":"<for \\"date\\": first date the page gives for this event, YYYY-MM-DD>",` +
    `"pageEndDate":"<for \\"date\\": last date of the run, YYYY-MM-DD, or \\"\\">",` +
    `"pageStartTime":"<for \\"time\\": the page's start time on our date, like 7:30 PM>"}\n\n` +
    `ITEMS:\n` + JSON.stringify(batch.map(b => ({ id: b.id, listing: b.listing, page: b.page })));
}

async function checkEventSources(ctx, add, opts = {}) {
  if (!process.env.ANTHROPIC_API_KEY) { console.log('  ℹ source check (events): no API key — skipped'); return; }
  const events = readJson(path.join(ctx.repoRoot, 'data', 'events-index.json'), []);
  const list = Array.isArray(events) ? events : (events.events || []);
  const { groups, skipped } = groupEventsByPage(list, ctx.today, EVENT_WINDOW_DAYS, opts.cap || EVENT_PAGE_CAP);
  if (!groups.length) { console.log('  ℹ source check (events): nothing upcoming with a link'); return; }

  const fetched = await pool(groups, 6, async (g) => {
    const res = await fetchUrl(g.href);
    if (res.status !== 200) return { unreadable: `HTTP ${res.status}` };
    const page = pageDigest(res.text, EVENT_PAGE_CHARS, g.title);
    if (page.length < MIN_PAGE_CHARS) return { unreadable: 'page has almost no text' };
    return { page, occurrences: jsonLdOccurrences(res.text) };
  });

  const readable = [];
  const unreadable = [];
  groups.forEach((g, i) => {
    const f = fetched[i] || {};
    if (f.page) readable.push({ id: readable.length, group: g, page: f.page, occurrences: f.occurrences,
      listing: { title: g.title, dates: g.listings.map(l => l.date), time: g.listings[0].time,
                 venue: g.listings[0].location, town: g.listings[0].town } });
    else unreadable.push(`${g.title} — ${f.unreadable || f.error || 'fetch failed'}`);
  });

  const counts = { ok: 0, flagged: 0, unclear: 0 };
  const soft = [];
  const batches = [];
  for (let i = 0; i < readable.length; i += EVENT_BATCH) batches.push(readable.slice(i, i + EVENT_BATCH));
  const answers = await pool(batches, 3, (batch) =>
    callClaudeJson(EVENT_SYSTEM, eventPrompt(ctx.today, batch), { model: opts.model || HAIKU, maxTokens: 3000 }));

  let failedBatches = 0;
  batches.forEach((batch, bi) => {
    const ans = answers[bi];
    if (!Array.isArray(ans)) { failedBatches++; return; }
    for (const a of ans) {
      const item = batch.find(b => b.id === a.id);
      if (!item) continue;
      const v = String(a.verdict || '').toLowerCase();
      if (v === 'ok') { counts.ok++; continue; }
      if (v === 'unclear' || !['date', 'time', 'venue', 'cancelled', 'not_found'].includes(v)) { counts.unclear++; continue; }
      const g = item.group;
      const proven = quoteFound(a.evidence, item.page);
      const when = a.date || g.listings[0].date;
      const real = confirmMismatch(v, a, g.listings, when, item.page, item.occurrences);
      if (!real) { counts.ok++; continue; }
      // Unproven, or the page simply no longer shows it: one rolled-up line, not a finding each.
      if (!proven || v === 'not_found' || real === 'soft') {
        soft.push(`"${g.title}" on ${when} — ${v === 'not_found' ? 'page no longer shows it' : v + ' may differ (no quote found)'}: ${g.href}`);
        continue;
      }
      const ours = g.listings.find(l => l.date === when) || g.listings[0];
      const label = { date: 'Date differs from source', time: 'Start time differs from source',
        venue: 'Venue differs from source', cancelled: 'Source says cancelled or postponed',
        not_found: 'Source page no longer shows this event' }[v];
      let sev = { date: 'High', cancelled: 'High', time: 'Medium', venue: 'Medium', not_found: 'Low' }[v];
      if (!proven) sev = 'Low';
      counts.flagged++;
      add(sev, 'Source check (event): ' + label,
        `"${g.title}" on ${when} (${g.source || 'event'})`,
        `We list: ${when}${ours.time ? ' at ' + ours.time : ''}${ours.location ? ', ' + ours.location : ''}.\n` +
        `The source page says: ${a.pageSays || '(not stated)'}\n` +
        (proven ? `Quote from the page: "${String(a.evidence).trim()}"\n`
                : `The quoted evidence could NOT be found on the page, so this is unconfirmed — open the page before changing anything.\n`) +
        `Page: ${g.href}\n` +
        `Fix at the source (scraper) or with a data/content-corrections.json row (event-date / drop-event); a hand edit is overwritten by the next refresh.`,
        { sourceCheck: 'event', verdict: v, url: g.href, itemTitle: g.title, date: when, confirmed: proven });
    }
  });

  console.log(`  source check (events): ${readable.length} page(s) read, ${counts.ok} agree, ${counts.flagged} flagged, ` +
    `${soft.length} unconfirmed, ${counts.unclear} unclear, ${unreadable.length} unreadable, ${skipped} over the cap`);
  const notes = [];
  if (unreadable.length) notes.push(`${unreadable.length} page(s) could not be read (blocked, empty or script-only):\n     • ` +
    unreadable.slice(0, 10).join('\n     • ') + (unreadable.length > 10 ? `\n     • …and ${unreadable.length - 10} more` : ''));
  if (skipped) notes.push(`${skipped} page(s) beyond the ${opts.cap || EVENT_PAGE_CAP}-page cap were not opened (soonest events go first).`);
  if (failedBatches) notes.push(`${failedBatches} batch(es) got no usable answer from the model.`);
  if (soft.length) add('Low', 'Source check (event): worth a look',
    `${soft.length} event(s) the source page may no longer match`,
    'Not confirmed, so nothing was flagged as an error:\n     • ' + soft.slice(0, 15).join('\n     • ') +
    (soft.length > 15 ? `\n     • …and ${soft.length - 15} more` : ''));
  if (notes.length) add('Low', 'Source check (event): not checked',
    `${unreadable.length + skipped} event page(s) not verified this run`, notes.join('\n   '));
}

// ══════════════════════════════════════════════════════════════
// 2. GOV HUB MEETINGS — each body's listed meetings against its own calendar
// ══════════════════════════════════════════════════════════════
const MEETING_SYSTEM =
  'You check a civic meeting calendar against a public body\'s own website or meeting API. ' +
  'Be literal and conservative. Report a problem only when the source plainly states something different. ' +
  'Answer with JSON only.';

function meetingPrompt(today, label, ours, sourceText, isApi, until) {
  return `Today is ${today} (America/Denver). Body: ${label}.\n\n` +
    `"ours" is what our site lists for this body between ${today} and ${until}. ` +
    `"source" is ${isApi ? 'the body\'s meeting API (trimmed JSON)' : 'the text of the body\'s own meetings page'}.\n` +
    (isApi ? `In this API a date-time such as 2027-01-07T13:00:00Z is the LOCAL Mountain wall-clock time (1:00 PM); the Z is not UTC. Do not convert it.\n` : '') +
    `\nFor each of our meetings give one verdict:\n` +
    `- "ok": the source shows the same meeting on the same date, and the same start time if it gives one.\n` +
    `- "date": the source shows this same meeting on a different date.\n` +
    `- "time": same date, different start time.\n` +
    `- "location": the source names a different place.\n` +
    `- "cancelled": the source says it is cancelled or rescheduled.\n` +
    `- "not_listed": the source does not show this meeting at all (many pages list only posted agendas, so this is common and is not an error).\n` +
    `- "unclear": the source text does not let you tell.\n` +
    `Match meetings by body and type, not by exact title wording.\n\n` +
    `AGENDA: separately, for each of our meetings say whether the source shows an agenda or packet POSTED for that specific meeting: ` +
    `"agendaPosted" is "yes" only if the source has an agenda/packet document or link for that meeting's date ` +
    `(on an API, only if publishedFiles lists an agenda or packet file), "no" if it plainly has none, else "unknown". ` +
    `When "yes", give "agendaUrl" (the link exactly as it appears after [[href: in the source, or "" if there is none) and ` +
    `"agendaEvidence" (a phrase copied character-for-character from the source naming that agenda).\n\n` +
    `Also list under "missing" any meeting the source clearly schedules between ${today} and ${until} that is NOT in ours ` +
    `(a real dated public meeting of a board, council or commission; not holidays, office closures, or past meetings).\n\n` +
    `For every verdict except "ok", "not_listed" and "unclear", and for every "missing" row, "evidence" MUST be a short phrase ` +
    `copied character-for-character from the source (under 140 characters).\n\n` +
    `Return JSON: {"meetings":[{"idx":<idx>,"verdict":"...","sourceSays":"...","evidence":"...","agendaPosted":"yes|no|unknown","agendaUrl":"...","agendaEvidence":"..."}],` +
    `"missing":[{"title":"...","date":"YYYY-MM-DD","time":"...","evidence":"..."}]}\n\n` +
    `OURS:\n${JSON.stringify(ours)}\n\nSOURCE:\n${sourceText}`;
}

async function checkMeetingSources(ctx, add, opts = {}) {
  if (!process.env.ANTHROPIC_API_KEY) { console.log('  ℹ source check (meetings): no API key — skipped'); return; }
  const all = readJson(path.join(ctx.repoRoot, 'data', 'week-meetings.json'), []);
  const expect = readJson(path.join(ctx.repoRoot, 'scripts', 'source-coverage-expect.json'), {});
  const until = addDays(ctx.today, MEETING_WINDOW_DAYS);
  const bySource = new Map();
  for (const m of all) {
    const date = String(m.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < ctx.today || date > until) continue;
    if (!bySource.has(m.source)) bySource.set(m.source, []);
    bySource.get(m.source).push(m);
  }
  const sources = [...bySource.keys()];
  if (!sources.length) { console.log('  ℹ source check (meetings): no meetings in the window'); return; }

  const notChecked = [];
  const counts = { ok: 0, flagged: 0, notListed: 0, agenda: 0 };
  await pool(sources, 3, async (source) => {
    const meetings = bySource.get(source);
    const label = meetings[0].sourceLabel || source;
    const probe = expect[source] && expect[source].probe;
    // packetOnly bodies publish a packet list, not a calendar — nothing to compare dates with.
    if (!probe || !probe.url || (expect[source] && expect[source].packetOnly)) {
      notChecked.push(`${label} — no calendar page on file to compare with`); return;
    }
    let sourceText;
    try {
      const res = await fetchUrl(fillProbeUrl(probe.url, ctx.today));
      if (res.status !== 200) { notChecked.push(`${label} — source returned HTTP ${res.status}`); return; }
      if (probe.api) {
        const rows = reduceApiList(JSON.parse(res.text));
        if (!rows.length) { notChecked.push(`${label} — API returned no usable rows`); return; }
        sourceText = JSON.stringify(rows).slice(0, MEETING_PAGE_CHARS);
      } else {
        sourceText = htmlToText(res.text, { keepLinks: true }).slice(0, MEETING_PAGE_CHARS);
        if (sourceText.length < MIN_PAGE_CHARS) { notChecked.push(`${label} — page has almost no text`); return; }
      }
    } catch (e) { notChecked.push(`${label} — ${e.message}`); return; }

    const ours = meetings.map((m, idx) => ({ idx, title: m.title, date: m.date, time: m.time || '', location: m.location || '', weShowAgenda: !!m.hasAgenda }));
    let ans;
    try {
      ans = await callClaudeJson(MEETING_SYSTEM, meetingPrompt(ctx.today, label, ours, sourceText, !!probe.api, until),
        { model: opts.model || SONNET, maxTokens: 3000 });
    } catch (e) { notChecked.push(`${label} — model error: ${e.message}`); return; }

    for (const a of (ans && ans.meetings) || []) {
      const m = meetings[a.idx];
      if (!m) continue;
      // Agenda posted at the source but not on Gov Hub (Morgan 2027-01-01).
      // Needs a real quote or a link that is really on the page.
      if (!m.hasAgenda && String(a.agendaPosted || '').toLowerCase() === 'yes') {
        const url = String(a.agendaUrl || '').trim();
        const urlOnPage = url.length > 8 && sourceText.includes(url);
        if (urlOnPage || quoteFound(a.agendaEvidence, sourceText)) {
          counts.flagged++; counts.agenda++;
          let abs = '';
          if (urlOnPage) { try { abs = new URL(url, fillProbeUrl(probe.url, ctx.today)).toString(); } catch (_) { abs = url; } }
          add('High', 'Source check (meeting): agenda is posted but not on Gov Hub',
            `${label}: "${m.title}" on ${m.date}`,
            `The body has posted an agenda for this meeting and Gov Hub still shows none, so the card has no summary and no agenda button.\n` +
            (abs ? `Agenda: ${abs}\n` : '') +
            (a.agendaEvidence ? `Quote from the source: "${String(a.agendaEvidence).trim()}"\n` : '') +
            `Source: ${fillProbeUrl(probe.url, ctx.today)}\n` +
            `This is an ingest miss. Fix the "${source}" agenda lookup in scripts/content-refresh.js so the next refresh picks the agenda up, ` +
            `writes the meeting summary from it and shows the agenda button. Do not hand-add a link without the document behind it.`,
            { sourceCheck: 'meeting', verdict: 'agenda-missing', source, itemTitle: m.title, date: m.date, agendaUrl: abs });
        }
      }
      const v = String(a.verdict || '').toLowerCase();
      if (v === 'ok') { counts.ok++; continue; }
      if (v === 'not_listed' || v === 'unclear' || !['date', 'time', 'location', 'cancelled'].includes(v)) { counts.notListed++; continue; }
      const proven = quoteFound(a.evidence, sourceText);
      const what = { date: 'Date differs from the body\'s calendar', time: 'Start time differs from the body\'s calendar',
        location: 'Location differs from the body\'s calendar', cancelled: 'Body\'s calendar says cancelled or rescheduled' }[v];
      let sev = v === 'location' ? 'Medium' : 'High';
      if (!proven) sev = 'Low';
      counts.flagged++;
      add(sev, 'Source check (meeting): ' + what,
        `${label}: "${m.title}" on ${m.date}`,
        `Gov Hub lists: ${m.date}${m.time ? ' at ' + m.time : ' (no time)'}${m.location ? ', ' + m.location : ''}.\n` +
        `The body's own calendar says: ${a.sourceSays || '(not stated)'}\n` +
        (proven ? `Quote from the source: "${String(a.evidence).trim()}"\n`
                : `The quoted evidence could NOT be found in the source, so this is unconfirmed — check by hand before changing anything.\n`) +
        `Source: ${fillProbeUrl(probe.url, ctx.today)}\n` +
        `Fix in the ingest (scripts/content-refresh.js getter or cached row for "${source}"); real times only, never a guessed hour.`,
        { sourceCheck: 'meeting', verdict: v, source, itemTitle: m.title, date: m.date, confirmed: proven });
    }
    for (const x of (ans && ans.missing) || []) {
      const date = String(x.date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < ctx.today || date > until) continue;
      if (!quoteFound(x.evidence, sourceText)) continue;          // unproven "missing" rows are dropped, not reported
      if (meetings.some(m => m.date === date)) continue;          // we list that body on that day under another title
      counts.flagged++;
      add('Medium', 'Source check (meeting): on the body\'s calendar, not on Gov Hub',
        `${label}: "${x.title}" on ${date}${x.time ? ' at ' + x.time : ''}`,
        `The body's own calendar schedules this meeting and Gov Hub does not list it.\n` +
        `Quote from the source: "${String(x.evidence).trim()}"\nSource: ${fillProbeUrl(probe.url, ctx.today)}\n` +
        `Check the ingest for "${source}" — small-town agendas are usually a scraper miss, not a body that has not posted.`,
        { sourceCheck: 'meeting', verdict: 'missing', source, itemTitle: x.title, date });
    }
  });

  console.log(`  source check (meetings): ${sources.length} bod(ies), ${counts.ok} agree, ${counts.flagged} flagged, ` +
    `${counts.agenda} agenda(s) posted but not shown, ${counts.notListed} not shown on the source page, ${notChecked.length} not checked`);
  if (notChecked.length) add('Low', 'Source check (meeting): not checked',
    `${notChecked.length} bod(ies) could not be compared with their own calendar`,
    notChecked.join('\n     • '));
}

// ══════════════════════════════════════════════════════════════
// 3. DEEP DIVES — what has been reported since the page was last edited
// ══════════════════════════════════════════════════════════════
const DEEP_SYSTEM =
  'You are the fact-checking editor for a civic explainer page. You are given the page as JSON and a list of items ' +
  'published since the page was last edited. Say only what the page now gets wrong or leaves out. ' +
  'Be conservative: routine mentions, opinion, and facts already on the page are not findings. Answer with JSON only.';

function deepDivePrompt(today, label, lastUpdated, page, items) {
  return `Today is ${today}. Deep dive: "${label}", last edited ${lastUpdated || 'unknown'}.\n\n` +
    `List each MATERIAL new fact in the items that the page does not reflect or now contradicts: a vote or decision, ` +
    `a new or changed date or deadline, a cost or funding figure, a filing or ruling, a change of status, a new party. ` +
    `Skip anything the page already says, anything that merely repeats background, and anything you cannot tie to a specific item. ` +
    `The fact must be about THIS topic itself. Skip news about the same agency, board or town that does not change what this page ` +
    `tells a reader (a staff hire, an unrelated vote, a neighboring project).\n\n` +
    `"evidence" MUST be a phrase copied character-for-character from the item (under 160 characters).\n\n` +
    `Return a JSON array (empty if the page is current): ` +
    `[{"fact":"<one plain sentence>","item":<item number>,"section":"<page field to edit, e.g. statusCopy, timeline, nextStep, metrics>",` +
    `"suggestedEdit":"<what to add or change, one or two sentences>","evidence":"<verbatim quote>"}]\n\n` +
    `PAGE:\n${page}\n\nITEMS:\n${JSON.stringify(items)}`;
}

// Gather dated items that mention a topic and are newer than its last edit.
function deepDiveItems(key, watchTopic, ctx, regexes, matchTopics, today) {
  const since = watchTopic.lastUpdated && /^\d{4}-\d{2}-\d{2}$/.test(watchTopic.lastUpdated)
    ? watchTopic.lastUpdated : addDays(today, -DEEP_DIVE_LOOKBACK_DAYS);
  const floor = [since, addDays(today, -DEEP_DIVE_LOOKBACK_DAYS)].sort().pop();   // the later of the two
  const items = [];
  const seen = new Set();
  const push = (kind, date, title, text, source) => {
    const iso = String(date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso <= floor || iso > today) return;
    const k = kind + '|' + iso + '|' + squash(title);
    if (seen.has(k)) return;
    seen.add(k);
    items.push({ n: items.length + 1, kind, date: iso, source: source || '', title: String(title || ''),
                 text: String(text || '').replace(/\s+/g, ' ').slice(0, 1800) });
  };
  for (const r of watchTopic.recent || []) push('meeting summary', r.date, r.title, r.snippet, r.source);
  for (const d of watchTopic.developments || []) push('logged development', d.date, d.title || d.headline, d.text || d.summary || d.body, d.source);
  const isoOf = (raw) => {
    const d = ctx.localDate(raw);
    if (!d || isNaN(d)) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };
  for (const r of (ctx.captured.MEETING_RECAPS || [])) {
    const text = `${r.title || ''} ${r.recap || ''}`;
    if (matchTopics(regexes, text, r.sourceKey).includes(key)) push('meeting recap', r.date, r.title, r.recap, r.sourceLabel);
  }
  for (const name of ['TELLURIDE_TIMES_ARTICLES', 'KOTO_FEATURED_STORIES', 'KOTO_NEWSCASTS']) {
    for (const a of (ctx.arrays[name] || [])) {
      const text = `${a.title || ''} ${a.copy || a.summary || a.desc || ''}`;
      if (matchTopics(regexes, text).includes(key)) push('news', isoOf(a.date || a.pubDate), a.title, a.copy || a.summary || a.desc, a.source || name);
    }
  }
  return items.slice(0, 14);
}

// The page as the model sees it: the text fields, without images and link lists.
function deepDivePageText(issue) {
  const o = {};
  for (const [k, v] of Object.entries(issue || {})) {
    if (/^(heroImage|heroAlt|heroCredit|docs|news|players|sideBox)$/.test(k)) continue;
    o[k] = v;
  }
  return JSON.stringify(o).slice(0, 26000);
}

async function checkDeepDives(ctx, add, opts = {}) {
  if (!process.env.ANTHROPIC_API_KEY) { console.log('  ℹ deep-dive review: no API key — skipped'); return; }
  const dataDir = path.join(ctx.repoRoot, 'data');
  const watch = readJson(path.join(dataDir, 'deep-dive-watch.json'), null);
  if (!watch || !watch.topics) { console.log('  ℹ deep-dive review: no deep-dive-watch.json'); return; }
  const issues = readJson(path.join(dataDir, 'land-use-issues.json'), {});
  const gondola = readJson(path.join(dataDir, 'gondola-data.json'), null);
  if (gondola && gondola.label) issues.gondola = gondola;
  const { topicRegexes, matchTopics } = require('../build-deep-dive-watch.js');
  const regexes = topicRegexes();

  let reviewed = 0, flagged = 0;
  for (const [key, t] of Object.entries(watch.topics)) {
    if (!issues[key] || !regexes[key]) continue;
    const items = deepDiveItems(key, t, ctx, regexes, matchTopics, ctx.today);
    if (!items.length) continue;
    reviewed++;
    let ans;
    try {
      ans = await callClaudeJson(DEEP_SYSTEM,
        deepDivePrompt(ctx.today, t.label || key, t.lastUpdated, deepDivePageText(issues[key]), items),
        { model: opts.model || SONNET, maxTokens: 3000 });
    } catch (e) {
      add('Low', 'Deep dive review: not checked', t.label || key, `Model error: ${e.message}`);
      continue;
    }
    for (const a of (Array.isArray(ans) ? ans : []).slice(0, 6)) {
      const item = items.find(i => i.n === a.item);
      if (!item || !a.fact) continue;
      if (!quoteFound(a.evidence, item.title + ' ' + item.text)) continue;   // no real quote, no finding
      flagged++;
      add('Medium', 'Deep dive needs an update',
        `${t.label || key}: ${a.fact}`,
        `Source: ${item.kind} — "${item.title}" (${item.date}${item.source ? ', ' + item.source : ''})\n` +
        `Quote: "${String(a.evidence).trim()}"\n` +
        `Page section: ${a.section || '(unspecified)'}\n` +
        `Suggested edit: ${a.suggestedEdit || '(none given)'}\n` +
        `The deep dive was last edited ${t.lastUpdated || '(no date)'}. Edit the topic in js/gov-data.js ` +
        `(LAND_USE_ISSUES.${key}, or GONDOLA_DATA), bump its lastUpdated to today, and run node scripts/mirror-json.js. ` +
        `Verify the fact against the linked source before writing it onto the page.`,
        { deepDive: key, itemDate: item.date, itemTitle: item.title });
    }
  }
  console.log(`  deep-dive review: ${reviewed} topic(s) had new material, ${flagged} update(s) suggested`);
}

module.exports = {
  checkEventSources, checkMeetingSources, checkDeepDives,
  // pure helpers, exported for tests
  quoteFound, clockMinutes, confirmMismatch, quotedStartTimes, jsonLdOccurrences, groupEventsByPage, reduceApiList, fillProbeUrl, jsonLdText, pageDigest, deepDiveItems, deepDivePageText,
};
