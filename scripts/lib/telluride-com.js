// Telluride.com event pages: the calendar feed (fcEventsData) carries dates
// only, so the start time and venue are read from each event's own page, where
// an "info box" lists them:
//   <h3 class=info-box__subtitle>Time</h3><p>3 - 6pm</div>
//   <h3 class=info-box__subtitle>Area</h3><p>Mountain Village</div>
//   <h3 class=info-box__subtitle>Venue</h3><ul …><li><a href=…>Heritage Plaza</a></ul>
// Real times only (Morgan, 2026-09-29): anything that does not parse as a
// clock time yields '' and the card shows no time.
'use strict';

const strip = (s) => String(s || '')
  .replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;/g, "'")
  .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

function infoSection(html, name) {
  const re = new RegExp('info-box__subtitle[^>]*>\\s*' + name + '\\s*</h3>([\\s\\S]*?)(?:</div>|<h3)', 'i');
  const m = re.exec(String(html || ''));
  return m ? m[1] : '';
}

// "3 - 6pm" → "3:00 PM"; "6:30 - 8:30pm" → "6:30 PM"; "8pm" → "8:00 PM";
// "10am - 2pm" → "10:00 AM"; "Noon" → "12:00 PM". Unreadable → ''.
function parseStartTime(raw) {
  const s = strip(raw).toLowerCase().replace(/\./g, '').replace(/[–—]/g, '-');
  if (!s) return '';
  if (/^noon\b/.test(s)) return '12:00 PM';
  const first = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  if (!first) return '';
  let h = Number(first[1]);
  const min = first[2] || '00';
  if (h < 1 || h > 12 || Number(min) > 59) return '';
  let mer = first[3];
  if (!mer) {
    // "3 - 6pm": the start borrows the end's am/pm — unless that would put the
    // start after the end ("10 - 2pm" starts at 10 AM, not 10 PM).
    const end = s.slice(first[0].length).match(/(?:-|to)\s*(\d{1,2})(?::\d{2})?\s*(am|pm)/);
    if (!end) return '';
    mer = end[2];
    const eh = Number(end[1]) % 12, sh = h % 12;
    if (sh > eh) mer = mer === 'pm' ? 'am' : 'pm';
  }
  return `${h}:${min} ${mer.toUpperCase()}`;
}

function parseEventPage(html) {
  const time = parseStartTime(infoSection(html, 'Time'));
  const area = strip(infoSection(html, 'Area'));
  const venueLi = (infoSection(html, 'Venue').match(/<li[^>]*>([\s\S]*?)(?:<\/li>|<li|<\/ul>|$)/i) || [])[1] || '';
  const venue = strip(venueLi);
  return { time, area, venue };
}

// "Heritage Plaza, Mountain Village" / "Telluride, CO" when no venue is given.
function locationOf(info) {
  if (info.venue && info.area) return `${info.venue}, ${info.area}`;
  if (info.venue) return info.venue;
  if (info.area) return `${info.area}, CO`;
  return '';
}

module.exports = { parseStartTime, parseEventPage, locationOf };
