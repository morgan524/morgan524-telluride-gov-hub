// COUNTY_CACHED_DATA is built from CivicClerk's OData events. Each rule below
// is one where a wrong guess publishes wrong civic information — a resident
// showing up on the wrong day, or at 3:30 AM.
const test = require('node:test');
const assert = require('node:assert');
const {
  wallParts, fmtMeetingDate, fmtMeetingTime, countyTypeOf, formatEventLocation,
  countyRowsFromEvents, mergeCountyRows, staleCountyKeys, pickAgendaFile, describePublishedFiles,
} = require('../lib/civicclerk-events.js');
const { serializeArray } = require('../lib/serialize.js');

// Real payloads, copied from the live API on 2026-08-09 — including the
// structured eventLocation object, which is what made the first run fail.
const EVENTS = [
  { id: 922, eventName: 'Planning Commission Meeting', startDateTime: '2026-08-13T09:00:00Z', categoryName: 'Planning Commission',
    eventLocation: { id: 377, eventId: 0, address1: '333 West Colorado Ave., Second Floor Meeting Room', address2: null, city: 'Telluride', state: 'CO', zipCode: '81435' } },
  { id: 930, eventName: 'Board of County Commissioners Meeting', startDateTime: '2026-08-19T09:30:00Z', categoryName: 'Board of County Commissioners',
    eventLocation: { id: 354, eventId: 0, address1: '333 West Colorado Ave 2nd Fl', address2: null, city: 'Telluride', state: 'Colorado', zipCode: '81435' } },
  { id: 941, eventName: 'CWAB', startDateTime: '2026-08-27T16:30:00Z', categoryName: 'General',
    eventLocation: { id: 510, eventId: 0, address1: null, address2: null, city: null, state: null, zipCode: null } },
];

test('CivicClerk timestamps are LOCAL wall time despite the Z suffix', () => {
  // The county's own page says the BOCC starts at 9:30 AM. Treating "09:30:00Z"
  // as real UTC and converting to Denver would render it at 3:30 AM.
  const p = wallParts('2026-08-19T09:30:00Z');
  assert.deepEqual(p, { y: 2026, mo: 8, d: 19, h: 9, min: 30 });
  assert.equal(fmtMeetingTime(p), '9:30 AM');
  assert.equal(fmtMeetingDate(p), 'August 19, 2026');
});

test('an evening meeting keeps its own calendar day', () => {
  // CWAB at "16:30Z" is 4:30 PM Mountain. Converted as true UTC it would be
  // 10:30 AM — and for anything after 6 PM local it would land on the NEXT day.
  const rows = countyRowsFromEvents(EVENTS);
  const cwab = rows.find((r) => r.title === 'CWAB');
  assert.equal(cwab.date, 'August 27, 2026');
  assert.equal(cwab.time, '4:30 PM');
});

test('midnight means "no time set", not 12 AM', () => {
  assert.equal(fmtMeetingTime(wallParts('2026-08-19T00:00:00Z')), null);
  assert.equal(fmtMeetingTime(wallParts('2026-08-19T12:00:00Z')), '12:00 PM');
});

test('meeting type drives the category label, and unknown is safe', () => {
  assert.equal(countyTypeOf('Planning Commission Meeting', 'Planning Commission'), 'planning');
  assert.equal(countyTypeOf('Board of County Commissioners Work Session', 'Board of County Commissioners'), 'bocc');
  // CWAB is an advisory board. 'other' renders as a plain "Meeting" rather than
  // being mislabeled a commission.
  assert.equal(countyTypeOf('CWAB', 'General'), 'other');
});

test('rows never carry an agendaUrl the API only claims exists', () => {
  // CLAUDE.md: never link to an agenda that doesn't exist. The URL comes later,
  // from the actual published file, via patchAgendaUrls().
  for (const r of countyRowsFromEvents(EVENTS)) {
    assert.equal(r.agendaUrl, undefined);
    assert.ok(r.civicClerkId, 'needs a civicClerkId for the portal link');
  }
});

