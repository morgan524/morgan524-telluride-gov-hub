// Turn San Miguel County's CivicClerk OData events into COUNTY_CACHED_DATA rows.
//
// WHY THIS EXISTS (2026-08-09): content-refresh.js has queried this API every 6
// hours for months, but only to PATCH `agendaUrl` onto rows a human had already
// typed into gov-data.js by hand. Nobody typed any after 2026-03-25, so
// COUNTY_CACHED_DATA drifted to zero upcoming meetings while the API sat there
// returning eleven of them. The county kept rendering only because
// getCountyCachedMeetings() has a MANUAL_SUMMARIES fallback — the primary path
// had quietly stopped working and the backup was carrying the page.
//
// Kept in lib/ (not inline in content-refresh.js) so the mapping is unit-
// testable: every rule below is a place a wrong guess ships wrong civic
// information, which is worse than shipping none.

'use strict';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];

// CivicClerk stamps LOCAL WALL TIME and suffixes it with "Z" anyway. A San
// Miguel BOCC meeting that really starts at 9:30 AM Mountain comes back as
// "2026-08-19T09:30:00Z". Parsing that as real UTC and converting to Denver
// would render it at 3:30 AM — and would roll any evening meeting (CWAB at
// "16:30Z", actually 4:30 PM) onto the wrong CALENDAR DAY.
//
// So: never hand this string to `new Date()`. Read the digits as written.
function wallParts(stamp) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(stamp || ''));
  if (!m) return null;
  return { y: +m[1], mo: +m[2], d: +m[3], h: +m[4], min: +m[5] };
}

// → "August 19, 2026", the format gov-data.js meeting lists use.
function fmtMeetingDate(p) {
  if (!p || p.mo < 1 || p.mo > 12) return null;
  return `${MONTHS[p.mo - 1]} ${p.d}, ${p.y}`;
}

// → "9:30 AM". Midnight means "no time given", not "starts at 12 AM": CivicClerk
// uses 00:00 for events whose start time hasn't been set.
function fmtMeetingTime(p) {
  if (!p || (p.h === 0 && p.min === 0)) return null;
  const ampm = p.h < 12 ? 'AM' : 'PM';
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return `${h12}:${String(p.min).padStart(2, '0')} ${ampm}`;
}

// The `type` field drives the category label in getCountyCachedMeetings():
// 'planning' → "Planning Commission", 'ssr' → "SSR Roundtable", anything else
// falls back to "Board Meeting"/"Meeting" by title. Unknown types are therefore
// SAFE — an advisory board like CWAB renders as a plain "Meeting" rather than
// being mislabeled a commission.
function countyTypeOf(eventName, categoryName) {
  const hay = `${categoryName || ''} ${eventName || ''}`.toLowerCase();
  if (/planning commission/.test(hay)) return 'planning';
  if (/board of county commissioners|\bbocc\b/.test(hay)) return 'bocc';
  return 'other';
}

// eventLocation is a STRUCTURED ADDRESS OBJECT, not a string:
//   { id, eventId, address1, address2, city, state, zipCode }
// String()-ing it yields the literal "[object Object]", which is exactly what
// shipped on the first run (2026-08-09) — caught by the data-file write guard
// before it reached the site, which is what that guard exists for. Every field
// is independently nullable: CWAB comes back with all of them null, and that
// must produce an empty string, not "null, null null".
function formatEventLocation(loc) {
  if (!loc) return '';
  if (typeof loc === 'string') return loc.trim();          // defensive: shape may change back
  const clean = (v) => (v == null ? '' : String(v).trim());
  // The county writes both "CO" and "Colorado"; existing rows use the abbreviation.
  const state = clean(loc.state).replace(/^colorado$/i, 'CO');
  const zip = clean(loc.zipCode);
  const tail = [state, zip].filter(Boolean).join(' ');
  return [clean(loc.address1), clean(loc.address2), clean(loc.city), tail]
    .filter(Boolean).join(', ');
}

// Map the API's events onto cached-list rows.
//
// agendaUrl is deliberately NOT set here even though the API reports
// `hasAgenda`. Per the project rule (CLAUDE.md, "never link to an agenda that
// doesn't exist") the URL must come from the real published file, which
// rebuildCountyMeetings() resolves per event with countyAgendaFor(). A row
// with `civicClerkId` still gets a working portal link at render time.
const COUNTY_PORTAL_BASE = 'https://sanmiguelcoco.portal.civicclerk.com';

