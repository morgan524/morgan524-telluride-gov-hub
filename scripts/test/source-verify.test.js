'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const sv = require('../lib/source-verify.js');
const { sanitizeRecords } = require('../lib/sanitize.js');

test('quoteFound: only a real quote from the page counts', () => {
  const page = 'Doors at 6:30 PM.  Show starts  at 7:00 PM — Sheridan Opera House';
  assert.equal(sv.quoteFound('show starts at 7:00 pm', page), true);   // case + spacing ignored
  assert.equal(sv.quoteFound('Show starts at 8:00 PM', page), false);  // invented
  assert.equal(sv.quoteFound('7 PM', page), false);                    // too short to prove anything
  assert.equal(sv.quoteFound('', page), false);
});

test('groupEventsByPage: window, grouping by link, soonest first, cap', () => {
  const ev = [
    { title: 'Later', href: 'https://a.org/later', date: '2027-01-10', time: '7:00 PM' },
    { title: 'Series', href: 'https://a.org/series', date: '2027-01-08' },
    { title: 'Series', href: 'https://a.org/series', date: '2027-01-03' },
    { title: 'Past', href: 'https://a.org/past', date: '2026-12-30' },
    { title: 'Far', href: 'https://a.org/far', date: '2027-03-01' },
    { title: 'NoLink', href: '', date: '2027-01-04' },
    { title: 'Pdf', href: 'https://a.org/flyer.pdf', date: '2027-01-04' },
    { title: 'Frag', href: 'https://a.org/calendar#eca-event=x', date: '2027-01-04' },
  ];
  const { groups, skipped } = sv.groupEventsByPage(ev, '2027-01-01', 14, 10);
  assert.deepEqual(groups.map(g => g.title), ['Series', 'Later']);
  assert.deepEqual(groups[0].listings.map(l => l.date), ['2027-01-03', '2027-01-08']);
  assert.equal(skipped, 0);
  assert.equal(sv.groupEventsByPage(ev, '2027-01-01', 14, 1).skipped, 1);
});

test('reduceApiList keeps names and dates, drops the rest', () => {
  const rows = sv.reduceApiList({ value: [
    { id: 1, eventName: 'BOCC', startDateTime: '2027-01-07T13:00:00Z', mediaFileSize: 0,
      eventLocation: { address1: 'x' }, publishedFiles: [] },
  ] });
  assert.deepEqual(rows, [{ eventName: 'BOCC', startDateTime: '2027-01-07T13:00:00Z' }]);
  assert.equal(sv.reduceApiList({ value: [{ eventName: 'BOCC', publishedFiles: [{ type: 'Agenda', name: 'Jan 7 Agenda', fileId: 9 }] }] })[0].publishedFiles,
    'Agenda: Jan 7 Agenda');
  assert.deepEqual(sv.reduceApiList([{ Name: 'P&Z', MeetingDateTime: '2027-01-28 17:30' }]),
    [{ Name: 'P&Z', MeetingDateTime: '2027-01-28 17:30' }]);
  assert.deepEqual(sv.reduceApiList({ nope: 1 }), []);
});

test('fillProbeUrl fills today, +30 days and the year', () => {
  assert.equal(sv.fillProbeUrl('x?from={today}&to={plus30}&y={year}', '2027-01-01'),
    'x?from=2027-01-01&to=2027-01-31&y=2027');
});

test('pageDigest puts schema.org event data first and skips a long menu', () => {
  const html = '<script type="application/ld+json">{"@type":"Event","startDate":"2027-01-07T18:00:00-07:00"}</script>' +
    '<nav>' + 'Menu item '.repeat(400) + '</nav><h1>Reel Talk: Sustainable Seafood</h1><p>January 7 at 6 PM</p>';
  const d = sv.pageDigest(html, 3000, 'Reel Talk: Sustainable Seafood');
  assert.match(d, /^STRUCTURED DATA: .*startDate/);
  assert.match(d, /January 7 at 6 PM/);
});