test('a hand-curated meeting the API never returns is KEPT', () => {
  // The SSR Housing Code Update roundtables live in DocumentCenter, not
  // CivicClerk. Automating the list must not delete them.
  const existing = [{
    date: 'September 4, 2026', time: '5:30 PM', type: 'ssr',
    title: 'Housing Code Update -- SSR Meeting #6',
    agendaUrl: 'https://sanmiguelcountyco.gov/DocumentCenter/View/1234',
    location: 'Norwood', note: 'Bring written comment.',
  }];
  const merged = mergeCountyRows(existing, countyRowsFromEvents(EVENTS), { now: new Date('2026-08-09T18:00:00Z') });
  const ssr = merged.find((r) => r.type === 'ssr');
  assert.ok(ssr, 'the hand-added roundtable survived the rebuild');
  assert.equal(ssr.agendaUrl, 'https://sanmiguelcountyco.gov/DocumentCenter/View/1234');
  assert.equal(ssr.note, 'Bring written comment.');
});

test('an empty API field does not erase a good existing value', () => {
  // CWAB's address comes back all-null, so the API contributes no location. A
  // naive spread would blank a location someone had already filled in by hand.
  const existing = [{
    date: 'August 27, 2026', type: 'other', title: 'CWAB',
    location: 'Wilkinson Public Library, Telluride',
    note: 'Community Wildfire Advisory Board.', agendaUrl: 'https://example.org/a.pdf',
  }];
  const merged = mergeCountyRows(existing, countyRowsFromEvents(EVENTS), { now: new Date('2026-08-09T18:00:00Z') });
  const cwab = merged.find((r) => r.date === 'August 27, 2026');
  assert.equal(cwab.location, 'Wilkinson Public Library, Telluride');
  assert.equal(cwab.note, 'Community Wildfire Advisory Board.');
  assert.equal(cwab.agendaUrl, 'https://example.org/a.pdf');
  assert.equal(cwab.civicClerkId, 941, 'the API still owns the facts it has');
  assert.equal(cwab.time, '4:30 PM');
});

test('a real API location DOES replace a stale hand-typed one', () => {
  // The other direction: when the county publishes an address, it wins. This is
  // the whole point of rebuilding from the API rather than trusting old typing.
  const existing = [{ date: 'August 13, 2026', type: 'planning', title: 'Planning Commission Meeting', location: 'Old room nobody uses' }];
  const merged = mergeCountyRows(existing, countyRowsFromEvents(EVENTS), { now: new Date('2026-08-09T18:00:00Z') });
  const pc = merged.find((r) => r.date === 'August 13, 2026');
  assert.equal(pc.location, '333 West Colorado Ave., Second Floor Meeting Room, Telluride, CO 81435');
});

test('a renamed meeting updates in place instead of duplicating', () => {
  const existing = [{ date: 'August 26, 2026', type: 'bocc', title: 'Board of County Commissioners Work Session' }];
  const fresh = countyRowsFromEvents([
    { id: 935, eventName: 'BOCC Special - In Norwood at Sheriff Annex', startDateTime: '2026-08-26T09:30:00Z', categoryName: 'Board of County Commissioners', eventLocation: 'Norwood' },
  ]);
  const merged = mergeCountyRows(existing, fresh, { now: new Date('2026-08-09T18:00:00Z') });
  assert.equal(merged.filter((r) => r.date === 'August 26, 2026').length, 1);
  assert.equal(merged[0].title, 'BOCC Special - In Norwood at Sheriff Annex');
});

test('rows older than the lookback age out', () => {
  const existing = [
    { date: 'March 25, 2026', type: 'bocc', title: 'Old meeting' },
    { date: 'August 5, 2026', type: 'bocc', title: 'Recent meeting' },
  ];
  const merged = mergeCountyRows(existing, [], { now: new Date('2026-08-09T18:00:00Z') });
  assert.deepEqual(merged.map((r) => r.title), ['Recent meeting']);
});

test('malformed events are skipped, not published as broken rows', () => {
  const rows = countyRowsFromEvents([
    { id: 1, eventName: 'No date at all' },
    { id: 2, eventName: '', startDateTime: '2026-08-19T09:30:00Z' },
    { id: 3, eventName: 'Deleted one', startDateTime: '2026-08-19T09:30:00Z', isDeleted: true },
    { id: 4, eventName: 'Good one', startDateTime: '2026-08-19T09:30:00Z', categoryName: 'General' },
  ]);
  assert.deepEqual(rows.map((r) => r.title), ['Good one']);
});

