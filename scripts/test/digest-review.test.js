// Sunday digest review (scripts/digest-review.js): date-badge checks and the
// per-reader variant used for the size check.
const test = require('node:test');
const assert = require('node:assert');
const RR = require('../lib/recap-regions.js');
const { checkDates, variant } = require('../digest-review.js');

const WEEK = { weekStart: '2026-10-05' };

test('a badge whose weekday matches and sits in the window passes', () => {
  assert.deepStrictEqual(checkDates('weekly', '<span>TUE, OCT 6</span>', WEEK), []);
});

// 2026-10-19: last week's recaps left the weekly, so a last-week date there is now an error.
test('weekly: a last-week date is flagged (recaps live in Past Meetings now)', () => {
  assert.ok(checkDates('weekly', '<span>WED, SEP 30</span>', WEEK).length > 0);
});

test('a wrong weekday is flagged high', () => {
  const issues = checkDates('weekly', '<span>WED, OCT 6</span>', WEEK);
  assert.ok(issues.some((x) => x.severity === 'high' && /is a TUE/.test(x.problem)));
});

test('a date outside both windows is flagged', () => {
  const issues = checkDates('weekly', '<span>TUE, OCT 20</span>', WEEK);
  assert.ok(issues.some((x) => /outside/.test(x.problem)));
});

test('Past Meetings only accepts last week', () => {
  assert.ok(checkDates('past', '<span>TUE, OCT 6</span>', WEEK).some((x) => /outside/.test(x.problem)));
  assert.deepStrictEqual(checkDates('past', '<span>TUE, SEP 29</span>', WEEK), []);
});

test('year boundary: a late-December week resolves to the right year', () => {
  assert.deepStrictEqual(checkDates('weekly', '<span>MON, JAN 4</span>', { weekStart: '2027-01-04' }), []);
  assert.deepStrictEqual(checkDates('past', '<span>TUE, DEC 29</span>', { weekStart: '2027-01-04' }), []);
});

test('variant keeps one region copy and unhides it', () => {
  const html = 'a' + RR.regionBlock('ALL', { 'East End': 'E', 'West End': 'W', 'Ridgway/Ouray': 'O' }) + 'z';
  assert.strictEqual(variant(html, 1), 'aALLz');
  assert.strictEqual(variant(html, 3), 'aWz');
});

const { applyTextFixes, textOf } = require('../digest-review.js');

test('a text fix is applied inside text nodes, to every copy, never to markup', () => {
  const html = '<div>WHEN? Doors at 6:30</div><a href="x">WHEN? Doors at 6:30</a><style>.WHEN{}</style>';
  const issues = [{ fix: { find: 'WHEN? Doors', replace: 'Doors' } }];
  const out = applyTextFixes(html, issues);
  assert.strictEqual(out, '<div>Doors at 6:30</div><a href="x">Doors at 6:30</a><style>.WHEN{}</style>');
  assert.ok(issues[0].fixed);
});

test('a fix that is not found exactly, or would add markup, is left alone', () => {
  const issues = [{ fix: { find: 'not here at all', replace: 'x' } }, { fix: { find: 'Doors at', replace: '<b>Doors</b> at' } }];
  assert.strictEqual(applyTextFixes('<p>Doors at 6:30</p>', issues), '<p>Doors at 6:30</p>');
  assert.ok(!issues[0].fixed && !issues[1].fixed);
});

test('non-ASCII text survives a fix as numeric entities', () => {
  const out = applyTextFixes('<p>Theater&#8217;s show &#8212; tonight</p>', [{ fix: { find: 'show', replace: 'musical' } }]);
  assert.strictEqual(out, '<p>Theater&#8217;s musical &#8212; tonight</p>');
});

test('text extraction joins a word bolded in two pieces', () => {
  assert.ok(textOf('<div>Restoration <strong>Pl</strong>an site walk</div>').includes('Restoration Plan site walk'));
});

// 2026-11-08: the review edited an approved, already-sent Past Meetings email,
// breaking its approval hash. Approved digests are reported on, never edited;
// sent ones are skipped.
const { approvalState } = require('../digest-review.js');
const fs = require('fs');
const os = require('os');
const path = require('path');
function fakeRepo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'review-'));
  fs.mkdirSync(path.join(root, 'digest')); fs.mkdirSync(path.join(root, 'data'));
  for (const [f, v] of Object.entries(files)) fs.writeFileSync(path.join(root, f), JSON.stringify(v));
  return root;
}
const PAST = { subject: 'Past Meetings - October 30 - November 5, 2026', weekStart: '2026-11-09' };

test('a digest with a matching lock is locked; a sent subject is sent', () => {
  const root = fakeRepo({
    'digest/past.lock.json': { weekStart: '2026-11-09', subject: PAST.subject, sha256: 'abc' },
    'data/sent-broadcasts.json': [{ subject: PAST.subject, sentAt: '2026-11-07T15:12:15.946Z' }],
  });
  assert.deepStrictEqual(approvalState('past', PAST, root), { locked: true, held: false, sent: true, sentAt: '2026-11-07' });
});

test('a stale lock (other week) and an unsent subject leave the digest open', () => {
  const root = fakeRepo({
    'digest/past.lock.json': { weekStart: '2026-11-02', subject: 'older' },
    'data/sent-broadcasts.json': [{ subject: 'something else' }],
  });
  assert.deepStrictEqual(approvalState('past', PAST, root), { locked: false, held: false, sent: false, sentAt: '' });
});

test('no lock file and no sent archive is simply open', () => {
  assert.deepStrictEqual(approvalState('weekly', { subject: 'x', weekStart: '2026-11-09' }, fakeRepo({})), { locked: false, held: false, sent: false, sentAt: '' });
});

// 2026-12-05 (Morgan): once a draft goes to John (Week Ahead) or Emily (Past
// Meetings), the bot never changes it — an editor freeze marks it "held".
test('an editor freeze holds its digest until it expires', () => {
  const WK = { subject: 'The Week Ahead Outlook - December 7 - December 13, 2026', weekStart: '2026-12-07' };
  const future = new Date(Date.now() + 864e5).toISOString(), past = new Date(Date.now() - 864e5).toISOString();
  assert.strictEqual(approvalState('weekly', WK, fakeRepo({ 'digest/freeze.json': { editor: true, weekStart: '2026-12-07', until: future } })).held, true);
  assert.strictEqual(approvalState('past', PAST, fakeRepo({ 'digest/past.freeze.json': { editor: true, weekStart: '2026-11-09', until: future } })).held, true);
  // A plain Sunday-review freeze (no editor flag), an expired hold, or another week's hold doesn't count.
  assert.strictEqual(approvalState('weekly', WK, fakeRepo({ 'digest/freeze.json': { weekStart: '2026-12-07', until: future } })).held, false);
  assert.strictEqual(approvalState('weekly', WK, fakeRepo({ 'digest/freeze.json': { editor: true, weekStart: '2026-12-07', until: past } })).held, false);
  assert.strictEqual(approvalState('weekly', WK, fakeRepo({ 'digest/freeze.json': { editor: true, weekStart: '2026-11-30', until: future } })).held, false);
  // The week's hold doesn't hold the past digest, and vice versa.
  assert.strictEqual(approvalState('past', PAST, fakeRepo({ 'digest/freeze.json': { editor: true, weekStart: '2026-11-09', until: future } })).held, false);
});
