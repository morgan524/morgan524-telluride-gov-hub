// "Never link to an agenda that doesn't exist" (CLAUDE.md) rests on the
// agendaPending / isWeak wording tests in weekly-email.js, mirrored by hand in
// audit-meeting-summaries.js. On 2026-11-29 the Dec 3 P&Z stub read "hasn't
// posted an agenda yet" — verb before noun — and slipped past both, so the
// digest showed "View agenda →" beside "hasn't posted an agenda yet".
//
// weekly-email.js and audit-meeting-summaries.js are scripts, not modules, so
// the regex literals are lifted straight out of the source text here. Two
// contracts: (1) both files carry the SAME literal, (2) every stub wording
// seen in production reads as pending, and a real summary never does.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { isPlaceholderSummary } = require('../lib/clean-text.js');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const literal = (src, name, file) => {
  const m = src.match(new RegExp('const ' + name + ' = (?:\\(s\\) => !s \\|\\| s\\.length < 32 \\|\\| )?(/.*?/i)'));
  assert.ok(m, name + ' literal not found in ' + file);
  return m[1];
};
const toRe = (lit) => new Function('return ' + lit)(); // eslint-disable-line no-new-func

const WEEKLY = read('weekly-email.js');
const AUDIT = read('audit-meeting-summaries.js');

const PENDING = [
  "The December 3 Special Meeting — rescheduled from the cancelled November 5 meeting — hasn't posted an agenda yet.",
  "The November 9 San Miguel Basin Fair Board agenda hasn't been posted yet.",
  'Regular public meeting. The agenda hasn’t been posted yet — details will follow closer to the meeting.',
  'Agenda not yet available.',
  // Dec 8 2026 county Historical Commission stub: noun-first with "no". The
  // card carried HARC's body text and no pending note (Sunday review 2026-12-06).
  'The San Miguel County Historical Commission meets December 8, but no agenda has been posted yet.',
];
const REAL = [
  'The board will consider procurement matters including proposals for a multi-jurisdictional hazard mitigation plan update.',
  'Council takes up a pending application for a conditional-use permit at 208 S Fir Street.',
];

test('agendaPending literal is identical in the digest and the audit', () => {
  assert.equal(literal(WEEKLY, 'agendaPending', 'weekly-email.js'), literal(AUDIT, 'agendaPending', 'audit-meeting-summaries.js'));
});

test('isWeak literal is identical in the digest and the audit', () => {
  assert.equal(literal(WEEKLY, 'isWeak', 'weekly-email.js'), literal(AUDIT, 'isWeak', 'audit-meeting-summaries.js'));
});

test('every production stub wording reads as agenda-pending', () => {
  const pending = toRe(literal(WEEKLY, 'agendaPending', 'weekly-email.js'));
  const weak = toRe(literal(WEEKLY, 'isWeak', 'weekly-email.js'));
  for (const s of PENDING) {
    assert.equal(pending.test(s), true, 'agendaPending: ' + s);
    assert.equal(weak.test(s), true, 'isWeak: ' + s);
    assert.equal(isPlaceholderSummary(s), true, 'isPlaceholderSummary: ' + s);
  }
});

test('a real summary is never agenda-pending', () => {
  const pending = toRe(literal(WEEKLY, 'agendaPending', 'weekly-email.js'));
  const weak = toRe(literal(WEEKLY, 'isWeak', 'weekly-email.js'));
  for (const s of REAL) {
    assert.equal(pending.test(s), false, 'agendaPending: ' + s);
    assert.equal(weak.test(s), false, 'isWeak: ' + s);
    assert.equal(isPlaceholderSummary(s), false, 'isPlaceholderSummary: ' + s);
  }
});