function countyRowsFromEvents(events, opts = {}) {
  // opts.portalBase: the tenant's reader-facing portal. Default San Miguel;
  // Ouray County (tenant ouraycoco) passes its own (2026-09-29).
  const portalBase = opts.portalBase || COUNTY_PORTAL_BASE;
  const rows = [];
  for (const e of events || []) {
    if (!e || !e.eventName) continue;
    if (e.isDeleted) continue;
    const p = wallParts(e.startDateTime || e.eventDate);
    const date = fmtMeetingDate(p);
    if (!date) continue;

    const title = String(e.eventName).trim();
    const row = {
      date,
      time: fmtMeetingTime(p),
      title,
      type: countyTypeOf(title, e.categoryName),
      location: formatEventLocation(e.eventLocation),
      civicClerkId: Number.isFinite(e.id) ? e.id : null,
      note: null,
    };
    if (/\bspecial\b/i.test(title)) row.special = true;
    // Packet: taken straight from THIS event's published files (keyed by the
    // event, so two meetings on one day can't swap links — the date-keyed
    // agenda patch can). Only set when the file really exists.
    const pkt = Number.isFinite(e.id) ? pickPacketFile(e.publishedFiles) : null;
    if (pkt) row.packetUrl = `${portalBase}/event/${e.id}/files/agenda/${pkt.fileId}`;
    rows.push(row);
  }
  return rows;
}