test('eventLocation is an OBJECT and must be formatted, never String()-ed', () => {
  // The 2026-08-09 first run shipped `location: "[object Object]"` on all 15
  // rows. The data-file write guard rejected it before it reached the site;
  // this test is so the guard never has to catch it again.
  const rows = countyRowsFromEvents(EVENTS);
  assert.equal(rows[0].location, '333 West Colorado Ave., Second Floor Meeting Room, Telluride, CO 81435');
  // The county writes both "CO" and "Colorado"; existing rows use the abbreviation.
  assert.equal(rows[1].location, '333 West Colorado Ave 2nd Fl, Telluride, CO 81435');
  // All-null address (CWAB) → empty string, NOT "null, null null".
  assert.equal(rows[2].location, '');
});

test('formatEventLocation survives a shape change back to a plain string', () => {
  assert.equal(formatEventLocation('305 W Colorado Ave, Telluride'), '305 W Colorado Ave, Telluride');
  assert.equal(formatEventLocation(null), '');
  assert.equal(formatEventLocation({}), '');
});

test('every row value is a scalar the serializer can emit', () => {
  // The general form of the [object Object] bug: ANY object-valued field would
  // be coerced by lib/serialize.js. Checking the serialized output covers the
  // fields that exist today and any field added later.
  const src = serializeArray('COUNTY_CACHED_DATA', countyRowsFromEvents(EVENTS));
  assert.ok(!src.includes('[object Object]'), 'serialized rows must not contain [object Object]');
  assert.ok(!/:\s*"undefined"/.test(src), 'serialized rows must not contain the string "undefined"');
  for (const row of countyRowsFromEvents(EVENTS)) {
    for (const [k, v] of Object.entries(row)) {
      assert.ok(v === null || ['string', 'number', 'boolean'].includes(typeof v),
        `${k} must be a scalar, got ${typeof v}`);
    }
  }
});

// ── pickAgendaFile ────────────────────────────────────────────────────────
// Every case here is one where the old `f.type === 'Agenda'` test returned
// nothing and the site then told a reader an agenda that was sitting on the
// county portal "hasn't been posted yet".

test('a plain Agenda file wins over minutes and packets, whatever the order', () => {
  const pick = pickAgendaFile([
    { type: 'Minutes', fileId: 1 },
    { type: 'Agenda Packet', fileId: 2 },
    { type: 'Agenda', fileId: 3 },
  ]);
  assert.equal(pick.fileId, 3);
});

test('an agenda-packet type is used when there is no plain Agenda', () => {
  assert.equal(pickAgendaFile([{ type: 'Minutes', fileId: 1 }, { type: 'Agenda Packet', fileId: 2 }]).fileId, 2);
  assert.equal(pickAgendaFile([{ type: 'Revised Agenda', fileId: 7 }]).fileId, 7);
  assert.equal(pickAgendaFile([{ type: 'agenda', fileId: 8 }]).fileId, 8);
});

test('a file with no type is matched on its name', () => {
  const pick = pickAgendaFile([{ type: null, name: 'BOCC Agenda 09-02-2026.pdf', fileId: 1980 }]);
  assert.equal(pick.fileId, 1980);
});

test('minutes never masquerade as an agenda', () => {
  // "Agenda and Minutes" is the record of a meeting that already happened.
  assert.equal(pickAgendaFile([{ type: 'Minutes', name: 'Agenda and Minutes 8-19.pdf', fileId: 4 }]), null);
});

test('no agenda means null, never a guessed file id', () => {
  // The whole point of the never-link-to-an-agenda-that-doesn't-exist rule:
  // an event with only a packet-less notice must produce NO url.
  assert.equal(pickAgendaFile([]), null);
  assert.equal(pickAgendaFile(undefined), null);
  assert.equal(pickAgendaFile([{ type: 'Minutes', fileId: 1 }]), null);
  assert.equal(pickAgendaFile([{ type: 'Agenda' }]), null);   // no fileId → unusable
});

