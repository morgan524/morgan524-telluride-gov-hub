// house-style.js — John Metzger's copy-editing rules for the Week Ahead,
// applied to the generated text so his weekly Word edits shrink over time.
//
// Morgan 2026-11-28 / 2026-12-05: "learn any new style he consistently uses to
// apply to future as well." Each rule below is one John made on a real draft
// (Nov 30, Dec 7 and Dec 14 2026 Week Ahead). Deterministic text fixes live here;
// the wording rules a regex can't apply (don't restate the meeting's name or
// date, no item counts, spell out whose "staff") go to the AI writers through
// HOUSE_STYLE_PROMPT.
//
// Used by scripts/weekly-email.js on every meeting summary, event title,
// summary and venue, and the intro, so the Word copy John edits and the HTML
// that sends carry the same text. Pinned by scripts/test/house-style.test.js.

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December';

// No serial (Oxford) comma: "drumming, body percussion, and dance" →
// "drumming, body percussion and dance". Only short list items (no clause
// punctuation, ≤ 40 chars each) so a comma joining two clauses is left alone.
// The comma stays when the item before it already contains "and"/"or"
// (Dec 14: John restored "natural systems and water, and community
// resilience" — without it the last two items run together).
function noOxfordComma(s) {
  return s.replace(/((?:^|[\s(:—–])[^,.;:!?—–()\n]{1,40}, ([^,.;:!?—–()\n]{1,40})),( (?:and|or) )/g,
    (m, list, prev, conj) => (/\b(?:and|or)\b/.test(prev) ? m : list + conj));
}

// Full clock times (Nov 30 "6 to 9 PM" → "6:00 to 9:00 PM";
// Dec 7 "4 to 7 PM" → "4:00 PM to 7:00 PM"). Bare hours gain ":00", a range
// carries AM/PM on both ends, and "pm"/"p.m." become "PM".
function fullTimes(s) {
  const ap = (x) => x.replace(/\./g, '').toUpperCase();
  // "p.m." keeps its closing period when it also ends the sentence
  // ("at 4 p.m. Both at…" → "at 4:00 PM. Both at…").
  const tail = (a, str, end) => (/\.$/.test(a) && /^\s+[A-Z]/.test(str.slice(end)) ? '.' : '');
  return s
    .replace(/\b(\d{1,2})(?::(\d{2}))?\s?(?:to|-|–)\s?(\d{1,2})(?::(\d{2}))?\s?([ap](?:\.m\.|m))(?![a-z])/gi,
      (m, h1, m1, h2, m2, a, off, str) => `${h1}:${m1 || '00'} ${ap(a)} to ${h2}:${m2 || '00'} ${ap(a)}` + tail(a, str, off + m.length))
    .replace(/\b(\d{1,2})(?::(\d{2}))?\s?([ap](?:\.m\.|m))(?![a-z])/gi,
      (m, h, mm, a, off, str) => `${h}:${mm || '00'} ${ap(a)}` + tail(a, str, off + m.length));
}

// Dates in prose: no ordinals ("December 11th" → "December 11") and no year
// when it is the digest's own year ("December 8, 2026" → "December 8").
function plainDates(s, year) {
  s = s.replace(new RegExp(`\\b(${MONTHS}) (\\d{1,2})(?:st|nd|rd|th)\\b`, 'g'), '$1 $2');
  if (year) s = s.replace(new RegExp(`\\b(${MONTHS}) (\\d{1,2}), ${year}\\b`, 'g'), '$1 $2');
  return s;
}

// Prose punctuation: "--" is an em dash (Dec 7 comment: "Make this an em
// dash"); street directionals take no period ("434 W. Columbia" → "434 W Columbia").
function punctuation(s) {
  return s
    .replace(/\s+--\s+/g, ' — ')
    .replace(/\b([NSEW])\. (?=[A-Z][a-z])/g, '$1 ');
}

// Event-copy cleanups (Dec 14 2026 draft):
//  - an all-caps promo shout opening the blurb goes
//    ("LIVE @ THE SHERIDAN OPERA HOUSE! Based on…" → "Based on…");
//  - "Doors at 6:30 PM" → "Doors open at 6:30 PM";
//  - a street "Ave" in prose is spelled out ("700 W Pacific Ave" → "700 W Pacific Avenue");
//  - "Join us on Monday, December 14 at 5:30 for an evening…" → "Join us for an
//    evening…" (the card already carries the date and time).
const WEEKDAYS = 'Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday';
function eventCopy(s) {
  return s
    .replace(/^(?:[A-Z0-9@&'’.,:\- ]*[A-Z]{2}[A-Z0-9@&'’.,:\- ]*!\s+)+(?=[A-Z][a-z])/, '')
    .replace(/\bDoors at (?=\d)/g, 'Doors open at ')
    .replace(/\b(\d+ (?:[NSEW] )?[A-Z][a-z]+) Ave\b\.?/g, '$1 Avenue')
    .replace(new RegExp(`\\b(Join us) on (?:${WEEKDAYS}), (?:${MONTHS}) \\d{1,2}(?: at \\d{1,2}(?::\\d{2})?(?: ?[AP]M)?)? (?=for\\b)`, 'g'), '$1 ');
}

// A meeting's summary doesn't restate its own date — the card header already
// carries body + date (Nov 30: "The December 2 Telluride Housing Authority
// Subcommittee meeting has…" → "This meeting has…"; "The December 3 Mountain
// Village Design Review Board agenda…" → "The agenda…"; Dec 7: "on the
// December 10 agenda" → dropped). Meeting summaries only, not events.
function noSelfDate(s) {
  if (!s) return s;
  return String(s).replace(new RegExp(`\\b([Tt]h(?:e|is)) (?:${MONTHS}) \\d{1,2}(?:, \\d{4})? (?:[\\w&'’-]+ ){0,7}?(meeting|work session|session|agenda)\\b`, 'g'),
    (m, det, noun) => noun === 'agenda' ? `${det[0]}he agenda` : `${det[0]}his ${noun}`);
}

// Any running prose: summaries, the intro, Why-This-Matters text.
function proseStyle(s, { year } = {}) {
  if (!s) return s;
  return noOxfordComma(punctuation(eventCopy(plainDates(fullTimes(String(s)), year))));
}

// A title: a spaced hyphen used as a dash becomes an en dash
// ("Noel Night - Moon Bear Jewels" → "Noel Night – Moon Bear Jewels").
function titleStyle(s) {
  if (!s) return s;
  return String(s).replace(/ - /g, ' – ');
}

// A venue/location line: venue and town only.
//  - drop state and ZIP ("Ridgway, CO 81432" → "Ridgway", "Telluride, CO" → "Telluride")
//  - drop an all-caps town that repeats one already named
//    ("Christ Church Telluride, TELLURIDE" → "Christ Church Telluride")
//  - a comma between a street address and its town
//    ("144 Campbell Ln Ridgway" → "144 Campbell Ln, Ridgway")
//  - spaced hyphen → en dash ("Floating Lotus Brewery - 144 …" → "… – 144 …")
function locationStyle(s) {
  if (!s) return s;
  let t = String(s).trim()
    .replace(/,?\s+(?:CO|Colo\.?|Colorado)(?:\s+\d{5}(?:-\d{4})?)?(?=\s*$|\s*[,•·|)])/g, '')
    .replace(/,?\s+\d{5}(?:-\d{4})?(?=\s*$)/, '');
  const m = t.match(/^(.*\S),\s*([A-Z][A-Z .'-]+)$/);
  if (m && new RegExp('\\b' + m[2].trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(m[1])) t = m[1];
  else if (m) t = m[1] + ', ' + m[2].trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  t = t.replace(/\b(\d+ [A-Z][A-Za-z]* (?:St|Ave|Ln|Rd|Dr|Blvd|Way|Ct|Pl|Hwy|Street|Avenue|Lane|Road|Drive))\.? ([A-Z][a-z]+(?: [A-Z][a-z]+)?)$/, '$1, $2');
  return titleStyle(t).replace(/\s{2,}/g, ' ').replace(/[,\s]+$/, '');
}

// Wording rules for the AI writers (the intro and meeting summaries). Every
// line is an edit John made by hand.
const HOUSE_STYLE_PROMPT = [
  'No serial (Oxford) comma: write "budget, staffing and operations", not "budget, staffing, and operations".',
  'Write clock times in full with AM/PM: "6:00 PM", "4:00 PM to 7:00 PM" — never "6 PM" or "4 to 7 PM".',
  'Write dates without ordinals or the current year: "December 11", not "December 11th" or "December 11, 2026".',
  'Do not restate a meeting\'s own name or date inside its description ("This meeting…", "The agenda…", not "The December 3 Design Review Board agenda…").',
  'Do not count agenda items ("six resolutions"); say what they cover.',
  'Spell out abbreviations a reader may not know (write "updated bylaws", not "updated OVFD bylaws"), and say whose staff ("THA staff", "county staff") when "staff" alone is ambiguous.',
  'Give a meeting its proper name once, without doubling the town ("Special Telluride Housing Authority Subcommittee Meeting", not "Telluride Special Telluride Housing Authority…"), and drop a trailing "Meeting" from a body name used as a subject ("The Norwood Water Commission also meets Tuesday").',
  'Spell out a body or acronym on first use, abbreviation in parentheses: "The Historic and Architectural Review Commission (HARC)", "an intergovernmental agreement (IGA)", "Sam Light of CIRSA (Colorado Intergovernmental Risk Sharing Agency)".',
  'Name a district in full: "Telluride Fire Protection District", "the Telluride Regional Airport Authority", "Telluride R-1 School District" — never a bare "Fire District".',
  'Use complete sentences with a verb ("The regional transit authority board meeting discusses routes, funding and operations."), not "Board — topic, topic, topic." fragments.',
].map((x) => '- ' + x).join('\n');

module.exports = { noSelfDate, proseStyle, titleStyle, locationStyle, noOxfordComma, fullTimes, plainDates, HOUSE_STYLE_PROMPT };