// "December 28, 2026" → "2026-12-28". String work only, so the answer never
// depends on the runner's time zone (Actions runs in UTC).
function isoOfRowDate(date) {
  const m = /^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/.exec(String(date || '').trim());
  const mo = m ? MONTHS.indexOf(m[1]) + 1 : 0;
  return mo ? `${m[3]}-${String(mo).padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
}
const mtDay = (d) => d.toLocaleDateString('en-CA', { timeZone: 'America/Denver' });

// The CivicClerk event a portal link belongs to, or null for any other URL.
function eventIdOfUrl(url) {
  const m = /civicclerk\.com\/event\/(\d+)\//i.exec(String(url || ''));
  return m ? Number(m[1]) : null;
}

// Merge freshly-fetched API rows over whatever is already in the file.
//
// The existing list is NOT disposable: it carries hand-written `note` text and
// entries the API never returns at all (the SSR Housing Code Update roundtables
// live in DocumentCenter, not CivicClerk). So:
//   • API rows win on the facts they own — time, title, location, civicClerkId;
//   • a hand-written note survives unless the API supplies one;
//   • rows without a civicClerkId that the API doesn't know about are KEPT;
//   • anything older than `lookbackDays` ages out.
//
// A meeting's identity is its civicClerkId, NOT its date. It used to be
// date + type, which broke both ways (2026-12-27):
//   • MOVED: the county moved the Open Space meeting (event 1060) from Dec 28 to
//     Dec 14. The new date got a new row and the Dec 28 row stayed, unmatched,
//     so the site listed a meeting that had already been held.
//   • SAME DAY: a Fair Board meeting added on Dec 14 shared "date + other" with
//     Open Space, overwrote it, and kept Open Space's agenda link.
// date + type is still the fallback for hand-typed rows, which have no id.
//
// An existing row whose event is missing from the fetch is dropped only when
// the fetch is known to be complete (`opts.complete`), the row's date is still
// ahead and inside the fetched range (`opts.through`), and few rows are missing.
// So a failed, partial or half-empty feed never removes a meeting, and neither
// does a past meeting's event being taken down later. A cancelled meeting that
// the county keeps on its calendar keeps its event, so its row stays too.
//
// opts.onDrop(row, reason, replacement) reports each removed row; reason is
// 'moved', 'replaced' or 'removed'.
function mergeCountyRows(existing, fresh, opts = {}) {
  const lookbackDays = opts.lookbackDays == null ? 21 : opts.lookbackDays;
  const now = opts.now || new Date();
  const cutoff = new Date(now.getTime() - lookbackDays * 86400000);
  const today = mtDay(now);
  const through = opts.through ? mtDay(opts.through) : null;
  const onDrop = opts.onDrop || (() => {});
  const freshRows = (fresh || []).filter((r) => r && r.date);
  const freshById = new Map();
  for (const r of freshRows) if (r.civicClerkId) freshById.set(r.civicClerkId, r);

  // An ABSENT API value must not erase a good existing one. CivicClerk leaves
  // eventLocation empty and the start time at midnight on plenty of events; a
  // naive spread would blank a location and a time that were already correct.
  const isEmpty = (v) => v == null || v === '';
  const mergeRow = (prior, r) => {
    const merged = { ...prior };
    for (const [k, v] of Object.entries(r)) {
      if (!isEmpty(v)) merged[k] = v;          // API owns the facts it actually has
    }
    // A hand-written note outlives the API's null.
    merged.note = isEmpty(r.note) ? (prior.note ?? null) : r.note;
    // Never carry another event's document onto this row.
    for (const k of ['agendaUrl', 'packetUrl']) {
      const owner = eventIdOfUrl(merged[k]);
      if (owner && merged.civicClerkId && owner !== merged.civicClerkId) delete merged[k];
    }
    return merged;
  };
  const sameSlot = (a, b) => a.date === b.date && (a.type || '') === (b.type || '');

  const priorFor = new Map();   // fresh row → the existing row it updates
  const kept = [];
  const missing = [];
  for (const r of existing || []) {
    if (!r || !r.date) continue;
    const d = new Date(r.date);
    if (isNaN(d) || d < cutoff) continue;

    if (r.civicClerkId) {
      const f = freshById.get(r.civicClerkId);
      if (!f) { missing.push(r); continue; }
      if (f.date === r.date) { priorFor.set(f, r); continue; }
      // Moved. The new date's row comes from the API. A note typed for the old
      // date is not carried over, because it may describe the old arrangements.
      onDrop(r, 'moved', f);
      if (!priorFor.has(f)) priorFor.set(f, { ...r, date: f.date, note: null });
      continue;
    }
    // Hand-typed row: same day and type. Several unrelated boards share the
    // type 'other', so prefer the same title and only then a sole candidate.
    const slot = freshRows.filter((f) => sameSlot(f, r));
    const f = slot.find((x) => x.title === r.title) || (slot.length === 1 ? slot[0] : null);
    if (f && !priorFor.has(f)) priorFor.set(f, r);
    else if (!f) kept.push({ ...r });
  }

  // Events the API no longer returns.
  const gone = [];
  for (const r of missing) {
    const iso = isoOfRowDate(r.date);
    // Deleted and re-entered under a new event number on the same day.
    const twin = opts.complete && freshRows.find((f) => f.date === r.date
      && (f.title === r.title || (sameSlot(f, r) && r.type !== 'other')));
    if (twin) { onDrop(r, 'replaced', twin); continue; }
    if (opts.complete && iso && iso >= today && through && iso < through) gone.push(r);
    else kept.push({ ...r });
  }
  const upcomingKnown = (existing || []).filter((r) => r && r.civicClerkId && (isoOfRowDate(r.date) || '') >= today).length;
  if (gone.length > Math.max(2, Math.floor(upcomingKnown / 3))) {
    console.warn(`  County: ${gone.length} of ${upcomingKnown} upcoming meetings are missing from CivicClerk — too many to trust, keeping them all`);
    kept.push(...gone.map((r) => ({ ...r })));
  } else {
    for (const r of gone) onDrop(r, 'removed', null);
  }

  const out = [...kept];
  const listed = new Map();
  for (const r of freshRows) {
    const row = mergeRow(priorFor.get(r) || {}, r);
    // The same meeting entered twice under two event numbers is one card.
    const same = `${row.date}|${row.time || ''}|${row.title}`;
    if (listed.has(same)) { out[listed.get(same)] = row; continue; }
    listed.set(same, out.length);
    out.push(row);
  }
  const mins = (t) => {
    const x = /(\d{1,2}):(\d{2})\s*([AP])M/i.exec(String(t || ''));
    return x ? ((+x[1] % 12) + (/p/i.test(x[3]) ? 12 : 0)) * 60 + +x[2] : 1440;
  };
  return out.sort((a, b) => new Date(a.date) - new Date(b.date) || mins(a.time) - mins(b.time));
}

// Summary, preview and agenda-meta keys ("county|YYYY-MM-DD|title") left behind
// by meetings that mergeCountyRows() dropped. They have to go as well:
// getCountyCachedMeetings() builds a card from any upcoming county summary that
// has no row, so a leftover summary would bring the old date straight back, and
// build-rss-feed.js reads the summaries directly.
//
//   dropped: rows reported by onDrop;  rows: the merged list
function staleCountyKeys(keys, dropped, rows) {
  const live = new Set((rows || []).map((r) => `county|${isoOfRowDate(r.date)}|${r.title}`));
  const dead = new Set((dropped || []).map((r) => `county|${isoOfRowDate(r.date)}|${r.title}`));
  return (keys || []).filter((k) => dead.has(k) && !live.has(k));
}

// ── Which published file IS the agenda? ────────────────────────────────────
//
// The rule used to be `f.type === 'Agenda'` — one exact, case-sensitive match
// on one field, with no log line when it missed. That makes "the county hasn't
// posted an agenda" and "the county posted one under a name we don't
// recognise" look identical from the outside, and the second is the one that
// silently ships a wrong "agenda hasn't been posted yet" card.
//
// Observed 2026-08-31: San Miguel event 923 (Sep 10 Planning Commission)
// ingested agenda file 1979 on Aug 27, while event 887 (Sep 2 BOCC) never
// picked up file 1980 — the adjacent file id, so uploaded in the same sitting.
// The Sep 2 card sat on the placeholder stub for five days and ~30 refresh
// runs, and the weekly digest suppressed its "View agenda" link the whole time
// (correctly, per the never-link-to-an-agenda-that-doesn't-exist rule: the
// summary said the agenda was pending, so the rule believed it).
//
// So: match in descending order of confidence, and never invent a file. Every
// candidate comes from the API's own publishedFiles list, so a URL built from
// one always points at a document the county really published. Minutes and
// packets must not outrank a plain agenda, which is why this is an ordered
// walk rather than a single predicate.
function pickAgendaFile(publishedFiles) {
  const files = (Array.isArray(publishedFiles) ? publishedFiles : [])
    .filter((f) => f && f.fileId != null);
  const typeOf = (f) => String(f.type || '').trim().toLowerCase();
  const nameOf = (f) => String(f.name || '').trim().toLowerCase();
  return files.find((f) => typeOf(f) === 'agenda')                      // "Agenda"
      || files.find((f) => /^agenda\b/.test(typeOf(f)))                 // "Agenda Packet", "Agenda - Amended"
      || files.find((f) => /agenda/.test(typeOf(f)))                    // "Revised Agenda", "AgendaPacket"
      // Type missing or unrecognised, but the file names itself. Exclude
      // minutes: "Agenda and Minutes" is the record of a PAST meeting.
      || files.find((f) => /agenda/.test(nameOf(f)) && !/minutes/.test(nameOf(f)))
      || null;
}

// The full agenda PACKET (type "Agenda Packet", or a file named "…Packet").
// Separate from pickAgendaFile: the County posts both, and the Gov-Hub card has
// a separate "Agenda Packet" button. Packets were never read before 2026-09-29,
// so every County card showed a grey packet button even when one was posted.
function pickPacketFile(publishedFiles) {
  const files = (Array.isArray(publishedFiles) ? publishedFiles : [])
    .filter((f) => f && f.fileId != null);
  const typeOf = (f) => String(f.type || '').trim().toLowerCase();
  const nameOf = (f) => String(f.name || '').trim().toLowerCase();
  return files.find((f) => /packet/.test(typeOf(f)))
      || files.find((f) => /packet/.test(nameOf(f)) && !/minutes/.test(nameOf(f)))
      || null;
}

// One-line summary of what the API DID publish for an event, for the log we
// print when pickAgendaFile comes back empty. Without this, a miss is
// invisible and the only way to notice is a reader complaining that a card
// says "not posted yet" about an agenda they are looking at.
function describePublishedFiles(publishedFiles) {
  const files = (Array.isArray(publishedFiles) ? publishedFiles : []).filter(Boolean);
  if (!files.length) return 'none';
  return files
    .map((f) => `${f.type || '?'}:${f.name || '?'}#${f.fileId == null ? '?' : f.fileId}`)
    .join(' | ');
}

module.exports = {
  wallParts, fmtMeetingDate, fmtMeetingTime, countyTypeOf, formatEventLocation,
  countyRowsFromEvents, mergeCountyRows, staleCountyKeys, MONTHS,
  pickAgendaFile, pickPacketFile, describePublishedFiles, COUNTY_PORTAL_BASE,
};