test('describePublishedFiles says what the API actually returned', () => {
  assert.equal(describePublishedFiles([]), 'none');
  assert.equal(
    describePublishedFiles([{ type: 'Packet', name: 'x.pdf', fileId: 5 }, { type: null, name: null, fileId: 6 }]),
    'Packet:x.pdf#5 | ?:?#6');
});

test('pickPacketFile finds the "Agenda Packet" file, never the plain agenda or minutes', () => {
  const { pickPacketFile } = require('../lib/civicclerk-events.js');
  const files = [
    { fileId: 2015, type: 'Agenda', name: '20260930-BOCC-Agenda' },
    { fileId: 2019, type: 'Agenda Packet', name: '20260930-BOCC-Packet' },
  ];
  assert.equal(pickPacketFile(files).fileId, 2019);
  assert.equal(pickPacketFile([{ fileId: 1, type: 'Agenda', name: 'Agenda' }]), null);
  assert.equal(pickPacketFile([{ fileId: 3, type: '', name: 'Packet and Minutes' }]), null);
  assert.equal(pickPacketFile([{ fileId: 4, type: '', name: 'Full Packet' }]).fileId, 4);
});

test('countyRowsFromEvents sets packetUrl only from a real packet file', () => {
  const { countyRowsFromEvents } = require('../lib/civicclerk-events.js');
  const rows = countyRowsFromEvents([
    { id: 1073, eventName: 'Board of County Commissioners Work Session', startDateTime: '2026-09-30T09:30:00Z',
      publishedFiles: [{ fileId: 2015, type: 'Agenda' }, { fileId: 2019, type: 'Agenda Packet' }] },
    { id: 888, eventName: 'Board of County Commissioners Meeting', startDateTime: '2026-10-07T09:30:00Z', publishedFiles: [] },
  ]);
  assert.equal(rows[0].packetUrl, 'https://sanmiguelcoco.portal.civicclerk.com/event/1073/files/agenda/2019');
  assert.equal(rows[1].packetUrl, undefined);
});

// ── Moved, replaced and removed meetings ──────────────────────────────────
// The real case (2026-12-27): the county moved the Open Space Commission's
// December meeting, event 1060, from Dec 28 to Dec 14. The site kept Dec 28.

const DEC27 = new Date('2026-12-27T18:00:00Z');
const FULL = { now: DEC27, complete: true, through: new Date('2027-03-27T18:00:00Z') };
const ev = (id, eventName, startDateTime, categoryName = 'General', extra = {}) =>
  ({ id, eventName, startDateTime, categoryName, ...extra });
const row = (civicClerkId, date, title, type = 'other', extra = {}) =>
  ({ date, time: '4:00 PM', title, type, location: '', civicClerkId, note: null, ...extra });
const agenda = (id, file) => `https://sanmiguelcoco.portal.civicclerk.com/event/${id}/files/agenda/${file}`;
const merge = (existing, events, opts = FULL) => {
  const dropped = [];
  const rows = mergeCountyRows(existing, countyRowsFromEvents(events),
    { ...opts, onDrop: (r, why, to) => dropped.push([r.civicClerkId, r.date, why, to && to.date]) });
  return { rows, dropped, list: rows.map((r) => `${r.date} ${r.title}`) };
};
const OPEN_SPACE_JAN = ev(1061, 'Open Space Commission Meeting', '2027-01-25T16:00:00Z');

test('a meeting moved to an EARLIER date that has already passed leaves its old date', () => {
  const { list, dropped } = merge(
    [row(1060, 'December 28, 2026', 'Open Space Commission Meeting'), row(1061, 'January 25, 2027', 'Open Space Commission Meeting')],
    [ev(1060, 'Open Space Commission Meeting', '2026-12-14T16:00:00Z'), OPEN_SPACE_JAN]);
  assert.deepEqual(list, ['December 14, 2026 Open Space Commission Meeting', 'January 25, 2027 Open Space Commission Meeting']);
  assert.deepEqual(dropped, [[1060, 'December 28, 2026', 'moved', 'December 14, 2026']]);
});