test('deepDiveItems: only items newer than the last edit, and on topic', () => {
  const regexes = { carhenge: [/carhenge/i] };
  const matchTopics = (rx, text) => Object.keys(rx).filter(k => rx[k].some(r => r.test(text)));
  const ctx = {
    localDate: (s) => new Date(s),
    captured: { MEETING_RECAPS: [
      { sourceKey: 'telluride', date: '2026-12-28', title: 'HARC', recap: 'Carhenge continued to February.' },
      { sourceKey: 'telluride', date: '2026-12-10', title: 'Old', recap: 'Carhenge discussed.' },       // before last edit
      { sourceKey: 'telluride', date: '2026-12-29', title: 'Other', recap: 'Nothing relevant.' },
    ] },
    arrays: {},
  };
  const items = sv.deepDiveItems('carhenge', { lastUpdated: '2026-12-22', recent: [], developments: [] },
    ctx, regexes, matchTopics, '2027-01-01');
  assert.deepEqual(items.map(i => i.title), ['HARC']);
});

test('sanitize: same-day event at the same time under two links is one event', () => {
  const out = sanitizeRecords([
    { title: 'Mind Blown Telluride', date: '2027-01-02T17:30:00-07:00', link: 'https://koto.org/e/1/' },
    { title: 'Mind Blown Telluride', date: '2027-01-02T17:30:00-07:00', link: 'https://koto.org/e/2/' },  // dropped
    { title: 'Matinee', date: '2027-01-03', time: '2:00 PM', link: 'https://a.org/1' },
    { title: 'Matinee', date: '2027-01-03', time: '7:00 PM', link: 'https://a.org/2' },                   // real second session
  ], 'KOTO_COMMUNITY_EVENTS');
  assert.equal(out.filter(o => o.title === 'Mind Blown Telluride').length, 1);
  assert.equal(out.filter(o => o.title === 'Matinee').length, 2);
});

test('sanitize: one story under two URLs is dropped; letters and other arrays are left alone', () => {
  const dup = [
    { title: "'Raised on snow,' a ski instructor's endless winter", date: 'December 28, 2026', href: 'https://t.com/a' },
    { title: "'Raised on snow,' a ski instructor's endless winter", date: 'December 28, 2026', href: 'https://t.com/b' },
    { title: 'Letter to the editor: on parking in town', date: 'December 28, 2026', href: 'https://t.com/c' },
    { title: 'Letter to the editor: on parking in town', date: 'December 28, 2026', href: 'https://t.com/d' },
  ];
  const out = sanitizeRecords(dup, 'TELLURIDE_TIMES_ARTICLES');
  assert.equal(out.length, 3);
  assert.equal(sanitizeRecords(dup, 'SOME_CACHED_DATA').length, 4);
});

test('clockMinutes reads the common time spellings', () => {
  assert.equal(sv.clockMinutes('7:30 PM'), 19 * 60 + 30);
  assert.equal(sv.clockMinutes('4pm'), 16 * 60);
  assert.equal(sv.clockMinutes('12:00 AM'), 0);
  assert.equal(sv.clockMinutes('3 - 6pm'), null);
  assert.equal(sv.clockMinutes(''), null);
});

