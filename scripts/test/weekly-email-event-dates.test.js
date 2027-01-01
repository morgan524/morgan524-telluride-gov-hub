// Event dates in the Week Ahead digest, and the Mountain Village recurrence
// parser that feeds it. Found by the Sunday review of 2026-12-06:
//
//  - The Sherbino's Tribe API stamps Colorado Gives Day as "2026-12-08 00:00:00"
//    (no zone). weekly-email.js read that with new Date() — UTC on GitHub's
//    runners — and converted it back to Denver, so the card ran under MON,
//    DEC 7 while its own text said "Colorado Gives Day is December 8".
//  - Mountain Village lists the Bike & Brewery Tour as "Every Monday, 5:30 p.m.
//    departure, summer season"; projecting "every Monday" through the 30-day
//    window put a bike ride on Dec 7 2026 (and Morgan had already pulled the
//    same card from a November draft).
//
// weekly-email.js and content-refresh.js are scripts, not modules, so the two
// definitions are lifted straight out of the source text here.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// `const isoMT = (v) => { ... };` — a single line.
const isoMTSrc = (read('weekly-email.js').match(/^const isoMT = .*$/m) || [])[0];
assert.ok(isoMTSrc, 'isoMT literal not found in weekly-email.js');
const isoMT = new Function(isoMTSrc + '\nreturn isoMT;')(); // eslint-disable-line no-new-func

// `function parseMVWhenText(...) { ... }` up to its closing brace at column 0.
const crSrc = read('content-refresh.js');
const start = crSrc.indexOf('function parseMVWhenText(');
const end = crSrc.indexOf('\n}\n', start);
assert.ok(start > 0 && end > start, 'parseMVWhenText not found in content-refresh.js');
const parseMVWhenText = new Function(crSrc.slice(start, end + 3) + '\nreturn parseMVWhenText;')(); // eslint-disable-line no-new-func

test('isoMT: a zone-less timestamp is a Mountain wall-clock time — its date prefix is the day', () => {
  // Sherbino Tribe API shape (space separator), midnight — the Colorado Gives Day case.
  assert.equal(isoMT('2026-12-08 00:00:00'), '2026-12-08');
  // Telluride Foundation shape (T separator, no offset).
  assert.equal(isoMT('2026-12-08T12:00:00'), '2026-12-08');
  // Fractional seconds without a zone are still wall-clock.
  assert.equal(isoMT('2026-12-08T19:30:00.000'), '2026-12-08');
  // A bare date is already the answer.
  assert.equal(isoMT('2026-12-08'), '2026-12-08');
});

test('isoMT: a timestamp WITH a zone is an instant and converts to the Mountain day', () => {
  // KOTO: midnight Mountain, stated explicitly.
  assert.equal(isoMT('2026-12-11T19:00:00-07:00'), '2026-12-11');
  // Mountain Village: noon UTC is the same Mountain day.
  assert.equal(isoMT('2026-12-07T12:00:00.000Z'), '2026-12-07');
  // Just past UTC midnight is still the PREVIOUS Mountain evening.
  assert.equal(isoMT('2026-12-08T02:00:00Z'), '2026-12-07');
  assert.equal(isoMT(''), '');
  assert.equal(isoMT('not a date'), '');
});

// Local-noon helpers: parseMVWhenText works in the runner's local time.
const ms = (y, m, d) => new Date(y, m - 1, d, 12).getTime();
const days = (list) => list.map((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);

test('parseMVWhenText: a "summer season" weekly series has no winter occurrences', () => {
  // The page's exact wording. Window: Dec 5 2026 – Jan 4 2027 (the 30-day refresh window).
  const out = parseMVWhenText('Every Monday, 5:30 p.m. departure, summer season', ms(2026, 12, 5), ms(2027, 1, 4));
  assert.deepEqual(days(out), []);
});

test('parseMVWhenText: the same series still projects through the summer', () => {
  const out = parseMVWhenText('Every Monday, 5:30 p.m. departure, summer season', ms(2026, 7, 1), ms(2026, 7, 21));
  assert.deepEqual(days(out), ['2026-07-06', '2026-07-13', '2026-07-20']);
});

test('parseMVWhenText: a weekly series without season wording is unchanged in winter', () => {
  // Live Music at Mountain Lodge: "4-7 p.m. most Thursdays-Saturdays" (the
  // "Thursdays" plural is the recurrence marker). Winter text must not be gated.
  const out = parseMVWhenText('November 26, 2026 to April 4, 2027; 4-7 p.m. most Thursdays-Saturdays; all winter', ms(2026, 12, 5), ms(2026, 12, 20));
  assert.deepEqual(days(out), ['2026-12-10', '2026-12-17']);
});

test('parseMVWhenText: a weekly series scoped to a named month stays in that month', () => {
  assert.deepEqual(days(parseMVWhenText('Tuesdays in August', ms(2027, 1, 1), ms(2027, 1, 31))), []);
  assert.deepEqual(days(parseMVWhenText('Tuesdays in August', ms(2026, 7, 28), ms(2026, 8, 12))), ['2026-08-04', '2026-08-11']);
  assert.deepEqual(days(parseMVWhenText('Fridays in November through January', ms(2026, 12, 30), ms(2027, 2, 6))),
    ['2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29']);
});