test('a meeting moved to a LATER date leaves its old date, and keeps its own agenda', () => {
  const { rows, list } = merge(
    [row(1061, 'January 25, 2027', 'Open Space Commission Meeting', 'other', { agendaUrl: agenda(1061, 5), note: 'Moved to room B on the 25th' })],
    [ev(1061, 'Open Space Commission Meeting', '2027-02-01T16:00:00Z')]);
  assert.deepEqual(list, ['February 1, 2027 Open Space Commission Meeting']);
  assert.equal(rows[0].agendaUrl, agenda(1061, 5));
  assert.equal(rows[0].note, null, 'a note typed for the old date does not follow the meeting');
});

test('a move is honored even when the fetch was cut short', () => {
  // Seeing the event on its new date is proof enough; completeness only matters
  // for concluding that an event is GONE.
  const { list } = merge(
    [row(1060, 'December 28, 2026', 'Open Space Commission Meeting'), row(1122, 'January 6, 2027', 'Board of County Commissioners Meeting', 'bocc')],
    [ev(1060, 'Open Space Commission Meeting', '2026-12-30T16:00:00Z')], { now: DEC27, complete: false });
  assert.deepEqual(list, ['December 30, 2026 Open Space Commission Meeting', 'January 6, 2027 Board of County Commissioners Meeting']);
});

test('two different boards on one day are two meetings, each with its own agenda', () => {
  // Dec 14: the Fair Board overwrote Open Space and kept Open Space's agenda.
  const { rows } = merge(
    [row(1187, 'December 14, 2026', 'San Miguel Basin Fair Board', 'other', { agendaUrl: agenda(1060, 2097) })],
    [ev(1060, 'Open Space Commission Meeting', '2026-12-14T16:00:00Z'), ev(1187, 'San Miguel Basin Fair Board', '2026-12-14T19:00:00Z')]);
  assert.deepEqual(rows.map((r) => [r.time, r.title, r.agendaUrl]), [
    ['4:00 PM', 'Open Space Commission Meeting', undefined],
    ['7:00 PM', 'San Miguel Basin Fair Board', undefined],
  ]);
});

test('swapping two meetings between dates moves both', () => {
  const { list } = merge(
    [row(1, 'January 6, 2027', 'A Board'), row(2, 'January 13, 2027', 'B Board')],
    [ev(1, 'A Board', '2027-01-13T16:00:00Z'), ev(2, 'B Board', '2027-01-06T16:00:00Z')]);
  assert.deepEqual(list, ['January 6, 2027 B Board', 'January 13, 2027 A Board']);
});

test('deleted and re-entered under a new event number shows once', () => {
  const { rows, dropped } = merge(
    [row(1122, 'January 6, 2027', 'Board of County Commissioners Meeting', 'bocc')],
    [ev(1200, 'BOCC Special Meeting', '2027-01-06T09:30:00Z', 'Board of County Commissioners')]);
  assert.deepEqual(rows.map((r) => r.civicClerkId), [1200]);
  assert.equal(dropped[0][2], 'replaced');
});

test('the same meeting entered twice under two event numbers is one card', () => {
  const { rows } = merge([], [OPEN_SPACE_JAN, { ...OPEN_SPACE_JAN, id: 9999 }]);
  assert.equal(rows.length, 1);
});

test('an upcoming meeting the county took off its calendar comes off the site', () => {
  const { list, dropped } = merge(
    [row(1075, 'January 7, 2027', 'Lodging Tax Panel Meeting'), row(1061, 'January 25, 2027', 'Open Space Commission Meeting')],
    [OPEN_SPACE_JAN]);
  assert.deepEqual(list, ['January 25, 2027 Open Space Commission Meeting']);
  assert.deepEqual(dropped, [[1075, 'January 7, 2027', 'removed', null]]);
});

// The opposite mistake: nothing below may remove a meeting.

test('a cancelled meeting still on the county calendar stays listed', () => {
  const { list } = merge(
    [row(1075, 'January 7, 2027', 'Lodging Tax Panel Meeting')],
    [ev(1075, 'CANCELLED - Lodging Tax Panel Meeting', '2027-01-07T13:00:00Z')]);
  assert.deepEqual(list, ['January 7, 2027 CANCELLED - Lodging Tax Panel Meeting']);
});