test('confirmMismatch: a model "mismatch" must survive the arithmetic', () => {
  const L = [{ date: '2027-01-02', time: '5:00 PM' }];
  // a date range that includes our date is not a date error
  assert.equal(sv.confirmMismatch('date', { pageStartDate: '2027-01-02', pageEndDate: '2027-01-03' }, L, '2027-01-02'), false);
  assert.equal(sv.confirmMismatch('date', { pageStartDate: '2026-08-04', pageEndDate: '2026-08-25' }, L, '2027-01-02'), true);
  assert.equal(sv.confirmMismatch('date', { pageStartDate: '' }, L, '2027-01-02'), false);
  // same start time, or no time on our side, is not a time error
  assert.equal(sv.confirmMismatch('time', { pageStartTime: '5:00 PM' }, L, '2027-01-02'), false);
  assert.equal(sv.confirmMismatch('time', { pageStartTime: '3:00 PM' }, L, '2027-01-02'), true);
  assert.equal(sv.confirmMismatch('time', { pageStartTime: '7:30 PM' }, [{ date: '2027-01-02', time: '' }], '2027-01-02'), false);
  // an exhibit that opened earlier with no end date is unconfirmed, not an error
  assert.equal(sv.confirmMismatch('date', { pageStartDate: '2026-12-04', pageEndDate: '' }, L, '2027-01-02'), 'soft');
  // venue: the same place with more detail is not a mismatch; a town-only listing proves nothing
  const V = [{ date: '2027-01-06', location: 'Wilkinson Public Library, Telluride' }];
  assert.equal(sv.confirmMismatch('venue', {}, V, '2027-01-06', 'Wilkinson Public Library 100 West Pacific Ave'), false);
  assert.equal(sv.confirmMismatch('venue', {}, V, '2027-01-06', 'Held at the Sheridan Opera House'), true);
  assert.equal(sv.confirmMismatch('venue', {}, [{ date: '2027-01-06', location: 'Mountain Village, CO' }], '2027-01-06', 'SHOW Bar'), false);
});

test('a recurring page whose structured data holds our date agrees with us', () => {
  const ev = (d) => ({ '@type': 'Event', name: 'Winter Break', description: 'x'.repeat(400), startDate: d, endDate: d.slice(0, 10) });
  const html = '<script type="application/ld+json">' + JSON.stringify(
    ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2027-01-01', '2027-01-12T16:00:00-07:00'].map(ev)) + '</script>';
  const occ = sv.jsonLdOccurrences(html);
  assert.equal(occ.length, 6);
  assert.match(sv.pageDigest(html, 8000, ''), /ALL DATES IN STRUCTURED DATA: .*2027-01-01/);
  const cut = { pageStartDate: '2026-12-21', pageEndDate: '2026-12-24' };
  assert.equal(sv.confirmMismatch('date', cut, [{ date: '2027-01-01' }], '2027-01-01', '', occ), false);
  assert.equal(sv.confirmMismatch('date', cut, [{ date: '2027-01-03' }], '2027-01-03', '', occ), true);
  // standing text says 6 p.m.; the calendar entry for our date says 4 p.m.
  const L = [{ date: '2027-01-12', time: '4:00 PM' }];
  assert.equal(sv.confirmMismatch('time', { pageStartTime: '6:00 PM' }, L, '2027-01-12', '', occ), false);
  assert.equal(sv.confirmMismatch('time', { pageStartTime: '6:00 PM' }, [{ date: '2027-01-12', time: '5:00 PM' }], '2027-01-12', '', occ), true);
});

test('doors vs. show time is not a time error', () => {
  const evidence = 'Bar Opens 6pm, Live Music 7-8:30pm';
  assert.deepEqual(sv.quotedStartTimes(evidence), [18 * 60, 19 * 60]);
  const at = (time) => sv.confirmMismatch('time', { pageStartTime: '6:00 PM', evidence }, [{ date: '2027-01-05', time }], '2027-01-05');
  assert.equal(at('7:00 PM'), false);
  assert.equal(at('5:00 PM'), true);
  // the model may quote only the page's "Time 6pm" field (2027-01-01 SHOW Bar)
  const page = 'free to the community. ' + evidence + ' The free music series dates include: The Details Time 6pm';
  const bare = (time, text) => sv.confirmMismatch('time', { pageStartTime: '6:00 PM', evidence: 'Time\n6pm' },
    [{ date: '2027-01-05', time }], '2027-01-05', text);
  assert.equal(bare('7:00 PM', page), false);
  assert.equal(bare('5:00 PM', page), true);
  assert.equal(bare('7:00 PM', 'The Show Bar Time 6pm'), true);
});
