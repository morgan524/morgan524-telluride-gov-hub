// John Metzger's Week Ahead edits, pinned as before → after pairs taken from
// his tracked changes (Nov 30, Dec 7 and Dec 14 2026). See scripts/lib/house-style.js.
const test = require('node:test');
const assert = require('node:assert');
const { proseStyle, titleStyle, locationStyle, noSelfDate } = require('../lib/house-style.js');

test('no serial comma in short lists', () => {
  assert.strictEqual(proseStyle('The town council — ordinances, budget, and local policy.'),
    'The town council — ordinances, budget and local policy.');
  assert.strictEqual(proseStyle('drumming, and body percussion'), 'drumming, and body percussion'); // two items: not a list
  assert.strictEqual(proseStyle('Pezzella, Smith, and Zoe Dohnal'), 'Pezzella, Smith and Zoe Dohnal');
  // A comma before "and" that joins clauses with internal punctuation stays.
  const clause = 'comments from Ouray Ice Park Inc., and direction to staff';
  assert.strictEqual(proseStyle(clause), clause);
});

test('full clock times', () => {
  assert.strictEqual(proseStyle('Live music, 4 to 7 PM on most Thursdays'), 'Live music, 4:00 PM to 7:00 PM on most Thursdays');
  assert.strictEqual(proseStyle('6 to 9 PM'), '6:00 PM to 9:00 PM');
  assert.strictEqual(proseStyle('at 7:00 pm and 4 p.m.'), 'at 7:00 PM and 4:00 PM');
  assert.strictEqual(proseStyle('8:30 AM'), '8:30 AM');
  assert.strictEqual(proseStyle('at 4:00 pm. Both at Christ Church'), 'at 4:00 PM. Both at Christ Church');
  assert.strictEqual(proseStyle('at 4 p.m. Both at Christ Church'), 'at 4:00 PM. Both at Christ Church');
  assert.strictEqual(proseStyle('Section 7-4 and Code 5-1303 G'), 'Section 7-4 and Code 5-1303 G');
});

test('dates drop ordinals and the current year', () => {
  assert.strictEqual(proseStyle('Friday, December 11th at 7:00 PM', { year: 2026 }), 'Friday, December 11 at 7:00 PM');
  assert.strictEqual(proseStyle('Colorado Gives Day is December 8, 2026.', { year: 2026 }), 'Colorado Gives Day is December 8.');
  assert.strictEqual(proseStyle('opens December 8, 2027.', { year: 2026 }), 'opens December 8, 2027.');
});

test('punctuation', () => {
  assert.strictEqual(proseStyle('$120-150M+ -- leaving a gap'), '$120-150M+ — leaving a gap');
  assert.strictEqual(proseStyle('Christ Church, 434 W. Columbia.'), 'Christ Church, 434 W Columbia.');
});

test('titles use an en dash', () => {
  assert.strictEqual(titleStyle('Noel Night - Moon Bear Jewels'), 'Noel Night – Moon Bear Jewels');
});

test('locations: venue and town only', () => {
  assert.strictEqual(locationStyle('The Alibi • Telluride, CO'), 'The Alibi • Telluride');
  assert.strictEqual(locationStyle('Mountain Village, CO'), 'Mountain Village');
  assert.strictEqual(locationStyle('Ridgway, CO 81432'), 'Ridgway');
  assert.strictEqual(locationStyle('Floating Lotus Brewery - 144 Campbell Ln Ridgway CO 81432'), 'Floating Lotus Brewery – 144 Campbell Ln, Ridgway');
  assert.strictEqual(locationStyle('Christ Church Telluride, TELLURIDE'), 'Christ Church Telluride');
  assert.strictEqual(locationStyle('Sheridan Opera House · Telluride'), 'Sheridan Opera House · Telluride');
});

test('a meeting summary does not restate its own date', () => {
  assert.strictEqual(noSelfDate('The December 2 Telluride Housing Authority Subcommittee meeting has one appeal.'), 'This meeting has one appeal.');
  assert.strictEqual(noSelfDate('The December 3 Mountain Village Design Review Board agenda is short.'), 'The agenda is short.');
  assert.strictEqual(noSelfDate('The December 9 BOCC regular meeting is anchored by budget.'), 'This meeting is anchored by budget.');
  assert.strictEqual(noSelfDate('Two public hearings anchor this December 8 meeting.'), 'Two public hearings anchor this meeting.');
  assert.strictEqual(noSelfDate('One substantive item on the December 10 agenda: the fee.'), 'One substantive item on the agenda: the fee.');
  assert.strictEqual(noSelfDate('Applicants were disqualified from the December 11 Spruce lottery.'), 'Applicants were disqualified from the December 11 Spruce lottery.');
});

test('Dec 14: serial comma kept when the item before it contains "and"', () => {
  assert.strictEqual(proseStyle('transportation and land use, natural systems and water, and community resilience.'),
    'transportation and land use, natural systems and water, and community resilience.');
  assert.strictEqual(proseStyle('Pezzella, Smith, and Zoe Dohnal'), 'Pezzella, Smith and Zoe Dohnal');
});

test('Dec 14: event copy cleanups', () => {
  assert.strictEqual(proseStyle('LIVE @ THE SHERIDAN OPERA HOUSE! Based on the beloved holiday film.'), 'Based on the beloved holiday film.');
  assert.strictEqual(proseStyle('Doors at 6:30 PM.'), 'Doors open at 6:30 PM.');
  assert.strictEqual(proseStyle('covering Buildings C/B/A at 700 W Pacific Ave, all carried forward'), 'covering Buildings C/B/A at 700 W Pacific Avenue, all carried forward');
  assert.strictEqual(proseStyle('Join us on Monday, December 14 at 5:30 for an evening with Amy Irvine.'), 'Join us for an evening with Amy Irvine.');
  assert.strictEqual(proseStyle('Live music, NO COVER.'), 'Live music, NO COVER.');
});