test('a past meeting stays even if its event later disappears', () => {
  const { list } = merge([row(1107, 'December 18, 2026', 'Board of County Commissioners Special Meeting', 'bocc')], [OPEN_SPACE_JAN]);
  assert.ok(list.includes('December 18, 2026 Board of County Commissioners Special Meeting'));
});

test('an empty or cut-short feed removes nothing', () => {
  const existing = [row(1075, 'January 7, 2027', 'Lodging Tax Panel Meeting'), row(1061, 'January 25, 2027', 'Open Space Commission Meeting')];
  assert.equal(merge(existing, [], { now: DEC27, complete: false }).rows.length, 2);
  assert.equal(merge(existing, [OPEN_SPACE_JAN], { ...FULL, complete: false }).rows.length, 2);
});

test('a "complete" feed missing a large share of meetings is not believed', () => {
  const existing = Array.from({ length: 9 }, (_, i) => row(100 + i, `January ${10 + i}, 2027`, `Board ${i}`));
  const events = existing.slice(0, 4).map((r, i) => ev(r.civicClerkId, r.title, `2027-01-${10 + i}T16:00:00Z`));
  const { rows, dropped } = merge(existing, events);
  assert.equal(rows.length, 9);
  assert.deepEqual(dropped, []);
});

test('a meeting past the end of the fetched range is not treated as gone', () => {
  const { rows } = merge([row(1200, 'April 7, 2027', 'Board of County Commissioners Meeting', 'bocc')], [OPEN_SPACE_JAN]);
  assert.equal(rows.length, 2);
});

test('hand-typed meetings without an event number are never removed as gone', () => {
  const { list } = merge([{ date: 'January 12, 2027', type: 'ssr', title: 'Housing Code Update -- SSR Meeting #9' }], [OPEN_SPACE_JAN]);
  assert.ok(list.includes('January 12, 2027 Housing Code Update -- SSR Meeting #9'));
});

test('a hand-typed row merges with its own board, not another one that day', () => {
  const { rows } = merge(
    [{ date: 'January 25, 2027', type: 'other', title: 'Open Space Commission Meeting', note: 'Bring boots.' }],
    [ev(5, 'San Miguel Basin Fair Board', '2027-01-25T19:00:00Z'), OPEN_SPACE_JAN]);
  assert.equal(rows.length, 2);
  assert.equal(rows.find((r) => r.civicClerkId === 1061).note, 'Bring boots.');
  assert.equal(rows.find((r) => r.civicClerkId === 5).note, null);
});

test('merging the same feed twice changes nothing', () => {
  const events = [ev(1060, 'Open Space Commission Meeting', '2026-12-14T16:00:00Z'), ev(1187, 'San Miguel Basin Fair Board', '2026-12-14T19:00:00Z'), OPEN_SPACE_JAN];
  const once = merge([row(1060, 'December 28, 2026', 'Open Space Commission Meeting')], events).rows;
  const twice = merge(once, events);
  assert.deepEqual(twice.rows, once);
  assert.deepEqual(twice.dropped, []);
});

test('a moved meeting takes its old summary with it, so the old date cannot come back', () => {
  // getCountyCachedMeetings() makes a card from any upcoming county summary
  // that has no row.
  const keys = [
    'county|2026-12-28|Open Space Commission Meeting',
    'county|2026-12-14|Open Space Commission Meeting',
    'county|2027-01-12|Housing Code Update -- SSR Meeting #9',
    'telluride|2026-12-28|Open Space Commission Meeting',
  ];
  const rows = [row(1060, 'December 14, 2026', 'Open Space Commission Meeting')];
  assert.deepEqual(
    staleCountyKeys(keys, [row(1060, 'December 28, 2026', 'Open Space Commission Meeting')], rows),
    ['county|2026-12-28|Open Space Commission Meeting']);
  assert.deepEqual(staleCountyKeys(keys, [], rows), [], 'nothing dropped, nothing cleared');
  // Re-entered under a new number on the same day: the summary is still right.
  assert.deepEqual(staleCountyKeys(keys, [row(1, 'December 14, 2026', 'Open Space Commission Meeting')], rows), []);
});
