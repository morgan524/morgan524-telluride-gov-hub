/* js/gov-helpers.js — bot-managed data + pure helper functions.
 *
 * Loaded by EVERY page (after gov-data.js, before gov-helpers.js if at all).
 *   Legacy index.html:    gov-data.js + gov-helpers.js + gov-helpers.js
 *   v2 standalone pages:  gov-data.js + gov-helpers.js
 *
 * This used to be auto-generated as data-only.js from gov-helpers.js by
 * scripts/extract-data-only.js. As of 2026-05-18 it's the SINGLE SOURCE
 * of truth — both the content-refresh bot and humans edit it directly,
 * and gov-helpers.js no longer carries duplicates of these consts.
 *
 * Depends on gov-data.js (must load first) for COUNTY_CACHED_DATA,
 * MV_CACHED_DATA, COUNTY_CIVICCLERK_BASE, MEETING_ZOOM_LINKS,
 * MEETING_PASSCODES, SCHOOL_ZOOM_LINK, ENTITY_REMOTE, etc.
 */

function truncate(text, maxLen = 200) {
  if (!text || text.length <= maxLen) return text;
  return text.slice(0, maxLen).replace(/\s+\S*$/, '') + '…';
}

function localDate(str) {
  if (!str) return null;
  const s = String(str).trim();
  // ISO format "YYYY-MM-DD..." — split on dash to avoid UTC interpretation.
  //
  // EXCEPT when the string carries an explicit UTC offset ("...T00:30:00Z").
  // That is an INSTANT, not a calendar day, and reading its literal date prefix
  // silently publishes evening events one day late: the Ouray/Ridgway feed
  // stamps a 6:30 PM Mountain show as 00:30Z the NEXT day, so a literal read
  // showed the Sherbino's Sept 1 film on Sept 2 and its "First Friday" concert
  // on a Saturday. Honor the offset and resolve to the Mountain calendar day.
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2}))?/);
  if (iso) {
    if (iso[4]) {
      const inst = new Date(s);
      if (!isNaN(inst)) {
        const mt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver' }).format(inst).split('-');
        return new Date(+mt[0], +mt[1] - 1, +mt[2]);
      }
    }
    return new Date(+iso[1], +iso[2] - 1, +iso[3]);
  }
  // Named month format "Month Day, Year"
  const named = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
  if (named) {
    const d = new Date(named[1] + ' ' + named[2] + ', ' + named[3]);
    // new Date("March 31, 2026") may be UTC — re-create as local
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  // Fallback — parse then force to local midnight.
  // Use UTC components to preserve the intended calendar date when input is a
  // UTC-midnight timestamp (e.g. RFC 2822 RSS pubDate "+0000"). Using local
  // getDate() on a UTC-midnight Date returns the previous day in timezones
  // west of UTC (e.g. MDT = UTC-6).
  const d = new Date(s);
  if (isNaN(d)) return null;
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

// Calendar-date key (YYYY-MM-DD) for a Date built by localDate(). Those Dates
// are local-midnight on the intended calendar day, so the day lives in the
// Date's LOCAL components. Deriving the key via toISOString() (UTC) silently
// shifts the day for evening/timestamped dates or runtimes east of UTC —
// breaking summary / agenda / zoom lookups. Read the local components instead.
// (For date-only meetings in a west-of-UTC browser this is identical to the old
// toISOString().slice(0,10), so it's a zero-regression correctness fix.)
function localDateKey(d) {
  if (!d || isNaN(d)) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// A "meta-summary" / refusal: the model explaining WHY it can't summarize —
// corrupt/garbled text, a paywall, no readable content, "can't be produced",
// "resubmit" — instead of actually summarizing. NEVER show these on a card: a
// blank summary is strictly better than an apology about the source. Used by
// the renderers (local-news.html) AND mirrored in scripts/content-refresh.js so
// such text is never stored in the first place. Kept narrow so it only catches
// refusals, not real summaries that happen to mention access or a document.
function isRefusalSummary(text) {
  if (!text) return false;
  const t = String(text);
  return /\b(?:article|article text|text|content|source)\b[^.!?]{0,60}\b(?:corrupt(?:ed)?|garbl(?:ed)?|unreadable|not readable|no readable content|isn'?t accessible|is not accessible|not accessible|(?:login\/)?paywall|boilerplate)\b/i.test(t)
      || /\b(?:can'?t|cannot|could ?n'?t|couldn'?t|unable to)\b[^.!?]{0,40}\b(?:produce|generate|summar\w*|extract|access|read|be produced)\b/i.test(t)
      || /\bresubmit\b|check the source article|based on what'?s visible|no reliable summary/i.test(t);
}

function isBadSummary(text) {
  if (!text) return false;
  if (isRefusalSummary(text)) return true;
  if (SUMMARY_REJECT_PATTERNS.some(pat => pat.test(text))) return true;
  // Catch scraped-page artifacts that slip past SUMMARY_REJECT_PATTERNS — text
  // describing the agenda DOCUMENT/PAGE itself, not the meeting's substance.
  // Do NOT trip on the bare word "agenda": it appears in many real summaries
  // ("A full agenda for the last day of June…") and was silently suppressing
  // them (Town Council, BOCC, MV Council, etc.).
  if (text.length > 120 && !text.includes(' · ') &&
      /\b(agenda|meeting) (page|pdf|document|text|content)\b|\bpage (navigation|content|text)\b|\b(skip to|main content|click here)\b/i.test(text)) return true;
  return false;
}

// ── Shared event-image resolution ───────────────────────────────────────────
// The ONE place that decides which image an event shows, used by BOTH the
// events page (browser) and the weekly email (Node). Returns { primary, fallback }:
//   primary  = the event's own image (band photo / flyer) as a usable URL, or ''
//   fallback = a series poster when the event matches one (e.g. Music on the
//              Green), else ''
// Environment-agnostic: the caller supplies how to absolutize a relative /img/
// path (opts.origin) and, optionally, how to check whether that local file
// exists (opts.exists). The email passes BOTH — it needs absolute URLs and can
// read the repo on disk, so a relative image whose file is missing is dropped in
// favor of the poster. The page passes NEITHER — it keeps paths relative and
// lets <img onerror> fall back to the poster at runtime.
// To add a new series poster, add one line to SERIES_POSTERS.
function resolveEventImage(e, opts) {
  opts = opts || {};
  var origin = opts.origin || '';
  var exists = opts.exists || function () { return true; };
  var abs = function (p) { return (!p || /^https?:\/\//.test(p) || !origin) ? p : origin + p; };
  var usable = function (p) {
    if (!p) return '';
    if (/^https?:\/\//.test(p)) return p;                       // already absolute
    if (/^\/img\//.test(p)) return exists(p) ? abs(p) : '';     // local file — keep only if present
    return abs(p);                                              // other relative path — best effort
  };
  var own = (e && (e.img || e.imageUrl)) || '';
  var hay = (((e && e.title) || '') + ' ' + ((e && e.source) || '') + ' ' + ((e && e.sourceLabel) || '')).toLowerCase();
  var SERIES_POSTERS = [
    { match: 'music on the green', img: '/img/music-on-the-green/music-on-the-green.jpg' },
  ];
  var series = '';
  for (var i = 0; i < SERIES_POSTERS.length; i++) {
    if (hay.indexOf(SERIES_POSTERS[i].match) !== -1) { series = SERIES_POSTERS[i].img; break; }
  }
  return { primary: usable(own), fallback: usable(series) };
}

// Per-meeting Zoom info parsed out of the agenda PDF by
// scripts/content-refresh.js (parseZoomFromAgenda). Keyed by the same
// source|date|title string as MANUAL_SUMMARIES. Read by zoomPanel() in
// gov-hub.html in preference to the static MEETING_ZOOM_LINKS /
// MEETING_PASSCODES config — agenda-extracted info is per-meeting and
// stays current automatically; the static config is the fallback for
// sources without a PDF agenda.
const MEETING_AGENDA_META = {
  "smart|2026-11-12|SMART Board of Directors":
    {"sv":4,"ph":"b858cb282617fb09"},

  "school|2026-11-16|Telluride Board of Education Work Session":
    {"sv":4,"agendaUrl":"https://files.smartsites.parentsquare.com/3403/111626_ws_packet.pdf","zoomUrl":"https://telluridek12.zoom.us/j/86585124120?pwd=TGd6c3A3WFMvRTI2blBnUStwdVI5Zz09","meetingId":"865 8512 4120","passcode":"468668"},

  "norwood|2026-11-16|Planning and Zoning Commission Meeting":
    {"sv":4,"agendaUrl":"https://www.norwoodtown.com/files/6a9b8d335/11.16.2026+P%26Z+BOA+AGENDA.pdf","zoomUrl":"https://us02web.zoom.us/j/85001344971","meetingId":"850 0134 4971","passcode":"8142302","phone":"970-327-4288"},

  "fire|2026-11-17|Board of Directors Meeting":
    {"sv":4,"agendaUrl":"https://www.telluridefire.com/files/db88b55e6/Agenda+-November+17th%2C+2026.pdf"},

  "school|2026-11-17|Telluride Board of Education Monthly Meeting":
    {"sv":4,"agendaUrl":"https://files.smartsites.parentsquare.com/3403/111726_mm_packet.pdf","zoomUrl":"https://telluridek12.zoom.us/j/86585124120?pwd=TGd6c3A3WFMvRTI2blBnUStwdVI5Zz09","meetingId":"865 8512 4120","passcode":"468668","phone":"579 354 7517"},

  "ophir|2026-11-17|General Assembly Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "telluride|2026-11-17|Town Council - Nov 17 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8046","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/lsl6_LyUQreJPEkCInZv8A","meetingId":"840 7405 0490","passcode":"203716.","phone":"719) 359-4580"},

  "rico|2026-11-18|Rico Board of Trustees Regular Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "telluride|2026-11-18|Historic & Architectural Review Commission Chair - Nov 18 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8027","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/dRjdHtmeTB6DmemBLALAFw","meetingId":"854 0207 9752","passcode":"775535.","phone":"301-715-8592"},

  "telluride|2026-11-18|Historic & Architectural Review Commission - Nov 18 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8026","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/KKzcuKFdTuyXzpw65k2aAA","meetingId":"812 9136 3866","passcode":"440860.","phone":"301-715-8592"},

  "telluride|2026-11-18|Parks & Recreation Commission - Nov 18 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8084","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/tZIufu6srzwsH9X0sfxgA_In-LUt0azBIi8Z"},

  "county|2026-11-18|Board of County Commissioners Meeting":
    {"sv":4,"agendaUrl":"https://sanmiguelcoco.portal.civicclerk.com/event/902/files/agenda/2077","zoomUrl":"https://us02web.zoom.us/meeting/register/3oa6IAwwScu2-a0JGVOl8Q","meetingId":"845 8283 9046","passcode":"556147","phone":"719-359-4580"},

  "smart|2026-11-16|SMART Gondola Advisory Committee":
    {"sv":4,"ph":"b858cb282617fb09"},

  "mv|2026-11-19|Town Council Meeting":
    {"sv":4,"agendaUrl":"https://townofmountainvillage.com/site/assets/files/50275/november_19-_2026_town_council_meeting_agenda.pdf","zoomUrl":"https://us06web.zoom.us/webinar/register/WN_t5hWlTN2Qvy0rx0NxKKR6g","phone":"970-369-6429"},

  "airport|2026-11-19|TRAA Board of Commissioners Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "tmvoa|2026-11-19|TMVOA Board of Directors Budget Meeting #2":
    {"sv":4,"agendaUrl":"https://tmvoa.org/site/assets/files/4891/tmvoa_board_meeting_agenda_11_19_26-1.pdf","zoomUrl":"https://us02web.zoom.us/meeting/register/_hAMuenpTESyoldHUHB1WA","meetingId":"8 94 1215 6221","passcode":"812579"},

  "county|2026-11-12|Planning Commission Meeting":
    {"sv":4,"agendaUrl":"https://sanmiguelcoco.portal.civicclerk.com/event/1078/files/agenda/2071","zoomUrl":"https://us06web.zoom.us/j/81323528392?pwd=6mxcRmpL4YivaaHMcNBnsN3TwRLIoU.1","meetingId":"813 2352 8392","passcode":"279143","phone":"970-728-3844"},

  "telluride|2026-11-19|Resident Advisory Committee - Nov 19 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8320","sv":4,"ph":"a1a1d79c5ae0155d"},

  "telluride|2026-11-19|Planning & Zoning Commission - Nov 19 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8108","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/OC4r5SGcR6S0q5DBnXPh8Q","meetingId":"893 9320 2174","passcode":"963785","phone":"301-715-8592"},

  "telluride|2026-11-19|Planning & Zoning Commission Chair - Nov 19 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8107","sv":4,"ph":"377b24ec8cc33675"},

  "telluride|2026-11-19|Liquor Licensing Authority - Nov 19 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8147","sv":4,"zoomUrl":"https://us06web.zoom.us/j/86169871704?pwd=oK56hZLiXIbBia4HLKYI9XqWcVl8Uz.1","meetingId":"861 6987 1704","passcode":"281002.","phone":"346-248-7799"},

  "county|2026-11-23|Open Space Commission Meeting":
    {"sv":4,"ph":"1ff606174e68cca5"},

  "county|2026-11-23|Open Space Commission Meeting 11/23":
    {"sv":4,"ph":"5b6f06437c0ffd41"},

  "med|2026-11-26|Regular Board Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "telluride|2026-11-17|(Lottery) Telluride Housing Authority - Nov 17 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8329","sv":4,"ph":"044820362edecae3"},

  "telluride|2026-11-12|Vending Subcommittee - Nov 12 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8358","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/Rpy5H2UfTx6pLRSkJpuMKA","meetingId":"865 1629 3864","passcode":"480624"},

  "telluride|2026-12-02|Commission for Community Assistance, Arts & Special Events - Dec 02 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8069","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/tZ0pc-ChqDwsGNFpPigfqqLQptmoMmpJdiOx"},

  "telluride|2026-12-02|Telluride Housing Authority Subcommittee - Dec 02 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8166","sv":4,"zoomUrl":"https://us06web.zoom.us/j/83022451705?pwd=Lj8jkLF9GQny7CWBqvP8IYkQhviQBb.1","meetingId":"830 2245 1705","passcode":"229528.","phone":"719) 359-4580"},

  "county|2026-11-25|Board of County Commissioners Work Session":
    {"sv":4,"ph":"155b8bb013cf3ec0"},

  "mv|2026-12-03|Design Review Board":
    {"sv":4,"agendaUrl":"https://townofmountainvillage.com/site/assets/files/50308/december_3-_2026_design_review_board_meeting_agenda.pdf","zoomUrl":"https://us06web.zoom.us/j/86575861027?pwd=jB2Z1X9A7Tt4LTgZpv6aUoxjCJQb0i.1","meetingId":"865 7586 1027"},

  "tmvoa|2026-12-03|TMVOA Board of Directors Budget Meeting #3":
    {"sv":4,"agendaUrl":"https://tmvoa.org/site/assets/files/4892/tmvoa_board_meeting_agenda_12_03_26.pdf","zoomUrl":"https://us02web.zoom.us/meeting/register/-L-2BpELR8y7S8eOF2JeqQ","meetingId":"886 0312 7620","passcode":"659571","phone":"970) 728-1904"},

  "telluride|2026-12-03|Town Council Retreat - Dec 03 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8051","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/SvscXljMQ1ukEeEL6Kf0mg","meetingId":"897 7434 7074","passcode":"604217.","phone":"719) 359-4580"},

  "county|2026-11-16|Open Space Commission Meeting":
    {"sv":4,"ph":"1ff606174e68cca5"},

  "telluride|2026-12-04|Special Town Council - Dec 04 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8324","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/LyUziwYoTiaZTkcdYc8iiA","meetingId":"830 8270 2436","passcode":"535925.","phone":"719) 359-4580"},

  "county|2026-11-16|Open Space Commission Meeting 11/23":
    {"sv":4,"agendaUrl":"https://sanmiguelcoco.portal.civicclerk.com/event/1091/files/agenda/2075"},

  "telluride|2026-12-07|Open Space Commission - Dec 07 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8134","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/ePrh_CzmTLKqp0syEbUesw","meetingId":"894 7506 0147","passcode":"314276.","phone":"719) 359-4580"},

  "norwood|2026-12-08|Norwood Water Commission Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "tmvoa|2026-12-08|Mountain Village Merchant Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "norwood|2026-12-09|Board of Trustees Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "ridgway|2026-12-09|Ridgway Town Council Regular Meeting":
    {"sv":4,"agendaUrl":"https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town-Council-Regular-Meeting-Packet---December-9%2C-2026.pdf","zoomUrl":"https://us02web.zoom.us/j/87826142942?pwd=LnlsziWUnGZBR1k1tEO2pCDbeJ8odl.1","meetingId":"878 2614 2942","passcode":"041459","phone":"346 248 7799"},

  "county|2026-12-09|Board of County Commissioners Regular Meeting":
    {"sv":4,"agendaUrl":"https://sanmiguelcoco.portal.civicclerk.com/event/980/files/agenda/2091","zoomUrl":"https://us02web.zoom.us/meeting/register/qAhATxGWShGMp21Qb41qJw","meetingId":"841 6156 7806","passcode":"503884","phone":"719-359-4580"},

  "telluride|2026-11-17|(Master Lease Lottery) Telluride Housing Authority - Nov 17 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8329","sv":4},

  "mv|2026-12-10|Town Council Meeting":
    {"sv":4,"agendaUrl":"https://townofmountainvillage.com/site/assets/files/50373/december_10-_2026_town_council_meeting_agenda.pdf","zoomUrl":"https://us06web.zoom.us/webinar/register/WN_LOQa_Y8mQ4iSHlWVml4i3A","phone":"970-369-6429"},

  "county|2026-12-10|Planning Commission Meeting":
    {"sv":4,"agendaUrl":"https://sanmiguelcoco.portal.civicclerk.com/event/1079/files/agenda/2081","zoomUrl":"https://us06web.zoom.us/j/85095578704?pwd=OOSbmnUKj5tHkjTXYS15TV55G1PNiv.1","meetingId":"850 9557 8704","passcode":"959543","phone":"970-728-3844"},

  "telluride|2026-11-12|San Miguel Authority for Regional Transportation - Nov 12 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8361","zoomUrl":"https://us02web.zoom.us/j/89092438576?pwd=wbYXpfraF25klegZlpgVZz5PwtIUNv.1","sv":4},

  "county|2026-12-03|One Time Event":
    {"sv":4},

  "smart|2026-12-10|SMART Board of Directors":
    {"sv":4,"agendaUrl":"https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART_Board_Special_Meeting_Agenda_December_7th_2026.pdf"},

  "med|2026-11-19|Regular Board Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "ouray|2026-11-17|Board of County Commissioners":
    {"agendaUrl":"https://ouraycoco.portal.civicclerk.com/event/1082/files/agenda/7595","zoomUrl":"https://us06web.zoom.us/j/87606375697?pwd=F4epE8XNbLwY5HjLUYeETbwoQsL0ps.1","meetingId":"876 0637 5697","passcode":"946299","phone":"346-248-7799","sv":4},

  "ouray|2026-11-18|Board of County Commissioners Work Session":
    {"agendaUrl":"https://ouraycoco.portal.civicclerk.com/event/1130/files/agenda/7600","zoomUrl":"https://us06web.zoom.us/j/87606375697?pwd=F4epE8XNbLwY5HjLUYeETbwoQsL0ps.1","meetingId":"876 0637 5697","passcode":"946299","phone":"346-248-7799","sv":4},

  "telluride|2026-12-03|Planning & Zoning Commission - Special Meeting - Dec 03 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8362","sv":4},

  "ouraycity|2026-11-16|Ouray City Council Regular Meeting":
    {"agendaUrl":"https://meetings.boardbook.org/Public/Agenda/2503?meeting=774802","sv":4},

  "school|2026-12-14|Telluride Board of Education Work Session":
    {"sv":4,"agendaUrl":"https://files.smartsites.parentsquare.com/3403/121426_ws_packet.pdf","zoomUrl":"https://telluridek12.zoom.us/j/86585124120?pwd=TGd6c3A3WFMvRTI2blBnUStwdVI5Zz09","meetingId":"865 8512 4120","passcode":"468668"},

  "county|2026-12-14|Open Space Commission Meeting":
    {"sv":4,"agendaUrl":"https://sanmiguelcoco.portal.civicclerk.com/event/1060/files/agenda/2097","zoomUrl":"https://zoom.us/j/99513788660?pwd=V4AV23Pta7sLwYv3sDwJCrOtbouRya.1","meetingId":"995 1378 8660","passcode":"866803","phone":"970-728-3174"},

  "fire|2026-12-15|Board of Directors Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "school|2026-12-15|Telluride Board of Education Monthly Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "ophir|2026-12-15|General Assembly Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "telluride|2026-12-15|Town Council - Dec 15 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8047","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/55nIyGdSRnGwsxXHqtuOyQ","meetingId":"895 9023 1516","passcode":"907948.","phone":"719) 359-4580"},

  "rico|2026-12-16|Rico Board of Trustees Regular Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "telluride|2026-12-16|Historic & Architectural Review Commission Chair - Dec 16 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8029","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/dRjdHtmeTB6DmemBLALAFw","meetingId":"854 0207 9752","passcode":"775535.","phone":"301-715-8592"},

  "telluride|2026-12-16|Historic & Architectural Review Commission - Dec 16 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8028","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/KKzcuKFdTuyXzpw65k2aAA","meetingId":"812 9136 3866","passcode":"440860.","phone":"301-715-8592"},

  "telluride|2026-12-16|Parks & Recreation Commission - Dec 16 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8085","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/tZIufu6srzwsH9X0sfxgA_In-LUt0azBIi8Z"},

  "county|2026-12-16|Board of County Commissioners Meeting":
    {"sv":4,"agendaUrl":"https://sanmiguelcoco.portal.civicclerk.com/event/1037/files/agenda/2107","zoomUrl":"https://us02web.zoom.us/meeting/register/u_57VYwnSAKEnaqSmrPoAg","meetingId":"872 7728 8296","passcode":"249462","phone":"719-359-4580"},

  "telluride|2026-12-11|Telluride Housing Authority Subcommittee Special Meeting - Dec 11 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8365","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/WmcWTPOJRNiwxuLURBZRWQ","meetingId":"889 2625 6937","passcode":"332381.","phone":"719) 359-4580"},

  "telluride|2026-12-08|Telluride Housing Authority Subcommittee Special Meeting - Dec 08 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8364","sv":4,"ph":"2f3612d70d8225e4"},

  "telluride|2026-11-18|Telluride Housing Authority Subcommittee Special Meeting - Nov 18 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8363","zoomUrl":"https://us06web.zoom.us/meeting/register/vCd8aZy5TLOCOVod7PLOyQ","meetingId":"896 9784 6227","passcode":"734380.","phone":"719) 359-4580","sv":4},

  "norwood|2026-11-18|Board of Trustees Meeting":
    {"agendaUrl":"https://www.norwoodtown.com/files/8ec8087d1/11.18.2026+Board+of+Trustee+Agenda+ADA.pdf","zoomUrl":"https://us02web.zoom.us/j/87556267477?pwd=VmNTcmQ3S3lpTWJFbS80TVZ3NjU5Zz09","meetingId":"875 5626 7477","passcode":"8142301","phone":"970-327-4288","sv":4},

  "airport|2026-12-17|TRAA Board of Commissioners Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "tmvoa|2026-12-17|TMVOA Members Budget Meeting":
    {"sv":4,"ph":"b858cb282617fb09","agendaUrl":"https://tmvoa.org/site/assets/files/4893/tmvoa_members_meeting_agenda_12_17_26.pdf"},

  "telluride|2026-12-17|Liquor Licensing Authority - Dec 17 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8123","sv":4,"zoomUrl":"https://us06web.zoom.us/j/86169871704?pwd=oK56hZLiXIbBia4HLKYI9XqWcVl8Uz.1","meetingId":"861 6987 1704","passcode":"281002.","phone":"346-248-7799"},

  "telluride|2026-12-17|Planning & Zoning Commission - Dec 17 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8110","sv":4,"zoomUrl":"https://us06web.zoom.us/meeting/register/OC4r5SGcR6S0q5DBnXPh8Q","meetingId":"893 9320 2174","passcode":"963785","phone":"301-715-8592"},

  "telluride|2026-12-17|Planning & Zoning Commission Chair - Dec 17 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8109","sv":4,"ph":"0454c5807aedf511"},

  "county|2026-12-18|Board of County Commissioners Special Meeting":
    {"sv":4,"ph":"7751bc604656aec0"},

  "school|2026-11-20|Telluride Board of Education Special Meeting":
    {"agendaUrl":"https://files.smartsites.parentsquare.com/3403/112026_sm_packet.pdf","zoomUrl":"https://telluridek12.zoom.us/j/86585124120?pwd=TGd6c3A3WFMvRTI2blBnUStwdVI5Zz09","meetingId":"865 8512 4120","passcode":"468668","sv":4},

  "telluride|2026-12-15|Special Joint Town Council - Dec 15 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8366","sv":4},

  "telluride|2026-12-15|Special Joint Historic & Architectural Review Commission - Dec 15 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8367","sv":4},

  "telluride|2026-12-15|Special Joint Planning & Zoning Commission - Dec 15 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8368","sv":4},

  "norwood|2026-12-21|Planning and Zoning Commission Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "med|2026-12-24|Regular Board Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "telluride|2026-12-02|Ecology Commission - Dec 02 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8369","zoomUrl":"https://us06web.zoom.us/j/84372531870?pwd=Dzpb3SzCKOLJejMu5DGalEWqJghGlM.1","phone":"970-728-2496","sv":4},

  "county|2026-12-03|Board of County Commissioner meeting -Special":
    {"agendaUrl":"https://sanmiguelcoco.portal.civicclerk.com/event/1120/files/agenda/2084","zoomUrl":"https://us02web.zoom.us/meeting/register/ZX_PyCyTS0Oj4fzOTO9w2g","meetingId":"886 4762 0336","passcode":"118664","phone":"719-359-4580","sv":4},

  "county|2026-12-08|Historical Commission":
    {"sv":4,"agendaUrl":"https://sanmiguelcoco.portal.civicclerk.com/event/1121/files/agenda/2090","zoomUrl":"https://zoom.us/j/91378202293?pwd=6n5NdjrGQVzcsdJbtlc2gfvU3LMuJ8.1","meetingId":"913 7820 2293","passcode":"225530","phone":"970-728-3844"},

  "med|2026-12-10|Regular Board Meeting":
    {"sv":4,"ph":"b858cb282617fb09"},

  "smart|2026-12-21|SMART Gondola Advisory Committee":
    {"sv":4,"ph":"b858cb282617fb09"},

  "telluride|2026-12-02|Resident Advisory Committee - Dec 02 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8418","sv":4,"ph":"0b754db400b912f5"},

  "ouray|2026-12-08|Board of County Commissioners":
    {"agendaUrl":"https://ouraycoco.portal.civicclerk.com/event/1071/files/agenda/7613","zoomUrl":"https://us06web.zoom.us/j/87606375697?pwd=F4epE8XNbLwY5HjLUYeETbwoQsL0ps.1","meetingId":"876 0637 5697","passcode":"946299","phone":"346-248-7799","sv":4},

  "ouray|2026-12-09|Board of County Commissioners Work Session":
    {"agendaUrl":"https://ouraycoco.portal.civicclerk.com/event/1119/files/agenda/7610","zoomUrl":"https://us06web.zoom.us/j/87606375697?pwd=F4epE8XNbLwY5HjLUYeETbwoQsL0ps.1","meetingId":"876 0637 5697","passcode":"946299","phone":"346-248-7799","sv":4},

  "ouraycity|2026-12-07|Ouray City Council Work Session":
    {"agendaUrl":"https://meetings.boardbook.org/Public/Agenda/2503?meeting=773318","sv":4},

  "ouraycity|2026-12-07|Ouray City Council Regular Meeting":
    {"agendaUrl":"https://meetings.boardbook.org/Public/Agenda/2503?meeting=775491","sv":4},

  "telluride|2026-12-08|Special Telluride Housing Authority Subcommittee Meeting - Dec 08 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8364","zoomUrl":"https://us06web.zoom.us/meeting/register/eK7B2jNtRkGxg0CYk4H6Pg","meetingId":"870 4708 9108","passcode":"374211.","sv":4},

  "ouraycity|2026-12-08|Ouray Planning Commission Regular Meeting":
    {"agendaUrl":"https://meetings.boardbook.org/Public/Agenda/2503?meeting=781408","sv":4},

  "county|2027-01-06|Board of County Commissioners Meeting":
    {"sv":4,"ph":"a12dfd2ce826475e"},

  "mv|2027-01-07|Design Review Board":
    {"sv":4,"ph":"b858cb282617fb09"},

  "telluride|2026-12-14|Ecology Commission Work Session - Dec 14 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8419","zoomUrl":"https://us06web.zoom.us/j/86032753782?pwd=ueaeMO2DitYxgzc4gHfeMmKep0EdZl.1","phone":"970-728-2496","sv":4},

  "county|2027-01-07|Lodging Tax Panel Meeting":
    {"sv":4,"ph":"1f577e951aaf55d2"},

  "telluride|2027-01-06|Commission for Community Assistance, Arts & Special Events - Jan 06 2027":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8420","sv":4,"ph":"e75d0b5484f3327f"},

  "telluride|2027-01-06|Telluride Housing Authority Subcommittee - Jan 06 2027":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8434","sv":4,"ph":"29b1f0abf8c40c8d"},

  "telluride|2026-12-10|San Miguel Authority for Regional Transportation - Dec 10 2026":
    {"agendaUrl":"https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8435","zoomUrl":"https://us02web.zoom.us/j/84711578783?pwd=LLSPKrmJEHneDNZj6Bk4TgbnewdRbj.1","sv":4},

  "county|2026-12-14|San Miguel Basin Fair Board":
    {"sv":4,"agendaUrl":"https://sanmiguelcoco.portal.civicclerk.com/event/1187/files/agenda/2099"},

  "ouray|2026-12-15|Board of County Commissioners":
    {"agendaUrl":"https://ouraycoco.portal.civicclerk.com/event/1083/files/agenda/7622","zoomUrl":"https://us06web.zoom.us/j/87606375697?pwd=F4epE8XNbLwY5HjLUYeETbwoQsL0ps.1","meetingId":"876 0637 5697","passcode":"946299","phone":"346-248-7799","sv":4},

  "ouray|2026-12-16|Board of County Commissioners Work Session":
    {"agendaUrl":"https://ouraycoco.portal.civicclerk.com/event/1131/files/agenda/7619","zoomUrl":"https://us06web.zoom.us/j/87606375697?pwd=F4epE8XNbLwY5HjLUYeETbwoQsL0ps.1","meetingId":"876 0637 5697","passcode":"946299","phone":"346-248-7799","sv":4},

  "school|2026-12-14|Telluride Board of Education Special Meeting":
    {"agendaUrl":"https://files.smartsites.parentsquare.com/3403/121426_sm_packet.pdf","zoomUrl":"https://telluridek12.zoom.us/j/86585124120?pwd=TGd6c3A3WFMvRTI2blBnUStwdVI5Zz09","meetingId":"865 8512 4120","passcode":"468668","phone":"970.369.1218","sv":4}
};

// Deep-dive auto-updates written by scripts/deep-dive-refresh.js (Haiku
// triage of Town/County news + agendas). Seeded 2026-07-20 — the writer
// existed for months but this const was missing, so writes never landed.
const DEEP_DIVE_UPDATES = [];

// Hub-Bub Question of the Day, written by content-refresh.js (Task 24) on the
// first run of each Mountain-Time day. Newest first, capped at 30. Each entry:
// { date: 'YYYY-MM-DD' (MT), title, body, choices: [2-4 short strings],
//   sourceUrl, topics: [] }. Rendered by hub-bub.html from the JSON mirror
// (data/daily-questions.json); votes live in Firestore daily_questions/{date}.
const DAILY_QUESTIONS = [
  {
    date: "2026-12-12",
    title: "One board, four procurements — what's the priority?",
    body: "The Board of County Commissioners is set to consider several procurement requests at once — a Housing Action Plan, a trail connector project, fuel island canopy construction, and a material hauling quote. That's a lot of county dollars moving in different directions at the same meeting. Some residents will say housing deserves top attention; others will point to infrastructure or open space. None of these are final votes yet — just procurement steps. But where the county starts spending attention usually signals where things are headed.\n\nWhich of these procurement priorities feels most urgent to you right now?",
    choices: ["Housing Action Plan first", "Trail and open space first", "Infrastructure comes first", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-12-11",
    title: "The employee housing rulebook — worth a second look?",
    body: "The Planning & Zoning Commission is expected to take up a comprehensive review of Telluride's Employee Rental Housing Policies. The Town is seeking consulting services to evaluate the program — so nothing's been rewritten yet, just examined.\n\nSome residents will say the policies need updating to actually house the workforce that keeps this place running. Others will wonder whether bringing in outside consultants opens the door to changes that chip away at what little affordable inventory exists. Both concerns are real.\n\nWhat should a review like this prioritize?",
    choices: ["Protect existing affordable units", "Modernize the whole program", "Let locals lead it, not consultants", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-12-10",
    title: "The county's got a full plate — which item actually matters most?",
    body: "The Board of County Commissioners has a stack of procurement items on the table: a Housing Action Plan, a trail connector project, fuel island canopy construction, and a material hauling quote — all up for consideration at once. That's a lot of county spending moving at the same time. Some residents will say the Housing Action Plan is the one thing that actually shapes life up here long-term. Others will push back that trails and infrastructure keep the place functioning. None of this is a final vote yet — just proposals moving forward.\n\nWhich of these county priorities would you put at the top of the list?",
    choices: ["Housing Action Plan first", "Trails and infrastructure first", "They're all equally urgent", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-12-09",
    title: "Old walls, new plans",
    body: "The Historic and Architectural Review Commission meets December 16 to weigh in on proposed construction, renovation, demolition, and alterations to structures in town. Up here, that mandate puts two real values in the same room. Historic preservation keeps the character that made people want to live here in the first place. But it also means a commission can slow or reshape what a property owner does with their own building — and in a place short on housing and struggling with costs, that friction has consequences. So where do you land?\n\nDoes historic review protect what matters most, or does it get in the way?",
    choices: ["Protect the historic character", "It slows things we need", "Depends on the project"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-12-08",
    title: "The housing rulebook goes under the microscope — again",
    body: "The Telluride Housing Authority Subcommittee is set to discuss bringing in outside consultants to do a comprehensive review of the town's employee rental housing policies. Some residents will say it's overdue — the rules have quirks, and a fresh set of eyes could tighten things up for the people who actually need a place to live and work up here. Others will wonder whether hired consultants will reflect local priorities, or just produce a report that sits on a shelf. Nothing's decided yet — this is still at the proposal stage.\n\nSo: is a comprehensive outside review of employee rental housing policies a good use of time and money, or not?",
    choices: ["Worth the outside look", "Keep it in-house", "Depends on who they hire", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-12-07",
    title: "Who gets a key — and on what terms?",
    body: "The Town Council is set to discuss hiring a consultant to do a comprehensive review of Telluride's employee rental housing policies. That sounds procedural until you remember what those policies actually govern: who qualifies, who stays, and what the rules look like when someone's situation changes. Some residents will say the system needs an outside set of eyes to make it fairer and more sustainable. Others will worry that a top-to-bottom review opens the door to tightening eligibility or shifting priorities away from the workers who depend on it most. Nothing has been decided yet. So what do you want to come out of a review like this?",
    choices: ["Make the policies stricter and clearer", "Protect access for current residents", "Open it up to more workers", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-12-06",
    title: "Should a consultant rewrite the housing rulebook?",
    body: "The Telluride Housing Authority Subcommittee is meeting to discuss hiring outside consultants to do a comprehensive review of the Town's employee rental housing policies. That's the item — and it cuts both ways up here. Supporters would say the policies need a fresh, expert eye; local insiders get too close to the problem. Critics would say consultants cost money, take time, and hand the work to people who don't live with the consequences. Nothing's been decided yet — this is a discussion, not a vote.\n\nSo: is outside expertise the right tool for this, or should the community be doing this work itself?",
    choices: ["Bring in the consultant", "Keep it local", "Depends on the scope", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-12-05",
    title: "A new trail through Lawson Hill — wanted or not?",
    body: "The Open Space Commission is set to discuss the proposed Lawson Hill Connector Trail Project on December 14, with the county already seeking qualified respondents to move it forward. Connector trails mean easier access — fewer cars, more ways to get around without them. But new trails through open space also mean more foot traffic, more erosion risk, and pressure on land that was set aside partly to stay quiet. Up here, those two things are always in tension. Where do you come down?",
    choices: ["More trails, more access", "Protect the open space", "Depends on the route", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-12-04",
    title: "5,000 square feet on Fir Street — appeal pending",
    body: "Someone filed an appeal against the Historic and Architectural Review Commission's approval of a new construction project at 208 S Fir Street. The project would add approximately 5,000 square feet of new development. Council is expected to take it up.\n\nPeople who back the original approval will say HARC did its job and the process worked. People backing the appeal will say a project that size changes the character of the block in ways that warrant a harder look. Neither side is obviously wrong.\n\nSo — when a neighbor challenges an approved project, should Council step in or trust the review board?",
    choices: ["Trust the review board", "Council should weigh in", "Depends on the project", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-12-03",
    title: "Skijoring wants more street — and more days",
    body: "AB Legacy is asking to expand the Telluride Skijoring and Winter Celebration footprint for 2027. Compared to the one-year approval granted for 2026, the new request adds South Pine St., both sides of Fir St., and stretches the closure window from Thursday, March 11 through Monday, March 15. Staff flagged that those dates overlap with the Spring Break Festival running March 11–13. Some residents will see a growing event as a draw worth the disruption. Others will wonder whether stacking closures on top of an already-busy stretch of the calendar is too much. So — does the expanded footprint and longer closure window make skijoring better for the town, or does it crowd out too much?",
    choices: ["Bigger is better — worth it", "Too much overlap and street closure", "Fine if Spring Break isn't squeezed", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-12-02",
    title: "One pot, two plans",
    body: "The county is moving to procure two things at once: an update to the multi-jurisdictional hazard mitigation plan and a new housing action plan. That's not unusual — budgets get bundled. But it puts two genuinely different priorities in the same procurement cycle, and people tend to have strong feelings about which one deserves more attention up here. Some will say hazard mitigation is the bedrock — you can't house people in a community that's unprepared for disaster. Others will say the housing crisis is the more immediate threat to who actually gets to live here long-term. Neither argument is wrong. So which do you think deserves to drive the agenda right now?",
    choices: ["Hazard mitigation comes first", "Housing action is more urgent", "They're equally pressing", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-12-01",
    title: "Another look at the housing rulebook",
    body: "The Planning & Zoning Commission is holding a special meeting to weigh in on the scope of a consulting review of Telluride's employee rental housing policies. That's the question underneath the question: what should the review even cover?\n\nSome folks will say the existing policies have blind spots that need outside eyes — fresh scrutiny, no sacred cows. Others will wonder whether layering consultants and commissions onto housing policy just slows things down while real people wait for real units.\n\nWhat do you think the review should actually be looking at?",
    choices: ["The whole policy — start fresh", "Fine-tune what's already there", "Skip the review, just act", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-30",
    title: "The county wants a hazard mitigation plan — and a housing plan — at the same time",
    body: "San Miguel County is moving to procure two things at once: an update to its multi-jurisdictional hazard mitigation plan and a housing action plan. That pairing will strike some people as smart — land use and risk go hand in hand up here, and doing them together might mean fewer contradictions down the road. Others will wonder whether bundling big-picture planning stretches attention and resources thin, or lets one priority quietly drive the other. Neither plan is final; the county is still at the proposal stage.\n\nWhich of these two should the county be treating as the more urgent priority right now?",
    choices: ["Hazard mitigation first", "Housing plan is more urgent", "Do them together — it makes sense", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-29",
    title: "Calling in a consultant — good idea or just more process?",
    body: "The town is seeking outside consulting services to do a comprehensive review of Telluride's employee rental housing policies. Planning & Zoning held a special meeting just to talk about the scope of that review. Nothing's been decided yet — this is still at the shape-of-the-question stage.\n\nSome folks will say independent eyes are overdue — these policies affect who can live here, and a fresh look is healthy. Others will wonder whether bringing in a consultant adds time and cost when the town already knows what the problems are.\n\nSo — does hiring outside help move things forward, or slow them down?",
    choices: ["Fresh eyes are worth it", "We already know the issues", "Depends what they're asked", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-28",
    title: "Should someone outside town hall review how housing gets handed out?",
    body: "The Housing Authority Subcommittee is weighing a request for proposals to bring in outside consultants for a comprehensive review of the town's employee rental housing policies. On one hand, an independent look might surface blind spots that insiders miss — who gets a unit, how long they keep it, what the rules actually say versus what happens in practice. On the other hand, some will wonder whether hiring consultants is just a way to delay hard decisions the town already has the authority to make. Is outside expertise the right call here, or is this one the town should work out itself?",
    choices: ["Bring in outside eyes", "Town can figure this out", "Depends on the scope"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-27",
    title: "Who gets to live in town housing — and on what terms?",
    body: "The Telluride Housing Authority Subcommittee is moving to hire outside consultants to do a comprehensive review of the town's employee rental housing policies. That means the rules governing who qualifies, for how long, and under what conditions could be on the table.\n\nSome residents will say it's overdue — that the current policies have gaps or inequities worth fixing. Others may worry that a consultant-driven review opens the door to tightening eligibility or changing terms that working locals depend on right now.\n\nWhat do you think this review should actually be for?",
    choices: ["Fix what's broken", "Don't touch what works", "Depends on the findings"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-26",
    title: "Gas-powered leaf blowers — Telluride's next ban?",
    body: "The Ecology Commission is looking at a proposal to prohibit combustion-powered lawn care equipment in Telluride, possibly including a phase-out ordinance aimed at commercial operators. Supporters would say cleaner air and quieter streets are worth it. Opponents — especially commercial landscapers — might argue the costs and logistics of switching equipment fall hardest on small operators who work here for a living. Nothing is decided yet; this is still at the discussion stage.\n\nSo where do you land: is a ban on gas-powered lawn equipment a reasonable step, or too much of a burden on the people doing the work?",
    choices: ["Ban makes sense", "Too hard on workers", "Phase-out yes, full ban no", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-25",
    title: "The eligibility policy the school board just took up",
    body: "The Telluride Board of Education took a first reading of Policy JJJ — a revised extracurricular eligibility policy that incorporates Colorado's statutory definitions of male and female for athletic team participation. It also updates rules for homeschooled, charter, and nonpublic-school students joining district activities. Some will say aligning with state statute is the right call — consistent, legally grounded, end of story. Others will say a policy built around those definitions excludes kids who belong on the field. The board hasn't voted yet. So where do you come down?",
    choices: ["The statute sets the right standard", "This policy excludes kids unfairly", "Let local families decide", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-24",
    title: "A housing action plan — from the county this time",
    body: "The Board of County Commissioners has a housing action plan on its work session agenda, alongside a hazard mitigation plan update and some routine procurement items. Nothing's been voted on yet — this is still a work session.\n\nHere's where people tend to split. Some residents think the county stepping up on housing is overdue and welcome another hand on the problem. Others wonder whether another plan — on top of what the town is already doing — is duplication, or whether county-level action looks meaningfully different from what's come before.\n\nWhat do you think: does a county housing action plan move the needle, or is it more of the same?",
    choices: ["Real progress", "More of the same", "Depends on what's in it"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-23",
    title: "A banner for the seniors — worth a policy change?",
    body: "The Parks & Recreation Commission is looking at adding a new category to the Town Park Pavilion Banner Policy: banners honoring Telluride high school senior athletes in winter sports organizations under contract with the town. Display would run from the first day back after holiday break through the end of ice rink season, with a $10 installation fee per banner.\n\nSome will see it as a small, well-deserved nod to local kids. Others may wonder whether adding a new policy category for one group opens the door to more carve-outs down the line. Where do you draw the line on who gets recognized in public space?",
    choices: ["Good recognition for local kids", "Slippery slope on policy", "Ten bucks is too cheap", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-22",
    title: "The levy vote is set — but the ballot results came first",
    body: "The school board is debriefing November ballot results — including Ballot Measure 5A, the MLO — before a December 14 special meeting to approve the mill levy. So voters already weighed in, and now the board acts on what that means for school funding going forward. Some residents will say the process is working as it should: voters decide, the board follows through. Others will wonder whether a December special meeting, after the fact, leaves much room for the community to shape what comes next. Either way, the numbers from November set the table.\n\nDoes the sequence — ballot first, levy vote after — give you confidence in how school funding decisions get made up here, or does it leave you wanting more input along the way?",
    choices: ["Confident in the process", "Want more community input", "Depends on the ballot results", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-21",
    title: "Pause the open space fund — again?",
    body: "Council is voting on second reading of an ordinance that would suspend the 5% Open Space Fund dedication from Real Estate Transfer Tax revenue for the 2027 budget year. The argument for: fiscal pressure is real, and a one-year suspension keeps the lights on without permanently touching the program. The argument against: voters backed that land-conservation commitment, and a suspension that keeps recurring starts to look like a policy shift dressed up as a budget fix.\n\nSo — is a temporary suspension a reasonable response to a tight year, or does skipping it again cross a line?",
    choices: ["Reasonable budget call", "Erodes a voter commitment", "Depends on what else gets cut", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-20",
    title: "Open space money — or keep the lights on?",
    body: "Council is voting on a second reading of an ordinance that would suspend the 5% Open Space Fund dedication from Real Estate Transfer Tax revenue for the 2027 budget year. The fund is how the town has long honored a voter expectation around land conservation — skipping a year frees up money when budgets are tight. Supporters say fiscal pressure is real and one year isn't a broken promise. Critics say it sets a pattern and that conservation commitments are easiest to honor when they're inconvenient.\n\nSo which is it — a reasonable pause, or the first chip in something that holds?",
    choices: ["Reasonable one-year pause", "Bad precedent for open space", "Depends on what else is cut", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-19",
    title: "Should the town rethink how it rents to its own workers?",
    body: "The Resident Advisory Committee is taking up consulting services for a comprehensive review of Telluride's employee rental housing policies. That means the rules governing who gets town-owned housing, on what terms, could change.\n\nSome residents will say the current policies need a hard look — the workforce has shifted and the housing crunch is real. Others will push back on spending consulting dollars to revisit a system that, however imperfect, is already running.\n\nWhat do you think — is a full policy review the right move, or not worth the cost?",
    choices: ["Review is overdue", "Not worth the cost", "Depends on the scope", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-18",
    title: "Exception or precedent?",
    body: "The Telluride Housing Authority Subcommittee has a stack of requests on its plate — residents including Nichole Zangara, Jim Riley, and Anthony and Melannie Tavano are asking for exceptions to the Affordable Housing Guidelines around lenders and mortgages. That's a lot of individual cases at once.\n\nSome will see this as the system working: real people hitting real obstacles, and a process that lets them ask for relief. Others will wonder whether a pile of exception requests signals that the underlying guidelines need a harder look — or whether exceptions, granted often enough, quietly become the new rule.\n\nSo: when residents need exceptions to make affordable housing work for them, is that a feature of the system or a sign something's off?",
    choices: ["It's the system working as intended", "Too many exceptions breaks the rules", "Time to revisit the guidelines", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-17",
    title: "Old buildings, new changes — who decides what fits?",
    body: "The Historic and Architectural Review Commission is set to take up applications for Certificates of Appropriateness — meaning proposed changes to structures or signs in Telluride need their sign-off before moving forward. Some residents see that oversight as exactly right: the town's historic character doesn't protect itself. Others find the process slow and subjective — a barrier to owners who want to maintain or improve their own property. Neither complaint is wrong.\n\nWhere do you come down — is design review a fair trade for preserving what makes this place worth living in, or does it put too much control in the hands of a commission?",
    choices: ["Fair trade for what we have", "Too much control over owners", "Depends on the project"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-16",
    title: "The county wants a housing action plan — but what does that mean?",
    body: "The Board of County Commissioners is set to consider creating a housing action plan. That sounds straightforward until you ask what it actually commits anyone to. Supporters would say the region's housing crunch demands a real roadmap — something with teeth. Skeptics might wonder whether another plan just means more process, more delay, and outcomes that look good on paper but don't move the needle. Nothing's been adopted yet; this is still at the consideration stage.\n\nSo: is a housing action plan a meaningful step forward, or one more document that gathers dust?",
    choices: ["Real step forward", "More process, less action", "Depends what's in it"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-15",
    title: "Who gets to say yes — and who just gets to watch?",
    body: "The Liquor Licensing Authority is set to review license applications or modifications, but with a catch built into the process: the hearing officer handles most matters, while new licenses require Town Council approval on top of that. So the same question comes up again — how much of this decision really belongs to the licensing body, and how much gets handed up the chain?\n\nSome folks think layered oversight keeps things accountable. Others think it slows things down and muddies who's actually responsible. Where do you land?",
    choices: ["Layered approval makes sense", "One body should decide", "Depends on the license", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-14",
    title: "Hazard plan — worth the county's time right now?",
    body: "The Board of County Commissioners is expected to consider developing a multi-jurisdictional hazard mitigation plan. That means pulling multiple local governments together to map out risks and responses before something goes wrong. Some residents will say that kind of coordinated planning is exactly what a mountain community needs — better late than never. Others may wonder whether it's another layer of process that moves slowly and costs money the county could spend on more immediate needs. Nothing's decided yet. So: is a multi-jurisdictional hazard plan a smart use of county attention right now?",
    choices: ["Yes, long overdue", "Wrong priority right now", "Depends on the cost", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  },
  {
    date: "2026-11-13",
    title: "New license, new fight — or no fight at all?",
    body: "The Liquor Licensing Authority meets November 19 to review license applications or modifications. The setup is worth noting: the hearing officer handles most matters, but new licenses require Town Council approval — and both local and state sign-off are needed before anything is issued. Some residents will say that two-step process is exactly the right amount of scrutiny for a small mountain town. Others will say it's a gauntlet that slows legitimate businesses down. Neither side is wrong.\n\nSo where do you land — is the dual-approval requirement the right call, or is it more hurdle than help?",
    choices: ["Right amount of oversight", "Too many hoops", "Depends on the applicant", "It's complicated"],
    sourceUrl: "/gov-hub.html",
    topics: ["meeting"]
  }
];

// ── Seeds for bot writers whose targets were lost in the May 2026
// gov-hub.js/data-only.js retirement (2026-07-22 audit P0-3). Each of these
// had a content-refresh.js write path that silently no-opped because the
// const no longer existed anywhere; the writers now THROW on a missing
// target, and these seeds let the data start landing again. No page renders
// them yet — restoring (or retiring) the reader UIs is tracked separately.
const MEETING_PREVIEWS = {
  "county|2026-12-14|Open Space Commission Meeting":
    "The Open Space Commission is expected to discuss the proposed Lawson Hill Connector Trail Project, for which the county is seeking qualified respondents. Additional county matters, including material hauling services and housing action planning, may provide context for open space and land use considerations.",

  "telluride|2026-12-15|Town Council - Dec 15 2026":
    "Council is expected to discuss a request for proposals for consulting services related to a comprehensive review of the Town of Telluride's employee rental housing policies.",

  "telluride|2026-12-16|Historic & Architectural Review Commission Chair - Dec 16 2026":
    "No agenda details are available for the December 16, 2026 Historic & Architectural Review Commission meeting. A related legal notice indicates the Town of Telluride is seeking consulting services for a comprehensive review of its Employee Rental Housing Policies, though a direct connection to this meeting's agenda has not been confirmed.",

  "telluride|2026-12-16|Historic & Architectural Review Commission - Dec 16 2026":
    "The Historic and Architectural Review Commission is expected to review applications for Certificates of Appropriateness related to proposed construction, renovation, demolition, or alterations to structures within Telluride. The commission may also address matters concerning historic designation, preservation standards, and inventories of architecturally or historically significant properties.",

  "telluride|2026-12-16|Parks & Recreation Commission - Dec 16 2026":
    "The Telluride Parks & Recreation Commission is expected to meet on December 16, 2026. No specific agenda items have been published. Separately, the Town is seeking consulting services for a comprehensive review of its Employee Rental Housing Policies, though this matter falls outside the Commission's typical jurisdiction.",

  "county|2026-12-16|Board of County Commissioners Meeting":
    "Board will consider several procurement matters, including requests for proposals on a Housing Action Plan, a trail connector project, and fuel island canopy construction, along with a material hauling quote. Related legal notices include multiple foreclosure sales and a proposed 2027 budget from the Southwestern Water Conservation District.",

  "telluride|2026-12-17|Liquor Licensing Authority - Dec 17 2026":
    "The Telluride Liquor Licensing Authority is expected to convene its regular monthly meeting on December 17, 2026. Specific agenda items have not been detailed, but the authority typically reviews liquor license applications and modifications requiring local approval in coordination with the Colorado Department of Revenue.",

  "telluride|2026-12-17|Planning & Zoning Commission - Dec 17 2026":
    "The Planning & Zoning Commission is expected to discuss a comprehensive review of Telluride's Employee Rental Housing Policies, as the Town is seeking consulting services to evaluate the program. Additional land use and zoning matters may also be considered, though a full agenda was not available.",

  "telluride|2026-12-17|Planning & Zoning Commission Chair - Dec 17 2026":
    "The Planning & Zoning Commission Chair is expected to meet on December 17, 2026. Key topics may include a comprehensive review of Telluride's Employee Rental Housing Policies, with the town currently seeking consulting services to assess and potentially update those housing regulations.",

  "county|2026-12-18|Board of County Commissioners Special Meeting":
    "Board will consider procurement matters including a Housing Action Plan, material hauling services, a Lawson Hill Connector Trail project, and a fuel island canopy construction. Related legal notices include multiple foreclosure sales and a proposed 2027 budget from the Southwestern Water Conservation District.",

  "telluride|2026-12-15|Special Joint Town Council - Dec 15 2026":
    "Council is expected to discuss employee rental housing policies as part of a special joint session. The Town of Telluride has issued a Request for Proposal seeking consulting services to conduct a comprehensive review of its employee rental housing policies, suggesting housing affordability remains a key focus.",

  "telluride|2026-12-15|Special Joint Historic & Architectural Review Commission - Dec 15 2026":
    "The Historic and Architectural Review Commission is expected to convene in a special joint session to review matters related to historic preservation and architectural appropriateness in Telluride. The meeting may also touch on employee rental housing policy, as the town is separately seeking consulting services for a comprehensive review of those policies.",

  "telluride|2026-12-15|Special Joint Planning & Zoning Commission - Dec 15 2026":
    "The Planning & Zoning Commission is expected to discuss a comprehensive review of Telluride's employee rental housing policies, including consideration of consulting services to evaluate and potentially update the town's existing framework governing employee rental housing.",

  "county|2027-01-06|Board of County Commissioners Meeting":
    "Board will consider proposals related to a county Housing Action Plan, material hauling, a Lawson Hill Connector Trail project, fuel island canopy construction, and jail painting. Commissioners may also note the Certificate of Substantial Completion for Telluride's 2026 Mill & Overlay paving project.",

  "telluride|2026-12-14|Ecology Commission Work Session - Dec 14 2026":
    "The Ecology Commission is expected to review and discuss proposed updates to Telluride's Climate Action Plan, focusing on recommendations for the 2027 update. Members will work from draft revisions to the original 2022 plan during this hybrid work session at the Wilkinson Public Library.",

  "county|2027-01-07|Lodging Tax Panel Meeting":
    "The Lodging Tax Panel is expected to discuss matters related to lodging tax revenues and allocations in San Miguel County. Related procurement activity includes proposals for a Housing Action Plan, a Connector Trail project, material hauling, fuel island canopy construction, and jail painting.",

  "telluride|2027-01-06|Commission for Community Assistance, Arts & Special Events - Jan 06 2027":
    "The Commission for Community Assistance, Arts & Special Events is expected to address funding allocations for community support organizations, arts groups, and special events. The meeting may also touch on recently passed ordinances updating Telluride's Energy Mitigation Program and suspending the Open Space Fund dedication from real estate transfer taxes for 2027.",

  "telluride|2027-01-06|Telluride Housing Authority Subcommittee - Jan 06 2027":
    "The Telluride Housing Authority Subcommittee is expected to convene on January 6, 2027, though no specific agenda items have been disclosed. Related recent ordinances include updates to the Telluride Energy Mitigation Program and a suspension of the Open Space Fund dedication from real estate transfer tax revenues for 2027.",

  "county|2026-12-14|San Miguel Basin Fair Board":
    "The San Miguel Basin Fair Board is expected to meet on December 14, 2026. No specific agenda items for this board are detailed in the available notices, which primarily cover county foreclosures, budget hearings, and municipal RFPs unrelated to fair board business.",

  "ouray|2026-12-15|Board of County Commissioners":
    "Board will consider certification of mill levies, approval of a pine beetle mitigation project involving pheromone packets and removal of beetle-kill trees in the Top of the Pines area, and routine financial matters including expenditure approval and a November Public Trustee Report.",

  "ouray|2026-12-16|Board of County Commissioners Work Session":
    "Commissioners are expected to hear an annual report from Brad Wallis of Top of the Pines, followed by commissioner and administrative reports. No formal actions will be taken, as work sessions are deliberative in nature, though commissioners may provide staff direction on future agenda items.",

  "school|2026-12-14|Telluride Board of Education Work Session":
    "Board will consider staffing reductions for the 2027-28 school year, including a potential resolution authorizing a reduction in force. Additional discussion topics include a follow-up debrief from a Colorado Association of School Boards event, a housing update, and arrangements for KOTO radio access on December 17, 2026.",

  "school|2026-12-14|Telluride Board of Education Special Meeting":
    "Board will consider certifying the mill levy for fiscal year 2026-27, with a resolution attached for discussion and approval. The special meeting, scheduled for approximately 15 minutes, will also include a public comment period before adjourning."
};        // pre-meeting agenda previews (Claude)
const REGIONAL_NEWS_ARTICLES = [
  {
    title: "Crystal Reservoir transfer clears Congress, awaits Trump’s signature",
    source: "Ouray County Plaindealer",
    sourceKey: "ouray-plaindealer",
    date: "December 10, 2026",
    newsTopic: "community",
    copy: "Federal legislation to transfer ownership of Crystal Reservoir from the U.S. Forest Service to the city of Ouray has cleared the U.S. House of Representatives, heading to President Donald Trump’s desk for final approval. The Crystal Reservoir Conveyance Act – introduced last year following years of ",
    href: "https://www.ouraynews.com/2026/12/10/crystal-reservoir-transfer-clears-congress-awaits-trumps-signature/",
    img: ""
  },
  {
    title: "Dear Santa …",
    source: "Ouray County Plaindealer",
    sourceKey: "ouray-plaindealer",
    date: "December 10, 2026",
    newsTopic: "community",
    copy: "",
    href: "https://www.ouraynews.com/2026/12/09/dear-santa/",
    img: ""
  },
  {
    title: "Bear reports up 500% in county this year",
    source: "Ouray County Plaindealer",
    sourceKey: "ouray-plaindealer",
    date: "December 10, 2026",
    newsTopic: "public-safety",
    copy: "Reports of human-bear interactions in Ouray County were up 500% in 2026 compared to the previous year, as drought, wildfires and food shortages more than doubled the number of reports statewide. In its annual bear statistics, Colorado Parks and Wildlife said it received 12,170 reports of bear activi",
    href: "https://www.ouraynews.com/2026/12/09/bear-reports-500-county-year/?ta_paidstory",
    img: ""
  },
  {
    title: "Ice Park to charge fees to rec climbers",
    source: "Ouray County Plaindealer",
    sourceKey: "ouray-plaindealer",
    date: "December 10, 2026",
    newsTopic: "recreation",
    copy: "The Ouray Ice Park intends to charge recreational users to climb in the park starting in the 2027-28 season, a foundational change city and park leaders say is necessary to secure the future of the popular venue. Ouray city councilors agreed during a Monday work session to create a vision statement ",
    href: "https://www.ouraynews.com/2026/12/09/ice-park-charge-fees-rec-climbers/?ta_paidstory",
    img: ""
  },
  {
    title: "County upholds firing of paramedic",
    source: "Ouray County Plaindealer",
    sourceKey: "ouray-plaindealer",
    date: "December 10, 2026",
    newsTopic: "public-safety",
    copy: "Ouray County commissioners voted unanimously Tuesday to uphold the county administration’s decision to fire a paramedic who returned to his property in a mandatory evacuation zone during the Gold Mountain Fire. County Administrator Antonio Mendez fired Joe Bunn from Ouray County Emergency Medical Se",
    href: "https://www.ouraynews.com/2026/12/09/county-upholds-firing-paramedic/?ta_paidstory",
    img: ""
  },
  {
    title: "County facilities begin financial recovery",
    source: "Ouray County Plaindealer",
    sourceKey: "ouray-plaindealer",
    date: "December 10, 2026",
    newsTopic: "government",
    copy: "After years of operating at a loss, the Ouray County Fairgrounds and 4-H Event Center is on its way to becoming financially self-sufficient. With a new fairgrounds manager and a more competitive fee schedule, the facility is set to end the year with about $32,000 less revenue than expenditures. It d",
    href: "https://www.ouraynews.com/2026/12/09/county-facilities-begin-financial-recovery/?ta_paidstory",
    img: ""
  },
  {
    title: "Looking Back",
    source: "Ouray County Plaindealer",
    sourceKey: "ouray-plaindealer",
    date: "December 10, 2026",
    newsTopic: "government",
    copy: "Compiled from the files of The Ouray County Herald, The Ridgway Sun, and The Ouray County Plaindealer 60 Years Ago December 8, 1966 At the regular meeting of the Ouray City Council on Monday night, it was decided to give city dump resident Lee Seaton notice of eviction. After considering the possibi",
    href: "https://www.ouraynews.com/2026/12/09/looking-back-20261210-0330-042596/?ta_paidstory",
    img: ""
  },
  {
    title: "High-country holidays: How Ouray’s miners kept Christmas above timberline in the 1890s",
    source: "Ouray County Plaindealer",
    sourceKey: "ouray-plaindealer",
    date: "December 10, 2026",
    newsTopic: "community",
    copy: "At 12,000 feet in the San Juan Mountains, December didn’t arrive with sleigh bells — it arrived with 10-foot snowdrifts, subzero gales and the constant threat of snowslides. Yet while families in Ouray trimmed evergreens in parlor windows 4,000 feet below, hundreds of hard-rock miners spent Christma",
    href: "https://www.ouraynews.com/2026/12/09/high-country-holidays-ourays-miners-kept-christmas-timberline-1890s/?ta_paidstory",
    img: ""
  },
  {
    title: "City to close some offices to public on Fridays",
    source: "Ouray County Plaindealer",
    sourceKey: "ouray-plaindealer",
    date: "December 10, 2026",
    newsTopic: "community",
    copy: "The city of Ouray will close its administrative offices and community development department to the public on Fridays starting in January, a move intended to give employees in those departments more flexibility in their schedules and a day to work without walk-in traffic. Finance and Administration ",
    href: "https://www.ouraynews.com/2026/12/09/city-close-offices-public-fridays/?ta_paidstory",
    img: ""
  },
  {
    title: "County OKs $9.2M general fund budget",
    source: "Ouray County Plaindealer",
    sourceKey: "ouray-plaindealer",
    date: "December 10, 2026",
    newsTopic: "government",
    copy: "Ouray County commissioners approved the final 2027 budget Tuesday, filling a $1.5 million general fund target cut with the help of a cash infusion from dissolving a Log Hill Mesa public improvement district fund and dipping into the general fund. Commissioners formally dissolved the Loghill Village ",
    href: "https://www.ouraynews.com/2026/12/09/county-oks-9-2m-general-fund-budget/?ta_paidstory",
    img: ""
  },
  {
    title: "Solemnity Immaculate Conception-Mass/Hour of Grace",
    source: "St. Patrick's Catholic Church",
    sourceKey: "stpatricks",
    date: "December 7, 2026",
    newsTopic: "community",
    copy: "Reminder that Tuesday, Dec. 8 is the Solemnity of Immaculate Conception of the Blessed Virgin Mary and is a holy day of obligation. Please come and take advantage of this holy opportunity of prayer during this advent season. Here are the eve...",
    href: "https://stpatrickstelluride.com/2026/parish-news/solemnity-immaculate-conception-mass-hour-of-grace/",
    img: ""
  },
  {
    title: "Consecration Prayer for St. Patrick Parish",
    source: "St. Patrick's Catholic Church",
    sourceKey: "stpatricks",
    date: "December 6, 2026",
    newsTopic: "community",
    copy: "It was a beautiful day as we all prayed this Consecration Of Saint Patrick Parish to the Most Sacred Heart of Jesus together during the Holy Mass. We know that many of you have been praying the Novena to His Sacred Heart, but were not able to be ...",
    href: "https://stpatrickstelluride.com/2026/parish-news/consecration-prayer-for-st-patrick-parish/",
    img: ""
  },
  {
    title: "All Parish Holy Mass-Sunday, Dec. 6 with potluck",
    source: "St. Patrick's Catholic Church",
    sourceKey: "stpatricks",
    date: "December 6, 2026",
    newsTopic: "community",
    copy: "Sunday, Dec. 6- 2nd Sunday of Advent and the Consecration of our Parish to the Most Sacred Heart of Jesus- Please join us for Holy Adoration tomorrow at 8:30 AM. - Immediately, after the 9 am Holy Mass, please join us for a potluck. Bring a ...",
    href: "https://stpatrickstelluride.com/2026/parish-news/all-parish-holy-mass-sunday-dec-6-with-potluck/",
    img: ""
  },
  {
    title: "Consecration to the Most Sacred Heart +Potluck",
    source: "St. Patrick's Catholic Church",
    sourceKey: "stpatricks",
    date: "December 2, 2026",
    newsTopic: "community",
    copy: "As we continue to individually or as families pray the Novena to the Most Sacred Heart of Jesus, just a friendly reminder....1. No Vigil Holy Mass on Saturday, Dec. 5.2. During the Holy Mass on Sunday, Dec. 6 at 9 am, we will say prayers to...",
    href: "https://stpatrickstelluride.com/2026/parish-news/consecration-to-the-most-sacred-heart-potluck/",
    img: ""
  },
  {
    title: "Parish Bulletin and Novena Prayers",
    source: "St. Patrick's Catholic Church",
    sourceKey: "stpatricks",
    date: "November 28, 2026",
    newsTopic: "community",
    copy: "This week's bulletin is attached. As always, please check the parish calendar for updated schedule of events. Advent and Christmas Schedule of events can be found here. Reminders:--Continue to pray daily the Novena Prayers to the...",
    href: "https://stpatrickstelluride.com/2026/parish-news/parish-bulletin-and-novena-prayers/",
    img: ""
  }
];  // 7 regional feeds (West End, Ouray, …)
const SMC_ALERTS = [

];              // SMC AlertCenter items
const ENGAGE_MEETINGS = [
  {
    projectName: "Facilities Master Plan",
    projectUrl: "https://engagetelluride.org/facilities-master-plan",
    title: "Fruen Building | HARC Site Walks and Preliminary Large Scale Hearings",
    date: "2026-12-16",
    board: "harc",
    dateUrl: "https://engagetelluride.org/facilities-master-plan/widgets/99345/key_dates#43153"
  }
];         // Engage Telluride project key dates
const MANUAL_SUMMARIES_CACHE_DATE = '2026-12-12';
const LEGAL_NOTICES_CACHE_DATE = '2026-12-12';

const MANUAL_SUMMARIES = {
  "smart|2026-11-12|SMART Board of Directors":
    "The November 12, 2026 SMART Board of Directors agenda hasn't been posted yet.",

  "school|2026-11-16|Telluride Board of Education Work Session":
    "A work session, so no votes — but four discussion items are on the table. The board revisits takeaways from its August governance retreat, where members worked through strategic priorities, community engagement, and financial stewardship with an outside facilitator. Strategic financial planning gets its own dedicated slot, relevant context given that a Special Board Meeting to approve the mill levy is already scheduled for December 14. The board also takes up homeschool student enrollment in specials and electives, and short-term enrollment — a perennial question in a small district where community boundaries blur. Finally, there's a brief discussion of KOTO access on November 19.",

  "norwood|2026-11-16|Planning and Zoning Commission Meeting":
    "Norwood's Planning and Zoning Commission meets November 16 at 6:30 p.m. at Town Hall. The substantive work is on two fronts that tend to shape everything else: a Land Use Code update and a Master Plan update — the kind of foundational documents that determine what gets built where for years to come. The commission also takes up a discussion of the Board of Adjustments, which handles variance requests and sits at the intersection of the code and how it actually gets applied on the ground.",

  "fire|2026-11-17|Board of Directors Meeting":
    "The Telluride Fire Protection District board meets November 17th at 5:30 p.m. at 131 W. Columbia Ave. The heaviest lifting is financial: a Municipal Capital Markets Group presentation suggests the district is exploring debt or financing options, FCI pre-build estimates point toward construction planning, and the budget gets its second reading. On the ongoing side, the board continues tracking the Station 3 project, an inclusion initiative, and PANO system usage. Staff reports round out the evening.",

  "school|2026-11-17|Telluride Board of Education Monthly Meeting":
    "The board opens with a debrief on November ballot results — Ballot Measure 5A (the MLO), Proposition NN, Amendment 87, and Propositions 134 and 135 — which will shape school funding going forward. Flood expense estimation is on the table as well, a reminder that the canyon's geography comes with costs that don't show up in a normal budget cycle. The superintendent search moves into action: the board takes up approval of a search consultant. Policy updates get a first reading, covering four board-level policies (IHCDA, KDB, IKF-E, AC) and four superintendent-level policies (KF, KF-E, IKA, IKA-R). The meeting closes with an executive session on collective bargaining strategy with the Telluride Education Association. A December 14 special meeting is already scheduled to approve the mill levy.",

  "ophir|2026-11-17|General Assembly Meeting":
    "The November 17, 2026 Ophir General Assembly Meeting agenda hasn't been posted yet.",

  "telluride|2026-11-17|Town Council - Nov 17 2026":
    "The big item this meeting is the 2027 budget — Council takes it to a vote alongside the property tax levy that funds it. Woven into that same session: second reading of an ordinance suspending the 5% Open Space Fund dedication from Real Estate Transfer Tax revenue for the 2027 budget year, a recurring tension between fiscal pressure and the land-conservation commitments voters have long expected. Also on second reading: amendments to the Telluride Energy Mitigation Program (TEMP), with a companion action item updating TEMP's energy offset fee calculator. The morning work sessions carry weight too — a 60-minute discussion on establishing a sewer authority is the kind of infrastructure governance question that tends to reshape how utilities are managed and funded for years. An extended producer responsibility update covers the state's new composting mandate and what local curbside service might look like. A Canyonlands/Tower House project update appears in the manager's report. Two executive sessions close the day: one on open space property interests, one on town facilities.",

  "rico|2026-11-18|Rico Board of Trustees Regular Meeting":
    "The November 18, 2026 Rico Board of Trustees Regular Meeting agenda hasn't been posted yet.",

  "telluride|2026-11-18|Historic & Architectural Review Commission Chair - Nov 18 2026":
    "One item on this HARC agenda: a request to extend a certificate of appropriateness for a minor activity at 115 W Colorado, a Historic Commercial zone property owned by Monkeywrench Industries LLC. Extensions like this are routine housekeeping — keeping an approved project alive a little longer inside the Historic Preservation Overlay District.",

  "telluride|2026-11-18|Historic & Architectural Review Commission - Nov 18 2026":
    "A heavy agenda for November 18. The two items that have been waiting since August — the Shandoka Lot redevelopment preliminary large-scale reviews for Buildings 1 & 2 and Buildings 3 & 4 at 860 Black Bear Rd — are finally being heard, with the Town of Telluride as applicant and Design Workshop doing the design work. Both involve new construction outside the historic district exceeding 5,000 sq ft in an Accommodations 2 zone. Also on the docket: preliminary large-scale reviews for two other Town-owned sites — 113 W Columbia (Rebekah Hall itself, demolition of the existing principal structure plus new construction over 5,000 sq ft) and 335 W Colorado (demolition of a THAS-rated primary structure, large-scale new construction, and relocation of two historic sheds). A privately owned property at 421 E Columbia gets a small-scale addition and minor alterations. The two 238 N Pine applications are continued without discussion to April 21, 2027. HARC also elects its chair and vice chair and reviews its 2026 annual report.",

  "telluride|2026-11-18|Parks & Recreation Commission - Nov 18 2026":
    "A routine Parks & Recreation Commission meeting. The one action item is a proposed update to the Town Park Pavilion Banner Policy — specifically to add a category recognizing Telluride high school senior athletes participating in winter sports organizations under contract with the town. The policy sets display timing (first day back from holiday break through end of ice rink season), design standards keyed to Telluride R-1 School District specs, and a $10 installation fee per banner. The worksession covers a recap of P&R facilities and operations across spring, summer, and fall 2026. Staff reports touch on the Warner Field fence and safety netting project (Phase 1 of Core Area Improvements), the Hanley Ice Rink opening for 2026–2027, the coed hockey league launching November 15 with 11 teams, winter programming, the Winter Community Housing Program starting in the Town Park lot on November 23, and upcoming events including Noel Night and New Year's Eve.",

  "county|2026-11-18|Board of County Commissioners Meeting":
    "The November 18 Board of County Commissioners regular meeting is being held in Norwood. The posted agenda doesn't include any item detail beyond the location — nothing on what's actually being taken up.",

  "smart|2026-11-16|SMART Gondola Advisory Committee":
    "The November 16 SMART Gondola Advisory Committee agenda hasn't been posted yet.",

  "mv|2026-11-19|Town Council Meeting":
    "A full agenda this Thursday. The budget cycle is front and center: Council opens a public hearing on the Mountain Village Metro District's proposed 2027 budget, then takes up first readings on both the 2027 Town budget ordinance and the 2026 property tax levy ordinance, followed by adoption of the 2027 fee schedules. On the land use side, a minor subdivision for Lots 640A and OSP-35-A gets a resolution vote. Items 14 and 15 — a height variance and vested property right for a single-family home on Lot 98 — are both continued to January. Two work sessions carry real weight: one on the draft sewer authority agreement between Mountain Village and Telluride for a new regional wastewater treatment plant, and one checking in on the Rural Homes Ilium affordable housing feasibility study. Council also considers a letter of support for the Colorado Association of Ski Towns' 2027 legislative agenda, votes on a Public Art Commission appointment, and reviews third-quarter financials. The evening closes with an executive session on the ongoing Sunset Concert litigation.",

  "airport|2026-11-19|TRAA Board of Commissioners Meeting":
    "The November 19 TRAA Board of Commissioners Meeting agenda hasn't been posted yet.",

  "tmvoa|2026-11-19|TMVOA Board of Directors Budget Meeting #2":
    "The TMVOA Board holds its second budget meeting of the cycle, working through the 2027 budget ahead of a members meeting on December 17. The board will also review the 2025 Form 990 — the organization's annual federal financial disclosure — and hear a briefing on the overall budget process. The meeting closes with a 30-minute executive session with legal counsel on ongoing negotiations, under C.R.S. § 38-33.3-308(4)(b) and (f); no action will be taken in that session. A third budget session is scheduled for December 3.",

  "county|2026-11-12|Planning Commission Meeting":
    "Two substantive items on the November 12 agenda. The morning work session takes up proposed amendments to LUC Section 5-1303 — the Affordable Housing Impact Mitigation Fee — along with a broader discussion of housing incentive ideas. That fee structure has real implications for how (and whether) workforce housing gets built across the county, so the conversation is worth watching. After lunch, the commission moves to a formal land use application: a county-initiated rezoning of a portion of Placerville Park around the fire station, from Forestry, Agriculture, and Open (F) to Public (P) — a housekeeping move to bring the zoning in line with the site's actual public use.",

  "telluride|2026-11-19|Resident Advisory Committee - Nov 19 2026":
    "The November 19, 2026 Resident Advisory Committee agenda hasn't been posted yet.",

  "telluride|2026-11-19|Planning & Zoning Commission - Nov 19 2026":
    "A light agenda for this one. The 222 West San Juan Avenue subdivision work session — which had been continued from October — has since been withdrawn by the applicant, so it won't be heard. The commission will get a presentation on wildfire modeling technologies from Firebird Chief Scientist Jason Sibold, and continue a work session on potential Land Use Code amendments to landscaping requirements (LUC 3-502) and tree maintenance and removal rules (LUC 3-505). The board will also elect a new chair and vice chair, hear about the December 3 Comprehensive Plan community engagement session, and review the draft 2027 meeting calendar.",

  "telluride|2026-11-19|Planning & Zoning Commission Chair - Nov 19 2026":
    "The November 19, 2026 Planning & Zoning Commission Chair agenda hasn't been posted yet.",

  "telluride|2026-11-19|Liquor Licensing Authority - Nov 19 2026":
    "Three special event liquor permits are on the table for early December. The Telluride Nordic Association is requesting a permit for its annual membership party on December 2 (5:00–7:30 pm, ~50 attendees) at 300 S. Townsend St. Second Chance Humane Society follows with a holiday wreath-making workshop benefiting animal rescue on December 3 (4:00–8:30 pm, ~30–35 people) at the same location. The Town of Telluride itself is seeking a permit for its employee holiday party on December 10 (3:00–10:00 pm), also at 300 S. Townsend. Staff recommends approval on all three. The Authority will also ratify minutes from the October 14 special meeting, where permits for the Telluride Horror Show were approved.",

  "county|2026-11-23|Open Space Commission Meeting":
    "The November 23 Open Space Commission Meeting agenda hasn't been posted yet.",

  "county|2026-11-23|Open Space Commission Meeting 11/23":
    "The November 23 San Miguel County Open Space Commission agenda hasn't been posted yet.",

  "med|2026-11-26|Regular Board Meeting":
    "The November 26, 2026 Mountain Village Metropolitan District Regular Board Meeting agenda hasn't been posted yet.",

  "telluride|2026-11-17|(Lottery) Telluride Housing Authority - Nov 17 2026":
    "The November 17, 2026 Telluride Housing Authority agenda hasn't been posted yet.",

  "telluride|2026-11-12|Vending Subcommittee - Nov 12 2026":
    "The Vending Subcommittee meets to approve minutes from September 23 and to act on the remaining open permit for the 2026-2027 winter vending season at Gondola Plaza. The Gondola Plaza East spot was already awarded to Mini Deli (PhilAm, LLC) in September. Up now is Gondola Plaza West, where The Gyro Cart — a returning vendor with eight consecutive summer seasons on Oak Street East — has submitted a late application to operate through the winter season serving lamb gyros, chicken shawarma, Greek salads, and related items, 11am to 4pm. Staff recommends granting the permit. Winter vending permits run $250 for the season.",

  "telluride|2026-12-02|Commission for Community Assistance, Arts & Special Events - Dec 02 2026":
    "The December 2 CCAASE meeting is largely a calendar and banner housekeeping session for 2026-2027 events, with one item that carries a bit more weight. The commission holds a public hearing on a street closure request from AB Legacy (Telluride Sleighs and Wagons) for the 2027 Telluride Skijoring and Winter Celebration — an expanded footprint compared to the one-year-only approval granted for 2026. The 2027 request adds closure of South Pine St., both sides of Fir St., and extends the closure window from Thursday, March 11 through Monday, March 15. That dates overlap with the Spring Break Festival (March 11–13) is flagged in the staff memo. Beyond skijoring, the board takes up calendar and banner requests from Telluride Arts (Noel Night), Telluride AIDS Benefit (Fashion Week date shift to Feb 18–March 1), and Telluride Youth Lacrosse (May 22–23 tournament), plus a full slate of 2027 single, double, and triple banner hang approvals. The commission also considers adopting its 2027 Special Event Policies — a document that was workshopped in November and returns here for formal action.",

  "telluride|2026-12-02|Telluride Housing Authority Subcommittee - Dec 02 2026":
    "The December 2 Telluride Housing Authority Subcommittee meeting has one substantive action item: a request from Lela and Jon Martin for an exception to the permitted capital improvement limits under their deed restriction, covering a proposed $160,000 roof replacement at 950 E. Colorado Avenue, Gold Run, Unit 3B. That figure is 57% of their original purchase price of $279,200 — well beyond the 30% absolute cap written into their older deed restriction. Staff recommends approval, conditioned on the Martins executing a new deed restriction under the current Guidelines, which replaced the hard cap with a more flexible exception process. If approved, the unit's maximum sale price would climb significantly, raising affordability-tier questions the subcommittee will need to weigh. The board also takes up minutes from the October 7 and November 18 meetings.",

  "county|2026-11-25|Board of County Commissioners Work Session":
    "The November 25 Board of County Commissioners Work Session agenda hasn't been posted yet.",

  "mv|2026-12-03|Design Review Board":
    "The December 3 Mountain Village Design Review Board agenda contains only a single-family home design review — a continued final architecture review for a new residence at Lot 224-B on Snowdrift Lane, carried over from October 1. Nothing of broad public consequence is on the agenda.",

  "tmvoa|2026-12-03|TMVOA Board of Directors Budget Meeting #3":
    "The Telluride Mountain Village Owners Association holds its third budget board meeting to adopt the 2027 budget by resolution — the main event. Also on the action list: approval of a SMART IGA, which connects this session directly to the ongoing gondola funding structure. The board will review the proposed 2027 meeting calendar before opening the floor to public comment. Any decisions made here head to the full Members Meeting on December 17.",

  "telluride|2026-12-03|Town Council Retreat - Dec 03 2026":
    "The December 3 Town Council Retreat is a single three-hour work session: a comprehensive overview of Town funds, presented by Finance staff Zach Cartya, Heather Pezzella, and Zoe Dohnal. No action items or votes are scheduled — this is a working briefing for Council, the kind of session where the numbers get laid out before the formal budget process moves forward.",

  "county|2026-11-16|Open Space Commission Meeting":
    "The November 16 Open Space Commission agenda hasn't been posted yet.",

  "telluride|2026-12-04|Special Town Council - Dec 04 2026":
    "This special meeting is a single-item public hearing: Town Council sits as an appellate body to review a challenge to HARC's September 16, 2026 approval of a new construction project at 208 S Fir Street. The appellant, an adjacent property owner at 150 W Pacific Avenue, filed the appeal on September 30, 2026. At issue is a three-story, 34.88-foot addition behind a reconstructed historic Supporting structure — bringing the project to 5,033 sq ft on a 3,525 sq ft lot in the Commercial zone, within the Telluride Historic Landmark District. The core argument: HARC approved the building without ever formally determining which design guidelines govern it — whether the replica qualifies as a rated Supporting structure reconstruction (triggering subordination and height standards) or as new construction on a vacant lot. HARC also amended a sequencing condition from its 2021 demolition approval, and the appellant contends that amendment was made without the findings the Land Use Code requires. Council will weigh both arguments.",

  "county|2026-11-16|Open Space Commission Meeting 11/23":
    "The Open Space Commission meets November 16 with a full slate of trail, park, and conservation updates. On the trail side, three projects get status reports: the Down Valley Connector, the East End Connector, and the South Side Perimeter Trail — each one part of the longer effort to stitch together accessible routes across both sides of the canyon. Parks updates cover Mill Creek and Galloping Goose. Conservation easement work continues on three properties: Beaver Mesa Ranch, Indian Ridge Farm, and O.A. Greager. The commission also takes up a membership appointment, considering Daniel Alvarado for a regular seat.",

  "telluride|2026-12-07|Open Space Commission - Dec 07 2026":
    "The Open Space Commission takes up two related requests — from the Telluride Bluegrass Festival and the Telluride Blues & Brews Festival — to allow up to 400 campers each in Zone 1 of the Bear Creek Preserve for their 2027 events. Planet Bluegrass, which runs both festivals, is proposing the same terms as 2026: revegetation boundary marking, camper education, and a $2.50-per-ticket fee directed to an Open Space reclamation fund. The Commission also reviews and approves the 2026/2027 Valley Floor Winter Use Operational Plan, discusses a letter from Ramona Gaylord about the goat pilot program on the Valley Floor, hears a Native Engagement update from Nancy Craft, and sets the 2027 regular meeting schedule.",

  "norwood|2026-12-08|Norwood Water Commission Meeting":
    "The December 8, 2026 Norwood Water Commission Meeting agenda hasn't been posted yet.",

  "tmvoa|2026-12-08|Mountain Village Merchant Meeting":
    "The December 8 Mountain Village Merchant Meeting agenda hasn't been posted yet.",

  "norwood|2026-12-09|Board of Trustees Meeting":
    "The December 9, 2026 Norwood Board of Trustees Meeting agenda hasn't been posted yet.",

  "ridgway|2026-12-09|Ridgway Town Council Regular Meeting":
    "The December 9 meeting is a dense year-end session. The most consequential item is adoption of the 2027 Fiscal Year Budget — a document months in the making, with the General Fund projecting roughly $3.2 million in revenues against $4.8 million in expenditures, a $1.6 million gap to be covered by reserves. Council will also set property tax mill levies via three resolutions. On second reading is Ordinance No. 05-2026, which amends term lengths for Planning Commission and Board of Adjustment members. A public hearing covers a resubdivision on N. Laura and Clinton Streets — five lots carved from one in the Historic Residential zone. Council will also adopt the 2027 Capital Improvement Plans, the 2027 Strategic Plan, and an MOU with Ouray County covering road-and-bridge apportionment and operational funding. Additional action items include a legal services agreement and a license agreement with Wolf Land Company over Ranch Road access to the Ridgway Ditch. The annual Rights of Nature report and the Community Garden report round out the evening.",

  "county|2026-12-09|Board of County Commissioners Regular Meeting":
    "The December 9 BOCC regular meeting is anchored by budget and tax resolutions for 2027. Finance Director Ramona Rummel brings six resolutions covering San Miguel County's budget adoption, fund appropriations, and 2026 property tax levy — along with the parallel set for the Solid Waste Disposal District. The board also takes up a potential amendment to the county's Housing Authority deed restriction covenant template, a discussion that ties directly to how affordable units stay affordable over time. On the environmental side, commissioners consider signing on to oppose a federal planning and budgeting regulation revision and the EPA's proposed rollback of methane rules. An IGA renewal with Ouray County covers Veteran Services, Noxious Weed management, and WIC. The afternoon includes a 45-minute update with San Miguel Power Association on current and future wildfire mitigation, and an executive session on a proposal to purchase county property.",

  "telluride|2026-11-17|(Master Lease Lottery) Telluride Housing Authority - Nov 17 2026":
    "The Telluride Housing Authority meets to conduct two Master Lease Lottery drawings — one for the Telluride Boarding House at 1100 Black Bear Rd and one for the Virginia Placer IIA Apartments at 1280 Black Bear Rd. Both drawings proceed under Employee Rental Housing Policies §107 and 707.2. For anyone waiting on workforce housing up on Black Bear Road, this is the meeting that determines who gets in.",

  "mv|2026-12-10|Town Council Meeting":
    "The big item is the Alexander Parcel — a feasibility report and a vote on whether to proceed with the entitlement phase for community housing in Ilium Valley. That's a consequential step for a project that could add rural homes to Mountain Village's affordable inventory. Council also takes up second readings and public hearings on the 2027 budget and the 2026 property tax levy, along with the Metro District's parallel budget, appropriations, and mill levy resolutions. A first reading would amend Municipal Code chapters 3.12 and 3.14 on penalties and interest. Rounding out the action items: a resolution on peace officer training fund compliance and adoption of a Beaver Management Plan.",

  "county|2026-12-10|Planning Commission Meeting":
    "One substantive item on the December 10 agenda: the Planning Commission takes up proposed amendments to Land Use Code Section 5-1303 G, the county's Affordable Housing Impact Mitigation Fee. The commission will consider and make a recommendation — meaning this goes to the BOCC before anything is final. Fee structure changes like this sit at the intersection of development economics and the county's long-running struggle to produce housing that working people can actually afford.",

  "telluride|2026-11-12|San Miguel Authority for Regional Transportation - Nov 12 2026":
    "SMART's board convenes virtually to act on three resolutions: routine agenda/minutes approval, a resolution of support for comments on proposed changes to a federal Capital Investments Grant Program, and an amendment to the Executive Director's employment agreement. The gondola project gets a verbal update — always worth watching given the ongoing SMART Ballot Issue 3A context. The board also receives the November operations report and Q3 2026 performance data before closing with an executive session on personnel matters concerning the Executive Director position.",

  "county|2026-12-03|One Time Event":
    "San Miguel County commissioners are holding a special meeting on December 3rd. No agenda has been posted yet.",

  "smart|2026-12-10|SMART Board of Directors":
    "The board goes into executive session to interview finalists and discuss personnel matters for the Executive Director position — the kind of closed-door session that precedes a consequential hire. Public comment on non-agendized items opens the meeting.",

  "med|2026-11-19|Regular Board Meeting":
    "The November 19, 2026 Mountain Village Metropolitan District Regular Board Meeting agenda hasn't been posted yet.",

  "ouray|2026-11-17|Board of County Commissioners":
    "A substantive session for the Ouray County BOCC. Two resolutions stand out: Resolution 2026-031 repeals the county's austerity measures (Resolution 2026-008), signaling a shift in the county's fiscal posture; and Resolution 2026-032 adopts a formal AI policy and governance standards — one of the first such moves in the region. The 2027 budget gets an update and discussion, followed by a public hearing on amending the 2026 budget via Resolution 2026-033. On the infrastructure side, commissioners take up a change order on the Corbett Creek project, a runoff concern on CR-361's upper bridge, and an OHV grant application for an Alpine Ranger Program through Colorado Parks and Wildlife. Human Services business includes MOUs with CASA and an IGA with Montrose County for child support services. Executive session covers active water and civil litigation — dockets dating back to 2019 — plus potential code enforcement action for unpermitted structures and road closures in the McIntyre Gulch high alpine area, and a possible property transaction at 800 N. Oak Street in Ouray.",

  "ouray|2026-11-18|Board of County Commissioners Work Session":
    "A work session, so no formal votes — but the direction commissioners give here shapes what comes back for action later. The morning opens with EMS director Nathan McCullough's quarterly update and a discussion of an intergovernmental agreement between the county and Ridgway Fire. Then come two memoranda of understanding: one with the City of Ouray at 10:00, one with the Town of Ridgway at 10:30 — the specifics of each aren't spelled out in the agenda, but MOUs with both municipal neighbors in the same session suggests coordinated service or cost-sharing conversations are in motion. The afternoon wraps with commissioner and administrative reports, then 2027 budget discussion picks up wherever it left off the previous day.",

  "telluride|2026-12-03|Planning & Zoning Commission - Special Meeting - Dec 03 2026":
    "Thursday's session is technically a Special Meeting of the P&Z Commission only because enough members will be in the room to constitute a quorum — the actual event is a Phase 2 community engagement session for the Comprehensive Plan Update. No applications are being heard. The consulting team and planning staff will facilitate an open conversation on land use, housing, transportation, economy, natural resources, historic preservation, and community character. No pre-registration required, though a heads-up email to planningandbuilding@telluride.gov is appreciated. Pizza will be there.",

  "ouraycity|2026-11-16|Ouray City Council Regular Meeting":
    "The big lift at this meeting is the 2027 budget cycle — council takes up four linked resolutions adopting the budget, appropriating funds to city accounts, setting the mill levy, and locking in the 2027 fee schedule. Alongside that, a second amendment to the management agreement with Ouray Ice Park, Inc. goes to a vote, and council approves a professional services agreement with Short Elliott Hendrickson for a facility condition assessment of the Hot Springs Pool House — a signal that the city is taking stock of aging infrastructure. A parking plan is on the table for discussion and direction to staff. On the consent agenda, the city ratifies its participation in the South Ouray Erosion Control Project. Council also repeals the 2022 remote participation policy.",

  "school|2026-12-14|Telluride Board of Education Work Session":
    "The Board meets in work session at 3:45 PM in the Bridal Veil District Conference Room. The substantive item is a draft resolution authorizing a Reduction in Force for the 2027-28 school year — the kind of document that follows enrollment in one direction and staffing in another. District enrollment has dropped from 752 students in 2025-26 to 691 this year, with projections pointing to roughly 670 next fall. The resolution, to be formally adopted at a January 19 meeting, would reduce teaching positions by a number of FTE still to be determined, with cost savings also left blank pending final decisions. The board will also debrief on the Colorado Association of School Boards conference, discuss 2027-28 staffing more broadly, hear a housing update and talk through KOTO radio access on December 17.",

  "county|2026-12-14|Open Space Commission Meeting":
    "The Open Space Commission wraps up the year with housekeeping and planning: minutes from three prior meetings go up for approval, then the commission turns to mapping out its 2027 work plan and setting next year's meeting dates and topics. Nothing consequential is on the docket — this is the kind of end-of-year session where the real work is deciding what the real work will be.",

  "fire|2026-12-15|Board of Directors Meeting":
    "The December 15 fire Board of Directors Meeting agenda hasn't been posted yet.",

  "school|2026-12-15|Telluride Board of Education Monthly Meeting":
    "The December 15 Telluride Board of Education Monthly Meeting agenda hasn't been posted yet.",

  "ophir|2026-12-15|General Assembly Meeting":
    "The December 15 Ophir General Assembly Meeting agenda hasn't been posted yet.",

  "telluride|2026-12-15|Town Council - Dec 15 2026":
    "The big structural item is a resolution to establish a Sewer Authority — a governance move that could reshape how wastewater infrastructure gets managed and funded in town. Council also takes up an intergovernmental agreement with Norwood on affordable housing unit allocation for Proposition 123 compliance, which speaks to the ongoing regional scramble to meet state housing mandates. A third IGA covers the Southwestern Colorado Opioid Regional Council. The public hearing involves a temporary-structures permit for patio tents at 138 E Colorado (The Patio, Historic Commercial zone). A work session examines seed funding for creating a Chamber of Commerce. Executive session covers a town manager quarterly personnel check-in and a real property matter.",

  "rico|2026-12-16|Rico Board of Trustees Regular Meeting":
    "The December 16, 2026 Rico Board of Trustees Regular Meeting agenda hasn't been posted yet.",

  "telluride|2026-12-16|Historic & Architectural Review Commission Chair - Dec 16 2026":
    "The December 16 HARC agenda has one item: a remodel and addition at 432 W Colorado Ave (Lot 32, Block 5, West Telluride), owned by Big Bear Creek LLC. The application covers a minor-scale addition that increases floor area by more than 10% but less than 25%, keeping the building under 2,500 square feet, and a separate minor-scale alteration that doesn't increase floor area — both reviewed under the 2024 Design Guidelines.",

  "telluride|2026-12-16|Historic & Architectural Review Commission - Dec 16 2026":
    "The December 16 HARC meeting is dominated by the Carhenge Redevelopment Project — three separate preliminary large-scale applications covering Buildings E1/E2/E3, D1/D2, and C/B/A at 700 W Pacific Ave, all carried forward from July, August, and September hearings. Also on the docket: 335 W Colorado, a Town-owned Historic Commercial site where HOK is proposing large-scale new construction alongside demolition of a non-rated structure and relocation of two historic sheds — continued without discussion from November 18. HARC will also review a new construction application at 448 Tomboy Road (2,500+ sq ft on a 25%+ slope site in the Hillside Developing District) and a Certificate of Appropriateness extension for 228 W Columbia. The commission wraps with its 2026 Annual Report and scheduling its 2027 strategic planning retreat.",

  "telluride|2026-12-16|Parks & Recreation Commission - Dec 16 2026":
    "Three action items are on the agenda. The Commission considers a request from Telluride Sleighs and Wagons to use North Spruce Park over the weekend of March 12-14, 2027 for the Telluride Skijoring and Winter Celebration — a free, public event that drew its inaugural run in March 2026, with up to 1,500 attendees expected per day, horses on Colorado Avenue and merchandise tents in the park. The Commission also takes up an update to the Town Park Pavilion advertising plan, and a request from the Telluride Film Festival for expanded use of the Pavilion lobby, east bathrooms and rink area during August 16-22, 2027.",

  "county|2026-12-16|Board of County Commissioners Meeting":
    "The BOCC opens with a public hearing on rezoning a portion of Placerville Park — the 8.3-acre parcel where the existing Placerville fire station sits — from Forestry, Agriculture and Open (F) to Public (PUB). Then comes an appeal by Allison and Gavin Ramsay challenging the Acting Planning Director's dismissal of their employee housing mitigation fee appeal on Lot 3 Saddlehorn Lane, a case that touches the ongoing tension between workforce housing cost obligations and landowner rights. Sitting as the San Miguel County Housing Authority, the board also considers adopting an amended and restated deed restriction and covenant. Supplemental budget appropriations for the county and the Solid Waste Disposal District round out the substantive work. The consent agenda covers avalanche control services, a Dolores River streamflow monitoring agreement with the USGS, and a construction agreement for the Lawson Hill Connector Trail.",

  "telluride|2026-12-11|Telluride Housing Authority Subcommittee Special Meeting - Dec 11 2026":
    "A single affordable ownership unit is on the line — Spruce House Unit H at 226 East Pacific Avenue goes through a formal lottery drawing under the Affordable Housing Guidelines. Seven households qualified, with entries ranging from one to three based on eligibility criteria. The drawing determines who gets the opportunity to purchase the unit.",

  "telluride|2026-12-08|Telluride Housing Authority Subcommittee Special Meeting - Dec 08 2026":
    "The December 8 Telluride Housing Authority Subcommittee Special Meeting agenda hasn't been posted yet.",

  "telluride|2026-11-18|Telluride Housing Authority Subcommittee Special Meeting - Nov 18 2026":
    "The Telluride Housing Authority Subcommittee meets in special session to rule on two categories of exceptions tied to the current THA lottery. First, Nichole Zangara and Jim Riley are seeking approval to use an unconventional loan to purchase a Spruce House unit — a request that must clear the Guidelines' §110.2 lender standards, with a closing deadline of February 28, 2027. Second, six households — the Tavanos, Gulec/Davis, Candelaria/Schiefelbein, Bayon/McLaughlin, Tarris/Krell, and Kaunelis — are each requesting an exception to the minimum household size requirement under §103.3B. Neither type of exception, if granted, guarantees lottery qualification; full household eligibility review still follows. The subcommittee is asked to consider each application separately.",

  "norwood|2026-11-18|Board of Trustees Meeting":
    "The Norwood Board of Trustees meets Wednesday, November 18 at 7:00 p.m. at Town Hall. The main item is first action on Ordinance No. 1118, Series 2026, which would amend Sections 6.01 and 6.13 of the Land Use Code to align the membership structure of the Planning and Zoning Commission and Board of Adjustment — regular and alternate seats would be treated identically — while keeping each body's separate powers and procedures intact. The board also takes up a CRA employee retirement, a fireworks display contract, and the 2027 draft budget. The budget presentation is worth watching; like most small towns on the Western Slope, Norwood has been navigating the tension between rising costs and a limited revenue base.",

  "airport|2026-12-17|TRAA Board of Commissioners Meeting":
    "The December 17 TRAA Board of Commissioners Meeting agenda hasn't been posted yet.",

  "tmvoa|2026-12-17|TMVOA Members Budget Meeting":
    "The December 17 TMVOA Members Budget Meeting agenda hasn't been posted yet.",

  "telluride|2026-12-17|Liquor Licensing Authority - Dec 17 2026":
    "The one substantive item is a permanent modification of premises application from FA Whining Pig Bars, which holds a Hotel and Restaurant liquor license at 138 East Colorado Ave., Unit 105. The operator is seeking approval to expand its licensed premises in two phases: first, adding street-level space for overflow seating with longer-term plans for a deli; then, adding a lower level to operate as a bar. Staff finds the application complete, the premises was posted on December 7, and no local fee applies. The authority will also approve minutes from the November 19 meeting.",

  "telluride|2026-12-17|Planning & Zoning Commission - Dec 17 2026":
    "Two public hearing items are on the docket. First is a preliminary small-scale subdivision at 335 W Colorado Avenue, where San Miguel County — the owner — is asking to consolidate three existing lots in the Historic Commercial zone into a single 9,375-square-foot lot. Second is the long-running Shandoka Lot Redevelopment preliminary PUD at 860 Black Bear Road, which has traveled a winding road since September — continued from the September 24 meeting to October 22, then again to tonight. The PUD application seeks to increase certain dimensional limits and deliver public benefits on Town-owned property in the Accommodations 2 zone.",

  "telluride|2026-12-17|Planning & Zoning Commission Chair - Dec 17 2026":
    "The December 17, 2026 Planning & Zoning Commission Chair agenda hasn't been posted yet.",

  "county|2026-12-18|Board of County Commissioners Special Meeting":
    "The December 18 Board of County Commissioners Special Meeting agenda hasn't been posted yet.",

  "school|2026-11-20|Telluride Board of Education Special Meeting":
    "A special meeting with a lot packed into one Friday morning. The board takes up a first reading of Policy JJJ — a revised extracurricular eligibility policy that incorporates Colorado's statutory definitions of male and female for athletic team participation, along with updated rules for homeschooled, charter, and nonpublic-school students seeking to participate in district activities. Then the meeting moves into executive session on two fronts: selecting a superintendent search consultant (with reference-check materials protected under CORA's mandatory nondisclosure provisions), and a personnel matter involving Superintendent John Pandolfo. Coming out of executive session, the board votes on approving the search consultant and any investigative action tied to the Pandolfo matter. The board also conducts a self-assessment under GP-4-E.",

  "telluride|2026-12-15|Special Joint Town Council - Dec 15 2026":
    "Town Council sits down jointly with HARC and Planning & Zoning for a three-hour training session led by Sam Light of CIRSA — covering public hearing procedure and the roles, responsibilities and liability of elected and appointed officials. No land-use decisions or code changes are on the table. The meeting is in person only at Ah Haa School for the Arts; remote attendance is not available.",

  "telluride|2026-12-15|Special Joint Historic & Architectural Review Commission - Dec 15 2026":
    "HARC, Town Council and the Planning & Zoning Commission are convening together at Ah Haa School for a three-hour joint work session — no applications on the table tonight. The session is a training with CIRSA's Sam Light focused on public hearing procedure and the roles, responsibilities and liability of council and commission members. In-person only; no remote attendance.",

  "telluride|2026-12-15|Special Joint Planning & Zoning Commission - Dec 15 2026":
    "Town Council, Planning & Zoning and HARC are convening together at the Ah Haa School's Launch Pad for a joint training session led by Sam Light of CIRSA. The three-hour work session covers public hearing procedure and the roles, responsibilities and liability of elected and appointed officials. No development applications are on the docket — this is groundwork, the kind of session that tends to happen before a heavy land-use calendar.",

  "norwood|2026-12-21|Planning and Zoning Commission Meeting":
    "The December 21, 2026 Norwood Planning and Zoning Commission Meeting agenda hasn't been posted yet.",

  "med|2026-12-24|Regular Board Meeting":
    "The December 24, 2026 Regular Board Meeting agenda hasn't been posted yet.",

  "telluride|2026-12-02|Ecology Commission - Dec 02 2026":
    "The Ecology Commission takes up a proposed ordinance that would phase out combustion-powered lawn and garden equipment townwide — first for leaf blowers by January 1, 2028, then for all other covered equipment (mowers, trimmers, edgers, and the like) by January 1, 2030. The draft ordinance would also immediately bar the Town from purchasing any new gas-powered lawn equipment. Snow removal gear, chainsaws, portable generators, and wildfire/defensible-space work are carved out. Enforcement would run complaint-based, with a written warning on a first offense; commercial operators can be cited both individually and as a business entity. Colorado's HB23-1161 point-of-sale discount and San Miguel Power Association rebates together could offset roughly half the cost of replacement equipment. This is a work session — no vote is on the table yet — with the path forward likely running through a Town Council agenda item after today's discussion.",

  "county|2026-12-03|Board of County Commissioner meeting -Special":
    "A special BOCC session with two distinct parts. First, budget adjustments for 2027: the board will work through potential amendments including clarifying the wildfire mitigation budget, a $50,000 seed-money request from the Chamber of Commerce, and an additional cost contribution tied to a Youth Hangout project. The consent agenda covers routine items — a planning commission reappointment, surplus declaration for three aging Road and Bridge trucks, the annual HUTF mileage sheet, an amended deed restriction in Two Rivers Subdivision, and a Proposition 123 MOU with the City of Montrose. Then, starting around 11:05, the commissioners move into closed executive sessions for personnel reviews of the County Manager and County Attorney, both of whom requested the closed meetings.",

  "county|2026-12-08|Historical Commission":
    "The County Historical Commission takes up a full slate of preservation work at its December 8 meeting. Active restoration projects get updates — roof replacement at Trout Lake Water Tank, window and framing repairs at Lewis Mill, and the potential acquisition of Matterhorn Mill. The Commission will also consider an application to add the Ophir Jail to the County Historic Register, continue its discussion of the Ilium Flume Trail, and review interpretive sign proposals for the Bridal Veil Trail Overlook and Placerville Cemetery. A new Parks and Open Space Manager will be introduced, and the Commission will work through its 2026/2027 workplan, including a review of its county website pages.",

  "med|2026-12-10|Regular Board Meeting":
    "The December 10 Mountain Village Metropolitan District Regular Board Meeting agenda hasn't been posted yet.",

  "smart|2026-12-21|SMART Gondola Advisory Committee":
    "The December 21 SMART Gondola Advisory Committee agenda hasn't been posted yet.",

  "telluride|2026-12-02|Resident Advisory Committee - Dec 02 2026":
    "The December 2, 2026 Resident Advisory Committee agenda hasn't been posted yet.",

  "ouray|2026-12-08|Board of County Commissioners":
    "Two public hearings anchor this December 8 meeting. The first is the adoption of the 2027 Ouray County budget — five resolutions covering cost allocations, appropriations, and the property tax levy, plus the dissolution of Loghill Improvement District 5A. The second is a termination-for-cause appeal hearing for county employee Joseph Bunn, where the BOCC will act as the deciding body. Before those hearings, the board works through contract renewals: the 2027 VALE victim assistance grant, a shared-services IGA with San Miguel County covering a veterans service officer, noxious weeds, and WIC, the county engineer contract with KLJ, the public health medical officer contract, and a cooperative road agreement with the Forest Service through December 2027. The board also sits as the Local Licensing Authority on a liquor license renewal for the Red Mountain Alpine Lodge.",

  "ouray|2026-12-09|Board of County Commissioners Work Session":
    "This work session runs the county through its year-end housekeeping and a look ahead. Commissioners will review how 2026 goals shook out, then turn to setting priorities for 2027 — the kind of planning conversation that shapes what actually gets staff attention and budget in the coming year. The substantive outside item is a presentation from Pat Willits of the Trust for Land Restoration on the Silver Mountain Mine Acquisition Project, including an update on the Phase 1 Environmental Site Assessment for that property. The session closes with the usual commissioner and administrative report. No formal action is taken at work sessions, though direction given here often signals what shows up on future regular-meeting agendas.",

  "ouraycity|2026-12-07|Ouray City Council Work Session":
    "Two substantive work sessions fill the afternoon. First, an hour on Ice Park operations — council vision, comments from the Ouray Ice Park Inc. (OIPI), and direction to staff on how the park runs going forward. Then another hour on deed restriction templates: Evan Henson walks council through six reference documents, including the Colorado Housing Accelerator Initiative covenant, the city's own deed restriction templates, and the Waterview affordable housing guidelines. The deed restriction conversation is the kind of foundational work that shapes every affordable unit the city touches for years to come — getting the template right matters.",

  "ouraycity|2026-12-07|Ouray City Council Regular Meeting":
    "Three of the meeting's six action items cluster around the Ouray Volunteer Fire Department: first reading of Ordinance 9 amending the municipal code's fire department section, updated OVFD bylaws, and a resolution formally recognizing the department under the Volunteer Fire Department Organization Act. A second amendment to the Mineral Farms water-use agreement — covering water access outside city limits for the city and fire department — also goes to a vote. First reading of Ordinance 10 would change membership rules for the Main Street Committee. Council then convenes as the Housing Committee to consider a right of first refusal on a property at 2252 Namichi Way. The evening closes with an executive session on potential real property interest involving 333 6th Avenue — the kind of closed-door item that tends to surface a bigger announcement down the road.",

  "telluride|2026-12-08|Special Telluride Housing Authority Subcommittee Meeting - Dec 08 2026":
    "The THA Subcommittee convenes in a special session to hear one appeal: Connor Krell and Desirae Tarris were disqualified from the December 11, 2026 Spruce House H lottery after SMRHA staff determined their household income exceeded the Tier 2 limit of $188,820 for a two-person household. The applicants — both self-employed, one in plumbing and heating, one in therapy — contend staff mishandled business expense deductions and retained earnings in the income calculation. Staff maintain the Guidelines were applied consistently across all nine applicants in the lottery pool, four of whom had self-employment income. The subcommittee reviews only whether staff erred; no new documentation may be introduced at this stage.",

  "ouraycity|2026-12-08|Ouray Planning Commission Regular Meeting":
    "The Ouray Planning Commission takes up a code amendment to Chapter 7, Section 7-4 of the Municipal Code — adding definitions for bed and breakfast and principal use, and revising the definitions of lodging business and use. Getting the definitions right matters: how a municipality draws the line between a B&B, a short-term rental, and a lodging business shapes what's allowed where, and those distinctions tend to follow a place for a long time. The commission also has a discussion item on adding conflict-of-interest disclosures as a standing agenda item.",

  "county|2027-01-06|Board of County Commissioners Meeting":
    "The January 6 agenda hasn't been posted yet.",

  "mv|2027-01-07|Design Review Board":
    "The January 7 Design Review Board agenda hasn't been posted yet.",

  "telluride|2026-12-14|Ecology Commission Work Session - Dec 14 2026":
    "The Ecology Commission meets in work session to develop its recommendations for the 2027 update to Telluride's Climate Action Plan. The original CAP was adopted in April 2022 — itself an update to plans from 2006 and 2014 — and set a goal of carbon neutrality by 2040 across six focus areas: municipal operations, buildings and energy, transportation and land use, materials and consumption, natural systems and water, and community resilience. The commission will work from a December 4 draft and review copy to shape what it wants to bring forward in the next iteration.",

  "county|2027-01-07|Lodging Tax Panel Meeting":
    "The agenda for this Lodging Tax Panel meeting hasn't been posted yet.",

  "telluride|2027-01-06|Commission for Community Assistance, Arts & Special Events - Jan 06 2027":
    "The January 6 Commission for Community Assistance, Arts & Special Events agenda hasn't been posted yet.",

  "telluride|2027-01-06|Telluride Housing Authority Subcommittee - Jan 06 2027":
    "The January 6 Telluride Housing Authority Subcommittee agenda hasn't been posted yet.",

  "telluride|2026-12-10|San Miguel Authority for Regional Transportation - Dec 10 2026":
    "The regional transit authority board takes up its full year-end slate: certifying the FY27 mill levy, adopting the FY27 budget and capital plan, and electing new board officers. The board also sets its 2027 meeting calendar. A discussion of projected gondola operations and maintenance costs after 2027 is on the agenda — that number will matter as the region continues to work through the financial commitments tied to the gondola tax. The meeting closes with an executive session on the Executive Director position.",

  "county|2026-12-14|San Miguel Basin Fair Board":
    "The San Miguel Basin Fair Board meets in Norwood to work through end-of-year business ahead of the 2027 fair season. On the financial side, the board reviews outstanding sponsorships and takes up the 2027 budget. Proposed rule changes — with a final draft due this month — are back for a decision, along with the ongoing meat processor question. New business includes band and entertainment ideas for next year's fair and a discussion about nonprofit status.",

  "ouray|2026-12-15|Board of County Commissioners":
    "A public hearing opens the substantive portion of the day — the BOCC takes up Resolution 2026-029 to amend land use and road fee schedules, a change that touches anyone who builds, subdivides or hauls in Ouray County. On the housing front, commissioners consider both a Department of Local Affairs planning grant agreement and a contract with Points Consulting LLC to produce a Housing Action Plan required under SB24-174, the state law pushing counties to get serious about housing supply. The mill levy certification sets the property tax rates that fund county services for the coming year. The board also acts on a countywide EMS intergovernmental agreement with Ridgway Fire Protection District, extends the emergency disaster declaration, and certifies a Proposition 130 funding resolution for the Sheriff's Office. Sitting as the Board of Health and Board of Human Services, commissioners work through public health partnership agreements and human services financial and administrative items. The afternoon closes with performance evaluations for the County Manager and County Attorney, plus a formal order on a personnel termination hearing involving Joseph Bunn following the December 8 hearing.",

  "ouray|2026-12-16|Board of County Commissioners Work Session":
    "A light work session at the 4-H Event Center in Ridgway. Brad Wallis from Top of the Pines delivers an annual report at 9:00 AM, followed by commissioner and administrative reports at 10:00 AM. No formal action is taken at work sessions — commissioners can give direction to staff and workshop items for future action, but votes wait for another day.",

  "school|2026-12-14|Telluride Board of Education Special Meeting":
    "The board meets in a brief special session to certify the district's mill levy for tax year 2026 — a state-required deadline action under C.R.S. 39-5-128(1) that must reach the county commissioners by December 15. The total levy comes in at 14.209 mills against a net assessed valuation of roughly $1.61 billion, generating an estimated $22.9 million for the district across San Miguel and Dolores counties. That's up from 12.456 mills the prior year, driven largely by a jump in voter-approved general fund mills from 2.450 to 4.148. The board will discuss the resolution, hear public comment and vote to approve it — all expected to wrap in about 15 minutes before a work session picks up at 3:45 PM."
};

/* ── Post-meeting "Rick" recaps ───────────────────────────────────────
   A plain-spoken ~100-word summary of what happened at a meeting, in the
   voice of "Rick" (a long-time local). Gov-Hub shows each recap as a
   "Past Meeting Summaries" card for 3 days after the meeting date, then it
   drops off automatically. Extracted from the meeting video transcript
   (see the vote-tracker pipeline). Append new recaps to the TOP.
   Schema: { sourceKey, sourceLabel, date (YYYY-MM-DD), title, recap,
             videoUrl }                                                    */
const MEETING_RECAPS = [
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-12-10",
    title: "Planning Commission — Dec 10, 2026",
    recap: "The commission voted to recommend that the Board of County Commissioners adopt an amendment to the San Miguel County Land Use Code's **affordable housing employee mitigation fee** structure. The change increases the exemption threshold from 2,000 to 2,500 square feet, holds the mitigation rate at 5% up to 3,000 square feet, then curves up to **80% at 5,000 square feet**, and runs linearly to 90% at 8,500 square feet — unchanged above that. The amendment would apply to projects submitted or made complete after January 1, 2027.\n\nThe commission debated the tradeoff extensively: the new structure reduces fee collections by roughly 45% across the 2,500–8,500 square foot range compared to current rates. Several members expressed discomfort with reducing an already underfunded program, while others supported the lower rates to ease the burden on locals building modest homes. Staff noted the per-square-foot gap fee will also increase from $1,112 to $1,641 effective May 1, 2027, under the existing annual adjustment process.\n\nStaff also announced a new county planning director, Jim Campbell, expected to start on-site in mid-January 2027.",
    votes: [{"item":"Recommend LUC amendment — affordable housing mitigation fee","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=ptWkbCL5-o4"
  },
  {
    sourceKey: "rico",
    sourceLabel: "Rico",
    date: "2026-12-10",
    title: "Rico Planning Commission — Dec 10, 2026",
    recap: "The commission held a working session focused entirely on goals and priorities for 2027. No applications were heard and no votes were taken on substantive matters.\n\nCommissioners discussed land use code enforcement — particularly along Main Street — as a near-term priority, with the idea of identifying low-hanging-fruit violations and building toward a code enforcement officer position. Bear-human conflict and curbside trash compliance were also raised, with staff noting a more detailed ordinance is headed toward adoption in early 2027.\n\nStaff updated the group on the town master plan, which is not dead but is awaiting budget clarity. The near-term path is to bring in a consultant for strategic planning — a visioning exercise meant to align the board, planning commission, and community before the broader master plan work resumes. A joint meeting with the board of trustees is planned for the first quarter.\n\nStaff also noted a **regional wastewater treatment plant** presentation is scheduled for the following week, with construction documents anticipated by summer.",
    votes: [],
    videoUrl: "https://www.youtube.com/watch?v=XEIlLPtAlkQ"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-12-10",
    title: "Town Council — Dec 10, 2026",
    recap: "Council passed the **2027 budget ordinance** (second reading) and the accompanying property-tax levy ordinance, closing out a six-month budget process. A consolidated deficit of roughly $1.5 million drew editorial comment from one councilmember, who noted the town gave **$900,000** in tax relief that accounts for a significant share of the gap. The budget includes **$50,000 in seed money** for a new chamber of commerce, contingent on equal contributions from the two other participating governments and the chamber attracting at least 10 member businesses in year one.\n\nCouncil also convened as the Mountain Village Metro District and approved three resolutions: adopting the 2027 Metro District budget, appropriating funds, and setting the mill levy for debt service.\n\nCouncil voted to approve a notice to proceed on the **Alexander Parcel Ilium Valley housing project**, authorizing Rural Homes LLC to advance into the entitlement phase under the existing pre-development agreement with the Mountain Village Housing Authority. The 49-unit for-sale deed-restricted development targets a 2027 groundbreaking. A check-in after the first entitlement phase (Part A) was included as a condition. A **$245,000** planning grant is in hand, with additional funds pending.\n\nA first-reading ordinance cleaning up penalty and interest language across municipal tax code chapters 3.12 and 3.14 passed and was set for a public hearing January 21, 2027. Council also adopted a resolution certifying compliance with state statute regarding the police officer training fund tied to Proposition 130, expected to bring roughly **$20,000–$25,000** in additional training support annually. A post office expansion lease at Lot 103R3 was pulled from the consent agenda, briefly discussed, and approved. The beaver management plan was continued without a vote, with staff directed to revise the document to give greater emphasis to prevention alongside coexistence strategies. Council scheduled a special meeting for December 17 to vote on formation of a regional wastewater authority.",
    votes: [{"item":"Consent agenda (Nov 19 minutes)","outcome":"Passed","tally":""}, {"item":"Post office expansion lease, Lot 103R3","outcome":"Passed","tally":""}, {"item":"Metro District: 2027 budget resolution","outcome":"Passed","tally":""}, {"item":"Metro District: 2027 appropriation resolution","outcome":"Passed","tally":""}, {"item":"Metro District: 2026 mill levy resolution","outcome":"Passed","tally":""}, {"item":"Reconvene as Town Council","outcome":"Passed","tally":""}, {"item":"2027 budget ordinance, second reading","outcome":"Passed","tally":""}, {"item":"2026 property tax levy ordinance, second reading","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/35df8b49-34a8-43fe-819f-8b5419b89372"
  },
  {
    sourceKey: "ridgway",
    sourceLabel: "Town of Ridgway",
    date: "2026-12-09",
    title: "Town Council — Dec 9, 2026",
    recap: "Council approved an amendment extending the town's waste collection agreement with Bruin Waste Management through 2031 and aligning it with Colorado's Extended Producer Responsibility (EPR) program. Under EPR, residential recycling will become free to Ridgeway customers starting with February utility bills, with the state's producer-funded nonprofit reimbursing the town for 100% of eligible recycling costs.\n\nCouncil approved a **resubdivision of Block 22** — restoring five original historic lots on Clinton Street from a single parcel — with tap fees deferred until building permits are pulled rather than at sale or recording. Discussion flagged the precedent this sets and signaled a broader policy review is coming.\n\nOrdinance 05-2026, reducing planning commission and board of adjustment term lengths from six years to three, passed on second reading. Council also adopted the **2027 fiscal year budget** along with associated appropriations and property tax levy resolutions, the 5- and 10-year capital improvement plans, and the 2027 strategic plan. A memorandum of understanding with Ouray County covering 2027 operational funding and new collaborative goals — including post-Gold Mountain fire recovery coordination — was approved, as was a license agreement with Wolf Land Company for ditch access.",
    votes: [{"item":"Resolution 26-11: Bruin WM agreement extension / EPR","outcome":"Passed","tally":""}, {"item":"Block 22 resubdivision final plat approval","outcome":"Passed","tally":""}, {"item":"Ordinance 05-2026: Planning commission term lengths","outcome":"Passed","tally":""}, {"item":"Resolution 26-12: Adopt 2027 fiscal year budget","outcome":"Passed","tally":""}, {"item":"Resolution 26-13: Appropriate sums to 2027 funds","outcome":"Passed","tally":""}, {"item":"Resolution 26-14: 2027 property tax levy","outcome":"Passed","tally":""}, {"item":"2027 5-year and 10-year capital improvement plans","outcome":"Passed","tally":""}, {"item":"2027 strategic plan adoption","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=DTVUOu3MrUk"
  },
  {
    sourceKey: "ouray",
    sourceLabel: "Ouray County",
    date: "2026-12-08",
    title: "Ouray County BOCC — Dec 8, 2026",
    recap: "The board approved several intergovernmental and contractual items unanimously: the 2027 Victim Assistance and Law Enforcement grant contract; a renewal of the shared-services IGA with San Miguel County covering the Veterans Services Officer, Noxious Weeds, and WIC programs; a 2027 renewal of the county engineer contract with KLJ at updated rates; and the 2027 public health medical officer contract at a reduced fee of **$10,000**. The board also renewed a cooperative road maintenance agreement with the Forest Service through December 2027, and approved a liquor license renewal for Lake Cabin LLC (Red Mountain Alpine Lodge).\n\nAt the 11:30 public hearing, the board adopted the **2027 Ouray County budget** through five resolutions, including a property tax levy, cost allocations, and appropriations. A notable correction clarified that the **$223,711 transfer from the retiring Pinon Paving Fund** goes directly to the newly created Sheriff's Office Fund (260), not the general fund — consistent with prior board direction. Resolution 2026-038 formally dissolved Lockhill Improvement District 5A. A public commenter questioned whether paving within the district was ever fully completed; staff and the county attorney maintained the project was properly closed out.\n\nAt the afternoon hearing, the board voted 3-0 to **uphold the termination for cause** of a county EMS paramedic. The board found that the employee's unauthorized reentry into a mandatory evacuation zone, failure to use available official channels, and non-compliance with paid administrative leave conditions substantiated the termination under county personnel policy. A written decision is to be issued within 10 days.",
    votes: [{"item":"2027 Victim Assistance & Law Enforcement grant contract","outcome":"Passed","tally":""}, {"item":"IGA renewal — shared positions with San Miguel County","outcome":"Passed","tally":""}, {"item":"2027 KLJ county engineer contract renewal","outcome":"Passed","tally":""}, {"item":"2027 public health medical officer contract","outcome":"Passed","tally":""}, {"item":"Forest Service cooperative road agreement through Dec 2027","outcome":"Passed","tally":""}, {"item":"Liquor license renewal — Lake Cabin LLC / Red Mountain Alpine Lodge","outcome":"Passed","tally":""}, {"item":"Resolution 2026-034 — cost allocations 2027","outcome":"Passed","tally":""}, {"item":"Resolution 2026-035 — 2027 budget adoption","outcome":"Passed","tally":""}],
    videoUrl: "https://vimeo.com/1254018630"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-12-04",
    title: "Town Council (Special) — Dec 4, 2026",
    recap: "Town Council met in a special session to hear an appeal of HARC's September 16, 2026 decision approving, with conditions, a final large-scale application for **new mixed-use construction at 208 South First Street** — a project combining a replica of a fire-damaged historic structure with a new addition on the now-vacant commercial lot.\n\nThe appellant, an owner in the adjacent Telluride Transfer Condominiums, argued that HARC acted arbitrarily by approving the project despite a preliminary-stage condition — reduce the overall proposed height — not being demonstrated at the final hearing, and by leaving the specifics of that height reduction to staff and the HARC chair rather than the full commission. The applicant's team countered that HARC's process was thorough, the project is fully land-use-code-compliant with no variances, and that delegating compliance review to the chair is standard practice explicitly allowed under the land use code.\n\nAfter extensive deliberation, council found insufficient grounds to conclude HARC acted arbitrarily and capriciously, abused its discretion, or otherwise failed under the appeal standard. Council voted unanimously to **affirm HARC's September 16, 2026 approval with conditions**.",
    votes: [{"item":"Affirm HARC approval — 208 S. First St. large-scale","outcome":"Passed","tally":"6-0"}],
    videoUrl: "https://www.youtube.com/watch?v=NA4ptxCWoJs"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-12-03",
    title: "Board of County Commissioners — Dec 3, 2026",
    recap: "Commissioners gave staff direction to include **$50,000 in seed funding for a Telluride-area Chamber of Commerce** in the 2027 budget, contingent on the towns of Telluride and Mountain Village making equal contributions and organizers securing 10 founding business memberships at $5,000 each. The item is to be structured as a contract for services — not a gift — to comply with state law. Commissioners noted the county's proportionally smaller budget and flagged that year-two and year-three contributions may be revisited.\n\nCommissioners also directed staff to include a wildfire mitigation budget of roughly **$261,000**, covering a shared part-time forester, three right-of-way clearing projects, wildfire modeling, and education outreach. Questions were raised about the value of individual home-hardening audits funded through the West Region Wildfire Council contract; staff will revisit contract terms.\n\nCommissioners agreed to fund the **Telluride Youth Hangout at $37,500** as requested, while directing staff to arrange a future meeting with hangout leadership to discuss long-term financial planning and whether future requests should come through the community grants process.",
    votes: [{"item":"Consent agenda (incl. MOU with City of Montrose, Prop 123)","outcome":"Passed","tally":"3-0"}],
    videoUrl: "https://www.youtube.com/watch?v=igmJ2hbQfH0"
  },
  {
    sourceKey: "ridgway",
    sourceLabel: "Town of Ridgway",
    date: "2026-11-30",
    title: "Ridgway Town Council — Nov 30, 2026",
    recap: "This special meeting was a budget work session carried over from the November 19th meeting. Council is not on track for a structurally balanced general fund budget — revenues are projected just over $3.2 million against expenditures just over $4.4 million — and staff acknowledged that balance is likely two or more years away.\n\nCouncil reached consensus to hold the **athletic park / bike park** construction documents funding at zero, deferring that spending given unresolved questions about how the town would ever finance a multi-million-dollar project. The summer concert series budget was set at **$110,000** (down from $145,000), with direction to aim for five shows but trim to four if needed. The compact track loader purchase was cut; window replacement was kept. The Main Street program budget was cut 25% to roughly **$12,500** for placemaking/creative activations, consistent with the across-the-board 25% reduction applied to community grants.\n\nStaff noted a possible **$2 million in congressionally directed spending** for the sewer plant remains in process but is not yet secured. Council discussed pursuing a regional recreation district with the county — potentially on the November 2027 ballot — as the longer-term answer to athletic park funding. A joint dinner with the city and county was tentatively set for January 28 or February 11.",
    votes: [],
    videoUrl: "https://www.youtube.com/watch?v=7I6JZZEG6vA"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-11-19",
    title: "Mountain Village Town Council — Nov 19, 2026",
    recap: "Council approved the **2027 budget** on first reading, 6-1, with a projected deficit offset by roughly $33 million in reserves. The companion ordinance levying 2026 property taxes passed 7-0. Both are set for a public hearing and second reading December 10. Discussion touched on a temporary mill levy rate reduction continuing into 2027, the unresolved **Big Billy's breezeway** cost-share with Telski (**$750,000** earmarked), and a proposed chamber of commerce funding mechanism that needs legal review before the second reading.\n\nThe 2027 fee schedule resolution passed unanimously, covering water/sewer rates (3% increase), Mountain Munchkins childcare rates, and community development fees. The 3rd quarter 2026 financial statements were accepted; the general fund showed a $1.5 million surplus year-to-date.\n\nCouncil approved a minor subdivision replat for Lot 640A/OSP 35A (Mountain View Apartments expansion), 5-2, with added conditions requiring the adjacent open space be maintained consistent with the comp plan, the welcome sign be relocated, and the contested eastern footpath be replaced with stairs. Council also approved a resolution establishing the alternative review process for the **Pond Plaza Improvements Project**, setting a task force and DRB review timeline through a target May 2027 development order.\n\nPaul Zoitis was appointed to the Public Art Commission as the Mountain Village business community representative for a four-year term. Council received a work session update on the draft **regional wastewater treatment plant** sewer authority creation agreement with Telluride — a 50/50 intergovernmental authority with a five-member board — expected for formal adoption in December. Rural Homes presented a feasibility update on 49 deed-restricted for-sale homes on the Alexander Parcel in Ilium, with a notice to proceed toward entitlements anticipated at the December 10 meeting.",
    votes: [{"item":"2027 budget ordinance — first reading","outcome":"Passed","tally":"6-1"}, {"item":"2026 property tax levy ordinance — first reading","outcome":"Passed","tally":"7-0"}, {"item":"2027 fee schedules resolution","outcome":"Passed","tally":""}, {"item":"3rd quarter 2026 financial statements","outcome":"Passed","tally":""}, {"item":"Paul Zoitis appointed to Public Art Commission","outcome":"Passed","tally":""}, {"item":"Pond Plaza Improvements review procedure resolution","outcome":"Passed","tally":""}, {"item":"Minor subdivision — Lot 640A/OSP 35A (Mountain View Apts)","outcome":"Passed","tally":"5-2"}, {"item":"Continue agenda items 14 and 15","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/ccbb2627-96d6-4df4-9461-f04a177129b8"
  },
  {
    sourceKey: "rico",
    sourceLabel: "Rico",
    date: "2026-11-19",
    title: "Rico Board of Trustees — Nov 19, 2026",
    recap: "The board passed the second reading of the **2027 town budget**, with a note that equipment purchase figures may be adjusted before final signature depending on whether the town buys two pieces of street equipment outright rather than through a lease.\n\nOn equipment, trustees approved an outright purchase of a John Deere 325P skid steer and separately converted a proposed lease on a John Deere 344P loader to an outright purchase, authorizing staff to execute both agreements and negotiate the best price.\n\nThe board approved a liquor license for the Rico Trails Alliance special event on January 8, 2027, and approved a historic commercial building permit for the Rico Theater Cafe.\n\nTrustees approved an **intergovernmental agreement with the Town of Ignacio** for Proposition 123 affordable housing credits, subject to minor cleanup edits agreeable to Ignacio. After an extended discussion on a transfer station feasibility study brought by the Rico Land Collaborative, the board reached general consensus that a centralized collection facility is not the right fit at this time, directing staff to bring an updated bear/trash ordinance to December's meeting for a first reading instead.\n\nWater rates for 2027 will increase by **$2/month for residential** accounts and **$4/month for commercial** accounts, with tap fees unchanged; a resolution comes next month. Year-end staff bonuses totaling **$7,300** were approved.",
    votes: [{"item":"2027 town budget — second reading","outcome":"Passed","tally":""}, {"item":"Purchase agreement — John Deere 325P skid steer","outcome":"Passed","tally":""}, {"item":"Outright purchase — John Deere 344P loader","outcome":"Passed","tally":""}, {"item":"Rico Trails Alliance liquor license — Jan 8, 2027","outcome":"Passed","tally":""}, {"item":"Historic commercial building permit — Rico Theater Cafe","outcome":"Passed","tally":""}, {"item":"IGA with Town of Ignacio — Prop 123 housing credits","outcome":"Passed","tally":""}, {"item":"Year-end staff bonuses — $7,300 total","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=XNlShke6Xss"
  },
  {
    sourceKey: "ridgway",
    sourceLabel: "Town of Ridgway",
    date: "2026-11-19",
    title: "Town Council — Nov 19, 2026",
    recap: "The meeting opened with an extended budget work session focused on the 2027 general fund, which projects revenues of roughly $3.2 million against expenditures of $4.8 million — a **$1.6 million shortfall** to be drawn from reserves. Council worked through a list of potential cuts, reaching tentative agreement to eliminate several line items including the Decker Room coordinator position, short-term rental compliance platform, bike park planning documents, and the Ridgeway Area Home Trust grant contribution. Community grants will be trimmed by 25%. The summer concert series budget was reduced to roughly $120,000. Staff's cost-of-living compensation adjustment was cut while merit steps were retained. A follow-up budget work session was scheduled for November 30th; final adoption remains targeted for December 9th or a special meeting before December 15th.\n\nAfter presentations from Destination by Design and the Chamber of Commerce, council opted to hold the tourism promotion budget at $105,000, concluding that cutting the contracted marketing program mid-implementation would waste prior investment.\n\nCouncil approved a lodging liquor license for Chiquita Lodge Resort and Spa (changing from a hotel-restaurant license), approved a third amendment to the Lena Commons LLC development agreement adjusting the construction phasing schedule, ratified the 2026 Water Supply Element as an amendment to the town master plan, and passed the first reading of an ordinance reducing Planning Commission term lengths from six years to three years.\n\nCouncil also voted to terminate the HARTransit grant management agreement, ending the transit service when grant funding expires December 31. Items 21–24 related to the Circular Action Alliance recycling initiative were pulled from the agenda and deferred to December 9th. A congressional appropriations bill was noted to include a **$2 million** directed-spending request for the wastewater treatment plant renovation, though further steps remain.",
    votes: [{"item":"Consent calendar approval","outcome":"Passed","tally":""}, {"item":"Lodging liquor license — Chiquita Lodge","outcome":"Passed","tally":""}, {"item":"3rd amendment — Lena Commons dev agreement","outcome":"Passed","tally":""}, {"item":"2026 Water Supply Element master plan amendment","outcome":"Passed","tally":""}, {"item":"1st reading — Ord 05-2026 planning commission terms","outcome":"Passed","tally":""}, {"item":"Terminate HARTransit grant agreement","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=HBNV6Mslf-I"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-11-19",
    title: "Planning & Zoning — Nov 19, 2026",
    recap: "The commission reelected Angela Dye as chair and Kathy Green as vice chair, both unanimously. Members discussed whether to create a second vice chair position to assist with plat signing when others are unavailable; staff noted a land use code amendment would be required and the topic was deferred to a future agenda.\n\nA work session featured a presentation from Firebird Technologies on wildfire modeling tools that simulate fire behavior across millions of ignitions to identify high-transmission corridors, structure exposure, and evacuation route risk. The demonstration used Mountain Village as the study area. No action was taken; commissioners and staff discussed whether a county- or fire-district-scale partnership would be the appropriate procurement vehicle.\n\nThe commission held a work session on proposed amendments to **land use code sections 3-502 and 3-505** covering landscaping requirements and tree removal. Key discussion points included aligning mitigation fees for trees removed during development with those removed outside a project, clarifying the definition of a hazard tree using ISA standards, addressing Colorado Wildfire Resiliency Code trees that lack a permit trigger, and exploring stewardship incentives. Staff will return in December with a redlined draft.",
    votes: [{"item":"Election of chair — Angela Dye","outcome":"Passed","tally":""}, {"item":"Election of vice chair — Kathy Green","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=ht2GEQ4zAbM"
  },
  {
    sourceKey: "ouray",
    sourceLabel: "Ouray County",
    date: "2026-11-18",
    title: "Ouray County BOCC Work Session — Nov 18, 2026",
    recap: "Commissioners reviewed an EMS quarterly update with EMS Director Nate, covering 453 patients year-to-date across five service zones. The board requested future reports include ALS vs. BLS breakdowns, volunteer counts, dispatch times, shoot times, and time-on-scene figures — all broken out by zone. Discussion surfaced ongoing concerns about dispatch prioritization of EMS calls over law enforcement calls.\n\nThe board and Ridgeway Fire discussed the pending **IGA for the EMS functional merger**, targeting a December 8 signing. Sticking points included contract language on ambulance placement in Ouray and specific ownership tax wording. Staff also flagged that Cornerstone development is out of compliance with its development agreement requiring self-provided fire and EMS response; the county attorney confirmed a notice of violation was sent earlier this year.\n\nWork sessions on the City of Ouray and Town of Ridgway MOUs produced a range of agreed edits: striking the Ouray commuter route line from both MOUs, adding Crystal Reservoir acquisition support, updating fire/EMS consolidation language, and adding climate action plan execution language. Mining revenue optimization language was struck from both documents.\n\nStaff reported a potential setback with a **$24,000 DOLA housing action plan grant**, with DOLA raising verbal concerns about the county's master plan water supply planning compliance. No written notice has been received; commissioners pushed back and directed staff to pursue the matter directly with DOLA.",
    votes: [],
    videoUrl: "https://vimeo.com/1252532061"
  },
  {
    sourceKey: "ridgway",
    sourceLabel: "Town of Ridgway",
    date: "2026-11-18",
    title: "Planning Commission — Nov 18, 2026",
    recap: "The commission recommended approval of a **resubdivision of lots 16–20, block 22** (North Laura and Clinton streets) from one parcel back into five historic 25-foot lots, with conditions including payment of excise tax before recording and minor staff red-line corrections. A tap-fee deferral until sale or development of each lot was included. The vote was unanimous. Discussion followed about how the town came to treat historic platted lots as single parcels by default through the county assessor, and commissioners noted more similar situations likely exist.\n\nOn a conditional use permit amendment for outdoor storage at 542 North Kora (light industrial), a motion to approve with staff conditions failed on a 3–3 tie. A revised motion passed unanimously requiring the screening fence be completed by December 31, 2026, with no administrative extension.\n\nThe commission unanimously recommended approval of a **text amendment reducing planning commission terms from six years to three years**, and separately adopted conforming bylaw amendments. Both items advance to town council for ordinance action.\n\nIn open discussion, commissioners expressed interest in exploring a code amendment that would allow workforce housing above light industrial uses — prompted by public comment — and agreed to bring the concept forward through staff and council.",
    votes: [{"item":"Resubdivision lots 16–20, block 22 (recommendation)","outcome":"Passed","tally":""}, {"item":"CUP amendment 542 N Kora — staff conditions as written","outcome":"Failed","tally":"3-3"}, {"item":"CUP amendment 542 N Kora — fence by Dec 31, 2026","outcome":"Passed","tally":""}, {"item":"Text amendment — PC terms 6 yrs to 3 yrs (recommendation)","outcome":"Passed","tally":""}, {"item":"Planning commission bylaw amendments","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=8elbrg_Iphw"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-11-18",
    title: "Board of County Commissioners — Nov 18, 2026",
    recap: "The board approved a revised employee tuition reimbursement policy, changing the eligibility waiting period from one year to six months and directing staff to align all related documents for consistency.\n\nThe board approved a mutual aid agreement with several southern Colorado counties and two tribal nations, committing up to 48 hours of assistance per activation on a voluntary basis — an expansion beyond the existing one-period state requirement.\n\nThe board held a deep-dive public hearing on the draft 2027 budget. Projected all-funds revenue is roughly $40.2 million against $40.7 million in expenditures, drawing down reserves by approximately **$476,000**. Key budget items discussed included a 4% employee wage adjustment, a 17% health insurance renewal partially passed to employees, **$426,763** to pay off new road-and-bridge tractor-trailers, **$65,000** for wildfire mitigation projects, a **$30,000** investment-grade energy audit of county facilities, and a **$50,000** placeholder for seed funding for a proposed regional chamber of commerce. Final budget adoption is scheduled for December 9.\n\nThe board approved land use code amendments adding standards for major and minor subdivisions and a new condominium/townhouse plat exemption process. The board approved a six-month SIA extension for Lasal Vista subdivision, authorized the chair's signature on a peace officer training fund compliance resolution, and allocated **$100,000** toward the 2027 Telluride Foundation down payment assistance program. The board also appointed a new fair board member.",
    votes: [{"item":"Consent agenda","outcome":"Passed","tally":""}, {"item":"Tuition reimbursement policy revisions","outcome":"Passed","tally":""}, {"item":"Southern counties/tribes mutual aid agreement","outcome":"Passed","tally":""}, {"item":"Resolution 2027-38: 2027 BOCC meeting schedule","outcome":"Passed","tally":""}, {"item":"Land use code amendments — subdivisions/condo plats","outcome":"Passed","tally":""}, {"item":"Lasal Vista SIA extension to Feb 1, 2027","outcome":"Passed","tally":""}, {"item":"Resolution 2026-47: peace officer training fund","outcome":"Passed","tally":""}, {"item":"$100,000 for 2027 down payment assistance program","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=63NGMBu4oIM"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-11-18",
    title: "HARC — Nov 18, 2026",
    recap: "HARC elected a new chair and vice chair: Mark Shamba was voted chair and Stacy Lake (absent) was voted vice chair, both unanimously.\n\nThe commission continued the **Shandoka Lot redevelopment** at 860 Black Bear Road — a town-owned mixed-use project combining a parking structure, affordable housing, transit infrastructure, and neighborhood commercial — to its January 20, 2027 meeting. For Buildings 1 & 2, commissioners added conditions requiring Building 1's east-west length be reduced to a maximum of 200 ft with at least 30 ft of additional setback off Mahoney Drive, a cut to the east end to give the appearance of two separate buildings, Building 2's river-trail facades reduced to two stories per design guideline RC 11-A-1, more green space on the rooftop in place of solar panels, and substantially reduced board-form concrete. For Buildings 3 & 4, approval was made contingent on approval of Buildings 1 & 2. Both votes passed 4-1, with commissioner Matt Lee dissenting.\n\nThe small-scale addition at 421 East Columbia was continued to February 17, 2027. Conditions require changing the addition's roof from shed to gable matching the historic pitch, eliminating or fully screening the spiral stair from public view, and protecting a neighboring tree's critical root zone.\n\nThe new Marshal's Department facility proposed at 113 West Columbia — demolition of Rebecca Hall and construction of a new municipal building adjacent to the landmark Miners Union building — was continued to January 20, 2027. Key added conditions: set back the east module at least an additional 5 ft, reduce the height of the main gable, replace the flat ancillary roof with a minimum code-compliant pitched roof, change the primary facade material away from all-brick to a wood-predominant mix, reduce west-elevation windows, shorten the two alley dormers by one window each, and delete the two northernmost first-floor windows on the east elevation.\n\nTwo items at 238 North Pine (Lots 18A and 18B) and one item at 335 West Colorado were continued without discussion — 335 West Colorado to the December 16, 2026 meeting, including its required story-pole site walk.",
    votes: [{"item":"HARC Chair — Mark Shamba","outcome":"Passed","tally":""}, {"item":"HARC Vice Chair — Stacy Lake","outcome":"Passed","tally":""}, {"item":"Shandoka Lot Bldgs 1 & 2 — continue to Jan 20, 2027","outcome":"Continued","tally":"4-1"}, {"item":"Shandoka Lot Bldgs 3 & 4 — continue to Jan 20, 2027","outcome":"Continued","tally":"4-1"}, {"item":"421 East Columbia addition — continue to Feb 17, 2027","outcome":"Continued","tally":""}, {"item":"113 West Columbia Marshal's facility — continue Jan 20","outcome":"Continued","tally":""}, {"item":"238 North Pine Lot 18A — continue to Apr 21, 2027","outcome":"Continued","tally":""}, {"item":"238 North Pine Lot 18B — continue to Apr 21, 2027","outcome":"Continued","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=rK0565zpmlE"
  },
  {
    sourceKey: "ouray",
    sourceLabel: "Ouray County",
    date: "2026-11-17",
    title: "Ouray County BOCC — Nov 17, 2026",
    recap: "The board approved chair signature on **Corbett Creek crossing change order number four**, completing the final change order on that project. Commissioners requested a future work session for an engineering debrief on the crossing's as-built condition, maintenance plan, and gravel-removal needs.\n\nThe board directed staff to move forward with the Tyler ERP ACH vendor add-on at roughly **$5,374 per year** plus a $250 setup fee, replacing paper warrants. The more expensive third-party option, PaymentWorks at roughly $24,500 annually, was set aside as not cost-justified for a county of this size.\n\nResolution 2026-031, repealing the earlier austerity measures resolution, passed unanimously. Resolution 2026-032, adopting an AI governance policy, also passed unanimously and takes effect January 4.\n\nThe board approved submitting a Colorado Parks and Wildlife OHV grant application for the **Alpine Ranger Program** for 2028, with minor corrections authorized before submission. The Human Services board approved July–August financials, an MOU with the Seventh Judicial CASA program, and an IGA with Montrose County for child support services.\n\nOn the **2027 budget**, the board resolved a roughly **$43,000** sheriff personnel shortfall — a 5% complexity-pay bump for existing deputies — by directing a transfer from the model traffic code fund rather than the general fund. Staff was directed to apply a 15% reduction to the district attorney contribution, saving about $34,000. The board also directed that 10% of lodging tax collections (roughly $23,200) be allocated to marketing-eligible purposes including search and rescue, a community calendar, and PIO communications. The 2026 budget amendment, Resolution 2026-033, passed unanimously with a corrected appropriation figure.",
    votes: [{"item":"Consent agenda approval","outcome":"Passed","tally":""}, {"item":"Corbett Creek change order #4 — chair signature","outcome":"Passed","tally":""}, {"item":"Res. 2026-031: repeal austerity resolution","outcome":"Passed","tally":""}, {"item":"Res. 2026-032: adopt AI governance policy","outcome":"Passed","tally":""}, {"item":"CPW OHV grant application — Alpine Ranger 2028","outcome":"Passed","tally":""}, {"item":"Human Services July–August financials","outcome":"Passed","tally":""}, {"item":"MOU — Seventh Judicial CASA program","outcome":"Passed","tally":""}, {"item":"IGA — Montrose County child support services","outcome":"Passed","tally":""}],
    videoUrl: "https://vimeo.com/1252529814"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-11-17",
    title: "Town Council — Nov 17, 2026",
    recap: "Council held a work session on the proposed formation of a **regional wastewater treatment plant** sewer authority with the Town of Mountain Village. The joint authority would be a separate political subdivision with five directors (two from each town plus one at-large), 50/50 ownership and capacity split, and a supermajority threshold for debt above **$10 million**. Staff is targeting a resolution vote at the December 15 meeting; Mountain Village holds its own work session November 19.\n\nCouncil unanimously passed the **2027 budget** (covering more than 20 funds) and an accompanying fee resolution. Notable adjustments: water rates up 12%, wastewater rates up 18%, tap fees up 15–21%, with council directing removal of a per-square-foot discount on tap fees for homes above 3,500 sq ft and a correction to building-permit fees for valuations over $1 million.\n\nCouncil also passed on second reading an ordinance updating the **Telluride Energy Mitigation Program (TEMP)** and an ordinance suspending the 5% open-space-fund dedication from RET revenues for the 2027 budget year. The TEMP offset calculator was adopted by separate resolution (6-0, one absent).\n\nOther votes: Todd Brown reappointed to Planning & Zoning Commission; Jessica Galbo (regular seat) and Natalie Woring (alternate) appointed to the Public Art Commission; the town authorized purchase of deed-restricted Wilin Court Unit M for re-tiering and lottery resale; and the Telluride Jazz Festival was granted a code exemption to add Sunday to its 2027 three-day run.",
    votes: [{"item":"TEMP ordinance amendment — 2nd reading","outcome":"Passed","tally":"7-0"}, {"item":"Open space fund 5% suspension ordinance — 2nd reading","outcome":"Passed","tally":"7-0"}, {"item":"2027 budget resolution adoption","outcome":"Passed","tally":"7-0"}, {"item":"2027 fees and charges resolution","outcome":"Passed","tally":"7-0"}, {"item":"TEMP energy offset calculator resolution","outcome":"Passed","tally":"6-0"}, {"item":"Todd Brown reappointed to P&Z Commission","outcome":"Passed","tally":"7-0"}, {"item":"Jessica Galbo & Natalie Woring — Public Art Commission","outcome":"Passed","tally":"7-0"}, {"item":"2027 Ecology Commission work plan","outcome":"Passed","tally":"7-0"}],
    videoUrl: "https://www.youtube.com/watch?v=R73vZJH5QXM"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2026-11-16",
    title: "Gondola Advisory Committee — Nov 16, 2026",
    recap: "The committee received a report from staff and board members who toured gondola systems in Utah, including Doppelmayr's new Salt Lake City manufacturing facility, the East Village gondola at Deer Valley, and the new Leitner-Poma installation at Park City's Canyons. Key takeaways centered on cabin storage and maintenance infrastructure, phased construction timelines, and the feasibility of onsite assembly as a potential path toward Buy America, Build America compliance.\n\nOn the **gondola project** itself, staff reported the structural assessment remains on track for December delivery, with findings to be presented to the SMART board in January or February. A Buy America memo is being finalized for submission to FTA legal counsel before Thanksgiving, requesting the gondola be evaluated as rolling stock. A lobbying RFQ closes November 24th, and the IGA supplement with TMVA remains in progress.\n\nThe committee also reviewed SMART's participation in the FTA Capital Investment Grants Program comment period, which closed the same day. The SMART board-approved letter focused on project justification criteria, capacity warrants, and local financial commitment standards.\n\nThe committee agreed to keep monthly meetings on the calendar but gave co-chairs discretion to cancel when the agenda is light, with that call to be made at the co-chair meeting two weeks prior. The December meeting was tentatively moved from December 21st to December 14th.",
    votes: [],
    videoUrl: "https://www.youtube.com/watch?v=RvyVNWFc3os"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-11-12",
    title: "San Miguel County Planning Commission — Nov 12, 2026",
    recap: "The commission held a joint work session with the Board of County Commissioners on proposed amendments to the **employee housing impact mitigation fee** (Land Use Code section 5-130). Staff presented three options adjusting the exemption threshold and graduated mitigation rates. After extended discussion, commissioners gave staff direction to model a fourth option: no fee below 2,500 sq ft, a low rate (around 5%) from 2,501 to 3,000 sq ft, scaling to roughly 80% at 5,500 sq ft (tied to a one-employee generation threshold), and 90% at 8,500 sq ft (two-employee threshold). No vote was taken; a formal recommendation is expected at the December meeting.\n\nThe commission voted to recommend that the Board of County Commissioners approve a rezoning of a 2.397-acre portion of the Placerville park parcel — surrounding the Telluride Fire Protection District Station No. 3 — from Forestry A and Open to Public. The change corrects a longstanding nonconformity; a fire-department training tower (funded by a **$575,000** FEMA grant) and station expansion are anticipated to follow as separate one-step applications. The vote was 5-0 with one abstention (alternate).",
    votes: [{"item":"Rezoning ~2.4 acres Placerville park to Public","outcome":"Passed","tally":"5-0"}],
    videoUrl: "https://www.youtube.com/watch?v=l0PnZyGgFEI"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2026-11-12",
    title: "SMART Board of Directors — Nov 12, 2026",
    recap: "The SMART Board of Directors held its November 2026 regular meeting and took action on three resolutions. The board approved its agenda and prior meeting minutes, then adopted a resolution authorizing submission of SMART's formal comment letter to the Federal Transit Administration regarding proposed changes to the **Capital Investment Grants Program**. Staff noted that the proposed changes appear generally favorable to the **gondola replacement project** and that the Telluride gondola would be the first gondola project to pursue the program; the comment deadline was November 16. The board also approved converting the Executive Director's employment to a month-to-month arrangement at **$170,000** annually while the organization completes its executive search, with in-person candidate interviews in Telluride anticipated for early December.\n\nOn the gondola project, staff reported that all parties except TMVOA had signed the supplemental IGA for 2027 project development work, that cabin and tower condition assessments were progressing, and that an RFQ for federal lobbying services had been released with proposals due November 24. The board received Q3 ridership and operations updates showing growth tied to service expansions, discussed bus stop improvement priorities along Highway 145 — including the Bivy stop — and noted that roughly **$200,000** per year is set aside for bus stop improvements. The FY 2027 budget and mill levy certification are expected at the December 10 meeting.",
    votes: [{"item":"Resolution 2026-24 — Resolution of Support for Comments on the Capital Investment Grant Program proposed changes","outcome":"Passed","tally":""}, {"item":"Resolution 2026-25 — Amendment to the SMART Executive Director Employment Agreement","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Packet_December-10-2026.pdf#minutes-2026-11-12",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Packet_December-10-2026.pdf"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-11-09",
    title: "Intergovernmental Meeting — Nov 9, 2026",
    recap: "The meeting was a regional work session — no votes were taken. Updates came from across the county.\n\nSan Miguel County reported completing its multi-year natural resources regulations, adopting rules covering solar, mining, oil and gas, forestry, and deep geothermal, now to be integrated into the land use code. A joint work session with the county planning commission on employee impact mitigation fees was set for that Thursday. The county also remains in an MOU with CDOT on a workforce housing site at Deep Creek.\n\nThe **regional wastewater treatment plant** was a recurring thread. Telluride is heading to council November 17 for a first work session on the sewer authority; Mountain Village follows November 19. The county holds an observer seat and noted the authority should launch by January 1.\n\nA substantial portion of the meeting focused on **Proposition 123 housing compliance**. Across the Telluride Foundation service area, most jurisdictions are reaching phase-one compliance through waivers, naturally occurring affordable housing units, and intergovernmental unit-sharing agreements. The region received roughly $4.2 million of the statewide $618 million awarded in phase one — none of it for new construction locally. All ten jurisdictions have opted into phase two (2027–2029). The county is exploring a rural resort AMI petition that could raise the qualifying income ceiling to 160% AMI. The Telluride Foundation's down payment assistance program has made 22 loans totaling **$727,000** over its two-year pilot; a funding ask to jurisdictions for 2027 is forthcoming.",
    votes: [],
    videoUrl: "https://www.youtube.com/watch?v=fBFx18qXMc0"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-11-05",
    title: "Design Review Board — Nov 5, 2026",
    recap: "The board denied a general easement encroachment request at 112 Stevens Drive for a backup generator, finding that alternative locations exist and that the proposed fence enclosure did not adequately satisfy the code requirement for an improved garage or storage enclosure to mitigate noise and visual impacts.\n\nA work session on deck repairs and possible expansion at the Pine Meadows condominiums (120 Fisher Drive) produced non-binding feedback. Most board members indicated they would not support expanding existing deck encroachments further into the general easement, though several were open to like-for-like replacement. The HOA was encouraged to bring a single comprehensive application covering all decks with uniform design and materials.\n\nThe board continued both the height variance recommendation and the initial architecture and site review for a proposed single-family home on Lot 98, Mountain Village Boulevard, to January 7, 2027. Members expressed general openness to some variance given the lot's topography and proximity to the Four Seasons, but found the requested **21-foot 6-inch variance** excessive. For vested property rights on the same lot, the board recommended to town council a three-year period rather than the requested five years, with one dissent.",
    votes: [{"item":"GE encroachment denial — 112 Stevens Dr generator","outcome":"Failed","tally":""}, {"item":"Height variance continuance — Lot 98 to Jan 7, 2027","outcome":"Continued","tally":""}, {"item":"Initial arch. review continuance — Lot 98 to Jan 7, 2027","outcome":"Continued","tally":""}, {"item":"3-year vested property rights — Lot 98","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/3172e27a-47be-46d5-a99a-b98d1befea43"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-11-04",
    title: "Board of County Commissioners — Nov 4, 2026",
    recap: "The board approved the **2027 BOCC meeting schedule** (resolution 2027-38), adding a Telluride evening listening session on June 30 and an \"if needed\" designation for the Thanksgiving-week meeting.\n\nThe board approved a **10% increase to the 2027 vegetation control and management fee schedule** (resolution 2026-44), keeping fees below full cost recovery to encourage participation in the shared program with Ouray County.\n\nA **$32,898 contract with RMMI Digital Document Solutions** was approved to scan and digitize the planning department's paper files, piggybacking on a Jefferson County procurement.\n\nThe board awarded **$5,000 to the Norwood Community Garden** from the general fund (not parks and open space), with an expectation that the garden seek additional partners for its remaining $3,000 water-storage need. The board provisionally approved signing onto a CC4CA letter opposing legal immunity for oil companies (HR8330), pending confirmation from outside counsel. Resolution 2026-45, establishing revised housing authority administrative fees — including lowering the exception fee to $220 — passed unanimously.",
    votes: [{"item":"Resolution 2027-38: 2027 BOCC meeting schedule","outcome":"Passed","tally":"2-0"}, {"item":"Resolution 2026-44: 2027 vegetation fee schedule","outcome":"Passed","tally":"2-0"}, {"item":"RMMI document scanning contract (~$32,898)","outcome":"Passed","tally":"2-0"}, {"item":"$5,000 grant to Norwood Community Garden","outcome":"Passed","tally":"2-0"}, {"item":"CC4CA letter opposing HR8330 (provisional)","outcome":"Passed","tally":"2-0"}, {"item":"Resolution 2026-45: housing authority admin fees","outcome":"Passed","tally":"2-0"}, {"item":"Endorse CAST 2027 legislative priorities","outcome":"Passed","tally":"2-0"}],
    videoUrl: "https://www.youtube.com/watch?v=VlbkJ7oIQG4"
  },
  {
    sourceKey: "ridgway",
    sourceLabel: "Town of Ridgway",
    date: "2026-10-31",
    title: "Ridgway Town Council — Oct 31, 2026",
    recap: "This was an all-day budget retreat focused on the draft 2027 fiscal year budget. Council agreed to hold the line on staff pay — a 5.6% step adjustment — and set the Home Trust of Ouray County contribution at **$35,000**. The Eco Action Partners contribution of **$9,750** was approved. A proposed **$75,000 website redesign** was removed from the budget.\n\nCouncil directed staff to add $45,000 for Green Street Park design documents and $50,000 to an athletic park reserve fund, while keeping $50,000 already budgeted for bike park design. A recurring concern throughout: the town has been drawing on reserves to cover operating gaps, and members debated whether cuts, revenue increases — sales tax, mill levy — or both would be needed to correct the trend.\n\nOn the wastewater treatment plant, engineer Joanne Greaves presented siting and treatment options. The consensus was to pursue a mechanical treatment plant at the existing site rather than relocating, given relocation costs estimated at roughly $4 million in infrastructure alone before any treatment construction. Rate increases to cover a project in the $6–10 million range were discussed as unavoidable.\n\nThe commuter transit pilot (Rway route) will end when its MMO grant expires at year's end; neither the city nor the county will fund continuation. Staff will bring a contract termination notice to the November 19 meeting. Two resignations in the marshal's office were noted.",
    votes: [],
    videoUrl: "https://www.youtube.com/watch?v=c5pFM1_YPew"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-10-28",
    title: "Board of County Commissioners — Oct 28, 2026",
    recap: "In a work session held in Placerville, commissioners met with CDOT representatives to discuss how to deploy **$250,000 in earmarked multimodal funding** for Saw Pit and Placerville. Ideas floated included lane restriping to narrow through-lanes, improved transit stops in partnership with SMART, tree trimming for sign visibility, and a possible pedestrian crosswalk near the Lemon Hot Springs bridge. CDOT will price out options and return early next year for a follow-up community meeting. Separately, CDOT confirmed a long-range statewide plan already includes multimodal improvements on Highway 145 from Placerville to Telluride, though funding for that project has slipped.\n\nSMART director David Averill — announced as departing his position — noted the system went fare-free in 2025 and added a midday weekend trip on the Norwood route. Schedule restructuring for winter service is under review. A bus stop improvement inventory has been completed district-wide, and SMART expressed willingness to partner with CDOT on stop upgrades in Saw Pit and Placerville.\n\nThe county attorney outlined limited options for regulating engine brakes, citing enforcement challenges and CDOT signage restrictions. A fire station expansion update noted the project is in rezoning and permitting, with a planning commission hearing scheduled for November 12 and a possible Board of County Commissioners hearing in December. The training tower grant has a hard deadline. Staff also reported that a planned fiber buildout down valley by Clear Networks collapsed when pole infrastructure proved inadequate; a meeting with SAMA is set for December 9 to address pole replacement and fire mitigation on power line corridors.",
    votes: [],
    videoUrl: "https://www.youtube.com/watch?v=jmvK_Q2q9PU"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-10-27",
    title: "Town Council — Oct 27, 2026",
    recap: "Council took up a work session on a proposed two-night EDM concert in Town Park on August 27–28, 2027, presented by Planet Bluegrass with AEG as a partner. The request included up to 9,000 attendees per day, a curfew extension to 11 p.m., and recurring-event status. The proposed dates directly conflict with the Telluride Mountain Run, which holds an existing approval for Town Park that same weekend. After extensive public comment and council discussion, the informal direction ran roughly 4–2 against advancing the current proposal to Parks & Recreation Commission and CASE. Supporters of the concert were asked to explore alternate dates or reach a voluntary coordination agreement with the Mountain Run before reapplying.\n\nCouncil unanimously approved a **fourth supplement to the gondola IGA**, committing approximately **$1.6 million** as the town's 25% share of the **gondola project development** planning budget for 2027.\n\nFirst reading of an ordinance updating the **Telluride Energy Mitigation Program (TEMP)** — expanding covered outdoor energy features and adding a 125 million BTU/year cap on residential properties — passed unanimously and was set for second reading November 17.\n\nFirst reading of an ordinance suspending for 2027 the 5% real estate transfer tax dedication to the open space fund, redirecting those dollars to the capital reserve fund, also passed unanimously. Edith Willie was unanimously reappointed to a two-year regular seat on the Open Space Commission.",
    votes: [{"item":"Gondola IGA 4th supplement — 2027 cost share","outcome":"Passed","tally":"7-0"}, {"item":"TEMP ordinance — 1st reading","outcome":"Passed","tally":"7-0"}, {"item":"RETT open space fund suspension — 1st reading","outcome":"Passed","tally":"7-0"}, {"item":"Edith Willie — Open Space Commission appt.","outcome":"Passed","tally":"7-0"}, {"item":"Consent calendar (minutes, resolutions)","outcome":"Passed","tally":"7-0"}, {"item":"Consent 7A-7B (minutes, subdivision resolution)","outcome":"Passed","tally":"4-0"}, {"item":"HARC appeal continuance to Jan 12, 2027","outcome":"Continued","tally":"7-0"}],
    videoUrl: "https://www.youtube.com/watch?v=ZG8-zoCHSGg"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2026-10-26",
    title: "SMART Gondola Advisory Committee — Oct 26, 2026",
    recap: "The committee met without a quorum initially; no prior meeting summary was approved. The bulk of the meeting was a technical briefing on the FTA's proposed updates to the **Capital Investment Grant program**, open for public comment through November 16th. Key proposed changes include requiring 50% of non-CIG funds committed before entering engineering (up from 30%), shifting cost-effectiveness to 25% of project justification weighting, rounding ratings down rather than rounding to nearest whole, and introducing a formula-driven federal share starting at 40%.\n\nStaff identified the expanded use of project justification warrants as a potential benefit — both gondola segments may qualify for a streamlined 50% federal share if ridership and cost thresholds are met. The committee agreed SMART's formal comment letter should support the warrant expansion and push back on the rounding change and increased discretion in local financial commitment ratings. A shorter version will be shared with partner jurisdictions to encourage parallel comment submissions before the deadline.\n\nOn other updates: gondola structural inspections are on track for December reports; a lobbying firm RFQ is nearly ready to issue; and San Miguel County approved the IGA supplement on its consent calendar. A report on a recent trip to visit Doppelmayr operations is planned for the November meeting.",
    votes: [],
    videoUrl: "https://www.youtube.com/watch?v=VDG3lAFoWhU"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-10-22",
    title: "Planning & Zoning — Oct 22, 2026",
    recap: "The commission continued the **Shandoka lot redevelopment preliminary PUD** to its December 17, 2026 meeting, requesting additional information before acting. The project proposes a mixed-use development at 860 Black Bear Road — combining a parking structure, affordable housing (80% deed-restricted), child care, a food bank, and a transit hub — with dimensional variations for building height, site coverage, and floor area.\n\nThe commission cited several unresolved issues: no cross-sections showing the relationship of proposed structures to the river, the water table, and neighboring buildings; no snow-removal or pedestrian-safety plan for shaded areas; no EV or e-bike charging plan; no strategy for accommodating high-clearance vehicles; inadequate detail on covered bike parking; and missing data on how many vehicles and bicycles are currently authorized to park on Lots L and J.\n\nThe minor subdivision application for 238 North Pine Street was continued to April 22, 2027, at the applicant's request, to allow time to pursue a single-family HARC approval instead. The 222 West San Juan Avenue subdivision work session was continued to November 19, 2026, at the applicant's request.",
    votes: [{"item":"Shandoka lot prelim. PUD — continue to Dec 17","outcome":"Continued","tally":""}, {"item":"238 N. Pine St. minor subdivision — continue to Apr 22","outcome":"Continued","tally":""}, {"item":"222 W. San Juan Ave. subdivision work session — continue to Nov 19","outcome":"Continued","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=jzRVXoqZaec"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-10-22",
    title: "Board of Adjustment — Oct 22, 2026",
    recap: "The board opened with a remembrance of Jim Botenhagen, a longtime Board of Adjustment member and chair who passed away recently.\n\nThe board's sole substantive item was a variance application from the Town of Mountain Village. The board approved a reduction in the front-yard setback along County Road 63L from 20 feet to 7 feet on a roughly 56-acre parcel in Illium Valley, zoned Community Housing. The variance is intended to allow construction of **49 units of deed-restricted affordable housing** while keeping buildings away from wetlands, floodplain, and the riparian corridor on the opposite side of the parcel.\n\nApproval came with conditions: the variance is tied specifically to this affordable housing development, all required permits must be obtained, and a building permit for at least one phase must be secured within five years of recording. The project still requires subdivision review and Planning Commission approval before construction.",
    votes: [{"item":"Variance: setback reduction, CR 63L, Illium Valley affordable housing","outcome":"Passed","tally":"4-0"}],
    videoUrl: "https://www.youtube.com/watch?v=jSLaPW_lKyQ"
  },
  {
    sourceKey: "rico",
    sourceLabel: "Rico",
    date: "2026-10-22",
    title: "Rico Board of Trustees — Oct 22, 2026",
    recap: "The board denied a request by a property owner to waive or reduce the $9,535 water system improvement fee, citing lack of demonstrated hardship, precedent concerns, and the fee's direct nexus to each user's share of capital projects including Silver Creek reactivation and a third water tank.\n\nThe board approved renewal of the liquor license for Rock Lobster LLC (Mountain Top Liquor) and approved a use agreement for Rico Trails Alliance to hold a mountain film event at the Rico Community Center on January 8, 2027.\n\nThe board cancelled the November 3 municipal election, as only one write-in candidate qualified for the available trustee seat. First reading of the 2027 budget ordinance passed; second readings of three housekeeping ordinances repealing outdated provisions on town warrants, the old firehouse lease, and temporary sidewalk seating permits also passed. Third-quarter financial statements were approved.\n\nThe board received a Colorado Parks and Wildlife presentation on human-bear conflict reduction grants and discussed bear-resistant trash infrastructure options, including a possible centralized transfer station. Staff updated trustees on wastewater collection system design progress, Proposition 123 affordable-housing compliance, and mine-waste road remediation sampling showing 26 of 39 samples above action levels — the board directed staff to push Atlantic Richfield to include additional road segments.",
    votes: [{"item":"Waiver of water system improvement fee — Greg Brown","outcome":"Failed","tally":""}, {"item":"Liquor license renewal — Rock Lobster LLC","outcome":"Passed","tally":""}, {"item":"Use agreement — Trails Alliance / Community Center Jan 8","outcome":"Passed","tally":""}, {"item":"Resolution 2026-01 — cancel municipal election","outcome":"Passed","tally":""}, {"item":"Letter of support — Historical Society Rico Center grant","outcome":"Passed","tally":""}, {"item":"Q3 financial statements","outcome":"Passed","tally":""}, {"item":"Ordinance 2026-13 first reading — 2027 budget","outcome":"Passed","tally":""}, {"item":"Ordinance 2026-10 second reading — repeal town warrants ordinance","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=1DNWCbGEQOk"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-10-21",
    title: "Board of County Commissioners — Oct 21, 2026",
    recap: "The board adopted three new natural-resources sections of the Land Use Code, each by unanimous vote. **Resolution 2026-40** adds Article 6, Section 6-4 on forestry practices, establishing tiered review levels (general permit for qualifying wildfire-mitigation work under 40 acres, administrative for minor practices, two-step planning commission/BOCC for major projects over 80 acres) and updated wetland buffers. **Resolution 2026-41** adds Section 6-5 on oil and gas operations, with 2,000-foot setbacks from sensitive uses and a new requirement that all taxes and mitigation payments be paid in full before permit transfer. **Resolution 2026-42** adds Section 6-6 on deep geothermal operations, with 1,000-foot well setbacks and explicit coverage of surface energy-generation facilities. A companion **Resolution 2026-43** cleans up related references throughout Articles 3, 4, 5, and 6.\n\nThe board approved **2027 community support funding** as presented, adding **$20,000** for Telluride Senior Lunch and **$5,000** for the Telluride Institute's TESSLE environmental research program, contingent on required data-sharing with county staff and partners. A separate emergency allocation of **$12,000** from the community funding reserve was approved for West End Family Link to help restore food-pantry services; the organization was directed to apply through the regular grant cycle in future years.\n\nThe board directed staff to prepare an MOU with Telluride Pines HOA to co-sponsor applications for state and federal loan and grant funding to restore the HOA's safe water supply — no county financial contribution was committed. The 2027 county holiday schedule was approved with the deletion of the day after Veterans Day (November 12).\n\nPublic Health Director Grace Franklin briefed the board on flu and COVID vaccine uptake, behavioral health initiatives including a half-million-dollar RHTP regional award, and a forthcoming strategic-plan refresh. County Manager Mike Bordona reported receiving his Credentialed Manager certification and flagged the Cornerstone Golf Course access and infrastructure-compliance issue with Montrose and Ouray counties.",
    votes: [{"item":"Resolution 2026-40: Forestry Practices LUC amendment","outcome":"Passed","tally":"3-0"}, {"item":"Resolution 2026-41: Oil & Gas Operations LUC amendment","outcome":"Passed","tally":"3-0"}, {"item":"Resolution 2026-42: Deep Geothermal Operations LUC amendment","outcome":"Passed","tally":"3-0"}, {"item":"Resolution 2026-43: Related LUC amendments Arts. 3-6","outcome":"Passed","tally":"3-0"}, {"item":"2027 community support funding allocations","outcome":"Passed","tally":"3-0"}, {"item":"$12,000 emergency grant — West End Family Link","outcome":"Passed","tally":"3-0"}, {"item":"Resolution 2027-37: 2027 holiday schedule (amended)","outcome":"Passed","tally":"3-0"}, {"item":"Direct staff to MOU with Telluride Pines HOA","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=Skgdyzwae8s"
  },
  {
    sourceKey: "ridgway",
    sourceLabel: "Town of Ridgway",
    date: "2026-10-21",
    title: "Planning Commission — Oct 21, 2026",
    recap: "The commission voted unanimously to recommend that town council adopt the **2026 Water Supply Element** as an addendum to the 2019 Ridgway Master Plan. The element covers the town's two water sources (Cottonwood Creek and Beaver Creek), supply and demand projections, infrastructure needs, and conservation goals. Staff noted the state requires a water supply element by December 31 to maintain compliance. Town council is expected to ratify it at its November 19 meeting.\n\nThe commission also received a work session update on Chapter 7 land use code updates. A walking tour of town is planned for November 18 before the next regular meeting, with a final planning commission hearing on the code updates pushed from December to January.\n\nOn other business: the Lena Street Commons applicant withdrew its proposed PUD amendment and will proceed under the existing approved development agreement. A third amendment to that agreement — addressing timeline only, not workforce housing obligations — will go to town council.",
    votes: [{"item":"Recommend adoption of 2026 Water Supply Element","outcome":"Passed","tally":"7-0"}, {"item":"Approve September meeting minutes (w/ clerical edits)","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=zwaIUKRxtAI"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-10-21",
    title: "HARC — Oct 21, 2026",
    recap: "HARC approved a payment-in-lieu of one required parking space at 510 West Columbia / 129 North Townsend. The property contains a contributing historic shed too narrow and low to accommodate a vehicle, and site constraints — including a utility transformer — preclude a second on-site space. The vote authorizes the planning director to proceed with administrative approval under Land Use Code 3-205.E.2. One commissioner voted no, believing tandem parking might be feasible.\n\nHARC approved **small-scale new construction at 785 Primrose Lane** (Lot 9, the Overlook at Telluride) with conditions: remove all building elements from the eastern 5-ft side yard setback except egress and retaining; significantly reduce glazing on Level 2 overall and at the south elevation of Level 3; and change the entry door side lights to no more than two-thirds light. Conditions regarding mass/scale and materials were struck. Vote was unanimous.\n\nA pending CA amendment for 214 South Fir, which had already been continued multiple times, was withdrawn by the applicant at the meeting rather than pursuing an 8-month tabling request.",
    votes: [{"item":"Payment-in-lieu of parking, 510 W Columbia/129 N Townsend","outcome":"Passed","tally":""}, {"item":"Small-scale new construction, 785 Primrose Lane","outcome":"Passed","tally":"5-0"}],
    videoUrl: "https://www.youtube.com/watch?v=zY-yjS_ESdo"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-10-15",
    title: "Mountain Village Town Council — Oct 15, 2026",
    recap: "Council approved a new tavern liquor license for El Rhino (TCA LLC) at 456 Mountain Village Boulevard, authorizing beer, wine, and full liquor service including takeout. Discussion followed on whether future routine liquor applications could be handled administratively by staff; new applications will continue to come before council, while renewals stay at the staff level.\n\nCouncil approved an employment agreement for incoming Town Manager Michael Bouchard, with a January 1, 2027 start date, base salary of $249,526.60, a $2,500/month housing allowance, $12,500 moving allowance, and a six-month severance provision absent termination for cause.\n\nThe Mountain Village Housing Authority passed two items on second reading: an ordinance amending municipal code sections 16.01 and 16.02 to reference the annual fee schedule, and a resolution adopting the 2027 Housing Authority fee schedule including Village Court Apartment rents. A $0 application fee for deed-restricted housing de-restriction was noted.\n\nCouncil approved the fourth supplement to the intergovernmental agreement for gondola project development, committing $812,000 as Mountain Village's share of the 2027 planning budget. Council also approved a memorandum of understanding with San Miguel County and the Ridge at Telluride HOA clarifying the Coonskin viewplane height interpretation. The Walk of Joy food truck conditional use permit was renewed for three years through fall 2029. Council approved a three-year tourism marketing services agreement with the Telluride Tourism Board beginning January 1, 2027.\n\nA work session on the draft Mountain Village Beaver Management Plan produced no vote; staff will return in November with a prioritized risk ranking and cost estimates before a potential December resolution.",
    votes: [{"item":"New tavern license — El Rhino / TCA LLC","outcome":"Passed","tally":""}, {"item":"Town Manager employment agreement — M. Bouchard","outcome":"Passed","tally":""}, {"item":"Ordinance amending MVMC ch. 16.01 & 16.02 (2nd reading)","outcome":"Passed","tally":""}, {"item":"Resolution adopting 2027 MVHA fee schedule / VCA rents","outcome":"Passed","tally":""}, {"item":"4th amendment to gondola IGA — 2027 budget","outcome":"Passed","tally":""}, {"item":"MOU — Ridge Viewplane interpretation","outcome":"Passed","tally":""}, {"item":"Walk of Joy food truck CUP renewal — 3 years","outcome":"Passed","tally":""}, {"item":"Tourism marketing services agreement — TTB, 3 years","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/4c730f8b-ae31-4f67-a23a-8874b2f5b385"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-10-14",
    title: "Board of County Commissioners — Oct 14, 2026",
    recap: "Commissioners approved a consent agenda item authorizing the chair's signature on an amendment request letter for a local planning capacity grant, following the county's recent adoption of an expedited housing review policy. The $45,000 grant would direct $30,000 toward architectural and engineering fees for potential workforce housing at the Deep Creek Road and Bridge property, with $15,000 for personnel costs.\n\nCommissioners unanimously adopted Resolution 2026-39, amending a prior resolution to clarify the Office of Emergency Management's reporting structure. Emergency Manager Shannon Armstrong will now operate with greater autonomy as her own department head, reporting to commissioners through the county manager rather than under the sheriff's direct supervision.\n\nThe Veterans Service Officer reported a $45,000 grant secured a new vehicle to launch a regional veterans transportation service, running Wednesdays from Norwood through Ridgway to Montrose and Grand Junction. San Miguel County ranked first in the state for increasing veteran benefits last year.\n\nCommissioners discussed a proposed state excise tax bill that would allow counties to levy taxes on specific goods or activities, subject to voter approval — potentially targeting solar energy production or recreation services. Several county concerns from July feedback were not addressed in the revised draft. The topic was deferred for further reporting after a scheduled CCAT meeting. Commissioners also flagged an incoming $12,000 funding request from West End Family Link for a future agenda.",
    votes: [{"item":"Consent agenda — planning capacity grant letter","outcome":"Passed","tally":""}, {"item":"Resolution 2026-39 — emergency management restructure","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=rk14kQjSs4Y"
  },
  {
    sourceKey: "ridgway",
    sourceLabel: "Town of Ridgway",
    date: "2026-10-14",
    title: "Town Council — Oct 14, 2026",
    recap: "Council approved the **Riverbend Townhome site plan** — five townhomes on Lot 10 of the Liddell-Stanton Business Park — with conditions including recordation of a 20-foot drainage and utility easement and approval of a companion amended plat. The project generated public comment focused on stormwater and flood modeling concerns from the neighboring property owner, who offered to fund a 2D flood study. Council found the approval criteria met and noted that multi-family housing is a use by right in the Historic Business District.\n\nThe companion **amended plat of Lot 4 and Outlot, Riverview Business Park** was also approved, vacating two 10-foot easements and creating a 20-foot drainage easement to route stormwater to the Uncompahgre River.\n\nCouncil adopted the town's **Housing Action Plan** per state Senate Bill 24-174 requirements and approved a resolution expressing intent to participate in the Proposition 123 **2027–2029 commitment cycle**, with a projected unit commitment of 13 units for Ridgeway.\n\nThe Workforce and Affordable Housing Committee declined to exercise right of first refusal on a deed-restricted unit at 683 Frederick Street, citing budget constraints and the absence of a housing acquisition fund. Council also approved a revised water conservation and management plan, a permanent easement with Wolf Lang Company for the Ridgeway Ditch diversion structure, an MOU with the Ridgeway Independent Film Festival organization allocating **$15,000**, confirmation of Stage 1 fire restrictions, and a target of **$100,000** for the 2027 community grant program. The draft 2027 fiscal year budget was introduced to meet statutory requirements, with a retreat scheduled for October 31.",
    votes: [{"item":"Riverbend Townhome site plan approval","outcome":"Passed","tally":""}, {"item":"Amended plat, Riverview Business Park","outcome":"Passed","tally":""}, {"item":"Resolution 26-08: Housing Action Plan adoption","outcome":"Passed","tally":""}, {"item":"Prop 123 2027–2029 opt-in resolution","outcome":"Passed","tally":""}, {"item":"Decline right of first refusal – 683 Frederick St","outcome":"Passed","tally":""}, {"item":"Resolution 26-10: Water conservation plan","outcome":"Passed","tally":""}, {"item":"Permanent easement – Wolf Lang Company","outcome":"Passed","tally":""}, {"item":"MOU – Ridgeway Independent Film Festival ($15,000)","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=DP8JCxYE6Mo"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-10-13",
    title: "Town Council Budget — Oct 13, 2026",
    recap: "Council held a budget work session covering enterprise and special-revenue funds for the proposed 2027 budget, with adoption scheduled for November 17.\n\nFor water and wastewater, staff proposed a 12% rate increase for water and 18% for wastewater — along with matching tap-fee increases. Council gave direction to approve those rate levels. On tap fees, a majority supported raising them higher than the base rate increases — 15% for water and 21% for wastewater — to begin building fund balances ahead of significant capital needs, including a new regional wastewater treatment plant. Council also approved in concept a paper-check fee for utility billing, with a hardship waiver process.\n\nOn affordable housing rental rates, council reaffirmed a 0% adjustment to AMI rent tables for 2027, deferring any structural changes pending a third-party policy review expected in 2027. Staff noted this increases reliance on transfers from the affordable housing fund.\n\nOther funds discussed — parking, transportation, child care, open space, airline guarantee, lodgers tax, and communications — carried forward largely as presented, including converting a part-time communications coordinator to full-time. The open space fund balance was noted at approximately $4.6 million, with the capital-fund reallocation of a portion of RET funding affirmed by council.",
    votes: [],
    videoUrl: "https://www.youtube.com/watch?v=unJL5UflFdg"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-10-08",
    title: "San Miguel County Planning Commission — Oct 8, 2026",
    recap: "The commission held a joint work session with the Board of County Commissioners on a sweeping housing code update more than a year in the making. Staff walked through proposed amendments covering the Community Housing zone district (including a new 3,000 sq. ft. floor-area cap on dwelling units, a 175-unit maximum before a PUD is required, and a height increase to 45 ft. for multifamily), changes to subordinate residential units (ADUs expanded to 1,000 sq. ft., a second deed-restricted unit allowed), new definitions for cottage housing and co-housing, and density-tier frameworks for the high-, medium-, and low-density zones. No vote was taken; the session was advisory.\n\nThe commission voted unanimously to recommend that the BOCC adopt land use code amendments adding a new condominium/townhouse plat subdivision exemption process and creating distinct procedures for minor subdivisions (five or fewer lots, two-step review) and major subdivisions (six or more lots, five-step review).\n\nThe commission also voted to approve the minutes from its prior meeting with one textual correction. The meeting included a formal resolution expressing appreciation for outgoing Planning Director Kay Simson, who retires October 30.",
    votes: [{"item":"Resolution appreciating Planning Director Kay Simson","outcome":"Passed","tally":""}, {"item":"Recommend BOCC adopt subdivision/condo plat LUC amendments","outcome":"Passed","tally":""}, {"item":"Approval of prior meeting minutes (as amended)","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=rlWxLkU5OZE"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2026-10-08",
    title: "SMART Board of Directors — Oct 8, 2026",
    recap: "The board took up two votes at its October meeting. The main action was approving the **FY27 amendment to the gondola project development IGA**, which covers a total project development budget of slightly more than **$6.5 million**, with SMART on the hook for half. The expanded budget reflects more intensive work planned for fiscal year 2027, including advancing engineering toward roughly 30% conceptual design, completing environmental clearance under NEPA, and hiring outside technical experts. The board also heard that negotiations with Telluride Ski & Golf over easements are expected later in the process, and that federal policy changes could shift how money is spent across quarters, even if the total stays the same.\n\nStaff also walked the board through a revised draft FY 2027 operating budget, noting a proposed **$1,650,000 gondola operating reserve** to be funded in FY27 and available when SMART takes over gondola operations in 2028. The main remaining unknown is property-tax revenue, pending final county valuation certificates expected in early December. On operations, staff reported corrective steps taken after a bus lift inspection concern raised at the prior meeting, and provided updates on new Rico and Norwood weekend routes, driver training for off-season schedules, and progress on facility improvements at the Ilium parcel. The board also entered a brief executive session on personnel matters related to the executive director position and a pending legal case.",
    votes: [{"item":"Resolution 2026-22 — FY27 Amendment to Gondola Project Development IGA","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/Board-Packet_November-12th-2026.pdf#minutes-2026-10-08",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/Board-Packet_November-12th-2026.pdf"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-10-07",
    title: "Board of County Commissioners — Oct 7, 2026",
    recap: "The board approved a tax abatement refund for a property owner after the assessor's office determined the parcel had been over-valued — because the refund exceeded $10,000, commissioner approval was required.\n\nA revised intergovernmental agreement for a veteran medical transportation program with Ouray County was approved at no cost to Ouray. The county is covering the program through existing grant funds, with a cost-sharing conversation deferred to the 2028 budget cycle given Ouray's severe financial strain following the Gold Mountain fire.\n\nA lease-purchase agreement with Paccar Financial for two road tractors at Rams Ridge was approved, within amounts already authorized in the 2026 budget. Planning application fees — roughly $4,000 — were waived for the Town of Mountain Village's affordable housing project in Ilium Valley. A lot-line adjustment for a duplex in the Lawson Hill PUD was approved, correcting a minor foundation placement error.\n\nThe board reviewed the 2027 preliminary budget. No vote was taken; the document goes on public display by October 15, with a deeper commission session set for November 18. Staff flagged a 17% health insurance renewal, a proposed 4% wage adjustment, and a 20% year-to-date drop in sales tax through April. A code enforcement stipulation with Dihedral Fate LLC — requiring removal of one unpermitted structure and permitting of another on Lot 4, Avalon Mesa — was approved and authorized for county court filing. The board also approved a construction agreement with the Lawson Hill Property Owners Association and a CDOT concurrence-to-award letter for the Lawson Hill Connector Trail project, and authorized a letter of support for a forest restoration and wildfire mitigation grant application.",
    votes: [{"item":"Consent agenda","outcome":"Passed","tally":""}, {"item":"Tax abatement — Richard F. Owen trust (ABMT 2026-30)","outcome":"Passed","tally":""}, {"item":"IGA — veteran medical transport w/ Ouray County (revised)","outcome":"Passed","tally":""}, {"item":"Resolution 2026-35 — lease-purchase agreement, Paccar Financial","outcome":"Passed","tally":""}, {"item":"Fee waiver — Mountain Village affordable housing, Ilium Valley","outcome":"Passed","tally":""}, {"item":"Subdivision exemption — lot-line adj., Lawson Hill PUD lots 320A/B","outcome":"Passed","tally":""}, {"item":"Dept. of Human Services financials — chair signature","outcome":"Passed","tally":""}, {"item":"Agreement w/ Lawson Hill POA — connector trail construction","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=YucG9EKdbAo"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-10-07",
    title: "Mountain Village Town Council — Oct 7, 2026",
    recap: "This was an all-day special budget work session for the proposed 2027 budget. No formal votes were taken; council gave staff direction on several items.\n\nOn the temporary mill levy credit: council reached rough consensus to continue it for another year but at a reduced level — approximately 5% year-over-year growth on existing property valuations rather than the 10% cap used last year. Staff will recalculate and bring a formal proposal to the next meeting.\n\nOther notable direction: the $750,000 Big Billy's breezeway snowmelt project stays in the budget as a placeholder pending a November work session to clarify legal easements and rights-of-way on Telski property. The community grants budget was directed upward by roughly 5% (from ~$203,000 to ~$213,000). Staff was asked to scale back and further define the IT/AI budget line items, with the understanding that supplemental appropriations would be sought once a program is defined. Council also discussed the 10-year capital plan including gondola controls, waterline replacements, the new wastewater plant design costs, and a possible parking garage expansion.",
    votes: [],
    videoUrl: "https://media.avcaptureall.cloud/meeting/56775c5f-d4a3-4a53-97b4-6bfa11c3a4dd"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-10-06",
    title: "Town Council — Oct 6, 2026",
    recap: "The dominant topic was a two-hour work session on the Marshal's Department's use of Flock automated license plate readers (ALPRs). Chief Marshall presented the technology's legal basis, operational uses, audit controls, and data-sharing limits under Colorado law. Council members raised concerns about data security, civil liberties, and potential federal misuse. The consensus at the end was to remove the Flock contract from the budget, effectively ending the program. No formal vote was taken during the work session; the direction was given to staff as a budget decision.\n\nCouncil unanimously approved a three-year extension of vested property rights for 221 West Colorado (New Sheridan Hotel), allowing additional suites and two employee housing units to move forward when market conditions improve.\n\nThe ethics code amendment (removal of the word \"profanity\" from general guidelines) passed on second reading, 6-0.\n\nTwo new alternates — Shayni Saftler and Marcin Ostromecki — were appointed to the Planning & Zoning Commission, 6-0. For HARC, council appointed Mark Shamba to a one-year regular seat, Matt Lee to a two-year regular seat, and Troy Gulick to a two-year alternate seat, all unanimously. Discussion touched on whether to impose term limits on HARC and P&Z chairs; staff was directed to prepare a work session on chair term limits.\n\nAn appeal hearing for 208 South Fir was scheduled for December 4.",
    votes: [{"item":"Vested property rights extension — 221 W Colorado","outcome":"Passed","tally":"6-0"}, {"item":"Ethics code amendment — 2nd reading","outcome":"Passed","tally":"6-0"}, {"item":"P&Z alternate appointments — Saftler & Ostromecki","outcome":"Passed","tally":"6-0"}, {"item":"HARC appointments — Shamba, Lee, Gulick","outcome":"Passed","tally":"7-0"}],
    videoUrl: "https://www.youtube.com/watch?v=4qp_ZrxhG2I"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-10-01",
    title: "Design Review Board — Oct 1, 2026",
    recap: "The board approved the final architecture review for a new 15-unit, three-story employee apartment building at 306 Adams Ranch Road (Lot 640A), bringing the site's total to 45 units. Approval included design variations for hardy board siding, an alternative parking requirement (65 spaces instead of the required 68), and a reduced stone percentage — but the board added conditions requiring the stone percentage be raised to 35%, balcony recessed lights be replaced with sconces on all three floors, permanent irrigation of the adjacent open-space field (with TSG/Telski responsible), and courtyard drainage resolved before building permit.\n\nThe board also approved the final architecture review for four new condominium units at TBD Pennington Place (Lot 726-R1), with specific approvals for a secondary curb cut and outdoor-living-space lighting. A condition was added reducing fixtures at the Unit 7 entry to three and the shared LCE terrace to seven.\n\nThe board voted to recommend town council approval of a three-year conditional use permit renewal for the Walk of Joy food truck at Conference Center Plaza, expiring at gondola closure in fall 2029, with a new condition requiring skirting around the trailer base.\n\nThe board approved the 2027 DRB meeting schedule, moving the September meeting from September 2 to September 9 to avoid conflict with the Telluride Film Festival. A single-family home item (Lot 224B, Snowdrift Lane) was continued to December 3, 2026; another single-family item (Lot 1171R, San Joaquin Road) was tabled to February 4, 2027.",
    votes: [{"item":"Final arch. review — 306 Adams Ranch Rd (15 units)","outcome":"Passed","tally":""}, {"item":"Final arch. review — TBD Pennington Place (4 units)","outcome":"Passed","tally":""}, {"item":"CUP renewal — Walk of Joy food truck (3 yrs)","outcome":"Passed","tally":""}, {"item":"2027 DRB meeting schedule (Sept moved to Sep 9)","outcome":"Passed","tally":""}, {"item":"Continuance — Lot 224B Snowdrift Lane to Dec 3","outcome":"Continued","tally":""}, {"item":"Tabling — Lot 1171R San Joaquin Rd to Feb 4, 2027","outcome":"Tabled","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/233b6e7a-82d2-414a-a219-b5d66250e153"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-10-01",
    title: "Town Council Budget Work Session — Oct 1, 2026",
    recap: "Council held its first 2027 budget work session, covering the general fund, capital fund, and street/bridge/alley fund. The draft general fund shows revenues running about $1.88 million below expenditures, but with vacancy savings, contingency reserves, and one-time items factored in, the net shortfall is just over $800,000 — while the fund balance remains above 50%, well clear of the 35% target. Sales tax revenue for 2026 is down roughly 4.5% through August but recovering; the 2027 projection uses 3.2% growth over audited 2025 figures rather than the anomalous 2026 year.\n\nA $150,000 expense for floodplain (AO zone) remapping — inadvertently omitted from the proposed budget — was directed to be added back. Staff also flagged that the $100,000 previously listed for the Telluride Historic and Architectural Survey update was a memo error; that work will proceed only if grant funding is secured.\n\nOn the capital side, council gave direction to withhold the 2027 open-space fund transfer (roughly $348,500) for one year, structured as a one-time withholding rather than a loan, requiring an ordinance amendment. The gondola replacement project carries a $1.63 million capital fund allocation representing the town's 25% regional share. Council also directed staff to analyze whether TEMP funds can support upgrading the historic information center boiler to electric rather than gas-to-gas replacement.",
    votes: [],
    videoUrl: "https://www.youtube.com/watch?v=VM3hlLkPw0E"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-09-30",
    title: "Board of County Commissioners — Sep 30, 2026",
    recap: "This was a work session — no formal votes were taken. The morning focused entirely on the Employee Housing Impact Mitigation Fee. Staff presented the formula, fee history, and regional comparisons. The county has collected roughly $4.4 million since major fee adjustments in 2022, averaging about $1 million a year — well short of the estimated $4 million annual target needed to bond for affordable housing construction. No units have been built with those funds yet; the county is still in planning and infrastructure assessment stages.\n\nPublic comment ran long and was largely critical. Residents, real estate professionals, builders, and attorneys cited the outdated 2000 employee generation study, a steep jump in the affordability gap (from $527 to $1,112 per square foot since 2022), declining vacant land sales, and a chilling effect on construction — particularly for local families building primary homes. Suggestions included raising the 2,000-square-foot threshold before fees kick in, smoothing the rate curve, deferring or forgiving fees for full-time local residents, incentivizing deed-restricted ADU construction, and pursuing private-public development partnerships. An attorney noted a challenge to the fee structure is pending at the Colorado Supreme Court. Commissioners signaled openness to revisions and committed to a future decision-making meeting.\n\nIn the afternoon, commissioners reviewed 13 CCI legislative proposals for the 2027 session. No binding positions were set; Commissioner Gleason was authorized to vote on Friday with flexibility to adjust based on floor discussion. Tentative leanings included support for AI/data-privacy modernization, ground ambulance billing reform, and HUTF rural funding negotiations; lukewarm support for online legal notice publication; and opposition or abstention on several others including autopsy record changes, unfunded mandate study committees, and a Medicaid expansion for justice-involved individuals.\n\nOn community support grants: the Telluride Historical Museum was tentatively approved at $2,500 (down from the $5,000 request, reflecting prior funding history). The Telluride Environmental Science and Engineering Laboratory request for $10,000 was continued pending a presentation from the project team; commissioners want clarity on deliverables and actual partnerships before committing funds. The Telluride Junior Nordic Ski Program equipment request was denied, consistent with past precedent on capital and gear funding.",
    votes: [{"item":"Telluride Historical Museum grant — $2,500","outcome":"Passed","tally":""}, {"item":"TESSL grant — continued pending presentation","outcome":"Continued","tally":""}, {"item":"Telluride Junior Nordic equipment grant","outcome":"Failed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=UAjUR20ORiw"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-09-30",
    title: "Town Council (Special) — Sep 30, 2026",
    recap: "Council met in special session to hear an appeal of the Planning and Zoning Commission's unanimous July 23 approval of a preliminary large-scale subdivision to consolidate two lots — Lot 34 and Lot 34B — into a single parcel at 700 West Pacific Avenue (the Carhenge lot). Three council members were recused due to proximity to the property, leaving a four-member quorum.\n\nAppellants argued that the town attorney never performed a required gatekeeping review of whether the applicant had authority to submit the application under the Bachmann Village covenants, that 17 of 23 subdivision design criteria were improperly bypassed, and that a pending HARC application showed development was in fact being proposed. Staff and the applicant's attorney countered that covenants are a private matter outside the land use code, that staging applications is lawful, and that inapplicable criteria are not waived. Acting town attorney advised that no written town-attorney sign-off is required under the code.\n\nCouncil voted 3-1 to affirm the PNZ decision. The dissenting member expressed concern that the Bachmann Village covenants were not factored into PNZ's factual basis. Council directed special counsel to draft a resolution memorializing the decision.",
    votes: [{"item":"Affirm PNZ approval — Carhenge lot consolidation","outcome":"Passed","tally":"3-1"}],
    videoUrl: "https://www.youtube.com/watch?v=vMvbknjbh4g"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-09-30",
    title: "HARC — Sep 30, 2026",
    recap: "A special meeting was devoted entirely to the Carhenge Redevelopment project at 700 West Pacific — a proposed mixed-use, attainable-housing complex on town-owned land. The project is divided into three separate applications; none received approval. All three were continued to December 15–16, 2026 with revised conditions.\n\nFor Buildings A, B, and C (along the river), HARC directed the applicant to significantly reduce mass and scale, eliminate the loft level on Building C, step down facades more intentionally, reduce glazing on specific elevations, and add a dedicated pedestrian bridge per Accommodations Policy 6.\n\nFor Buildings D1 and D2, HARC called for significant mass-and-scale reductions including stepping the northwest corner down to a two-story element, eliminating fourth-story elements, and varying building materials across the three applications per AC31D.\n\nFor Buildings E1, E2, and E3, HARC again required significant reductions in perceived mass and scale — most urgently on E3 — elimination of fourth-story elements, breaking up continuous roof ridges on all three buildings, and increased attention to positive open space, site planning, and natural resources per AC3, AC13, and AC14. All three votes were unanimous.",
    votes: [{"item":"Buildings A, B & C — continue to Dec w/ conditions","outcome":"Continued","tally":"6-0"}, {"item":"Buildings D1 & D2 — continue to Dec w/ conditions","outcome":"Continued","tally":"6-0"}, {"item":"Buildings E1, E2 & E3 — continue to Dec w/ conditions","outcome":"Continued","tally":"6-0"}],
    videoUrl: "https://www.youtube.com/watch?v=xXw2-gwfaXA"
  },
  {
    sourceKey: "rico",
    sourceLabel: "Rico",
    date: "2026-09-29",
    title: "Board of Trustees — Sep 29, 2026",
    recap: "The board held its first budget hearing for the 2027 fiscal year. Staff flagged a larger-than-expected sales tax decline, attributed partly to a slowdown in building permits and the wind-down of a major local project. The budget is described as conservative, with possible draws on reserves if the board later prioritizes a master plan or avalanche study. Grant funding for either item may also be pursued if opportunities arise.\n\nA $25,000 placeholder was included in the Rico Center grant line for back-stair repairs and AV equipment replacement. The board discussed combining maintenance and grooming positions and explored a volunteer grooming program for the coming winter.\n\nThe board directed staff to bring numbers to first reading on a pay increase for town marshals — options discussed included a $5/hour raise for the senior marshal and adding paid travel time for both officers. No vote was taken.\n\nOn the water fund, staff detailed the condition of an aging storage tank, with restoration quotes ranging from roughly $50,000 to $70,000. Two vendors offered to split payment across two budget cycles at no additional cost. A Silver Creek design-engineering grant previously expected did not materialize; staff is monitoring for the funding to reopen.",
    votes: [],
    videoUrl: "https://www.youtube.com/watch?v=OJHEQPCmfrs"
  },
  {
    sourceKey: "ouray",
    sourceLabel: "Ouray County",
    date: "2026-09-29",
    title: "BOCC — Sep 29, 2026",
    recap: "Ouray County held its second 2027 budget work session, working through department spending plans aimed at closing a roughly $1.5–1.6 million general fund deficit. No formal votes were taken; commissioners gave direction to department heads and the county manager on bottom-line budgets, with a formal adoption meeting set for December 8.\n\nEMS presented the largest single development: a restructured budget that eliminates the general fund transfer entirely for 2027 — saving approximately $155,000 — through a revised billing matrix, moving employees onto Ridgway Fire's health insurance plan, and zeroing out the ambulance barn lease after Ouray Fire agreed to provide bay access at no cost.\n\nLand use was directed to meet the 15% reduction target even if it requires reducing staff hours or eliminating a position, with the county manager to work out specifics. A fee schedule update covering building permits (a ~29% inflation adjustment), land use permits, short-term rental renewals (proposed increase from $235 to $400), and road impact fees was authorized to proceed to a hearing.\n\nThe assessor, clerk/elections, treasurer, public health, IT/GIS, road and bridge, and human services budgets were reviewed and accepted as placeholders pending final reconciliation. Commissioners discussed including the BOCC share in the cost allocation to road and bridge (potentially ~$200,000), directing staff to verify feasibility. A sheriff's office work session is scheduled for the following Tuesday, following a Monday joint session with the City of Ouray on a proposed law enforcement cooperation agreement.",
    votes: [],
    videoUrl: "https://vimeo.com/1231719755"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2026-09-28",
    title: "SMART Gondola Leadership Committee — Sep 28, 2026",
    recap: "The Leadership Committee reached consensus to stay the course pursuing federal funding through the FTA's Capital Investment Grant (CIG) program rather than pivoting to a locally funded project. Staff presented a side-by-side comparison: the federalized path is estimated at $140 million with a 2031 construction midpoint and a potential net benefit of $33–$60 million after federal match; the non-federalized path comes in at roughly $131 million with a possible one-year earlier delivery, but only if local funding is already in place — which it is not.\n\nThe Gondola Advisory Board (GUB) unanimously recommended continuing the federal path, and leadership members from both Telluride and Mountain Village spoke in support, noting that key FTA eligibility questions — including capacity thresholds and Buy/Build America compliance — are expected to be answered in the near term.\n\nTMVA signaled it would take the lead on hiring a lobbyist, using funds already budgeted within its own share of the project. After some confusion, the group confirmed no change to the current 2027 IGA budget is proposed.\n\nOn other updates: the gondola condition assessment is underway with draft reports expected in November and finals in December; the Buy/Build America compliance memo to the FTA is planned for October submission; and the 2027 IGA supplement has been routed to all funding partners for execution via DocuSign, with the Standing SMART adoption date set for October 8.",
    votes: [],
    videoUrl: "https://www.youtube.com/watch?v=tm1wqvFtFms"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-09-25",
    title: "Mountain Village Town Council — Sep 25, 2026",
    recap: "A brief special meeting convened solely to move into executive session for two purposes: discussing town manager finalists (a personnel matter not involving current employees) and instructing negotiators on a potential town manager contract. The public meeting immediately adjourned after that vote.",
    votes: [],
    videoUrl: "https://media.avcaptureall.cloud/meeting/f0518ee8-8370-4a16-9138-d66835eaf7cd"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-09-24",
    title: "San Miguel County 5x5 Meeting — Sep 24, 2026",
    recap: "San Miguel County hosted the regional 5x5 meeting, bringing together commissioners and staff from Archuleta, Dolores, Montezuma, La Plata, and San Miguel counties, along with state and federal legislative representatives.\n\nWildfire dominated the discussion. Counties shared experiences from a brutal season — a 1,700-acre fire in Archuleta, the roughly 90,000-acre Ferris fire in Dolores — and compared strategies including water-storage tanks, Pano AI detection cameras, and defensible-space funding gaps. Montezuma County announced it is using Title III SRS funds to install two Pano cameras at Park Point in partnership with Mesa Verde National Park. San Miguel noted its cameras have already enabled early response. Pitkin County is reportedly developing legislation for statewide Pano funding; Proposition 137 on the November ballot would direct sporting-goods sales tax toward wildfire prevention and watershed restoration.\n\nSan Miguel County reported an 870-unit housing deficit projected to exceed 1,000 units by 2030. A citizen stakeholder group has completed a package of land-use code changes for planning commission and commissioner review. The county also adopted the Colorado model low-energy and carbon building code. A CDOT partnership at the Draco shop site targets 12 initial workforce-housing units, expandable to 46 if a wastewater plant is built. The county is re-advertising for a planning director after the first round yielded no suitable hire.\n\nLa Plata County updated two Urban Renewal Authority projects: up to 135 housing units with a childcare facility on Florida Road, and a redevelopment study of the Durango Mall area. A Region 9 broadband grant of $823,000 was approved for the Wolf Creek fiber project, adding redundant connectivity for Archuleta County. La Plata and Archuleta counties jointly filed a complaint with the PUC over repeated fiber cuts by Lumen Technologies that knock out 911 services.\n\nState Representative Stewart highlighted a new treatment-in-place law allowing EMS reimbursement under Medicaid without hospital transport, effective January 1, 2027, with commercial-plan expansion under study. Senator Hickenlooper's office flagged the Fix Our Forest Act (passed Senate committee), the 340B rural hospital prescription drug bill, and concern over a proposed OMB rule that would let agencies terminate federal grants without notice. The group agreed by consensus to extend standing invitations to the Southern Ute Indian Council and Ute Mountain Ute Tribe for future 5x5 meetings.",
    votes: [],
    videoUrl: "https://www.youtube.com/watch?v=wPoEdes-hkU"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-09-24",
    title: "Planning & Zoning — Sep 24, 2026",
    recap: "The commission held a work session on a proposed Telluride R-1 School District employee housing project at the northwest corner of the Telluride Middle-High School site (725 West Colorado). The IGA between the town and the school district, already executed and effective, frames P&Z's review as limited to density, parking, and traffic. The proposal calls for four duplex buildings — eight one-bedroom units on a 0.91-acre site — which is within both the IGA's cap of ten units and the zone district's density limits. Staff noted that converting existing commuter parking spaces to resident parking produces no net parking loss and no added traffic.\n\nThe Shandoka Lot preliminary PUD public hearing was continued to the October 22, 2026 P&Z meeting at staff's request due to staff capacity.\n\nThe commission continued its work session on potential amendments to land use code sections 3-502 and 3-505 (landscaping and tree removal). Staff presented a peer-review of Aspen, Crested Butte, Boulder, and Breckenridge codes. Discussion centered on protection zones, damage definitions, replacement standards, and enforcement. The commission directed staff to convene a small working group — including arborists, a HARC member, and public works representation — to identify specific code problems before a draft amendment comes forward, likely in November.",
    votes: [{"item":"Shandoka Lot preliminary PUD — continued to Oct 22","outcome":"Continued","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=B2bYEedrpbo"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-09-23",
    title: "San Miguel County BOCC — Sep 23, 2026",
    recap: "Commissioners voted to direct staff to budget $700,000 as the county's share of the Lawson Hill intercept lot bike-path connector trail, contingent on the Lawson Hill POA board matching roughly $700,000. The project's low bid came in near $2 million — about double the original estimate — but the CDOT grant funding ($740,000) requires ADA-compliant design, making a cheaper rustic alternative essentially cost the same without the grant.\n\nThe board adopted the 2024 International Codes and Colorado Model Low Energy and Carbon Code (LEC) by resolution, with planning-commission amendments but setting the \"large home\" threshold at 4,000 square feet rather than the planning commission's 3,600 or the state's 5,000.\n\nA letter of support for Rural Homes in assisting Mountain Village with a CDOLA Local Land Planning Capacity Grant was approved unanimously.\n\nThe board reviewed 2027 nonprofit funding requests totaling roughly $296,000 and provisionally allocated approximately $241,000, with three organizations (Telluride Historical Museum, Telluride Institute science lab, Telluride Junior Nordic) held for further discussion. A $15,000 contingency reserve replaced the prior $20,000 buffer.",
    votes: [{"item":"Budget $700K for Lawson Hill bike-path connector","outcome":"Passed","tally":"3-0"}, {"item":"Adopt 2024 I-Codes and LEC (large home = 4,000 sq ft)","outcome":"Passed","tally":"3-0"}, {"item":"Letter of support for Rural Homes/Mountain Village CDOLA grant","outcome":"Passed","tally":"3-0"}],
    videoUrl: "https://www.youtube.com/watch?v=ewp7KVhoj-s"
  },
  {
    sourceKey: "ouray",
    sourceLabel: "Ouray County",
    date: "2026-09-23",
    title: "BOCC Budget Work Session — Sep 23, 2026",
    recap: "The Board held its first 2026–27 budget work session, aiming to identify roughly $1.5 million in general-fund reductions. No formal votes were taken; commissioners gave direction to staff for a preliminary budget due October 13 and a final adoption December 8.\n\nKey directional outcomes: the County Attorney's office outside-legal-services line was set at $18,000 (down from $27,000); the Fairgrounds budget was accepted as presented, with staff projecting the facility could break even in 2027; the Building & Facilities and Courthouse Security budgets were held at 2026 levels with no cuts identified; the Emergency Management budget was accepted with a direction to seek $14,000 each from the City of Ouray and Town of Ridgway (up from $5,000 each) under the annual MOU; and the Vegetation Management budget was accepted with the second seasonal position eliminated.\n\nThe Sheriff's Office discussion was deferred — commissioners lacked the revenue data needed to evaluate the department's position. A follow-up work session was scheduled for the morning of October 6, after a joint city-county meeting on October 5.\n\nCommissioners directed staff to prepare a resolution dissolving the Pinon Local Improvement District and sweeping its roughly $224,000 surplus to offset Sheriff's Office expenditures. Outside contributions to EcoAction Partners, West Region Wildfire Council, UWP, and CAIC were each reduced to $100. A 15% reduction placeholder of approximately $34,400 was set for the District Attorney's budget. Staff reported that confirmed cuts so far total roughly $400,000, with the Pinon LID sweep bringing the running total to an estimated $624,000 of the $1.5 million target.",
    votes: [],
    videoUrl: "https://vimeo.com/1231717718"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-09-22",
    title: "Town Council — Sep 22, 2026",
    recap: "Council unanimously approved a resolution converting two Feno2 affordable housing units (215 East Colorado Avenue, units 1A and 2A) from town-constructed units to employee dwelling units, removing the maximum sale price cap. The Telluride Housing Authority board then approved the same conversion on its end, as required by the dual-beneficiary deed restriction structure.\n\nTHA also approved a policy statement setting 0% rent increases for 2027 rental rates, and extended the waitlist policy suspension through January 31, 2027, pending results of a third-party policy review.\n\nOn second reading, council unanimously authorized the sale of three affordable units: Spruce House unit H (226 East Pacific Ave) and both Feno2 units (1A and 2A). Sale timelines and lottery details will be worked out at the October 7 THA subcommittee meeting.\n\nCouncil approved on first reading an ethics code amendment removing the phrase \"above reproach\" and replacing it with specific conduct expectations — with a floor amendment dropping \"profanity\" in favor of language focused on civility and respect. Second reading is set for October 6.",
    votes: [{"item":"Resolution: convert Feno2 units 1A & 2A to EDUs (Council)","outcome":"Passed","tally":"7-0"}, {"item":"Resolution: convert Feno2 units 1A & 2A to EDUs (THA)","outcome":"Passed","tally":"7-0"}, {"item":"Policy statement: 0% rent increase for 2027","outcome":"Passed","tally":"7-0"}, {"item":"Policy statement: extend waitlist suspension to Jan 31, 2027","outcome":"Passed","tally":"7-0"}, {"item":"Ordinance 2nd reading: sale of Spruce House unit H","outcome":"Passed","tally":"7-0"}, {"item":"Ordinance 2nd reading: sale of Feno2 unit 1A","outcome":"Passed","tally":"7-0"}, {"item":"Ordinance 2nd reading: sale of Feno2 unit 2A","outcome":"Passed","tally":"7-0"}, {"item":"Ordinance 1st reading: ethics code conduct amendment","outcome":"Passed","tally":"7-0"}],
    videoUrl: "https://www.youtube.com/watch?v=M6Gkc6D0qTw"
  },
  {
    sourceKey: "ouray",
    sourceLabel: "Ouray County",
    date: "2026-09-22",
    title: "Ouray County BOCC — Sep 22, 2026",
    recap: "The board approved a $145,000 supplemental grant amendment for the regional affordable housing Local Planning Capacity Grant, extending the agreement through October 2028 with no additional local match required. It also authorized the county's signature on a GOCO grant agreement with Trust for Land Restoration for the Silver Mountain Mine Property Acquisition — a roughly 100-acre parcel the county can secure for about $10,000 in Conservation Trust funds against nearly $400,000 in grant money.\n\nThe board approved cancellation of four software contracts (items 1, 3, 4, and 5 from a five-item list), preserving the Tyler Host Reporting Services needed for financial data backups, saving an estimated $30,000 in the 2027 budget. It also approved waivers of the active-rental requirement for all county short-term rentals for 2026, citing broad impacts from the Gold Mountain fire; 2027 cases will be handled individually.\n\nA public hearing resulted in unanimous approval of a special use permit amendment for a restaurant expansion at 35 Hotchkiss Avenue in Kelowna, with a four-year staff-renewal term and added conditions on parking lot access from Highway 550 and cooperation on the election drop box.\n\nOther unanimous actions: a DHSEM intergovernmental grant agreement covering 75% of the county's 25% EWP match; adoption of Resolution 2026-23 replacing the State Wildfire Code (effective September 24) to close a 35-acre exemption loophole and restore PUD/subdivision language; ratification of a LEAP MOU with Goodwill Colorado; a therapeutic-services purchase agreement for child welfare; appointment of Lexi Marr to the County Fair Board through October 2028; and a fourth extension of the emergency disaster declaration. The board deferred action on a veteran medical transportation IGA and new position with San Miguel County, directing staff to renegotiate terms given the county's budget constraints. Direction was given to opt in to the 2027–29 Proposition 123 affordable housing cycle with an 18-unit regional commitment.",
    votes: [{"item":"Expenditures — consent agenda","outcome":"Passed","tally":""}, {"item":"Domestic Violence Awareness Month proclamation","outcome":"Passed","tally":""}, {"item":"Local Planning Capacity Grant amendment ($145k)","outcome":"Passed","tally":""}, {"item":"GOCO/TLR Silver Mountain Mine grant agreement","outcome":"Passed","tally":""}, {"item":"Contract cancellations (items 1,3,4,5) — ~$30k savings","outcome":"Passed","tally":""}, {"item":"Lexi Marr appointed to County Fair Board","outcome":"Passed","tally":""}, {"item":"DFPC Assumption of Control form","outcome":"Passed","tally":""}, {"item":"Conditional letter of intent — gravel pit shared access","outcome":"Passed","tally":""}],
    videoUrl: "https://vimeo.com/1231715111"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2026-09-21",
    title: "Gondola Advisory Committee (SMART) — Sep 21, 2026",
    recap: "The committee spent most of the meeting workshopping how to present the federal versus locally funded gondola comparison to the Leadership Committee meeting the following week. The core debate: whether to lead with an apples-to-apples same-scope cost comparison (federal vs. local funding, identical project) before showing a scaled-down baseline project, or to present both simultaneously. Members pushed back on the current presentation order, and the project team agreed to restructure it — starting with the cost delta of pursuing the federal CIG program, then showing trade-offs of scope reductions without assigning a fully defined alternative project.\n\nThe group landed on a draft recommendation to leadership: continue pursuing the CIG federal funding pathway, given the potential for roughly $70 million in grant funding, while acknowledging that a gondola has never been funded through the program. A second bullet directing further definition of a baseline project was dropped from the recommendation. The committee also noted the Buy America compliance memo is expected to be submitted to the FTA in October, and structural condition assessment reports are due by year-end.",
    votes: [],
    videoUrl: "https://www.youtube.com/watch?v=4_CJClKqOWM"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-09-19",
    title: "HARC — Sep 19, 2026",
    recap: "HARC held a work session on a proposed new municipal building at 113 West Columbia (Rebecca Hall), where the town is seeking to demolish the existing structure and replace it with a new Marshals Department facility. Commissioners offered extensive feedback: concerns included the three-story south facade at pedestrian scale, the building projecting beyond the adjacent historic Miners Union Hospital, excessive brick competing with that landmark, shallow shed-roof slopes, dormer size, garage-door visibility, and insufficient setback from the Miners Union. No vote was taken; the work session is a preliminary step before a formal application.\n\nHARC approved a three-year extension of Certificate of Appropriateness #10263 for the Phoenix Market project at 221 West Colorado, and the HARC chair recommended that Town Council grant a matching extension of the associated vested property rights, citing high construction costs, interest rates, and contractor availability.\n\nHARC approved a small-scale CA amendment for a residence at 845 Primrose Lane, with conditions including more stone on the east elevation at the garage level and reduced transom glazing on the east facade at the second level.\n\nHARC approved a final large-scale new-construction application at 208 South Fur with eight conditions, including reverting to the original arborist-report language for a mature spruce on the neighboring property, adjusting facade references in two conditions, and reducing third-level sliding-door glazing panels from four to six three-foot panels.\n\nHARC approved a small-scale new-construction application at 461 Dakota Avenue with four conditions, including further contouring the site to reduce retaining walls and restore natural topography, a revised lighting plan, voiding the prior CA, and reducing concentrated glazing on the south and north elevations.\n\nHARC approved a small-scale new-construction application at 734 Primrose Lane with three conditions, replacing a staff condition on deck massing with a requirement to eliminate or replace corrugated metal cladding on the south and west facades with a code-compliant material.",
    votes: [{"item":"Phoenix Market COA #10263 — 3-yr extension","outcome":"Passed","tally":""}, {"item":"Phoenix Market vested rights — recommend to Council","outcome":"Passed","tally":""}, {"item":"845 Primrose Ln — small-scale CA amendment","outcome":"Passed","tally":"4-1"}, {"item":"208 South Fur �� final large-scale new construction","outcome":"Passed","tally":""}, {"item":"208 South Fur — amend 2021 development agreement","outcome":"Passed","tally":""}, {"item":"461 Dakota Ave — small-scale new construction","outcome":"Passed","tally":""}, {"item":"734 Primrose Ln — small-scale new construction","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=cuSYCwY9lMA"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-09-17",
    title: "Mountain Village Town Council — Sep 17, 2026",
    recap: "Council approved two proclamations: one designating September 2026 as Suicide Prevention Month, and a second — added from the dais after a resident's comment — proclaiming September 11th as Patriot Day and Day of Remembrance.\n\nOn the consent agenda, minutes and the Telluride Foundation agency funding agreement passed without discussion. An improvement and maintenance agreement with the Cortina Land Condominium Owners Association — settling a dispute over road and utility responsibility — was pulled for discussion and passed 5-1. Winter parking policies and rates were approved unchanged from last year.\n\nJennifer Vogel was appointed to a four-year term on the Telluride Regional Airport Authority through September 2030. Patrick Latcham was appointed as the TMVOA representative to the Plaza Vending Committee.\n\nCouncil passed second reading of an ordinance amending the municipal code governing the Public Art Commission, moving operational details from code into bylaws. A companion resolution adopting those bylaws — replacing a staff seat with a business-community appointee — also passed.\n\nTelski's conditional use permit for a temporary food truck and outdoor seating at OSP-35-C (the Big Billy's meadow area) was approved for one ski season, expiring April 4, 2027, with conditions: regular snow removal, maintenance in a clean and attractive condition, no tent structure, and a long-term plan presented to council upon expiration. Council sentiment leaned toward the improvement for ski school children but was broadly skeptical of the tent and food-truck aesthetic.\n\nA first reading passed on an ordinance amending housing code sections 16.01 and 16.02 to replace fixed fee amounts with a reference to the annually adopted MVHA fee schedule; a public hearing was set for October 15.\n\nDesign Workshop presented three conceptual designs for pond plaza improvements. Council provided direction favoring elements from multiple concepts — particularly stairs to the water's edge, wetland enhancement, snow melt, and integration with Four Seasons retail — and supported expanding the scope to include the adjacent conference center plaza. No vote was taken; staff will develop a preferred alternative and bring a formal resolution to initiate the entitlement process.\n\nThe Telluride Tourism Board presented a contract-renewal update. The existing three-year agreement auto-renews October 1; council directed staff to place an agenda item at a special meeting to extend the deadline, with a goal of voting on a new multi-year agreement by the October 15 meeting.\n\nA draft 2027 budget was presented at a high level as required by the town charter. Revenues are projected up roughly 8.6% excluding joint-project contributions; operating expenses up about 2.4%. The 2026 general fund swung from an $880,000 projected deficit to an estimated $390,000 surplus. A detailed budget presentation, including a new ten-year capital plan, is scheduled for October 8.",
    votes: [{"item":"Suicide Prevention Month proclamation","outcome":"Passed","tally":""}, {"item":"Patriot Day / 9-11 proclamation","outcome":"Passed","tally":""}, {"item":"Consent agenda items A, B, E (minutes + Telluride Foundation agreement)","outcome":"Passed","tally":""}, {"item":"Cortina Land COA maintenance agreement","outcome":"Passed","tally":"5-1"}, {"item":"Winter 2026-27 parking policies and rates","outcome":"Passed","tally":""}, {"item":"Jennifer Vogel appointment to TRAA (4-year term)","outcome":"Passed","tally":""}, {"item":"Patrick Latcham appointment to Plaza Vending Committee","outcome":"Passed","tally":""}, {"item":"Ordinance amending Ch. 2.18 — Public Art Commission (2nd reading)","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/cccbf5e1-eca4-4a46-b8b3-2ee4452ed273"
  },
  {
    sourceKey: "rico",
    sourceLabel: "Rico",
    date: "2026-09-17",
    title: "Rico Board of Trustees — Sep 17, 2026",
    recap: "The board approved a revocable license and operating plan agreement with the Rico Trails Alliance for the Rio Grande Southern River Trail North, covering trail construction, bridge maintenance, insurance, and periodic inspection reimbursements. The vote was 5-1, with one trustee voting no.\n\nA liquor license renewal for Boulder City Mixology LLC (Enterprise Bar and Grill) was approved unanimously. The mayor recused himself due to a planned future event with the licensee.\n\nThe board passed first readings of three ordinances repealing outdated local laws: Ordinance 2026-10 (town warrants), Ordinance 2026-11 (old firehouse lease), and Ordinance 2026-12 (temporary sidewalk service area permits). All passed 6-0. The sidewalk ordinance repeal drew discussion about liquor license boundaries and state highway jurisdiction; staff will research further before the second reading.\n\nA road erosion control access agreement was approved 6-0, allowing a contractor to begin mitigation work on town roads. Staff also briefed the board on plans to open investment accounts for the parks and sewer funds to capture higher interest returns. A special budget hearing was scheduled for Monday, September 28 at 6:30 p.m. The board voted to enter executive session to discuss a potential property transfer for road access to the north Argentine neighborhood.",
    votes: [{"item":"RGS River Trail North license & operating plan","outcome":"Passed","tally":"5-1"}, {"item":"Liquor license renewal — Enterprise Bar and Grill","outcome":"Passed","tally":""}, {"item":"First reading — Ordinance 2026-10 (town warrants)","outcome":"Passed","tally":"6-0"}, {"item":"First reading — Ordinance 2026-11 (firehouse lease)","outcome":"Passed","tally":"6-0"}, {"item":"First reading — Ordinance 2026-12 (sidewalk permits)","outcome":"Passed","tally":"6-0"}, {"item":"Road erosion control access agreement","outcome":"Passed","tally":"6-0"}],
    videoUrl: "https://www.youtube.com/watch?v=8RfRG5-CKhs"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-09-16",
    title: "Board of County Commissioners — Sep 16, 2026",
    recap: "Commissioners took opposed positions on Amendment 81 (law enforcement/ICE communication), citing Sheriff Kovalt's memo that it circumvents existing statute, is vague, and raises due process concerns. On Amendment 86 (congressional redistricting), commissioners took no position, viewing it as redundant with existing safeguards.\n\nCommissioners approved a memorandum of understanding with the Town of Mountain Village and the Ridge at Telluride HOA clarifying that the 1999 Coonskin viewplane restriction uses a continuously sloped rather than stepped interpretation — with staff authorized to finalize details.\n\nThe 2025 county audit received a clean (unmodified) opinion on financial statements and federal single-audit compliance. Auditors flagged best-practice recommendations around communication between the finance and treasurer's offices, including joint reconciliation schedules and cross-training.\n\nA housing authority exception was approved for a deed-restricted property owner to rent his unit to qualified employees for another year, with conditions carried forward from the prior agreement plus a new prohibition on subleasing. The 2024 International Building Code and Low Energy Code adoption was continued to September 23. An IGA with Ouray County for veterans medical transportation was approved, as was a new part-time driver position to support the program. A year-round 32-hour fairgrounds maintenance position was also approved. Commissioners directed staff to update a resolution raising the assessor's authority to settle abatements to $20,000 (from $10,000) per new state law.",
    votes: [{"item":"MOU with Mountain Village on viewplane interpretation","outcome":"Passed","tally":"3-0"}, {"item":"Housing exception — David Whitlaw, annual leave","outcome":"Passed","tally":"3-0"}, {"item":"Continue 2024 IBC/Low Energy Code to Sep 23","outcome":"Continued","tally":"3-0"}, {"item":"IGA with Ouray County — veterans transportation","outcome":"Passed","tally":"3-0"}, {"item":"New veteran transportation driver position","outcome":"Passed","tally":"3-0"}, {"item":"New 32-hr year-round fairgrounds maintenance position","outcome":"Passed","tally":"3-0"}],
    videoUrl: "https://www.youtube.com/watch?v=VR6L_qdCyz4"
  },
  {
    sourceKey: "ridgway",
    sourceLabel: "Town of Ridgway",
    date: "2026-09-16",
    title: "Planning Commission — Sep 16, 2026",
    recap: "The commission approved two linked applications for the Riverbend Town Homes project on Liddell Drive. A site plan for a five-unit, three-story townhome development was recommended to town council unanimously, with conditions including recordation of a 20-foot drainage and utility easement, approval of the related amended plat, and a revised geotech report before any building permit. The commission also unanimously approved a conditional use permit — within its own authority — for the building's size in the historic business zone.\n\nA companion amended plat for nearby parcels in the Riverview Business Park subdivision was recommended unanimously to town council. The plat vacates two existing 10-foot drainage easements that dead-end at a neighboring property line and replaces them with a new 20-foot easement connecting to the Uncompahgre River, establishing a public stormwater outfall that could eventually serve a broader drainage problem area.\n\nA third item — an amended plat and PUD amendment for Lena Street Commons — was continued to October 21 at the applicant's request.",
    votes: [{"item":"Riverbend Town Homes site plan — recommend to council","outcome":"Passed","tally":""}, {"item":"Riverbend Town Homes conditional use permit","outcome":"Passed","tally":""}, {"item":"Amended plat, Riverview Business Park — recommend to council","outcome":"Passed","tally":""}, {"item":"Lena Street Commons amended plat/PUD — continued to Oct 21","outcome":"Continued","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=A2zrmObL01E"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-09-15",
    title: "SSR (Strategic Stakeholder Roundtable) — Sep 15, 2026",
    recap: "The group's eighth meeting focused on proposed land use code changes aimed at making affordable and workforce housing easier to build in San Miguel County. Staff walked through previously discussed items — revised minimum lot sizes (2 acres for low density, half-acre for medium density, no minimum for high density), reduced building setbacks from 12.5 to 10 feet, streamlined one- and two-step review tiers for projects with significant deed restrictions, and expanded ADU and caretaker unit allowances.\n\nThe bulk of the meeting centered on the Community Housing (CH) zone. The central question was whether to set a unit cap above which a project would require the full five-step PUD process. After extended discussion, voting members reached a rough consensus — though not the full 70% supermajority — around 175 units as that trigger, with one member dissenting in favor of a higher cap. Staff noted the recommendation is nonbinding and will be passed to the Planning Commission and Board of County Commissioners.\n\nThe group also flagged two items for future meetings: whether to raise the 30% housing mitigation requirement for high-density free-market development (which may require a new linkage study), and whether the September 30th impact mitigation fee session could open that conversation.",
    votes: [{"item":"Cap on CH zone units before PUD required","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=DsJdIBnDlME"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-09-10",
    title: "San Miguel County Planning Commission — Sep 10, 2026",
    recap: "The commission worked through three land use code amendments, each recommended to the BOCC by unanimous vote.\n\nForestry Practices (new Section 6-4): Adds a regulatory framework focused on surface disturbance rather than board feet. Key thresholds: activities under 1.5 acres are exempt; 1.5–80 acres is minor (administrative); over 80 acres is major (two-step Planning Commission/BOCC review). Qualifying wildfire mitigation work done under West Region Wildfire Council or Colorado State Forest Service operates under a general permit. The commission added language on aerial resources (replacing \"aerial extraction\"), clarified streamside management zone buffers, and required emergency preparedness plans to explicitly address red flag warnings and fire restrictions.\n\nOil & Gas Operations (new Section 6-5): Replaces existing Section 5-26. All operations move to two-step review. Written notice to neighbors increased from 20 to 30 days. A 500-foot riparian/water-body buffer was added. Visual quality language was amended to require no adverse road impacts.\n\nDeep Geothermal Operations (new Section 6-6): Entirely new regulations. Two-step review required. Residential setback set at 1,000 feet (up from a draft 500 feet), with a 500-foot buffer added for riparian areas. Continuous seismic monitoring required for injection wells. A related amendment broadens the data-center renewable-energy provision to cover all Article 6 energy sources, not just solar.",
    votes: [{"item":"Forestry Practices code amendment (Sec 6-4)","outcome":"Passed","tally":"5-0"}, {"item":"Oil & Gas Operations code amendment (Sec 6-5)","outcome":"Passed","tally":"5-0"}, {"item":"Deep Geothermal Operations code amendment (Sec 6-6)","outcome":"Passed","tally":"5-0"}],
    videoUrl: "https://www.youtube.com/watch?v=7ZuqrWyORbE"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2026-09-10",
    title: "SMART Board of Directors — Sep 10, 2026",
    recap: "At its September 10, 2026 regular meeting, the SMART Board accepted the FY25 financial audit report, which contained no findings, and noted that the auditor reviewed the agency's first-year 3A sales tax revenue allocations without concern. The Board also selected PFM Asset Management as SMART's investment advisor and approved joining the CSIP Investment Pool to better manage the agency's growing reserves.\n\nThe Board spent significant time on FY27 budget development, directing staff to refine how overhead costs are allocated between the operating and gondola funds before presenting a revised draft in October. Staff also updated the Board on gondola project activities — including a structural analysis, Buy America compliance, and the development of a 2027 cost-sharing intergovernmental agreement — as well as proposed off-season transit schedule changes and potential cost-sharing with other jurisdictions to expand the Montrose Route. A brief executive session on personnel matters closed out the meeting.",
    votes: [{"item":"Resolution 2026-19 — FY25 Financials Audit Report and Acceptance","outcome":"Passed","tally":"7-0"}, {"item":"Resolution 2026-20 — Selection of PFM Asset Management for Investment Advisory Services and Approval of Entry into CSIP Investment Pool","outcome":"Passed","tally":"7-0"}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Meeting-Packet_October-8th-2026.pdf#minutes-2026-09-10",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Meeting-Packet_October-8th-2026.pdf"
  },
  {
    sourceKey: "ridgway",
    sourceLabel: "Town of Ridgway",
    date: "2026-09-09",
    title: "Ridgway Town Council — Sep 9, 2026",
    recap: "Council unanimously approved a proclamation declaring September 2026 National Suicide Prevention Awareness Month. Two community events were approved: a parking-lot sale at the library on October 10th and a trunk-or-treat event at the same location on October 30th.\n\nTwo applicants were appointed to the Sustainability Advisory Board, filling vacancies left by three departing members. The board now has five members, still below its seven-member cap.\n\nCouncil authorized staff to issue an RFP for a consultant to develop 100% construction-level documents for the Ridgway Athletic Park Bike Park, drawing on $125,000 in previously earmarked athletic-park reserves. The move is aimed at making the coalition's application for a GO Colorado grant competitive.\n\nA contract with Surf Structures LLC (not to exceed $50,000) was approved for post-office-area sidewalk and Clinton Street valley-pan repairs, with Mesa Concrete as a named backup. Council also awarded a professional-services agreement to 2757 Design Co. to develop four pre-approved ADU plan sets, largely offset by a DOLA grant leaving the town's share just over $7,000.\n\nThe revised Marshal's Office overtime policy — lowering the overtime threshold from 86 to 80 hours in a 14-day pay period — was adopted. Resolution 26-07 formally accepted completion of the ductile-iron pipe replacement project. Stage Two fire restrictions were rescinded in favor of Stage One, and mandatory water restrictions were lifted entirely.",
    votes: [{"item":"Suicide Prevention Awareness Month proclamation","outcome":"Passed","tally":""}, {"item":"Library parking lot use — Oct 10 community sale","outcome":"Passed","tally":""}, {"item":"Sustainability Advisory Board appointments","outcome":"Passed","tally":""}, {"item":"Award ADU plans contract to 2757 Design Co.","outcome":"Passed","tally":""}, {"item":"Sidewalk/valley-pan repairs — Surf Structures LLC","outcome":"Passed","tally":""}, {"item":"Library parking lot use — Oct 30 trunk-or-treat","outcome":"Passed","tally":""}, {"item":"Authorize RFP for Bike Park construction docs","outcome":"Passed","tally":""}, {"item":"Revised Marshal's Office overtime policy","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=O0WD-MM9NfQ"
  },
  {
    sourceKey: "ouray",
    sourceLabel: "Ouray County",
    date: "2026-09-09",
    title: "Ouray County BOCC — Sep 9, 2026",
    recap: "The board held a work session with Rural Homes nonprofit developer Paul Nager on the status of Waterview Homes Phase 2 in Ouray. Phase 1's 21 homes are fully occupied, including two units operating as licensed home-based childcare centers — both reported successful. Phase 2 is platted for roughly 42 units but faces several hurdles: a $1.9 million state loan due July 2027, a pending $1.4 million congressional-directed HUD grant whose terms are not yet finalized, and the need for new city water and sewer capacity. Next steps include a community/city work session to assess rental vs. ownership mix and market absorption.\n\nThe board then received a detailed budget overview from Finance Director Jason, projecting a roughly $1.5 million general fund structural deficit for 2027 — about 15% of general fund spending. Personnel represents approximately 70% of general fund expenditures. Department heads' combined proposed cuts reached only about $80,000, or 3% of operating costs. Options discussed included reducing hours from 40 to 36 for applicable employees (~$275,000 savings), furlough days tied to the 13 county holidays (~$260,000), a 1% merit bonus elimination (~$43,000), retirement contribution reductions (~$45,000–50,000 per percentage point), and benefit plan analysis. Staff and commissioners acknowledged that reduction in force remains a likely outcome.\n\nCommissioners agreed on a budget process: department-by-department work sessions on September 23rd and a special session September 29th to set top-line department allocations, a preliminary budget presentation October 13th, and budget adoption targeted for December 8th.\n\nIn admin reports, County Manager Mendez announced the hire of Henry Mitchell as the county's new Recovery Manager, beginning September 28th. A TABOR notice for the November disaster sales tax ballot measure is active; pro/con statements are due to the county manager by noon September 18th.",
    votes: [],
    videoUrl: "https://vimeo.com/1225421786"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-09-09",
    title: "Board of County Commissioners — Sep 9, 2026",
    recap: "Commissioners reviewed Colorado's November ballot measures and staked out positions. They agreed to oppose the constitutional right to natural gas (formerly Initiative 177), oppose the income tax rate cap, support the graduated income tax amendment (Amendment 87), support the TABOR revenue cap increase for K-12 education (Prop NN), and oppose the mandatory life-without-parole sentencing for human trafficking of a minor — taking an abstain position on the latter instead. Commissioners also agreed to oppose Amendment 84 (mail ballot ID requirement), oppose the constitutional right to hunt and fish, and oppose Prop 132 (mandatory fentanyl sentencing), with Sheriff Kovalt detailing the unfunded-mandate burden on rural jails. Amendment 85 (plain-language ballot requirement) drew initial interest but ended in an oppose position after staff flagged conflicts with existing constitutional ballot language. Amendment 81 (law enforcement/federal immigration communication) was held pending the sheriff's further research.\n\nCommissioners, sitting as the San Miguel County Housing Authority, approved Resolution 2026-34 amending the area median income limitations for certain Pinion Park deed-restricted properties — raising qualifying units from 80% AMI to 100% AMI, with the third \"whereas\" clause corrected to reflect AMI limits ranging from 80% to 180%.\n\nThe board held a lengthy work session on potential amendments to the county's deed-restriction covenant. Commissioners coalesced around a 4% annual appreciation cap (excluding Lawson Hill due to HOA declaration conflicts), dropping the \"subject to market forces\" language, maintaining the 1,200-hour employment standard, removing the option-to-purchase provision in favor of ensuring deed restrictions survive foreclosure via recording-order instructions, and tightening trust/estate provisions. Questions around qualifying income and remote workers were tabled for a follow-up session by end of October.\n\nOn staffing and capital matters, the county manager reported the Illium housing project (five sheriff's office units) came in at a $3.3 million GMP — roughly $1 million over initial estimates — and the project will be rebid rather than contracted at current figures. A new parks and open space manager, JD Wise, was hired and starts October 19. The planning director search was relaunched after the first round of interviews did not yield a hire.",
    votes: [{"item":"Consent agenda","outcome":"Passed","tally":"3-0"}, {"item":"Resolution 2026-34: Pinion Park AMI limit change (80% to 100%)","outcome":"Passed","tally":"3-0"}, {"item":"Appoint Commissioner Gleason as CCI alternate for 2027 legislative priorities vote","outcome":"Passed","tally":"3-0"}],
    videoUrl: "https://www.youtube.com/watch?v=i1grtO2SwzE"
  },
  {
    sourceKey: "ouray",
    sourceLabel: "Ouray County",
    date: "2026-09-08",
    title: "Ouray County BOCC — Sep 8, 2026",
    recap: "The board approved expenditures including a $403,000-plus Haynes excavation invoice and a $221,000 ambulance purchase, contingent on passage of the budget amendment later in the session. A proclamation declaring September 2026 Suicide Prevention Awareness Month was adopted unanimously.\n\nThe board authorized a special event permit for a Chevrolet commercial film shoot on County Road 361 on September 18th — with County Road 20 removed from the original request — contingent on approval from the Forest Service, Ouray County Sheriff's Office, and State Patrol. The board unanimously authorized the county manager, county attorney, and sheriff to continue negotiating and finalize an assumption-of-control form for the Gold Mountain Fire, with the chair's eventual signature subject to ratification.\n\nCommissioners approved proceeding with an IGA for functional consolidation of Ouray County EMS with the Ridgway Fire Protection District for 2027. A hazardous tree removal at Top of the Pines campground and an election services agreement with the Regional Service Authority were approved. The board also approved a support letter for the Blue Lakes fee proposal, attaching the county's 2023 comments for reference.\n\nThe assessor's office received authorization to issue an RFP for new CAMA software in 2026, using savings from an unfilled staff position. Two Road and Bridge mechanic vacancies were approved for refilling; Public Health was approved to replace a full-time administrative position with a 24-hour part-time role. A public hearing resulted in unanimous approval of Resolution 2026-21, a supplemental budget amendment for emergency-related expenditures, with a $50,000 transfer from the Pinion Special Assessment account struck pending resolution of a local improvement district dissolution. Resolution 2026-22, repealing Section 16 of the Land Use Code (wildfire regulations, now adopted by reference), passed unanimously.",
    votes: [{"item":"Expenditures approval (contingent on budget amendment)","outcome":"Passed","tally":""}, {"item":"Proclamation 2026-13: Suicide Prevention Awareness Month","outcome":"Passed","tally":""}, {"item":"Special event permit — commercial film shoot, CR 361, Sep 18","outcome":"Passed","tally":""}, {"item":"IGA authorization: EMS / Ridgway Fire functional consolidation","outcome":"Passed","tally":""}, {"item":"Hazardous tree removal — Top of the Pines","outcome":"Passed","tally":""}, {"item":"Election services agreement — RSA","outcome":"Passed","tally":""}, {"item":"Blue Lakes fee proposal support letter w/ 2023 attachment","outcome":"Passed","tally":""}, {"item":"Gold Mountain Fire assumption-of-control negotiation authorization","outcome":"Passed","tally":""}],
    videoUrl: "https://vimeo.com/1225420433"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-09-03",
    title: "Design Review Board — Sep 3, 2026",
    recap: "The DRB recommended approval to Town Council of a conditional use permit for a temporary food truck, tent, and outdoor seating at the Meadows base area (332 Adams Ranch Road), operated by Telluride Ski & Golf. Board members trimmed the requested three-year term down to cover only the 2026–27 ski season, citing concern over the net loss of roughly 200 indoor seats at Big Billy's. The vote was unanimous.\n\nThe board approved a general easement encroachment at 4140 Cortina Drive for after-the-fact soil nail and mesh slope stabilization installed during construction, with conditions including restoration to original grade and a requirement to return for any future retaining wall.\n\nFinal architecture review was approved for a new single-family detached condominium on Lot AR-54 Adams Way, with the board adding a condition that the roof eave be pulled out of the general easement and requiring fire marshal sign-off on the steep driveway grade. One member dissented.\n\nFinal architecture review was also approved for a new single-family home on Lot 164-B1R San Joaquin Road. Key conditions include a requirement that the applicant obtain and record easement agreements with the adjacent property owner covering driveway access and utilities before a building permit is issued. One member dissented. A detached condominium on Lot 155-7 San Joaquin Road received unanimous final approval.\n\nThe board received an informational presentation from Design Workshop on three concept alternatives for redeveloping Pond Plaza near the Four Seasons construction site. No vote was taken; the project moves next toward a Town Council resolution and task force formation.",
    votes: [{"item":"CUP — temp food truck/tent, 332 Adams Ranch Rd","outcome":"Passed","tally":""}, {"item":"GE encroachment — 4140 Cortina Dr soil nails","outcome":"Passed","tally":""}, {"item":"Final arch review — Lot AR-54 Adams Way","outcome":"Passed","tally":""}, {"item":"Final arch review — Lot 164-B1R San Joaquin Rd","outcome":"Passed","tally":""}, {"item":"Final arch review — Lot 155-7 San Joaquin Rd","outcome":"Passed","tally":""}, {"item":"Continuation — Lot 224B Snowdrift Ln to Oct 1","outcome":"Passed","tally":""}, {"item":"Continuation — 306 Adams Ranch Rd to Oct 1","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/f8033e3a-ac1b-40c1-b990-3bf86a9ed677"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-09-01",
    title: "Town Council — Sep 1, 2026",
    recap: "Council received work-session updates on the comprehensive plan (phase 2 outreach planned for late September) and the gondola replacement project, including a proposed 2027 IGA budget of $6.53 million with a 30% contingency as required for FTA project-development entry. An economic analysis presented by AECOM estimated that losing the gondola could put 10–15% of visitor spending at risk.\n\nOn the 2027 affordable-housing rental rates, council directed staff to hold rents flat (scenario 2 — no AMI increase applied) rather than pass through the 9.7% HUD AMI increase, citing the difficult 2025–26 economic year for residents. One member preferred scenario 1 (full increase) on budget grounds.\n\nThe 2026 mid-year budget amendment passed on second reading. First readings authorizing sale of three town-owned units — Spruce House H and two Feno 2 units — were approved, with public hearings set for September 22. Council approved a resolution formalizing the 30-minute free parking program, unanimously approved a wildfire mitigation project at Shandoka ($63,245 from the affordable-housing fund), and approved a valley-floor management-plan amendment permitting dogs on a relocated river-trail segment near the public-works facility.\n\nAppointments: Thomas Thatcher reappointed to Parks & Recreation Commission; Jill Alon appointed to CASE (alternate); Lee Shea Betten appointed to Planning & Zoning Commission (regular seat); Bob Mather reappointed to HARC; Public Art Commission appointment tabled pending records review. The Telluride Historical Museum received a special-event liquor permit for September 10.",
    votes: [{"item":"2026 mid-year budget amendment (2nd reading)","outcome":"Passed","tally":"7-0"}, {"item":"Wildfire mitigation at Shandoka ($63,245)","outcome":"Passed","tally":"7-0"}, {"item":"Valley floor mgmt plan amendment — dogs on river trail","outcome":"Passed","tally":"7-0"}, {"item":"30-minute free parking program resolution","outcome":"Passed","tally":"7-0"}, {"item":"1st reading — sale of Spruce House Unit H","outcome":"Passed","tally":"7-0"}, {"item":"1st reading — sale of Feno 2 Unit 1A","outcome":"Passed","tally":"7-0"}, {"item":"1st reading — sale of Feno 2 Unit 2A","outcome":"Passed","tally":"7-0"}, {"item":"Appoint Thomas Thatcher, Parks & Rec Commission","outcome":"Passed","tally":"7-0"}],
    videoUrl: "https://www.youtube.com/watch?v=I1B3OGB1XzE"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-08-20",
    title: "Planning & Zoning — Aug 20, 2026",
    recap: "Two items were continued without discussion. The Telluride School District R-1 employee housing work session — proposed new construction at the middle school site — was continued to September 24, pending the town's intergovernmental agreement with the district, which awaits the school board's signature. A minor subdivision application for 238 North Pine Street was continued to October 22, with staff noting it will be recommended for withdrawal if the applicant is not ready to proceed at that meeting.\n\nThe commission held a comprehensive plan status update with consultants Logan Simpson. Phase one outreach reached roughly 480 in-person contacts and 357 questionnaire responses; top themes were housing and affordability, sustainability, and community equity. Commissioners flagged concerns about census data understating the Hispanic population, the absence of natural-hazard topics (wildfire, flood, mudslide) from phase-one findings, and the need for higher engagement numbers. The team is targeting a major community outreach push in late September through October, with a follow-up work session tentatively set for September 17.\n\nThe commission then took up a discussion on Land Use Code Section 3-505 governing tree maintenance, removal, and relocation. Two local arborists addressed the commission, raising concerns about inconsistent permitting, the lack of a clear hazard-tree definition, mitigation fees that discourage removal of genuinely dangerous trees, and staff turnover creating unpredictable reviews. Key themes included the need for a formal hazard-tree definition, a public tree inventory, streamlined site-visit protocols, and the long-term possibility of a municipal arborist position. No code amendments were adopted; next steps include a community info session for contractors on August 25 and a follow-up work session at the September 24 regular meeting.",
    votes: [{"item":"Continue R-1 employee housing work session to Sep 24","outcome":"Continued","tally":""}, {"item":"Continue 238 N Pine St minor subdivision to Oct 22","outcome":"Continued","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=owcOgLJ1Qto"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-08-20",
    title: "Mountain Village Town Council — Aug 20, 2026",
    recap: "Council approved a budget appropriation resolution covering several items: $500,000 from TMVOA for fire mitigation efforts (defensive space rebates, assessments, and dead-tree removal on vacant lots); replacement of two Mountain Munchkins vans funded through the Child Development Fund; and $200,000 for the first-ever YES Program down payment assistance application, helping a longtime local purchase a home in Placerville with a deed restriction and 4% annual price appreciation cap attached.\n\nCouncil also passed a resolution setting a 4% annual price appreciation cap for affordable housing restriction properties under municipal code section 16.02.070, aligning those units with the Meadowlark and YES Program standards.\n\nOver DRB's 5-1 recommendation for denial, council approved a conditional use permit allowing a temporary office use at the vacant Wells Fargo space (Lot 68R, Unit 1A) for up to three years — through August 20, 2029 — to house construction staff for the Four Seasons project. The approval included conditions requiring Telski to market all vacant commercial spaces publicly within 45 days and prohibiting tenants from using the 11 parking spaces directly in front of the unit. The staff-level one-year extension was removed.\n\nCouncil approved amended bylaws for the Plaza Vending Committee, replacing the staff voting seat with a TMVOA-recommended representative to be appointed by council. First reading of an ordinance making a parallel change to the Public Art Commission's composition also passed. A worker protection ordinance proposal — covering anonymous complaint portals, up-the-chain contractor liability, business license accountability, and a CEO pay-ratio fee — was presented by Thrive Community Health Network and Raíces en Fronteras; council directed staff to research a framework and return with options.",
    votes: [{"item":"Budget appropriation resolution (fire mitigation, vans, YES Program)","outcome":"Passed","tally":"6-0"}, {"item":"Resolution setting 4% price appreciation cap (16.02.070)","outcome":"Passed","tally":""}, {"item":"CUP for temporary office at Lot 68R Unit 1A (Wells Fargo space)","outcome":"Passed","tally":"5-1"}, {"item":"Resolution amending Plaza Vending Committee bylaws","outcome":"Passed","tally":""}, {"item":"First reading: ordinance amending Public Art Commission (Ch. 2.18)","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/3e38de7b-9e4f-43e3-8a96-2d5b71511d10"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-08-19",
    title: "HARC — Aug 19, 2026",
    recap: "HARC held its second work session on a proposed new county-town municipal building at 335 West Colorado. The applicant presented revisions responding to earlier feedback, including additional third-floor setbacks, simplified massing along Aspen Street, and reduced glazing. Commissioners offered eight areas for further refinement: better differentiation between the new building and the adjacent Miramonte building, increased third-floor setbacks from Colorado Avenue and Aspen Street, material changes on the west elevation, corner redesign at Aspen and Colorado, improved alley-facing windows, relief near the historic shed, more street-level perspectives, and a clearer main entry. The question of where to relocate a second historic shed — the applicant proposes a nearby county pocket park — remains unresolved; several commissioners and public commenters said it belongs on an alley.\n\nHARC then held preliminary public hearings on the Shandoka Lot redevelopment (860 Black Bear Road), a four-building mixed-use project combining affordable housing, underground parking, transit infrastructure, and neighborhood commercial uses on town-owned land. After extensive public comment — nearly universally critical of mass and scale — commissioners voted to continue both applications to October 21, 2026, with conditions requiring substantial reductions: all corners capped at two stories, elimination of the fifth floor of Building One, Building Two reduced to two stories and broken into two or three separate structures, east and west setbacks increased by at least 20 feet on each end, no unbroken three-story wall planes, revised rooftop treatment replacing the large green space with landscape islands, and completion of a hydrostatic study before the next hearing. The motion on Buildings One and Two passed 4-1; Buildings Three and Four passed 5-0, with an added condition to increase the setback on Building Three's west side for pedestrian access.\n\nFive additional applications — the Carhenge redevelopment (Buildings A–E, three separate items) and two items at 238 North Pine — were continued without discussion, Carhenge to September 30 and North Pine to November 18. Three further individual-property items were continued to the September 16 regular meeting.",
    votes: [{"item":"335 W Colorado work session (no formal vote)","outcome":"Tabled","tally":""}, {"item":"Shandoka Lot Bldgs 1&2 — continue to Oct 21","outcome":"Continued","tally":"4-1"}, {"item":"Shandoka Lot Bldgs 3&4 — continue to Oct 21","outcome":"Continued","tally":"5-0"}, {"item":"Carhenge Bldgs A-E (3 items) — continue to Sep 30","outcome":"Continued","tally":""}, {"item":"238 North Pine (2 items) — continue to Nov 18","outcome":"Continued","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=5Nuo30i3vGk"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2026-08-13",
    title: "SMART Board of Directors — Aug 13, 2026",
    recap: "The SMART Board held its August 13, 2026 regular meeting with directors from Telluride, Mountain Village, and San Miguel County. The board unanimously approved four resolutions: adopting the agenda and July 23 minutes; restructuring the Gondola Advisory Committee based on a recommendation from the Gondola Leadership Committee; reassigning general counsel Paul Taddune's professional services contract to the law firm JF AM, PLLC; and amending the FY26 Budget and Capital Spending Plan to reflect updated funding needs for gondola and bus projects.\n\nThe board also provided direction for FY27 budget development, instructing staff to assume flat sales and lodging tax revenues relative to FY26, a modest property tax increase within the statutory cap, reduced rental income, and higher grant revenue from anticipated SB230 funding. Executive Director Averill updated the board on gondola project activities — including structural analysis, Buy America compliance, FTA coordination, and vendor procurement — while Operations Director Distefano discussed potential off-season schedule modifications and facilities planning. The meeting concluded with an executive session on personnel matters.",
    votes: [{"item":"Resolution 2026-15 — Gondola Advisory Committee restructuring","outcome":"Passed","tally":""}, {"item":"Resolution 2026-16 — Assignment of Professional Services Contract to JF AM, PLLC","outcome":"Passed","tally":""}, {"item":"Resolution 2026-17 — Amendment to the FY26 Budget and Capital Spending Plan","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Meeting-Packet_September-10th-2026.pdf#minutes-2026-08-13",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Meeting-Packet_September-10th-2026.pdf"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-08-11",
    title: "Town Council — Aug 11, 2026",
    recap: "Council approved on third reading an ordinance amending the land use code to implement the Colorado Wildfire Resiliency Code (CWRC). The key revision removes tree-mitigation requirements for trees removed specifically under the CWRC. The vote was 6-1, with one dissenting vote.\n\nCouncil approved on first reading a mid-year budget amendment totaling approximately $5.4 million, covering carry-forward items from 2025 (road improvements, fleet, sewer lining) and new 2026 appropriations including costs tied to the ski patrol strike, sewer line relocates, and a wayfinding project. A public hearing for second reading was set for September 1.\n\nJohn Kirkindall was unanimously appointed to a regular seat on the Telluride Regional Airport Authority for a four-year term. Council also directed staff to pursue a FEMA flood-plane remapping project — the town's map dates to 1992 — with a placeholder to be included in the 2027 budget. Estimated cost is $225,000–$275,000 and the process is expected to take roughly two years.\n\nFor the two Feno deed-restricted units, council reached consensus via straw poll to convert them to EDUs (removing the price and income caps while retaining occupancy qualification requirements) and market them broadly, potentially through an MLS listing. The recently acquired Spruce House unit will go to a general lottery, timing to be determined by staff. A new hotel-and-restaurant liquor license for \"The Patio\" at 138 East Colorado Avenue was approved unanimously by the Liquor Licensing Authority.",
    votes: [{"item":"CWRC land use code amendments — 3rd reading","outcome":"Passed","tally":"6-1"}, {"item":"Mid-year 2026 budget amendment — 1st reading","outcome":"Passed","tally":"7-0"}, {"item":"Kirkindall appointment — Airport Authority","outcome":"Passed","tally":"7-0"}, {"item":"Liquor license — The Patio (FA Wining Pigs Bar 10)","outcome":"Passed","tally":"5-0"}],
    videoUrl: "https://www.youtube.com/watch?v=-3l48zNnbBU"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-08-10",
    title: "Intergovernmental Meeting — Aug 10, 2026",
    recap: "This joint session of the Town of Telluride, San Miguel County, Mountain Village, Norwood, and Ophir was devoted to work sessions — no formal votes were taken.\n\nRegional housing updates: Telluride's Canyonlands and Towerhouse projects (36 deed-restricted units) are on track for Q1–Q2 2027 completion. The county's Illium Valley five-unit workforce project is in trouble after preliminary bids came in above $1,200 per square foot — without land costs. The county's Deep Creek project remains conceptual at up to 35 units, pending water and wastewater confirmation.\n\nTelluride Regional Medical Center board chair provided a detailed update: Newmont has offered a 30-year lease extension on the current town site, opening a two-site path — a freestanding emergency department at Society Turn and a refurbished primary-care facility in town. A capital campaign (no public bonds anticipated) is the funding vehicle; architects would be engaged this fall with a construction target around 2029–2031.\n\nMountain Village's Munchkins childcare program reported 41 children on its wait list, 26 of them infants — against a regional infant capacity of 18 slots. The program costs the town roughly $650,000 in subsidy for 2026. Mountain Village signaled it may seek regional partners to help fund a roughly $1 million expansion. Telluride noted its planned Shandoka Lot redevelopment includes 2,000 square feet of childcare space.\n\nThe Forest Service reported the Telluride Ski Area environmental analysis objection period closed with no objections filed, putting a final decision weeks away. The Telluride Mountain Club trails EA received one objection, currently under review. Fire mitigation for the broader Telluride valley was flagged as a priority following the nearby Gold Mountain and Elk fires. A heritage-specialist vacancy on the Norwood Ranger District remains unfilled.",
    votes: [],
    videoUrl: "https://www.youtube.com/watch?v=WG-Yk5DXzLQ"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-08-06",
    title: "Mountain Village Town Council — Jul 16, 2025",
    recap: "Council approved a rezone and density transfer at 306 Adams Ranch Road (Lot 640A), allowing Telluride Ski & Golf to add 15 deed-restricted employee apartments to an existing 30-unit complex. The vote was 4-3, with the dissenting members preferring to continue the application until a formal use-and-maintenance agreement for the adjacent open-space lawn was secured as a condition. The majority chose to approve without that condition, expressing trust that a park agreement would follow.\n\nCouncil also approved a variance allowing the existing 1,716-square-foot accessory dwelling unit at 500 Benchmark Drive to exceed the CDC's 1,500-square-foot ADU limit, resolving a pre-purchase discrepancy.\n\nA lighting-code amendment (CDC Section 17.5.12) passed on second reading, with a last-minute addition exempting wall-mounted sconces and soffit fixtures on existing structures from mandatory replacement — provided bulbs meet a 2,700 Kelvin-or-below color temperature. Staff was directed to develop an incentive program proposal for the 2027 budget.\n\nCouncil also approved Q2 2026 financials, appointed three members to the VCA Residents Committee for two-year terms, adopted a resolution correcting application types in the Prop 123 expedited-review policy, and extended the Stage 2 fire restrictions.",
    votes: [{"item":"Rezone & density transfer — 306 Adams Ranch Rd","outcome":"Passed","tally":"4-3"}, {"item":"ADU floor-area variance — 500 Benchmark Dr","outcome":"Passed","tally":""}, {"item":"Lighting code amendment — 2nd reading","outcome":"Passed","tally":""}, {"item":"Q2 2026 financials approval","outcome":"Passed","tally":""}, {"item":"VCA Residents Committee — 3 appointments","outcome":"Passed","tally":""}, {"item":"Prop 123 resolution correction","outcome":"Passed","tally":""}, {"item":"Extend Stage 2 fire restrictions","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/400b4a0e-0d7e-40d9-b64d-71fca2f808aa"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-08-06",
    title: "Design Review Board — Aug 6, 2026",
    recap: "The board approved an initial architecture and site review for a new four-unit multi-family condominium building at Lot 726-R1 on Pennington Place. The J-shaped, three-level structure will complement the existing six-unit Pennington Lodge, stepping down the hillside at well under the 48-foot height limit. A specific approval was granted for a secondary curb cut off Pennington Place, supported by both the public works director and fire marshal. A required fire-truck turnaround condition was dropped after staff confirmed the driveway falls under the 150-foot trigger length.\n\nThe board approved a final architecture review for Belvedere 3, a 19-condominium and two employee-unit multi-family building at Lot 27A on Lost Creek Lane. The vote was not unanimous; one member dissented, citing concerns about the scope of encroachments into the general easements — including a pool and spa — and unresolved lighting plan compliance. Conditions added include: stone cladding raised to 35% (with staff and chair sign-off on revised elevations), full ADA parking compliance, a lighting plan with foot-candle study reviewed by staff and one board member, and a blanket requirement that the applicant secure all necessary easements before construction.\n\nThe board voted to recommend denial to Town Council of a conditional use permit that would have allowed Telluride Ski & Golf to lease the vacant former Wells Fargo ground-floor space in the Palmyra Building as temporary office space for up to three years. Members broadly agreed the use conflicts with long-standing goals for ground-floor retail vitality on a primary pedestrian route in the village core.",
    votes: [{"item":"Initial arch/site review — 4 units, Pennington Place","outcome":"Passed","tally":""}, {"item":"Final arch review — Belvedere 3, Lost Creek Lane","outcome":"Passed","tally":""}, {"item":"CUP recommendation — office space, 620 MV Blvd 1A","outcome":"Failed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/8ba62c5e-4012-4c9d-881e-7f6940944abd"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-07-27",
    title: "Town Council (Liquor Authority) — Jul 27, 2026",
    recap: "The council, sitting as the Telluride Liquor Licensing Authority, approved a special event liquor permit for KOTO Radio (San Miguel Educational Fund) for its \"Live at the Drive\" event on North Pine Street, July 30, 2026, from 2–9:30 p.m. The vote was unanimous.",
    votes: [{"item":"KOTO Radio special event liquor permit — Jul 30","outcome":"Passed","tally":"5-0"}],
    videoUrl: "https://www.youtube.com/watch?v=ki-YpIByL6s"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-07-23",
    title: "Planning & Zoning — Jul 23, 2026",
    recap: "The commission approved the preliminary large-scale subdivision consolidating two town-owned parcels at 700 West Pacific (the Carhenge lot) — lots 34 and 34B, Bachmann Village — into one 4.1-acre lot. The vote was 3-0, with two members recused for proximity. Public comment centered on Bachmann Village covenant consent requirements and the lack of a concurrent development plan; staff and applicant counsel held that private covenants fall outside P&Z's purview.\n\nThe commission also approved the conceptual planned unit development for the Shandoka lot (860 Black Bear Road, Lot L) on a 4-0 vote, allowing the applicant to advance to a preliminary PUD submittal. The project proposes roughly 55 deed-restricted affordable housing units, approximately 300 net-new parking spaces in a structured garage, a transit center, and roughly 7,700 sq ft of neighborhood-serving commercial including child care and a food bank.\n\nApproval came with five conditions added by the board: (1) a clear presentation of PUD public benefits including the net parking-space gain and a commitment to free public parking in perpetuity; (2) a multimodal traffic study covering vehicles, bikes, and pedestrians; (3) a detailed construction-dewatering/mitigation plan for below-water-table work; (4) a vehicle-ownership survey of current Shandoka residents; and (5) the food bank placed in phase one.\n\nA minor subdivision at 238 North Pine Street was continued without discussion to the August 20 regular meeting. The commission also noted that Town Council, at second reading of the Colorado Wildfire Resiliency Code land use amendments, eliminated all tree-removal mitigation requirements for CWRC-mandated removals; a third reading is set for August 11. Todd Brown was appointed to the Ethics Commission and Peter Sante to the vending subcommittee.",
    votes: [{"item":"Carhenge lot preliminary large-scale subdivision","outcome":"Passed","tally":"3-0"}, {"item":"Shandoka conceptual PUD approval","outcome":"Passed","tally":"4-0"}, {"item":"238 North Pine St minor subdivision — continue to Aug 20","outcome":"Continued","tally":""}, {"item":"Appoint Todd Brown to Ethics Commission","outcome":"Passed","tally":""}, {"item":"Appoint Peter Sante to vending subcommittee","outcome":"Passed","tally":""}],
    videoUrl: "https://www.youtube.com/watch?v=INMRfOP1TEs"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2026-07-23",
    title: "SMART Board of Directors — Jul 23, 2026",
    recap: "At its July 23 regular meeting, the SMART Board took action on two gondola-related procurement items, selecting SCJ Alliance to conduct a structural analysis of the gondola system and the Gondola Shop to perform a separate structural analysis of the gondola cabins. Both awards followed a competitive RFP process. The board also approved routine housekeeping items including the upcoming August 13 agenda and the current meeting's minutes.\n\nBeyond the votes, the board discussed a proposed restructuring of the Gondola Advisory (Subcommittee) composition, expressing general support for changes that would remove Telluride Ski and Golf and San Miguel County as voting members, and directing staff to communicate the rationale to Telluride Ski and Golf. Staff provided a gondola project update covering Buy America requirements, FTA coordination, and a planned FY27 cost-sharing IGA supplement. Executive Director Averill introduced a forthcoming FY26 budget amendment driven by changes in revenue and expenses—including lower-than-anticipated Lodging Tax receipts—to be formally considered at the August meeting. The board also received a second-quarter 2026 performance report before entering executive session on personnel matters.",
    votes: [{"item":"Resolution 2026-12 — Selection of SCJ Alliance for Gondola Structural Analysis","outcome":"Passed","tally":""}, {"item":"Resolution 2026-13 — Selection of the Gondola Shop for Gondola Cabin Structural Analysis","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-meeting-packet_August-13th-2026.pdf#minutes-2026-07-23",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-meeting-packet_August-13th-2026.pdf"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-07-21",
    title: "Town Council — Jul 21, 2026",
    recap: "Council swore in two new members, Marya Stark and Charles Dalton, bringing the body to full seven-member strength.\n\nA work session covered an East Colorado Avenue speed study by KLJ Engineering, focusing on the Gold Run corridor between North Alder Street and Liberty Bell Lane. Staff found that segment two has the worst speeding problem, with 20–30% of vehicles exceeding the 15 mph limit. No votes were taken; council discussion centered on raised crosswalks, edge-line striping, a possible speed limit reduction, and a mini-roundabout near the Galloping Goose turnaround. Recommendations will feed into 2027 budget discussions.\n\nOn the Colorado Wildfire Resiliency Code, council approved second reading of the land use code amendments 6-1 (Charles Dalton dissenting), with an amendment stripping mitigation requirements for trees removed pursuant to the CWRC. A third reading is set for August 11.\n\nCouncil approved a temporary-structure permit for three patio tents at 221 South Oak Street (restaurant use), 180 days per year for three consecutive years, unanimously. A contested appeal involving a North Aspen Street property was continued to September 1 at 10 a.m., unanimously.\n\nLily Acres was appointed to a regular seat on the Ecology Commission for a two-year term, unanimously. Council reassigned board and commission liaisons to incorporate the two new members, approved unanimously.\n\nSitting as the Telluride Housing Authority, council reappointed Elena Levin as chair, Dan Enright as co-chair, and Kristen Permakoff as secretary (unanimously), and adopted a policy statement on primary residency for dependents of multiple custodial parents — setting a 20% custody threshold and covering children through age 18 — on a 4-3 vote. The wait-list suspension was extended through September 30, unanimously.\n\nSitting as Block 23 Housing Corporation, officers were retained and authorized signers updated, unanimously.",
    votes: [{"item":"CWRC land use code amendments — 2nd reading","outcome":"Passed","tally":"6-1"}, {"item":"Temp structure — 221 South Oak patio tents","outcome":"Passed","tally":"7-0"}, {"item":"Stender Residence appeal — continued to Sep 1","outcome":"Continued","tally":"7-0"}, {"item":"Appoint Lily Acres — Ecology Commission","outcome":"Passed","tally":"7-0"}, {"item":"Council board/commission appointments","outcome":"Passed","tally":"7-0"}, {"item":"THA officer certifications","outcome":"Passed","tally":"7-0"}, {"item":"THA custody/primary residency policy statement","outcome":"Passed","tally":"4-3"}],
    videoUrl: "https://www.youtube.com/watch?v=UTOwo9BuR88"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-07-21",
    title: "Mountain Village Town Council — Jul 21, 2026",
    recap: "Council appointed three new members to the VCA Residents Advisory Committee for two-year terms.\n\nThe main event was a 4-2 vote approving second reading of an ordinance rezoning and authorizing a density transfer at Lot 640A, 306 Adams Ranch Road, allowing 15 additional employee apartment units (all two-bedroom) in a new building on the northeast corner of the existing Mountain View employee housing site. The dissenting votes came from two councilmembers who wanted conditions requiring a formal use-and-maintenance agreement for the adjacent open-space field before the project could proceed. The majority chose to approve without that condition, citing the value of private workforce housing and a desire to extend goodwill toward the developer.\n\nCouncil approved second reading of an ordinance amending the Community Development Code's lighting regulations. A late amendment exempts existing wall-mounted fixtures and sconces attached to a structure from mandatory replacement, while still requiring bulb color temperature at or below 2,700 Kelvin. New construction remains fully subject to the updated rules; the five- and ten-year compliance timelines for other exterior lighting are unchanged. Staff was directed to study a potential fixture-incentive program for the 2027 budget.\n\nOther actions: Q2 2026 financials approved; a resolution correcting application types under Proposition 123 affordable-housing expedited review approved; Stage 2 fire restrictions extended; and an ADU floor-area variance for an existing structure at 500 Benchmark Drive approved.",
    votes: [{"item":"VCA Residents Advisory Committee appointments (3)","outcome":"Passed","tally":""}, {"item":"Q2 2026 financials approval","outcome":"Passed","tally":""}, {"item":"Rezone & density transfer — 306 Adams Ranch Rd (15 units)","outcome":"Passed","tally":"4-2"}, {"item":"ADU floor-area variance — 500 Benchmark Drive","outcome":"Passed","tally":""}, {"item":"Lighting regulations code amendment (CDC §17.5.12)","outcome":"Passed","tally":""}, {"item":"Prop 123 resolution correction — expedited review types","outcome":"Passed","tally":""}, {"item":"Stage 2 fire restrictions extension","outcome":"Passed","tally":""}, {"item":"Motion to extend meeting beyond time limit","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/cd3f90c7-4db2-46f9-a23e-94cd069ced43"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-07-16",
    title: "Strategic Stakeholders Roundtable — Jul 16, 2026",
    recap: "San Miguel County's Strategic Stakeholders Roundtable held its sixth session focused on proposed land use code changes tied to workforce housing. The group reached informal consensus on two density questions: by-right density in both the low-density and medium-density zone districts will remain at one dwelling unit per 35 acres, with any additional density available only through affordable-housing bonuses.\n\nA side setback reduction from 12.5 to 10 feet in medium and high-density zones was approved by a show of hands with one dissent.\n\nDiscussion on high-density zones and the structure of density-bonus tiers was left unresolved; staff will develop bonus scenarios for a follow-up session scheduled for the morning of Monday, July 28. A joint planning commission and Board of County Commissioners work session is set for July 29.",
    videoUrl: "https://www.youtube.com/watch?v=T8SXtsAOB70",
    votes: []
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-07-16",
    title: "Mountain Village Town Council — Jul 16, 2026",
    recap: "Council approved the second reading of an ordinance rezoning and transferring density at Lot 640A, 306 Adams Ranch Road, allowing Telluride Ski & Golf to add 15 employee apartment units to the existing Mountain View workforce housing complex. The vote was 4-2. Conditions require completion of the Class 3 design review by the DRB and approval of a minor subdivision plat. Several councilmembers had pushed for an additional condition tying approval to a formal use-and-maintenance agreement for the adjacent open-space field; that condition was not included in the motion that passed.\n\nCouncil also approved on second reading an ordinance amending the Community Development Code's lighting regulations. A last-minute amendment exempts existing wall-mounted sconces and soffit/covered-roof/under-deck fixtures from mandatory replacement, provided bulbs are 2,700 Kelvin or below; staff was directed to explore an incentive program for the 2027 budget. The vote appeared unanimous.\n\nCouncil approved a resolution correcting application types in a previously adopted Proposition 123 affordable-housing expedited-review resolution, and approved a resolution extending the Stage 2 fire restrictions. Three members were appointed to the VCA Resident Advisory Committee for two-year terms. Q2 2026 financials were approved; the town is roughly $500,000 behind in sales tax year-to-date.",
    votes: [{"item":"Rezone & density transfer — 306 Adams Ranch Rd","outcome":"Passed","tally":"4-2"}, {"item":"Lighting regulations CDC amendment — 2nd reading","outcome":"Passed","tally":""}, {"item":"ADU floor-area variance — 500 Benchmark Dr","outcome":"Passed","tally":""}, {"item":"Prop 123 expedited-review resolution correction","outcome":"Passed","tally":""}, {"item":"Stage 2 fire restrictions extension","outcome":"Passed","tally":""}, {"item":"Q2 2026 financials approval","outcome":"Passed","tally":""}, {"item":"VCA Resident Advisory Committee appointments (3)","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/912ff751-d475-434d-ac8f-dd55087c180e"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-07-15",
    title: "HARC — Jul 15, 2026",
    recap: "HARC held its first public hearing on the Carhenge redevelopment project at 700 West Pacific, a large mixed-use affordable housing proposal encompassing buildings A–E on town-owned land.\n\nAfter extensive presentations, public comment, and deliberations focused on mass and scale, the board voted to continue all three applications (buildings A/B/C, D1/D2, and E1/E2/E3) to the August 19, 2026 meeting, each with multiple conditions centered on significantly reducing perceived mass and scale, stepping down facades toward the river and roads, breaking up continuous roof ridges, reducing low-slope roof areas, and adding a dedicated pedestrian and bicycle bridge.\n\nThe board also continued a work session on the Shandoka Lot L redevelopment, offering preliminary design feedback with no formal action taken.",
    videoUrl: "https://www.youtube.com/watch?v=mW_65sJwquY",
    votes: [{"item":"Carhenge buildings A–E design review","outcome":"Continued","tally":""}]
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-07-02",
    title: "Design Review Board — Jul 2, 2026",
    recap: "The board approved initial architecture and site reviews for three single-family homes: a revised proposal on San Joaquin Road (Lot 164-B1R) that had withdrawn its height variance request and reduced maximum height to 39.8 ft; a new single-family detached condominium on Adams Way (Lot AR 54) on a steep, constrained lot with direct street access; and a detached condo unit (Lot 155-7) on San Joaquin Road, the last undeveloped unit in an existing condo community, with conditions including updating the condo map prior to certificate of occupancy and removal of condition requiring re-approval from the HOA.\n\nThe board voted to recommend Town Council approval of a variance allowing an existing accessory dwelling unit at 500 Benchmark Drive to remain at its current size — roughly 200 sq ft over the 1,500 sq ft ADU limit — after determining the overage appeared to be a measurement error from original construction, not a subsequent addition. The board found it unreasonable to require demolition or alteration.\n\nThe board also approved an initial architecture and site review for a new 15-unit employee apartment building at 306 Adams Ranch Road, a Telski project. Changes since the prior hearing included a revised roofline, repositioned parking to preserve open space, and added stormwater infrastructure. Conditions include updated height calculations, wetland delineation review, drainage details, and a sidewalk connection to Country Club Drive.",
    votes: [{"item":"ISR — single-family, Lot 164-B1R, San Joaquin Rd","outcome":"Passed","tally":""}, {"item":"ISR — single-family condo, Lot AR 54, Adams Way","outcome":"Passed","tally":""}, {"item":"ISR — detached condo, Lot 155-7, San Joaquin Rd","outcome":"Passed","tally":""}, {"item":"Recommend approval — ADU area variance, 500 Benchmark Dr","outcome":"Passed","tally":""}, {"item":"ISR — 15-unit employee apartments, 306 Adams Ranch Rd","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/c4ac98cd-6cbf-4ec7-bac6-831703c2e54c"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-06-30",
    title: "Town Council — Jun 30, 2026",
    recap: "Council held two executive sessions (deputy municipal court judge personnel matter; town manager check-in). On action items, the Black Hills Energy gas franchise was renewed for 10 years (unanimous, second reading). A 50% tap-fee waiver and payment plan for the Telluride School District's employee housing project passed 5-1, with one dissent favoring a full waiver.\n\nOrdinances authorizing sale of two town-employee housing units (907 East Colorado and Longwill 16-B3) passed unanimously. An emergency Stage 2 fire-restrictions ordinance was adopted unanimously. Ronald Carlson was appointed deputy municipal court judge unanimously. A land use code amendment to implement Colorado Wildfire Resiliency Code passed unanimously on first reading. The town authorized purchase of Spruce House Unit H unanimously. Stephanie Hatcher was reappointed to CCASE unanimously. The Telluride Housing Authority appointed seven resident advisory committee members unanimously.\n\nWork sessions covered updates to the Telluride Energy Mitigation Program (TEMP) and presentation of the 2026 community survey, which showed declining confidence in local government and economic health alongside improving marks for public safety and mobility. Substantial public comment opposed converting the Town Park Oval green space to a hard-surface sports court.",
    videoUrl: "https://www.youtube.com/watch?v=I4t6u53slF8",
    votes: [{"item":"Black Hills gas franchise, 2nd reading","outcome":"Passed","tally":"Unanimous"}, {"item":"School District tap-fee waiver (50%)","outcome":"Passed","tally":"5-1"}, {"item":"Sale of two town-employee housing units","outcome":"Passed","tally":"Unanimous"}, {"item":"Stage 2 fire restrictions (emergency)","outcome":"Passed","tally":"Unanimous"}, {"item":"Wildfire Resiliency Code LUC amendment, 1st","outcome":"Passed","tally":"Unanimous"}, {"item":"Purchase of Spruce House Unit H","outcome":"Passed","tally":"Unanimous"}]
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-06-25",
    title: "Planning & Zoning — Jun 25, 2026",
    recap: "The commission continued the 238 North Pine Street minor subdivision application to its July 23 meeting without discussion.\n\nThe bulk of the meeting was a work session on the Shandoka Lot redevelopment project — a town-owned 4-acre parcel at 860 Black Bear Road proposed for a large-scale PUD that would include roughly 50–60 housing units (mostly affordable, with a limited free-market share), approximately 300 net new public parking spaces within a structured garage, neighborhood-serving commercial uses (daycare, food bank, restaurant, retail, fitness), and a transit center. No votes were taken on the project; commissioners raised extensive questions about parking demand calculations, water-table and flood-zone risks for below-grade construction, traffic impacts, green space adequacy, building massing and solar access along the river trail, and EV charging.\n\nThe commission also voted to recommend that Town Council adopt land use code amendments to Section 3-505 (tree removal/maintenance) to align with the Colorado Wildfire Resiliency Code, with several wording revisions directed by the commission; the ordinance is scheduled for council consideration June 30.",
    videoUrl: "https://www.youtube.com/watch?v=m0qjXC2TCfo",
    votes: [{"item":"Tree-removal LUC amendment (recommend)","outcome":"Passed","tally":""}]
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-06-17",
    title: "HARC — Jun 17, 2026",
    recap: "For 208 South Fir, a large commercial new-construction project in the warehouse district, HARC granted preliminary approval (4-1) with conditions addressing roof material, building height and depth, wall-plane articulation along the alley, an arborist report, parking payment-in-lieu, and building materials.",
    videoUrl: "https://www.youtube.com/watch?v=3naByhxnyjE",
    votes: [{"item":"208 S Fir commercial — preliminary approval","outcome":"Passed","tally":"4-1"}]
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-06-17",
    title: "Mountain Village Town Council — Jun 17, 2026",
    recap: "The council approved two special-event liquor permits: one for the San Miguel Resource Center's Play It Forward event at the Telluride Racquet Club (June 28) and one for the Jaman Family Foundation/Telluride Reserve event (July 31). Mayor Pearson recused himself from those votes.\n\nThe council approved a license agreement with the Telluride Racquet Club for seasonal pickleball use of the town's platform paddle courts, and approved a 2026 sponsorship agreement with the Telluride Film Festival authorizing staff to negotiate a lease of the council chambers as a screening venue during Bluegrass and Film Festival season.\n\nThe council approved a resolution establishing an expedited review policy for affordable housing projects to maintain eligibility for Proposition 123 state funds — potentially unlocking up to $45,000 for the Ilium workforce housing project if adopted before July. The council also authorized the interim town manager to execute a Trout Lake water augmentation lease (~$3,000/year) to secure legal water rights for the Ilium development. Two agenda items — a lighting code amendment and a separate item — were continued to the July 16 meeting.\n\nA work session covered findings of an independent investigation into actions by the former mayor and town manager, with the investigator stating unequivocally that no ethics-code violations, corruption, embezzlement, or personal gain were found, and that the full council had no knowledge of or involvement in the events. A second work session segment reviewed draft recommendations for strengthening the ethics code and procurement procedures; no votes were taken, with council directing staff to return revised language emphasizing clear, fact-based conflict standards over subjective \"appearance\" tests.",
    votes: [{"item":"Special event permit — San Miguel Resource Center","outcome":"Passed","tally":""}, {"item":"Special event permit — Jaman Family Foundation/Telluride Reserve","outcome":"Passed","tally":""}, {"item":"License agreement — Telluride Racquet Club pickleball","outcome":"Passed","tally":""}, {"item":"Sponsorship/lease agreement — Telluride Film Festival","outcome":"Passed","tally":""}, {"item":"Resolution — Prop 123 expedited affordable housing review","outcome":"Passed","tally":""}, {"item":"Trout Lake water augmentation lease — Ilium project","outcome":"Passed","tally":""}, {"item":"Lighting code amendment — continued to Jul 16","outcome":"Continued","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/978b9375-97e0-4500-82ac-b73e839a14a6"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2026-06-11",
    title: "SMART Board of Directors — Jun 11, 2026",
    recap: "The SMART Board held its June 2026 regular meeting virtually, approving its agenda and prior meeting minutes and renewing a lease with the Telluride Gymnastics Academy at 137 Society Drive. Board members discussed the implications of the lease renewal for SMART's longer-term plans for the building, though no objections were raised. The board also heard an informational report from Director Ashley Story Von Spreecken on a trip to view Leitner Poma of America gondola installations in Europe, covering technology, station design, and operations.\n\nStaff provided several updates: Gondola Project Manager Amber Blake reported on Buy America requirements, website updates, and procurement for a Gondola Structural Assessment. Transit Director Kari Distefano presented the deferred First Quarter 2026 Performance Report—covering ridership trends, cost per rider, and other metrics—as well as the June Operations Report, which addressed NTD reporting, bad-weather policy development, and SMART's carbon emissions footprint. Executive Director David Averill updated the board on the Lawson Intercept Lot enforcement strategy, grant activities, and a potential CDOT site visit later in 2026.",
    votes: [{"item":"Resolution 2026-10 — Renewal of Lease with Telluride Gymnastics Academy","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-meeting-packet_July-23rd-2026.pdf#minutes-2026-06-11",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-meeting-packet_July-23rd-2026.pdf"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-06-09",
    title: "Town Council — Jun 9, 2026",
    videoUrl: "https://www.youtube.com/watch?v=vxrKceCqXaM",
    recap: "A housing-heavy June meeting. Council gave first-reading approval to selling two more deed-restricted units (907 East Colorado and Longwell 16), accepted the 2025 audit, and approved a first reading of the Black Hills gas franchise.\n\nThe fire-restriction ordinance passed on second reading. Three residents were reappointed to commissions and the airport board.\n\nThe one split vote was a partial waiver of school-district tap fees for teacher housing, which passed 4-2 with Stark and Enright opposed.",
    votes: [{"item":"Sale of two deed-restricted units, 1st","outcome":"Passed","tally":""}, {"item":"2025 audit accepted","outcome":"Passed","tally":""}, {"item":"Black Hills gas franchise, 1st reading","outcome":"Passed","tally":""}, {"item":"Fire-restriction ordinance, 2nd reading","outcome":"Passed","tally":""}, {"item":"School tap-fee partial waiver","outcome":"Passed","tally":"4-2"}]
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-06-04",
    title: "Design Review Board — Jun 4, 2026",
    recap: "The board reviewed an initial architecture and site review and an associated height variance request for a proposed single-family home on a steep lot on San Joaquin Road. After extensive discussion — centering on whether topographic hardship justified the variance, the extent of general easement encroachments, lighting levels, and uncertainty about the precise height ask — the board voted unanimously to continue both the height variance recommendation to Town Council and the initial site review to the July 2 DRB meeting.\n\nThe board also took up the initial architecture and site review for a second single-family home on an adjacent steep San Joaquin Road lot. Staff noted height-calculation discrepancies that the applicant addressed during the meeting. The board voted unanimously to approve the initial site review with the conditions, design variations, and specific approvals listed in the staff report.\n\nThe board considered an initial architecture and site review for Little Rose (Lot 27A, Moss Creek Lane), a proposed 19-unit plus 2 employee-unit multi-family condominium building in the village center. Key issues included general easement encroachments, a stone-percentage design variation, alternative drop-off/loading at Blue Mesa, large glazing spans, and concerns raised by the Belvedere Phase 1 owners association about access and construction impacts. A motion to continue to August 6 failed 3–3. A subsequent motion to approve the initial site review passed 4–2.",
    votes: [{"item":"Height variance & site review — San Joaquin Rd lot 164-BR1","outcome":"Continued","tally":"6-0"}, {"item":"Initial site review — San Joaquin Rd Lot 1171-R","outcome":"Passed","tally":"6-0"}, {"item":"Continue Little Rose (Lot 27A) to August 6","outcome":"Failed","tally":"3-3"}, {"item":"Initial site review — Little Rose multi-family, Lot 27A","outcome":"Passed","tally":"4-2"}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/e65c2506-fb20-4941-8c8b-1dc6c371a5e0"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-06-03",
    title: "Board of County Commissioners — Jun 3, 2026",
    videoUrl: "https://www.youtube.com/watch?v=3nSAqRc0Cpk",
    recap: "A land-and-housing day for the BOCC. They approved an additional $100,000 to the Telluride Foundation's Housing Opportunity Fund and renamed their new fast-track development rule from 'Accelerated' to 'Prioritized' Housing Review.\n\nA bouldering gym in Illium received a PUD amendment, accessory-dwelling-unit sizing was clarified, and new on-site wastewater regulations were adopted. All votes passed 3-0.",
    votes: [{"item":"Housing Opportunity Fund +$100,000","outcome":"Passed","tally":"3-0"}, {"item":"Illium bouldering gym PUD amendment","outcome":"Passed","tally":"3-0"}, {"item":"ADU sizing clarification","outcome":"Passed","tally":"3-0"}, {"item":"On-site wastewater regulations","outcome":"Passed","tally":"3-0"}]
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-05-28",
    title: "Planning & Zoning Commission — May 28, 2026",
    recap: "The commission took action on two public hearing items and one work session. On the minor subdivision application for 238 North Pine Street — which would split a 7,500-square-foot corner lot into two 25-foot lots — the commission voted unanimously to continue the hearing to June 25, directing staff to analyze grounds for a potential denial motion and to examine setback and height implications.\n\nOn the Carhenge lot conceptual PUD (700 West Pacific Avenue, proposing roughly 220–230 affordable units with height and site-coverage variations), the commission voted unanimously to continue to July 23, directing the applicant to consider reductions in height, maximum floor area, and site coverage, and to provide preliminary flood-plain and traffic studies.\n\nThe Shandoka lot work session was continued without discussion to June 25.",
    videoUrl: "https://www.youtube.com/watch?v=ies_4xRTogs",
    votes: [{"item":"238 N Pine minor subdivision","outcome":"Continued","tally":"Unanimous"}, {"item":"Carhenge conceptual PUD","outcome":"Continued","tally":"Unanimous"}]
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-05-27",
    title: "Board of County Commissioners — May 27, 2026",
    videoUrl: "https://www.youtube.com/watch?v=CkFxc1DpoNM",
    recap: "The commissioners approved two Ophir septic setback variances, released a 2024 deed-restriction settlement on a Lawson Hill lot, and accepted a state (DOLA) housing-planning grant. All votes were unanimous.\n\nAn earlier Placerville session that day was a work session with no votes.",
    votes: [{"item":"Two Ophir septic setback variances","outcome":"Passed","tally":"Unanimous"}, {"item":"Lawson Hill deed-restriction settlement","outcome":"Passed","tally":"Unanimous"}, {"item":"DOLA housing-planning grant","outcome":"Passed","tally":"Unanimous"}]
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-05-21",
    title: "Mountain Village Town Council — May 21, 2026",
    recap: "Council approved a license agreement allowing the Town of Norwood to use Mountain Village property for a relocated disc golf course (Norwood's current course sits on the future school site). After discussion about termination flexibility and neighbor concerns, the agreement passed unanimously.\n\nCouncil approved applying for a Clean Transit Enterprise (SB 230) formula grant to fund operations and purchase two battery-electric buses for the Meadows Express route, with the budget request scaled up 5% annually. Staff noted the buses would run summers only, mitigating cold-weather battery concerns.\n\nA supplemental appropriation resolution passed, adjusting the 2026 budget by roughly $1.5 million above the original deficit. Major items: $350,000 for the ongoing investigation, $330,000 in additional Heritage boiler costs, $132,000 for a regional marketing recovery program, and water-system work at Ski Ranches. Council discussed but did not direct any offsetting cuts, choosing to monitor summer revenue before acting.\n\nOn the Mountain View Apartments rezone and density transfer (Lot 640A, 306 Adams Ranch Road), council gave first-reading approval 4-1 to add 15 employee-housing units, but conditioned the approval on DRB design approval, subdivision approval, and — critically — a landscaping plan that council itself must approve, preserving adequate green space and screening the building from Adams Ranch Road. Second reading is set for July 16. The sole dissenting vote cited concerns about building siting and impact on the open-space field.\n\nCouncil also adopted Vision Zero as town policy and adopted the Telluride–Mountain Village Transportation Safety Action Plan — both required to apply for an SS4A federal safety implementation grant due the following week. A special event liquor permit for two Telluride Food and Vine events (June 12–13, Conference Center Plaza) passed unanimously. An ordinance amending building-regulations code language passed on second reading. Mountain Munchkins moved to a full-time (5-day) model starting September 2026, with revised late-pickup and sign-in/sign-out fees approved. A conditional use permit for a padel court at 112 Autumn Lane and a road right-of-way encroachment agreement and earthwork easement vacation for separate properties also passed.",
    votes: [{"item":"Mental Health Awareness Month proclamation","outcome":"Passed","tally":""}, {"item":"Consent agenda items A and D (minutes; housing mitigation amendment)","outcome":"Passed","tally":""}, {"item":"License agreement with Norwood for disc golf course","outcome":"Passed","tally":""}, {"item":"Clean Transit SB 230 grant application — 2 electric buses","outcome":"Passed","tally":""}, {"item":"Special event liquor permit — Telluride Food and Vine","outcome":"Passed","tally":""}, {"item":"Supplemental 2026 budget appropriations resolution","outcome":"Passed","tally":""}, {"item":"Q1 2026 financial statements approval","outcome":"Passed","tally":""}, {"item":"Mountain Munchkins 2026 fee schedule resolution","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/ea492304-65f7-4939-95b1-9e9a73fddfbf"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-05-20",
    title: "Board of County Commissioners — May 20, 2026",
    videoUrl: "https://www.youtube.com/watch?v=xDE7B7x2C5U",
    recap: "The commissioners approved the consent agenda and appointed two residents to community boards — Jackie Kenik to the Lone Tree Cemetery board and Marcus Kirkwood to the San Miguel Basin Fairboard. They updated the County's drug-and-alcohol policy and approved a conduit-and-fiber exchange with Clear Networks.\n\nTwo land-use hearings followed: a lot-line vacation near Sawpit and a multi-year logging and wildfire-mitigation permit on Wilson Mesa.\n\nThey also adopted the state's septic Regulation 43 Appendix A, keeping variance authority at the county level. All votes were 3-0.",
    votes: [{"item":"Two community-board appointments","outcome":"Passed","tally":"3-0"}, {"item":"Drug-and-alcohol policy update","outcome":"Passed","tally":"3-0"}, {"item":"Clear Networks conduit-fiber exchange","outcome":"Passed","tally":"3-0"}, {"item":"Sawpit lot-line vacation","outcome":"Passed","tally":"3-0"}, {"item":"Wilson Mesa logging & mitigation permit","outcome":"Passed","tally":"3-0"}, {"item":"Septic Regulation 43 Appendix A","outcome":"Passed","tally":"3-0"}]
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-05-19",
    title: "Town Council — May 19, 2026",
    videoUrl: "https://www.youtube.com/watch?v=U3QyzfSWDlE",
    recap: "Council adopted the federal Safe Streets and Roads for All regional transportation safety plan and a Vision Zero resolution targeting no traffic deaths by 2040.\n\nThey authorized acquisition of a town employee unit at Mandota, approved a first reading of new fire-restriction rules, and reappointed Carly Shaw to the Election Commission.\n\nThey also granted a seasonal rooftop shade structure for the National building on Colorado Avenue, with conditions. All votes were 6-0.",
    votes: [{"item":"Safe Streets plan + Vision Zero resolution","outcome":"Passed","tally":"6-0"}, {"item":"Mandota employee-unit acquisition","outcome":"Passed","tally":"6-0"}, {"item":"Fire-restriction rules, 1st reading","outcome":"Passed","tally":"6-0"}, {"item":"National building rooftop shade structure","outcome":"Passed","tally":"6-0"}]
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-05-14",
    title: "Planning Commission — May 14, 2026",
    videoUrl: "https://www.youtube.com/watch?v=R9nnXLvOGCY",
    recap: "The two contested public hearings — the Garlock and Crockett applications on the Mesas — were tabled and withdrawn.\n\nThe Commission recommended approval of a PUD amendment for a climbing gym in the former Illium tire shop and a code amendment defining 'footprint' and clarifying ADU maximum size.\n\nIt also recommended adopting an accelerated review process for affordable housing to keep San Miguel eligible for Prop 123 funding. All recommendations go to the BOCC.",
    votes: [{"item":"Illium climbing-gym PUD amendment (rec.)","outcome":"Passed","tally":""}, {"item":"Footprint / ADU-size code amendment (rec.)","outcome":"Passed","tally":""}, {"item":"Accelerated affordable-housing review (rec.)","outcome":"Passed","tally":""}]
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2026-05-14",
    title: "SMART Board of Directors — May 14, 2026",
    recap: "At the May 14, 2026 regular meeting, the SMART Board handled two formal votes. First, the Board approved the meeting agenda and the minutes from the March 12, 2026 meeting. Second, the Board appointed Director Marya Stark to the SMART Investment Committee, with Executive Director Averill providing background on why her appointment was needed.\n\nThe Board received a gondola project update covering Build/Buy America strategy, structural analysis, Capital Investments Grant (CIG) Program preparation, and an economic benefits white paper in progress. Due to time constraints, the 1st Quarter 2026 Performance Report and the May 2026 Operations Report were both deferred to the June meeting. Averill also reported on current finances, year-to-date revenues and expenses, fund balances, grant activity, and the status of an Investment Services RFP. The Board then convened a brief executive session regarding the Masson vs. San Miguel County BOCC litigation, after which no action was taken.",
    votes: [{"item":"Resolution 2026-8 — Appointment of Marya Stark to the SMART Investment Committee","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Meeting-Packet_June-11th-2026.pdf#minutes-2026-05-14",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Meeting-Packet_June-11th-2026.pdf"
  },
  {
    sourceKey: "county",
    sourceLabel: "San Miguel County",
    date: "2026-05-13",
    title: "Board of County Commissioners — May 13, 2026",
    videoUrl: "https://www.youtube.com/watch?v=Q6xLvyjwDgs",
    recap: "A special session focused on presentations and public comment. The board heard from a Rights Mesa resident about an HOA and code-enforcement dispute, reviewed the parks and open space work plan, and discussed housing funding with the Telluride Association of Realtors, including a proposed state vacancy tax that failed at the Legislature.\n\nThe formal votes were unanimous: green grants, a letter of support for a street-safety grant, and gift cards for spring-cleanup volunteers.",
    votes: [{"item":"Green grants","outcome":"Passed","tally":"Unanimous"}, {"item":"Street-safety grant support letter","outcome":"Passed","tally":"Unanimous"}]
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-05-07",
    title: "Design Review Board — May 7, 2026",
    recap: "The board seated five members and one alternate, administered oaths of office, and elected Banks Brown as chair and Scott Bennett as vice chair for the coming term.\n\nThe board voted to recommend approval to Town Council of a rezone and density transfer for Lot 640A, 306 Adams Ranch Road — the Mountain View Apartments site — to allow 15 additional employee-housing units, bringing the total to 45. One member voted against, citing concern over reducing the open park space. Two regular members were absent; both alternates voted.\n\nOn the concurrent initial architectural and site review for the proposed 50-unit, roughly 11,000-square-foot multi-family building at the same site, the board continued the application to the July meeting. Key concerns raised: massing along the Adams Ranch Road façade, unresolved drainage in the interior courtyard, access to the adjacent open-space parcel, and landscaping/fire-mitigation details.",
    votes: [{"item":"Oath of office / election of chair & vice chair","outcome":"Passed","tally":""}, {"item":"Rezone & density transfer — 306 Adams Ranch Rd","outcome":"Passed","tally":""}, {"item":"Initial design review — 306 Adams Ranch Rd (50-unit)","outcome":"Continued","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/8bd3a237-8440-4e98-88f1-8c796ab7860f"
  },
  {
    sourceKey: "telluride",
    sourceLabel: "Town of Telluride",
    date: "2026-04-28",
    title: "Town Council — Apr 28, 2026",
    videoUrl: "https://www.youtube.com/watch?v=vWaP0Ba4GYY",
    recap: "A housing-focused meeting. The Stender HARC appeal was continued at the appellant's request.\n\nCouncil reappointed Peter Sante to the Planning & Zoning Commission and adopted second readings authorizing the sale of two deed-restricted units — the Element 52 unit on South Davis and the Silverjack unit on West Pacific — to lottery winners.\n\nSitting as the Housing Authority, they adopted a policy temporarily suspending certain waitlist rules, with a set sunset date, to reduce vacancies.",
    votes: [{"item":"Sale of Element 52 + Silverjack units, 2nd","outcome":"Passed","tally":""}, {"item":"Waitlist-rule suspension (with sunset)","outcome":"Passed","tally":""}, {"item":"Stender HARC appeal","outcome":"Continued","tally":""}]
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-04-23",
    title: "Mountain Village Town Council — Apr 23, 2026",
    recap: "Council made several board appointments: Luke Trujillo to the Building Board of Appeals, Alison Wright as the at-large member of the Plaza Vending Committee, and Banks Brown, Adam Miller, Scott Bennett, and David Eckman to regular seats on the Design Review Board. Jim Austin was reappointed to a DRB alternate seat, and Tobin Brown was appointed to fill the remaining alternate term vacated by Eckman's upgrade.\n\nOn second reading, council adopted an ordinance incorporating the state-mandated Colorado Wildfire Resiliency Code into the Community Development Code. The adopted version includes locally added thresholds requiring cedar shake roof replacement for single-family remodels valued between $1M–$2M, and full home-hardening compliance for alterations above $2M, effective July 1, 2026. Council also passed second readings of an ordinance creating a background-check process for massage facility operators and an ordinance adjusting municipal penalties to conform with a Colorado Supreme Court ruling. A first reading was approved for a technical cleanup ordinance correcting internal code references.\n\nCouncil passed an emergency ordinance on water conservation, delegating authority to the public works director to impose irrigation restrictions during drought conditions and providing penalties for violations, effective immediately. Forestry director Rodney presented a detailed report on 2025 wildfire mitigation work, including 38 hazard-tree projects, roughly 139,000 cubic feet of woody fuel removed, and 485 burn piles completed this winter.\n\nThe lighting regulations ordinance (CDC amendments to Section 17.5.12) passed first reading with direction to staff to return at the May 21 second reading with modifications addressing motion-sensor lighting near home approaches, soffit lighting on existing structures, and a compliance process and potential incentive program for existing homeowners. A padel court conditional use permit was continued to May 21. Separately, the mayor reported the independent investigation into the former mayor's resignation has now included 21 interviews and a public report is expected within two to four weeks.",
    votes: [{"item":"Appoint Luke Trujillo — Building Board of Appeals","outcome":"Passed","tally":""}, {"item":"Appoint Alison Wright — Plaza Vending Committee at-large","outcome":"Passed","tally":""}, {"item":"Appoint Banks Brown, Adam Miller, Scott Bennett, David Eckman — DRB regular seats; Jim Austin — DRB alternate","outcome":"Passed","tally":""}, {"item":"Appoint Tobin Brown — DRB alternate (Eckman vacancy)","outcome":"Passed","tally":""}, {"item":"Colorado Wildfire Resiliency Code — CDC amendment (2nd reading)","outcome":"Passed","tally":""}, {"item":"Background check process — massage facilities (2nd reading)","outcome":"Passed","tally":""}, {"item":"Penalty adjustments ordinance (2nd reading)","outcome":"Passed","tally":""}, {"item":"Building regulations technical cleanup ordinance (1st reading)","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/e1110b6e-5f94-4546-b46b-6d22d03f2f3e"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-04-02",
    title: "Design Review Board — Apr 2, 2026",
    recap: "The board recommended that Town Council adopt an ordinance amending Chapter 17.7 of the Mountain Village Community Development Code to correct clerical errors — mismatched code-version citations and vague amendment language — left over from last spring's international building code adoption. No substantive policy changes were involved.\n\nThe board approved a final architecture review for a new ADU and accessory Padel court complex at Lot 382R, along with a conditional use permit recommendation to Town Council for the Padel court itself. An acoustic study submitted since the January hearing found the court quieter than a pickleball court. Approval came with conditions including a required fire-mitigation plan update, replacement of one non-compliant light fixture, and a reservation of the town's right to impose additional mitigation — with any future revocation requiring a new public hearing process. Both votes were unanimous.\n\nThe board also approved a specific approval for a general-easement encroachment at Lot 360, 101 Snowfield Drive, allowing underground soil nails and micro-piles needed to shore a foundation on a constrained lot. The approval is contingent on Town Council also approving the associated right-of-way encroachment and on the applicant providing section drawings showing soil-nail depths relative to the road and utilities.\n\nOn board membership, the DRB voted to recommend that Town Council reappoint Banks Brown, Adam Miller, David Eckman, and Scott Bennett to regular seats and Jim Austin and Tobin Brown to alternate seats.",
    votes: [{"item":"CDC 17.7 clerical cleanup — recommend adoption","outcome":"Passed","tally":""}, {"item":"Conditional use permit — Padel court, Lot 382R","outcome":"Passed","tally":""}, {"item":"Final architecture review — Lot 382R addition/ADU/Padel","outcome":"Passed","tally":""}, {"item":"GE encroachment — Lot 360, 101 Snowfield Dr","outcome":"Passed","tally":""}, {"item":"DRB membership recommendation to Town Council","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/3a0cfc44-92da-4f39-9281-58a16e13f84c"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2026-03-12",
    title: "SMART Board of Directors — Mar 12, 2026",
    recap: "At the March 12, 2026 regular meeting, the SMART Board addressed several operational and governance matters. The board approved the January 8, 2026 meeting minutes (with Marya Stark recused), adopted an intergovernmental agreement with the Town of Mountain Village to pass through 2A lift tax revenue to SMART, and elected a new Vice-Chair to fill a board vacancy. The board also discussed enforcement at the Lawson Hill Intercept Lot, agreeing on a staged approach beginning with tickets from the San Miguel County Sheriff's Office and escalating to towing; staff was directed to develop a formal plan and timeline.\n\nOn longer-range planning, the board discussed scoping a Regional Transportation Plan but decided to defer a broad regional visioning effort by one to two years so it can align with the next 5-Year Strategic Operating Plan cycle. In the near term, staff was directed to explore a collaborative, facility-specific planning effort focused on sites such as the Spur. The board also received the Q4 2025/Annual Performance Report covering ridership and cost-per-passenger metrics, heard the March 2026 Operations Report, and received an Executive Director update on grants and retreat follow-up items. The meeting concluded with a closed executive session regarding Masson vs. San Miguel County BOCC, with no action taken.",
    votes: [{"item":"Resolution 2026-5 — Intergovernmental Agreement with Town of Mountain Village for 2A Tax Revenue Pass-Through","outcome":"Passed","tally":"6-0"}, {"item":"Resolution 2026-6 — SMART Board of Directors Vice-Chair Election","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet%20May%2014th%202026.pdf#minutes-2026-03-12",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet%20May%2014th%202026.pdf"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-03-05",
    title: "Design Review Board — Mar 5, 2026",
    recap: "The board approved four individual-property applications and advanced a town-wide code amendment.\n\nOn the CDC amendment front, the board voted unanimously to recommend town council adopt proposed ordinance language updating Community Development Code Section 17.5.6 (building design/exterior materials) and adding Section 17.7.22 to bring Mountain Village into compliance with the Colorado Wildfire Resiliency Code, effective July 1, 2026. The amendment adds descriptive criteria for synthetic and non-combustible materials reviewed under specific approval, while maintaining that specific-approval requirement rather than making such materials by right.\n\nA final architecture application for a single-family detached condominium at Lot 165, Unit 3 on Cortina Drive passed 4–3, with three members dissenting on grounds that the construction mitigation plan — particularly slope remediation and soil nailing questions tied to adjacent Lot 4 — was unresolved. The approval was conditioned on a development agreement and a complete, approvable construction mitigation plan being finalized before any building permit is issued.",
    votes: [{"item":"Initial arch/site review — Lot 224B Snowdrift Ln (SFH)","outcome":"Passed","tally":""}, {"item":"Initial arch/site review — Lot 355, 129 Rocky Rd (ADU)","outcome":"Passed","tally":""}, {"item":"Final arch review — Lot 533 Russell Drive (SFH)","outcome":"Passed","tally":""}, {"item":"Final arch review — Lot 628H Double Eagle Way (SFH)","outcome":"Passed","tally":""}, {"item":"Final arch review — Lot 165 Unit 3 Cortina Dr (condo)","outcome":"Passed","tally":"4-3"}, {"item":"Specific approval — re-roof 581 Mountain Village Blvd","outcome":"Passed","tally":""}, {"item":"Recommend CDC amendment for CWRC compliance","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/7a3320c7-90aa-4bdc-89e0-fddf0120d4a5"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-02-19",
    title: "Mountain Village Town Council — Feb 19, 2026",
    recap: "Council approved a license agreement with Telluride Ski and Golf to place lift-ticket kiosks on town property, with amendments requiring a periodic review mechanism, restoration to original condition at lease end, and a typo correction.\n\nTwo ordinances passed on second reading: one repealing remaining COVID-19 emergency ordinances and resolutions, and one prohibiting greywater use and installation of greywater treatment works within town boundaries, maintaining the status quo while staff works through water-rights and plumbing code questions.\n\nA conditional-use permit for a paddle court was continued to April 23. A first reading on lighting-regulation amendments (CDC 17.5.12) was also continued to April 23 after extensive discussion about seasonal lighting windows, compliance timelines, enforcement, and dark-sky goals. The Colorado Wildfire Resiliency Code amendment was presented as a work session; a full ordinance will return next meeting.\n\nCouncil voted 5-1 to adopt the Mountain Village Community Resilience Advisory Plan as an advisory document. Council approved the purchase of five acres from Alexander Ranch LLP and approved a related declaration of restrictive covenant; closing is set for February 27. A density-transfer/rezone work session for Lot 152R was continued to March 19. Council ratified the contract with Wheeler Trigg O'Donnell to conduct an internal investigation, capped at $350,000. Dan Jansen was appointed by paper-ballot straw poll and voice vote to fill the vacant council seat and was sworn in at the meeting.",
    votes: [{"item":"Consent agenda items A–F","outcome":"Passed","tally":""}, {"item":"License agreement with TSG for lift kiosks (item G)","outcome":"Passed","tally":""}, {"item":"Ordinance repealing COVID-19 ordinances, 2nd reading","outcome":"Passed","tally":""}, {"item":"Ordinance prohibiting greywater use, 2nd reading","outcome":"Passed","tally":""}, {"item":"Continue CUP for paddle court to Apr 23","outcome":"Passed","tally":""}, {"item":"Continue lighting code amendment (1st reading) to Apr 23","outcome":"Passed","tally":""}, {"item":"Table MV Housing Authority guidelines","outcome":"Tabled","tally":""}, {"item":"Purchase 5 acres from Alexander Ranch LLP","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/c43cb56c-8567-4d3d-8585-990fa5b27e4a"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-02-05",
    title: "Design Review Board — Feb 5, 2026",
    recap: "The board approved final architectural review for a new single-family home at Lot 629 Double Eagle Drive, continued from January. The applicant had significantly reduced the lighting plan — from 77 fixtures down to 34 — and addressed prior board concerns about chimney size, driveway backout space, and landscaping.\n\nFinal review for Lot 533 Russell Drive was continued to the March 5 meeting. The board cited an incomplete lighting plan (including a non-compliant fixture), unresolved landscaping and fire-mitigation concerns, and a missing materials board.\n\nInitial review for Lot 523R Russell Drive was approved with conditions. The board directed the applicant to relocate a proposed sauna out of the general easement. Members raised questions about standing-seam metal as a siding material and asked for more specification detail before final review.\n\nInitial review for an accessory dwelling unit at Lot 17, 102 Yellow Brick Road — a compact, non-combustible cabin connected to the main house by a 63-foot metal footbridge — was approved with conditions, including an updated construction-mitigation plan.\n\nA specific approval for a general-easement encroachment at Lot 154, 111 San Joaquin Drive — retaining walls and irrigation lines for a landscaped garden area — was approved.\n\nThe board held a work session on the Colorado Wildfire Resiliency Code, which must be adopted by July 1. Staff recommended adopting Chapters 1–4 largely as written and skipping Chapter 5, since the town's existing defensible-space code already meets or exceeds state requirements. No vote was taken; staff will return next month with a draft amendment.\n\nThe board also held a work session on a potential density transfer and rezone at Lot 152R, Country Club Drive — a request to increase an approved 8-condominium project to 14 units, with underground parking reducing curb cuts from 11 to 3. No vote was taken. Members expressed general openness to the density increase but called for greater building articulation, separation between structures, and reduced massing before a formal application.\n\nFinally, the board voted to recommend Town Council approval of amendments to CDC Section 17.5.12 governing lighting regulations, with one amendment: replacing a generic flag reference with a citation to the U.S. Flag Code.",
    votes: [{"item":"Final arch. review — Lot 629 Double Eagle Dr.","outcome":"Passed","tally":""}, {"item":"Final arch. review — Lot 533 Russell Dr.","outcome":"Continued","tally":""}, {"item":"Initial arch. review — Lot 523R Russell Dr.","outcome":"Passed","tally":""}, {"item":"Initial arch. review — ADU, Lot 17, 102 Yellow Brick Rd.","outcome":"Passed","tally":""}, {"item":"GE encroachment — Lot 154, 111 San Joaquin Dr.","outcome":"Passed","tally":""}, {"item":"CDC amendment — lighting regs §17.5.12","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/601aedd6-f28c-41e1-a8e5-af4c2723c0e0"
  },
  {
    sourceKey: "mv",
    sourceLabel: "Mountain Village",
    date: "2026-01-28",
    title: "Mountain Village Town Council — Jan 28, 2026",
    recap: "The council's main business was filling two vacancies left by Mayor Prohaska's resignation. Town attorney Hayley Carmer walked through the Home Rule Charter provisions requiring the seats be filled by council majority vote within 30 days. Scott Pearson was unanimously appointed mayor and Tucker Maggot was unanimously appointed mayor pro tem; both took their oaths of office. Applications for the vacant council seat are open through February 11.\n\nStaff presented an economic recovery update. December sales tax came in roughly 35.6% below the prior year, with in-town retailers down about 46%. Gondola ridership for January is down 27% year-over-year, though the gap has narrowed week by week since the resort reopened. A $100,000 business assistance grant program is being drafted in coordination with TMVOA, which has not yet committed matching funds.\n\nOn the ongoing investigation into recent town management events, the new mayor reported that the town's attorneys are compiling a list of outside law firms to hire. A firm could be selected by end of the following week, with a hoped-for four-week investigation timeline. The council noted the investigation cannot compel outside parties to cooperate. The meeting closed with a move into executive session on Colorado Open Records Act matters.",
    votes: [{"item":"Appoint Scott Pearson as mayor","outcome":"Passed","tally":""}, {"item":"Appoint Tucker Maggot as mayor pro tem","outcome":"Passed","tally":""}],
    videoUrl: "https://media.avcaptureall.cloud/meeting/66650890-1548-4443-97e0-9ec4f350fd9d"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2026-01-08",
    title: "SMART Board of Directors — Jan 8, 2026",
    recap: "At its January 8, 2026 regular meeting, the SMART Board of Directors handled several organizational and policy matters. After receiving public comment from six members of the public and holding a closed executive session regarding the Masson vs. San Miguel County BOCC litigation (with no action taken), the Board approved the meeting agenda, amended December 2025 minutes, and adopted a new SMART Investment Policy (Resolution 2026-2) with five votes in favor and one abstention from Rico representative Gregg Anderson.\n\nThe Board also elected Gregg Anderson as SMART Board Secretary and appointed Anderson and Ashley Story Von Sprecken to the newly established Investment Committee. Directors discussed how SMART might respond to ongoing regional economic uncertainty tied to a potential extended ski area closure. Staff presented the January 2026 Operations Report, highlighting parking at the Lawson Hill Intercept lot and ridership trends. Executive Director David Averill announced the hiring of TJ Burr as a new SMART staff member.",
    votes: [{"item":"Resolution 2026-2 — Adoption of the SMART Investment Policy","outcome":"Passed","tally":"5-0"}, {"item":"Resolution 2026-3 — Board Secretary Election and Investment Committee Appointments","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_March%2012th%202026.pdf#minutes-2026-01-08",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_March%2012th%202026.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2025-12-09",
    title: "SMART Board of Directors — Dec 9, 2025",
    recap: "At its December 9, 2025 regular meeting, the SMART Board of Directors took action on several key year-end items. The Board certified the FY26 mill levy at an effective rate of 1.989 mills, reflecting a temporary credit of 0.097 mills required by the state-mandated cap on property tax revenue growth. The Board also unanimously adopted the FY26 budget and capital plan, which had been developed over the preceding four months and includes pending capital projects. Additionally, the Board approved the 2026 regular meeting schedule, adjusting the December 2026 meeting to a 10:00 a.m. start time.\n\nThe Board discussed but did not vote on the proposed SMART Investment Policy, directing staff to return with a revised version in January 2026 that clarifies the Investment Committee's directive role over the Executive Director's investment decisions, transitions committee membership to at-large Board appointments rather than officer positions, and removes a voting role from the portfolio manager. Staff also reported on operations at the Society Drive properties, ridership trends, and parking at the Lawson Hill Intercept lot. The meeting concluded with a closed executive session for the Executive Director's performance review, after which no action was taken.",
    votes: [{"item":"Resolution 2025-22 — FY26 Mill Levy Certification","outcome":"Passed","tally":""}, {"item":"Resolution 2025-23 — FY26 Budget and Capital Plan Adoption and Appropriations Certification","outcome":"Passed","tally":""}, {"item":"Resolution 2025-24 — 2026 Regular Board Meeting Date Schedule","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_January%208th%202026.pdf#minutes-2025-12-09",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_January%208th%202026.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2025-11-13",
    title: "SMART Board of Directors — Nov 13, 2025",
    recap: "At its November 13, 2025 regular meeting, the SMART Board of Directors approved two resolutions. The board unanimously adopted Resolution 2025-19 to approve the meeting agenda and the September 11, 2025 minutes. It then unanimously adopted Resolution 2025-20, authorizing the FY25 Gondola Project Development Intergovernmental Agreement. Staff presented details on the IGA budget and how it connects to the 2026 workplan; board members emphasized the need for transparency and increasing detail as the gondola project budget grows over time.\n\nThe board also held a substantive discussion on the FY26 budget and capital plan. The key remaining question was the mill levy rate, and the board opted for the scenario incorporating the state-mandated 5.25% revenue growth cap, directing staff to bring a final recommended budget to the December meeting for adoption. Staff also presented the 3rd Quarter 2025 Performance Report covering ridership trends and costs, and the Executive Director provided updates on hiring for a Business and Communications Manager, PlacerAI data tools, and pending grant applications. Commissioner Gleason raised the topic of workforce housing impacts from major construction projects on west end communities and SMART's potential role in addressing them.",
    votes: [{"item":"Resolution 2025-20 — FY25 Gondola Project Development IGA","outcome":"Passed","tally":"5-0"}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_December%209th%202025.pdf#minutes-2025-11-13",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_December%209th%202025.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2025-09-11",
    title: "SMART Board of Directors — Sep 11, 2025",
    recap: "At its September 11, 2025 regular meeting, the SMART Board of Directors took action on four resolutions. The board unanimously adopted the FY25 Budget Amendment (Resolution 2025-16), formalizing adjustments to the current fiscal year budget after discussions held over the August and September meetings. The board also unanimously accepted the FY24 Audit Report (Resolution 2025-17), which included a review of the Single Audit process, and updated its Public Comment Policy (Resolution 2025-18) to give the Board Chair discretion to extend individual speaking time when the situation calls for it.\n\nThe board also held a preliminary discussion on the FY26 budget, reviewing forecasted revenues, anticipated costs, and proposed special projects. A key topic was the mill levy rate for FY26; the board concluded it needs additional information from the Department of Revenue and wants to see what other special districts are doing before making a decision. Staff also presented the September 2025 Operations Report, which prompted brief discussion before the meeting adjourned.",
    votes: [{"item":"Resolution 2025-16 — FY25 Budget Amendment Adoption","outcome":"Passed","tally":"5-0"}, {"item":"Resolution 2025-17 — FY24 Audit Report and Acceptance","outcome":"Passed","tally":"5-0"}, {"item":"Resolution 2025-18 — Public Comment Policy modification","outcome":"Passed","tally":"5-0"}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/Packet2025.11.13_r.pdf#minutes-2025-09-11",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/Packet2025.11.13_r.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2025-08-14",
    title: "SMART Board of Directors — Aug 14, 2025",
    recap: "At its August 14, 2025 regular meeting, the SMART Board approved its agenda and prior meeting minutes, then turned to several financial and operational discussions. Staff introduced a draft Investment Policy modeled on the Roaring Fork Transportation Authority's policy, covering topics such as segregating gondola fund investments, forming a SMART Investment Committee, and permissible investment types; a revised draft will return at a future meeting. The Board also reviewed a proposed FY25 Budget Amendment reflecting unanticipated savings, interest income, and expenditures including bus purchases and gondola project development costs, with formal adoption expected in September.\n\nFor the FY26 preliminary budget, the Board directed staff to assume declining sales tax revenue (−3%), declining lodging tax revenue (−2%), and a 5.25% cap on property tax growth, while also anticipating lower rental income and increased grant revenue from anticipated SB230 funding. Staff presented the 2nd Quarter 2025 Performance Report and the July 2025 Operations Report without significant concerns. The meeting closed with an executive session regarding the legal matter of Masson vs. San Miguel County BOCC.",
    votes: [],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_September%2011th%202025.pdf#minutes-2025-08-14",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_September%2011th%202025.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2025-07-10",
    title: "SMART Board of Directors — Jul 10, 2025",
    recap: "At its July 10, 2025 regular meeting, the SMART Board of Directors unanimously approved the meeting agenda and June 12 meeting minutes. Board member J. Meehan Fee then presented a debrief from a technical gondola tour she participated in across several European systems, covering ropeway technology types, drive systems, cabin design options, station layouts, and a factory visit. Board discussion emphasized that a cabin storage and maintenance facility is a top priority for any new gondola system SMART pursues.\n\nThe Board also received the July 2025 operations report from staff, which flagged an unusual decline in ridership on the Norwood route that falls outside typical seasonal patterns — staff will investigate further. Executive Director David Averill provided updates on CDOT grant opportunities, the ongoing FY2024 financial audit, and the status of pending bus orders. No public comment or roundtable updates were offered, and the meeting adjourned at 4:44 p.m.",
    votes: [],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_August%2014th%202025.pdf#minutes-2025-07-10",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_August%2014th%202025.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2025-06-12",
    title: "SMART Board of Directors — Jun 12, 2025",
    recap: "At its June 12, 2025 virtual regular meeting, the SMART Board of Directors approved the agenda and prior meeting minutes, then turned to a wide-ranging finance discussion. Executive Director Averill reported on revenues received from the voter-approved 3A measure and noted that the board may want to revisit investment strategies beyond the current high-interest money market account; Mogenson and Averill agreed to bring alternative low-risk investment options back to a future meeting. The board also discussed FY26 property tax projections, noting that significantly higher assessed valuations are driving larger tax bills for district residents, and expressed broad support for exploring some degree of property tax relief in the FY26 budget, while acknowledging new state legislation that caps future property tax revenue growth at 5% beginning in FY26.\n\nOperations Manager Distefano presented the June 2025 operations report, covering the rollout of Token Transit for fare payment, a tabletop mass emergency evacuation exercise hosted by San Miguel County, and off-season ridership trends. Averill also updated the board on ongoing legal proceedings related to the 3A election complaint and current CDOT grant activities. No public comment or roundtable updates were offered, and the meeting adjourned at 4:25 p.m.",
    votes: [],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/Packet2025.07.10_r.pdf#minutes-2025-06-12",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/Packet2025.07.10_r.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2025-05-08",
    title: "SMART Board of Directors — May 8, 2025",
    recap: "At its May 8, 2025 regular meeting, the SMART Board unanimously approved the agenda, consent items, and April 10 meeting minutes, with a clarifying amendment specifying that any new percentage fare discount must be evaluated in total rather than stacked on top of existing discounts. The Board also unanimously passed Resolution 2025-11 in support of the Town of Mountain Village's lift tax question, which is headed to the June 2025 municipal ballot. Several directors voiced disappointment that a SMART agreement with TSG had not come to fruition, making the lift tax question all the more significant.\n\nThe Board received the Q1 2025 Performance Report and the May 2025 Operations Report without discussion. The Executive Director's Report focused primarily on the potential hire of a deputy gondola project manager; staff shared a draft job description and collected board input, with further discussions planned for upcoming meetings. No public comments or roundtable updates were offered, and the meeting adjourned at 4:14 p.m.",
    votes: [{"item":"Resolution 2025-11 — Support for Town of Mountain Village lift tax ballot question","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_June%2012th%202025.pdf#minutes-2025-05-08",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_June%2012th%202025.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2025-04-10",
    title: "SMART Board of Directors — Apr 10, 2025",
    recap: "At the April 10, 2025 regular meeting, the SMART Board of Directors — with representatives from the Town of Telluride and Town of Mountain Village — took up several transit operations matters. The main discussion centered on new pass products to be offered through the Token Transit app. After some debate about annual and biannual options, the Board settled on discounted monthly passes as the preferred offering, approving a 20% discount off the standard fare. The Board also agreed to provide a deeper 25% discount for seniors and students.\n\nBoard members received updates on March 2025 ridership and operations, and Executive Director Averill briefed the Board on preliminary formula funding from the Clean Transit Enterprise, a conversation with Representative Hurd's office, and vehicle replacement planning. The Board held two executive sessions — one on the Executive Director's work plan and one for legal consultation regarding the Masson vs. San Miguel County BOCC lawsuit — taking no action from either session before adjourning at 5:10 p.m.",
    votes: [{"item":"SMART Pass — 20% discount on monthly passes","outcome":"Passed","tally":""}, {"item":"SMART Pass — 25% discount for seniors and students","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_May%208th%202025.pdf#minutes-2025-04-10",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_May%208th%202025.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2025-03-13",
    title: "SMART Board of Directors — Mar 13, 2025",
    recap: "At the March 13, 2025 regular meeting, the SMART Board of Directors first heard public comment from Rico's Town Manager about crowding on the Rico bus route, prompting a discussion about expanding the mid-sized bus fleet to meet growing ridership demand. The board then approved its agenda and the prior meeting's minutes without dissent.\n\nThe most significant action of the meeting concerned a proposed funding agreement with Telluride Ski and Golf (TSG). A last-minute modified offer from TSG arrived too late for inclusion in the meeting packet, leading the board to enter a closed Executive Session with legal counsel to review negotiating options. After returning from Executive Session and reviewing TSG's revised proposal, the board unanimously voted to deny Resolution 2025-9, rejecting ratification of the agreement. In other business, staff reported on February ridership figures, the newly launched Montrose–Telluride route, the Transit Royale rollout, and ongoing research into bus Wi-Fi. The Executive Director also provided updates on gondola station area planning efforts in the Towns and the status of current state and federal grant applications.",
    votes: [{"item":"Resolution 2025-9 — Ratification of funding agreement with Telluride Ski and Golf","outcome":"Failed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_April%2010th%202025.pdf#minutes-2025-03-13",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_April%2010th%202025.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2025-03-03",
    title: "SMART Board of Directors Special — Mar 3, 2025",
    recap: "The March 3 special meeting was called primarily to allow the SMART Board to convene in executive session on two separate matters. The first executive session, held from 3:04 to 3:50 p.m., addressed negotiating positions and strategy related to the TSG funding agreement. The second executive session, held from 3:51 to 4:31 p.m., concerned pending litigation in the matter of Masson vs. BOCC et al. No action was taken coming out of either executive session.\n\nThe only formal vote of the meeting was the unanimous approval of the special meeting agenda (Resolution 2025-7). There were no public comments, no operational or project updates, and no round table reports offered. The meeting adjourned at 4:33 p.m.",
    votes: [],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_March%2013th%202025.pdf#minutes-2025-03-03",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_March%2013th%202025.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2025-02-13",
    title: "SMART Board of Directors — Feb 13, 2025",
    recap: "At the February 13 regular meeting, the SMART Board took action on five resolutions. The board approved an extension of the lease for Telluride Crossfit and Gymnastics Academy at 137 Society Drive, contingent on CDOT approval, and adopted a Memorandum of Understanding with San Miguel County covering emergency services. The board also approved an amendment to the Intergovernmental Agreement for the Gondola Project Development and adopted SMART's Strategic Operating Plan, a comprehensive document developed with consultant Fehr and Peers that outlines bus and vanpool service expansion recommendations and associated capital needs. The board discussed how to publicize the final plan and noted minor edits needed to reflect current conditions.\n\nStaff also presented the 4th Quarter 2024 and full-year 2024 performance summaries, as well as the January 2025 operations report, which included updates on the Montrose route and spring off-season preparations. No significant concerns were raised on either report. The board then entered executive session to discuss negotiating positions and strategy, exiting with no action taken. All five resolutions passed unanimously.",
    votes: [{"item":"Resolution 2025-3 — Extension of Lease for Telluride Crossfit and Gymnastics Academy","outcome":"Passed","tally":""}, {"item":"Resolution 2025-4 — Emergency Services MOU with San Miguel County","outcome":"Passed","tally":""}, {"item":"Resolution 2025-5 — Gondola Project Development IGA Amendment","outcome":"Passed","tally":""}, {"item":"Resolution 2025-6 — SMART Strategic Operating Plan Adoption","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_March%2013th%202025.pdf#minutes-2025-02-13",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_March%2013th%202025.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2025-01-09",
    title: "SMART Board of Directors — Jan 9, 2025",
    recap: "At its January 9, 2025 regular meeting, the SMART Board took up several key items. The only formal vote was the approval of the meeting agenda, consent items, and prior meeting minutes, which passed without objection. Two resolutions were deferred: Resolution 2025-2, an Emergency Services Agreement with San Miguel County, was tabled pending minor County-requested revisions and will return at the February meeting. Similarly, the Board discussed SMART's potential financial participation in the Gondola Project Development IGA and reached consensus that SMART should contribute financially, directing staff to amend the IGA accordingly for consideration at the February meeting.\n\nThe Board also received the December 2024 Operations Report without significant concerns. An Executive Session was held for the Executive Director's performance review, lasting from 4:35 p.m. to 5:31 p.m. A second agendized Executive Session on negotiations strategy was tabled by the Board. Public comment was offered by Lee Zeller regarding lodging tax implementation and a request for a special meeting on that subject. The meeting adjourned at 5:32 p.m.",
    votes: [],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Packet_February-13th-2025.pdf#minutes-2025-01-09",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Packet_February-13th-2025.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2024-12-12",
    title: "SMART Board of Directors — Dec 12, 2024",
    recap: "At the December 12, 2024 regular meeting, the SMART Board unanimously approved five resolutions covering routine governance and financial matters. The board certified FY24 mill levies, adopted the 2025 budget and capital spending plan, set meeting dates for 2025 (with a possible July cancellation to be decided later), and elected board officers for 2025–2026: Mogenson as Chair, Fee as Vice-Chair, Brown as Treasurer, and Dillsworth as Secretary.\n\nThe board also held a discussion on fares for out-of-district routes, as all in-district services are now fare-free following the passage of Ballot Question 3A. Fares for the Norwood and Nucla/Naturita routes were left unchanged for now, and staff was directed to explore automatic fare collection options. For the new Montrose route, the board agreed on a $5.00 one-way fare ($10.00 round trip) from Montrose to Telluride and a $4.00 one-way fare ($8.00 round trip) from Ridgway to Telluride. The board also held two executive sessions covering contract negotiations and a personnel matter (Executive Director performance review).",
    votes: [{"item":"Resolution 2024-21 — FY24 Mill Levy Certifications","outcome":"Passed","tally":"5-0"}, {"item":"Resolution 2024-22 — Approval of FY25 Budget, Capital Plan and Spending","outcome":"Passed","tally":"5-0"}, {"item":"Resolution 2024-23 — 2025 Meeting Dates","outcome":"Passed","tally":"5-0"}, {"item":"Resolution 2024-24 — 2025–2026 Board Officer Elections","outcome":"Passed","tally":"5-0"}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_January%209th%202025.pdf#minutes-2024-12-12",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_January%209th%202025.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2024-11-14",
    title: "SMART Board of Directors — Nov 14, 2024",
    recap: "The SMART Board of Directors held its November 2024 regular meeting, addressing several policy and budget topics. Following the passage of Ballot Question 3A, the Board briefly debriefed on next steps with no concerns raised. Staff presented a fare policy discussion, with the Board agreeing to make routes within the SMART district — including Rico and Down Valley — free, potentially effective December 1, 2024, since annual budget targets had already been met. Discussion of a proposed Montrose route prompted questions about farebox recovery at a $4.00 fare and how to handle riders from non-contributing communities like Nucla, Naturita, and Redvale; staff was directed to analyze appropriate subsidy levels for out-of-district riders.\n\nThe Board also reviewed the draft FY25 budget and capital plan. After minimal discussion, directors instructed staff to increase a proposed 0.5 FTE position to a full 1.0 FTE and to plan for hiring a financial or business manager in FY25. The 3rd Quarter 2024 Performance Report and the October 2024 Operations Report were presented without significant questions. The Board then entered a brief executive session related to negotiating positions and strategy before adjourning.",
    votes: [],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_December%2012th%202024.pdf#minutes-2024-11-14",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_December%2012th%202024.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2024-10-10",
    title: "SMART Board of Directors — Oct 10, 2024",
    recap: "At its October 10, 2024 regular meeting, the SMART Board of Directors took up several significant topics. The board unanimously approved the meeting agenda and the prior month's minutes. Staff provided an update on the pending TSG Agreement, discussing key terms such as fees, local exemptions, funding flexibility, and the urgency of getting the agreement executed. The board also received a presentation from consultant Sydney Provan of Fehr and Peers on the finalized Strategic Operating Plan, which outlined two sets of service expansion recommendations depending on whether the ballot measure (3A) passed or failed. If passed, improvements would be phased, with fare-free service within the SMART district potentially available immediately upon board approval.\n\nDirector Joe Dillsworth advocated for an additional round trip between Rico and Telluride, while other board members discussed the balance between capital investments and service improvements and the need for additional buses with expanded service. Provan agreed to include estimated capital costs in the final report. Staff also presented two draft FY25 budget scenarios accounting for the outcome of the 3A vote, incorporating new contract rates and a potential 0.5 FTE staff addition. The board then entered executive session to discuss negotiation strategy before adjourning.",
    votes: [],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_November%2014th%202024.pdf#minutes-2024-10-10",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_November%2014th%202024.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2024-09-05",
    title: "SMART Board of Directors — Sep 5, 2024",
    recap: "At its September 5, 2024 regular meeting, the SMART Board of Directors took action on three resolutions. The board unanimously approved the meeting agenda and August 8 minutes, then turned its attention to a significant governance matter: referring a ballot question to registered SMART electors for the November 2024 election. Executive Director Averill provided background on the importance of the November timing, and the board discussed the process for developing the ballot package and finalizing ballot language. A member of the public, Douglas Tooley, offered comment during the public hearing on the gondola planning process and ballot question development before the board voted unanimously to approve Resolution 2024-15.\n\nThe board also unanimously accepted the FY2023 audited financial statements under Resolution 2024-16, with no concerns raised. Staff presented the September 2024 Operations Report without significant board questions. The board then entered a nearly one-hour executive session related to negotiation positions and strategy, after which no further public business was conducted and the meeting adjourned at 4:42 p.m.",
    votes: [{"item":"Resolution 2024-15 — Referring a Ballot Question to Registered Electors of SMART","outcome":"Passed","tally":""}, {"item":"Resolution 2024-16 — FY23 Audit Report and Acceptance","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_October%2010th%202024.pdf#minutes-2024-09-05",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_October%2010th%202024.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2024-08-08",
    title: "SMART Board of Directors — Aug 8, 2024",
    recap: "At its August 8, 2024 regular meeting, the SMART Board of Directors handled several items of business. The board unanimously approved the meeting agenda and the prior month's minutes, then turned its attention to Resolution 2024-13, which authorizes SMART to move forward with a November 2024 ballot question. As part of that discussion, the board designated Director Harvey Mogenson to serve as the Designated Election Official responsible for referring the question to voters. The board also received a brief update on gondola planning activities, with staff previewing topics scheduled for the August 19th Gondola Subcommittee meeting.\n\nStaff also presented the August 2024 Operations Report and the 2024 Second Quarter Performance Report, covering year-to-date ridership, service delivery, and cost measures; the board raised no significant concerns with either report. The meeting included an executive session lasting approximately one hour, held pursuant to Colorado's Open Meetings Law, for the purpose of negotiation strategy and instructing negotiators. No public roundtable updates were offered and the meeting adjourned at 4:42 p.m.",
    votes: [{"item":"Resolution 2024-13 — Preparing SMART for a November 2024 Ballot Question","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet%20for%20September%205th%202024.pdf#minutes-2024-08-08",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet%20for%20September%205th%202024.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2024-07-11",
    title: "SMART Board of Directors — Jul 11, 2024",
    recap: "At its July 11, 2024 regular meeting, the SMART Board unanimously adopted Resolution 2024-11 amending the SMART Governing Intergovernmental Agreement (IGA), noting that all member jurisdictions had already approved the change. The Board also heard a brief update on gondola planning activities, with a preview of topics slated for the July 15 Gondola Subcommittee meeting.\n\nThe Board discussed route alternatives as part of the SMART Strategic Operating Plan, with Fehr and Peers presenting service change options informed by a Board survey and public input. Key directions included a preference for an incremental approach to combining the Lawson Hill and Mountain Village routes, follow-up with the Telluride R1 School District on Rico route service, potential service agreement talks with the Town of Norwood for expanded Down Valley service, and a request for financial scenarios tied to an upcoming election outcome. Staff was directed to plan a retreat to finalize next steps. The Board also received the July 2024 Operations Report before entering Executive Session.",
    votes: [{"item":"Resolution 2024-11 — Amendment to the SMART Governing IGA","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_August%208th%202024.pdf#minutes-2024-07-11",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_August%208th%202024.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2024-06-13",
    title: "SMART Board of Directors — Jun 13, 2024",
    recap: "At its June 13, 2024 regular meeting, the SMART Board of Directors received a brief update on gondola planning activities, including a preview of topics scheduled for the June 17th Gondola Subcommittee meeting. Staff and consultants from Fehr & Peers presented an analysis of peer agency fare structures and potential alternatives for SMART's own fare model. While no formal decision was reached, the Board expressed a general preference for a fare-free model within the SMART district taxing boundary, paired with a zonal fare structure for the broader service area; refined alternatives are to be presented at a future meeting.\n\nThe Board also received the May 2024 Operations Report and an Executive Director's update covering the FY24 financial audit process, rolling stock, grants, and outside meetings. The meeting included an executive session related to negotiations strategy, as authorized under Colorado's Open Meetings Law and SMART Bylaws. The sole recorded vote was unanimous approval of the agenda and the May 9, 2024 meeting minutes.",
    votes: [],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_July%2011th%202024.pdf#minutes-2024-06-13",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_July%2011th%202024.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2024-05-09",
    title: "SMART Board of Directors — May 9, 2024",
    recap: "At its May 9, 2024 regular meeting, the SMART Board of Directors approved the meeting agenda and prior meeting minutes unanimously. Executive Director David Averill provided updates on gondola planning activities, including legislative matters, a potential tax mix for a November 2024 ballot question, and revised cost estimates, which generated no significant board concerns.\n\nOperations Manager Kari Distefano presented several potential service changes and enhancements under the SMART Strategic Operating Plan project; the board requested a follow-up workshop to continue that discussion. Distefano also presented the 1st Quarter 2024 Performance Report and the May 2024 Operations Report, both without significant board concern. Averill updated the board on rolling stock, grants, and outside appointments. The board then convened an executive session regarding negotiating positions and strategy before adjourning at 4:40 p.m.",
    votes: [],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_061324.pdf#minutes-2024-05-09",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_061324.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2024-04-11",
    title: "SMART Board of Directors — Apr 11, 2024",
    recap: "At its April 11, 2024 regular meeting, the SMART Board of Directors unanimously approved the meeting agenda and the prior month's minutes (Resolution 2024-6), then unanimously adopted an amendment to the Gondola Intergovernmental Agreement (Resolution 2024-7) with no substantive questions or concerns raised.\n\nThe board also received informational updates on several ongoing matters: the status of the SMART Governing IGA amendment being considered by local governments; gondola planning activities, including campaign timeline, revenue scenarios, potential ballot language, and a legislative update; the April 2024 operations report from staff; and the Executive Director's report covering rolling stock, grants, outside meetings, and the upcoming CASTA conference in Fort Collins. No public comment was offered and no roundtable updates were provided.",
    votes: [{"item":"Resolution 2024-7 — Gondola IGA Amendment","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_May%209th%202024.pdf#minutes-2024-04-11",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_May%209th%202024.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2024-03-14",
    title: "SMART Board of Directors — Mar 14, 2024",
    recap: "At the March 14, 2024 regular meeting, the SMART Board of Directors unanimously approved the meeting agenda and the prior month's minutes under Resolution 2024-5. Staff presented a progress report on the Strategic Operating Plan, outlining activities completed to date and the next steps ahead. The board also received an update on the ongoing SMART Governing IGA amendment process, with the Executive Director noting that no substantive changes beyond those previously identified would be brought forward for consideration.\n\nThe board heard updates on gondola planning activities, including a pending grant amendment, a shift in grant strategy, highlights from recent gondola tours, and an overview of the campaign timeline. Kari Distefano presented the March 2024 Operations Report, and Executive Director David Averill reported on rolling stock matters, grant pursuits, the legislative session, and outside meetings attended on behalf of SMART. No public comment or roundtable updates were offered, and the meeting adjourned at 4:23 p.m.",
    votes: [],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Packet_April%2011th%202024.pdf#minutes-2024-03-14",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Packet_April%2011th%202024.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2024-02-08",
    title: "SMART Board of Directors — Feb 8, 2024",
    recap: "At its February 8, 2024 regular meeting, the SMART Board of Directors unanimously approved Resolution 2024-4, adopting the meeting agenda and the January 5, 2024 minutes with a minor name correction for alternate director Rick Gomez. Staff then provided informational presentations on two topics: an introductory discussion on the need to update SMART's Intergovernmental Agreement (IGA) to reflect changes in Colorado State Statute, and the 4th Quarter 2023 Performance Report, which covered ridership trends compared to Q3 2023, incidents and complaints, and on-time performance metrics.\n\nThe board also received the February 2024 Operations Report, which included updates on the Strategic Operating Plan and monthly ridership figures. Following the public portion of the meeting, the board convened an executive session under Colorado's Open Meetings Law to discuss negotiating positions and strategy, adjourning the session after approximately 53 minutes with no formal action taken. No public comment was offered, and no roundtable updates were provided.",
    votes: [],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Meeting-Packet-March-14-2024.pdf#minutes-2024-02-08",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Meeting-Packet-March-14-2024.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2024-01-05",
    title: "SMART Board of Directors — Jan 5, 2024",
    recap: "At its January 5, 2024 regular meeting, the SMART Board of Directors unanimously approved three resolutions in a short 36-minute session. The board first approved the meeting agenda and the prior meeting's minutes, then certified the mill levies needed to fund SMART's operations for fiscal year 2024. Finally, the board adopted the full fiscal year 2024 budget, capital plan, and appropriations after Executive Director David Averill recapped prior discussions on the budget's development; no concerns or questions were raised on any of the financial items.\n\nOn the operations side, Deputy Director Kari Distefano presented the January 2024 operations report, which included an update on planning for a new Montrose route and a monthly ridership summary. No public comments were received, and no round-table updates were offered by board members. The meeting adjourned at 3:37 p.m.",
    votes: [{"item":"Resolution 2024-2 — Mill Levy Certification for FY24","outcome":"Passed","tally":""}, {"item":"Resolution 2024-3 — Adoption of Fiscal Year 2024 Budget, Capital Plan, and Appropriations","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_020824.pdf#minutes-2024-01-05",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_020824.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2023-12-14",
    title: "SMART Board of Directors — Dec 14, 2023",
    recap: "At its December 14, 2023 regular meeting, the SMART Board of Directors handled three action items and received informational reports. The board unanimously selected a consultant team—AECOM, Design Workshop, Iron Mountain Engineering, and PST Engineering—to provide on-call services for gondola work and smaller SMART capital projects. The board also unanimously approved the 2024 meeting calendar, adjusting the January date forward by one week to accommodate the State's budget filing deadlines.\n\nIn addition to the votes, staff presented the 3rd Quarter FY2023 Performance Report, covering ridership, on-time performance, complaint monitoring, and cost per rider, as well as the December 2023 Operations Report, which included updates on Montrose route planning, the Strategic Operating Plan, and monthly ridership figures. The board then went into executive session for just over an hour to conduct the Executive Director's performance review, after which the meeting adjourned.",
    votes: [{"item":"Resolution 2023-27 — Consultant team selection for On-Call Services RFQ","outcome":"Passed","tally":""}, {"item":"Resolution 2023-28 — Establishing SMART Board of Directors Meeting Dates for 2024","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_January%205th%202024.pdf#minutes-2023-12-14",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_January%205th%202024.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2023-11-09",
    title: "SMART Board of Directors — Nov 9, 2023",
    recap: "At its November 9, 2023 regular meeting, the SMART Board unanimously approved the agenda and October meeting minutes, then turned to two significant gondola-related items. The board approved an Intergovernmental Agreement (Resolution 2023-24) formalizing cost-sharing among participating jurisdictions for the planning and development phase of the regional Gondola Project. The board also established the Gondola Advisory Committee (Resolution 2023-25), adjusting its membership composition following discussion to include a designated 'Mountain Village Entity' category.\n\nThe board also received informational reports on third-quarter FY2024 financials and the October 2023 operations update, which included planning progress on a new Montrose route, off-season service details, a paired ridership analysis examining regional origin-destination patterns, and current ridership figures. The board then convened a brief executive session related to negotiation strategy, after which no action was taken. The meeting adjourned at 4:26 p.m.",
    votes: [{"item":"Resolution 2023-24 — Intergovernmental Agreement for Cost-Sharing of the Gondola Project Planning and Development Phase","outcome":"Passed","tally":""}, {"item":"Resolution 2023-25 — Establishing the Gondola Advisory Committee (with modified membership)","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_December%2014th%202023.pdf#minutes-2023-11-09",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_December%2014th%202023.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2023-10-12",
    title: "SMART Board of Directors — Oct 12, 2023",
    recap: "At the October 12, 2023 regular meeting, the SMART Board unanimously approved the agenda and prior meeting minutes, then unanimously voted to award a new transit operations and maintenance contract to San Juan Mountain Ventures, doing business as Telluride Express. Staff noted that the company's proposal responded fully to RFP 2023-2 requirements and that proposed pricing was consistent with comparable transit agencies across Colorado.\n\nThe board also reviewed a draft FY2024 budget incorporating updated contract rates, the possibility of adding a 0.5 FTE staff position, and funding for special projects, though little discussion took place. Staff provided an operations update covering the Meadows Trail underpass design project, the Strategic Operating Plan, the upcoming Fall 2024 off-season schedule, and monthly ridership figures. The meeting adjourned at 3:47 p.m.",
    votes: [{"item":"Resolution 2023-22 — Selection of San Juan Mountain Ventures (DBA Telluride Express) for Contracted Transit Operations","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Packet_November-9th-2023.pdf#minutes-2023-10-12",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Packet_November-9th-2023.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2023-09-14",
    title: "SMART Board of Directors — Sep 14, 2023",
    recap: "At the September 14, 2023 regular meeting, the SMART Board unanimously approved the agenda, prior meeting minutes, and the FY22 financial audit report. Executive Director David Averill presented the audited financial statements without any questions or concerns raised by directors. The board also held a preliminary discussion on the FY24 budget, covering topics such as sales tax revenue forecasting, anticipated increases in property tax revenues, and RETA contributions; a draft FY24 budget will be brought forward at the October meeting.\n\nOperations Manager Kari Distefano provided updates on the Meadows Trail underpass design project, a transit propensity analysis for Montrose and Ridgway, and monthly ridership figures. Averill additionally briefed the board on gondola transition planning activities, an employee housing opportunity under consideration, and an upcoming vehicle delivery. The meeting adjourned at 3:55 p.m.",
    votes: [{"item":"Resolution 2023-20 — Acceptance of FY22 Financial Audit and Report","outcome":"Passed","tally":"5-0"}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/October%2012th%202023%20SMART%20Board%20Meeting%20packet_101223.pdf#minutes-2023-09-14",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/October%2012th%202023%20SMART%20Board%20Meeting%20packet_101223.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2023-08-10",
    title: "SMART Board of Directors — Aug 10, 2023",
    recap: "At its August 10, 2023 regular meeting, the SMART Board of Directors unanimously approved the meeting agenda and the prior month's minutes under Resolution 2023-18. The board then received informational reports from staff: Executive Director David Averill presented the FY23 Second Quarter Performance Report, covering key metrics such as ridership, cost per passenger, and passenger complaints, as well as the Second Quarter Financials Report, which reviewed year-to-date revenues and expenses and prompted discussion about facility repair and maintenance costs.\n\nOperations Manager Kari Distefano provided the August Operations Report, including a recap of a recent Community Advisory Committee meeting, ridership updates, and off-season service performance. Averill also shared executive updates on gondola transition planning, a potential Ilium property purchase, grant opportunities, and a possible employee housing opportunity. No public comment was offered, and the meeting adjourned at 3:41 p.m.",
    votes: [],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_%20September%2014th%202023.pdf#minutes-2023-08-10",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_%20September%2014th%202023.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2023-06-08",
    title: "SMART Board of Directors — Jun 8, 2023",
    recap: "At the June 8, 2023 regular meeting, the SMART Board of Directors approved its agenda and the prior month's meeting minutes without dissent. The board then heard a presentation from Executive Director David Averill on a draft mid-year FY23 budget and capital plan amendment, which addressed both unanticipated expenses and unanticipated revenues requiring appropriation. Much of the discussion centered on mandated accessibility updates to the SMART website and their associated costs; the board directed staff to provide additional detail on the scope of the work and to explore cost-reduction options.\n\nThe board also received the June 2023 Operations Report from Kari Distefano, which generated no discussion. Averill provided updates during his Executive Director's report on the FY22 audit, gondola subcommittee activities, a pending property purchase, and upcoming personal travel. The meeting adjourned at 3:47 p.m.",
    votes: [],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Packet_July%2013th%202023.pdf#minutes-2023-06-08",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Packet_July%2013th%202023.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2023-05-11",
    title: "SMART Board of Directors — May 11, 2023",
    recap: "At the May 11, 2023 regular meeting, the SMART Board of Directors approved two resolutions. The board unanimously adopted Resolution 2023-13, approving the meeting agenda and the April 13, 2023 meeting minutes. They also unanimously adopted Resolution 2023-14, selecting Fehr and Peers as the consultant team to assist with developing a new Strategic Operating Plan following an RFP and review process.\n\nExecutive Director David Averill provided Q1 2023 performance and financial reports, which prompted no concerns from the board. Averill also gave updates on House Bill 1101, ongoing property purchase negotiations, and gondola subcommittee activities, and introduced Amber Kyle-Blake as the new gondola senior project manager. The board discussed elements of a pending intergovernmental agreement (IGA) for cost sharing during the project development and planning phase, in anticipation of a potential November 2024 ballot question related to the gondola project.",
    votes: [{"item":"Resolution 2023-14 — Selection of Fehr and Peers for Strategic Operating Plan","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_June%208th%202023.pdf#minutes-2023-05-11",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_June%208th%202023.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2023-04-13",
    title: "SMART Board of Directors — Apr 13, 2023",
    recap: "At its April 13, 2023 regular meeting, the SMART Board of Directors received operational updates from staff, including progress on the Swiftly real-time bus app, Spring Offseason service adjustments, a new online payment feature for vanpool customers, and ongoing marketing efforts. Executive Director David Averill also briefed the Board on the status of HB1101, vehicle orders, and gondola subcommittee activities.\n\nThe Board held two executive sessions: the first addressed matters related to the Mountain Village Gondola, and the second focused on strategy for a potential real estate acquisition. Following those closed sessions, the Board adopted Resolution 2023-10 concerning the gondola and Resolution 2023-12 authorizing SMART to enter into a contract for the purchase of real property. All motions passed without recorded dissent, and the meeting adjourned at 3:42 p.m.",
    votes: [{"item":"Resolution 2023-12 — Authorization to enter into contract for purchase of real property","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Packet_May%2011th%202023.pdf#minutes-2023-04-13",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Packet_May%2011th%202023.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2023-03-09",
    title: "SMART Board of Directors — Mar 9, 2023",
    recap: "At the March 9, 2023 regular meeting, the SMART Board of Directors approved four resolutions. The board unanimously extended Telluride Crossfit and Gymnastics' lease at 137 Society Drive for another 12 months, and voted to opt out of Colorado's new paid Family and Medical Leave Insurance (FAMLI) program, noting that SMART already provides comparable paid leave to its employees. The board also adopted the final Specialized Transit Roadmap, a planning document developed with consultant Fehr and Peers to improve service for older adults and people with disabilities, with an emphasis on building regional partnerships to carry out the plan's recommendations.\n\nBeyond the formal votes, the board discussed SMART's investment strategy for its cash reserves. Staff presented options including placing funds with the Colorado Trust, but the board directed staff to continue using Alpine Bank's money market account, which has recently seen stronger interest earnings, while continuing exploratory conversations with the Colorado Trust. The Executive Director also briefed the board on active grant pursuits, state legislative efforts related to RTA property tax authority and sales tax cap increases, and the upcoming Southwest Transit Association annual meeting in Denver.",
    votes: [{"item":"Resolution 2023-8 — Lease extension for 137 Society Drive with Telluride Crossfit and Gymnastics","outcome":"Passed","tally":""}, {"item":"Resolution 2023-9 — Opt out of Colorado's paid Family and Medical Leave Insurance (FAMLI) Program","outcome":"Passed","tally":""}, {"item":"Resolution 2023-10 — Adoption of Specialized Transit Road Map for older adults and people with disabilities","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_April%2013th%202023.pdf#minutes-2023-03-09",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_April%2013th%202023.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2023-02-09",
    title: "SMART Board of Directors — Feb 9, 2023",
    recap: "At its February 9, 2023 regular meeting, the SMART Board of Directors unanimously approved all three resolutions brought before it. The board selected Blair and Associates as SMART's new independent auditor (Resolution 2023-5) following a staff-led review of candidates. The board also adopted a Gondola Resolution of Intent (Resolution 2023-6), affirming the agency's continued commitment to the gondola planning process and directing Executive Director Averill to negotiate an agreement with regional partners that clarifies roles and responsibilities going forward, including the creation of a project manager position.\n\nIn addition to the votes, the board received informational updates on fourth-quarter 2022 performance measures and financials, which highlighted positive ridership trends alongside rising maintenance costs. Staff also presented the December 2022 operations report and an executive director's update covering recent grant activity, state legislative developments affecting Colorado RTAs — including potential property tax authority and a higher sales tax cap — and rolling stock matters. No public comment was offered and no roundtable items were raised.",
    votes: [{"item":"Resolution 2023-5 — Selection of Blair and Associates for outside auditing services","outcome":"Passed","tally":""}, {"item":"Resolution 2023-6 — Gondola Resolution of Intent","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_March%209th%202023.pdf#minutes-2023-02-09",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_March%209th%202023.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2022-12-08",
    title: "SMART Board of Directors — Dec 8, 2022",
    recap: "At its December 8, 2022 regular meeting, the SMART Board of Directors addressed several end-of-year administrative and financial items. The board approved its agenda and the prior month's minutes with a note that Joe Dillsworth was in attendance, then unanimously certified the fiscal year 2023 mill levies and adopted the FY 2023 budget, capital plan, and spending appropriations. The board also set its 2023 meeting schedule, continuing the tradition of holding meetings on the second Thursday of each month at 3 p.m.\n\nThe board elected officers for 2023/2024, notably splitting the previously combined Secretary/Treasurer role into two positions: Joe Dillsworth as Chair, Patrick Berry as Vice-Chair, Meehan Fee as Treasurer, and Lance Waring as Secretary. Staff provided the October 2022 operations update, and board member Patrick Berry offered a brief update on the Chondola project. All five resolutions passed unanimously, and the meeting adjourned at 9:40 a.m.",
    votes: [{"item":"Resolution 2022-20 — Fiscal Year 2023 Mill Levy Certifications","outcome":"Passed","tally":""}, {"item":"Resolution 2022-21 — Fiscal Year 2023 Budget, Capital Plan, and Spending Appropriations","outcome":"Passed","tally":""}, {"item":"Resolution 2022-22 — 2023 Board Meeting Dates","outcome":"Passed","tally":""}, {"item":"Resolution 2022-23 — Election of Board Officers for 2023/2024","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_%20January%2012th%202023.pdf#minutes-2022-12-08",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_%20January%2012th%202023.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2022-11-10",
    title: "SMART Board of Directors — Nov 10, 2022",
    recap: "At its November 10, 2022 regular meeting, the SMART Board unanimously approved the agenda, consent items, and prior meeting minutes, then unanimously approved Resolution 2022-18 authorizing a Memorandum of Understanding with Continuum of Colorado Inc. and the Colorado Department of Transportation to transfer a transit vehicle into SMART's fleet. Executive Director David Averill walked the board through the vehicle transfer process and next steps needed to put the vehicle into service.\n\nThe board also received several informational presentations: the 3rd Quarter 2022 Performance Report (highlighting increased ridership and lower costs per passenger trip, though with some upticks in road calls and passenger complaints), the 3rd Quarter 2022 Financials Report, a draft FY23 Capital Plan with project descriptions and grant funding options, and an October 2022 Operations Update. Averill additionally reported on grant statuses and vehicle procurement progress. The meeting concluded with two closed executive sessions covering a potential real estate transaction and the Executive Director's performance review; no action was taken in either session.",
    votes: [{"item":"Resolution 2022-18 — MOU with Continuum of Colorado Inc. and CDOT for Transit Vehicle Transfer","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Packet_%20December%208th%202022.pdf#minutes-2022-11-10",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Packet_%20December%208th%202022.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2022-10-13",
    title: "SMART Board of Directors — Oct 13, 2022",
    recap: "At its October 13, 2022 virtual regular meeting, the SMART Board of Directors unanimously approved the September 8 consent agenda and the August 11 meeting minutes. The board then heard several informational updates: a presentation on the Older Adults and Disabled Mobility Gaps Study, a draft FY23 operating budget that accounts for rising fuel, labor, and maintenance costs while remaining balanced, and a September operations report covering the upcoming fall off-season schedule, household access to SMART routes, planning for new Lawson Hill–Mountain Village service, marketing efforts, and ridership figures.\n\nExecutive Director Averill also briefed the board on the Meadows Underpass design project, recent outside meetings and conferences, vehicle procurement progress, and follow-up on the FY21 financial audit. The board then entered executive session to discuss a potential real estate transaction, but no action was taken. No public comment was offered and no round-table updates were provided. The meeting adjourned at 4:45 p.m.",
    votes: [],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/1-SMART-Board-Packet_%20November%2010th%202022.pdf#minutes-2022-10-13",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/1-SMART-Board-Packet_%20November%2010th%202022.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2022-09-08",
    title: "SMART Board of Directors — Sep 8, 2022",
    recap: "At its September 8, 2022 regular meeting, the SMART Board of Directors unanimously approved the meeting agenda and August minutes, then unanimously accepted the FY21 Audit Report after discussion of the audit process and Single Audit findings. The board also received a preliminary overview of FY23 budget revenue assumptions and expected expenditure changes, directing staff to bring a draft FY23 Budget and Capital Plan to the October meeting.\n\nThe board discussed SMART's potential expanded role in the regional gondola planning process, noting the Leadership Committee's desire for greater SMART involvement. Staff was asked to return with a proposed resolution of intent clarifying SMART's commitments before any enhanced role is assumed. Additional topics included a strategic plan update—with a new planning grant effort targeting a 2023 launch and 2024 completion—an August operations report covering the Zero Fare campaign, the Lawson Hill to Mountain Village pilot route, and ridership data, as well as executive director updates on grants and the CIRSA risk audit. The meeting concluded with an executive session regarding a potential real estate transaction.",
    votes: [{"item":"Resolution 2022-15 — Acceptance of FY21 Audit Report","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-meeting-packet_October-13th-2022.pdf#minutes-2022-09-08",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-meeting-packet_October-13th-2022.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2022-08-11",
    title: "SMART Board of Directors — Aug 11, 2022",
    recap: "At its August 11, 2022 regular meeting, the SMART Board of Directors unanimously approved the agenda, consent items, and the June 9, 2022 meeting minutes. The board received a second-quarter FY22 performance report covering ridership trends, cost-per-passenger metrics, and the impact of rising fuel costs, as well as a financial update showing strong revenues and a favorable overall fiscal position for SMART.\n\nThe board also heard an operations update for June and July, including progress on the Older Adults and Disabled Mobility Gaps Study and marketing and ridership efforts. Executive Director David Averill reported on grant activity, the Meadows Underpass design project, and the status of the FY21 fiscal audit. The meeting concluded with an executive session to discuss a potential real estate transaction, including negotiation positions and strategy regarding possible property acquisition.",
    votes: [],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20packet_September%208%202022.pdf#minutes-2022-08-11",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20packet_September%208%202022.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2022-06-09",
    title: "SMART Board of Directors — Jun 9, 2022",
    recap: "At its June 9, 2022 regular meeting, the SMART Board unanimously approved three resolutions. The board extended the lease for Telluride Gymnastics, LLC at the 137 Society Drive property and adopted a supplemental FY22 Budget along with a revised FY22 Capital Plan, building on discussion from the previous month's meeting.\n\nStaff provided several informational updates. Operations Director Kari Distefano reported on the Older Adults and Disabled Mobility Gaps Study, schedule adjustments for the Lawson Hill and Norwood routes following the off-season, and ridership figures for May. Executive Director David Averill updated the board on grant progress, repairs at the Lawson facility, the Meadows Underpass design project, and the status of the FY21 fiscal audit. The meeting adjourned at 3:39 p.m.",
    votes: [{"item":"Resolution 2022-11 — Lease Amendment at 137 Society Drive with Telluride Gymnastics, LLC","outcome":"Passed","tally":""}, {"item":"Resolution 2022-12 — Supplemental FY22 Budget and Capital Plan","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Packet_August-11th-2022.pdf#minutes-2022-06-09",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-Packet_August-11th-2022.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2022-05-12",
    title: "SMART Board of Directors — May 12, 2022",
    recap: "At its May 12, 2022 virtual regular meeting, the SMART Board of Directors unanimously approved the meeting agenda and prior meeting minutes, and then unanimously approved an intergovernmental agreement with San Miguel County and the Telluride Library District to install a drop-off kiosk at the Lawson Hill Intercept Lot. The board also received first-quarter 2022 performance and financial reports, with staff noting strong ridership growth, rising fuel costs, and an overall strong fiscal position.\n\nThe board reviewed a draft amended FY22 budget and capital plan, which proposes increasing projected revenues by $220,000 to reflect better-than-expected receipts while also accounting for higher operational expenses and capital purchases; formal action on the amendment is planned for the June meeting. Staff also provided operations updates covering off-season service changes to the Lawson Hill and Norwood schedules, a passenger app in development, facility repairs, the Meadows Underpass design project, and progress on the FY21 fiscal audit. The meeting concluded with an executive session regarding a potential real estate transaction.",
    votes: [{"item":"Resolution 2022-9 — Intergovernmental Agreement with San Miguel County and Telluride Library District for Lawson Hill Intercept Lot Drop Off Kiosk","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Packet_%20June%202022.pdf#minutes-2022-05-12",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Packet_%20June%202022.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2022-03-10",
    title: "SMART Board of Directors — Mar 10, 2022",
    recap: "At the March 10, 2022 virtual meeting, the SMART Board of Directors unanimously approved all three resolutions on the agenda. The board adopted its agenda and the prior month's minutes, then approved an amended agreement with the Town of Mountain Village governing maintenance of SMART's vanpool vehicles. The board also committed local matching funds via a Letter of Commitment to support a grant application for the Meadows Trail Underpass construction project.\n\nIn informational updates, staff reported on February ridership figures and flagged potential schedule changes for the Off-Season and Lawson Hill routes, as well as ongoing development of a passenger app. Executive Director David Averill briefed the board on grant activity, repairs at the Lawson facility, progress on the Meadows Underpass design, and the status of the FY2021 fiscal audit. The meeting adjourned at 4:03 p.m.",
    votes: [{"item":"Resolution 2022-6 — Amended Memorandum of Agreement with Town of Mountain Village for SMART vanpool vehicle maintenance","outcome":"Passed","tally":""}, {"item":"Resolution 2022-7 — Letter of Commitment for local grant matching funds for the Meadows Trail Underpass project","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-meeting-packet_%20May%202022.pdf#minutes-2022-03-10",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART-Board-meeting-packet_%20May%202022.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2022-02-10",
    title: "SMART Board of Directors — Feb 10, 2022",
    recap: "At its February 10, 2022 regular meeting, the SMART Board unanimously approved the meeting agenda, consented to the January 13 minutes, and formally designated Patrick Berry as the Board's Secretary/Treasurer. No public comment was received.\n\nThe Board received informational updates on several fronts: Executive Director Averill reviewed the 4th Quarter 2021 financial and performance reports, noting ridership figures and cost-per-passenger variances. Operations Manager Distefano reported on potential Off-Season and Lawson Hill schedule changes, progress toward a passenger app, and January ridership. Averill also updated the Board on grant activities, repairs at the Lawson facility, the Meadows Underpass design project, and the status of the FY21 fiscal audit. The meeting adjourned just after 4:00 p.m.",
    votes: [{"item":"Resolution 2022-4 — Designation of Patrick Berry as SMART Board Secretary/Treasurer","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_%20March%2010th%202022.pdf#minutes-2022-02-10",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Meeting%20Packet_%20March%2010th%202022.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2022-01-13",
    title: "SMART Board of Directors — Jan 13, 2022",
    recap: "At the January 13, 2022 regular meeting, the SMART Board of Directors took care of housekeeping items by unanimously approving the meeting agenda and the minutes from the December 9, 2021 meeting. The board then unanimously approved Resolution 2022-2, selecting Fehr and Peers as the lead planning consultant for the FY22 Seniors and Disabled Mobility Gaps Study, following a competitive RFP process. Executive Director Averill was authorized to move forward with contract negotiations and execution.\n\nBeyond the votes, staff provided operational updates covering the SPOT project, the vanpool transition, and the Nucla/Naturita route extension, along with a review of December 2021 ridership trends and marketing efforts. Executive Director Averill also briefed the board on active grant pursuits, facility work, upcoming vehicle deliveries, and the status of the FY21 audit. The meeting adjourned at 4:06 p.m.",
    votes: [{"item":"Resolution 2022-2 — FY22 Selection of Planning Consultant for the Seniors and Disabled Mobility Gaps Study","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20packet_February%202022.pdf#minutes-2022-01-13",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20packet_February%202022.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2022-01-12",
    title: "SMART Board of Directors — Jan 12, 2022",
    recap: "At its January 12, 2022 regular meeting, the SMART Board unanimously approved three resolutions. The board adopted the meeting agenda and the December 9, 2022 minutes, authorized an extension of a rental lease with Proset Construction, and approved a cooperative purchasing agreement with the Washington State Department of Transportation to acquire large, heavy-duty transit buses recently funded through a federal 5339 grant.\n\nBeyond the votes, staff presented the December 2022 operations report and the Executive Director provided updates on grants, an Audit RFP, the gondola subcommittee, legislative matters affecting SMART, and rolling stock. Board members also held a roundtable discussion touching on Park City Transit's electrification efforts, the Town of Telluride's own electrification planning, and gondola crowding during peak periods — including how SMART might help ease that congestion in the future.",
    votes: [{"item":"Resolution 2023-2 — Extension of rental lease with Proset Construction","outcome":"Passed","tally":""}, {"item":"Resolution 2023-3 — Cooperative Purchase Agreement with Washington State DOT for heavy-duty transit buses","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_February%209th%202023.pdf#minutes-2022-01-12",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20meeting%20packet_February%209th%202023.pdf"
  },
  {
    sourceKey: "smart",
    sourceLabel: "SMART",
    date: "2021-12-09",
    title: "SMART Board of Directors — Dec 9, 2021",
    recap: "At its December 9, 2021 regular meeting, the SMART Board of Directors unanimously approved all four resolutions on the agenda. The board certified the FY22 mill levy amounts (Resolution 2021-18) and formally adopted the FY22 budget, capital plan, and appropriations (Resolution 2021-19), with Executive Director David Averill noting meaningful changes in both revenues and expenses compared to the prior fiscal year. The board also set the 2022 board meeting schedule (Resolution 2021-20).\n\nBeyond the formal votes, staff provided informational updates on several ongoing initiatives. Transit Director Kari Distefano reported on November ridership trends, marketing efforts, the SPOT project, and the Nucla/Naturita service expansion. Averill followed with updates on active grants, facility improvements, pending vehicle deliveries, the Meadows Underpass Project, and various interagency meetings. No public comment was received, and the meeting adjourned at 4:12 p.m.",
    votes: [{"item":"Resolution 2021-18 — FY22 Mill Levy Certifications","outcome":"Passed","tally":""}, {"item":"Resolution 2021-19 — FY22 Budget/Capital Plan and Appropriations","outcome":"Passed","tally":""}, {"item":"Resolution 2021-20 — 2022 SMART Board Meeting Dates","outcome":"Passed","tally":""}],
    videoUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Packet_%20January%202022.pdf#minutes-2021-12-09",
    minutesUrl: "https://smarttelluride.colorado.gov/sites/g/files/lrnvjt2346/files/documents/SMART%20Board%20Packet_%20January%202022.pdf"
  }
];

const TELLURIDE_TIMES_ARTICLES = [
  {
    title: "Telluride High School student soars to success … literally",
    source: "Telluride Times",
    date: "December 12, 2026",
    firstSeen: "2026-12-12",
    newsTopic: "education",
    copy: "THS senior Evan Stogner earned his pilot's license at 18 after logging 109.3 flight hours in Montrose and Denver over the past year, working multiple jobs and rising at 3:30 a.m. to fit in lessons during a Denver internship. The Miner School's flexible schedule made it manageable. He's already flying solo to Cortez, Moab, and Grand Junction and has his sights set on an Airline Transport Pilot certificate.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_7d2759df-de10-4552-be81-da092fec60b5.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/8/03/80334232-f197-4027-9c7a-630989cceb2a/6b1c3e0aacb5b.image.jpg",
    imgHiRes: true
  },
  {
    title: "County commissioners approve final 2027 budget",
    source: "Telluride Times",
    date: "December 11, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "government",
    copy: "San Miguel County approved a roughly $40 million budget for 2027, nearly flat from 2026, with a small $477,000 deficit built in as a cushion. Staff gets a 4% raise, $50K goes toward a proposed Chamber of Commerce, and the Youth Hangout (the Shed) receives $37,500. Wildfire mitigation funding continues through regional partnerships.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_845d743f-266f-4f89-b248-3e8c05a2ec72.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/a/f6/af62587b-ac56-43b7-b7ca-875642e41aaa/6b1aca21e04b6.image.jpg",
    imgHiRes: true
  },
  {
    title: "'From holiday bling to New Year's zing,' plenty to do at the library",
    source: "Telluride Times",
    date: "December 11, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "arts-culture",
    copy: "Wilkinson Public Library has a packed holiday schedule through New Year's, with free drop-in craft sessions for kids, teens, and adults — ornaments, cards, wrapping paper, party hats, and more. A free \"Strings & Keys\" concert featuring two library staffers plays Dec. 28, noon–1 p.m. No registration needed for most events.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_d10e5a93-d07a-4aaf-8d5d-851cca274212.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/7/05/7058a5b1-8f8b-4b59-8d30-f7617743c163/6b1b4b8ed3ee9.image.jpg",
    imgHiRes: true
  },
  {
    title: "O, for muses of fire",
    source: "Telluride Times",
    date: "December 11, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "public-safety",
    copy: "Craig Childs brings his annual Dark Night show to The Livery in Norwood on Dec. 20, this year focused on fire — wildfires, the Gold Mountain Fire, and what flame means in its many forms. Singer-songwriter Emily Scott Robinson joins him, blending storytelling, imagery, and live music.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/norwood_post/article_ed29f561-fe9a-4fa2-b481-84a0601f5c5c.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/b/e5/be5e4e4a-4bb2-479f-bbd7-2e9e010a500e/6b13240c3c8a4.image.jpg",
    imgHiRes: true
  },
  {
    title: "Telluride schools move to 'Ditch the Vape'",
    source: "Telluride Times",
    date: "December 11, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "education",
    copy: "Telluride High School reports 17% of students vaped in the past 30 days — down from 42% in 2017 but still above the state average of 10%. The school is launching a student-led \"Ditch the Vape\" campaign with peer-made posters, lockboxes in bathrooms for discreet vape disposal, and free quit resources. The goal is to cut those numbers by half by fall 2027.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_b11fb4e5-3467-4aa6-89d8-9869cee099ec.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/b/5f/b5f14c2e-13b2-43a4-80bd-25b045439b3b/6b19fa91cc6c7.image.jpg",
    imgHiRes: true
  },
  {
    title: "It's beginning to look a lot like Christmas",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "recreation",
    copy: "Norwood's Noel Night drew Santa, Mrs. Claus, and the Grinch to Grand Avenue on Dec. 4 for the Parade of Lights, Holiday Craft Bazaar, and Christmas Corner Vendor Market. New this year, the Park and Rec District handed out free golden kazoos to the first 50 visitors at The Livery.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/norwood_post/article_49925479-83be-4a5b-bd88-21ad9519747d.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/1/f0/1f058248-a395-4c98-a8e4-0f1e3e8ac4b5/6b1576967e6af.image.jpg",
    imgHiRes: true
  },
  {
    title: "Chalkboard",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "government",
    copy: "Birthday shoutouts run December 10–16 for folks like Xavier Smith, Tim Navin, Brian Wyatt, and several others. Regular community gatherings continue — senior meals Mondays and Thursdays, food pantry Sundays 3–6 p.m., pickleball multiple days a week, and AA meetings Tuesdays and Saturdays. Town board, school board, and chamber meetings follow their usual monthly schedules.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/norwood_post/article_b2fe51ea-a85f-43eb-b27d-5bff37ba5581.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/8/b0/8b0ae73c-e0ee-4cad-8f5d-dc764f64de7e/6b131ea3e41c4.image.jpg",
    imgHiRes: true
  },
  {
    title: "Mountainfilm names Cortez resident Philip Henderson guest director",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "arts-culture",
    copy: "Mountainfilm has named Philip Henderson — Cortez resident, former NOLS instructor, and leader of the first all-Black team to summit Everest — as guest director for its 49th festival, running Memorial Day weekend, May 27–31. Henderson has been a regular presence at the festival and is active in southwest Colorado's youth and outdoor communities. Passes went on sale December 10, with a limited BOGO Palmyra Pass offering $400 in savings.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_a5334b82-f684-493d-9e26-7d3abaffd4b7.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/1/08/108c4da2-dabe-42a0-878a-0f6413685a19/6b1a61963f71c.image.jpg",
    imgHiRes: true
  },
  {
    title: "The state of the Norwood Water Commission",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "public-safety",
    copy: "Norwood Water Commission serves 800+ customers across Wright's Mesa, Deer Mesa, and Redvale, and has already adopted tiered water rates to encourage conservation during ongoing drought. A ~$10M Redundant Line project is nearing construction, replacing aging pipe that regularly breaks during fire hydrant use. A 10% rate increase — roughly $4–5/month — goes to public hearing in January.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/norwood_post/article_9a660524-7cd0-44d0-a7df-dc1d84210d90.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/6/c7/6c79caf0-135c-4b84-9b99-1ebcf55b90a9/6b13176e54d6d.image.jpg",
    imgHiRes: true
  },
  {
    title: "Making bread under a desert sky",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "community",
    copy: "A columnist shares a quick trip to Tucson to visit her 94-year-old mother, reflecting on family friction, storytelling, and the slow work of making peace. The drive back through Monument Valley and Moab left her sitting with the idea that understanding isn't the starting point — acceptance is. Tucson has changed since she was young, but the desert and the night sky are still holding their own.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/norwood_post/article_a2b89eb8-c89f-4852-b8c9-4876bd501bb4.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/0/f6/0f69d35b-f6a0-4a7b-a048-43dffb94e9c0/6b131b2b4b1b3.image.jpg",
    imgHiRes: true
  },
  {
    title: "Upcoming youth events",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "government",
    copy: "A busy stretch for local youth — basketball and wrestling teams head to Simla and Salida Dec. 11–12, and there's a WEB Leader Dance on the 10th. The school board meets twice in December: a special session on the 14th at 7 a.m. and the regular meeting on the 16th at 6 p.m., both in Room 120.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/norwood_post/article_41a976f8-b205-4a0b-8069-8e911c53cdfa.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/2/06/206434cc-0d7f-4bf3-bb2d-0c4342c9997d/6b132649db0c7.image.png",
    imgHiRes: true
  },
  {
    title: "New business Mountaintop Rx is making time for Telluride",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "health",
    copy: "A pharmacist named Ashley Parrish has opened Mountaintop Rx, an independent, cash-pay pharmacy practice in Telluride offering medication therapy management and some basic care needs that might otherwise mean a trip to Montrose or the regional medical center. She spends up to 90 minutes with patients reviewing everything they take and checking for interactions. Her stated focus is helping older locals stay active outdoors as long as possible.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/business/article_11d772fb-9793-469a-8c00-4fa6aded88a7.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/c/f3/cf314dcf-26a0-4ff3-b852-c7ac864bbb20/6b197a93d1db4.image.webp",
    imgHiRes: true
  },
  {
    title: "Wilkinson Public Library hosts evening with Amy Irvine Monday, Dec. 14",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "community",
    copy: "Amy Irvine comes to Wilkinson Public Library Monday, Dec. 14 at 5:30 p.m. to discuss her memoir *Almost Animal*, a book about motherhood, isolation on a remote Colorado mesa, and finding her way back through the natural world. Poet Rosemerry Wahtola Trommer will be in conversation with her.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news_release/article_5e24631c-b32d-4197-ac9c-e06eb1637017.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/f/7b/f7bda5fb-a704-45c5-a9fc-45cfadbe7c47/6b098624e4770.image.jpg",
    imgHiRes: true
  },
  {
    title: "Giving thanks for our compassionate, generous community",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "public-safety",
    copy: "Second Chance Humane Society is reflecting on a full year — one that included evacuating the shelter during the Gold Mountain Fire in July, with nearly 200 emergency fosters stepping up. The organization maintains a 98% save rate and runs on community donations, volunteers, and thrift store sales.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news_release/article_3d95bbbe-384e-40ba-894f-6d91b602da86.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/7/8a/78a013fa-e52d-4006-a191-3d8a5ac15a07/6b1681c19dc37.image.jpg",
    imgHiRes: true
  },
  {
    title: "Alicia Myers and Dan Rosenberg feature at upcoming Stories & Poems",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "arts-culture",
    copy: "Fruita poets Alicia Rebecca Myers and Dan Rosenberg read at the Wilkinson Public Library Dec. 15 at 5:15 p.m. as part of Talking Gourds' monthly Stories & Poems series. Both have ties to the program's Cantor Poetry Prize. The event is free, open to all ages, and attendees are welcome to share their own work.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news_release/article_33d27da3-63e8-4c95-bca8-29a75b534d77.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/4/76/47622c2d-810d-4005-8f3f-71c4c6d95a35/6b1687633bb7e.image.jpg",
    imgHiRes: true
  },
  {
    title: "Letters to the Editor",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "education",
    copy: "A Telluride High School student is working toward her Seal of Biliteracy in Hungarian; another is learning lighting design at the Palm Theater. The community also recognized Justin Chandler's 20-plus years running local soccer and ski programs, and a Telluride Lodge homeowner received a $3,500 Green Grant for an energy-efficient window replacement.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/opinion/letters_to_editor/article_c139fc47-1ca2-462f-9549-fd17784b3a76.html",
    img: "",
    letterAuthor: "Sincerely, Brendalee Trujillo",
    isLetter: true,
    imgHiRes: true
  },
  {
    title: "At the tipping point",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "recreation",
    copy: "A family Thanksgiving detour into the Grand Canyon — South Kaibab down, Tonto Trail across, Bright Angel back up. A young girl who started the day uncertain about the hike decided at the trail junction to push on, and led the group the rest of the way.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/opinion/columnists/article_e8ef2633-af4f-400c-b571-e82adfcd9d8c.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/a/67/a67d4ff7-19e1-4208-90fc-6a77a7ce3772/6b1699073a701.image.jpg",
    isLetter: true,
    imgHiRes: true
  },
  {
    title: "Teachers are planning upcoming field trips. Who pays for them?",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "education",
    copy: "The Telluride Education Foundation funds local school field trips — things like avalanche safety for eighth graders and rock climbing for third graders — along with teacher support like gas stipends. New director Luke Reynolds is asking for year-end donations by Dec. 31 at tellurideeducation.org/donate.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/opinion/columnists/article_7a049732-9ddc-4b6d-99ff-0f5035968905.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/0/30/03002708-9b38-446e-bdfa-476e1ba2fa8c/6b168f966bb9d.image.jpg",
    isLetter: true,
    imgHiRes: true
  },
  {
    title: "After the 2026 election, we are standing ourselves back up",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "government",
    copy: "Voters across the country delivered a sharp rebuke to Trump in 2026, handing Democrats a historic win — though polls show party approval still below 30%, making it more a no on Trump than a yes on Democrats. The writer calls on Congress to build veto-proof, bipartisan majorities on broadly shared priorities like ICE reform, tariffs, corruption, and AI oversight. Whether either party can rise to that is the real question now.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/opinion/columnists/article_3082c7ec-4ce3-4193-bae5-790e572f001e.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/4/7f/47f31516-5492-475e-80b3-bea09cb1b532/6b169b893db34.image.jpg",
    isLetter: true,
    imgHiRes: true
  },
  {
    title: "The great journey",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "community",
    copy: "Mule deer are making their fall migration now, moving 30–100 miles down from the high country into lower sage plains for winter. Long-time Wrights Mesa observer Bob McKeever notes the deer arrived in a flood this year the moment late rains brought up fresh cheatgrass. It's an ancient cycle — these animals have been moving through this landscape since the last Ice Age.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/opinion/columnists/article_51995398-aa8a-4a2e-b419-27eba158f6d9.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/8/a8/8a859010-c934-4055-8cd7-70c0b07daa17/6b16931bafa47.image.jpg",
    isLetter: true,
    imgHiRes: true
  },
  {
    title: "What to know about San Miguel County’s 2027 budget",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "government",
    copy: "San Miguel County's 2027 draft budget projects $40.2M in revenue against $40.7M in expenses across 18 funds and 27 departments. Road and Bridge, Public Health, and Human Services are under pressure from rising costs and flat or declining state revenues. Property tax collections will come in around $17.3M after a required levy reduction of 0.755 mills.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/opinion/columnists/article_40f5359f-1faa-4b5d-8176-de3a2858166c.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/9/7a/97a3729b-0dfa-44d5-a395-9a00983944b6/6b16d826353b1.image.jpg",
    isLetter: true,
    imgHiRes: true
  },
  {
    title: "Legals and Public Notices for Dec. 10-16, 2026",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-10",
    newsTopic: "public-safety",
    copy: "Telluride Ski Ranches Association has filed a foreclosure action against Kevin and Krista Kirton over Lot 7, Telluride Ski Ranches Filing 4A, citing a covenant default. A sheriff's sale is scheduled for January 6, 2027, at 10 a.m. on the steps of 305 W. Colorado Ave. Parties with an interest have until 15 days prior to file a notice of intent to cure.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/legals/article_c42b55b3-ceba-4b3b-9155-cb94762bf47f.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/custom/image/2313c0ad-ec4f-49ac-a039-903e08c87a91.jpg",
    imgHiRes: true
  },
  {
    title: "Wendy Elson Solomon",
    source: "Telluride Times",
    date: "December 10, 2026",
    firstSeen: "2026-12-10",
    newsTopic: "education",
    copy: "Wendy Elson Solomon, who spent about 25 years in Telluride, passed away November 15, 2026, at age 84. A Spanish teacher by trade, she was known for her love of family, animals, and lifelong friendships. She is survived by two sons and three grandchildren.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/obituaries/article_56328508-58bd-47e7-aae1-a83f6ceddf39.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/custom/image/2313c0ad-ec4f-49ac-a039-903e08c87a91.jpg",
    imgHiRes: true
  },
  {
    title: "Commissioners consider funding for Chamber of Commerce",
    source: "Telluride Times",
    date: "December 9, 2026",
    firstSeen: "2026-12-10",
    newsTopic: "government",
    copy: "San Miguel County commissioners reviewed a $50,000 request to help seed a new Chamber of Commerce, part of a broader push to build economic resilience after last winter's resort closure and low snowfall. The Telluride Foundation has been coordinating a working group across Telluride, Mountain Village, and the county to develop the effort. Commissioners flagged open questions around legal structure, equal member representation, and whether the county's share is proportionate given its smaller budget relative to the towns.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_52d5afd2-e30b-44a3-a273-efecc08b9484.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/f/99/f99f1775-c3cf-4953-bc4b-7e29003e1ba1/6b1843fe5bce8.image.jpg",
    imgHiRes: true
  },
  {
    title: "Miner boys fall to Crested Butte Community School in season opener",
    source: "Telluride Times",
    date: "December 9, 2026",
    firstSeen: "2026-12-09",
    newsTopic: "education",
    copy: "Telluride boys basketball dropped their season opener to Crested Butte 52-36 on Dec. 5. The Miners cut a 20-9 first-quarter deficit to 24-19 before CBCS pulled away in the fourth. Silbergeld led THS with 12 points, Wilson added nine.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/sports/article_16a23d07-0539-42ad-9c61-ac6ecadbb36c.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/d/b4/db445a1a-fc24-4198-a3d6-057b0137ed67/6b1729589cdfc.image.jpg",
    imgHiRes: true
  },
  {
    title: "What’s a wet-bulb temperature? And why does it matter?",
    source: "Telluride Times",
    date: "December 8, 2026",
    firstSeen: "2026-12-09",
    newsTopic: "community",
    copy: "Snowmaking doesn't depend on the air temperature you see on your phone — it relies on \"wet-bulb\" temperature, which factors in humidity. In November, only about 20–27% of nights met usable snowmaking conditions, with the best days clustered in the final week. A Grand Junction NWS meteorologist confirmed the month ran warmer and wetter than the historical norm this region is used to.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_52ca4ba0-3844-42c8-912d-c9f80533b4e3.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/7/b4/7b481e2c-0092-452c-ba36-385dab30c19e/6b17eeadbd625.image.jpg",
    imgHiRes: true
  },
  {
    title: "Ski resort provides terrain info for opening day",
    source: "Telluride Times",
    date: "December 8, 2026",
    firstSeen: "2026-12-08",
    newsTopic: "recreation",
    copy: "Snowbird is opening limited terrain for the weekend, with Gad Pocket Park likely Friday and Big Billie's area Saturday–Sunday Dec. 12–13 as hike-to only via the 4-to-6 Road from Lift 4 top. Groomed runs limited to Woozleys down to Phir Loop. Meadows, Lift 5, Lift 10 uphill access, and most lifts remain closed.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_f5e8b203-e426-474a-841e-bc3669aa2894.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/custom/image/2313c0ad-ec4f-49ac-a039-903e08c87a91.jpg",
    imgHiRes: true
  },
  {
    title: "Ski ev'ry mountain, delve ev'ry dungeon: 'Don't be shy' at Gay Ski Week",
    source: "Telluride Times",
    date: "December 8, 2026",
    firstSeen: "2026-12-08",
    newsTopic: "recreation",
    copy: "Telluride Gay Ski Week returns Feb. 27–March 6, 2027, with Gus Kenworthy — THS grad and Olympic slopestyle silver medalist — back as host. New events include a Dungeon Party, Tea Dance, and Drag Brunch with bottomless mimosas at the Elks Lodge. Tickets for party nights go on sale Dec. 8.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_5dfd1321-4da1-4d8a-ad61-5f85d6e680a3.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/0/74/07467e7f-0354-4d71-84c8-28921405126d/6b1752e7c2a27.image.jpg",
    imgHiRes: true
  },
  {
    title: "What to know about San Miguel County’s 2027 budget",
    source: "Telluride Times",
    date: "December 8, 2026",
    firstSeen: "2026-12-08",
    newsTopic: "government",
    copy: "San Miguel County's 2027 draft budget projects $40.2 million in revenue against $40.7 million in expenses — a small gap of about $477,000. Road and Bridge, Public Health, and Human Services funds face deficits, while the General Fund stays in the black. Property tax collections will come in lower due to state-mandated levy limits.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/opinion/columnists/article_7a1150af-7bec-42e7-b815-6e44c14d3834.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/9/7a/97a3729b-0dfa-44d5-a395-9a00983944b6/6b16d826353b1.image.jpg",
    isLetter: true,
    imgHiRes: true
  },
  {
    title: "Lady Miners lose their 2026-27 debut at Crested Butte",
    source: "Telluride Times",
    date: "December 7, 2026",
    firstSeen: "2026-12-08",
    newsTopic: "community",
    copy: "Telluride's girls basketball team dropped their season opener 22-13 at Crested Butte on Dec. 5, with CBCS senior Lola Wright (10 pts, 7 steals) controlling the game from the start. New head coach Chelsea Christ's Lady Miners never led after the first quarter. They head to Plateau Valley's Grand Mesa Classic on Dec. 11-12.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/sports/article_75725b64-e464-4919-a96b-33d9e60c5807.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/8/36/83681d4e-f98e-4c04-980c-24e901604697/6b1727fc5f309.image.jpg",
    imgHiRes: true
  },
  {
    title: "December health insurance reminder: important enrollment deadlines are coming",
    source: "Telluride Times",
    date: "December 7, 2026",
    firstSeen: "2026-12-07",
    newsTopic: "health",
    copy: "Open enrollment for 2027 health coverage runs through Jan. 15 on Connect for Health Colorado — enroll by Dec. 15 for Jan. 1 coverage. Cigna is exiting Colorado's individual market, so those affected must pick a new plan by Dec. 15. Free bilingual help is available through Thrive Community Health Network at (970) 708-7096.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news_release/article_2ca9dbed-381b-474f-a93f-a5344b8a60e1.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/2/f8/2f827de9-ebba-4fc7-a2b3-fb754d53bc17/6b1680b162bc8.image.jpg",
    imgHiRes: true
  },
  {
    title: "What does a thriving Telluride look like to you?",
    source: "Telluride Times",
    date: "December 6, 2026",
    firstSeen: "2026-12-07",
    newsTopic: "health",
    copy: "\"When Dishwashers Were Kings\" — the 17-minute doc about Telluride's ski bum culture — has screened from Laguna Beach to Martha's Vineyard since its September 2025 local premiere. A feature-length follow-up, targeting a 2027 release, will dig deeper into housing, mental health, and wealth inequality in mountain towns.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_16cc123a-5a33-4ba2-9dbd-117a7d81cd2e.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/1/d4/1d418b07-6fbd-41bf-a79f-e8c04939b606/6b157d76b952a.image.jpg",
    imgHiRes: true
  },
  {
    title: "'It's my job': Deputy County Manager Jarrod Biggs named ‘Rising Star’",
    source: "Telluride Times",
    date: "December 6, 2026",
    firstSeen: "2026-12-06",
    newsTopic: "government",
    copy: "San Miguel County Deputy County Manager Jarrod Biggs received the \"Rising Star\" award from the Association of Colorado County Administrators on Dec. 1 — an honor he didn't even know he'd been nominated for. With nearly 20 years in local government, Biggs has been with SMC since 2023 and was nominated by all three county commissioners and County Manager Mike Bordogna.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_0f441b8f-99a6-4aed-90b9-36a6af45e034.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/e/4b/e4bc8f94-6887-46e5-803d-92261cf7db9f/6b13484726540.image.jpg",
    imgHiRes: true
  },
  {
    title: "'A moment to stop, reflect, connect and embrace'",
    source: "Telluride Times",
    date: "December 5, 2026",
    firstSeen: "2026-12-06",
    newsTopic: "arts-culture",
    copy: "The Telluride Choral Society holds its WinterSing concerts Dec. 11 and 13 at Christ Church, themed \"Rise Up & Sing\" — a program built around peace, healing, and home. The show spans six languages and multiple centuries, from a 1500s Spanish carol to Handel's Hallelujah Chorus. The youth group, now 18 singers strong, performs under a new name: Singing Sensation.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/arts_and_entertainment/article_c9da6bf2-5e86-48b7-8892-72c01a520913.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/f/06/f06c99f3-2777-4950-aa0c-e9f007d2ab0e/6b1353597f3ac.image.jpg",
    imgHiRes: true
  },
  {
    title: "Florie Kane honored with a lifetime achievement award",
    source: "Telluride Times",
    date: "December 5, 2026",
    firstSeen: "2026-12-05",
    newsTopic: "community",
    copy: "Florie Kane, who opened the Floradora Saloon on Telluride's main street with her husband Charlie back in 1973, just received a lifetime achievement award from the Colorado Restaurant Association at their annual gala in Denver. She's been at it 53 years, still baking the desserts herself, with two of her sons now working alongside her.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_6d70b203-9698-4c10-aa4e-ed8577de6549.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/9/cd/9cdfde8a-1505-4cd4-bf3a-3fb5f6de16fc/6b133e9c7a41c.image.jpg",
    imgHiRes: true
  },
  {
    title: "New act accelerating infrastructure projects could have local impact",
    source: "Telluride Times",
    date: "December 4, 2026",
    firstSeen: "2026-12-05",
    newsTopic: "housing",
    copy: "A new federal law — the Bipartisan American Affordability and Jobs Act — speeds up permitting for major infrastructure projects, including pipelines, mines, power lines, and housing. It scales back environmental and historic preservation reviews and limits public comment windows. Local conservation groups warn it could affect public lands here; a county commissioner is cautiously supportive.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_79ea2b3b-461f-4673-b829-bd1775ff74c4.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/f/b6/fb64a796-d634-4302-845a-bbaf3442e376/6b12fbefcfe7d.image.jpg",
    imgHiRes: true
  },
  {
    title: "'Back for dance' with 'a few tricks up our sleeve'",
    source: "Telluride Times",
    date: "December 4, 2026",
    firstSeen: "2026-12-04",
    newsTopic: "arts-culture",
    copy: "The Palm Theatre took serious flood damage this past July, but after months of repairs — including reinstalling the sprung-wood dance floor — it's functional again and hosting \"Neverland,\" a Peter Pan–based production with over 100 young dancers. The show runs as Palm Arts' sole annual dance fundraiser, supporting tuition assistance.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/arts_and_entertainment/article_b3b2afa8-c447-4fe6-ac18-d98b0a0694ba.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/5/d8/5d8ddea7-6737-4112-87d5-ef958450ab46/6b1319cc9815f.image.jpg",
    imgHiRes: true
  },
  {
    title: "Telluride Rewind",
    source: "Telluride Times",
    date: "December 4, 2026",
    firstSeen: "2026-12-04",
    newsTopic: "recreation",
    copy: "Back in 1966, Telluride locals were running their own rope tow — 1,200 feet long, 500-foot rise — through the Ski-Hi Club for $1 a day. Six years later the ski resort opened. Also noted: Jud Wiebe, the Forest Service's winter sports specialist, passed in 1986 — the trail north of town bears his name.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_80848dfe-7f61-42ac-be7d-205338025f5f.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/d/c2/dc2dc1df-0056-4813-bf5b-d88a4c9672a0/6b1295a91f9a0.image.jpg",
    imgHiRes: true
  },
  {
    title: "Norwood Nordic Association celebrates its 10th birthday",
    source: "Telluride Times",
    date: "December 4, 2026",
    firstSeen: "2026-12-04",
    newsTopic: "recreation",
    copy: "Norwood Nordic Association turns 10 this year and is kicking off the season with a potluck meeting Friday, Dec. 11, 6–8 p.m. at The Livery. The all-volunteer group maintains groomed trails at Busted Arm Draw and loans ski gear through Lone Cone Library — no membership required to use either. Trails are open to all abilities whenever snow allows.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/norwood_post/article_dc0ede71-bda1-48b1-8747-b5d7f098cd1f.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/6/83/683b85df-4f87-4282-8cfd-d5cfde7a867d/6b0c4ced53aa2.image.jpg",
    imgHiRes: true
  },
  {
    title: "Skijoring will return to Telluride in 2027",
    source: "Telluride Times",
    date: "December 3, 2026",
    firstSeen: "2026-12-04",
    newsTopic: "recreation",
    copy: "Skijoring is coming back to Telluride's main street in 2027 after drawing around 1,500 spectators in 2026. Horses pull skiers or snowboarders down a two-block snow track on Colorado Ave., with the event staying free to encourage community turnout. Town staff say more planning time will go into this year's logistics, including better pedestrian crossings during street closures.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_b7d0ac78-494f-4d74-b41b-9762958291b3.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/e/8f/e8fe60cc-e737-4ad2-8a02-03eb2e831bb9/6b1199418b08d.image.jpg",
    imgHiRes: true
  },
  {
    title: "Next stop North Pole: Holiday Prelude returns to Mountain Village",
    source: "Telluride Times",
    date: "December 3, 2026",
    firstSeen: "2026-12-03",
    newsTopic: "infrastructure",
    copy: "Mountain Village's Holiday Prelude is back Dec. 12–13, noon to 8:30 p.m., with Santa, train rides, ice skating, a tree lighting around 5:30 p.m., and merchant discounts — all free, including gondola rides and Heritage Plaza parking. New this year: a North Pole Passport Quest with a $500 gift-card drawing. Sunday evening adds a kids' drop-off at ski school (free with any MV receipt) while parents get a couple hours out.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_06679207-1a87-4328-8805-97b779da73ce.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/custom/image/2313c0ad-ec4f-49ac-a039-903e08c87a91.jpg",
    imgHiRes: true
  },
  {
    title: "Norwood Fire Protection District upgrades its fleet",
    source: "Telluride Times",
    date: "December 3, 2026",
    firstSeen: "2026-12-03",
    newsTopic: "public-safety",
    copy: "Norwood Fire Protection District picked up a 2003 airport rescue truck from Denver International — bright yellow, four-wheel drive, 16,000 miles — for $99,000 through a California reseller, leasing it at $20K/year with a community donation covering year one. A new truck would run over $1 million with a four-year wait. Nucla-Naturita Fire also traded NFPD a rescue truck in exchange for an older brush truck.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/norwood_post/article_19d768fc-f59a-41d6-bc85-463d2ab3ab2d.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/1/46/146add29-4406-4290-bf3c-d30303f2a7f6/6b0996eb83487.image.jpg",
    imgHiRes: true
  },
  {
    title: "Highway rumble strips, how I hate thee",
    source: "Telluride Times",
    date: "December 3, 2026",
    firstSeen: "2026-12-03",
    newsTopic: "infrastructure",
    copy: "Rumble strips were milled into Norwood Hill last spring, and locals say they don't translate well from flatland safety models to steep, narrow mountain roads. An AI query on the topic returned the same common-sense answer many drivers already knew. It's one more example of a distant policy landing hard in terrain it wasn't designed for.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/norwood_post/article_505d8d06-df64-4366-bd84-173fc772e655.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/3/aa/3aa0dd0a-07f8-49dd-ac73-cf35024dc247/6b09a83eac84a.image.jpg",
    imgHiRes: true
  },
  {
    title: "Holiday shopping is the best way to help homeless cats and dogs",
    source: "Telluride Times",
    date: "December 3, 2026",
    firstSeen: "2026-12-03",
    newsTopic: "arts-culture",
    copy: "Second Chance Humane Society runs three resale shops in the region — a thrift store and Paws for Art Gallery in Ridgway, plus Sit, Stay, Shop in Telluride — with proceeds supporting animal welfare and pet owner assistance. Shopping or donating quality items directly funds those programs while keeping usable goods out of landfills. Telluride's Noel Night is Dec. 9, 10 a.m.–8 p.m., with 50% off everything.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news_release/article_26e9a968-4cd3-409c-8012-5e7c6e812748.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/custom/image/2313c0ad-ec4f-49ac-a039-903e08c87a91.jpg",
    imgHiRes: true
  },
  {
    title: "Menorah lighting and celebration to mark Chanukah locally",
    source: "Telluride Times",
    date: "December 3, 2026",
    firstSeen: "2026-12-03",
    newsTopic: "arts-culture",
    copy: "The fifth annual public menorah lighting returns to Heritage Plaza in Mountain Village on Tuesday, Dec. 8, at 4:15 p.m. The free event features a 10-foot menorah lighting by visiting Chabad rabbis, live music, latkes, and activities for kids. The Telluride Jewish Community also hosts a Shabbat Chanukah gathering Dec. 4 and a Family Chanukah Party Dec. 5.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news_release/article_7f667181-973b-44b3-b8dc-42d9e965ceba.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/custom/image/2313c0ad-ec4f-49ac-a039-903e08c87a91.jpg",
    imgHiRes: true
  },
  {
    title: "Letters to the Editor",
    source: "Telluride Times",
    date: "December 3, 2026",
    firstSeen: "2026-12-03",
    newsTopic: "education",
    copy: "A Telluride High School student named Finn Smith spent a semester mentoring with the Telluride Times through the THS Mentorship Program, working alongside editor Erin Spillane to learn reporting, interviewing, and how a paper comes together. He came away recommending the program.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/opinion/letters_to_editor/article_d15ac1f2-39f2-4268-96af-cb7821fd9469.html",
    img: "",
    letterAuthor: "Sincerely, Finn Smith",
    isLetter: true,
    imgHiRes: true
  },
  {
    title: "Thank-full: a gratitude list penned at the kitchen table",
    source: "Telluride Times",
    date: "December 3, 2026",
    firstSeen: "2026-12-03",
    newsTopic: "arts-culture",
    copy: "A local writer spent 11 minutes at her kitchen table filling two pages with a gratitude list — kid art, old friends, fresh food, backup cameras, and hard times that build resilience. It's a personal reflection timed to the season, nothing more complicated than that. Some things don't need a lot of unpacking.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/opinion/columnists/article_45fdd6ba-83d7-42b6-9194-4621a612254c.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/c/d0/cd0389a1-4d39-47b2-b6c8-f15a64ecab5a/6b0992daaf7f5.image.jpg",
    isLetter: true,
    imgHiRes: true
  },
  {
    title: "Chew, chaw and chow: the many benefits of eating slowly",
    source: "Telluride Times",
    date: "December 3, 2026",
    firstSeen: "2026-12-03",
    newsTopic: "health",
    copy: "Chewing food slowly and thoroughly improves digestion, helps you feel full, strengthens jaw and tooth health, and even lowers stress hormones. The basic advice: soft foods need around 10 chews per bite, tougher foods up to 40. Worth keeping in mind heading into the holidays.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/opinion/columnists/article_aaef6956-1c73-4e22-9d48-e8783caa9ef0.html",
    img: "",
    isLetter: true,
    imgHiRes: true
  },
  {
    title: "Killing prairie dogs for ‘fun’ has impacts",
    source: "Telluride Times",
    date: "December 3, 2026",
    firstSeen: "2026-12-03",
    newsTopic: "recreation",
    copy: "A local veterinarian raised concerns at the Nov. 4–5 Colorado Parks and Wildlife Commission meeting about allowing recreational prairie dog shooting on public lands, citing research linking animal cruelty exposure to later violence. The Commission voted to move toward rulemaking in January. The petition applies only to public lands.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/opinion/columnists/article_5c6ff3de-3a7b-4732-bc7d-c40b1a7ef6a3.html",
    img: "",
    isLetter: true,
    imgHiRes: true
  },
  {
    title: "Legals and Public Notices for Dec. 3-9, 2026",
    source: "Telluride Times",
    date: "December 3, 2026",
    firstSeen: "2026-12-03",
    newsTopic: "public-safety",
    copy: "A Telluride Ski Ranches lot is headed to sheriff's sale January 6, 2027, following a foreclosure action by the homeowners association over unpaid assessments. Separately, Wilson Mesa Metro District and the Town of Mountain Village both have public budget hearings scheduled for December 10–11 for their 2027 budgets.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/legals/article_053dc204-184f-42aa-9e16-dc13eea0371a.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/custom/image/2313c0ad-ec4f-49ac-a039-903e08c87a91.jpg",
    imgHiRes: true
  },
  {
    title: "TASP presents a film about resilience, an 'unofficial theme this season'",
    source: "Telluride Times",
    date: "December 2, 2026",
    firstSeen: "2026-12-03",
    newsTopic: "arts-culture",
    copy: "TASP is hosting a free screening of \"The Ascent\" at Wilkinson Public Library on Dec. 17 at 5:30 p.m. The documentary follows Colorado double amputee Mandy Horvath's attempt to crawl to the summit of Kilimanjaro. Seating is first come, first served; all ages welcome, with a strong language advisory.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/arts_and_entertainment/article_7d2e4fd0-2a5d-40d5-85ac-4ea966a57999.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/1/6a/16a30f6a-4a15-48ef-be44-ade5e6307747/6b108ef9eca68.image.jpg",
    imgHiRes: true
  },
  {
    title: "Warren Miller’s ‘Days Off’ offers antidote to a long shoulder season",
    source: "Telluride Times",
    date: "December 2, 2026",
    firstSeen: "2026-12-02",
    newsTopic: "arts-culture",
    copy: "Warren Miller Films is in its 77th year with a new director and host, comedian Katie Burrell, whose \"Days Off\" follows pro skiers and riders during their downtime. Locations span Japan, Alaska, British Columbia, France, and more — no Colorado segments this year. It screens locally as a traditional season opener.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/sports/article_6008d896-9de8-4edc-860c-9538009a0c35.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/d/d5/dd56b17e-8101-4fd0-b5b3-c07ba50f8b64/6b09f1ea34c7e.image.jpg",
    imgHiRes: true
  },
  {
    title: "Telluride Ski Resort Opening Day rescheduled to Friday, Dec. 11",
    source: "Telluride Times",
    date: "December 1, 2026",
    firstSeen: "2026-12-02",
    newsTopic: "recreation",
    copy: "Telski has pushed opening day back again — now targeting Friday, Dec. 11, after warm temps slowed snowmaking at lower elevations. The resort reports 24 inches of snow this season but needs a solid base on Lift 4 before it's safe to open. That's two delayed starts in a row; last on-time opening was Thanksgiving 2024.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_b62f1bdb-0d1e-4e0d-9a4c-ad249ec3dab3.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/5/0d/50dc3ff8-52cf-4f5e-b2fb-6491e46e0358/6b0f54c5f2950.image.png",
    imgHiRes: true
  },
  {
    title: "Backcountry Film Festival returns to Telluride",
    source: "Telluride Times",
    date: "December 1, 2026",
    firstSeen: "2026-12-01",
    newsTopic: "arts-culture",
    copy: "The Backcountry Film Festival returns to Telluride on Dec. 15, hosted by Sheep Mountain Alliance at the Telluride Innovation Center. Now in its 22nd year, the event screens films celebrating human-powered winter adventures and raises money for public lands protection. A pre-party, giveaway, and confirmed matching donor are part of the night.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_e2561dff-af18-49cc-8cff-73674f6f972a.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/b/91/b913a9eb-0242-4b91-bd1c-934b1b0ca383/6b0ebd51cae85.image.jpg",
    imgHiRes: true
  },
  {
    title: "'Winter blues' is rockin' good news in Telluride",
    source: "Telluride Times",
    date: "November 30, 2026",
    firstSeen: "2026-12-01",
    newsTopic: "community",
    copy: "Telluride Blues & Brews 2027 runs Sept. 17–19, with tickets on sale in three waves: loyalty pre-sale Dec. 1, locals in-person Dec. 2 (101 E. Colorado Ave., noon–2 p.m., valid ID required), and public online Dec. 3. Early-bird three-day passes start at $300. Lineup comes later.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/arts_and_entertainment/article_a1210adf-c1f6-407f-96a6-0765acb1269d.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/7/a5/7a55d6a1-d3f9-40a0-bdaf-8cc393df079e/6b0d3086bfb51.image.jpg",
    imgHiRes: true
  },
  {
    title: "'Before Words, There Were Birds'",
    source: "Telluride Times",
    date: "November 30, 2026",
    firstSeen: "2026-11-30",
    newsTopic: "arts-culture",
    copy: "Four regional poets — Daiva Chesonis, Ellen Metrick, Rosemerry Wahtola Trommer, and Wendy Videlock — perform \"Before Words, There Were Birds\" at Ridgway's Sherbino Theater on Dec. 12. The show weaves original poetry with flute, frame drum, and humor across four themes: deep time, migration, birds and the human heart, and birds and the human listener.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/arts_and_entertainment/article_1005a694-83df-4373-9399-93aefa8368cf.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/1/bd/1bd1d934-6658-43b5-95bc-08e63d229f6e/6b0a079738f45.image.jpg",
    imgHiRes: true
  },
  {
    title: "Where the west rises: At Fringe Gallery, photographer Brett Schreckengost’s new show celebrates western culture",
    source: "Telluride Times",
    date: "November 29, 2026",
    firstSeen: "2026-11-29",
    newsTopic: "arts-culture",
    copy: "Brett Schreckengost opens \"Where the West Rises\" at Fringe Gallery on Dec. 9 (Noel Night), showing cinematic stills of local Western life — cowboys, horses, mountain landscapes, and a Norwood ranch shot pairing a rodeo queen on horseback with her grandfather's low-flying Piper Super Cub.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_5c87e110-9412-479f-9e96-7c4d2683e628.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/b/33/b33c547b-34db-4a68-8a4c-2b3c6abeb42c/6b09bb6f98c52.image.jpg",
    imgHiRes: true
  },
  {
    title: "There's nothing like Noel Night",
    source: "Telluride Times",
    date: "November 29, 2026",
    firstSeen: "2026-11-29",
    newsTopic: "recreation",
    copy: "Noel Night in Telluride has expanded beyond evening hours, with many downtown shops running all-day discounts on the first Saturday of December. Deals range from 20% off at Dirt Dawg and Cashmere Red to 50% off everything at Second Chance Humane Society's Sit, Stay, Shop. The evening wraps up with Santa at Alpine Bank and the lighting of the ski-pole tree at Elks Park around 5:30.",
    claudeSummary: true,
    href: "https://www.telluridenews.com/news/article_8dca8b7a-d1e9-469f-8477-7cfe3edacbb9.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/d/32/d326d20d-0ae2-4603-b2b1-60c1d9b1f8b1/6b09b4eda7e5d.image.jpg",
    imgHiRes: true
  },
  {
    title: "Town Council adopts 2027 fees and charges",
    source: "Town of Telluride",
    date: "November 24, 2026",
    newsTopic: "government",
    copy: "(November 24, 2026) - During last Tuesday's regular meeting, Town Council adopted the Town of Telluride's 2027 Fee Schedule, which sets the cost of utilities, permits, licenses and other Town services. Most fees will stay the same in 2027.",
    href: "https://www.telluride.gov/CivicAlerts.aspx?aid=409",
    img: ""
  },
  {
    title: "Town Manager's Report",
    source: "Town of Ridgway",
    date: "December 7, 2026",
    firstSeen: "2026-12-09",
    newsTopic: "community",
    copy: "Press release from the Town of Ridgway. Click to view the full PDF.",
    claudeSummary: false,
    href: "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town-Manager%27s-Report---December-7%2C-2026.pdf",
    img: ""
  },
  {
    title: "Ridgway Planning Commission Meeting Agenda for December 16, 2026 - Notice dated December 11, 2026",
    source: "Town of Ridgway",
    date: "December 12, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "community",
    copy: "Press release from the Town of Ridgway. Click to view the full PDF.",
    claudeSummary: false,
    href: "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/00-2026.12.16-%28PC-Agenda%29-acc.pdf",
    img: ""
  },
  {
    title: "Ridgway Youth Advisory Council Meeting Agenda",
    source: "Town of Ridgway",
    date: "December 17, 2026",
    firstSeen: "2026-12-11",
    newsTopic: "government",
    copy: "Press release from the Town of Ridgway. Click to view the full PDF.",
    claudeSummary: false,
    href: "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/YAC-Meeting-Agenda-%26-Packet---December-17%2C-2026.pdf",
    img: ""
  },
  {
    title: "Notice and Call of 2027 Fiscal Year Budget Meetings of the Ridgway Town Council - Notice dated September 10, 2026",
    source: "Town of Ridgway",
    date: "December 12, 2026",
    firstSeen: "2026-12-09",
    newsTopic: "government",
    copy: "Press release from the Town of Ridgway. Click to view the full PDF.",
    claudeSummary: false,
    href: "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Budget-meetings-notice-2026.pdf",
    img: ""
  },
  {
    title: "Town of Ridgway, City of Ouray, and Ouray County Establish New Three-Year Affordable Housing Goals",
    source: "Town of Ridgway",
    date: "December 12, 2026",
    firstSeen: "2026-12-09",
    newsTopic: "housing",
    copy: "Press release from the Town of Ridgway. Click to view the full PDF.",
    claudeSummary: false,
    href: "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Prop-123-Opt-In-Unit-Count-NewsRelease_FINAL-10.20.26-acc.pdf",
    img: ""
  },
  {
    title: "Ridgway Bank Building Officially Added to the National Register of Historic Places",
    source: "Town of Ridgway",
    date: "October 9, 2027",
    firstSeen: "2026-12-09",
    newsTopic: "community",
    copy: "Press release from the Town of Ridgway. Click to view the full PDF.",
    claudeSummary: false,
    href: "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Bank-Building-PR-2026-10-09.pdf",
    img: ""
  }
];

const KOTO_NEWSCASTS = [
  {
    title: "Newscast 12-11-26",
    source: "KOTO Community Radio",
    date: "December 12, 2026",
    newsTopic: "recreation",
    copy: "Elizabeth Howe Steps in as Ski Patrol Director; Rico Geothermal Project Continues; Cat Movie Fisher with Risho Unda",
    href: "https://koto.org/news/newscast-12-11-26/"
  },
  {
    title: "Newscast 12-10-26",
    source: "KOTO Community Radio",
    date: "December 11, 2026",
    newsTopic: "community",
    copy: "West End Roundup with the San Miguel Basin Forum; Open Mic Invites Writers to Get Risky; West End Hammers Hit the Mats",
    href: "https://koto.org/news/newscast-12-10-26/"
  },
  {
    title: "Newscast 12-9-26",
    source: "KOTO Community Radio",
    date: "December 10, 2026",
    newsTopic: "community",
    copy: "Telski Announces Terrain for Opening Day; Menorah Lighting Illuminates the Darkness; Local Poets Bring Words and Birds",
    href: "https://koto.org/news/newscast-12-9-26/"
  },
  {
    title: "Newscast 12-7-26",
    source: "KOTO Community Radio",
    date: "December 8, 2026",
    newsTopic: "housing",
    copy: "Montrose Helps County Meet Housing Goals; Backcountry Chats are Back",
    href: "https://koto.org/news/newscast-12-7-26/"
  },
  {
    title: "Newscast 12-4-26",
    source: "KOTO Community Radio",
    date: "December 5, 2026",
    newsTopic: "community",
    copy: "Local Photographer Captures \"Where the West Rises\"; Chanukah Celebration Brings Light in the Darkness; Cat Movie Fisher with Risho Unda",
    href: "https://koto.org/news/newscast-12-4-26/"
  },
  {
    title: "Newscast 12-3-26",
    source: "KOTO Community Radio",
    date: "December 4, 2026",
    newsTopic: "community",
    copy: "Noel Night Lights Up Norwood; West End Roundup with the San Miguel Basin Forum; Nucla’s Cosmic Cowboys Wrangle Robots",
    href: "https://koto.org/news/newscast-12-3-26/"
  },
  {
    title: "Newscast 12-2-26",
    source: "KOTO Community Radio",
    date: "December 3, 2026",
    newsTopic: "land-use",
    copy: "Telski Delays Opening Day Again; Mountain Village’s 2027 Budget; Work Begins on Spur Subdivision",
    href: "https://koto.org/news/newscast-12-2-26/"
  },
  {
    title: "Newscast 11-30-26",
    source: "KOTO Community Radio",
    date: "December 1, 2026",
    newsTopic: "community",
    copy: "Support Group Allows Community to Gather and Grieve; KOTO Hosts Bluegrass Tickets for Locals",
    href: "https://koto.org/news/newscast-11-30-26/"
  }
];

const KOTO_FEATURED_STORIES = [
  {
    title: "West End Hammers Hit the Mats",
    source: "KOTO Community Radio",
    date: "December 11, 2026",
    newsTopic: "community",
    copy: "Twice a week, the West End Hammers gather at the old Huntem Tires building in Nucla for wrestling practice. They take winning seriously — while also building confidence and community within the team.",
    href: "https://koto.org/news/west-end-hammers-hit-the-mats/"
  },
  {
    title: "Nucla’s Cosmic Cowboys Wrangle Robots",
    source: "KOTO Community Radio",
    date: "December 4, 2026",
    newsTopic: "education",
    copy: "Nucla's Cosmic Cowboys take their LEGO robotics skills to competitions across the state. The team is part of an afterschool STEM program that aims to improve students' math scores — despite recent funding cuts.",
    href: "https://koto.org/news/nuclas-cosmic-cowboys-wrangle-robots/"
  }
];

// San Miguel Basin Forum (West End — Norwood, Nucla, Naturita, Paradox).
// Populated by scripts/content-refresh.js → pullSmbForum() every 6 hours.
// Schema: { title, source: 'San Miguel Basin Forum', sourceKey: 'smb',
//   date, firstSeen, newsTopic, copy, href, img }.
//
// Date model (2026-05-26): "Publish date" on the site = the day WE
// first observe the article on SMBF (`firstSeen`), NOT the article's
// own byline date. SMBF is print-first and stories appear in the
// print edition well before they're posted online, so trusting the
// online byline would understate freshness. The displayed `date`
// field mirrors `firstSeen` in human form.
//
// Carry-forward in pullSmbForum() preserves entries whose firstSeen
// is within the 35-day window even when they roll off SMBF's short
// front-page rotation.
//
// ── Seeded for first-deploy ──
//
// The top two entries are the two articles the user wanted to feature
// as the launch pair (today = 2026-05-26).
//
// The remaining 23 entries are the OTHER articles currently on the
// SMBF landing page, stamped with sentinel firstSeen='2025-01-01'.
// They exist solely so that on the bot's first run after deploy,
// pullSmbForum() recognises them as "already known" and DOESN'T
// flood the Local News tab by stamping all 25 articles with today's
// date. Local News applies its own 35-day-firstSeen filter, so these
// sentinel-dated entries never display — they just block re-detection.
//

// As genuinely-new articles appear at the top of the SMBF landing
// page over the coming weeks, the bot will add them with firstSeen=today
// and the array will naturally shed the sentinels via the same logic.
const SMB_FORUM_ARTICLES = [
  {
    title: "Water leak persists in Naturita; town waiting on dive crew",
    source: "San Miguel Basin Forum",
    sourceKey: "smb",
    date: "December 9, 2026",
    firstSeen: "2026-12-09",
    dateSource: "article",
    newsTopic: "community",
    copy: "Naturita has had a treated municipal water leak seeping out of a hillside since early spring — estimated at around 2 gallons per minute. The town believes it may be in the hilltop storage tank, but scheduling a dive crew to inspect it has proven difficult, with spring now the likely timeline. A temporary ditch is diverting the flow for now, and officials say they're monitoring it.",
    claudeSummary: true,
    href: "https://www.sanmiguelbasinforum.com/stories/water-leak-persists-in-naturita-town-waiting-on-dive-crew,138320",
    img: ""
  },
  {
    title: "The first Water Table event happened in Norwood, Part 1",
    source: "San Miguel Basin Forum",
    sourceKey: "smb",
    date: "December 9, 2026",
    firstSeen: "2026-12-09",
    dateSource: "article",
    newsTopic: "community",
    copy: "Ten people gathered at Gurley Lake on Dec. 4 for the first of three \"Water Table\" Jeffersonian dinners organized by the Forum, bringing together ranchers, farmers, water officials, a river ecologist, and writer Craig Childs to share experiences around the local watershed. No agenda, just conversation — and some notable data points, including a reported 20% drop in monsoon precipitation over the past 25 years.",
    claudeSummary: true,
    href: "https://www.sanmiguelbasinforum.com/stories/untitled,138324",
    img: "https://zeta.creativecirclecdn.com/smb/original/20261208-130908-63b-front%20page%20pic.jpg"
  },
  {
    title: "Galley signs with Bethel College, receives accolades senior year",
    source: "San Miguel Basin Forum",
    sourceKey: "smb",
    date: "December 9, 2026",
    firstSeen: "2026-12-09",
    dateSource: "article",
    newsTopic: "education",
    copy: "Nucla High School senior Lantry Galley has signed with Bethel College in Kansas to play basketball, capping a standout senior year that included First Team All-Conference volleyball honors and Colorado All-State recognition in both volleyball and the coaches' all-state game. A multi-sport athlete in volleyball, basketball, track, gymkhana, and rodeo, she plans to study exercise science and pursue a doctorate in physical therapy. Her dad, Stan Galley, has been her coach for three years.",
    claudeSummary: true,
    href: "https://www.sanmiguelbasinforum.com/stories/galley-signs-with-bethel-college-receives-accolades-senior-year,138322",
    img: "https://zeta.creativecirclecdn.com/smb/original/20261208-125750-214-F4.JPG"
  },
  {
    title: "Nucla wrestling team has small group with big wins",
    source: "San Miguel Basin Forum",
    sourceKey: "smb",
    date: "December 9, 2026",
    firstSeen: "2026-12-09",
    dateSource: "article",
    newsTopic: "arts-culture",
    copy: "Nucla's wrestling team opened their season with just six competitors and finished seventh out of 27 teams at a tournament in Panguitch, Utah. Hunter Johnson went unscored upon, and two freshmen — Johnson and Wyatt Rowe — had standout performances. Small roster, big results for the Mustangs.",
    claudeSummary: true,
    href: "https://www.sanmiguelbasinforum.com/stories/untitled,138192",
    img: "https://zeta.creativecirclecdn.com/smb/original/20261208-124805-dbc-youth%205.jpeg"
  },
  {
    title: "U.S. loses elimination status of measles; locals may be impacted",
    source: "San Miguel Basin Forum",
    sourceKey: "smb",
    date: "December 1, 2026",
    firstSeen: "2026-12-01",
    dateSource: "article",
    newsTopic: "recreation",
    copy: "The U.S. lost measles elimination status after cases climbed from 2,289 in 2025 to over 6,000 in 2026, with falling vaccination rates cited as a key factor. Colorado has 27 confirmed cases, 23 in unvaccinated individuals. Nucla's kindergarten MMR rate sits at 78.9% — below the 95% threshold needed for community immunity.",
    claudeSummary: true,
    href: "https://www.sanmiguelbasinforum.com/stories/us-loses-elimination-status-of-measles-locals-may-be-impacted,137545",
    img: ""
  },
  {
    title: "Town executes community center grants, interviews for new manager",
    source: "San Miguel Basin Forum",
    sourceKey: "smb",
    date: "November 25, 2026",
    firstSeen: "2026-11-25",
    dateSource: "article",
    newsTopic: "community",
    copy: "Nucla is moving to execute more than $46,000 in community center grants before some expire at year-end, covering new flooring in the kitchen, VFW side, bathroom, and hallway, plus eventual exterior painting and commercial appliance upgrades. The town is also deep into hiring its third manager in roughly a year, with seven interviews conducted and a start date likely around January 1.",
    claudeSummary: true,
    href: "https://www.sanmiguelbasinforum.com/stories/town-executes-community-center-grants-interviews-for-new-manager,137054",
    img: ""
  },
  {
    title: "Town trustees discuss fireworks, grants",
    source: "San Miguel Basin Forum",
    sourceKey: "smb",
    date: "November 25, 2026",
    firstSeen: "2026-11-25",
    dateSource: "article",
    newsTopic: "public-safety",
    copy: "Norwood's Nov. 18 trustees meeting covered a full agenda: the town has hired Night Musick Productions for a Dec. 4 Noel Night fireworks show, likely the last for a while as costs rise and Fire District support has ended. The board also approved a land use code amendment, committed $5K to a county wildfire mitigation plan, and set aside $10K for small business grants.",
    claudeSummary: true,
    href: "https://www.sanmiguelbasinforum.com/stories/town-trustees-discuss-fireworks-grants,137057",
    img: ""
  },
  {
    title: "Cell tower building permit, EMF testing approved",
    source: "San Miguel Basin Forum",
    sourceKey: "smb",
    date: "November 18, 2026",
    firstSeen: "2026-11-18",
    dateSource: "article",
    newsTopic: "land-use",
    copy: "Nucla trustees voted 3-2 to approve a building permit for the T-Mobile cell tower site and 3-2 to spend $11,750 on EMF radiation testing. Questions lingered over the original lease contract's Section 14 language and whether the $800/month lease rate — cited by one resident as far below what other towns receive — was adequate.",
    claudeSummary: true,
    href: "https://www.sanmiguelbasinforum.com/stories/cell-tower-building-permit-emf-testing-approved,136357",
    img: ""
  }
];

// Hand-curated featured items for the Local News page. The bot never rewrites
// this array (it only manages TELLURIDE_TIMES_ARTICLES / KOTO_* / SMB_*), so a
// pinned letter or feature here is stable. local-news.html prepends these and
// honors `featured: true`. Set `isLetter: true` to get the Letter-to-the-Editor
// treatment (byline + logo) while still using a custom `img` as the hero.
//
// Standing rule (Morgan, 2026-08-06): a FEATURE lasts only until the morning
// review, where the next one is picked. `expires: "YYYY-MM-DD"` = "retire at
// 6:30 AM MT on this date" (NOT midnight), so a story featured today gets
// expires = tomorrow and hands off cleanly at the next morning review. Longer
// runs only when Morgan directs one. Non-featured pins (e.g. the standing
// letter below) may omit `expires` and run until hand-removed.
//
// 6:30 rather than 6:00 because content-refresh commits land 1.5–3h after their
// cron fires — the morning batch shows up ~5:30am MT, so 6:30 guarantees the
// review is picking from today's news, not yesterday's.
//
// Do NOT re-feature a story that has already had its day — once `featured` is
// dropped it stays dropped; the review finds something new.
const LOCAL_NEWS_FEATURED = [
  {
    title: "Herding unicorns",
    source: "Telluride Times",
    sourceKey: "ttimes",
    date: "November 5, 2026",
    summary: "John Metzger writes that Telluride is a one-of-a-kind unicorn, livable for the few but unaffordable for the workers who keep it humming, and that rural stars must align for small towns to thrive. State and federal money is starting to flow into the region through Enterprise Zone expansions and a $50B rural health program, a new emergency hub is under construction outside Telluride, and Norwood is planning a new school and a reimagined medical center. Coordination between districts remains the stubborn obstacle.",
    href: "https://www.telluridenews.com/norwood_post/article_fd7f8dfa-b21f-48c8-a4aa-5a9feb679e90.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/b/05/b05007ac-70f0-47ba-abc9-1844981e5de0/6ae4e34f633d2.image.jpg",
    category: "Opinion",
    newsTopic: "health",
    featured: true,
    expires: "2026-11-08"   // Morgan directed a three-day run: Nov 5–7, off at the Sun 11/8 review
  },
  {
    title: "Does platted density mean anything in town planning?",
    source: "Telluride Times",
    sourceKey: "ttimes",
    date: "October 20, 2026",
    summary: "A letter to the editor raises pointed questions about the Carhenge/Backman Village project after the Sept. 30 Town Council meeting upheld a lot-line vacation. The writer notes the platted density shows 176 units — or 151 plus commercial space — yet planning has advanced a 230-unit proposal, with over $1M reportedly spent on consultants. She's asking what legal weight a recorded plat actually carries if staff can set it aside during project review.",
    href: "https://www.telluridenews.com/opinion/letters_to_editor/article_085bdee6-f590-475f-93af-399bea9a04de.html",
    category: "Opinion",
    newsTopic: "housing",
    isLetter: true,
    letterAuthor: "Madelaine Whiteman",
    featured: true,
    expires: "2026-10-31"   // Morgan directed a three-day run: Oct 28–30, off at the Sat 10/31 review
  },
  {
    title: "Another view of housing",
    source: "Telluride Times",
    sourceKey: "ttimes",
    date: "September 15, 2026",
    summary: "In a letter to the editor, Madelaine Whiteman contrasts Telluride's single-plan approach to its Town-led workforce housing project with San Rafael, California, where five developers competed for an affordable-housing site and three finalists presented distinct proposals on cost, density, and public benefit. She asks why Telluride taxpayers are being asked to move forward on a Town-developed project without competing bids or a known final cost, and questions whether housing development, management, and rental should be a core municipal responsibility at all.",
    href: "https://www.telluridenews.com/opinion/letters_to_editor/article_9823f845-c4a0-4cf8-afe5-28cb216da161.html",
    category: "Opinion",
    newsTopic: "housing",
    isLetter: true,
    letterAuthor: "Madelaine Whiteman",
    featured: true,
    expires: "2026-09-17"
  },
  {
    title: "New medicine for a vulnerable economy",
    source: "Telluride Times",
    sourceKey: "ttimes",
    date: "September 3, 2026",
    summary: "San Miguel County has joined Colorado's Region 10 Enterprise Zone, unlocking state grants and tax credits aimed at shoring up the region's economy. The designation is paired with a push to better coordinate emergency medical care across Telluride, Norwood, Ridgway, and other remote communities, including satellite clinic networks and shared triage protocols. Dr. Kim Hewson outlines a strategy for pooling medical resources across town lines rather than each community going it alone.",
    href: "https://www.telluridenews.com/article_443b80a1-ddbc-5133-8843-fc9a06df6359.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/7/c4/7c456985-867a-50e6-a5e7-715c13382d79/6a994f3985289.image.jpg",
    category: "Health",
    newsTopic: "health",
    featured: true,
    expires: "2026-09-07"   // Morgan directed a longer run: through Sunday 9/6, off at the Monday 9/7 review
  },
  {
    title: "Fire management moonshot",
    source: "Telluride Times",
    sourceKey: "ttimes",
    date: "August 6, 2026",
    summary: "In a guest column, Norwood's John Metzger argues that a half-century of suppress-everything forest policy has left Western timberlands overgrown and primed to burn, and that the fix is industrial-scale thinning paired with utility-grade biomass plants that turn the excess fuel into energy. He points to the 1990s WHIMS defensible-space program -- which stalled on political resistance and thin rural fire budgets -- as the model to revive, and calls for a CCC-style national service corps to do the work.",
    href: "https://www.telluridenews.com/article_c6fb9425-1ec8-5321-969c-ad7808f56cf5.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/e/84/e849a731-98e2-5067-a168-3729aa39f798/6a745ca4b69ef.image.jpg?crop=766%2C403%2C0%2C11",
    category: "Opinion",
    newsTopic: "public-safety",
    featured: false   // had its run as the feature (Aug 6 – Sep 4); never re-feature
  },
  {
    title: "Stakeholders discuss housing density",
    source: "Telluride Times",
    sourceKey: "ttimes",
    date: "July 19, 2026",
    summary: "San Miguel County's Stakeholder Strategic Roundtable held its sixth meeting July 16, focusing on workforce housing types, zoning density definitions, and density bonus incentives as part of the ongoing land code audit. The county estimates it needs roughly 1,100 housing units by 2030, with nearly half its workers already commuting over 25 miles.",
    href: "https://www.telluridenews.com/news/article_3fa56ff6-1d64-4c3b-b271-0802fcb74db2.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/1/94/1948eea0-c2e0-49bc-afdc-e5c61414fd91/6a5ac8e016a5b.image.jpg",
    category: "Housing",
    newsTopic: "housing",
    featured: false   // had its run as the feature (Jul 19–Aug 6); never re-feature
  },
  {
    title: "Dry thunderstorms could complicate firefighting efforts",
    source: "Telluride Times",
    sourceKey: "ttimes",
    date: "July 6, 2026",
    summary: "The Gold Mountain Fire near Ouray has grown to nearly 30,000 acres with just 3% containment, while the Ferris Fire near Dolores has reached 50,000 acres at 21% contained. San Miguel County is under an air quality health advisory through at least Tuesday due to smoke. No active fires are currently burning in San Miguel County, which is under Stage 2 fire restrictions.",
    href: "https://www.telluridenews.com/news/article_8e9913c5-3691-468d-a3ae-eaa7ca037c48.html",
    img: "https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/assets/v3/editorial/a/47/a47d7dfb-9699-46ee-8b6e-87a921969428/6a4c0938939c5.image.jpg",
    category: "Public Safety",
    newsTopic: "public-safety"
  },
  {
    title: "Is Telluride Paradise?",
    source: "Letter to the Editor",
    sourceKey: "letter",
    date: "June 17, 2026",
    summary: "Paradise, California was a beautiful mountain town until the 2018 Camp Fire killed 85 people. Kate Fedack draws a direct comparison to Telluride -- a wildland-urban interface community at the dead end of a box canyon with one primary paved way out -- and asks why dense new development at the canyon's throat is advancing with no public wildfire egress analysis.",
    href: "/Blog%20Posts/is-telluride-paradise/",
    img: "/images/blog/telluride-paradise-fire.jpg",
    category: "Opinion",
    isLetter: true,
    letterAuthor: "Kate Fedack"
  }
];

const BLOG_POSTS = [
  {
    title: "The Budget Is the Super Bowl. Most of Us Skip the Game.",
    date: "Dec 8, 2026",
    href: "https://livabletelluride.org/digest/one-off/the-budget-is-the-super-bowl-2026-12-08.html",
    image: "https://livabletelluride.org/assets/county-budget/san-miguel-county-courthouse.jpg",
    excerpt: "Livable Telluride Inform · Connect · Engage · Together County Budget The Budget Is the Super Bowl. Most of Us Skip the Game. Commissioner Galena Gleason wants to hear from us before the books close. She means it, and we should take her up on it. By Morgan C. Smith · Dec. 8, 2026 The San Miguel County Courthouse in Telluride, built in 1887. San Miguel County Commissioner Galena Gleason wrote a colu",
    category: "Newsletter",
    source: "one-off"
  },
  {
    title: "Important Town Meeting on Future Development: Tomorrow, 5:30 p.m.",
    date: "Dec 2, 2026",
    href: "https://livabletelluride.org/digest/archive/2026-12-02-weekly.html",
    image: "https://livabletelluride.org/logo/Livable%20Telluride%20Logo.png",
    excerpt: "Livable Telluride Inform Connect Engage Together Show Up Tomorrow Important Town Meeting on Future Development Thursday, December 3 5:30 p.m. Telluride Science and Innovation Center, 300 S. Townsend St. Dec. 2, 2026 Tomorrow evening the Town is holding a Comprehensive Plan Community Engagement Session. If you care about Carhenge and Shandoka, please come in person. Why it matters The Comprehensive",
    category: "Newsletter",
    source: "customerio"
  },
  {
    title: "Finding Your Way Around the New Website",
    date: "Oct 30, 2026",
    href: "https://livabletelluride.org/digest/one-off/finding-your-way-around-the-new-website-2026-10-30.html",
    image: "https://livabletelluride.org/assets/newsletters/site-tour-2026-10/menu-government.jpg",
    excerpt: "Livable Telluride Inform · Connect · Engage · Together Finding Your Way Around the New Site, and a New Past Meetings Email October 30, 2026 Quite a few of you dedicated readers have written in since we redesigned the landing page for livabletelluride.org . Most of the notes said some version of the same two things: “I like it,” but “where did such-and-such go?” Fair enough. So this newsletter is a",
    category: "Newsletter",
    source: "one-off"
  },
  {
    title: "Rocket Science Not Required: Making Sense of School District Measure 5A",
    date: "Oct 21, 2026",
    href: "https://livabletelluride.org/digest/one-off/rocket-science-not-required-making-sense-of-school-2026-10-21.html",
    image: "https://livabletelluride.org/assets/newsletters/rocket-science-not-required-making-sense-of-school-2026-10-21/image-1.png",
    excerpt: "  Rocket Science Not Required: Making Sense of School District Measure 5A By Morgan Smith - October 21, 2026 I readily admit there are days when I wonder why I spend time writing these newsletters, and today is one of them! I’m going to dive into the debate over Telluride School District Ballot Measure 5A, even though my brother-in-law, David Lavender, serves on the school board and strongly suppo",
    category: "Newsletter",
    source: "one-off"
  },
  {
    title: "Can the Town Simply Ignore its own Contract?",
    date: "Oct 8, 2026",
    href: "https://livabletelluride.org/digest/one-off/can-the-town-simply-ignore-its-own-contract-2026-10-08.html",
    image: "https://livabletelluride.org/assets/newsletters/can-the-town-simply-ignore-its-own-contract-2026-10-08/image-1.png",
    excerpt: "  Can the Town Simply Ignore Its Own Contract? by Morgan Smith October 8, 2026 In 1979, the Town of Telluride signed a contract with Telco, the owner of Backman Village land. That contract, the recorded plat , and the covenants set the number of residential units that can be built on the lots now called Carhenge, and the total is 157 plus some commercial . The Town’s proposed design for this prope",
    category: "Newsletter",
    source: "one-off"
  },
  {
    title: "The Town Wrote the Rules, and Apparently, They’re for Everyone Else",
    date: "Sep 27, 2026",
    href: "https://livabletelluride.org/digest/one-off/carhenge-rules-2026-09-27.html",
    image: "https://livabletelluride.org/assets/Carhenge/carhenge-site-plan-buildings.jpg?v=20260927",
    excerpt: "On September 30, the Town’s design proposal for Carhenge goes before HARC, and the Town of Telluride remains the applicant, asking the Town of Telluride to approve its development. The Town’s plan now calls for 220 units. The 1979 subdivision agreements that created Backman Village, which the Town signed, allow a maximum of 157. For three months, Backman Village owners have asked the Town one question, and all we hear is crickets.",
    category: "Newsletter",
    source: "one-off"
  },
  {
    title: "To Gondola or Not to Gondola, That Is the Question",
    date: "Sep 10, 2026",
    href: "https://livabletelluride.org/digest/one-off/to-gondola-or-not-to-gondola-that-is-2026-09-10.html",
    image: "https://livabletelluride.org/assets/newsletters/to-gondola-or-not-to-gondola-that-is-2026-09-10/image-1.png",
    excerpt: "The Gondola and the Great Money Question -Morgan Smith, Sept. 10, 2026 The Telluride Times just ran a strong article on the issues surrounding the gondola replacement that is worth a read. As with many things, the process, not the goal, is the problem. I imagine most everyone would love a replacement gondola if someone else has to pay to build and run it. The love of the gondola, however, can star",
    category: "Newsletter",
    source: "one-off"
  },
  {
    title: "The story poles that told the story",
    date: "Aug 24, 2026",
    href: "https://livabletelluride.org/digest/one-off/the-story-poles-that-told-the-story-2026-08-24.html",
    image: "https://livabletelluride.org/assets/newsletters/uploads/2026-08/hero-image-2-1787159212573.png",
    excerpt: "Livable Telluride Shandoka Watch The story poles that told the story By Morgan Smith For months, the proposed redevelopment of the parking area in front of Shandoka existed, as most large public projects do: plans, elevations, presentations, and meeting packets, all readily available. Then the story poles went up, and something changed. Livable Telluride held an online survey from August 15 to Aug",
    category: "Newsletter",
    source: "one-off"
  },
  {
    title: "Last Call on the Shandoka Survey",
    date: "Aug 17, 2026",
    href: "https://livabletelluride.org/digest/one-off/shandoka-survey-2026-08-17.html",
    image: "https://livabletelluride.org/assets/Shandoka/shandoka-story-poles-hero.jpg?v=20260817",
    excerpt: "Last Call on the Shandoka Survey We submit the survey response by noon Tuesday, ahead of Wednesday’s HARC meeting. Your window to comment is closing. Livable Telluride Shandoka Watch Last Call on the Shandoka Survey By Morgan Smith · August 17, 2026 This email is a quick update on our online survey, which has received a great response. Thank you all so far. In light of the HARC meeting on W",
    category: "Newsletter",
    source: "one-off"
  },
  {
    title: "It's Story Time at Shandoka",
    date: "Aug 15, 2026",
    href: "https://livabletelluride.org/digest/one-off/its-story-time-at-shandoka-2026-08-15.html",
    image: "https://livabletelluride.org/assets/Shandoka/shandoka-story-poles.jpg",
    excerpt: "Livable Telluride Inform · Connect · Engage · Together This Week Only It’s Story Time at Shandoka The poles come down on the 21st. Until then, you can stand inside the proposed building and judge it for yourself. By Morgan Smith · August 15, 2026 If you’ve driven past Shandoka this week, you’ve seen it: a thicket of lodgepoles rising out of the parking lot, strung together with orange and yellow f",
    category: "Newsletter",
    source: "one-off"
  },
  {
    title: "It’s Like Déjà VooDoo All Over Again",
    date: "Jul 27, 2026",
    href: "https://livabletelluride.org/digest/one-off/deja-voodoo-2026-07-27.html",
    image: "https://livabletelluride.org/voodoo-timeline/deja-voodoo-hero.jpg",
    excerpt: "VooDoo’s project debt offers a preview of what two much larger projects could cost if Telluride waits again to ask the right questions. When the Telluride Housing Authority approved financing for its VooDoo apartments in December 2022, the vote took less than half an hour. The building’s design had",
    category: "Newsletter",
    source: "livable"
  },
  {
    title: "Speak Up by Noon Wednesday: the Carhenge Subdivision and Backman Village P&Z Meeting",
    date: "Jul 21, 2026",
    href: "https://livabletelluride.org/digest/archive/2026-07-22-weekly.html",
    image: "https://livabletelluride.org/assets/Carhenge/carhenge-lots-aerial.png",
    excerpt: "Livable Telluride Inform Connect Engage Together Speak Up July 23 Hearing Speak Up by Noon Wednesday: the Carhenge Subdivision and Backman Village P Z Meeting By Morgan Smith July 22, 2026 This Thursday, July 23, the Town of Telluride s Planning and Zoning Commission takes up an application that deserves more attention than it s received. It s called the Carhenge Preliminary Large-Scale Subdivisio",
    category: "Newsletter",
    source: "customerio"
  },
  {
    title: "The Carhenge Story Poles Are Going Up. So Are the Questions.",
    date: "Jul 9, 2026",
    href: "https://livabletelluride.org/digest/one-off/the-carhenge-story-poles-are-going-up-so-2026-07-09.html",
    image: "https://livabletelluride.org/assets/Carhenge/carhenge-story-poles-1.jpg",
    excerpt: "The lot is closed, the poles are up, and serious legal and process questions remain unresolved. Livable Telluride Carhenge Watch The Carhenge Story Poles Are Going Up. So Are the Questions. By LT Staff · July 8, 2026 For all of you who use Carhenge for parking regularly, get ready for a wrinkle in your plans. The Town of Telluride has announced that the Carhenge Lot will be closed to parking and v",
    category: "Newsletter",
    source: "one-off"
  },
  {
    title: "When the Town Judges Its Own Projects",
    date: "Jun 30, 2026",
    href: "https://livabletelluride.org/digest/archive/2026-06-30-when-the-town-judges-its-own-projects.html",
    image: "https://livabletelluride.org/assets/newsletters/when-the-town-judges-its-own-projects/70e4c678-537d-d838-1a32-38095e444284.png",
    excerpt: "Apparently, our little newsletter has made a ripple. Possibly even a wave! At the June 25 Planning and Zoning meeting in Telluride , Town Attorney Kevin Geiger called out our last newsletter for “misrepresentation.” He said the recent Colorado Supreme Court decision in the “ Butcher Creek ” PUD case",
    category: "Newsletter",
    source: "mailchimp"
  },
  {
    title: "The Colorado Supreme Court's \"Butcher Creek\" Decision",
    date: "Jun 17, 2026",
    href: "https://livabletelluride.org/digest/archive/2026-06-17-butcher-creek-decision.html",
    image: "https://firebasestorage.googleapis.com/v0/b/telluride-gov-hub.firebasestorage.app/o/newsletter-images%2Fbutcher-creek-pud-lot-a.jpg?alt=media&token=48edbaf5-841d-42c8-abea-6beafedc3381",
    excerpt: "The Colorado Supreme Court's ruling in Kavanaugh v. Telluride Locals Coalition holds that a PUD agreement functions like a contract -- it can't be amended without following its own terms and the owner consent they require. We break down what the \"Butcher Creek\" decision means and how it could shape the pending fights over Backman Village/Carhenge and Diamond Ridge/Aldasoro.",
    category: "Newsletter",
    readTime: "4 min",
    source: "mailchimp"
  },
  {
    title: "Come to the Livable Telluride Kickoff Event",
    date: "Jun 9, 2026",
    href: "https://livabletelluride.org/digest/archive/2026-06-09-livable-telluride-kickoff-event.html",
    image: "https://livabletelluride.org/assets/newsletters/livable-telluride-kickoff-event/inline-1.jpg",
    excerpt: "Livable Telluride Kickoff Event Join Us for the Livable Telluride Kickoff Event Please join us tomorrow (Wednesday, June 10) from 5&ndash;7 PM at the Elks Club for the launch of Livable Telluride , a new community resource designed to make local information easier to find, understand, and use, and to bring people together. We'll have appetizers and a cash bar available. Livable Telluride is built ",
    category: "Newsletter",
    source: "mailchimp"
  },
  {
    title: "Welcome to the New Livable Telluride",
    date: "Jun 2, 2026",
    href: "https://livabletelluride.org/digest/archive/2026-06-02-welcome-to-the-new-livable-telluride.html",
    image: "https://livabletelluride.org/assets/newsletters/welcome-to-the-new-livable-telluride/498ec74a-abaf-7ec3-a6f6-330a0bc09d3f.jpg",
    excerpt: "(A continuación, la versión en español.) The Measure 300 process revealed something important about civic life in San Miguel County: even in a small, highly engaged community, it is remarkably difficult for ordinary citizens to keep track of what is actually happening across all the public bodies th",
    category: "Newsletter",
    source: "mailchimp"
  }
];

const COMMUNITY_EVENTS = [
  {
    title: "Voter Registration Group Training",
    source: "San Miguel County Democrats",
    date: "July 23, 2026",
    time: "4:00 PM - 5:30 PM",
    location: "Wilkinson Public Library, Telluride Room, Telluride",
    copy: "San Miguel County Democrats voter-registration training. Bring a personal laptop or iPad. RSVP to Cindy at mtnmama70@gmail.com.",
    href: "https://smcdemocrats.org/"
  },
  {
    title: "Voter Registration Group Training",
    source: "San Miguel County Democrats",
    date: "July 24, 2026",
    time: "1:00 PM - 2:30 PM",
    location: "Lone Cone Library Conference Room, Norwood",
    copy: "San Miguel County Democrats voter-registration training. Bring a personal laptop or iPad. RSVP to Cindy at mtnmama70@gmail.com.",
    href: "https://smcdemocrats.org/"
  },
  {
    title: "Postcard Writing Party",
    source: "San Miguel County Democrats",
    date: "August 13, 2026",
    time: "6:00 PM - 7:30 PM",
    location: "Oliver House, 1555 Summit Street, Norwood",
    copy: "San Miguel County Democrats postcard-writing party. Bring a snack to share. RSVP to Cindy at mtnmama70@gmail.com.",
    href: "https://smcdemocrats.org/"
  },
  {
    title: "Ridgway Friday Protests",
    source: "San Miguel County Democrats",
    date: "July 10, 2026",
    endDate: "December 25, 2026",
    time: "3:00 PM - 5:00 PM",
    location: "Hartwell Park, CO-62, Ridgway",
    copy: "Weekly community protest gathering every Friday afternoon at Hartwell Park in Ridgway - come when you can, leave when you have to. Ongoing; confirm the current schedule at smcdemocrats.org.",
    href: "https://smcdemocrats.org/ridgway-protests-every-friday/"
  },
  {
    title: "2nd Annual Telluride Rotary Hikeathon",
    source: "Telluride Rotary Club",
    date: "May 31, 2026",
    endDate: "June 28, 2026",
    location: "",
    eventTimes: "11:00 AM kickoff",
    img: "https://clubrunner.blob.core.windows.net/00000003291/Images/Hikathon-simplified-logo-SMALL.png",
    copy: "Registration opens April 20 for the 2nd Annual Telluride Rotary Hikeathon. Four weeks of hiking from May 31 through June 28, with a kickoff at 11am on May 31 at the Oak Street gondola plaza. Hike from anywhere and raise funds for the Telluride Rotary Foundation — supporting scholarships, Youth Exchange, international projects, and community grants. 60% of nonprofit team funds go directly back to their nonprofit. Sponsored by Alpine Bank and Jagged Edge Mountain Gear.",
    href: "https://www.facebook.com/telluriderotary/",
    notable: true,
    beneficiary: "Telluride Rotary Foundation — scholarships, Youth Exchange & community grants",
    sponsors: "Alpine Bank, Jagged Edge Mountain Gear",
    clubInfo: { name: "Telluride Rotary Club", meetings: "1st & 3rd Wednesdays, 6:00 PM (social at 5:30)", location1: "1st Wed — Mountain Lodge, 457 Mountain Village Blvd", location2: "3rd Wed — Announced Telluride location", president: "Kate Wadley", email: "telluriderotary@gmail.com", website: "https://portal.clubrunner.ca/3291", note: "No meetings in April. In-person & online options available." }
  },
  {
    title: "Elks Lodge Comedy Night with Cindy Pierce",
    source: "Telluride Elks Lodge 692",
    date: "March 16, 2026",
    location: "472 W Pacific Ave, Telluride",
    copy: "The Telluride Elks Lodge hosted comedian Cindy Pierce for a night of laughs benefiting Tri-County Health Network and the community services they provide across the region. Located at 472 W Pacific Ave, the Lodge regularly hosts social and fundraising events for the Telluride community.",
    href: "https://www.facebook.com/pages/Telluride-Elks-Lodge-692/232150316875640",
    notable: true,
    beneficiary: "Tri-County Health Network"
  }
];

// ── Music on the Green — Mountain Village summer concert series ──
// Free-form curated series (Beyond the Groove / sunsetconcertseries.com).
// Every Friday 5–7 PM at Reflection Plaza (next to Hotel Madeline) in
// Mountain Village. events.html reads this via its pushEvent loop, so each
// concert renders as its own card on the Events tab within the rolling
// 60-day look-ahead window. Per-band photos live in /img/music-on-the-green/.
// Update this list each season from https://sunsetconcertseries.com/music-on-the-green
const MUSIC_ON_THE_GREEN = (function () {
  const SERIES_LINK = 'https://sunsetconcertseries.com/music-on-the-green';
  const LOCATION = 'Reflection Plaza (next to Hotel Madeline), Mountain Village';
  const TIME = '5:00 – 7:00 PM';
  const lineup = [
    { date: '2026-05-29', band: 'Dori Freeman',                   slug: 'dori-freeman' },
    { date: '2026-06-05', band: 'Madeline Hawthorne',             slug: 'madeline-hawthorne' },
    { date: '2026-06-12', band: 'J Plank & the Bernese Rescue Band', slug: 'j-plank' },
    { date: '2026-06-19', band: 'The Lowest Pair',                slug: 'the-lowest-pair' },
    { date: '2026-06-26', band: 'LVDY',                           slug: 'lvdy' },
    { date: '2026-07-10', band: 'Alex Maryol',                    slug: 'alex-maryol' },
    { date: '2026-07-17', band: 'Sway Wild',                      slug: 'sway-wild' },
    { date: '2026-07-24', band: 'Jon Stickley Trio',              slug: 'jon-stickley-trio' },
    { date: '2026-07-31', band: 'South Austin Moonlighters',      slug: 'south-austin-moonlighters' },
    { date: '2026-08-07', band: 'Logan Metz',                     slug: 'logan-metz' },
    { date: '2026-08-14', band: 'Ben Musser & Walker Young',      slug: 'ben-musser-walker-young' },
    { date: '2026-08-21', band: 'Ray Wylie Hubbard',             slug: 'ray-wylie-hubbard' },
    { date: '2026-08-28', band: 'Cristina Vane',                  slug: 'cristina-vane' },
    { date: '2026-09-04', band: 'Daniel Rodriguez',               slug: 'daniel-rodriguez' },
    { date: '2026-09-11', band: 'Danno Simpson',                  slug: 'danno-simpson' },
    { date: '2026-09-18', band: 'Leon Timbo',                     slug: 'leon-timbo' },
  ];
  return lineup.map(c => ({
    title: c.band + ' — Music on the Green',
    date: c.date,
    time: TIME,
    location: LOCATION,
    description: 'Outdoor summer concert in Mountain Village\'s Music on the Green series, presented by Beyond the Groove. Live music at Reflection Plaza (next to Hotel Madeline), Fridays 5–7 PM. This week: ' + c.band + '.',
    href: SERIES_LINK,
    imageUrl: '/img/music-on-the-green/' + c.slug + '.jpg',
    sourceLabel: 'Music on the Green',
  }));
})();

// Telluride Farmers Market — AUTO-RECURRING weekly series (no hand-refresh
// needed each year), same render pattern as MUSIC_ON_THE_GREEN. The market
// runs every Friday from the Friday after Memorial Day (the last Monday of
// May) through the last Friday of September, on South Oak Street, 10:30 AM–
// 3:30 PM. The Fridays are COMPUTED below for the current and next year, so
// the series rolls over automatically — the events.html 60-day rolling window
// only renders upcoming Fridays. (Computed client-side in the browser; the bot
// never extracts this IIFE, only plain `const NAME = [` arrays.) Re-grab the
// hero photo if the market ever changes its branding; the dates take care of
// themselves.
const TELLURIDE_FARMERS_MARKET = (function () {
  const LINK = 'https://www.thetelluridefarmersmarket.com/';
  const LOCATION = 'South Oak Street, downtown Telluride';
  const TIME = '10:30 AM – 3:30 PM';
  const IMAGE = '/img/telluride-farmers-market.webp';
  // All UTC date math so the YYYY-MM-DD strings never drift by timezone.
  const lastMondayOfMay = (y) => {
    const d = new Date(Date.UTC(y, 4, 31));            // May 31
    while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() - 1);
    return d;
  };
  const lastFridayOfSep = (y) => {
    const d = new Date(Date.UTC(y, 8, 30));            // Sep 30
    while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() - 1);
    return d;
  };
  const seasonFridays = (y) => {
    const start = lastMondayOfMay(y);                  // step to the first Friday after it
    do { start.setUTCDate(start.getUTCDate() + 1); } while (start.getUTCDay() !== 5);
    const end = lastFridayOfSep(y);
    const out = [];
    for (const d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 7)) {
      out.push(d.toISOString().slice(0, 10));
    }
    return out;
  };
  const thisYear = new Date().getUTCFullYear();
  const fridays = seasonFridays(thisYear).concat(seasonFridays(thisYear + 1));
  return fridays.map(date => ({
    title: 'Telluride Farmers Market',
    date: date,
    time: TIME,
    location: LOCATION,
    description: 'The Telluride Farmers Market is open every Friday through the season on South Oak Street in downtown Telluride, 10:30 AM–3:30 PM. Locally produced organic produce, animal products, prepared food, and artisan goods — everything sourced within 100 miles of Telluride.',
    href: LINK,
    imageUrl: IMAGE,
    sourceLabel: 'Telluride Farmers Market',
  }));
})();

// Telluride Science — summer "Town Talk" public-lecture series + workshops at
// the Telluride Innovation Center (300 S. Townsend). AUTO-SYNCED every refresh
// by content-refresh.js Task 22 from the Tribe Events API at
// https://telluridescience.org/wp-json/tribe/events/v1/events/ (same WordPress
// + The Events Calendar stack as KOTO/Sherbino). The entries below are a
// seed/fallback — the bot overwrites them on its first successful run, and if
// the API ever errors the existing array carries forward instead of being
// wiped. The events.html collector applies a rolling 60-day window, so
// out-of-season entries simply don't render until they approach.
const TELLURIDE_SCIENCE_EVENTS = [
  {
    title: "Reel Talk: Sustainable Seafood and Healthy Oceans with Chef Jordan Rubin",
    date: "2027-01-07",
    time: "6:00 PM – 7:00 PM",
    location: "Telluride Innovation Center, Telluride",
    description: "What does a changing climate mean for the fish on our plates? Join Telluride Science for an evening with Chef Jordan Rubin of Portland, Maine. He is the chef and owner of Mr. Tuna, owner of Ladyfish, and co-owner of Crispy Gai. He was named one of Food & Wine’s 2025 Best New Chefs and was a 2025 James Beard Foundation semifinalist for Best Chef Northeast.\r\nChef Rubin will talk about how important it is to know where your fish comes from, how climate change is reshaping fishing, the differences in fish farming, and how to make the responsible choice when buying seafood. \r\nThe talk is free and open to the public and organized by Telluride Science and the Telluride Foundation. Register HERE",
    link: "https://telluridescience.org/event/sustainable-seafood/",
    imageUrl: "https://telluridescience.org/wp-content/uploads/2026/12/Screenshot-2026-12-04-at-12.38.35-PM.png",
    sourceLabel: "Telluride Science"
  },
  {
    title: "2nd Annual AI Summit for Rural Communities: The Agentic Era-From Chatbots to Coworkers",
    date: "2027-01-13",
    time: "5:30 PM – 7:00 PM",
    location: "Telluride Innovation Center, Telluride",
    description: "AI has entered the agentic era. Tools that once answered questions can now plan, act, and complete multi-step work. The Telluride Foundation and Telluride Science invite local leaders, business owners, nonprofits, and residents to explore what this shift means for how we live and work. AI strategist Tom Miaskiewicz, Katz Endowed Professor at Fort Lewis College, returns to lead the program.\nDay 1: The Agentic Era: From Chatbots to Coworkers\nWednesday, January 13, 5:30 PM – 7:00 PMLearn how AI agents differ from chatbots, what today’s tools can actually do, and which tasks to hand off at work and at home. Free and open to the public. Register HERE\nDay 2: AI Business Sprint (Limited Space Available)\nThursday, January 14, 10:00 AM – 4 PMA hands-on session where business owners use AI to tackle real problems. Interested in this Learning Cohort? Contact annemarie@telluridefoundation.org.",
    link: "https://telluridescience.org/event/ai-summit/",
    imageUrl: "https://telluridescience.org/wp-content/uploads/2026/12/AI_JAN27_wed-thurs-square.jpg",
    sourceLabel: "Telluride Science"
  },
  {
    title: "Let's Make It Snow: Can We Engineer a Better Water Future?",
    date: "2027-01-20",
    time: "6:00 PM – 7:00 PM",
    location: "Telluride Innovation Center, Telluride",
    description: "A conversation with Rainmaker, the Cloud Seeding Leaders Snowpack is the West’s water bank, feeding our rivers, ranches, ski economy and communities downstream. As winters grow less predictable, cloud seeding, the practice of coaxing more snow from passing storms, is drawing new attention. Join the Telluride Foundation and Telluride Science for a conversation with the team from Rainmaker, a company using drones, radar and modern sensing technology to seed winter clouds and quantify precipitation yields through revolutionary validation methodology. They’ll explain how cloud seeding works, what’s changed since the technique was first developed in the 1940s, and what they’ve learned operating across the Mountain West. Whether you ski, farm, fish, work on water policy or simply care about watershed resilience in the San Juans, this is a conversation to be a part of. This event, organized by Telluride Science and Telluride Foundation, is free and open to the public. …",
    link: "https://telluridescience.org/event/cloud-seeding/",
    imageUrl: "https://telluridescience.org/wp-content/uploads/2026/12/rainmaker_1080x1080.jpg",
    sourceLabel: "Telluride Science"
  }
];

// Telluride Rotary Club meetings — hand-curated recurring series (bots don't
// touch this). 1st & 3rd Wednesdays, 6:00 PM (social 5:30); 1st Wed at
// Mountain Lodge in Mountain Village, 3rd Wed at an announced Telluride
// location. No meetings in April. Dates are GENERATED from the viewer's
// current date at page load (rolling), so the list never goes stale. Schedule
// + logo from portal.clubrunner.ca/3291.
const TELLURIDE_ROTARY_MEETINGS = (function () {
  function nthWeekday(year, month, weekday, n) { // month 0-indexed, weekday 0=Sun..6=Sat
    const first = new Date(year, month, 1);
    const day = 1 + ((weekday - first.getDay() + 7) % 7) + (n - 1) * 7;
    return new Date(year, month, day);
  }
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const out = [];
  const now = new Date();
  for (let i = 0; i < 4; i++) {                 // current month + next 3
    const base = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const y = base.getFullYear(), m = base.getMonth();
    if (m === 3) continue;                       // April — no meetings
    [1, 3].forEach(n => {
      const d = nthWeekday(y, m, 3, n);          // Wednesday = 3
      const first = (n === 1);
      out.push({
        title: 'Telluride Rotary Club Meeting',
        date: iso(d),
        time: '6:00 PM (social at 5:30)',
        location: first
          ? 'Mountain Lodge, 457 Mountain Village Blvd, Mountain Village'
          : 'Announced Telluride location',
        description: 'Telluride Rotary Club meets the 1st & 3rd Wednesdays at 6:00 PM (gathering at 5:30) — 1st Wednesday at Mountain Lodge in Mountain Village, 3rd Wednesday at an announced Telluride location. A service club supporting scholarships, Youth Exchange, international projects, and community grants. Guests welcome; in-person & online options available.',
        href: 'https://portal.clubrunner.ca/3291',
        imageUrl: '/logo/Telluride%20Rotary.png',
        sourceLabel: 'Telluride Rotary',
      });
    });
  }
  return out;
})();

const KOTO_COMMUNITY_EVENTS = [
  {
    title: "Holiday Prelude",
    link: "https://koto.org/event/holiday-prelude/",
    description: "Celebrate the magic of the season at Holiday Prelude in Mountain Village, December 12–13! Enjoy a weekend of free family fun featuring the Polar Express gondola, photos with Santa, holiday train rides, ice skating, dazzling light displays, and the all-new North Pole Passport Quest. Don’t miss Saturday’s tree lighting ceremony at 5:30 p.m. in Heritage Plaza. Visit the Town of Mountain Village website for the full schedule. Weekend Highlights & Activities Polar Express Gondola & Photos with Santa: On both Saturday and Sunday from 12:00 p.m. to 4:00 p.m., Santa’s elves will send children of all ages up the Polar Express gondola to visit and take photos with Santa in Heritage Plaza. NEW – North Pole Passport Quest: Pick up a North Pole Passport from Santa and his elves and explore participating Mountain Village businesses. …",
    pubDate: "2026-12-12T00:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Mountain Village",
    imageUrl: "https://koto.org/wp-content/uploads/2026/12/HP-banner-scaled.png"
  },
  {
    title: "The Sherbino Presents: Before Words There Were Birds: An Old Caw Medicine Show with Poetry, Storytelling, Music & More",
    link: "https://koto.org/event/the-sherbino-presents-before-words-there-were-birds-an-old-caw-medicine-show-with-poetry-storytelling-music-more/",
    description: "December 12 @ 6:00 pm – 7:30 pm Seated Show. Doors at 5:30, show at 6:00 || $20 general admission, $18 seniors/students (under 18 or over 65) in advance. Prices go up the day of the show. Before Words There Were Birds: an Old Caw Medicine Show with Poetry, Storytelling, Music and more, featuring consummate performers and poets Rosemerry Wahtola Trommer, Wendy Videlock, Ellen Metrick and Daiva Chesonis. Before we named the rivers or drew boundaries across the land, there were birds. They were among our first musicians, our first messengers, and perhaps our first poets. The evening takes its inspiration from ravens and crows, owls and hawks, songbirds and migrating flocks—and from the ancient human impulse to listen closely to the more-than-human world. Poems and stories will mingle with breath, rhythm, flute song, humor, silence, and the ancient rhythm of the frame drum. …",
    pubDate: "2026-12-12T17:30:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "The Sherbino, Ridgway",
    imageUrl: "https://koto.org/wp-content/uploads/2026/11/Poetry-caw-dec-12.png"
  },
  {
    title: "Palm Arts Dance Presents: Neverland",
    link: "https://koto.org/event/palm-arts-dance-presents-neverland/2026-12-12/",
    description: "Palm Arts Dance Presents: Neverland Saturday, December 12th at 6pm Sunday, December 13th at 2pm Michael D. Palm Theatre 721 West Colorado Avenue Telluride, CO 81435 Reserved Seating Advance Tickets: $15 student, $20 adult Door Tickets: $20 student, $25 adult Tickets at www.telluridepalm.com Palm Arts Dance presents Neverland at the Michael D. Palm Theatre on Saturday, December 12th at 6pm and Sunday, December 13th at 2pm! From age three to eighteen, this performance will feature over 100 local dancers from Telluride, Norwood, Ridgway, and Rico. This year's winter production promises an enchanting journey filled with beautiful dancing, familiar characters, and a little magic. Palm Arts Dance is thrilled to be back on their newly rebuilt sprung stage floor after the devastating flood this past July. …",
    pubDate: "2026-12-12T18:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Michael D. Palm Theater, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/11/Neverland-2026-PR-Image-4.93-x-3.87-in.png"
  },
  {
    title: "Palm Arts Dance Presents: Neverland",
    link: "https://koto.org/event/palm-arts-dance-presents-neverland/2026-12-13/",
    description: "Palm Arts Dance Presents: Neverland Saturday, December 12th at 6pm Sunday, December 13th at 2pm Michael D. Palm Theatre 721 West Colorado Avenue Telluride, CO 81435 Reserved Seating Advance Tickets: $15 student, $20 adult Door Tickets: $20 student, $25 adult Tickets at www.telluridepalm.com Palm Arts Dance presents Neverland at the Michael D. Palm Theatre on Saturday, December 12th at 6pm and Sunday, December 13th at 2pm! From age three to eighteen, this performance will feature over 100 local dancers from Telluride, Norwood, Ridgway, and Rico. This year's winter production promises an enchanting journey filled with beautiful dancing, familiar characters, and a little magic. Palm Arts Dance is thrilled to be back on their newly rebuilt sprung stage floor after the devastating flood this past July. …",
    pubDate: "2026-12-13T14:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Michael D. Palm Theater, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/11/Neverland-2026-PR-Image-4.93-x-3.87-in.png"
  },
  {
    title: "Sound Immersion Session with Dustin Wells",
    link: "https://koto.org/event/sound-immersion-session-with-dustin-wells/",
    description: "An immersive sound journey is a live musical experience you take lying down. Musician and sound ceremony artist Dustin Wells surrounds the room with sacred instruments — gongs, shamanic drums, singing bowls, crystal bowls, wind chimes — woven live with synths, guitar, and voice into a single two-hour soundscape. The journey moves through a deliberate arc, from settling in to full sound to a quiet return, designed to guide the nervous system out of fight-or-flight and into the state where the body does its own healing. Come as you are; leave with what you came for. · Please arrive 30 minutes early to find your spot and get comfortable. · Suggested: bring what makes the floor feel like home — a yoga mat, pillow, blanket, or eye mask. Guests lie down if there's room, or sit as needed. …",
    pubDate: "2026-12-13T14:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Wilkinson Public Library, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/12/immersive-sound-3.png"
  },
  {
    title: "Tea and Tarot",
    link: "https://koto.org/event/tea-and-tarot/2026-12-13/",
    description: "Tea and Tarot Sessions with Jade Rose and others from Sanctuary Collective in the Telluride Room. Seating is limited; please sign up at telluridelibrary.org in advance.",
    pubDate: "2026-12-13T14:30:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Wilkinson Public Library, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2025/04/tea-1.jpg"
  },
  {
    title: "Telluride Choral Society's WinterSing 2026 Concert",
    link: "https://koto.org/event/telluride-choral-societys-wintersing-2026-concert/2026-12-13/",
    description: "The Telluride Choral Society presents WinterSing 2026 concerts! Friday, December 11th at 7:00 pm and Sunday, December 13th at 4:00 pm. Both at Christ Church, 434 W. Columbia. Tickets at the door.",
    pubDate: "2026-12-13T16:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Christ Church Telluride, TELLURIDE",
    imageUrl: ""
  },
  {
    title: "Sunday Live Music in the Lounge at Mountain Lodge Telluride",
    link: "https://koto.org/event/sunday-live-music-in-the-lounge-at-mountain-lodge-telluride/2026-12-13/",
    description: "Live music in the lounge at Mountain Lodge Telluride in Mountain Village, Sundays from 6 to 9 PM all winter.",
    pubDate: "2026-12-13T18:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Mountain Lodge Telluride, Mountain Village",
    imageUrl: ""
  },
  {
    title: "Authors Uncovered: Amy Irvine and Rosemerry Wahtola Trommer",
    link: "https://koto.org/event/authors-uncovered-amy-irvine-and-rosemerry-wahtola-trommer/",
    description: "Join us on Monday, December 14th at 5:30 for an evening with Amy Irvine, in conversation with Rosemerry Wahtola Trommer, about Amy's new memoir, Almost Animal: A Memoir of Motherhood, Wildness, and the American West and Rosemerry's new poetry collection, The Wonderment. Almost Animal A descendant of Utah’s earliest Mormon inhabitants, Amy Irvine spent her young adulthood rebelling against the patriarchy that was her inheritance. She sought adventure outdoors, climbing granite walls, skiing backcountry powder, and fighting wildfires. She tested every limit imposed on her. But after the birth of her daughter, Irvine found herself in a situation uncannily similar to those of her pioneer forebears: isolated on a remote Colorado mesa, with a husband who was often gone, a child who was frequently and mysteriously ill, and a once remarkable life that was growing smaller and smaller. …",
    pubDate: "2026-12-14T17:30:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Wilkinson Public Library, Telluride",
    imageUrl: ""
  },
  {
    title: "Brain Health Fitness and Connection",
    link: "https://koto.org/event/brain-health-fitness-and-connection/2026-12-15/",
    description: "Move your body. Ignite your brain. Connect. Have fun! Ageless Grace® is a playful brain and body fitness program based on the science of neuroplasticity: the brain’s ability to change and grow at any age. Using 21 simple and fun exercises, performed seated in a chair, participants activate all five brain functions through lively, everyday movements. Perfect for all ages and abilities, Ageless Grace helps improve: Joint mobility & flexibility Balance & coordination Memory, focus & cognitive agility You’ll learn to respond, react, and recover with ease, while having a great time! We will also enjoy some refreshments and connecting after the class. Registration is recommended, walk-ins are accepted if there is space",
    pubDate: "2026-12-15T10:30:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Wilkinson Public Library, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/12/brain.png"
  },
  {
    title: "Telluride Backcountry Film Festival",
    link: "https://koto.org/event/telluride-backcountry-film-festival/",
    description: "Join Sheep Mountain Alliance for an evening celebrating human-powered adventure, winter storytelling, and public lands advocacy! In partnership with Winter Wildlands Alliance, the Backcountry Film Festival is part of an international tour celebrating the spirit of human-powered adventure, the stories that connect us to wild places and to each other, and to the movement to keep winter wild. This event and fundraiser will feature an update on Sheep Mountain Alliance's current work, a variety of short films, a raffle, and pizza, snacks, and drinks.",
    pubDate: "2026-12-15T17:30:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Telluride Science &#038; Innovation Center, TELLURIDE",
    imageUrl: "https://koto.org/wp-content/uploads/2026/11/1920-x-1005-px-Cover-Centered-scaled.jpg"
  },
  {
    title: "Mountainfilm on Tour – Ridgway",
    link: "https://koto.org/event/mountainfilm-on-tour-ridgway/",
    description: "December 15 @ 6:30 pm – 8:30 pm Doors: 6 || Show: 6:30 || $20 Advance or $15 student Advance || $25 @ DOOR adult, $18 student @ Door Citizen’s State Bank presents: Mountainfilm on Tour ~ Ridgway! at the Sherbino Theater. Mountainfilm on Tour: Adventure Shorts — SEE THE LIST OF FILMS HERE This is the same program as the Adventure shorts shown at the Montrose Pavilion in October. Mountainfilm on Tour returns to Ridgway with an evening of inspiring, action-packed short films celebrating adventure, exploration, resilience, and the people who push the boundaries of what is possible. This year’s program is themed Adventure and features a handpicked collection of documentary shorts from the renowned Mountainfilm Festival in Telluride, Colorado. Expect incredible landscapes, remarkable athletes, bold expeditions, and stories that capture the indomitable spirit at the heart of outdoor adventure. …",
    pubDate: "2026-12-15T18:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "The Sherbino, Ridgway",
    imageUrl: "https://koto.org/wp-content/uploads/2026/11/MTN-Film-Dec-15.png"
  },
  {
    title: "Backcountry Mingle",
    link: "https://koto.org/event/backcountry-mingle/",
    description: "Looking for someone to skin up with this winter? Join the Telluride Mountain Club and Christy Sports for an evening of community building as we gear up for touring season. Enjoy beer, charcuterSKI, and a little backcountry speed dating. Christy will offer backcountry gear discounts for attendees, and we’ll be raffling off a ski tune gift card. Stop by the TMtC table to learn about PI Avy Fund scholarships and free educational programming and connect with local guide companies running avalanche courses this winter. All levels welcome, from seasoned skinners to first-timers looking for a crew.",
    pubDate: "2026-12-15T18:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Christy Sports Main Street Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/12/Backcountry-Mingle-Poster.png"
  },
  {
    title: "Salon Night at Telluride Arts HQ",
    link: "https://koto.org/event/salon-night-at-telluride-arts-hq/2026-12-17/",
    description: "Salon Nights are inspired by the legendary Parisian salons—those lively gatherings where artists, thinkers, and dreamers came together to meet up, debate, collaborate, and inspire. We’re bringing that spirit into the present and rooting it here in Telluride. These are evenings for conversation and connection, not lectures or formal programming. They are casual, open, and intentionally unstructured, designed to create the atmosphere where ideas can collide, new friendships form, and creativity sparks. Imagine an evening where musicians talk with writers, painters meet photographers, filmmakers share stories with ceramicists—and the unexpected happens!",
    pubDate: "2026-12-17T17:30:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Telluride Arts HQ, TELLURIDE",
    imageUrl: "https://koto.org/wp-content/uploads/2025/12/Screenshot-2025-12-17-at-4.37.19-PM.png"
  },
  {
    title: "Movie Screening: The Ascent with TASP",
    link: "https://koto.org/event/movie-screening-the-ascent-with-tasp/",
    description: "The Ascent is a highly acclaimed 2026 documentary that chronicles the inspiring and harrowing true story of Mandy Horvath, who sets out to crawl to the summit of Kilimanjaro on her hands. Premiering at the SXSW Film Festival, the film took home the prestigious Audience Award for Best Documentary Feature. The film follows Horvath's incredible six-day, 50-mile journey as she attempts to become the first female bilateral amputee to crawl to the 19,341 foot summit of Africa's highest peak without the use of prosthetic equipment. Intercut ith the mountain climb is a parallel narrative investigating the tragic night in 2014 when Horvath lost her legs. Beyond the adventure and mystery, the documentary is fundamentally about recovering from trauma, processing grief, and learning how to trust other people again.",
    pubDate: "2026-12-17T17:30:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Wilkinson Public Library, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/12/AscentTASP.png"
  },
  {
    title: "Live Music: The Telluride Gold Kings",
    link: "https://koto.org/event/live-music-the-telluride-gold-kings-4/",
    description: "The Telluride Gold Kings start their Thursday evening shows for the winter at the Sheridan Historic Bar",
    pubDate: "2026-12-17T18:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Sheridan Historic Bar, Telluride",
    imageUrl: ""
  },
  {
    title: "Elf – The Musical",
    link: "https://koto.org/event/elf-the-musical/2026-12-17/",
    description: "LIVE @ THE SHERIDAN OPERA HOUSE! Based on the beloved holiday film, this hilarious fish-out-of-water comedy follows Buddy the Elf in his quest to find his true identity. Buddy, a young orphan, mistakenly crawls into Santa's bag of gifts and is transported to the North Pole. The would-be elf is raised, unaware that he is actually a human until his enormous size and poor toy-making abilities cause him to face the truth. With Santa's permission, Buddy embarks on a journey to New York City to find his birth father and discover his true identity. Faced with the harsh realities that his father is on the naughty list and his half-brother doesn't even believe in Santa, Buddy is determined to win over his new family and help New York remember the true meaning of Christmas. This modern-day holiday classic is sure to make everyone embrace their inner elf. …",
    pubDate: "2026-12-17T18:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Sheridan Opera House, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/11/ELF_INSTAGRAM.jpg"
  },
  {
    title: "Telluride Gold Kings Play the Sheridan Historic Bar",
    link: "https://koto.org/event/telluride-gold-kings-play-the-sheridan-historic-bar-2/2026-12-17/",
    description: "The Telluride Gold Kings play their weekly show at the Sheridan Historic Bar (note: No show on December 24 or 31)",
    pubDate: "2026-12-17T18:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Sheridan Historic Bar, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/12/GoldKings_July4-1.jpg"
  },
  {
    title: "Up-Off Gymnastics, Dance, and Spanish",
    link: "https://koto.org/event/up-off-gymnastics-dance-and-spanish/2026-12-18/",
    description: "We are a MOBILE family business offering non-competitive Gymnastics, Preschool Spanish, & Dance classes to the San Miguel County area. Tia Uphoff was a competitive gymnast and an instructor for 20+ years, helping children develop balance, flexibility, strength and proper tumbling techniques while using positive reinforcement and encouragement for success. Infant to Age 5 — Padres & Pequenos Class – $10.00 per class This class invites adults & kids to participate in Educational songs, in English & Spanish, with intro to gymnastics. Sign up at any time and get started weekly. Fridays — 11:15-11:40 am @ Lone Cone Library Norwood K to 3rd Grade week Session 8 Week Winter Session $150 for the 8 sessions. Thursdays – 430-530 pm @ Lone Cone Library Norwood For more information and to register: Contact Tia @ liv2danz247@gmail.com or find us on Facebook!",
    pubDate: "2026-12-18T10:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Lone Cone Library Norwood",
    imageUrl: "https://koto.org/wp-content/uploads/2025/06/Messenger_creation_3FA37E27-C0AC-4E9D-ABF5-592710E68D81.jpeg"
  },
  {
    title: "Coffee, Croissants & Cribbage",
    link: "https://koto.org/event/coffee-croissants-cribbage-2/",
    description: "Coffee, croissants and cribbage is back! Come by the library Magazine Room 10-11:30am for friendly competition, free coffee and pastries, and community connection. May the nibs be with you.",
    pubDate: "2026-12-18T10:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Wilkinson Public Library, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/12/dec-6.png"
  },
  {
    title: "Live Music in the Après Lounge at Mountain Lodge Telluride",
    link: "https://koto.org/event/live-music-in-the-apres-lounge-at-mountain-lodge-telluride/2026-12-18/",
    description: "Local live music in the Après Lounge at Mountain Lodge Telluride in Mountain Village, 4 to 7 PM on most Thursdays, Fridays and Saturdays all winter.",
    pubDate: "2026-12-18T16:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Mountain Lodge Telluride, Mountain Village",
    imageUrl: ""
  },
  {
    title: "The Land Can't Wait: An Evening with Bears Ears Partnership",
    link: "https://koto.org/event/the-land-cant-wait-an-evening-with-bears-ears-partnership/",
    description: "Join Patagonia Telluride, Bears Ears Partnership, and Visit With Respect for an evening of appreciation for Bears Ears National Monument. Together, we'll take a closer look at what makes this landscape so special, the importance of protecting its cultural and natural resources, and how we can all play a role in its future. Come chat, appreciate and learn why the land can't wait.",
    pubDate: "2026-12-18T16:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Patagonia Telluride, Telluride Retail",
    imageUrl: "https://koto.org/wp-content/uploads/2026/12/Bears-Ears-Flyer.png"
  },
  {
    title: "Elf – The Musical",
    link: "https://koto.org/event/elf-the-musical/2026-12-18/",
    description: "LIVE @ THE SHERIDAN OPERA HOUSE! Based on the beloved holiday film, this hilarious fish-out-of-water comedy follows Buddy the Elf in his quest to find his true identity. Buddy, a young orphan, mistakenly crawls into Santa's bag of gifts and is transported to the North Pole. The would-be elf is raised, unaware that he is actually a human until his enormous size and poor toy-making abilities cause him to face the truth. With Santa's permission, Buddy embarks on a journey to New York City to find his birth father and discover his true identity. Faced with the harsh realities that his father is on the naughty list and his half-brother doesn't even believe in Santa, Buddy is determined to win over his new family and help New York remember the true meaning of Christmas. This modern-day holiday classic is sure to make everyone embrace their inner elf. …",
    pubDate: "2026-12-18T18:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Sheridan Opera House, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/11/ELF_INSTAGRAM.jpg"
  },
  {
    title: "The Shrink and The Shaman",
    link: "https://koto.org/event/the-shrink-and-the-shaman/",
    description: "Join psychologist Larry Welkowitz and Telluride based Shamanic Practitioner Sam Moore for unique insights and conversation about living our best life. Coming to the White Room in Norwood December 18th at 7pm. Free to the public. The White Room is on the Main Street Grand Ave. above Crossbow Leather in Norwood. Expect special guests and engaging discussion. Please come to Norwood! Want more info? Contact Larry at LarryWelkowitz1@gmail.com or Annika at Akristiansen36@gmail.com",
    pubDate: "2026-12-18T19:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "White Room, Norwood",
    imageUrl: "https://koto.org/wp-content/uploads/2026/11/ShrinkShamanFlyerRevisedF.jpg"
  },
  {
    title: "Mind Blown Telluride",
    link: "https://koto.org/event/mind-blown-telluride/2026-12-18/",
    description: "Mind Blown Telluride is the Number 1 show in Telluride, Colorado. It is a \"Must See!\" One of the hottest tickets in town, selling out frequently. This show has VERY LIMITED tickets available, so everyone will experience the astonishing magic of Ty Gallenbeck up close. You will laugh, question reality, and be part of creating an experience you will not soon forget. This show is recommended for ages 12 and up.",
    pubDate: "2026-12-18T19:30:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Mountain Lodge Telluride, Mountain Village",
    imageUrl: "https://koto.org/wp-content/uploads/2026/10/Visit-Telluride-Graphic.jpg"
  },
  {
    title: "People's March",
    link: "https://koto.org/event/peoples-march/",
    description: "The next People's March is Saturday, December 19th. Meet at the San Miguel County Courthouse at noon. Speakers will be Sarah Holbrooke and Robert Biener.",
    pubDate: "2026-12-19T12:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "San Miguel County Courthouse, TELLURIDE",
    imageUrl: "https://koto.org/wp-content/uploads/2026/12/image0-8.jpeg"
  },
  {
    title: "Live Music in the Après Lounge at Mountain Lodge Telluride",
    link: "https://koto.org/event/live-music-in-the-apres-lounge-at-mountain-lodge-telluride/2026-12-19/",
    description: "Local live music in the Après Lounge at Mountain Lodge Telluride in Mountain Village, 4 to 7 PM on most Thursdays, Fridays and Saturdays all winter.",
    pubDate: "2026-12-19T16:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Mountain Lodge Telluride, Mountain Village",
    imageUrl: ""
  },
  {
    title: "Elf – The Musical",
    link: "https://koto.org/event/elf-the-musical/2026-12-19/",
    description: "LIVE @ THE SHERIDAN OPERA HOUSE! Based on the beloved holiday film, this hilarious fish-out-of-water comedy follows Buddy the Elf in his quest to find his true identity. Buddy, a young orphan, mistakenly crawls into Santa's bag of gifts and is transported to the North Pole. The would-be elf is raised, unaware that he is actually a human until his enormous size and poor toy-making abilities cause him to face the truth. With Santa's permission, Buddy embarks on a journey to New York City to find his birth father and discover his true identity. Faced with the harsh realities that his father is on the naughty list and his half-brother doesn't even believe in Santa, Buddy is determined to win over his new family and help New York remember the true meaning of Christmas. This modern-day holiday classic is sure to make everyone embrace their inner elf. …",
    pubDate: "2026-12-19T18:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Sheridan Opera House, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/11/ELF_INSTAGRAM.jpg"
  },
  {
    title: "Craig Childs’ Dark Night 2026: ON FIRE, A Night of Storytelling, Visual Media and Poetry",
    link: "https://koto.org/event/craig-childs-dark-night-2026-on-fire-a-night-of-storytelling-visual-media-and-poetry/",
    description: "Doors at 6:30 PM || Event Starts at 7 PM || Seated Event Reserved Section — $29 advance Reserved seats may be selected from the seating chart and will be assigned to you after purchase. Your name will be placed on the chair(s) you purchase. General Admission — $22 advance GA seating is located behind the reserved section and is not assigned. Author and storyteller Craig Childs brings his 2026 Dark Night show, ON FIRE, to The Sherbino this December. CRAIG CHILDS has published more than a dozen critically acclaimed books, including Tracing Time: Seasons of Rock Art on the Colorado Plateau, The Secret Knowledge of Water, Atlas of a Lost World, and The Wild Dark: Finding the Night Sky in the Age of Light (Torrey House Press, May 2025). He was awarded the 2026 John Burroughs Medal for distinguished nature writing. …",
    pubDate: "2026-12-19T18:30:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "The Sherbino, Ridgway",
    imageUrl: "https://koto.org/wp-content/uploads/2026/11/Craig-childs-Dec-19.png"
  },
  {
    title: "Mind Blown Telluride",
    link: "https://koto.org/event/mind-blown-telluride/2026-12-19/",
    description: "Mind Blown Telluride is the Number 1 show in Telluride, Colorado. It is a \"Must See!\" One of the hottest tickets in town, selling out frequently. This show has VERY LIMITED tickets available, so everyone will experience the astonishing magic of Ty Gallenbeck up close. You will laugh, question reality, and be part of creating an experience you will not soon forget. This show is recommended for ages 12 and up.",
    pubDate: "2026-12-19T19:30:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Mountain Lodge Telluride, Mountain Village",
    imageUrl: "https://koto.org/wp-content/uploads/2026/10/Visit-Telluride-Graphic.jpg"
  },
  {
    title: "Coffee Cupping w/Luke The Pour Over Peddler",
    link: "https://koto.org/event/coffee-cupping-w-luke-the-pour-over-peddler/",
    description: "Master the minimalist brew. Learn the technique and timing behind the perfect pour-over from Telluride’s own Pour Over Peddler. Experiment with grind size, water temperature, and ratios to achieve a balanced, flavorful cup. Discover why the Pour Over is so special. Corvus Coffee roasters in Denver; Washed Guatemala Washed Ethiopia Anaerobic Washed Sumatra Anaerobic Honey Process Sumatra Natural Costa Rica Natural Ethiopia",
    pubDate: "2026-12-20T10:30:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Wilkinson Public Library, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/12/pour-over.png"
  },
  {
    title: "Tea and Tarot",
    link: "https://koto.org/event/tea-and-tarot/2026-12-20/",
    description: "Tea and Tarot Sessions with Jade Rose and others from Sanctuary Collective in the Telluride Room. Seating is limited; please sign up at telluridelibrary.org in advance.",
    pubDate: "2026-12-20T14:30:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Wilkinson Public Library, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2025/04/tea-1.jpg"
  },
  {
    title: "Sunday Live Music in the Lounge at Mountain Lodge Telluride",
    link: "https://koto.org/event/sunday-live-music-in-the-lounge-at-mountain-lodge-telluride/2026-12-20/",
    description: "Live music in the lounge at Mountain Lodge Telluride in Mountain Village, Sundays from 6 to 9 PM all winter.",
    pubDate: "2026-12-20T18:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Mountain Lodge Telluride, Mountain Village",
    imageUrl: ""
  },
  {
    title: "Elf – The Musical",
    link: "https://koto.org/event/elf-the-musical/2026-12-20/",
    description: "LIVE @ THE SHERIDAN OPERA HOUSE! Based on the beloved holiday film, this hilarious fish-out-of-water comedy follows Buddy the Elf in his quest to find his true identity. Buddy, a young orphan, mistakenly crawls into Santa's bag of gifts and is transported to the North Pole. The would-be elf is raised, unaware that he is actually a human until his enormous size and poor toy-making abilities cause him to face the truth. With Santa's permission, Buddy embarks on a journey to New York City to find his birth father and discover his true identity. Faced with the harsh realities that his father is on the naughty list and his half-brother doesn't even believe in Santa, Buddy is determined to win over his new family and help New York remember the true meaning of Christmas. This modern-day holiday classic is sure to make everyone embrace their inner elf. …",
    pubDate: "2026-12-20T18:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Sheridan Opera House, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/11/ELF_INSTAGRAM.jpg"
  },
  {
    title: "Drop in Ping Pong at WPL",
    link: "https://koto.org/event/drop-in-ping-pong-at-wpl/2026-12-22/",
    description: "Drop by the library for casual table tennis matches. Our ping pong table will be set up and ready for players of all ages and skill levels. Whether you're a first-timer or a seasoned player, come enjoy this classic game with family and friends. No registration needed – just drop in! First come, first served (pun intended!) Pase por la biblioteca para partidos casuales de tenis de mesa. Nuestra mesa de ping pong estará instalada y lista para jugadores de todas las edades y niveles de habilidad. Ya sea que juegue por primera vez o sea un jugador experimentado, venga a disfrutar de este juego clásico con familia y amigos. No necesita registrarse – ¡simplemente venga!",
    pubDate: "2026-12-22T10:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Wilkinson Public Library, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/12/dec-7.png"
  },
  {
    title: "Brain Health Fitness and Connection",
    link: "https://koto.org/event/brain-health-fitness-and-connection/2026-12-22/",
    description: "Move your body. Ignite your brain. Connect. Have fun! Ageless Grace® is a playful brain and body fitness program based on the science of neuroplasticity: the brain’s ability to change and grow at any age. Using 21 simple and fun exercises, performed seated in a chair, participants activate all five brain functions through lively, everyday movements. Perfect for all ages and abilities, Ageless Grace helps improve: Joint mobility & flexibility Balance & coordination Memory, focus & cognitive agility You’ll learn to respond, react, and recover with ease, while having a great time! We will also enjoy some refreshments and connecting after the class. Registration is recommended, walk-ins are accepted if there is space",
    pubDate: "2026-12-22T10:30:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Wilkinson Public Library, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/12/brain.png"
  },
  {
    title: "Dance Fit Fusion w/Marlen",
    link: "https://koto.org/event/dance-fit-fusion-w-marlen/",
    description: "Join Marlen for a high-energy dance fitness class fused with barre, pilates and stretching that mixes low-intensity and high-intensity moves for an interval-style, calorie-burning workout that will tone your body and boost your endurance without even realizing how hard you are working. It is exercise in disguise! No dance experience is required—just bring your energy, a water bottle, and a smile. This class is free and open to the public, but donations for the instructor are always welcome. Únete a Marlen para una clase de fitness de baile llena de energía combinada con barre, pilates y estiramientos que combina movimientos de baja y alta intensidad para un entrenamiento de intervalos que quema calorías, tonificando tu cuerpo y aumentando tu resistencia sin darte cuenta de lo duro que estás trabajando. ¡Es ejercicio disfrazado! No se requiere experiencia en baile—solo lleva tu energía, una botella de agua y una sonrisa. …",
    pubDate: "2026-12-22T17:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Wilkinson Public Library, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/12/DANCE-FIT-2.png"
  },
  {
    title: "Elf – The Musical",
    link: "https://koto.org/event/elf-the-musical/2026-12-22/",
    description: "LIVE @ THE SHERIDAN OPERA HOUSE! Based on the beloved holiday film, this hilarious fish-out-of-water comedy follows Buddy the Elf in his quest to find his true identity. Buddy, a young orphan, mistakenly crawls into Santa's bag of gifts and is transported to the North Pole. The would-be elf is raised, unaware that he is actually a human until his enormous size and poor toy-making abilities cause him to face the truth. With Santa's permission, Buddy embarks on a journey to New York City to find his birth father and discover his true identity. Faced with the harsh realities that his father is on the naughty list and his half-brother doesn't even believe in Santa, Buddy is determined to win over his new family and help New York remember the true meaning of Christmas. This modern-day holiday classic is sure to make everyone embrace their inner elf. …",
    pubDate: "2026-12-22T18:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Sheridan Opera House, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/11/ELF_INSTAGRAM.jpg"
  },
  {
    title: "Adult Craft Night At Communion Wine Bar: Wooden Ornaments",
    link: "https://koto.org/event/adult-craft-night-at-communion-wine-bar-wooden-ornaments/",
    description: "Join the library and our very own crafter queen, Melissa Sumpter, for a festive Adult Craft Night at Communion Wine Bar in Mountain Village. We'll be making beautiful wooden decoupage ornaments as part of Mountain Village's Very Merry Market. All supplies will be provided, and no experience is necessary. Come get creative and enjoy a little holiday cheer! This event is free and for adults only.",
    pubDate: "2026-12-22T18:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Wilkinson Public Library, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/12/wooden.png"
  },
  {
    title: "Drop in Ping Pong at WPL",
    link: "https://koto.org/event/drop-in-ping-pong-at-wpl/2026-12-23/",
    description: "Drop by the library for casual table tennis matches. Our ping pong table will be set up and ready for players of all ages and skill levels. Whether you're a first-timer or a seasoned player, come enjoy this classic game with family and friends. No registration needed – just drop in! First come, first served (pun intended!) Pase por la biblioteca para partidos casuales de tenis de mesa. Nuestra mesa de ping pong estará instalada y lista para jugadores de todas las edades y niveles de habilidad. Ya sea que juegue por primera vez o sea un jugador experimentado, venga a disfrutar de este juego clásico con familia y amigos. No necesita registrarse – ¡simplemente venga!",
    pubDate: "2026-12-23T10:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Wilkinson Public Library, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/12/dec-7.png"
  },
  {
    title: "Elf – The Musical",
    link: "https://koto.org/event/elf-the-musical/2026-12-23/",
    description: "LIVE @ THE SHERIDAN OPERA HOUSE! Based on the beloved holiday film, this hilarious fish-out-of-water comedy follows Buddy the Elf in his quest to find his true identity. Buddy, a young orphan, mistakenly crawls into Santa's bag of gifts and is transported to the North Pole. The would-be elf is raised, unaware that he is actually a human until his enormous size and poor toy-making abilities cause him to face the truth. With Santa's permission, Buddy embarks on a journey to New York City to find his birth father and discover his true identity. Faced with the harsh realities that his father is on the naughty list and his half-brother doesn't even believe in Santa, Buddy is determined to win over his new family and help New York remember the true meaning of Christmas. This modern-day holiday classic is sure to make everyone embrace their inner elf. …",
    pubDate: "2026-12-23T18:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Sheridan Opera House, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/11/ELF_INSTAGRAM.jpg"
  },
  {
    title: "Elf – The Musical",
    link: "https://koto.org/event/elf-the-musical/2026-12-24/",
    description: "LIVE @ THE SHERIDAN OPERA HOUSE! Based on the beloved holiday film, this hilarious fish-out-of-water comedy follows Buddy the Elf in his quest to find his true identity. Buddy, a young orphan, mistakenly crawls into Santa's bag of gifts and is transported to the North Pole. The would-be elf is raised, unaware that he is actually a human until his enormous size and poor toy-making abilities cause him to face the truth. With Santa's permission, Buddy embarks on a journey to New York City to find his birth father and discover his true identity. Faced with the harsh realities that his father is on the naughty list and his half-brother doesn't even believe in Santa, Buddy is determined to win over his new family and help New York remember the true meaning of Christmas. This modern-day holiday classic is sure to make everyone embrace their inner elf. …",
    pubDate: "2026-12-24T14:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Sheridan Opera House, Telluride",
    imageUrl: "https://koto.org/wp-content/uploads/2026/11/ELF_INSTAGRAM.jpg"
  },
  {
    title: "Live Music in the Après Lounge at Mountain Lodge Telluride",
    link: "https://koto.org/event/live-music-in-the-apres-lounge-at-mountain-lodge-telluride/2026-12-24/",
    description: "Local live music in the Après Lounge at Mountain Lodge Telluride in Mountain Village, 4 to 7 PM on most Thursdays, Fridays and Saturdays all winter.",
    pubDate: "2026-12-24T16:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Mountain Lodge Telluride, Mountain Village",
    imageUrl: ""
  },
  {
    title: "Up-Off Gymnastics, Dance, and Spanish",
    link: "https://koto.org/event/up-off-gymnastics-dance-and-spanish/2026-12-25/",
    description: "We are a MOBILE family business offering non-competitive Gymnastics, Preschool Spanish, & Dance classes to the San Miguel County area. Tia Uphoff was a competitive gymnast and an instructor for 20+ years, helping children develop balance, flexibility, strength and proper tumbling techniques while using positive reinforcement and encouragement for success. Infant to Age 5 — Padres & Pequenos Class – $10.00 per class This class invites adults & kids to participate in Educational songs, in English & Spanish, with intro to gymnastics. Sign up at any time and get started weekly. Fridays — 11:15-11:40 am @ Lone Cone Library Norwood K to 3rd Grade week Session 8 Week Winter Session $150 for the 8 sessions. Thursdays – 430-530 pm @ Lone Cone Library Norwood For more information and to register: Contact Tia @ liv2danz247@gmail.com or find us on Facebook!",
    pubDate: "2026-12-25T10:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Lone Cone Library Norwood",
    imageUrl: "https://koto.org/wp-content/uploads/2025/06/Messenger_creation_3FA37E27-C0AC-4E9D-ABF5-592710E68D81.jpeg"
  },
  {
    title: "Christmas Day Buffet at Alloy Kitchen",
    link: "https://koto.org/event/christmas-day-buffet-at-alloy-kitchen/",
    description: "Christmas Day buffet at Alloy Kitchen in Mountain Lodge Telluride, Mountain Village, Friday December 25, 3 to 7 PM. Reservations through OpenTable.",
    pubDate: "2026-12-25T15:00:00-07:00",
    source: "koto",
    sourceLabel: "KOTO",
    category: "Community Event",
    location: "Mountain Lodge Telluride, Mountain Village",
    imageUrl: ""
  }
];

const WILKINSON_EVENTS = [
  {
    title: "Yoga With/con Lauren",
    link: "https://telluridelibrary.libcal.com/event/17482793?hs=a",
    description: "10:00 AM – 11:00 AM · Move, breathe, and energize in this dynamic bilingual class, led by Lauren Norton, designed to uplift your body and mind! Blending the strength and flow of Pilates, the rhythm and energy of dance, and the grounding presence of yoga and breathwork, this session will leave you feeling strong, balanced, and revitalized. Open to all levels, this fun and fast-paced class welcomes everyone looking to build strength, flexibility, and mindfulness in a supportive community space. This class is free, but donations for the instructor are welcome. Mu&eacute;vase, respire y ll&eacute;nese de energ&iacute;a en esta din&aacute;mica clase biling&uuml;e, dirigido por Lauren Norton, dise&ntilde;ada para fortalecer su cuerpo y mente. Combinando la fuerza y fluidez del pilates, el ritmo y la energ&iacute;a de la danza, y la presencia equilibrante del yoga y la respiraci&oacute;n, esta sesi&oacute;n le dejar&aacute; sinti&eacute;ndose fuerte, en armon&iacute;a y revitalizado/a. …",
    pubDate: "2026-12-12T17:00:00.000Z",
    source: "wilkinson",
    sourceLabel: "Wilkinson Public Library",
    category: "Library Event",
    location: "Program Room",
    imageUrl: "https://d68g328n4ug0e.cloudfront.net/misc/6460/events/19928/2026_10_23_17_28_04.jpg"
  },
  {
    title: "Papá Noel",
    link: "https://telluridelibrary.libcal.com/event/18042780?hs=a",
    description: "1:00 PM – 4:00 PM · Cada a&ntilde;o celebramos las fiestas juntos. &Uacute;nete a nosotros para nuestro divertido evento familiar, Pap&aacute; Noel. Todos son bienvenidos a unirse. tendremos comida, una pi&ntilde;ata, santa har&aacute; un appearance y regalos para dar. Every year we celebrate the holidays together.  Join us for our fun family event, Papa Noel.  Everyone is welcome to join.  we will have food, a pi&ntilde;ata, santa will make an appearance and gifts to give.",
    pubDate: "2026-12-12T20:00:00.000Z",
    source: "wilkinson",
    sourceLabel: "Wilkinson Public Library",
    category: "Library Event",
    location: "Telluride Elementary School",
    imageUrl: "https://d68g328n4ug0e.cloudfront.net/misc/6460/events/19928/2026_11_18_17_37_10.jpeg"
  },
  {
    title: "Art for Grief with Daniel Kanow",
    link: "https://telluridelibrary.libcal.com/event/17777855?hs=a",
    description: "1:30 PM – 4:30 PM · This workshop offers a supportive space to explore grief and life transitions through art-making. This session invites participants to engage in guided, low-pressure creative painting designed to support reflection, grounding, and self-expression. No art experience is needed. Participants are free to observe, modify, or step away as needed. Sharing is optional, and personal stories are never required. The focus is on the healing process of creative expression and the potential creation of meaningful heartfelt artworks. This program is not therapy, but it is facilitated with care, respect, and an understanding that grief and trauma affect everyone differently. All materials are provided, and the afternoon is structured to prioritize emotional safety, choice, and mutual respect. Space is limited to 10 participants. This class is free, and all materials will be provided. …",
    pubDate: "2026-12-12T20:30:00.000Z",
    source: "wilkinson",
    sourceLabel: "Wilkinson Public Library",
    category: "Library Event",
    location: "Program Room",
    imageUrl: "https://d68g328n4ug0e.cloudfront.net/misc/6460/events/19928/2026_11_18_14_12_44.jpg"
  }
];

// Bot-managed by scripts/content-refresh.js Task 7 (syncHumaneSocietyAnimals).
// Currently empty: every animal the THS Shelterluv feed lists right now is
// either pending adoption ("ADOPTION PENDING! …") or pre-weaning/photoless,
// none of which are advertised as adoptable. The sync filters those out, so
// this repopulates automatically when THS posts genuinely-available pets.
const HUMANE_SOCIETY_ANIMALS = [
  {
    id: "TEL-A-215",
    name: "Twinkles",
    species: "Dog",
    breed: "Pyrenees, Great",
    ageGroup: "Young Puppy",
    sex: "Female",
    photo: "https://new-s3.shelterluv.com/profile-pictures/59b3ad7dc29f64d8c5ee7d51c4828035/ba2ad7f65dcb529c34877782b8e8eeae.jpg",
    profileUrl: "https://www.shelterluv.com/embed/animal/215165866",
    summary: "Young Puppy • Pyrenees, Great • Female",
    firstSeen: "2026-12-05",
    revealDate: "2026-12-05",
    lastSeen: "2026-12-12"
  },
  {
    id: "TEL-A-216",
    name: "Sparkles",
    species: "Dog",
    breed: "Bernese Mountain Dog / Poodle, Standard",
    ageGroup: "Puppy",
    sex: "Female",
    photo: "https://new-s3.shelterluv.com/profile-pictures/16c95419c123ddd49868c193943844d9/0263eeb95f8192222e44d694cf5dc9cb.JPG",
    profileUrl: "https://www.shelterluv.com/embed/animal/215165875",
    summary: "Puppy • Bernese Mountain Dog / Poodle, Standard • Female",
    firstSeen: "2026-12-05",
    revealDate: "2026-12-07",
    lastSeen: "2026-12-12"
  },
  {
    id: "TEL-A-217",
    name: "Wednesday",
    species: "Cat",
    breed: "Bengal",
    ageGroup: "Senior",
    sex: "Female",
    photo: "https://new-s3.shelterluv.com/profile-pictures/907a2a58b0dda3678980380a5859cadc/335c9298fad97d493e3dbc72b7d92a65.JPG",
    profileUrl: "https://www.shelterluv.com/embed/animal/215165884",
    summary: "Senior • Bengal • Female",
    firstSeen: "2026-12-05",
    revealDate: "2026-12-05",
    lastSeen: "2026-12-12"
  }
];

/* The Alibi events — refreshed by syncAlibiEvents() every 6 hours.
 * Source: Event Calendar App (api.eventcalendarapp.com, calendar 14036).
 * Same schema as WILKINSON_EVENTS / SHERIDAN_EVENTS.
 * Link uses #eca-event=<friendlyUrl> fragment so users land on the
 * Alibi's own /calendar page with the event modal pre-opened.
 * Seeded 2026-05-29 with 3 events so the Events tab shows content
 * on Day 1; bot overwrites on first run. */
const ALIBI_EVENTS = [
  {
    title: "Easy Jim Residency Night 2",
    link: "https://www.alibitelluride.com/calendar#eca-event=easy-jim-residency-1",
    description: "“Settle back, easy Jim…” The iconic lyric from Robert Hunter’s Althea captured t...",
    pubDate: "2026-12-12",
    time: "9:00 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/5a0e2028-07e8-4974-b039-d62e8ab44ab4/"
  },
  {
    title: "Wild Love Tigress",
    link: "https://www.alibitelluride.com/calendar#eca-event=wild-love-tigress",
    description: "An explosive funk band complete with horns, backing singers and the full spectru...",
    pubDate: "2026-12-17",
    time: "9:00 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/abac4fc9-1234-481d-af73-ae5227ee3cfb/-/crop/660x330/0,96/-/preview/"
  },
  {
    title: "Joint Point",
    link: "https://www.alibitelluride.com/calendar#eca-event=joint-point",
    description: "Joint Point is an original jam band from Colorado. They blend adventurous rock, ...",
    pubDate: "2026-12-19",
    time: "9:00 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/5caa6e55-bef5-4af0-b673-ba480ad8ced1/-/crop/2048x820/0,163/-/preview/"
  },
  {
    title: "Mascolo - NYE DJ Set",
    link: "https://www.alibitelluride.com/calendar#eca-event=mascolo-nye-dj-set",
    description: "Mascolo is a French-American vocalist, multi-instrumentalist, and producer. His ...",
    pubDate: "2026-12-31",
    time: "8:30 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/c5b3912c-a04e-4a42-b283-66695bb266a4/-/crop/2922x1168/0,1910/-/preview/"
  },
  {
    title: "Pink Fuzz w/ Megaface",
    link: "https://www.alibitelluride.com/calendar#eca-event=pink-fuzz-w-megaface",
    description: "Pink Fuzz is a brother/sister led three-piece out of Denver made up of singer/gu...",
    pubDate: "2027-01-14",
    time: "9:00 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/1d104e47-b207-464f-9410-f7c1ef52bc1a/-/crop/1544x618/0,1381/-/preview/"
  },
  {
    title: "Easy Jim Residency Night 1",
    link: "https://www.alibitelluride.com/calendar#eca-event=easy-jim-residency-2",
    description: "“Settle back, easy Jim…” The iconic lyric from Robert Hunter’s Althea captured t...",
    pubDate: "2027-01-16",
    time: "9:00 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/5a0e2028-07e8-4974-b039-d62e8ab44ab4/"
  },
  {
    title: "Easy Jim Residency Night 2",
    link: "https://www.alibitelluride.com/calendar#eca-event=easy-jim-residency-3",
    description: "“Settle back, easy Jim…” The iconic lyric from Robert Hunter’s Althea captured t...",
    pubDate: "2027-01-17",
    time: "9:00 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/5a0e2028-07e8-4974-b039-d62e8ab44ab4/"
  },
  {
    title: "Flannel Feedback",
    link: "https://www.alibitelluride.com/calendar#eca-event=flannel-feedback",
    description: "Flannel Feedback is a four-piece rock band whose music is heavily influenced by ...",
    pubDate: "2027-01-21",
    time: "9:00 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/95d4af27-e537-4056-9efe-d76e7f8ab8bc/-/crop/2290x1146/0,148/-/preview/"
  },
  {
    title: "JOSH TEED X 5AM TRIO Ft Starfox",
    link: "https://www.alibitelluride.com/calendar#eca-event=josh-teed-x-5am-trio-ft-starfox",
    description: "Pulling threads from dance music, funk, hip-hop, jazz, and beyond, 5AM Trio blur...",
    pubDate: "2027-01-22",
    time: "9:00 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/cf4d0f51-0134-4776-81d8-e9bcf32d80e5/"
  },
  {
    title: "Atlas Radio",
    link: "https://www.alibitelluride.com/calendar#eca-event=atlas-radio",
    description: "Led by guitarist Blake Beitzel, Atlas Radio is a funk-forward jam band based in ...",
    pubDate: "2027-01-24",
    time: "8:00 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/c259bebf-9fe4-48c3-b51c-8402400f2fea/-/crop/3550x1774/83,0/-/preview/"
  },
  {
    title: "Jammy Buffet - Night 1",
    link: "https://www.alibitelluride.com/calendar#eca-event=jammy-buffet-night-1",
    description: "Jimmy Buffett often spoke of “traveling the songlines,” a phrase borrowed from t...",
    pubDate: "2027-01-30",
    time: "9:00 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/151c0230-7e9c-4319-a795-4546b599a78a/-/crop/4000x2002/0,319/-/preview/"
  },
  {
    title: "Jammy Buffet - Night 2",
    link: "https://www.alibitelluride.com/calendar#eca-event=jammy-buffet-night-2",
    description: "Jimmy Buffett often spoke of “traveling the songlines,” a phrase borrowed from t...",
    pubDate: "2027-01-31",
    time: "9:00 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/151c0230-7e9c-4319-a795-4546b599a78a/-/crop/4000x2002/0,319/-/preview/"
  },
  {
    title: "Brainstory",
    link: "https://www.alibitelluride.com/calendar#eca-event=brainstory",
    description: "Based in L.A. but hailing from the Inland Empire's own Rialto, CA, two-thirds of...",
    pubDate: "2027-02-02",
    time: "9:00 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/d54f42ea-754a-46f7-8516-2b7656610144/-/crop/1012x506/0,139/-/preview/"
  },
  {
    title: "Private Event",
    link: "https://www.alibitelluride.com/calendar#eca-event=private-event-1",
    description: "Please contact hello@alibitelluride.com with all event inquiries!",
    pubDate: "2027-02-03",
    time: "5:00 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/85f937b5-0ba2-4537-bb21-855c0fc1b2b6/"
  },
  {
    title: "Trestles",
    link: "https://www.alibitelluride.com/calendar#eca-event=trestles-1",
    description: "Trestles is a surf/psych outfit from Santa Cruz, California. Formed in 2021, the...",
    pubDate: "2027-02-05",
    time: "9:00 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/aaba049c-36e6-45c7-90a4-3c31a2693666/-/crop/2624x1311/0,1191/-/preview/"
  },
  {
    title: "Hunter Archer & the Quiver",
    link: "https://www.alibitelluride.com/calendar#eca-event=hunter-archer-and-the-quiver",
    description: "Acoustically electric & eclectic - this musical bunch of giants captures the sto...",
    pubDate: "2027-02-07",
    time: "9:00 PM",
    source: "alibi",
    sourceLabel: "The Alibi",
    category: "Live Music",
    location: "The Alibi • Telluride, CO",
    imageUrl: "https://1v09t9hszk.ucarecd.net/3f3193e5-52d6-4bd5-9cef-2ea5822747c1/-/crop/3407x1705/0,1785/-/preview/"
  }
];

/* Sheridan Opera House events — refreshed by syncSheridanEvents() every 6 hours.
 * Schema mirrors WILKINSON_EVENTS: { title, link, description, pubDate,
 * endDate?, source, sourceLabel, category, location, imageUrl }.
 * pubDate is the start date (ISO YYYY-MM-DD). endDate is present only on
 * multi-day shows. events.html renders multi-day events as ONE card on
 * the start date with "Jun 1 — Jun 5" subtitle.
 *
 * Seeded 2026-05-29 with the 3 events that were live on Sheridan's
 * /events/ page at the time of wiring (so the Events tab shows
 * something on Day 1 instead of waiting for the next 6-hour refresh).
 * Bot overwrites this on first run. */
const SHERIDAN_EVENTS = [

];

// Telluride Venture Network — entrepreneurial-ecosystem bootcamps from
// tellurideventurenetwork.com/tvn-events/ (hand-curated; bots don't touch).
// Multi-day programs: pubDate is the start date; run dates noted in the
// description. events.html's 60-day window hides past/concluded cohorts
// (e.g. the Feb–Mar 2026 Strategy & Growth Bootcamp).
const TELLURIDE_VENTURE_EVENTS = [];

// West End / regional venue event feeds (Tribe Events API), bot-managed by
// content-refresh.js Tasks 11-13 + Sherbino. Declared empty here so the bot's
// splice has a target; they populate on the next content-refresh run and are
// consumed by events.html + the weekly email.
const NUCLA_NATURITA_EVENTS = [];
const CLUB_RED_SHOWS = [];
const FRESH_FOOD_HUB_EVENTS = [];
const SHERBINO_EVENTS = [
  {
    title: "Colorado Gives Day 2026",
    href: "https://sherbino.org/event/colorado-gives-day-2026-sherbino/",
    date: "2026-12-08 00:00:00",
    endDate: "2026-12-08 23:30:00",
    location: "Ridgway, CO",
    copy: "Support The Sherbino this Colorado Gives Day! Early giving is open now, and Colorado Gives Day is December 8, 2026. Help sustain live music, film, arts, cultural programming, and community gatherings in Ridgway. @ The Sherbino Joins Colorado Gives Day to Keep Arts, Culture, and Community Thriving in Ridgway Early giving is underway for the December 8 statewide celebration of generosity, supporting year-round cultural programming and the spaces that bring people together. The Sherbino (Ridgway Chautauqua) is joining thousands of Colorado nonprofits for Colorado Gives Day on Tuesday, December 8, 2026. The statewide giving movement encourages Coloradans to support the organizations that strengthen their communities. While Colorado Gives Day officially takes place December 8, early giving is open now, allowing supporters to make donations throughout November and early December. …",
    imageUrl: "https://sherbino.org/wp-content/uploads/2026/11/Support-The-Sherbino_-Colorado-Gives-Day-1.png"
  },
  {
    title: "Monthly Welcome Home Alliance Veteran's Coffee at the Sherbino",
    href: "https://sherbino.org/event/monthly-welcome-home-alliance-veterans-coffee-at-the-sherbino/2026-12-08/",
    date: "2026-12-08 10:00:00",
    endDate: "2026-12-08 12:00:00",
    location: "Ridgway, CO",
    copy: "The Welcome Home Alliance hosts its monthly veterans' coffee gathering at the Sherbino in Ridgway, offering a relaxed space for veterans to connect with one another and with community support. It's a recurring informal meetup centered on camaraderie and peer connection for those who have served.",
    imageUrl: "https://sherbino.org/wp-content/uploads/2023/01/Vet-Coffee.png",
    description: "The Welcome Home Alliance hosts its monthly veterans' coffee gathering at the Sherbino in Ridgway, offering a relaxed space for veterans to connect with one another and with community support. It's a recurring informal meetup centered on camaraderie and peer connection for those who have served."
  },
  {
    title: "Matchstick Productions ~ The Way Out ~ Presented by The Sherbino",
    href: "https://sherbino.org/event/matchstick-productions-the-way-out-presented-by-the-sherbino/",
    date: "2026-12-09 18:30:00",
    endDate: "2026-12-09 20:00:00",
    location: "The Sherbino, Ridgway",
    copy: "Matchstick Productions' 34th annual ski film, *The Way Out*, screens at The Sherbino in Ridgway, celebrating the culture and lifestyle of skiing. Doors open at 6:00pm with the film beginning at 6:30pm, with discounted admission available for students and seniors.",
    imageUrl: "https://sherbino.org/wp-content/uploads/2026/10/The-Way-out-Matchstick-banner-1.png",
    description: "Matchstick Productions' 34th annual ski film, *The Way Out*, screens at The Sherbino in Ridgway, celebrating the culture and lifestyle of skiing. Doors open at 6:00pm with the film beginning at 6:30pm, with discounted admission available for students and seniors."
  },
  {
    title: "The Sherbino Presents: Before Words There Were Birds: An Old Caw Medicine Show with Poetry, Storytelling, Music & More",
    href: "https://sherbino.org/event/before-words-there-were-birds-december-12/",
    date: "2026-12-12 18:00:00",
    endDate: "2026-12-12 19:30:00",
    location: "The Sherbino, Ridgway",
    copy: "A multi-disciplinary live performance at The Sherbino in Ridgway, \"Before Words There Were Birds: An Old Caw Medicine Show\" brings together poetry, storytelling, music, and more in a seated evening show. The event features an ensemble of performers and poets in what promises to be an eclectic, genre-blending night of spoken and musical art.",
    imageUrl: "https://sherbino.org/wp-content/uploads/2026/10/words-birds.png",
    description: "A multi-disciplinary live performance at The Sherbino in Ridgway, \"Before Words There Were Birds: An Old Caw Medicine Show\" brings together poetry, storytelling, music, and more in a seated evening show. The event features an ensemble of performers and poets in what promises to be an eclectic, genre-blending night of spoken and musical art."
  },
  {
    title: "Mountainfilm on Tour – Ridgway",
    href: "https://sherbino.org/event/mountainfilm-on-tour-ridgway-2026/",
    date: "2026-12-15 18:30:00",
    endDate: "2026-12-15 20:30:00",
    location: "The Sherbino, Ridgway",
    copy: "Mountainfilm on Tour brings a curated selection of short films from the acclaimed Telluride-based Mountainfilm festival to The Sherbino in Ridgway. The touring program typically features documentary and adventure films celebrating outdoor culture, environmental issues, and human achievement.",
    imageUrl: "https://sherbino.org/wp-content/uploads/2026/10/sherb-and-wca-EVENT-BANNERS-1920-x-1080-2.png",
    description: "Mountainfilm on Tour brings a curated selection of short films from the acclaimed Telluride-based Mountainfilm festival to The Sherbino in Ridgway. The touring program typically features documentary and adventure films celebrating outdoor culture, environmental issues, and human achievement."
  },
  {
    title: "Gin & Gingerbread",
    href: "https://sherbino.org/event/gin-and-gingerbread-adult-holiday-workshop/",
    date: "2026-12-18 18:00:00",
    endDate: "2026-12-18 20:00:00",
    location: "The Sherbino, Ridgway",
    copy: "An adults-only holiday event at The Sherbino in Ridgway hosted by Weehawken Creative Arts, featuring gingerbread house decorating with a festive gin component. It's a creative, seasonal evening for grown-ups who want to get into the holiday spirit with frosting, candy, and cocktails.",
    imageUrl: "https://sherbino.org/wp-content/uploads/2026/10/Gin-Gingerbread-Holiday-Workshop-1.png",
    description: "An adults-only holiday event at The Sherbino in Ridgway hosted by Weehawken Creative Arts, featuring gingerbread house decorating with a festive gin component. It's a creative, seasonal evening for grown-ups who want to get into the holiday spirit with frosting, candy, and cocktails."
  },
  {
    title: "SOLD OUT – Craig Childs' Dark Night 2026: ON FIRE, A Night of Storytelling, Visual Media and Poetry, with Musician Emily Scott Robinson",
    href: "https://sherbino.org/event/craig-childs-dark-night-on-fire/",
    date: "2026-12-19 19:00:00",
    endDate: "2026-12-19 21:00:00",
    location: "The Sherbino, Ridgway",
    copy: "Craig Childs brings his 2026 Dark Night program, ON FIRE, to The Sherbino on Saturday, December 19. @ Doors at 6:30 PM || Event Starts at 7 PM || Seated Event || This Event is Sold Out Reserved Section — $29 advanceReserved seats may be selected from the seating chart and will be assigned to you after purchase. Your name will be placed on the chair(s) you purchase. General Admission — $22 advanceGA seating is located behind the reserved section and is not assigned. Author and storyteller Craig Childs brings his 2026 Dark Night show, ON FIRE, to The Sherbino this December. …",
    imageUrl: "https://sherbino.org/wp-content/uploads/2026/09/childs-dark-night-26.png"
  }
];

// Beacon — outreach to seasonal / young-adult workers (beacontelluride.com).
// Maintained by the `beacon-events-refresh` scheduled task, which re-reads
// https://www.beacontelluride.com/upcoming-events weekly and re-derives this
// array. The page lists events in PROSE (specific dates + recurring weekly),
// so the task uses AI extraction + computes upcoming occurrences. Paused/
// seasonal items (Ski Days, Adopt-a-Liftie) are intentionally omitted until
// they resume. Safe to hand-edit between runs.
const BEACON_EVENTS = [
  {
    title: "Weekly Young Adult Gathering",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Gather for food, conversation and bible study downstairs at The Well.",
    date: "2026-12-08",
    time: "6:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Well, 122 S Aspen",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Clothing Swap",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "A clothing swap event hosted at Billies Restaurant.",
    date: "2026-12-10",
    time: "7:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "Billies Restaurant",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Meal Prep/Cooking Classes",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Meal prep and cooking classes held at AH HAA School for the Arts. Times vary by date: Dec 11 5–8 pm, Jan 6 6–8 pm, Jan 24 5–8 pm, Feb 3 5–8 pm, Feb 16 5:30–8:30 pm.",
    date: "2026-12-11",
    time: "",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "AH HAA School for the Arts",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Ski and Board Days",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Once a week young adults gather over lunch to ski and board together.",
    date: "2026-12-11",
    time: "11:00 AM-1:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "Beacon, Telluride",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Coffeehouse Nights",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Good coffee, games, and local community. Held at The Coffee Cowboy (Dec 12) and The Well (Jan 15, Jan 29).",
    date: "2026-12-12",
    time: "7:00-9:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Coffee Cowboy / The Well",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Weekly Young Adult Gathering",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Gather for food, conversation and bible study downstairs at The Well.",
    date: "2026-12-15",
    time: "6:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Well, 122 S Aspen",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Bi-Weekly Friday Feast",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "A twice-a-month free home cooked dinner for lifties and all other seasonal workers, provided by The Alpine Chapel.",
    date: "2026-12-18",
    time: "5:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Well Coffee Shop",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Ski and Board Days",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Once a week young adults gather over lunch to ski and board together.",
    date: "2026-12-18",
    time: "11:00 AM-1:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "Beacon, Telluride",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Weekly Young Adult Gathering",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Gather for food, conversation and bible study downstairs at The Well.",
    date: "2026-12-22",
    time: "6:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Well, 122 S Aspen",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Moonlight Skin and Skis",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Uphill skin to the top of lift 10; no experience necessary. $10 equipment rentals available.",
    date: "2026-12-25",
    time: "",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "Lift 10, Telluride",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Ski and Board Days",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Once a week young adults gather over lunch to ski and board together.",
    date: "2026-12-25",
    time: "11:00 AM-1:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "Beacon, Telluride",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Weekly Young Adult Gathering",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Gather for food, conversation and bible study downstairs at The Well.",
    date: "2026-12-29",
    time: "6:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Well, 122 S Aspen",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Ski and Board Days",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Once a week young adults gather over lunch to ski and board together.",
    date: "2027-01-01",
    time: "11:00 AM-1:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "Beacon, Telluride",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Weekly Young Adult Gathering",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Gather for food, conversation and bible study downstairs at The Well.",
    date: "2027-01-05",
    time: "6:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Well, 122 S Aspen",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Meal Prep/Cooking Classes",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Meal prep and cooking classes held at AH HAA School for the Arts. Times vary by date: Dec 11 5–8 pm, Jan 6 6–8 pm, Jan 24 5–8 pm, Feb 3 5–8 pm, Feb 16 5:30–8:30 pm.",
    date: "2027-01-06",
    time: "",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "AH HAA School for the Arts",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Bi-Weekly Friday Feast",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "A twice-a-month free home cooked dinner for lifties and all other seasonal workers, provided by The Alpine Chapel.",
    date: "2027-01-08",
    time: "5:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Well Coffee Shop",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Ski and Board Days",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Once a week young adults gather over lunch to ski and board together.",
    date: "2027-01-08",
    time: "11:00 AM-1:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "Beacon, Telluride",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Weekly Young Adult Gathering",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Gather for food, conversation and bible study downstairs at The Well.",
    date: "2027-01-12",
    time: "6:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Well, 122 S Aspen",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Coffeehouse Nights",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Good coffee, games, and local community. Held at The Coffee Cowboy (Dec 12) and The Well (Jan 15, Jan 29).",
    date: "2027-01-15",
    time: "7:00-9:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Coffee Cowboy / The Well",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Ski and Board Days",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Once a week young adults gather over lunch to ski and board together.",
    date: "2027-01-15",
    time: "11:00 AM-1:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "Beacon, Telluride",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Moonlight Skin and Skis",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Uphill skin to the top of lift 10; no experience necessary. $10 equipment rentals available.",
    date: "2027-01-20",
    time: "",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "Lift 10, Telluride",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Bi-Weekly Friday Feast",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "A twice-a-month free home cooked dinner for lifties and all other seasonal workers, provided by The Alpine Chapel.",
    date: "2027-01-22",
    time: "5:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Well Coffee Shop",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Meal Prep/Cooking Classes",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Meal prep and cooking classes held at AH HAA School for the Arts. Times vary by date: Dec 11 5–8 pm, Jan 6 6–8 pm, Jan 24 5–8 pm, Feb 3 5–8 pm, Feb 16 5:30–8:30 pm.",
    date: "2027-01-24",
    time: "",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "AH HAA School for the Arts",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Coffeehouse Nights",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Good coffee, games, and local community. Held at The Coffee Cowboy (Dec 12) and The Well (Jan 15, Jan 29).",
    date: "2027-01-29",
    time: "7:00-9:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Coffee Cowboy / The Well",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Meal Prep/Cooking Classes",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Meal prep and cooking classes held at AH HAA School for the Arts. Times vary by date: Dec 11 5–8 pm, Jan 6 6–8 pm, Jan 24 5–8 pm, Feb 3 5–8 pm, Feb 16 5:30–8:30 pm.",
    date: "2027-02-03",
    time: "",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "AH HAA School for the Arts",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Bi-Weekly Friday Feast",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "A twice-a-month free home cooked dinner for lifties and all other seasonal workers, provided by The Alpine Chapel.",
    date: "2027-02-05",
    time: "5:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Well Coffee Shop",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Dodgeball Tournament",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "A dodgeball tournament open to the community.",
    date: "2027-02-07",
    time: "7:00-9:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "Beacon, Telluride",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Meal Prep/Cooking Classes",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Meal prep and cooking classes held at AH HAA School for the Arts. Times vary by date: Dec 11 5–8 pm, Jan 6 6–8 pm, Jan 24 5–8 pm, Feb 3 5–8 pm, Feb 16 5:30–8:30 pm.",
    date: "2027-02-16",
    time: "",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "AH HAA School for the Arts",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Moonlight Skin and Skis",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Uphill skin to the top of lift 10; no experience necessary. $10 equipment rentals available.",
    date: "2027-02-17",
    time: "",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "Lift 10, Telluride",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Bi-Weekly Friday Feast",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "A twice-a-month free home cooked dinner for lifties and all other seasonal workers, provided by The Alpine Chapel.",
    date: "2027-02-19",
    time: "5:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Well Coffee Shop",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Bi-Weekly Friday Feast",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "A twice-a-month free home cooked dinner for lifties and all other seasonal workers, provided by The Alpine Chapel.",
    date: "2027-03-05",
    time: "5:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Well Coffee Shop",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Bi-Weekly Friday Feast",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "A twice-a-month free home cooked dinner for lifties and all other seasonal workers, provided by The Alpine Chapel.",
    date: "2027-03-19",
    time: "5:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "The Well Coffee Shop",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Moonlight Skin and Skis",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "Uphill skin to the top of lift 10; no experience necessary. $10 equipment rentals available.",
    date: "2027-03-24",
    time: "",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "Lift 10, Telluride",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  },
  {
    title: "Bi-Weekly Friday Feast – Luau at Lift Ops",
    link: "https://www.beacontelluride.com/upcoming-events",
    description: "A Luau edition of the Friday Feast free dinner event for seasonal workers, held at Lift Ops.",
    date: "2027-04-02",
    time: "11:00 AM-1:00 PM",
    source: "beacon",
    sourceLabel: "Beacon",
    category: "Community Event",
    location: "Lift Ops",
    imageUrl: "https://livabletelluride.org/logo/Telluride%20-%20Beacon.webp"
  }
];


// Telluride Chamber Music concerts (telluridechambermusic.org/events).
// Bot-refreshed by the chamber-music-events-refresh scheduled task.
const CHAMBER_MUSIC_EVENTS = [
  {
    title: "Telluride Community Concert - January",
    link: "https://telluridechambermusic.org/concert/telluride-community-concert--september",
    description: "An hour of free chamber music for the community.",
    date: "2027-01-21",
    time: "5:30 PM",
    source: "chamber-music",
    sourceLabel: "Telluride Chamber Music",
    category: "Concert",
    location: "Telluride Science and Innovation Center",
    imageUrl: "https://telluridechambermusic.org/concerts/telluride-community-concert--september.webp"
  },
  {
    title: "Chill with Chamber Music! — Norwood",
    link: "https://telluridechambermusic.org/concert/norwood-aug",
    description: "An hour of gorgeous music in the West End.",
    date: "2027-01-28",
    time: "6:00 PM",
    source: "chamber-music",
    sourceLabel: "Telluride Chamber Music",
    category: "Concert",
    location: "The Livery, Norwood, CO",
    imageUrl: "https://telluridechambermusic.org/concerts/norwood-aug.webp"
  },
  {
    title: "Stewart Goodyear",
    link: "https://telluridechambermusic.org/concert/stewart-goodyear",
    description: "One of the great pianists of this generation performing Beethoven, Ravel and Gershwin.",
    date: "2027-02-03",
    time: "7:00 PM",
    source: "chamber-music",
    sourceLabel: "Telluride Chamber Music",
    category: "Concert",
    location: "Michael D. Palm Theatre",
    imageUrl: "https://telluridechambermusic.org/concerts/stewart-goodyear.webp"
  },
  {
    title: "Tom Stone, Gary Hoffman & Chloe Mun",
    link: "https://telluridechambermusic.org/concert/tom-stone-gary-hoffman-chloe-mun",
    description: "An exceptional piano trio.",
    date: "2027-03-09",
    time: "7:00 PM",
    source: "chamber-music",
    sourceLabel: "Telluride Chamber Music",
    category: "Concert",
    location: "Michael D. Palm Theatre",
    imageUrl: "https://telluridechambermusic.org/concerts/tom-stone-gary-hoffman-chloe-mun.webp"
  },
  {
    title: "Telluride Community Concert - March",
    link: "https://telluridechambermusic.org/concert/community-sep",
    description: "An hour of free chamber music for community.",
    date: "2027-03-25",
    time: "5:30 PM",
    source: "chamber-music",
    sourceLabel: "Telluride Chamber Music",
    category: "Concert",
    location: "Telluride Science and Innovation Center",
    imageUrl: "https://telluridechambermusic.org/concerts/community-sep.webp"
  }
];


const TELLURIDE_FOUNDATION_EVENTS = [
  {
    title: "Creating with AI: The Tools Worth Using & How to Actually Use Them",
    link: "https://telluridefoundation.org/tf-events/",
    description: "If you've been overwhelmed by the surge of AI tools and aren't sure what's actually useful, this workshop cuts through the noise. Hands-on workshop covering text, images and logos, video creation, and website building. No coding, design, or AI experience required. Free; space limited to 50; RSVP required.",
    pubDate: "2026-06-12T13:00:00",
    source: "tf",
    sourceLabel: "Telluride Foundation",
    category: "Community Event",
    location: "Telluride Innovation Center, Telluride, CO",
    imageUrl: "https://telluridefoundation.org/wp-content/uploads/2026/05/Creating-with-AI-1-scaled.png"
  },
  {
    title: "16th Annual Rundola",
    link: "https://telluridefoundation.org/tf-events/",
    description: "Independence Day uphill foot race from the Gondola base in Telluride to the top of San Sophia Ridge, supporting the Good Neighbor Fund (emergency financial assistance for locals in crisis). Family-friendly; medals + prizes; custom Rundola swag for every participant. Race start 7:30 a.m. Registration opens May 11, 2026.",
    pubDate: "2026-07-04T07:30:00",
    source: "tf",
    sourceLabel: "Telluride Foundation",
    category: "Community Event",
    location: "Telluride Gondola Plaza, Telluride, CO",
    imageUrl: "https://telluridefoundation.org/wp-content/uploads/2026/06/rundola26_680x440.jpg"
  },
  {
    title: "The Dual Challenge: Climate and Energy",
    link: "https://telluridefoundation.org/tf-events/",
    description: "A Town Talk panel discussion on what meeting humanity's energy needs while keeping a healthy planet actually requires, featuring climate and energy experts. Free; presented in partnership with Telluride Science.",
    pubDate: "2026-07-28T18:30:00",
    source: "tf",
    sourceLabel: "Telluride Foundation",
    category: "Community Event",
    location: "Telluride Innovation Center, Telluride, CO",
    imageUrl: "https://telluridefoundation.org/wp-content/uploads/2026/06/0728-TT_320-x-212-TF.jpg"
  }
];

const OURAY_COUNTY_EVENTS = [

];

const OURAY_RIDGWAY_EVENTS = [
  {
    title: "Happy Little Trees: Classes @ the Wright",
    link: "https://events.ourayridgwayevents.com/event/happy-little-trees-classes-the-wright-6743",
    description: "\"ARIZONA SPLENDOR\" Join Emma Kalff for a morning of coffee and painting at the Wright Opera House Community Room. Participants will follow along with a classic Bob Ross episode and create their own Bob Ross–style landscape painting. All supplies are included, and no prior painting experience is necessary. Just bring your curiosity and enjoy a relaxed, creative morning inspired by the joy of painting. FULL SCHEDULE April 11 — Horizons West May 9 — Barn at Sunset June 13 — LIttle House by the Road July 11 — Mountain Splendor August 8 — Quiet Woods September 12 — Arizona Splendor October 3 — Meadow Stream November 7 — Lonely Retreat December 12 — Snow Trail Part of Classes @ the Wright, bringing creativity, learning, and community together in downtown Ouray since Letitia Wright first dreamed it up.",
    pubDate: "2026-12-12T17:30:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Wright Opera House",
    imageUrl: "https://localist-images.azureedge.net/photos/54727814935779/huge/cf12417cb6c7e3c37d8f49e46e40377434455e33.jpg"
  },
  {
    title: "Weehawken Dance Presents The Nutcracker – Remixed",
    link: "https://events.ourayridgwayevents.com/event/weehawken-dance-presents-the-nutcracker-remixed",
    description: "Weehawken Dance and America’s Mattress present The Nutcracker ~ Remixed, a large-scale community dance production blending classical ballet with contemporary movement, jazz, hip hop, aerial arts and other styles. More than 400 local dancers participate across six split-cast performances at the Montrose Pavilion. Live-stream tickets are expected to become available shortly before each performance.",
    pubDate: "2026-12-12T20:00:00.000Z",
    endDate: "2026-12-13",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Montrose Pavilion",
    imageUrl: "https://localist-images.azureedge.net/photos/54066523355312/huge/65de6aff77e10f2912e9ccfab16467e7d13e6025.jpg"
  },
  {
    title: "Guided Tour: Historic Beaumont Hotel & Spa",
    link: "https://events.ourayridgwayevents.com/event/guided-tour-historic-beaumont-hotel-spa",
    description: "Explore Our Story: Historic Tours at the Beaumont Hotel Step into a world of elegance and intrigue with our guided historic tours. Built in 1886, the Beaumont Hotel has stood witness to the colorful history of Ouray, Colorado. Our tours offer a behind-the-scenes look at the hotel’s original architecture, fascinating stories, and notable guests. Perfect for history lovers and curious travelers alike. The Beaumont Hotel has been a cherished landmark in Ouray, hosting dignitaries, celebrities, and visitors from around the world, making it a prime sight for any vacation. Its Victorian architecture and luxurious details have made it an iconic destination for those looking to explore Colorado’s past. Tickets must be purchased before 12:00 pm the day of selected tour.",
    pubDate: "2026-12-12T20:30:00.000Z",
    endDate: "2027-02-09",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Beaumont Hotel & Spa",
    imageUrl: "https://localist-images.azureedge.net/photos/54028675143904/huge/ebfc00389a64e579a48a893200a2e27823511c3a.jpg"
  },
  {
    title: "Every Sat. Floating Sound Bath",
    link: "https://events.ourayridgwayevents.com/event/floating-sound-bath-4324",
    description: "Group float in warm, healing waters every Saturday @ 3pm. Receive gentle aquatic massage surrounded by live sound therapy; vocals, bowls and more. Contact Vanessa W. 720-470-2823 to reserve your spot. Sliding Scale: $35-$85/person. Please pay in advance: cash at indoor pool or Venmo: @GOLDENTHREADSTHERAPY *Orvis entry fee pay seperately",
    pubDate: "2026-12-12T22:00:00.000Z",
    endDate: "2027-02-06",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Orvis Hot Springs",
    imageUrl: "https://localist-images.azureedge.net/photos/54329446861527/huge/5ff492866a14a5e49ce0e515c6d714c1010eeea6.jpg"
  },
  {
    title: "Live Jazz at Chloe's: Standard Alchemy Jazz",
    link: "https://events.ourayridgwayevents.com/event/live-music-in-the-garden-zan-waller-stefan-davenport-1540",
    description: "LIVE MUSIC! 🎶 Sundays from 4:00–7:00 p.m., Standard Alchemy (Zan Waller on trumpet, Stefan Davenport on guitar) plays swing, cocktail jazz and Great American Songbook standards, with occasional special guest vocalists. Enjoy live cocktail jazz with the perfect wine and scrumptious charcuterie. Sip, savor, and settle in for a relaxed afternoon of music and Colorado magic! 🍷🧀💛 We can’t wait to see you there! Join us! 🎵",
    pubDate: "2026-12-13T23:00:00.000Z",
    endDate: "2027-02-07",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Chloe's Charcuterie & Wine",
    imageUrl: "https://localist-images.azureedge.net/photos/53950055817938/huge/4924d3606a12c233af2b47a380c304869dfaf267.jpg"
  },
  {
    title: "Main Street Committee",
    link: "https://events.ourayridgwayevents.com/event/main-street-committee",
    description: "The Colorado Main Street Program offers support for community-led downtown economic vitality, design, organization, and promotion. Ouray Main Street meets on the 2nd Monday of every month. Let's get Ouray REV'D up for revitalization, engagement, and bringing vitality into town. Join the committee and see how you can make a difference in our community.",
    pubDate: "2026-12-14T16:00:00.000Z",
    endDate: "2027-02-08",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The San Juan Room",
    imageUrl: "https://localist-images.azureedge.net/photos/54677391892252/huge/4e440f51013a3bc680020e4b8c0f737885b2de8e.jpg"
  },
  {
    title: "Senior Lunch by Neighbor to Neighbor",
    link: "https://events.ourayridgwayevents.com/event/senior-lunch-by-neighbor-to-neighbor",
    description: "Senior Lunch Every Monday Seniors meet to share a wonderful lunch, have a chance to socialize and enjoy an entertaining program. Transportation is provided. Neighbor to Neighbor, 970-325-4586.",
    pubDate: "2026-12-14T19:00:00.000Z",
    endDate: "2027-02-08",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "",
    imageUrl: "https://localist-images.azureedge.net/photos/51631061496012/huge/ef9e5facb2d933bc015ffe261fc1ecd0508088c8.jpg"
  },
  {
    title: "Monsters & Myths by Challenge Island",
    link: "https://events.ourayridgwayevents.com/event/monsters-myths-by-challenge-island",
    description: "Monsters and Myths by Challenge Island® is coming to Voyager! This monstrously marvelous imaginary island is filled with mythological beasts, legendary creatures and things that go bump in the night. Dracula’s Blood Drive Hydra's Head Launch, Big Foot Treetop Track, and Monster Truck Arena, are just a few of the mystery destinations on Monsters and Myths Island. STEAM Teams will work together to overcome epic engineering challenges using only the materials supplied in their treasure boxes and their imaginations! REGISTRATION: Each week is a different challenge within the same theme - sign up for one or as many as you want. Multiple-day sign-ups are encouraged for more team consistency and skill development. Space is limited. Sign up today by registering for the \"After School Programming\" at voyageryouth.org",
    pubDate: "2026-12-14T22:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Voyager Youth Program - Ridgway Site",
    imageUrl: "https://localist-images.azureedge.net/photos/54543483397623/huge/4f3401f8c9cf844d59fb883a46f09a6ba3e5011a.jpg"
  },
  {
    title: "Undercurrents - Carmella Wilson and Ron Hoeksama",
    link: "https://events.ourayridgwayevents.com/event/undercurrents-carmella-wilson-and-ron-hoeksama",
    description: "Join us at Space to Create Art Gallery for UNDERCURRENTS, featuring the work of Carmella Wilson and Ron Hoeksema. Exploring the relationship between nature, movement, and perception, this exhibition brings two artists connected by an interest in the forces that exist beneath the visible. Through movement and the internal arts, Carmella Wilson explores the relationship between the body, energy, and creative expression. Ron Hoeksema explores color, light, and abstraction, inviting new ways of seeing and experiencing the world. Together, their work offers an opportunity to discover what moves beneath the surface. Opening night is December 4 at Noel Night, from 5 to 8 PM. Come meet the artists and enjoy an evening of art and community.",
    pubDate: "2026-12-15T00:00:00.000Z",
    endDate: "2027-01-21",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Space to Create Gallery",
    imageUrl: "https://localist-images.azureedge.net/photos/54692013660262/huge/ea0ec8432e1b576c5c995ff06787c3b2e3280cdd.jpg"
  },
  {
    title: "Functional Fitness - Strength & Mobility Training For Women",
    link: "https://events.ourayridgwayevents.com/event/functional-fitness-strength-mobility-training-for-women-8391",
    description: "Welcome to Ridgway's functional strength and mobility training for women. Functional means we focus on movements that mimic everyday activities and improve overall mobility, strength and fitness. Exercises often work multiple muscle groups simultaneously, improving coordination and stability. I love the female group setting because we get a chance to really connect and not only get stronger physically but build real community. Come for a drop in and get a taste or commit long term to transformation, vitality and longevity. All levels are welcome. Let's do hard things together! Every Tuesday & Thursday 8:15-9:15 am / Please check the website for dates and sign up! Location: 1075 Sherman St, Suite 201 / Weehawken Dance Studio (RIGS Building on the corner of Sherman and Amelia) Parking and entrance to the building are on N. Amelia St. …",
    pubDate: "2026-12-15T15:15:00.000Z",
    endDate: "2026-12-31",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Weehawken Ridgway (Old Schoolhouse)",
    imageUrl: "https://localist-images.azureedge.net/photos/54236057466628/huge/10f1882bcc97fe1b7ad4209e2431edd0781a413f.jpg"
  },
  {
    title: "Cimarron Gathering Place: Tuesdays & Thursdays",
    link: "https://events.ourayridgwayevents.com/event/cimarron-gathering-place-5106",
    description: "To see the calendar for each day's detailed schedule of events go to www.gotorocc.org/cimarron-gathering-place . Scheduled activities include: tai chi, Qi Gong, games, crafts, discussion groups, talks and more. All are welcome!!",
    pubDate: "2026-12-15T16:00:00.000Z",
    endDate: "2026-12-31",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ouray County Fairgrounds and 4H Events Center",
    imageUrl: "https://localist-images.azureedge.net/photos/54648998656681/huge/89c79a2aa89293241476f235d9a5e6e52fea06af.jpg"
  },
  {
    title: "JUST ADDED: After School Art Now Also on Tuesdays for Ages 5-8",
    link: "https://events.ourayridgwayevents.com/event/just-added-after-school-art-now-also-on-tuesdays-for-ages-5-8",
    description: "SESSION 3 (3 WEEKS • DECEMBER 1 – DECEMBER 15) Please note: Tuesday is an additional day of our After School Art class, offering the same projects and activities as the Thursday class. Families should choose either Tuesday or Thursday, as the two days do not follow separate project plans. Each session, students explore exciting themes and projects while experimenting with a wide variety of art materials—from watercolor and acrylic paints to pastels, clay, collage, printmaking, and more. At this age, the focus is on the creative process, with open-ended projects that encourage exploration, imaginative thinking, and personal expression, allowing children to share big ideas and emotions through their artwork. As students make artistic choices and take creative risks, they begin to discover their unique voice while building confidence, fine motor skills, and social connections in a fun, supportive group environment. …",
    pubDate: "2026-12-15T22:15:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Annex on Cora",
    imageUrl: "https://localist-images.azureedge.net/photos/54408756809744/huge/2040a00a1c30c15a8ac05388326ccbb70c5c8bbc.jpg"
  },
  {
    title: "Britley & Matt",
    link: "https://events.ourayridgwayevents.com/event/britley-matt-14",
    description: "Live Music\\ https://coloradoboydepot.com/calendar/",
    pubDate: "2026-12-15T23:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "687 N Cora Street, Ridgway, CO 81432",
    imageUrl: "https://localist-images.azureedge.net/photos/52577810192311/huge/0773d8a866e30d9392f3bfb00a66acb1613d8a4b.jpg"
  },
  {
    title: "Decker Room New Volunteer Orientation",
    link: "https://events.ourayridgwayevents.com/event/decker-room-new-volunteer-orientation",
    description: "Join our wonderful volunteer team at the Decker! If you would like to help with Gallery Sitting during open hours, events, and more, please attend a New Volunteer Orientation to get started! You'll learn about the Decker Room and the events and programs that take place here. Volunteers should be able to commit to consistent volunteer hours each month! Email decker@ridgwayfuse.org for info and to RSVP.",
    pubDate: "2026-12-15T23:30:00.000Z",
    endDate: "2027-01-19",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Decker Community Room",
    imageUrl: "https://localist-images.azureedge.net/photos/52568082541214/huge/49b7c4c5e83ca4147b872fdb5be7fe87b78551c5.jpg"
  },
  {
    title: "Ouray Public Library Book Club",
    link: "https://events.ourayridgwayevents.com/event/ouray-public-library-book-club",
    description: "This month our book club discussion will focus on the non-fiction thriller, \"London Falling\" by Patrick Radden O'Keefe. We will meet at the Ouray Public Library from 5:00pm to 6:00pm. Please contact programsouraypl@gmail.com if you would like to obtain a copy of the book.",
    pubDate: "2026-12-16T00:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ouray Public Library",
    imageUrl: "https://localist-images.azureedge.net/photos/54569086099291/huge/7498981a1c624360fc7a2faf64193e3827bcb0f4.jpg"
  },
  {
    title: "Science on Tap-The Science of Ice Farming",
    link: "https://events.ourayridgwayevents.com/event/science-of-ice-farming",
    description: "How do we turn a gorge into an ice climbing playground? Join Ouray Ice Park for Science on Tap: The Science of Ice Farming, a behind-the-scenes look at the water, weather, and hard work that bring the Park to life each winter. Grab a drink, bring your questions, and learn what it takes to grow great ice.",
    pubDate: "2026-12-16T00:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Cahoots Tavern",
    imageUrl: "https://localist-images.azureedge.net/photos/54659046859030/huge/2f3823f01fbeb924312aa186e5db91049277c4ea.jpg"
  },
  {
    title: "Singer Songwriter Night",
    link: "https://events.ourayridgwayevents.com/event/singer-songwriter-night",
    description: "Enjoy an evening of music with songwriters from near and far all winter long.",
    pubDate: "2026-12-16T00:00:00.000Z",
    endDate: "2027-02-10",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Adobe Inn",
    imageUrl: "https://localist-images.azureedge.net/photos/54598024244665/huge/700b24ef8a9d8d38ff0de4ff40a0b473ff7c7b12.jpg"
  },
  {
    title: "Mountainfilm on Tour - Adventure Shorts",
    link: "https://events.ourayridgwayevents.com/event/mountainfilm-on-tour-adventure-shorts",
    description: "December 15 @ 6:30 pm – 8:30 pm Doors: 6 || Show: 6:30 || $20 Advance or $15 student Advance || $25 @ DOOR adult, $18 student @ Door Citizen’s State Bank presents: Mountainfilm on Tour ~ Ridgway! at the Sherbino Theater. Mountainfilm on Tour: Adventure Shorts — SEE THE LIST OF FILMS HERE This is the same program as the Adventure shorts shown at the Montrose Pavilion in October. Mountainfilm on Tour returns to Ridgway with an evening of inspiring, action-packed short films celebrating adventure, exploration, resilience, and the people who push the boundaries of what is possible. This year’s program is themed Adventure and features a handpicked collection of documentary shorts from the renowned Mountainfilm Festival in Telluride, Colorado. Expect incredible landscapes, remarkable athletes, bold expeditions, and stories that capture the indomitable spirit at the heart of outdoor adventure. …",
    pubDate: "2026-12-16T01:30:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Sherbino",
    imageUrl: "https://localist-images.azureedge.net/photos/54729341901265/huge/f816ee7441c477b5f3f3b9993d0de33947c626b0.jpg"
  },
  {
    title: "Vinyasa Yoga",
    link: "https://events.ourayridgwayevents.com/event/vinyasa-yoga",
    description: "Vinyasa Yoga: Wednesdays 8:15-9:15 am This is a dynamic practice that will challenge, strengthen, and uplift you both physically and mentally. This practice moves through seven doorways or stages, starting by creating sacred space and connecting with your breath. Then we light the fire through a series of warmups and vinyasa flow including Surya Namaskar (sun salutations) A, B & C. The warm up prepares the body for strong holding postures and finishes with yin and conscious surrender in savasana. A sweat towel, water, mat and a sense of adventure are strongly suggested. Jenn Turner is a yoga teacher, functional fitness instructor, and retreat facilitator with more than 500 hours of yoga training and 12+ years of experience. Her work weaves together functional movement, breath, strength, mindfulness, and play to help people reconnect with their bodies and inner wisdom. …",
    pubDate: "2026-12-16T15:15:00.000Z",
    endDate: "2026-12-30",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Decker Community Room",
    imageUrl: "https://localist-images.azureedge.net/photos/54236148198717/huge/0ef86c6c8928d585b372ede1a89f6b6b76659d21.jpg"
  },
  {
    title: "Toddler Storytime Art for Ages 2.5-5",
    link: "https://events.ourayridgwayevents.com/event/toddler-storytimeartfor-ages-25-5",
    description: "TODDLER STORYTIME ART FOR AGES 2.5-5 Wednesdays, 10:00am–11:00am Cora Annex, 145N Cora St, Ridgway Registration: www.weehawkenarts.org Session 1 (4 weeks • $70): September 16 – October 7Session 2 (4 weeks • $70): October 21 – November 11Session 3 (3 weeks • $55): December 2 – December 16Come join us for Storytime + Art! Each week, your child will enjoy story time with songs and finger rhymes, a process‑art project, and a variety of creative sensory play. We end with a quick cleanup, circle time, and movement songs. This class gently supports preschool prep and helps your child develop important school‑readiness skills—such as fine‑motor coordination, independence, and the ability to listen and follow directions—in a warm, supportive setting. Children will grow in: Social, language, and communication skillsFine‑ and gross‑motor coordinationListening and direction‑following abilitiesConfidence, creativity, and imaginationParents and caregivers stay to support their child—but we handle the mess! …",
    pubDate: "2026-12-16T17:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Annex on Cora",
    imageUrl: "https://localist-images.azureedge.net/photos/53780434962919/huge/3aff831f26d7f9d4824893f89d8fd88416047a44.jpg"
  },
  {
    title: "Water Aerobics",
    link: "https://events.ourayridgwayevents.com/event/water-aerobics",
    description: "Join a self-led water aerobics group every Wednesday (and occasionally Tuesdays and Thursdays!) from 10–11 a.m. at the Ouray Hot Springs Pool. Get a workout, build community, and enjoy a fun, positive atmosphere! Please note: Water aerobics takes place during member-only hours and is open to Ouray Hot Springs members only.",
    pubDate: "2026-12-16T17:00:00.000Z",
    endDate: "2027-02-03",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ouray Hot Springs",
    imageUrl: "https://localist-images.azureedge.net/photos/53887699628224/huge/262efc04b203189edcde410b9973aac1ca778195.jpg"
  },
  {
    title: "Weds Floating Sound Bath",
    link: "https://events.ourayridgwayevents.com/event/floating-sound-bath",
    description: "Group Float in warm healing waters every Wednesday @ 1:30pm. Receive gentle aquatic massage while listening to live sound therapy, vocals, bowls and more. Contact Christian 303-807-1039 to reserve your spot in advance. Please pay in advance. Sliding scale: $35-$85/person.Pay Cash at indoor pool or Venmo to @GOLDENTHREADSTHERAPY. *Orvis entry fee pay seperately.",
    pubDate: "2026-12-16T20:30:00.000Z",
    endDate: "2027-02-03",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Orvis Hot Springs",
    imageUrl: "https://localist-images.azureedge.net/photos/54329351687325/huge/1e81b72abc42fb73374205a2bd7143bee62a33ef.jpg"
  },
  {
    title: "After School Art for Ages 5-8",
    link: "https://events.ourayridgwayevents.com/event/afterschool-artfor-ages-5-8-861",
    description: "AFTER SCHOOL ART FOR AGES 5-8 Thursdays, 3:15–4:30 pm Cora Annex, 145N Cora St, Ridgway Registration: www.weehawkenarts.org Session 1 (4 weeks • $85): September 17 – October 8Session 2 (4 weeks • $85): October 22 – November 12Session 3 (3 weeks • $70): December 3 – December 17Each week, students will explore exciting themes and projects while experimenting with a wide variety of art materials—such as watercolor and acrylic paints, oil and chalk pastels, clay, collage, printmaking, and more. Through open-ended projects, students are encouraged to explore their creativity, make artistic choices, take creative risks, and discover their unique artistic voice. Our classes nurture imaginative thinking and storytelling, helping children express big ideas and emotions through visual narratives and personal creations. In addition to sparking imagination, our signature art projects support the development of fine motor skills, confidence, and social-emotional development in a fun group environment. …",
    pubDate: "2026-12-16T22:15:00.000Z",
    endDate: "2026-12-23",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Annex on Cora",
    imageUrl: "https://localist-images.azureedge.net/photos/53780725919104/huge/846566299e8e325221de54dd5a54a0fd6427fbf5.jpg"
  },
  {
    title: "After School Art for Ages 8-12",
    link: "https://events.ourayridgwayevents.com/event/afterschool-artfor-ages-8-12-7427",
    description: "AFTER SCHOOL ART FOR AGES 8-12 Wednesdays, 3:15–4:45 pm Cora Annex, 145N Cora St, Ridgway Registration: www.weehawkenarts.org Session 1 (4 weeks • $85): September 16 – October 7Session 2 (4 weeks • $85): October 21 – November 11Session 3 (3 weeks • $70): December 2 – December 16Each week, students will explore an exciting theme while experimenting with a wide range of materials and techniques. Drawing inspiration from well-known artists and design styles, young artists will be supported in discovering their own unique creative voice in a fun, nurturing, studio-like setting. These classes are designed to foster a love of the arts through hands-on exploration, age-appropriate projects, and a focus on the joy of the creative process. A student art reception will be held in December. Students will take home their collected works in the days following the event. …",
    pubDate: "2026-12-16T22:15:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Annex on Cora",
    imageUrl: "https://localist-images.azureedge.net/photos/53780624349826/huge/2ad5a3657f19d47b14c7833f838ac040c0836f38.jpg"
  },
  {
    title: "In the Bleak Midwinter: A Celebration of Mothers and Other Wondrous with Rosemary Wahtola Trommer & Amy Irvine, and Musician Jack Haight",
    link: "https://events.ourayridgwayevents.com/event/in-the-bleak-midwinter-a-celebration-of-mothers-and-other-wondrous-with-rosemary-wahtola-trommer-amy-irvine-and-musician-jack-haight",
    description: "How, in the darkest times, do we grow in ways not possible in the light? Join Western Slope writers Amy Irvine and Rosemerry Wahtola Trommer at the historic Wright Opera House for an intimate evening of music, story, poetry, song and conversation. To open the evening, we’re delighted to welcome local guitarist and songwriter Jack Haight. Amy and Rosemerry have been friends for over 20 years, having met when their children were infants. Two decades later, both women have accomplished the impossible—surviving the gravity of motherhood and managing to still remain artists. In fact, the creative impulse itself is what allowed them to not only endure but to thrive. Amy’s newest memoir, Almost Animal: Motherhood, Wildness and the American West, explores the rewilding of one woman who lost herself entirely to the challenges of an outback life and her child’s mysterious illness. …",
    pubDate: "2026-12-17T00:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Wright Opera House",
    imageUrl: "https://localist-images.azureedge.net/photos/54736166963941/huge/74992d829285c267b0fc1a02abfd79cb30da3285.jpg"
  },
  {
    title: "Zumba Fitness with Tamra",
    link: "https://events.ourayridgwayevents.com/event/zumba-fitness-with-tamra",
    description: "Zumba is a high-energy, Latin-inspired dance fitness program designed as a fun, accessible workout for all skill levels. It combines fast and slow rhythms with aerobic, interval-training moves to improve cardiovascular health, burn calories, and tone muscles. Classes are often described as a \"fitness party\" that reduces stress. All levels of fitness and dance experience are welcome. Classes are $12 to drop in. Class packs are available for purchase (5 classes for $50, 10 classes for $95). For more information, check out the instructor's website: https://zumba.com/p/zumbafitnesswithTamra or email Tamra at tamra.nichols@icloud.com . For updated class information, including last-minute changes or cancellations, follow the instructor's Zumba Facebook page at https://www.facebook.com/ZumbaFitnesswithTamra .",
    pubDate: "2026-12-17T00:30:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ouray Community Center",
    imageUrl: "https://localist-images.azureedge.net/photos/52277881680293/huge/750fd312cd1557c2c261d900f37eb36243b21d61.jpg"
  },
  {
    title: "Open Studio Live Figure Drawing",
    link: "https://events.ourayridgwayevents.com/event/open-studio-live-figure-drawing-8461",
    description: "​✏️ Open Studio Figure Drawing (Clothed) 🎨 ​Skip the reference photos and join us for an open-studio evening of live figure drawing! ​Join us for a relaxed, uninstructed open studio figure drawing session featuring a live, clothed model. Whether you're an experienced artist or just beginning to explore figure drawing, this is an opportunity to develop your skills, experiment with different mediums, and enjoy creating alongside others. ​We'll provide a live model, painting boards, newsprint, and charcoal (easels coming soon!) . You're welcome to work in the medium of your choice and bring any additional materials you'd like to use. All skill levels are welcome! ✧˖°🎨 ​This is a donation-based uninstructed class. There is no set admission price; contributions of any amount are welcome. …",
    pubDate: "2026-12-17T01:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Decker Community Room 675 Clinton St, Ridgway, CO 81432, USA",
    imageUrl: "https://localist-images.azureedge.net/photos/54735835558634/huge/3fc8ad8de7315b4ed1674f38a8cba7b028fe5eb5.jpg"
  },
  {
    title: "Ouray Public Library After School Children's Story Time",
    link: "https://events.ourayridgwayevents.com/event/ouray-public-library-after-school-childrens-story-time",
    description: "Join us to hear the history of hot chocolate and try a little taste of the treat!",
    pubDate: "2026-12-17T23:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ouray Public Library",
    imageUrl: "https://localist-images.azureedge.net/photos/54569117759347/huge/93ff06125c7a9f8445abc08502f3b43eae8bd4be.jpg"
  },
  {
    title: "Ouray Chamber Business After Hours",
    link: "https://events.ourayridgwayevents.com/event/ouray-chamber-business-after-hours-4193",
    description: "Join Alpine Bank for the December Business After Hours sponsored by the Ouray Chamber. This is an annual holiday event hosted by Alpine Bank, and a really fun evening with the community! There will be food, drinks, an UGLY SWEATER CONTEST, and prizes!",
    pubDate: "2026-12-18T00:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Alpine Bank Ouray",
    imageUrl: "https://localist-images.azureedge.net/photos/54658718782847/huge/1353eb6508462e6d3f834c003ee4568ed4f6fa73.jpg"
  },
  {
    title: "Floating Lotus Trivia Night – December 2026",
    link: "https://events.ourayridgwayevents.com/event/floating-lotus-trivia-night-december-2026",
    description: "Trivia Night at Floating Lotus Brewery! Join us Thursday, December 3 and Thursday, December 17 from 7–9 PM for a lively night of questions, drinks and friendly competition. Grab a table, bring your team, and learn more at floatinglotusbrewery.com.",
    pubDate: "2026-12-18T02:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Floating Lotus Brewery",
    imageUrl: "https://localist-images.azureedge.net/photos/51579855188578/huge/de5019ffbfacf4a9f5e85d8a14961584c70e7873.jpg"
  },
  {
    title: "Movie Night @ The Wright: How The Grinch Stole Christmas",
    link: "https://events.ourayridgwayevents.com/event/movie-night-the-wright-how-the-grinch-stole-christmas",
    description: "Dr. Seuss’ How the Grinch Stole Christmas (2000) brings the beloved storybook to life, with Jim Carrey as the Grinch, a grumpy green loner who lives high on Mount Crumpit with his loyal dog, Max. Down below, the Whos of Whoville love Christmas more than anything, and the Grinch can’t stand one bit of it. When a kind and curious little girl named Cindy Lou Who starts to wonder why the Grinch is so grouchy, she sets out to bring him back into the town’s celebration. But the Grinch has a plan of his own, and it involves a Santa suit, a sleigh, and every present in Whoville. Along the way, he learns that Christmas might mean a little bit more than he thought. A colorful, silly, and big-hearted holiday comedy, directed by Ron Howard and narrated by Anthony Hopkins, and one the whole family can enjoy together. …",
    pubDate: "2026-12-18T02:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Wright Opera House",
    imageUrl: "https://localist-images.azureedge.net/photos/54736227994107/huge/bc19dd3f9a5000faee0a5421c1e509b9747207af.jpg"
  },
  {
    title: "Steps Tavern Presents Karaoke Night",
    link: "https://events.ourayridgwayevents.com/event/steps-tavern-presents-karaoke-night-6356",
    description: "Steps Tavern Presents Karaoke Night. Doors Open at 8:00 PM every Thursday Night.",
    pubDate: "2026-12-18T03:00:00.000Z",
    endDate: "2027-02-05",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Steps Tavern",
    imageUrl: "https://localist-images.azureedge.net/photos/54528016985213/huge/d1d3419cec17d2a2de2658f47d56c5bd204d8887.jpg"
  },
  {
    title: "Ridgway HS Boys Basketball vs. Caprock Academy",
    link: "https://events.ourayridgwayevents.com/event/ridgway-hs-boys-basketball-vs-caprock-academy",
    description: "Join us at the Ridgway Secondary Gym as the Ridgway High School Boys Basketball team takes on Caprock Academy! Bring your friends and family, check out our concessions, and cheer on our athletes! Admission supports our athletic program and a great home crowd makes all the difference. Go Demons! Adults: $5 Seniors (65+): $3 Students: FREE Season Pass: $100 (good for the entire year) HS Boys Basketball Schedule",
    pubDate: "2026-12-18T22:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ridgway Secondary School",
    imageUrl: "https://localist-images.azureedge.net/photos/54471009862513/huge/f3b17047226a66cb00188aee2e68e967d398ed1c.jpg"
  },
  {
    title: "Ridgway Wrecking Crew",
    link: "https://events.ourayridgwayevents.com/event/ridgway-wrecking-crew-1374",
    description: "Live Music\\ https://coloradoboydepot.com/calendar/",
    pubDate: "2026-12-18T23:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "687 N Cora Street, Ridgway, CO 81432",
    imageUrl: "https://localist-images.azureedge.net/photos/52577810192311/huge/0773d8a866e30d9392f3bfb00a66acb1613d8a4b.jpg"
  },
  {
    title: "Gin & Gingerbread House Decorating (Ages 21+)",
    link: "https://events.ourayridgwayevents.com/event/gin-gingerbreadhouse-decorating-ages-21",
    description: "Gin & Gingerbread House Decorating Friday, December 18th, 6:00pm-8:00pm (ages 21+ only), Sherbino Ridgway $45 for one gingerbread house for one person decorating$65 for one gingerbread house for two people decorating$90 for one gingerbread house for four people decoratingWeehawken’s beloved adult gingerbread house decorating event is back for another year! Join us for a fun evening of festive creativity, sweet treats, and a little holiday cheer. Register on your own, as a couple, or with a group of up to four. You’ll arrive to find an assembled gingerbread house ready for a little holiday magic! Frosting, decorating materials, and an adult beverage are included. Feel free to bring extra treats and decorations from home to make your creation uniquely yours. Please bring a sheet pan or large box lid to safely transport your gingerbread house home. Ages 21+ only. …",
    pubDate: "2026-12-19T01:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Sherbino",
    imageUrl: "https://localist-images.azureedge.net/photos/54347322700001/huge/bea31d08c13f2b64cf129913f16be0253c37e409.jpg"
  },
  {
    title: "Swimming with Santa",
    link: "https://events.ourayridgwayevents.com/event/swimming-with-santa",
    description: "Get into the holiday spirit with some friendly competition, hot cocoa, and a visit from Santa at the Ouray Hot Springs! Plus, get a Santa Hat when you arrive! On Dec. 19 from 4-6 PM, we'll have pool races followed by visits with Santa. The top racer will go head-to-head with Santa in a final showdown for a 10-punch pass! Everyone who participates in the races will also receive a free glowstick! After the races, Santa will head into the warm pool from 5:30–6:00 PM to visit with kids and take photos. Schedule 4:00 PM: Doors open, get some hot cocoa! 4:30 PM: Race Registration 5:00 PM: Pool races begin 5:30–6:00 PM: Santa visits with kids in the hot pool Come race, cheer on the competitors, or simply enjoy a little holiday fun with Santa at the hot springs!",
    pubDate: "2026-12-19T23:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ouray Hot Springs",
    imageUrl: "https://localist-images.azureedge.net/photos/54497185467537/huge/e05ed6611f6588659af50658006fd678c5de06b0.jpg"
  },
  {
    title: "Sold Out: Dec 19, 2026: Craig Childs’ Dark Night 2026: ON FIRE, A Night of Storytelling, Visual Media and Poetry",
    link: "https://events.ourayridgwayevents.com/event/craig-childs-dark-night-2026-on-fire-a-night-of-storytelling-visual-media-and-poetry",
    description: "Author and storyteller Craig Childs brings his 2026 Dark Night show, ON FIRE, to The Sherbino this December. Doors at 6:30 PM || Event Starts at 7 PM || Seated Event Reserved Section — $29 advance Reserved seats may be selected from the seating chart and will be assigned to you after purchase. Your name will be placed on the chair(s) you purchase. General Admission — $22 advance GA seating is located behind the reserved section and is not assigned. CRAIG CHILDS has published more than a dozen critically acclaimed books, including Tracing Time: Seasons of Rock Art on the Colorado Plateau, The Secret Knowledge of Water, Atlas of a Lost World, and The Wild Dark: Finding the Night Sky in the Age of Light (Torrey House Press, May 2025). He was awarded the 2026 John Burroughs Medal for distinguished nature writing. …",
    pubDate: "2026-12-20T02:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Sherbino",
    imageUrl: "https://localist-images.azureedge.net/photos/54285434570960/huge/bca4aa2145d5408d39e28abd2272e30e31dc3ea2.jpg"
  },
  {
    title: "Winter Break - Ridgway Schools",
    link: "https://events.ourayridgwayevents.com/event/winter-break-ridgway-schools",
    description: "",
    pubDate: "2026-12-21T07:00:00.000Z",
    endDate: "2027-01-01",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "",
    imageUrl: "https://localist-images.azureedge.net/photos/52196842516113/huge/34c03f502c2e6b24c2bdceae7a155d7b6d463e8f.jpg"
  },
  {
    title: "Brooke White",
    link: "https://events.ourayridgwayevents.com/event/brooke-white-6996",
    description: "Live Music\\ https://coloradoboydepot.com/calendar/",
    pubDate: "2026-12-22T23:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "687 N Cora Street, Ridgway, CO 81432",
    imageUrl: "https://localist-images.azureedge.net/photos/52577810192311/huge/0773d8a866e30d9392f3bfb00a66acb1613d8a4b.jpg"
  },
  {
    title: "Community Conversation",
    link: "https://events.ourayridgwayevents.com/event/community-conversation",
    description: "What's working well in Ouray? What could work better? Stop by the Community Center at City Hall and talk to resident and City Council member Dave Doherty to share your ideas. Dates: Dec. 29, 2026 from 5:30-7:30 PM Jan. 27, 2027 from 5:30-7:30 PM Feb. 24, 2027 from 5:30-7:30 PM If you have questions about this event/opportunity, feel free to reach out to Dave at ddoherty@cityofouray.com or 970-318-8342.",
    pubDate: "2026-12-30T00:30:00.000Z",
    endDate: "2027-01-28",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ouray Community Center",
    imageUrl: "https://localist-images.azureedge.net/photos/54603706241349/huge/7e6afe735d02217c66034b9b4fe23c45b7cae0a4.jpg"
  },
  {
    title: "Polar Plunge",
    link: "https://events.ourayridgwayevents.com/event/polar-plunge",
    description: "Ring in 2027 with a Polar Plunge at Ouray Hot Springs! Join us on January 1 at 12 PM for a chilly leap into the new year. For the hour of the Polar Plunge event, entry into the Ouray Hot Springs will be $5 and all proceeds will go towards Ouray Parks and Recreation programming. Be brave, get cold, then warm up in our hot geothermal pools. Freeze off the old year and start fresh!",
    pubDate: "2027-01-01T19:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ouray Hot Springs",
    imageUrl: "https://localist-images.azureedge.net/photos/54673953779137/huge/468bea6b210602771f722aa0c5e967a7499201de.jpg"
  },
  {
    title: "Mamas & Caregivers Connect - Prenatal, Postpartum, and Beyond",
    link: "https://events.ourayridgwayevents.com/event/mamas-caregivers-connect-prenatal-postpartum-and-beyond",
    description: "A supportive skill-building community for new and expecting moms to connect, share, and grow in breastfeeding confidence, physical recovery, and emotional wellbeing throughout the prenatal and postpartum journey. Gathering in person and virtually from 11:00-12:30 pm Ridgway - 1st Tuesday of the month at Ridgway Public Library Telluride - 1st Friday of the month at Wilkinson Public Library Call with ?'s (970)-728-5613",
    pubDate: "2027-01-05T18:00:00.000Z",
    endDate: "2027-02-02",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ridgway Public Libary",
    imageUrl: "https://localist-images.azureedge.net/photos/54532606385088/huge/459531119ef8c0df8c5ec458451a30206ae6736e.jpg"
  },
  {
    title: "Beautification Committee (OBC)",
    link: "https://events.ourayridgwayevents.com/event/beautification-committee",
    description: "The Beautification Committee (OBC) works on projects to help beautify the community. The committee oversees the installation of all the flower gardens in the City as well as all the hanging baskets and plantings on Main Street. They have also worked hard over the years to acquire many historic mining pieces and equipment that are displayed throughout the community to recognize Ouray's mining heritage. The committee has also provided direction on signage, light poles, and benches on the public rights of way. The Beautification Committee also plays an important role in developing and implementing master plans for the City’s park system. The committee makes recommendations to the City Council on these many beautification projects as well as the use of dollars from the Beautification Fund. This fund is supported by a portion of the Lodging Occupation Tax and is used exclusively for projects that help beautify the community. …",
    pubDate: "2027-01-06T15:00:00.000Z",
    endDate: "2027-02-03",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ouray Community Center, San Juan Room",
    imageUrl: "https://localist-images.azureedge.net/photos/50382168464273/huge/9567987a01fc4f1da8e171fabd1eb5b7bdbdccfa.jpg"
  },
  {
    title: "Movie Night @ The Wright: Echoes in The Canyon",
    link: "https://events.ourayridgwayevents.com/event/movie-night-the-wright-echoes-in-the-canyon",
    description: "WHEN? January 6th, 2027 WHERE? Wright Opera House 472 Main St. Ouray, Colorado RATING: G ABOUT THE FILM Ouray: Echoes in the Canyon returns to the Wright Opera House following its sold-out premiere. Presented by Photonic Media and produced in cooperation with the City of Ouray 150th Committee, the documentary explores the people, history, landscapes, and enduring spirit that helped shape what many still call \"The Gem of the Rockies.\" Through storytelling, archival perspective, aerial cinematography, and local voices, the film traces the layered history of Ouray and the individuals who built a mountain community that continues to evolve while remaining deeply connected to its frontier roots. The film features aerial photography by Ouray By Flight, cinematography by Levi Kramer, and is produced and directed by Hank Braxtan. …",
    pubDate: "2027-01-07T02:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Wright Opera House",
    imageUrl: "https://localist-images.azureedge.net/photos/54736271832915/huge/5518f1f498a372868b58471f01ff2240144c0fb8.jpg"
  },
  {
    title: "Reel Talk: Sustainable Seafood and Healthy Oceans with Chef Jordan Rubin",
    link: "https://events.ourayridgwayevents.com/event/reel-talk-sustainable-seafood-and-healthy-oceans-with-chef-jordan-rubin",
    description: "Join Telluride Foundation & Telluride Science for an evening with Chef Jordan Rubin of Portland, Maine. He is the chef and owner of Mr. Tuna, owner of Ladyfish, and co-owner of Crispy Gai. He was named one of Food & Wine’s 2025 Best New Chefs and was a 2025 James Beard Foundation semifinalist for Best Chef Northeast. Chef Rubin will talk about how important it is to know where your fish comes from, how climate change is reshaping fishing, the differences in fish farming, and how to make the responsible choice when buying seafood. This event is free but please register at https://reeltalktelluride.eventbrite.com",
    pubDate: "2027-01-08T01:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Telluride Innovation Center",
    imageUrl: "https://localist-images.azureedge.net/photos/54753728548822/huge/1d74bdce0048f5f366ffb06b756046a72bb6a05d.jpg"
  },
  {
    title: "San Juan Skijoring",
    link: "https://events.ourayridgwayevents.com/event/san-juan-skijoring",
    description: "San Juan Skijoring began in 2017 as a non-profit organization and hosts our Skijoring event annually on the second full weekend in January. We strive to have the best event possible and continue giving back to our local youth through scholarships.",
    pubDate: "2027-01-08T07:00:00.000Z",
    endDate: "2027-01-10",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ouray County Fairgrounds and 4H Events Center",
    imageUrl: "https://localist-images.azureedge.net/photos/53322123681803/huge/097624e051a0d64ba11e239d678e52d038396e92.jpg"
  },
  {
    title: "Ridgway Film Club - Film Screening and Discussion",
    link: "https://events.ourayridgwayevents.com/event/ridgway-film-club-8555",
    description: "Free film screening with discussion afterwards. For movie details, sign up here (movie names released via email the week prior) www.ridgwayfilmclub.wordpress.com Sponsored by Ridgway Public Library.",
    pubDate: "2027-01-10T02:00:00.000Z",
    endDate: "2027-02-07",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Decker Community Room",
    imageUrl: "https://localist-images.azureedge.net/photos/54631484321427/huge/ead006a763940115d29134649c759de0692fc3ab.jpg"
  },
  {
    title: "Monthly Welcome Home Alliance Veteran's Coffee @ The Sherbino",
    link: "https://events.ourayridgwayevents.com/event/monthly-welcome-home-alliance-veterans-coffee-the-sherbino",
    description: "MONTHLY WELCOME HOME ALLIANCE VETERAN’S COFFEE @ THE SHERBINO Every Branch. Every Era. Every Ability. Offering coffee, donuts and camaraderie. Mike Trickey and April Heard will be there bringing information to you on topics such as: Navigating the VA, Housing, Jobs, Volunteer Opportunities, community resources, VA benefits, recreation and mental health. For more information or to offer support (products or monetary), call 970-765-2210 or visit https://www.whafv.org/ Occurs the 2nd Tuesday of Every Month || 10 am - Noon || Free to attend || Vets Only, Please",
    pubDate: "2027-01-12T17:00:00.000Z",
    endDate: "2027-02-09",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Sherbino",
    imageUrl: "https://localist-images.azureedge.net/photos/52236172073282/huge/134613035140f6c008febe657f2e7e23acc365e9.jpg"
  },
  {
    title: "Ridgway HS Boys Basketball vs. Telluride",
    link: "https://events.ourayridgwayevents.com/event/ridgway-hs-boys-basketball-vs-telluride",
    description: "Join us at the Ridgway Secondary Gym as the Ridgway High School Boys Basketball team takes on Telluride! Bring your friends and family, check out our concessions, and cheer on our athletes! Admission supports our athletic program and a great home crowd makes all the difference. Go Demons! Adults: $5 Seniors (65+): $3 Students: FREE Season Pass: $100 (good for the entire year) HS Boys Basketball Schedule",
    pubDate: "2027-01-12T22:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ridgway Secondary School",
    imageUrl: "https://localist-images.azureedge.net/photos/54471036324426/huge/fc6cf810c04892eebfbf5221c1cc88f3a93b0d8b.jpg"
  },
  {
    title: "Parks and Recreation Committee (PARC)",
    link: "https://events.ourayridgwayevents.com/event/parks-and-recreation-committee-parc",
    description: "The Parks and Recreation Committee (PARC) is made up of community members who volunteer their time to support and enhance recreational opportunities in Ouray. PARC organizes safe, family-friendly events that bring the community together. Events include Broomball, Cabin Fever Days, Dodgeball, Softball, and Game Night, among others. The committee works closely with local organizations, businesses, and other City committees to carry out its mission. Community partners include the Ouray Hot Springs Pool & Fitness Center, the Beautification Committee, and the Ouray School District. PARC also plays an important role in developing and implementing master plans for the City’s park system, helping ensure that Ouray’s parks and recreational spaces serve residents and visitors for years to come. Members of the public are welcome to attend these meetings. Meetings: PARC meets monthly on the first Tuesday at 6:00 p.m. …",
    pubDate: "2027-01-12T23:00:00.000Z",
    endDate: "2027-02-02",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ouray Community Center",
    imageUrl: "https://localist-images.azureedge.net/photos/51579968896083/huge/3675d004ddb2baf273430453088287837487e0f2.jpg"
  },
  {
    title: "2026 Sundance Short Film Tour",
    link: "https://events.ourayridgwayevents.com/event/2026-sundance-short-film-tour",
    description: "January 12, 2027 @ 6:00 pm – 7:30 pm Doors: 5:30 PM || Films: 6:00 PM || $15 General Admission / $9 Senior ***AUDIENCE ADVISORY: This production contains adult language and mature subject matter that may not be suitable for all audiences. ** The 2026 Sundance Film Festival Short Film Tour, presented by Ketel One Vodka, is a curated collection of six standout short films from this year’s Festival, including three Festival Award–winning titles. This 99-minute program offers a mix of stories that highlight bold perspectives and next-gen storytellers. The 2026 Sundance Film Festival Short Film Tour provides a curated glimpse into the Festival’s selections, highlighting the depth of narrative possibilities explored in the short film format. …",
    pubDate: "2027-01-13T01:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Sherbino",
    imageUrl: "https://localist-images.azureedge.net/photos/54729457505590/huge/03c0fc835349fc5adcacb6fe4e6d207f85be6df4.jpg"
  },
  {
    title: "2nd Annual AI Summit for Rural Communities: The Agentic Era: From Chatbots to Coworkers",
    link: "https://events.ourayridgwayevents.com/event/2nd-annual-ai-summit-for-rural-communities-the-agentic-era-from-chatbots-to-coworkers",
    description: "AI has entered the agentic era. Tools that once answered questions can now plan, act, and complete multi-step work. The Telluride Foundation and Telluride Science invite local leaders, business owners, nonprofits, and residents to explore what this shift means for how we live and work. AI strategist Tom Miaskiewicz, Katz Endowed Professor at Fort Lewis College, returns to lead the program. Day 1: The Agentic Era: From Chatbots to Coworkers Wednesday, January 13, 5:30 PM – 7:00 PM Learn how AI agents differ from chatbots, what today's tools can actually do, and which tasks to hand off at work and at home. Free and open to the public. Day 2: AI Business Sprint (Limited Space Available) Thursday, January 14, 10:00 AM – 4 PM A hands-on session where business owners use AI to tackle real problems. Interested in this Learning Cohort? Contact annemarie@telluridefoundation.org . …",
    pubDate: "2027-01-14T00:30:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Telluride Innovation Center",
    imageUrl: "https://localist-images.azureedge.net/photos/54666436224123/huge/8d9846577e2d270c90f8fe492802a102ef4f928e.jpg"
  },
  {
    title: "Ouray Economic Development Committee",
    link: "https://events.ourayridgwayevents.com/event/ouray-economic-development-committee",
    description: "The Ouray Economic Development Committee (OEDC) works as the liaison between the City and the local business community. This includes creating and implementing an Economic Development Plan and economic development incentives to best serve the business community and to align with programs that induce private investment enterprises and commerce. The committee also explores regional economic development efforts with the Town of Ridgway and Ouray County as well as is tasked with developing a Business Expansion and Retention (BEAR) program, participating in policy discussions and revisions to community planning documents, and making recommendations to the City Council about economic incentive requests.",
    pubDate: "2027-01-14T15:30:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ouray Community Center",
    imageUrl: "https://localist-images.azureedge.net/photos/52092297170097/huge/a4669339e18604293e5cc63dffd58e4d928eee49.jpg"
  },
  {
    title: "Community Meditation",
    link: "https://events.ourayridgwayevents.com/event/community-meditation-1981",
    description: "Join us for a peer-led meditation series at the Decker Community Room. We will focus on practices for navigating Ridgway's quiet winter solitude! Free and open to the public!",
    pubDate: "2027-01-15T01:30:00.000Z",
    endDate: "2027-01-29",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Decker Community Room",
    imageUrl: "https://localist-images.azureedge.net/photos/54631467293880/huge/1cc72a138254347665e87c2462345214a7784cfa.jpg"
  },
  {
    title: "An Evening with Emotional Rescue – A Rolling Stones Tribute Band",
    link: "https://events.ourayridgwayevents.com/event/an-evening-with-emotional-rescue-a-rolling-stones-tribute-band",
    description: "Doors at 7:00 PM || Show at 7:30 PM || Dancehall-style show with limited seating || Tickets: $28 advance / $32 day of show A limited number of reserved tables are available. General Admission tickets can be found below the venue diagram, while reserved tables can be selected by hovering over the diagram. Limited GA seating is available in the bar area. Let’s Get 2027 Rolling! We’re kicking off 2027 with a PARTY at the Sherbino! Join us on Friday, January 15, for Emotional Rescue, a high-energy Rolling Stones tribute band that brings the legendary music, swagger and spirit of the Stones to Ridgway, Colorado. Grab your friends, dust off your dancing shoes and get ready for an unforgettable night of rock ‘n’ roll! …",
    pubDate: "2027-01-16T02:30:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Sherbino",
    imageUrl: "https://localist-images.azureedge.net/photos/54729548836404/huge/92ad409d196f43754992f04d39c02b5e57290752.jpg"
  },
  {
    title: "Comedy Night @ The Wright",
    link: "https://events.ourayridgwayevents.com/event/comedy-night-the-wright",
    description: "WHEN? Sunday, January 17th, 2027 Doors at 6:00 pm• Show at 7:00 pm WHERE? Wright Opera House 472 Main St. Ouray, Colorado Tickets Here ABOUT THE COMEDIAN Max Meisel spent more than ten years in New York City as an actor. He took every acting class he could find, did improv, made sketches with friends, and did stand-up here and there. He auditioned constantly and booked very little. In 2020 he moved to Los Angeles hoping for a fresh start, and then the 2023 writers' strike brought everything to a stop. Once again he was an out-of-work actor waiting for the industry to give him permission. So he stopped waiting. Max was teaching group fitness classes in Santa Monica and helping run a monthly happy hour at a local bar, and one month he decided to put on a comedy show there instead. …",
    pubDate: "2027-01-18T01:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Wright Opera House",
    imageUrl: "https://localist-images.azureedge.net/photos/54736341109378/huge/5803571a590a64e1f621edff2ec4b8cd61b0506d.jpg"
  },
  {
    title: "Ridgway FUSE Creative Main Street Meeting",
    link: "https://events.ourayridgwayevents.com/event/ridgway-fuse-creative-main-street-meeting",
    description: "Ridgway FUSE, a Colorado Creative District & Main Street Program, nurtures the cultural and economic vitality of our community. A team of enthusiastic resident volunteers working in partnership with the Town's Community Initiatives Facilitator, the FUSE team provides energy and leadership to the fused Ridgway Creative District and Ridgway Main Street programs within the Town of Ridgway's Community Development department.",
    pubDate: "2027-01-20T00:30:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Decker Community Room",
    imageUrl: "https://localist-images.azureedge.net/photos/54694082876987/huge/50afbdf77bb9a579fa7106a08b0c5f9222024905.jpg"
  },
  {
    title: "Ridgway HS Boys Basketball vs. Dolores",
    link: "https://events.ourayridgwayevents.com/event/ridgway-hs-boys-basketball-vs-dolores",
    description: "Join us at the Ridgway Secondary Gym as the Ridgway High School Boys Basketball team takes on Dolores! Bring your friends and family, check out our concessions, and cheer on our athletes! Admission supports our athletic program and a great home crowd makes all the difference. Go Demons! Adults: $5 Seniors (65+): $3 Students: FREE Season Pass: $100 (good for the entire year) HS Boys Basketball Schedule",
    pubDate: "2027-01-23T18:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ridgway Secondary School",
    imageUrl: "https://localist-images.azureedge.net/photos/54471108905325/huge/4f27e206b0b18ddc50a86d8c8a3897b524416c95.jpg"
  },
  {
    title: "An Evening with The Fretliners",
    link: "https://events.ourayridgwayevents.com/event/an-evening-with-the-fretliners",
    description: "SATURDAY || Doors: 6:30 PM || Show: 7:00 PM || $30 Advance / $33 day of (if available) || A limited quantity of reserved tables will be available in advance. Setting: Open floor for dancing with some reserved tables toward the front + some GA seats near the bar Presented in partnership by The Sherbino with Pickin’ Productions About There is something happening between the mountains and the plains. A stirring in the dust. A song rising from the timber. Out of that landscape of grit and grace comes The Fretliners, a band carrying forward the oldest tradition in American music: telling the truth. You can call them Colorado’s next great acoustic act. You can point to their Telluride and RockyGrass New Artist wins. You can talk about their musicianship, their harmonies, or their ability to command a room. All of those things are true. …",
    pubDate: "2027-01-24T02:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Sherbino",
    imageUrl: "https://localist-images.azureedge.net/photos/54729646743357/huge/4c3bc9addb4b9d29cdc9103c31a4bf358e4812a2.jpg"
  },
  {
    title: "Pilates Workshop",
    link: "https://events.ourayridgwayevents.com/event/pilates-workshop",
    description: "PILATES WORKSHOP: BUILT FOR PROGRESS Why the Design of the Pilates Method Helps you Overcome “Why Can’t I Do [Insert Exercise] Yet?” Sunday, January 24 • 1-3 pm • Ridgway Pilates • $50 Who it's for: Pilates teachers who want a deeper understanding of why the method works, and dedicated clients who are ready to move beyond \"what\" and understand \"how\" and \"why.\" … Every Pilates practitioner has hit the wall: the exercise that stays just out of reach, the client who plateaus, the move that looks effortless on someone else. The answer usually isn't \"try harder\" or \"do more of that exercise.\" It's found in the method itself. Pilates was designed as a complete system, and each of its hallmarks does a specific job in helping the body progress. …",
    pubDate: "2027-01-24T20:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "",
    imageUrl: "https://localist-images.azureedge.net/photos/54597700780563/huge/047d65730afb0fa2d75059a936390319bfcd6eb1.jpg"
  },
  {
    title: "Visit Ridgway Community Workshop",
    link: "https://events.ourayridgwayevents.com/event/visit-ridgway-community-workshop",
    description: "In 2026, we worked together to develop Ridgway’s community-led marketing plan. In 2027, we’re putting it into action! We invite local business owners, artists, event organizers, nonprofit leaders, and anyone who helps shape the visitor experience in Ridgway to participate. Join the Town of Ridgway, the Ridgway Area Chamber of Commerce, and Destination by Design to explore what we learned about visitors in 2026 and build seasonal itineraries together. Bring ideas for how local businesses and community partners can work together to tell Ridgway’s story, encourage longer stays, and support local businesses year-round. Your ideas will help shape Visit Ridgway’s 2027 marketing campaigns. Co-hosted by the Town of Ridgway and the Ridgway Area Chamber of Commerce.",
    pubDate: "2027-01-26T18:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Decker Community Room",
    imageUrl: "https://localist-images.azureedge.net/photos/54755931936565/huge/c6f18c880a139e344ab2b48687a7d7d8b3d77192.jpg"
  },
  {
    title: "Ridgway HS Boys Basketball vs. Ouray",
    link: "https://events.ourayridgwayevents.com/event/ridgway-hs-boys-basketball-vs-ouray",
    description: "Join us at the Ridgway Secondary Gym as the Ridgway High School Boys Basketball team takes on Ouray! Bring your friends and family, check out our concessions, and cheer on our athletes! Admission supports our athletic program and a great home crowd makes all the difference. Go Demons! Adults: $5 Seniors (65+): $3 Students: FREE Season Pass: $100 (good for the entire year) HS Boys Basketball Schedule",
    pubDate: "2027-01-26T23:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ridgway Secondary School",
    imageUrl: "https://localist-images.azureedge.net/photos/54471130902529/huge/06fe1a28a7ffd2ffcc61ec42b7218a95f350a2dd.jpg"
  },
  {
    title: "Tourism Advisory Committee",
    link: "https://events.ourayridgwayevents.com/event/tourism-advisory-committee",
    description: "The Ouray Tourism Advisory Committee (TAC) represents a cross-section of the small businesses, nonprofits, and residents of Ouray. We educate ourselves about best practices in the tourism industry, tourism marketing, and the visitor experience. We gather input, plan, prioritize, measure, and advise the City of Ouray on the best actions to take related to the tourism industry in our community.",
    pubDate: "2027-01-27T00:30:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ouray Community Center",
    imageUrl: "https://localist-images.azureedge.net/photos/52092171660517/huge/0e628304026c92db25e8df01849c962ac902a3b4.jpg"
  },
  {
    title: "2027 Ouray Ice Festival",
    link: "https://events.ourayridgwayevents.com/event/2027-ouray-ice-festival",
    description: "Join us in Ouray, Colorado, for the 2027 Ouray Ice Festival from Jan. 28-31! Celebrate ice climbing and the community that makes it possible, with events at the Ouray Ice Park and around town. The festival includes climbing competitions, gear demos, and evening events, with plenty of time to climb and catch up with friends. Whether you’ve been coming for years or you’re joining us for the first time, we’d love to see you. Visit ourayicepark.com for festival updates, the schedule, and details about registration and ticketed events.",
    pubDate: "2027-01-28T07:00:00.000Z",
    endDate: "2027-01-31",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ouray Ice Park",
    imageUrl: "https://localist-images.azureedge.net/photos/54420179408462/huge/e8318871364a81e328284c5a145fbee8c18e7fc6.jpg"
  },
  {
    title: "Ridgway HS Boys Basketball vs. Nucla",
    link: "https://events.ourayridgwayevents.com/event/ridgway-hs-boys-basketball-vs-nucla",
    description: "Join us at the Ridgway Secondary Gym as the Ridgway High School Boys Basketball team takes on Nucla! Bring your friends and family, check out our concessions, and cheer on our athletes! Admission supports our athletic program and a great home crowd makes all the difference. Go Demons! Adults: $5 Seniors (65+): $3 Students: FREE Season Pass: $100 (good for the entire year) HS Boys Basketball Schedule",
    pubDate: "2027-01-30T18:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ridgway Secondary School",
    imageUrl: "https://localist-images.azureedge.net/photos/54471156063889/huge/6a5a2462bf08a166cd2ccfe4b121a051706d226b.jpg"
  },
  {
    title: "An Evening with Corey Harris",
    link: "https://events.ourayridgwayevents.com/event/an-evening-with-corey-harris",
    description: "FRIDAY|| Doors: 7:00 PM || Show: 7:30 PM || Tickets: $28 advance GA / $32 day of show || Seated Show || Reserved section seats $33, select the seat in the seating chart for reserved section, scroll down past the seating chart for GA tickets Presented in partnership by The Sherbino with Pickin’ Productions ABOUT: Experience an unforgettable evening of blues, roots music, and powerful storytelling as MacArthur “Genius Grant” recipient Corey Harris takes the stage at the Sherbino Theater. A masterful guitarist, soulful vocalist, and compelling songwriter, Corey Harris is one of the most distinctive voices in contemporary acoustic blues. His music reaches deep into the traditions of the Mississippi Delta while drawing inspiration from West African music, gospel, reggae, and the rich history of American roots music. …",
    pubDate: "2027-02-06T02:30:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "The Sherbino",
    imageUrl: "https://localist-images.azureedge.net/photos/54729710077723/huge/179ca3366ae5cf28acdad4c03812fc4dad5129fb.jpg"
  },
  {
    title: "Ridgway HS Boys Basketball vs. Dove Creek",
    link: "https://events.ourayridgwayevents.com/event/ridgway-hs-boys-basketball-vs-dove-creek",
    description: "Join us at the Ridgway Secondary Gym as the Ridgway High School Boys Basketball team takes on Dove Creek! Bring your friends and family, check out our concessions, and cheer on our athletes! Admission supports our athletic program and a great home crowd makes all the difference. Go Demons! Adults: $5 Seniors (65+): $3 Students: FREE Season Pass: $100 (good for the entire year) HS Boys Basketball Schedule",
    pubDate: "2027-02-06T18:00:00.000Z",
    source: "oray",
    sourceLabel: "Ouray Ridgway Calendar",
    category: "Community Event",
    location: "Ridgway Secondary School",
    imageUrl: "https://localist-images.azureedge.net/photos/54471176611639/huge/0c6b986117e853c750f71e4d972e50af373822fe.jpg"
  }
];

const NORWOOD_EVENTS = [
  {
    title: "Norwood Water Commission Meeting",
    link: "https://www.norwoodtown.com/2026-12-08-nwc-meeting",
    description: "",
    pubDate: "2026-12-08T12:00:00.000Z",
    source: "norwood",
    sourceLabel: "Town of Norwood",
    category: "Government Meeting",
    location: "Norwood, CO",
    imageUrl: ""
  },
  {
    title: "Board Of Trustees Meeting",
    link: "https://www.norwoodtown.com/2026-12-09-board-of-trustees-meeting",
    description: "",
    pubDate: "2026-12-09T12:00:00.000Z",
    source: "norwood",
    sourceLabel: "Town of Norwood",
    category: "Government Meeting",
    location: "Norwood, CO",
    imageUrl: ""
  },
  {
    title: "Norwood Sanitation District Meeting Canceled Rescheduled",
    link: "https://www.norwoodtown.com/2026-12-10-norwood-sanitation-district-meeting-canceled-rescheduled",
    description: "",
    pubDate: "2026-12-10T12:00:00.000Z",
    source: "norwood",
    sourceLabel: "Town of Norwood",
    category: "Government Meeting",
    location: "Norwood, CO",
    imageUrl: ""
  },
  {
    title: "Norwood Sanitation District Meeting",
    link: "https://www.norwoodtown.com/2026-12-14-norwood-sanitation-district-meeting-meeting",
    description: "",
    pubDate: "2026-12-14T12:00:00.000Z",
    source: "norwood",
    sourceLabel: "Town of Norwood",
    category: "Government Meeting",
    location: "Norwood, CO",
    imageUrl: ""
  },
  {
    title: "Closed For Christmas Day",
    link: "https://www.norwoodtown.com/2026-12-25-closed-for-christmas-day",
    description: "",
    pubDate: "2026-12-25T12:00:00.000Z",
    source: "norwood",
    sourceLabel: "Town of Norwood",
    category: "Town Closure",
    location: "Norwood, CO",
    imageUrl: ""
  }
];

const MOUNTAIN_VILLAGE_EVENTS = [
  {
    title: "Movies Under the Stars",
    link: "https://townofmountainvillage.com/explore/events/all-events/movies-under-the-stars/",
    description: "Movies Under the Stars returns to the Conference Center Plaza this summer, running every Saturday at dusk from June 13 through August 15. New this year,",
    pubDate: "2026-12-12T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/35410/mus_social_1200x628_2026.png"
  },
  {
    title: "Mind Blown Telluride",
    link: "https://townofmountainvillage.com/explore/events/all-events/mind-blown-telluride-7/",
    description: "Magician Ty Gallenbeck presents Mind Blown Telluride. Since 2016 this highly acclaimed show has become a favorite of locals, tourist and celebrities.",
    pubDate: "2026-12-12T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/49016/mountain_village_website.jpg"
  },
  {
    title: "Après at 9,545 with SUBSHIFT with Snuffy",
    link: "https://townofmountainvillage.com/explore/events/all-events/apres-at-9-545/",
    description: "Après at 9,545 is back at Mountain Lodge in Telluride, Colorado: five Saturdays this winter on the pool deck, 9,545 feet up in Mountain Village,",
    pubDate: "2026-12-12T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/50245/apres-at-9545-dec12-2160x1080.jpg"
  },
  {
    title: "Eco- Grief Workshop: Between Grief & Gratitude, Where Love & Loss Meet in a Changing World",
    link: "https://townofmountainvillage.com/explore/events/all-events/eco-grief-workshop-between-grief-gratitude-where-love-loss-meet-in-a-changing-world/",
    description: "Join Lauren Norton of Through the Woods Doula, Mollie Theis of EcoAction Partners and the Wilkinson Public Library for a four-",
    pubDate: "2026-12-15T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/49601/between_grief_gratitude_web_16_x_9_in.png"
  },
  {
    title: "Telluride Backcountry Film Festival",
    link: "https://townofmountainvillage.com/explore/events/all-events/telluride-backcountry-film-festival-1/",
    description: "Join Sheep Mountain Alliance for an evening celebrating human-powered adventure, winter storytelling, and public lands advocacy!",
    pubDate: "2026-12-15T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/50264/1920_x_1005_px_cover_centered.jpg"
  },
  {
    title: "Live Music at Mountain Lodge",
    link: "https://townofmountainvillage.com/explore/events/all-events/live-music-at-mountain-lodge/",
    description: "Live music all winter at Mountain Lodge Telluride in Mountain Village. Local acts play the Après Lounge from 4 to 7 p.m. most Thursdays,",
    pubDate: "2026-12-17T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/50249/alloy-live-music-1800x900.jpg"
  },
  {
    title: "The Land Can&#039;t Wait: An Evening with Bears Ears Partnership",
    link: "https://townofmountainvillage.com/explore/events/all-events/the-land-cant-wait-an-evening-with-bears-ears-partnership/",
    description: "Join Patagonia Telluride, Bears Ears Partnership, and Visit With Respect for an evening of appreciation for Bears Ears National Monument. Together,",
    pubDate: "2026-12-18T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/50377/bears_ears_flyer_1.png"
  },
  {
    title: "Movies Under the Stars",
    link: "https://townofmountainvillage.com/explore/events/all-events/movies-under-the-stars/",
    description: "Movies Under the Stars returns to the Conference Center Plaza this summer, running every Saturday at dusk from June 13 through August 15. New this year,",
    pubDate: "2026-12-19T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/35410/mus_social_1200x628_2026.png"
  },
  {
    title: "Mind Blown Telluride",
    link: "https://townofmountainvillage.com/explore/events/all-events/mind-blown-telluride-7/",
    description: "Magician Ty Gallenbeck presents Mind Blown Telluride. Since 2016 this highly acclaimed show has become a favorite of locals, tourist and celebrities.",
    pubDate: "2026-12-19T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/49016/mountain_village_website.jpg"
  },
  {
    title: "Mind Blown Telluride: Magic with Ty Gallenbeck",
    link: "https://townofmountainvillage.com/explore/events/all-events/mind-blown-telluride-magic-with-ty-gallenbeck/",
    description: "Mind Blown Telluride: magician Ty Gallenbeck's close-up magic show at Mountain Lodge Telluride in Mountain Village. Shows run most Friday and Saturday nights",
    pubDate: "2026-12-19T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/50161/mind-blown-listing-2200x1100.jpg"
  },
  {
    title: "The Very Merry Market",
    link: "https://townofmountainvillage.com/explore/events/all-events/the-very-merry-market/",
    description: "Celebrate the season at The Very Merry Market — a cozy, one-day holiday makers’ market inside the Telluride Conference Center. Discover one-of-a-kind,",
    pubDate: "2026-12-22T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/47492/tmv_merry-market_1800x900_1.png"
  },
  {
    title: "Eco- Grief Workshop: Between Grief & Gratitude, Where Love & Loss Meet in a Changing World",
    link: "https://townofmountainvillage.com/explore/events/all-events/eco-grief-workshop-between-grief-gratitude-where-love-loss-meet-in-a-changing-world/",
    description: "Join Lauren Norton of Through the Woods Doula, Mollie Theis of EcoAction Partners and the Wilkinson Public Library for a four-",
    pubDate: "2026-12-22T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/49601/between_grief_gratitude_web_16_x_9_in.png"
  },
  {
    title: "Live Music at Mountain Lodge",
    link: "https://townofmountainvillage.com/explore/events/all-events/live-music-at-mountain-lodge/",
    description: "Live music all winter at Mountain Lodge Telluride in Mountain Village. Local acts play the Après Lounge from 4 to 7 p.m. most Thursdays,",
    pubDate: "2026-12-24T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/50249/alloy-live-music-1800x900.jpg"
  },
  {
    title: "Christmas Day Buffet at Alloy Kitchen",
    link: "https://townofmountainvillage.com/explore/events/all-events/christmas-day-buffet-at-alloy-kitchen/",
    description: "Christmas Day buffet at Alloy Kitchen in Mountain Lodge Telluride, Mountain Village, on Friday, December 25, from 3 to 7 PM. $85 for adults,",
    pubDate: "2026-12-25T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/50175/lodge-winter-2200x1100-4.jpg"
  },
  {
    title: "Movies Under the Stars",
    link: "https://townofmountainvillage.com/explore/events/all-events/movies-under-the-stars/",
    description: "Movies Under the Stars returns to the Conference Center Plaza this summer, running every Saturday at dusk from June 13 through August 15. New this year,",
    pubDate: "2026-12-26T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/35410/mus_social_1200x628_2026.png"
  },
  {
    title: "Mind Blown Telluride",
    link: "https://townofmountainvillage.com/explore/events/all-events/mind-blown-telluride-7/",
    description: "Magician Ty Gallenbeck presents Mind Blown Telluride. Since 2016 this highly acclaimed show has become a favorite of locals, tourist and celebrities.",
    pubDate: "2026-12-26T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/49016/mountain_village_website.jpg"
  },
  {
    title: "Eco- Grief Workshop: Between Grief & Gratitude, Where Love & Loss Meet in a Changing World",
    link: "https://townofmountainvillage.com/explore/events/all-events/eco-grief-workshop-between-grief-gratitude-where-love-loss-meet-in-a-changing-world/",
    description: "Join Lauren Norton of Through the Woods Doula, Mollie Theis of EcoAction Partners and the Wilkinson Public Library for a four-",
    pubDate: "2026-12-29T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/49601/between_grief_gratitude_web_16_x_9_in.png"
  },
  {
    title: "New Year’s Eve Fireworks",
    link: "https://townofmountainvillage.com/explore/events/all-events/new-years-eve-torchlight-parade/",
    description: "Ring in 2026 with fireworks from the Lift 4 area at 6:30 p.m. Fireworks are best viewed from the Mountain Village Center.",
    pubDate: "2026-12-31T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/27572/torchlight_parade.jpg"
  },
  {
    title: "Live Music at Mountain Lodge",
    link: "https://townofmountainvillage.com/explore/events/all-events/live-music-at-mountain-lodge/",
    description: "Live music all winter at Mountain Lodge Telluride in Mountain Village. Local acts play the Après Lounge from 4 to 7 p.m. most Thursdays,",
    pubDate: "2026-12-31T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/50249/alloy-live-music-1800x900.jpg"
  },
  {
    title: "Movies Under the Stars",
    link: "https://townofmountainvillage.com/explore/events/all-events/movies-under-the-stars/",
    description: "Movies Under the Stars returns to the Conference Center Plaza this summer, running every Saturday at dusk from June 13 through August 15. New this year,",
    pubDate: "2027-01-02T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/35410/mus_social_1200x628_2026.png"
  },
  {
    title: "Mind Blown Telluride",
    link: "https://townofmountainvillage.com/explore/events/all-events/mind-blown-telluride-7/",
    description: "Magician Ty Gallenbeck presents Mind Blown Telluride. Since 2016 this highly acclaimed show has become a favorite of locals, tourist and celebrities.",
    pubDate: "2027-01-02T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/49016/mountain_village_website.jpg"
  },
  {
    title: "Eco- Grief Workshop: Between Grief & Gratitude, Where Love & Loss Meet in a Changing World",
    link: "https://townofmountainvillage.com/explore/events/all-events/eco-grief-workshop-between-grief-gratitude-where-love-loss-meet-in-a-changing-world/",
    description: "Join Lauren Norton of Through the Woods Doula, Mollie Theis of EcoAction Partners and the Wilkinson Public Library for a four-",
    pubDate: "2027-01-05T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/49601/between_grief_gratitude_web_16_x_9_in.png"
  },
  {
    title: "Design Review Board Meeting January 2027",
    link: "https://townofmountainvillage.com/explore/events/all-events/january-design-review-board-meeting/",
    description: "The Mountain Village Design Review Board meets for its monthly meeting. Meeting material is typically posted on the Friday before a scheduled meeting.",
    pubDate: "2027-01-07T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/31709/drb-event-new.png"
  },
  {
    title: "Live Music at Mountain Lodge",
    link: "https://townofmountainvillage.com/explore/events/all-events/live-music-at-mountain-lodge/",
    description: "Live music all winter at Mountain Lodge Telluride in Mountain Village. Local acts play the Après Lounge from 4 to 7 p.m. most Thursdays,",
    pubDate: "2027-01-07T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/50249/alloy-live-music-1800x900.jpg"
  },
  {
    title: "Movies Under the Stars",
    link: "https://townofmountainvillage.com/explore/events/all-events/movies-under-the-stars/",
    description: "Movies Under the Stars returns to the Conference Center Plaza this summer, running every Saturday at dusk from June 13 through August 15. New this year,",
    pubDate: "2027-01-09T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/35410/mus_social_1200x628_2026.png"
  },
  {
    title: "Mind Blown Telluride",
    link: "https://townofmountainvillage.com/explore/events/all-events/mind-blown-telluride-7/",
    description: "Magician Ty Gallenbeck presents Mind Blown Telluride. Since 2016 this highly acclaimed show has become a favorite of locals, tourist and celebrities.",
    pubDate: "2027-01-09T12:00:00.000Z",
    source: "mv",
    sourceLabel: "Mountain Village",
    category: "Community Event",
    location: "Mountain Village, CO",
    imageUrl: "https://townofmountainvillage.com/site/assets/files/49016/mountain_village_website.jpg"
  }
];

const TELLURIDE_COM_EVENTS = [
  {
    title: "Gondola Closed for Maintenance",
    link: "https://www.telluride.com/event/gondola-closes-for-maintenance/",
    description: "The gondola will be closed for maintenance starting October 26 and will re-open for winter at 6:30 a.m. on November 20, …",
    pubDate: "2026-10-26",
    endDate: "2027-05-20",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/45301/i-5fmsgs6-5k-2100x1400-d6f22d2a-6109-408c-9f35-051a33841613.800x533.webp"
  },
  {
    title: "Free Wine Tasting",
    link: "https://www.telluride.com/event/free-wine-tasting/",
    description: "Join the Mountain Village Wine Merchant every Wednesday for a free wine tasting of three different wines.",
    pubDate: "2026-11-25",
    endDate: "2027-03-31",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/46449/mvwmplanetpic2.800x533.webp"
  },
  {
    title: "Live Music at Mountain Lodge",
    link: "https://www.telluride.com/event/live-music-at-alloy-kitchen/",
    description: "Live music all winter at Mountain Lodge Telluride in Mountain Village. Local acts play the Après Lounge from 4 to 7 …",
    pubDate: "2026-11-26",
    endDate: "2027-04-05",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/62862/lodge-winter-2200x1237-6.800x533.webp"
  },
  {
    title: "Mind Blown",
    link: "https://www.telluride.com/event/mind-blown/",
    description: "Magician Ty Gallenbeck presents Mind Blown Telluride. Since 2016 this highly acclaimed show has become a favorite of …",
    pubDate: "2026-11-27",
    endDate: "2027-03-27",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/36321/couch_1600x900.800x533.webp"
  },
  {
    title: "Free Open Skate",
    link: "https://www.telluride.com/event/free-open-skate/",
    description: "Lace up your skates, Telluride! Free Open Skate is back at Hanley Rink in Town Park for the 2026-27 winter season, …",
    pubDate: "2026-11-28",
    endDate: "2027-02-27",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64458/tdp4468.800x533.webp"
  },
  {
    title: "Free Tasting",
    link: "https://www.telluride.com/event/free-tasting-at-telluride-wine-merchant/",
    description: "Free tasting every Thursday from 4-6pm. The theme of the tasting will vary from different seasonal selections in wine, …",
    pubDate: "2026-12-03",
    endDate: "2027-04-01",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/62697/screenshot_2026-06-03_at_1_50_16_pm.800x533.webp"
  },
  {
    title: "Telluride Art Walk",
    link: "https://www.telluride.com/event/telluride-art-walk/",
    description: "The Telluride Art Walk is a lively monthly celebration of art, community, and creativity in downtown Telluride and …",
    pubDate: "2026-12-09",
    endDate: "2027-05-28",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/36708/download_2.800x533.webp"
  },
  {
    title: "Secret Sips at The National",
    link: "https://www.telluride.com/event/secret-sips-at-the-national/",
    description: "It is the final week of Secret Sips. After December 19th, it’s off the books. Follow @nationaltelluride on Instagram, …",
    pubDate: "2026-12-10",
    endDate: "2026-12-20",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64691/national_content_calendar_december.800x533.webp"
  },
  {
    title: "Telluride Gold Kings",
    link: "https://www.telluride.com/event/telluride-gold-kings/",
    description: "The Telluride Gold Kings play at the Sheridan Historic Bar from 6pm to 8pm. Free admission.",
    pubDate: "2026-12-10",
    endDate: "2026-12-17",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/58285/download_9.800x533.webp"
  },
  {
    title: "Telluride Ski Resort Opening Day 2026",
    link: "https://www.telluride.com/event/telluride-ski-resort-opening-day/",
    description: "Telluride Ski Resort has pushed its opening to Friday, December 11. Join us for opening weekend with plenty to do on …",
    pubDate: "2026-12-11",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/42692/telluride_skier.800x533.webp"
  },
  {
    title: "WinterSing!",
    link: "https://www.telluride.com/event/telluride-choral-society-wintersing/",
    description: "Telluride Choral Society's annual celebration of Holiday music featuring the Telluride adult Chorale and Youth Choir. A …",
    pubDate: "2026-12-11",
    endDate: "2026-12-13",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/45744/download_7.800x533.webp"
  },
  {
    title: "Easy Jim",
    link: "https://www.telluride.com/event/easy-jim/",
    description: "“Settle back, easy Jim…” The iconic lyric from Robert Hunter’s Althea captured the spirit of the band when it …",
    pubDate: "2026-12-11",
    endDate: "2027-03-13",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/52961/easy_jim_gotoheaven_eventbrite-ezgif_com-webp-to-jpg-converter.800x533.webp"
  },
  {
    title: "Warren Miller&#039;s \"Days Off\"",
    link: "https://www.telluride.com/event/warren-millers-days-off/",
    description: "Celebrate the season with Warren Miller’s 77th annual ski and snowboard film, Days Off, coming to the Sheridan Opera …",
    pubDate: "2026-12-11",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/63712/1789488966-daysoff.800x533.webp"
  },
  {
    title: "Mountain Village Holiday Prelude",
    link: "https://www.telluride.com/event/mountain-village-holiday-prelude/",
    description: "Mountain Village will once again be transformed into the North Pole for this year’s Holiday Prelude celebration on …",
    pubDate: "2026-12-12",
    endDate: "2026-12-14",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/35913/holidayprelude-103.800x533.webp"
  },
  {
    title: "Après at 9,545",
    link: "https://www.telluride.com/event/apres-at-9-545/",
    description: "Après at 9,545 kicks off the winter on the pool deck at Mountain Lodge Telluride, 9,545 feet up in Mountain Village. …",
    pubDate: "2026-12-12",
    endDate: "2027-04-03",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64198/lodge-winter-2200x1237.800x533.webp"
  },
  {
    title: "Palm Art Dance Presents: Neverland",
    link: "https://www.telluride.com/event/palm-art-dance-presents-neverland/",
    description: "Palm Arts Dance presents Neverland at the Michael D. Palm Theatre. From age three to eighteen, this performance will …",
    pubDate: "2026-12-12",
    endDate: "2026-12-14",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64374/neverland_2026_pr_image_4_93_x_3_87_in.800x533.webp"
  },
  {
    title: "Backcountry Mingle",
    link: "https://www.telluride.com/event/backcountry-mingle/",
    description: "Looking for someone to skin up with this winter? Join the Telluride Mountain Club and Christy Sports for an evening of …",
    pubDate: "2026-12-15",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64563/backcountry_mingle_poster.800x533.webp"
  },
  {
    title: "Telluride Backcountry Film Festival",
    link: "https://www.telluride.com/event/telluride-backcountry-film-festival/",
    description: "Join Sheep Mountain Alliance for an evening celebrating human-powered adventure, winter storytelling, and public lands …",
    pubDate: "2026-12-15",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/61598/1920_x_1005_px_cover_centered.800x533.webp"
  },
  {
    title: "Wild Love Tigress",
    link: "https://www.telluride.com/event/wild-love-tigress/",
    description: "An explosive funk band complete with horns, backing singers and the full spectrum of hairstyles, Wild Love Tigress …",
    pubDate: "2026-12-17",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64416/screenshot_2026-11-19_at_2_55_27_pm.800x533.webp"
  },
  {
    title: "Elf the Musical",
    link: "https://www.telluride.com/event/elf-the-musical/",
    description: "Buddy, an orphan, mistakenly crawls into Santa’s bag and is transported to the North Pole. To find his father, Buddy …",
    pubDate: "2026-12-17",
    endDate: "2026-12-25",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/63709/12.800x533.webp"
  },
  {
    title: "The Land Can&#039;t Wait: An Evening with Bears Ears Partnership",
    link: "https://www.telluride.com/event/the-land-cant-wait-an-evening-with-bears-ears-partnership/",
    description: "Join Patagonia Telluride, Bears Ears Partnership, and Visit With Respect for an evening of appreciation for Bears Ears …",
    pubDate: "2026-12-18",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64645/bears_ears_flyer.800x533.webp"
  },
  {
    title: "From Mozart to Piazzolla",
    link: "https://www.telluride.com/event/from-mozart-to-piazzolla-an-evening-of-piano-and-violin/",
    description: "Piano and violin recital with works by Mozart, Villa-Lobos, Elgar and more.",
    pubDate: "2026-12-20",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64568/a8a275ec-7da3-426d-a800-9182ae3a0005.800x533.webp"
  },
  {
    title: "The Very Merry Market",
    link: "https://www.telluride.com/event/the-very-merry-market/",
    description: "Celebrate the season at The Very Merry Market - a cozy, one-day holiday makers’ market inside the Telluride …",
    pubDate: "2026-12-22",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/60167/website_event_header_image_2000x1000.800x533.webp"
  },
  {
    title: "Christmas Eve Worship Service",
    link: "https://www.telluride.com/event/christmas-eve-worship-service/",
    description: "All are welcome for a Christmas Eve Worship Service with the Alpine Chapel.",
    pubDate: "2026-12-24",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64741/img_2367.800x533.webp"
  },
  {
    title: "Christmas Eve Torchlight Parade",
    link: "https://www.telluride.com/event/christmas-eve-torchlight-parade/",
    description: "The Christmas Eve Torchlight Parade will start at the top of the Gondola and head down into the Town of Telluride. …",
    pubDate: "2026-12-24",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/43838/img_0715_rb-2100x1335-500d5271-0938-4018-a4ed-fd9c1cfeb5de.800x533.webp"
  },
  {
    title: "Christmas Day Buffet",
    link: "https://www.telluride.com/event/christmas-day-buffet-at-alloy-kitchen/",
    description: "Christmas Day buffet at Alloy Kitchen in Mountain Lodge Telluride, Mountain Village, on Friday, December 25, from 3 to …",
    pubDate: "2026-12-25",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64201/maddyb-2026-alloy-women-toast-wide-6ab42305e0333.800x533.webp"
  },
  {
    title: "Holiday Programming",
    link: "https://www.telluride.com/event/holiday-programming/",
    description: "Back by popular demand, the Telluride Mountain Village Owners Association (TMVOA) is bringing six days of holiday magic …",
    pubDate: "2026-12-26",
    endDate: "2027-01-01",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64634/bb78c058-5455-cdfe-20aa-acbfede1a7f0-7ea79a6151ce3151.800x533.webp"
  },
  {
    title: "Sheridan Arts Foundation Holiday Rewind: A Tribute Concert Series",
    link: "https://www.telluride.com/event/sheridan-arts-foundation-holiday-concert-series/",
    description: "Join the Sheridan Arts Foundation for five nights of world-class entertainment at the historic Sheridan Opera House. …",
    pubDate: "2026-12-26",
    endDate: "2027-01-03",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/49719/sheridan-opera-house.800x533.webp"
  },
  {
    title: "Tease the Season: A Holiday Burlesque",
    link: "https://www.telluride.com/event/tease-the-season-a-holiday-burlesque/",
    description: "Join the Telluride Theatre at the Sheridan Opera House for Tease the Season, a Holiday Burlesque. It's a special night …",
    pubDate: "2026-12-26",
    endDate: "2026-12-28",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/55819/holidayburlesque2025_hero_1920x1080-min.800x533.webp"
  },
  {
    title: "Roy Rivers: A John Denver Tribute",
    link: "https://www.telluride.com/event/roy-rivers-a-john-denver-tribute/",
    description: "Roy Rivers has spent a lifetime following the thread that first drew him to music: songs with heart, melody, and a …",
    pubDate: "2026-12-28",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/63690/screenshot_2026-10-01_at_12_48_31_pm.800x533.webp"
  },
  {
    title: "Karl Denson&#039;s Afro Sonic",
    link: "https://www.telluride.com/event/karl-densons-afro-sonic/",
    description: "For almost four decades, Karl Denson has been one of American music’s most in-demand horn players and bandleaders — …",
    pubDate: "2026-12-29",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/63693/karl-denson-pic-2026.800x533.webp"
  },
  {
    title: "Sabotage: A Beastie Boys Tribute",
    link: "https://www.telluride.com/event/sabotage-a-beastie-boys-tribute/",
    description: "Get ready to fight for your right to party. Sabotage brings the legendary sound, attitude, and high-energy chaos of …",
    pubDate: "2026-12-30",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/63696/sabotage_-_sheridan_opera_house_2.800x533.webp"
  },
  {
    title: "New Year&#039;s Eve Torchlight Parade & Fireworks",
    link: "https://www.telluride.com/event/new-years-eve-torchlight-parade-fireworks/",
    description: "Watch as Telluride Ski and Snowboard School instructors meander down the mountain with torches to light up the …",
    pubDate: "2026-12-31",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/43841/torch2-2100x1400-0321debd-b521-4a85-89e7-ae7e6aba206f.800x533.webp"
  },
  {
    title: "Countdown to 2027",
    link: "https://www.telluride.com/event/countdown-to-2027/",
    description: "The Town of Telluride invites residents and visitors to celebrate New Year's Eve with a community-wide celebration on …",
    pubDate: "2026-12-31",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/51024/elisha-terada-_b4ppn1ssgw-unsplash.800x533.webp"
  },
  {
    title: "Mascolo",
    link: "https://www.telluride.com/event/mascolo/",
    description: "Mascolo is a French-American vocalist, multi-instrumentalist, and producer.\n\nHis signature sound is crafted from a mix …",
    pubDate: "2026-12-31",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64422/screenshot_2026-11-19_at_2_59_01_pm.800x533.webp"
  },
  {
    title: "Sixtiesmania",
    link: "https://www.telluride.com/event/sixtiesmania/",
    description: "Rewind to the ’60s! Break out the mod dresses, go-go boots, velvet sport coats and big hair.\n\nRing in 2027 at a …",
    pubDate: "2026-12-31",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/63699/soh_photo_1.800x533.webp"
  },
  {
    title: "Falco & Book Play Jerry Garcia",
    link: "https://www.telluride.com/event/falco-book-play-jerry-garcia/",
    description: "Rewind to the ’60s! Break out the mod dresses, go-go boots, velvet sport coats and big hair.\n\nRing in 2027 at a …",
    pubDate: "2027-01-02",
    endDate: "2027-01-04",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/63702/falcobookportwashington-19.800x533.webp"
  },
  {
    title: "The Stews",
    link: "https://www.telluride.com/event/the-stews/",
    description: "TMVOA is bringing even more live music to Mountain Village this winter with three special Tips Up bonus shows! The …",
    pubDate: "2027-01-05",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64588/screenshot_2026-12-03_at_11_44_38_am.800x533.webp"
  },
  {
    title: "Augment Music at the SHOW Bar",
    link: "https://www.telluride.com/event/augment-music-at-the-show-bar/",
    description: "The Sheridan Arts Foundation is teaming up with Augment Music to present four free evenings of live music at SHOW Bar …",
    pubDate: "2027-01-05",
    endDate: "2027-03-30",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64385/augment-at-show-bar-1.800x533.webp"
  },
  {
    title: "Reel Talk: Sustainable Seafood and Healthy Oceans with Chef Jordan Rubin",
    link: "https://www.telluride.com/event/reel-talk-sustainable-seafood-and-healthy-oceans-with-chef-jordan-rubin/",
    description: "Join Telluride Foundation & Telluride Science for an evening with Chef Jordan Rubin of Portland, Maine. He is the …",
    pubDate: "2027-01-07",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64771/tuna0107_2200x1237.800x533.webp"
  },
  {
    title: "Teton Gravity Research&#039;s \"Actually, It Is Rocket Science\"",
    link: "https://www.telluride.com/event/teton-gravity-researchs-actually-it-is-rocket-science/",
    description: "Actually, It Is Rocket Science is a tongue-in-cheek look at the seemingly reckless abandon that many of the world’s …",
    pubDate: "2027-01-08",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/63796/screenshot-2026-10-12-at-10_30_44-am.800x533.webp"
  },
  {
    title: "2nd Annual AI Summit for Rural Communities: The Agentic Era: From Chatbots to Coworkers",
    link: "https://www.telluride.com/event/2nd-annual-ai-summit-for-rural-communities-the-agentic-era-from-chatbots-to-coworkers/",
    description: "AI has entered the agentic era. Tools that once answered questions can now plan, act, and complete multi-step work. The …",
    pubDate: "2027-01-13",
    endDate: "2027-01-15",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64537/ai_telluride_com.800x533.webp"
  },
  {
    title: "Tips Up Fri-Yay",
    link: "https://www.telluride.com/event/tips-up-fri-yay/",
    description: "Head to Mountain Village for Tips-Up FriYAY, an après ski music series held every Friday in Heritage Plaza. Think live …",
    pubDate: "2027-01-15",
    endDate: "2027-03-26",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/61382/visittelluridebanner.800x533.webp"
  },
  {
    title: "The Lone Bellow",
    link: "https://www.telluride.com/event/the-lone-bellow/",
    description: "With their upcoming sixth studio album, “What A Time To Be Alive” , The Lone Bellow embarks on a bold new chapter …",
    pubDate: "2027-01-19",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/63802/the-lone-bellow-ezgif_com-webp-to-jpg-converter.800x533.webp"
  },
  {
    title: "Let’s Make It Snow: Can We Engineer a Better Water Future?",
    link: "https://www.telluride.com/event/lets-make-it-snow-can-we-engineer-a-better-water-future/",
    description: "Snowpack is the West’s water bank, feeding our rivers, ranches, ski economy and communities downstream. As winters …",
    pubDate: "2027-01-20",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64626/rainmaker_telluride_com.800x533.webp"
  },
  {
    title: "Community Concert",
    link: "https://www.telluride.com/event/community-concert/",
    description: "A fun and free chamber music series featuring talented local musicians. These concerts will appeal to both first time …",
    pubDate: "2027-01-21",
    endDate: "2027-03-25",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/60285/ezgif-img_9713.800x533.webp"
  },
  {
    title: "Local Rock Night With Sister Sabbath & Chrome Velvet",
    link: "https://www.telluride.com/event/local-rock-night-with-sister-sabbath-chrome-velvet/",
    description: "Get ready for a night of pure, unapologetic rock and roll! Two local bands, one stage, and an evening dedicated to the …",
    pubDate: "2027-01-21",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64378/local_rock_night.800x533.webp"
  },
  {
    title: "Atlas Radio",
    link: "https://www.telluride.com/event/atlas-radio/",
    description: "Led by guitarist Blake Beitzel, Atlas Radio is a funk-forward jam band based in Denver, CO. Atlas Radio often combines …",
    pubDate: "2027-01-24",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64426/screenshot_2026-11-19_at_3_03_34_pm.800x533.webp"
  },
  {
    title: "John Craigie & the Bones of J.R. Jones",
    link: "https://www.telluride.com/event/john-craigie-the-bones-of-j.r-jones/",
    description: "Singer-songwriter John Craigie brings his signature blend of folk, Americana and sharp-witted storytelling, joined by …",
    pubDate: "2027-01-24",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/63773/john_craigie.800x533.webp"
  },
  {
    title: "Dogs in a Pile",
    link: "https://www.telluride.com/event/dogs-in-a-pile/",
    description: "Something organic has been blooming from Asbury Park, New Jersey, and is now making its way around the world. Dogs In A …",
    pubDate: "2027-01-26",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/63805/screenshot_2026-10-13_at_4_07_42_pm.800x533.webp"
  },
  {
    title: "Chill With Chamber Music",
    link: "https://www.telluride.com/event/chill-with-chamber-music/",
    description: "This winter, Telluride Chamber Music is once again bringing music to the West End of our county with Community Concerts …",
    pubDate: "2027-01-28",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/58269/ezgif-community-concert-6.800x533.webp"
  },
  {
    title: "KOTO Lip Sync Contest",
    link: "https://www.telluride.com/event/koto-lip-sync-contest/",
    description: "Local radio station KOTO presents the Annual KOTO Lip Sync Contest at the historic Sheridan Opera House.",
    pubDate: "2027-01-30",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/43998/142305303_5020736287998688_2446105765743191808_n.800x533.webp"
  },
  {
    title: "Brainstory",
    link: "https://www.telluride.com/event/brainstory/",
    description: "Based in L.A. but hailing from the Inland Empire's own Rialto, CA, two-thirds of Brainstory, Kevin and Tony Martin are …",
    pubDate: "2027-02-02",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64430/screenshot_2026-11-19_at_3_05_08_pm.800x533.webp"
  },
  {
    title: "Stewart Goodyear",
    link: "https://www.telluride.com/event/stewart-goodyear/",
    description: "One of the acclaimed pianists of this generation will perform a beautiful program of Beethoven, Ravel and Gershwin’s …",
    pubDate: "2027-02-03",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/64119/ezgif-stewart-goodyear-1.800x533.webp"
  },
  {
    title: "Hadestown",
    link: "https://www.telluride.com/event/hadestown/",
    description: "This intriguing and beautiful folk opera delivers a deeply resonant and defiantly hopeful theatrical experience. …",
    pubDate: "2027-02-05",
    endDate: "2027-02-08",
    source: "telluride-com",
    sourceLabel: "Telluride.com",
    category: "Community Event",
    location: "Telluride, CO",
    imageUrl: "https://www.telluride.com/site/assets/files/63799/hadestown-telluride.800x533.webp"
  }
];

const PAPER_LOGOS = {
  ttimes: {
    name: 'The Telluride Times',
    img: 'https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/custom/image/2313c0ad-ec4f-49ac-a039-903e08c87a91.jpg',
    url: 'https://www.telluridenews.com/news/legals/article_098f3ce9-59f7-4232-9cfb-c60ee8c3cac0.html'
  },
  ttimes_mar12: {
    name: 'The Telluride Times',
    img: 'https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/custom/image/2313c0ad-ec4f-49ac-a039-903e08c87a91.jpg',
    url: 'https://www.telluridenews.com/news/legals/article_f5335947-f1c5-4d4e-8ab7-3b50a58ab55f.html'
  },
  ttimes_mar5: {
    name: 'The Telluride Times',
    img: 'https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/custom/image/2313c0ad-ec4f-49ac-a039-903e08c87a91.jpg',
    url: 'https://www.telluridenews.com/news/legals/article_d3d895fe-19d3-4c6f-89f2-0f6ac32f19b5.html'
  },
  npost: {
    name: 'The Norwood Post',
    img: '',
    svg: '<svg viewBox="0 0 90 14" style="height:13px;width:auto;"><text x="0" y="12" font-family="Georgia,serif" font-weight="bold" font-size="12" fill="#222">The Norwood Post</text></svg>',
    url: 'https://www.telluridenews.com/norwood_post/legals/article_c23ef3df-a055-4ff6-ba7a-f277ef70197b.html'
  },
  ttimes_mar26: {
    name: 'The Telluride Times',
    img: 'https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/custom/image/2313c0ad-ec4f-49ac-a039-903e08c87a91.jpg',
    url: 'https://www.telluridenews.com/news/legals/article_aa40e482-7008-4eda-9975-91e506726631.html'
  },
  ttimes_apr2: {
    name: 'The Telluride Times',
    img: 'https://bloximages.chicago2.vip.townnews.com/telluridenews.com/content/tncms/custom/image/2313c0ad-ec4f-49ac-a039-903e08c87a91.jpg',
    url: 'https://www.telluridenews.com/news/legals/article_aec96dee-01bf-4370-b831-16a17257d9ff.html'
  },
  county_web: {
    name: 'San Miguel County',
    img: 'https://www.sanmiguelcountyco.gov/ImageRepository/Document?documentID=12524',
    url: 'https://www.sanmiguelcountyco.gov/CivicAlerts.aspx'
  }
};

const LEGAL_ENTITY_LOGOS = {
  county: '<img src="/logo/San%20Miguel%20County.png" alt="San Miguel County">',
  mv: '<img src="/logo/Mountain%20village%20Town.jpg" alt="Mountain Village">',
  telluride: '<img src="/logo/Telluride%20Town.png" alt="Town of Telluride">',
  housing: '<svg viewBox="0 0 24 24" fill="none"><path d="M3 21V10l9-7 9 7v11H3z" fill="#6b3fa0" opacity="0.15"/><path d="M3 21V10l9-7 9 7v11" stroke="#6b3fa0" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><rect x="9" y="14" width="6" height="7" rx="0.5" fill="#6b3fa0" opacity="0.3"/><path d="M9 14h6v7H9z" stroke="#6b3fa0" stroke-width="1.2"/><circle cx="12" cy="6" r="0" fill="none"/><path d="M7 21h10" stroke="#6b3fa0" stroke-width="1.8" stroke-linecap="round"/></svg>',
  ridgway: '<img src="/logo/Ridgway%20Town.png" alt="Town of Ridgway">',
  norwood: '<img src="/logo/Norwood%20Town.jpeg" alt="Town of Norwood">',
  assessor: '<img src="/logo/San%20Miguel%20County.png" alt="San Miguel County Assessor">',
  state: '<img src="/logo/Colorado%20Logo.jpg" alt="State of Colorado">',
  water_court: '<img src="logo/water Court.png" alt="Water Court">',
  ophir: '<svg viewBox="0 0 24 24" fill="none"><path d="M4 18l4-6 4 3 4-5 4 8H4z" fill="#5a7a3a" opacity="0.2"/><path d="M4 18l4-6 4 3 4-5 4 8" stroke="#5a7a3a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="18" cy="6" r="2" fill="#d4a017"/></svg>',
  shavano: '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="#3a8a3a" stroke-width="1.5" fill="#3a8a3a" opacity="0.1"/><path d="M8 15c0-3 2-5 4-7 2 2 4 4 4 7" stroke="#3a8a3a" stroke-width="1.5" stroke-linecap="round" fill="#3a8a3a" opacity="0.2"/><path d="M12 8v8M9 13h6" stroke="#3a8a3a" stroke-width="1.2" stroke-linecap="round"/></svg>'
};

const LEGAL_NOTICES = [
  {
    title: "Ridgway Bids & Requests for Proposals",
    entity: "Town of Ridgway",
    entityClass: "ent-ridgway",
    entityLogo: "ridgway",
    icon: "📋",
    iconClass: "type-rfp",
    type: "Bids / RFP",
    filterTag: "public-entity",
    summary: "The Town of Ridgway posts active bids and requests for proposals on their website. Check the link for currently open solicitations. Town Hall: 201 N. Railroad St., Ridgway, CO 81432 · (970) 626-5308.",
    expires: "2026-12-31",
    url: "https://townofridgway.colorado.gov/resources/requests-for-proposals/bids"
  },
  {
    title: "Request for Proposal -- Consulting Services for a Comprehensive Review of the Telluride Employee Rental Housing Policies",
    entity: "Town of Telluride",
    entityClass: "ent-county",
    entityLogo: "telluride",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Request for Proposal",
    filterTag: "public-entity",
    summary: "Town of Telluride is seeking qualified respondents for: Consulting Services for a Comprehensive Review of the Telluride Employee Rental Housing Policies.",
    deadline: "Closes 0/14/2026",
    expires: "2026-12-20",
    dates: "9/21",
    url: "https://www.telluride.gov/bids.aspx?bidID=132",
    address: "",
    totBidID: "132"
  },
  {
    title: "Request for Proposal -- San Miguel County Housing Action Plan",
    entity: "San Miguel County",
    entityClass: "ent-county",
    entityLogo: "county",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Request for Proposal",
    filterTag: "public-entity",
    summary: "San Miguel County is seeking qualified respondents for: San Miguel County Housing Action Plan.",
    deadline: "Open until contracted",
    expires: "2027-01-14",
    dates: "10/16",
    url: "https://www.sanmiguelcountyco.gov/bids.aspx?bidID=211",
    address: "",
    smcBidID: "211"
  },
  {
    title: "Sheriff's Foreclosure Sale -- HOA Lien, Unit 156A Tomboy Lodge (Sale No. 26-128)",
    entity: "The Tomboy Lodge Association, Inc. / San Miguel County Sheriff",
    entityClass: "ent-county",
    entityLogo: "assessor",
    icon: "💰",
    iconClass: "type-tax",
    type: "Tax & Finance",
    filterTag: "tax-finance",
    summary: "The San Miguel County Sheriff is conducting a foreclosure sale of Unit 156A at The Tomboy Lodge (619 West Colorado Avenue, Telluride) to satisfy an HOA lien of $15,449.81 held by The Tomboy Lodge Association, Inc., arising from Civil Action No. 2026 CV 30034. The property will be sold at public auction on December 16, 2026 at 10:00 a.m. on the steps of the San Miguel County District Courthouse. Parties with an interest in the property may have rights to redeem or cure the default under Colorado statutes.",
    deadline: "2026-12-16",
    expires: "2026-12-16",
    dates: "10/22",
    papers: ["ttimes_1022"],
    url: "https://www.telluridenews.com/news/legals/article_1f99287a-8ec7-49ee-b0ca-9d501ba00b5f.html",
    address: "619 West Columbia Avenue, Unit 156A, Telluride, Colorado 81435",
    noticeKey: "foreclosure-26-128-tomboy-unit156a",
    caseNumber: "2026 CV 30034"
  },
  {
    title: "Public Trustee Foreclosure Sale -- 65 Spruce Drive, Norwood (Sale No. 2026-09)",
    entity: "Alpine Bank / San Miguel County Public Trustee",
    entityClass: "ent-county",
    entityLogo: "assessor",
    icon: "💰",
    iconClass: "type-tax",
    type: "Tax & Finance",
    filterTag: "tax-finance",
    summary: "San Miguel County Public Trustee Brandi R. Hatfield is conducting a foreclosure sale of property at 65 Spruce Drive, Norwood, Colorado (Lot 26, Hillside Development Unit Three) to satisfy a deed of trust held by Alpine Bank with an outstanding principal balance of $30,161.93, due to the borrowers' failure to make timely payments. The property will be sold at public auction on December 17, 2026 at 10:00 a.m. at 305 W. Colorado Avenue, East entry, Telluride. The notice was first published October 22, 2026 and runs through November 19, 2026.",
    deadline: "2026-12-17",
    expires: "2026-12-17",
    dates: "10/22",
    papers: ["ttimes_1022"],
    url: "https://www.telluridenews.com/news/legals/article_1f99287a-8ec7-49ee-b0ca-9d501ba00b5f.html",
    address: "65 Spruce Drive, Norwood, Colorado 81423 (Lot 26, Hillside Development Unit Three)",
    noticeKey: "foreclosure-2026-09-65-spruce-norwood",
    caseNumber: "2026-09"
  },
  {
    title: "Public Trustee Foreclosure Sale -- 53 East Homestead Road, Norwood (Sale No. 2026-10)",
    entity: "Rocket Mortgage, LLC / San Miguel County Public Trustee",
    entityClass: "ent-county",
    entityLogo: "assessor",
    icon: "💰",
    iconClass: "type-tax",
    type: "Tax & Finance",
    filterTag: "tax-finance",
    summary: "San Miguel County Public Trustee Brandi R. Hatfield is conducting a foreclosure sale of property at 53 East Homestead Road, Norwood, Colorado (Lot 24, Pioneer Village) to satisfy a deed of trust now held by Rocket Mortgage, LLC, with an outstanding principal balance of $172,375.22, due to the borrower's failure to make timely payments. The property will be sold at public auction on December 17, 2026 at 10:00 a.m. at 305 W. Colorado Avenue, East entry, Telluride. The notice runs from October 22, 2026 through November 19, 2026.",
    deadline: "2026-12-17",
    expires: "2026-12-17",
    dates: "10/22",
    papers: ["ttimes_1022"],
    url: "https://www.telluridenews.com/news/legals/article_1f99287a-8ec7-49ee-b0ca-9d501ba00b5f.html",
    address: "53 East Homestead Road, Norwood, Colorado 81423 (Lot 24, Pioneer Village)",
    noticeKey: "foreclosure-2026-10-53-e-homestead-norwood",
    caseNumber: "2026-10"
  },
  {
    title: "Budget Notice -- Proposed 2027 Budget, Southwestern Water Conservation District",
    entity: "Southwestern Water Conservation District",
    entityClass: "ent-county",
    entityLogo: "assessor",
    icon: "💰",
    iconClass: "type-tax",
    type: "Tax & Finance",
    filterTag: "tax-finance",
    summary: "The Southwestern Water Conservation District (SWCD) has submitted its proposed 2027 budget for public inspection at its office at 841 E 2nd Avenue, Durango, Colorado, and online at swwcd.org. The budget will be considered at a regular board meeting on Monday, December 14, 2026 at 9:00 a.m., which may be attended in person or via Zoom. Any interested elector of SWCD may inspect the budget and file objections prior to final adoption.",
    deadline: "2026-12-14",
    expires: "2026-12-14",
    dates: "10/29",
    papers: ["ttimes_1029"],
    url: "https://www.telluridenews.com/news/legals/article_3815f6d8-2031-4cb7-b480-2859616b3237.html",
    address: "841 E 2nd Avenue, Durango, Colorado",
    noticeKey: "swcd-budget-2027"
  },
  {
    title: "Request for Quote -- Request for Quote: Material Hauling",
    entity: "San Miguel County",
    entityClass: "ent-county",
    entityLogo: "county",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Request for Quote",
    filterTag: "public-entity",
    summary: "San Miguel County is seeking qualified respondents for: Request for Quote: Material Hauling.",
    deadline: "Open until contracted",
    expires: "2027-02-03",
    dates: "11/5",
    url: "https://www.sanmiguelcountyco.gov/bids.aspx?bidID=159",
    address: "",
    smcBidID: "159"
  },
  {
    title: "RFP -- Telluride Conference Center Management and Operation Agreement",
    entity: "Town of Mountain Village",
    entityClass: "ent-county",
    entityLogo: "county",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Public Notice",
    filterTag: "public-entity",
    summary: "The Town of Mountain Village is seeking proposals from qualified firms to manage and operate the Town-owned Telluride Conference Center under a Management and Operation Agreement. An optional virtual information session is scheduled for November 17, 2026 at 10:00 AM, with details available in the RFP packet. All proposals must be submitted electronically by 5:00 PM on Wednesday, December 16, 2026; RFP packets are available at TMV Town Hall, 455 Mountain Village Blvd., Suite A, or at www.townofmountainvillage.com/rfp.",
    deadline: "2026-12-16",
    expires: "2026-12-16",
    dates: "11/5",
    papers: ["ttimes_1105"],
    url: "https://www.telluridenews.com/news/legals/article_4fe133a6-ca5f-42a1-810d-63306c1b854d.html",
    address: "455 Mountain Village Blvd., Suite A, Mountain Village, CO",
    noticeKey: "rfp-tmv-conference-center-2026"
  },
  {
    title: "Request for Proposal -- Lawson Hill Connector Trail Project",
    entity: "San Miguel County",
    entityClass: "ent-county",
    entityLogo: "county",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Request for Proposal",
    filterTag: "public-entity",
    summary: "San Miguel County is seeking qualified respondents for: Lawson Hill Connector Trail Project.",
    deadline: "Open until contracted",
    expires: "2027-02-10",
    dates: "11/12",
    url: "https://www.sanmiguelcountyco.gov/bids.aspx?bidID=207",
    address: "",
    smcBidID: "207"
  },
  {
    title: "Request for Proposal -- Fuel Island Canopy Construction",
    entity: "San Miguel County",
    entityClass: "ent-county",
    entityLogo: "county",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Request for Proposal",
    filterTag: "public-entity",
    summary: "San Miguel County is seeking qualified respondents for: Fuel Island Canopy Construction.",
    deadline: "Open until contracted",
    expires: "2027-02-10",
    dates: "11/12",
    url: "https://www.sanmiguelcountyco.gov/bids.aspx?bidID=208",
    address: "",
    smcBidID: "208"
  },
  {
    title: "Public Notice -- Petition for Change of Name, Lauren Elizabeth O'Hare (Case No. 2026C23)",
    entity: "San Miguel County Court",
    entityClass: "ent-county",
    entityLogo: "county",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Public Notice",
    filterTag: "public-entity",
    summary: "A Petition for Change of Name of an Adult has been filed in San Miguel County Court requesting that Lauren Elizabeth O'Hare's name be changed to Lauren O'Hare Benson. The notice is published as required by law in the Telluride Times.",
    deadline: "",
    expires: "2026-12-19",
    dates: "11/19",
    papers: ["ttimes_1119"],
    url: "https://www.telluridenews.com/news/legals/article_a0b9535a-57a0-48ea-91a5-bf3583aa9d95.html",
    address: "San Miguel County Court, Telluride, CO",
    noticeKey: "name-change-2026C23-ohare",
    caseNumber: "2026C23"
  },
  {
    title: "Public Notice -- Petition for Change of Name, Lara Marie Zibners Lohr (Case No. 2026C30012)",
    entity: "San Miguel Combined Court",
    entityClass: "ent-county",
    entityLogo: "county",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Public Notice",
    filterTag: "public-entity",
    summary: "A Petition for Change of Name of an Adult was filed on October 26, 2026 in San Miguel County Court requesting that Lara Marie Zibners Lohr's name be changed to Lara Marie Zibners (removing the last name 'Lohr'). The notice is published as required by law in the Telluride Times.",
    deadline: "",
    expires: "2026-12-26",
    dates: "11/19",
    papers: ["ttimes_1119"],
    url: "https://www.telluridenews.com/news/legals/article_a0b9535a-57a0-48ea-91a5-bf3583aa9d95.html",
    address: "San Miguel Combined Court, P.O. Box 919, Telluride, CO 81435",
    noticeKey: "name-change-2026C30012-zibners-lohr",
    caseNumber: "2026C30012"
  },
  {
    title: "Request for Proposal -- Painting of the San Miguel County Jail",
    entity: "San Miguel County",
    entityClass: "ent-county",
    entityLogo: "county",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Request for Proposal",
    filterTag: "public-entity",
    summary: "San Miguel County is seeking qualified respondents for: Painting of the San Miguel County Jail.",
    deadline: "Open until contracted",
    expires: "2027-02-24",
    dates: "11/26",
    url: "https://www.sanmiguelcountyco.gov/bids.aspx?bidID=209",
    address: "",
    smcBidID: "209"
  },
  {
    title: "Ordinance -- Telluride Energy Mitigation Program (TEMP) Update & Outdoor Energy Use Cap (Ord. 1646)",
    entity: "Town of Telluride",
    entityClass: "ent-county",
    entityLogo: "telluride",
    icon: "📋",
    iconClass: "type-hearing",
    type: "Ordinance",
    filterTag: "ordinance",
    summary: "The Telluride Town Council passed Ordinance #1646 on November 17, 2026, updating the applicability of the Telluride Energy Mitigation Program (TEMP) and instituting a maximum outdoor energy use cap on covered residential properties. The ordinance became effective upon publication of this notice. Copies are available at Town Hall or online at the Town's website.",
    deadline: "2026-11-26",
    expires: "2027-01-26",
    dates: "11/26",
    papers: ["ttimes_1126"],
    url: "https://www.telluridenews.com/news/legals/article_ba744009-b2ab-4c5a-b98a-f9fb25c487cd.html",
    address: "Town of Telluride, CO (all covered residential properties)",
    noticeKey: "ord-1646"
  },
  {
    title: "Ordinance -- Suspension of Open Space Fund Dedication from RETT for 2027 Budget Year (Ord. 1647)",
    entity: "Town of Telluride",
    entityClass: "ent-county",
    entityLogo: "telluride",
    icon: "📋",
    iconClass: "type-hearing",
    type: "Ordinance",
    filterTag: "ordinance",
    summary: "The Telluride Town Council passed Ordinance #1647 on November 17, 2026, suspending for the 2027 budget year the Telluride Municipal Code provision (TMC Section 4-3-30) requiring a 5% dedication to the Open Space Fund from unencumbered Real Estate Transfer Tax revenue. The ordinance became effective upon publication of this notice. Copies are available at Town Hall or online.",
    deadline: "2026-11-26",
    expires: "2027-01-26",
    dates: "11/26",
    papers: ["ttimes_1126"],
    url: "https://www.telluridenews.com/news/legals/article_ba744009-b2ab-4c5a-b98a-f9fb25c487cd.html",
    address: "Town of Telluride, CO",
    noticeKey: "ord-1647"
  },
  {
    title: "Sheriff's Sale -- Real Property Foreclosure, Lot 7 Telluride Ski Ranches Filing 4A (Sale No. 26-147)",
    entity: "San Miguel County Sheriff / Telluride Ski Ranches Association",
    entityClass: "ent-county",
    entityLogo: "county",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Public Notice",
    filterTag: "public-entity",
    summary: "Telluride Ski Ranches Association obtained a court order to foreclose on Lot 7, Telluride Ski Ranches Filing 4A, owned by Kevin M. Kirton and Krista S. Kirton, due to default under the subdivision's protective covenants. A Sheriff's Sale will be held at 10:00 a.m. on January 6, 2026 (as published) on the steps at 305 W Colorado Ave., Telluride; bidders must have cash or certified funds. Any Notice of Intent to Cure must be filed no later than 15 calendar days before the sale date.",
    deadline: "2026-12-22",
    expires: "2026-12-24",
    dates: "11/26",
    papers: ["ttimes_1126"],
    url: "https://www.telluridenews.com/news/legals/article_ba744009-b2ab-4c5a-b98a-f9fb25c487cd.html",
    address: "Lot 7, Telluride Ski Ranches Filing No. 4, Phase A, Telluride, CO 81435; Sale at 305 W Colorado Ave., Telluride, CO 81435",
    noticeKey: "sheriffs-sale-26-147-2026CV030027",
    caseNumber: "2026CV030027"
  },
  {
    title: "Public Hearing -- Preliminary Small Scale Subdivision, 335 W Colorado Avenue (Planning & Zoning)",
    entity: "Town of Telluride Planning & Zoning Commission / San Miguel County (Owner) / HOK (Applicant)",
    entityClass: "ent-county",
    entityLogo: "telluride",
    icon: "📋",
    iconClass: "type-hearing",
    type: "Ordinance",
    filterTag: "ordinance",
    summary: "The Telluride Planning and Zoning Commission will hold a public hearing on December 17, 2026 at 5:30 p.m. to consider a Preliminary Small Scale Subdivision application for 335 W Colorado Avenue. The application, filed by HOK on behalf of owner San Miguel County, proposes to vacate lot lines between Lots 1, 3, and 5, Block 1, Town of Telluride, consolidating them into one 9,375 sq. ft. lot (Lot 3A) in the Historic Commercial zone district. The hearing will be held via hybrid meeting format; more information is available at 113 W Columbia, Telluride.",
    deadline: "2026-12-17",
    expires: "2026-12-17",
    dates: "11/26",
    papers: ["ttimes_1126"],
    url: "https://www.telluridenews.com/news/legals/article_ba744009-b2ab-4c5a-b98a-f9fb25c487cd.html",
    address: "335 W Colorado Avenue, Lots 1, 3, and 5, Block 1, Town of Telluride, CO",
    noticeKey: "pz-hearing-335-w-colorado-subdivision"
  },
  {
    title: "RFP -- Slash Pile Burning, Community Scale Shaded Fuel Break Project (Town of Mountain Village)",
    entity: "Town of Mountain Village",
    entityClass: "ent-county",
    entityLogo: "county",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Public Notice",
    filterTag: "public-entity",
    summary: "The Town of Mountain Village is soliciting proposals for burning slash piles during the 2027 winter season in the Community Scale Shaded Fuel Break Project area, with operations scheduled between January and April 2027 and potentially fall 2027. A mandatory site walk is required on December 21, 2026, at 9:00 a.m.; only attendees may submit proposals. Proposals are due by December 31, 2026, at 11:59 p.m.; contact Town Forester Rodney Walters for the RFP packet.",
    deadline: "December 31, 2026 at 11:59 PM",
    expires: "2026-12-31",
    dates: "12/3",
    papers: ["ttimes_1203"],
    url: "https://www.telluridenews.com/news/legals/article_053dc204-184f-42aa-9e16-dc13eea0371a.html",
    address: "Town of Mountain Village, Community Scale Shaded Fuel Break Project area, Mountain Village, CO 81435",
    noticeKey: "COL-000309-mv-rfp-fuel-break-pile-burn-2027"
  },
  {
    title: "RFP -- Slash Pile Burning, Village Court Apartments Wildfire Mitigation Project (Town of Mountain Village)",
    entity: "Town of Mountain Village",
    entityClass: "ent-county",
    entityLogo: "county",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Public Notice",
    filterTag: "public-entity",
    summary: "The Town of Mountain Village is soliciting proposals for burning slash piles during the 2027 winter season in the Village Court Apartments Wildfire Mitigation Project area, with operations scheduled between January and April 2027 and potentially fall 2027. This project was supported by the Colorado Natural Disaster Mitigation Enterprise. A mandatory site walk is required on December 22, 2026, at 9:00 a.m., and proposals are due by December 31, 2026, at 11:59 p.m.; contact Town Forester Rodney Walters for the RFP packet.",
    deadline: "December 31, 2026 at 11:59 PM",
    expires: "2026-12-31",
    dates: "12/3",
    papers: ["ttimes_1203"],
    url: "https://www.telluridenews.com/news/legals/article_053dc204-184f-42aa-9e16-dc13eea0371a.html",
    address: "Town of Mountain Village, Village Court Apartments Wildfire Mitigation Project area, Mountain Village, CO 81435",
    noticeKey: "COL-000310-mv-rfp-village-court-pile-burn-2027"
  },
  {
    title: "Certificate of Substantial Completion -- Telluride 2026 Mill & Overlay Project (Oldcastle SW Group dba Telluride Gravel)",
    entity: "Town of Telluride / Oldcastle SW Group, Inc. dba Telluride Gravel",
    entityClass: "ent-county",
    entityLogo: "county",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Public Notice",
    filterTag: "public-entity",
    summary: "The Town of Telluride has issued a Certificate of Substantial Completion for the 2026 Mill & Overlay project, declaring the work substantially complete as of November 1, 2026. The contractor is Oldcastle SW Group, Inc., doing business as Telluride Gravel. A tentative punch list of items to be completed or corrected is attached to the certificate, though the list may not be all-inclusive.",
    deadline: "",
    expires: "2027-03-03",
    dates: "12/3",
    papers: ["ttimes_1203"],
    url: "https://www.telluridenews.com/news/legals/article_053dc204-184f-42aa-9e16-dc13eea0371a.html",
    address: "Town of Telluride, Colorado (project roadways subject to 2026 Mill & Overlay contract)",
    noticeKey: "telluride-2026-mill-overlay-substantial-completion"
  },
  {
    title: "RFP -- Slash Pile Burning, Community Scale Shaded Fuel Break Project (Town of Mountain Village)",
    entity: "Town of Mountain Village",
    entityClass: "ent-county",
    entityLogo: "county",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Public Notice",
    filterTag: "public-entity",
    summary: "The Town of Mountain Village is seeking proposals from contractors to burn slash piles in the Community Scale Shaded Fuel Break Project area during the 2027 winter season (January–April 2027, with possible fall 2027 burning). A mandatory site walk is required on December 21, 2026 at 9:00 AM before a proposal can be submitted. Proposals must be submitted by December 31, 2026 at 11:59 PM; contact Town Forester Rodney Walters at rwalters@mtnvillage.org or 970-369-8603 for the RFP packet.",
    deadline: "2026-12-31",
    expires: "2026-12-31",
    dates: "12/10",
    papers: ["ttimes_1210"],
    url: "https://www.telluridenews.com/news/legals/article_c42b55b3-ceba-4b3b-9155-cb94762bf47f.html",
    address: "Town of Mountain Village Community Scale Shaded Fuel Break Project area, Mountain Village, CO 81435",
    noticeKey: "rfp-mtnvillage-fuel-break-burn-2027"
  },
  {
    title: "RFP -- Slash Pile Burning, Village Court Apartments Wildfire Mitigation Project (Town of Mountain Village)",
    entity: "Town of Mountain Village",
    entityClass: "ent-county",
    entityLogo: "county",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Public Notice",
    filterTag: "public-entity",
    summary: "The Town of Mountain Village is seeking proposals from contractors to burn slash piles in the Village Court Apartments Wildfire Mitigation Project area during the 2027 winter season (January–April 2027, with possible fall 2027 burning); this project was supported by the Colorado Natural Disaster Mitigation Enterprise. A mandatory site walk is required on December 22, 2026 at 9:00 AM before a proposal can be submitted. Proposals must be submitted by December 31, 2026 at 11:59 PM; contact Town Forester Rodney Walters at rwalters@mtnvillage.org or 970-369-8603 for the RFP packet.",
    deadline: "2026-12-31",
    expires: "2026-12-31",
    dates: "12/10",
    papers: ["ttimes_1210"],
    url: "https://www.telluridenews.com/news/legals/article_c42b55b3-ceba-4b3b-9155-cb94762bf47f.html",
    address: "Village Court Apartments Wildfire Mitigation Project area, Mountain Village, CO 81435",
    noticeKey: "rfp-mtnvillage-village-court-burn-2027"
  },
  {
    title: "Public Hearing -- Proposed 2026 Supplemental Budget Requests (San Miguel County & Solid Waste Disposal District)",
    entity: "San Miguel County Board of County Commissioners / San Miguel County Solid Waste Disposal District",
    entityClass: "ent-county",
    entityLogo: "assessor",
    icon: "💰",
    iconClass: "type-tax",
    type: "Tax & Finance",
    filterTag: "tax-finance",
    summary: "San Miguel County and the San Miguel County Solid Waste Disposal District have published proposed 2026 supplemental budget requests for public review. A public hearing will be held on Friday, December 18, 2026 at 9:35 AM during the regular Board of County Commissioners meeting at 333 W. Colorado Avenue, Telluride, CO 81435. Any interested elector may inspect the proposed requests at the County Commissioners' office, the Finance Office in Norwood, or at www.sanmiguelcountyco.gov, and may file objections prior to final adoption on December 18, 2026.",
    deadline: "2026-12-18",
    expires: "2026-12-18",
    dates: "12/10",
    papers: ["ttimes_1210"],
    url: "https://www.telluridenews.com/news/legals/article_c42b55b3-ceba-4b3b-9155-cb94762bf47f.html",
    address: "333 W. Colorado Avenue, Telluride, CO 81435 / 1120 Summit Street, Norwood, CO 81423",
    noticeKey: "san-miguel-county-2026-supplemental-budget"
  },
  {
    title: "Water Court Application -- Findings of Reasonable Diligence, Skyline Ranch Water Rights (26CW3061)",
    entity: "Colorado District Court, Water Division No. 4",
    entityClass: "ent-county",
    entityLogo: "water_court",
    icon: "💧",
    iconClass: "type-bid",
    type: "Water Court",
    filterTag: "water-court",
    summary: "Skyline Ranch Trust, LLC has filed an application in Colorado Water Division No. 4 for Findings of Reasonable Diligence on conditional water rights originally decreed in Case No. 10CW204 (October 15, 2013) on the South Fork of the San Miguel River in San Miguel County. The water rights at issue include the Skyline Ranch South Turkey Creek Diversion (up to 1.25 cfs conditional), Horse Pond (2.7 AF conditional, 6.0 AF total), and the Skyline Creek Exchange, with uses including irrigation, stock and wildlife watering, piscatorial, firefighting, and augmentation. Owners of affected water rights must appear and object within the statutory protest period or be permanently barred; the application was filed during November 2026.",
    deadline: "2027-01-31",
    expires: "2027-01-31",
    dates: "12/10",
    papers: ["ttimes_1210"],
    url: "https://www.telluridenews.com/news/legals/article_c42b55b3-ceba-4b3b-9155-cb94762bf47f.html",
    address: "South Fork of San Miguel River; NE1/4 NE1/4 Sec. 20, T. 42 N., R. 9 W., N.M.P.M. (diversion); SW1/4 SE1/4 Sec. 17, T. 42 N., R. 9 W., N.M.P.M. (Horse Pond); San Miguel County, CO",
    noticeKey: "26CW3061",
    caseNumber: "26CW3061"
  },
  {
    title: "Request for Proposal -- County Jail Medical Provider",
    entity: "San Miguel County",
    entityClass: "ent-county",
    entityLogo: "county",
    icon: "🏛️",
    iconClass: "type-rfp",
    type: "Request for Proposal",
    filterTag: "public-entity",
    summary: "San Miguel County is seeking qualified respondents for: County Jail Medical Provider.",
    deadline: "Closes 2/20/2026",
    expires: "2026-02-20",
    dates: "12/12",
    url: "https://www.sanmiguelcountyco.gov/bids.aspx?bidID=212",
    address: "",
    smcBidID: "212"
  }
];

const HOUSING_LISTINGS = [
  {
    title: "🏠 Spruce House H",
    type: "deed-sale",
    address: "226 East Pacific Avenue, Unit H, Telluride, CO 81435",
    lat: 37.9375,
    lng: -107.8123,
    org: "telluride",
    beds: "3 Bedroom, 2 Bath, ~1087 sq ft",
    price: "$453,000 (deed-restricted)",
    source: "SMRHA",
    contact: { phone: "(970) 728-3034", email: "admin@smrha.org" },
    url: "https://smrha.org/spruce-house-h/",
    smrhaSlug: "spruce-house-h",
    note: "Tier 2 Town Constructed Unit. HOA $650.36/mo. Contact SMRHA for eligibility and application details."
  },
  {
    title: "🏠 Element 52 SW-102",
    type: "deed-sale",
    address: "398 South Davis Street, Unit SW-102, Telluride, CO 81435",
    lat: 37.93676,
    lng: -107.81787,
    org: "telluride",
    beds: "2 Bedroom, 1 Bath, ~988 sq ft",
    price: "$352,529 (deed-restricted)",
    source: "SMRHA",
    contact: { phone: "(970) 728-3034", email: "admin@smrha.org" },
    url: "https://smrha.org/element-52-sw-102/",
    smrhaSlug: "element-52-sw-102",
    note: "Tier 2 Mitigation Unit. HOA $420.28/mo. Contact SMRHA for eligibility and application details."
  },
  {
    title: "🏠 Silver Jack 202",
    type: "deed-sale",
    address: "155 West Pacific Avenue, Unit 202, Telluride, CO 81435",
    lat: 37.93658,
    lng: -107.81173,
    org: "telluride",
    beds: "3 Bedroom, 2 Bath, ~1330 sq ft",
    price: "$405,507 (deed-restricted)",
    source: "SMRHA",
    contact: { phone: "(970) 728-3034", email: "admin@smrha.org" },
    url: "https://smrha.org/silver-jack-202/",
    smrhaSlug: "silver-jack-202",
    note: "Tier 1 Town Constructed Unit. HOA $307.64/mo. Contact SMRHA for eligibility and application details."
  },
  {
    title: "🏠 Silver Jack 205",
    type: "deed-sale",
    address: "155 West Pacific Avenue, Unit 205, Telluride, CO 81435",
    lat: 37.93658,
    lng: -107.81173,
    org: "telluride",
    beds: "2 Bedroom, 1 Bath, ~935 sq ft",
    price: "$368,620 (deed-restricted)",
    source: "SMRHA",
    contact: { phone: "(970) 728-3034", email: "admin@smrha.org" },
    url: "https://smrha.org/silver-jack-205/",
    smrhaSlug: "silver-jack-205",
    note: "Tier 1 Town Constructed Unit. HOA $218.42/mo. Contact SMRHA for eligibility and application details."
  },
  {
    title: "Room for Rent — In-Town 2BR Condo",
    type: "deed-rental",
    address: "Telluride, CO 81435 (in-town)",
    lat: 37.9375,
    lng: -107.8123,
    beds: "1 Room in 2BR",
    price: "$1,883/mo (deed-restricted)",
    source: "SMRHA",
    contact: { phone: "(970) 728-3034", email: "admin@smrha.org" },
    url: "https://smrha.org/property/in-town-room-for-rent-telluride-co-81435/",
    note: "Deed-restricted room rental in shared 2BR condo. Contact SMRHA for eligibility.",
    org: "telluride"
  },
  {
    title: "Village Court Apartments — Waitlist",
    type: "deed-rental",
    address: "455 Mountain Village Blvd, Mountain Village, CO 81435",
    lat: 37.93253,
    lng: -107.85398,
    beds: "Studio–3 Bedroom",
    price: "Income-based (deed-restricted)",
    source: "Town of Mountain Village",
    contact: { phone: "(970) 729-3419", email: "" },
    url: "https://townofmountainvillage.com/community/housing/village-court-apartments/",
    note: "Waitlist is currently capped — not accepting new applications. Check back periodically.",
    org: "mv"
  },
  {
    title: "Shandoka Townhomes — Waitlist",
    type: "deed-rental",
    address: "820 Black Bear Rd, Telluride, CO 81435",
    lat: 37.93766,
    lng: -107.82303,
    beds: "1–3 Bedroom",
    price: "Income-based (deed-restricted)",
    source: "Town of Telluride",
    contact: { phone: "(970) 728-4025", email: "housing@telluride.gov" },
    url: "https://www.telluride.gov/745/Town-Owned-Rental-Properties",
    note: "Waitlist-based. Town employee priority. Apply through the Town of Telluride.",
    org: "telluride"
  },
  {
    title: "Virginia Placer Apartments — Waitlist",
    type: "deed-rental",
    address: "Virginia Placer, Telluride, CO 81435",
    lat: 37.93983,
    lng: -107.8284,
    beds: "Studio–2 Bedroom",
    price: "Income-based (deed-restricted)",
    source: "Town of Telluride",
    contact: { phone: "(970) 728-4025", email: "housing@telluride.gov" },
    url: "https://www.telluride.gov/745/Town-Owned-Rental-Properties",
    note: "Waitlist-based. Apply through the Town of Telluride Rental Housing division.",
    org: "telluride"
  }
];

const RIDGWAY_AGENDA_MAP = {
  "December 9, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town-Council-Regular-Meeting-Packet---December-9%2C-2026-UPDATED.pdf",

  "November 30, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town-Council-Special-Meeting-Packet---November-30%2C-2026.pdf",

  "November 19, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town-Council-Regular-Meeting-Packet---November-19%2C-2026_0.pdf",

  "October 31, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Budget-Retreat-Packet---October-31%2C-2026_0.pdf",

  "October 14, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Updated-Town-Council-Regular-Meeting-Packet---October-14%2C-2026.pdf",

  "September 9, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town-Council-Regular-Meeting-Packet---September-9%2C-2026_0.pdf",

  "August 12, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town-Council-Regular-Meeting-Packet-August-12-2026_0.pdf",

  "July 8, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town-Council-Regular-Meeting-Packet---July-8%2C-2026.pdf",

  "June 16, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town-Council-Special-Meeting-Packet---June-16%2C-2026.pdf",

  "June 10, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town-Council-Regular-Meeting-Packet---June-10%2C-2026.pdf",

  "May 13, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town-Council-Regular-Meeting-Packet---May-13%2C-2026.pdf",

  "April 8, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20April%208%2C%202026%20%28updated%29.pdf",

  "March 25, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/March%2025%20special%20meeting%20agenda.pdf",

  "March 11, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20March%2011%2C%202026.pdf",

  "February 11, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20February%2011%2C%202026.pdf",

  "January 26, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Special%20Meeting%20Packet%20-%20January%2026%2C%202026%20UPDATED.pdf",

  "January 14, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20January%2014%2C%202026_0.pdf",

  "December 10, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20December%2010%2C%202025.pdf",

  "December 3, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Budget%20Workshop%20Packet%20-%20December%203%2C%202025.pdf",

  "November 12, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20November%2012%2C%202025.pdf",

  "October 4, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Budget%20Retreat-Special%20Meeting%20Packet%20-%20October%204%2C%202025.pdf",

  "October 1, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20October%201%2C%202025.pdf",

  "September 10, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20September%2010%2C%202025.pdf",

  "August 13, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20August%2013%2C%202025.pdf",

  "July 24, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Special%20Meeting%20Packet%20-%20July%2024%2C%202025.pdf",

  "July 9, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20July%209%2C%202025%20UPDATED_0.pdf",

  "June 11, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20June%2011%2C%202025.pdf",

  "June 2, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Special%20Meeting%20Packet%20-%20June%202%2C%202025.pdf",

  "May 14, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/UPDATED%20Town%20Council%20Regular%20Meeting%20Packet%20-%20May%2014%2C%202025.pdf",

  "April 29, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Special%20Meeting%20Packet%20-%20April%2029%2C%202025_0.pdf",

  "April 9, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20April%209%2C%202025.pdf",

  "March 12, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20March%2012%2C%202025.pdf",

  "February 12, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20February%2012%2C%202025%20UPDATED.pdf",

  "January 8, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Workforce%20%26%20Affordable%20Housing%20Committee%20Meeting%20Packet%20-%20January%208%2C%202025.pdf",

  "December 11, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20December%2011%2C%202024%20UPDATED.pdf",

  "November 13, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20November%2013%2C%202024.pdf",

  "October 12, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Budget%20Retreat%20Packet%20-%20October%2012%2C%202024.pdf",

  "October 9, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20October%209%2C%202024.pdf",

  "September 11, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20September%2011%2C%202024_0.pdf",

  "August 14, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20August%2014%2C%202024%20UPDATED.pdf",

  "July 10, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20July%2010%2C%202024_0.pdf",

  "June 12, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20June%2012%2C%202024.pdf",

  "May 8, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20May%208%2C%202024_0.pdf",

  "April 10, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20April%2010%2C%202024.pdf",

  "March 13, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20-%20March%2013%2C%202024%20updated_0.pdf",

  "February 14, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Regular%20Meeting%20Packet%20UPDATED%20-%20February%2014%2C%202024.pdf",

  "December 13, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Meeting%20Packet%20-%20December%2013%2C%202023.pdf",

  "November 8, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Meeting%20Packet%20-%20November%208%2C%202023.pdf",

  "October 21, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Budget%20Retreat%20Packet%20-%20October%2021%2C%202023.pdf",

  "October 11, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Meeting%20Packet%20-%20October%2011%2C%202023.pdf",

  "September 13, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Meeting%20Packet%20-%20September%2013%2C%202023.pdf",

  "August 28, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Workforce%20%26%20Affordable%20Housing%20Committee%20Meeting%20Packet%20-%20August%2028%2C%202023.pdf",

  "August 9, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Meeting%20Packet%20-%20August%209%2C%202023.pdf",

  "July 12, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Meeting%20Packet%20-July%2012%2C%202023.pdf",

  "June 15, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/June%2015%20workforce%20%26%20affordable%20housing%20committee%20agenda.pdf",

  "June 14, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Meeting%20Packet%20-%20June%2014%2C%202023.pdf",

  "June 6, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Workforce%20%26%20Affordable%20Housing%20Committee%20Meeting%20Packet%20-%20June%206%2C%202023.pdf",

  "May 10, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Meeting%20Packet%20-%20May%2010%2C%202023.pdf",

  "April 17, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Special%20Meeting%20Packet%20-%20April%2017%2C%202023.pdf",

  "April 12, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Meeting%20Packet%20-%20April%2012%2C%202023.pdf",

  "March 8, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Meeting%20Packet%20-%20March%208%2C%202023.pdf",

  "February 8, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Meeting%20Packet%20-%20February%208%2C%202023_0.pdf",

  "January 11, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Meeting%20Packet%20-%20January%2011%2C%202023.pdf",

  "November 16, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Budget%20Workshop%20Packet%20-%20November%2016%2C%202023.pdf",

  "February 15, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Workshop%20Packet%20-%20February%2015%2C%202023.pdf",

  "December 14, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Town%20Council%20Packet%20-%20December%2014%2C%202022.pdf",

  "November 9, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Updated%20Town%20Council%20Packet%20-%20November%209%2C%202022_0.pdf",

  "October 29, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Budget%20Retreat%20Packet%20-%20October%2029%2C%202022.pdf",

  "October 12, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Council%20Meeting%20Packet%20-%20October%2012%2C%202022.pdf",

  "September 14, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Council%20Meeting%20Packet%20-%20September%2014%2C%202022_0.pdf",

  "September 7, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Sept%207%20special%20meeting%20agenda.pdf",

  "August 10, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Council%20Packet%20-%20August%2010%2C%202022.pdf",

  "August 3, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/UPDATED%20Special%20Meeting%20Packet%20-%20August%203%2C%202022.pdf",

  "July 13, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Council%20Packet%20-%20July%2013%2C%202022.pdf",

  "June 8, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Council%20Packet%20-%20June%208%2C%202022.pdf",

  "May 11, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Council%20Packet%20-%20May%2011%2C%202022.pdf",

  "April 13, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Council%20Packet%20-%20April%2013%2C%202022_0.pdf",

  "March 9, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Council%20Packet%20-%20March%209%2C%202022.pdf",

  "February 28, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Special%20Meeting%20Packet%20-%20February%2028%2C%202022.pdf",

  "February 9, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Council%20Packet%20-%20February%209%2C%202022%20UPDATED.pdf",

  "January 12, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Council%20Packet%20-%20January%2012%2C%202022.pdf",

  "November 17, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Budget%20Workshop%20Packet%20-%20November%2017%2C%202022.pdf",

  "January 27, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Workshop%20Packet.pdf",

  "December 8, 2021":
    "http://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Council%20Packet%20-%20December%208%2C%202021.pdf",

  "November 10, 2021":
    "http://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Packet%20-%20November%2010%2C%202021.pdf",

  "October 23, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/00%20October%2023%20budget%20retreat%20agenda.pdf",

  "October 13, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Packet%20-%20October%2013%2C%202021_0.pdf",

  "September 8, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Packet%20-%20September%208%2C%202021.pdf",

  "August 11, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Packet%20-%20August%2011%2C%202021.pdf",

  "July 14, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Packet%20-%20July%2014%2C%202021_1.pdf",

  "June 9, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Packet%20-%20June%209%2C%202021_0.pdf",

  "May 12, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Packet%20-%20May%2012%2C%202021.pdf",

  "April 14, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Packet%20-%20April%2014%2C%202021.pdf",

  "March 10, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Packet%20-%20March%2010%2C%202021.pdf",

  "February 10, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Packet%20-%20February%2010%2C%202021.pdf",

  "January 13, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Packet%20-%20January%2013%2C%202021.pdf",

  "November 18, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Budget%20Workshop%20Packet%20-%20November%2018%2C%202021.pdf",

  "October 21, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Workshop%20Packet%20-%20October%2021%2C%202021.pdf",

  "December 9, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Agenda%20Packet%20-%20December%209%2C%202020_1.pdf",

  "November 19, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Agenda%20Packet%20-%20November%2019%2C%202020_0.pdf",

  "November 11, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Agenda%20Packet%20-%20November%2011%2C%202020.pdf",

  "October 17, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/October%2017%20budget%20retreat%20agenda.pdf",

  "October 14, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/00%20Oct%2014%20tc%20agenda.pdf",

  "September 9, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Agenda%20Packet%20-%20September%209%2C%202020_0.pdf",

  "August 12, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Agenda%20Packet%20-%20August%2012%2C%202020.pdf",

  "July 8, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Agenda%20Packet%20-%20July%208%2C%202020.pdf",

  "June 23, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/June%2023rd%20Special%20Meeting%20Packet.pdf",

  "June 10, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/UPDATED%20Full%20Agenda%20Packet%20-%20June%2010%2C%202020_0.pdf",

  "May 27, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/2020.05.27%20Updated%20-%20May%2027th%20Special%20Meeting%20Packet.pdf",

  "May 13, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/2020.05.13%20TC%20Agenda%20Packet%20%20May.pdf",

  "April 24, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/2020.04.24%20Special%20Meeting%20Packet.pdf",

  "April 8, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/2020.04.08%20TC%20Agenda%20Packet.pdf",

  "March 20, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/2020.03.20%20TC%20Special%20Meeting%20Packet.pdf",

  "March 11, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/2020.03.11%20TC%20Agenda%20Packet.pdf",

  "December 16, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway-Planning-Commission-Meeting-Packet---December-16%2C-2026-acc.pdf",

  "November 18, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway-Planning-Commission-Meeting-Packet---November-18%2C-2026-acc.pdf",

  "October 21, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway-Planning-Commission-Meeting-Packet---October-21%2C-2026-acc.pdf",

  "September 16, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway-Planning-Commission-Meeting-Packet---September-16%2C-2026--REVISION-1.pdf",

  "August 19, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway-Planning-Commission-Meeting-Packet---August-19%2C-2026.pdf",

  "July 15, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway-Planning-Commission-Meeting-Packet---July-15%2C-2026.pdf",

  "June 17, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway-Planning-Commission-Meeting-Packet---June-17%2C-2026.pdf",

  "May 20, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway-Planning-Commission-Meeting-Packet---May-20%2C-2026.pdf",

  "April 15, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/2026.04.15%20%28PC%20Meeting%20Pkt%29.pdf",

  "March 18, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/2026.03.18%20%28PC%20Meeting%20Pkt%29.pdf",

  "February 18, 2026":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/2026.02.18%20PC%20Meeting.pdf",

  "November 19, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20November%2019%2C%202025.pdf",

  "October 15, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20October%2015%2C%202025.pdf",

  "September 17, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20September%2017%2C%202025.pdf",

  "August 20, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20August%2020%2C%202025.pdf",

  "June 18, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20June%2018%202025.pdf",

  "May 21, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20May%2021%2C%202025.pdf",

  "April 16, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20April%2016%2C%202025.pdf",

  "March 19, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20March%2019%2C%202025.pdf",

  "February 19, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20February%2019%2C%202025.pdf",

  "January 28, 2025":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20January%2028%2C%202025.pdf",

  "November 26, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20November%2026%2C%202024_0.pdf",

  "October 29, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20October%2029%2C%202024.pdf",

  "September 24, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20September%2024%2C%202024.pdf",

  "August 27, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20August%2027%2C%202024.pdf",

  "July 30, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20July%2030%2C%202024.pdf",

  "June 25, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20June%2025%2C%202024.pdf",

  "May 28, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20May%2028%2C%202024.pdf",

  "April 30, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20April%2030%2C%202024.pdf",

  "March 26, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20March%2026%2C%202024.pdf",

  "February 27, 2024":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20February%2027%2C%202024.pdf",

  "October 31, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20October%2031%2C%202023.pdf",

  "September 26, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20September%2026%2C%202023.pdf",

  "August 29, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20August%2029%2C%202023.pdf",

  "June 27, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20June%2027%2C%202023.pdf",

  "April 25, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20April%2025%2C%202023.pdf",

  "April 4, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Special%20Meeting%20Packet%20-%20April%204%2C%202023.pdf",

  "March 28, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20March%2028%2C%202023.pdf",

  "February 28, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20February%2028%2C%202023.pdf",

  "January 31, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20%28updated%29%20-%20January%2031%2C%202023.pdf",

  "January 10, 2023":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Ridgway%20Planning%20Commission%20Meeting%20Packet%20-%20January%2010%2C%202023.pdf",

  "November 29, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20PC%20Meeting%20Packet%20-%20November%2029%2C%202022.pdf",

  "October 25, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20PC%20Packet%20-%20October%2025%2C%202022.pdf",

  "September 27, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Planning%20Commission%20Meeting%20Packet%20-%20September%2027%2C%202022.pdf",

  "September 22, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Special%20Planning%20Commission%20Meeting%20Packet%20-%20September%2022%2C%202022.pdf",

  "August 30, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Planning%20Commission%20Packet%20-%20August%2030%2C%202022.pdf",

  "July 26, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Planning%20Commission%20Packet%20-%20July%2026%2C%202022.pdf",

  "June 28, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Planning%20Commission%20Packet%20-%20June%2028%2C%202022.pdf",

  "May 31, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Planning%20Commission%20Packet%20-%20May%2031%2C%202022%20compressed.pdf",

  "April 26, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Planning%20Commission%20Packet%20-%20April%2026%2C%202022.pdf",

  "March 29, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Planning%20Commission%20Packet%20-%20March%2029%2C%202022.pdf",

  "February 22, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Planning%20Commission%20Packet%20-%20February%2022%2C%202022.pdf",

  "January 25, 2022":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Planning%20Commission%20Packet%20-%20January%2025%2C%202022.pdf",

  "November 30, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Planning%20Commission%20Packet%20-%20November%2030%2C%202021.pdf",

  "October 26, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Planning%20Commission%20Packet%20-%20October%2026%2C%202021%203.pdf",

  "September 28, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Planning%20Commission%20Packet%20-%20September%2028%2C%202021.pdf",

  "August 31, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Planning%20Commission%20Packet%20-%20August%2031%2C%202021.pdf",

  "July 27, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Planning%20Commission%20Packet%20-%20July%2027%2C%202021%20%28updated%29.pdf",

  "July 13, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Planning%20Commission%20Packet%20-%20July%2013%2C%202021.pdf",

  "May 25, 2021":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/Full%20Planning%20Commission%20Packet%20-%20May%2025%2C%202021.pdf",

  "July 28, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/2020.07.28%20%28PC%20Agenda%20Pkt%29.pdf",

  "June 30, 2020":
    "https://townofridgway.colorado.gov/sites/g/files/lrnvjt1246/files/documents/2020.06.30%20%28PC%20Agenda%20Pkt%29_0.pdf"
};

// ── Town of Rico Board of Trustees agenda/packet/minutes URLs ──
// Keyed by the meeting label shown on the Board of Trustees page
// (regular meetings = "<Month> <Year>"; specials/work sessions carry
// their qualifier). getRicoMeetings() looks up the "<Month> <Year>" key
// for each generated 3rd-Wednesday meeting. The bot (syncRicoAgendas in
// content-refresh.js) regenerates this map from the page every 6h, so
// new agendas/packets/minutes appear automatically as Rico posts them.
const RICO_AGENDA_MAP = {
  "October 2026":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board-of-Trustees-October-2026-Agenda.pdf"},

  "October 2026 Meeting":
    {"packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board-of-Trustees-October-2026-Packet.pdf"},

  "September 2026 Special Meeting":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board-of-Trustees-September-28-2026-Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board-of-Trustees-September-28-2026-Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Sept-28-2026-minutes.pdf"},

  "September 2026":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board-of-Trustees-September-2026-Agenda.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Sept-16-2026-minutes.pdf"},

  "September 2026 Meeting":
    {"packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board-of-Trustees-September-2026-Packet.pdf"},

  "August 2026":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board-of-Trustees-August-2026-Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board-of-Trustees-August-2026-Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Aug-19-2026-minutes.pdf"},

  "July 2026 Work Session":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20July%202026%20Agenda%20Work%20Session.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20July%202026%20Pakcet%20Work%20Session_0.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/July-22-2026-minutes.pdf"},

  "July 2026":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20July%202026%20Agenda.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/July-15-2026-minutes.pdf"},

  "July 2026 Meeting":
    {"packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20July%202026%20Packet.pdf"},

  "June 2026":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20June%202026%20Agenda.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/June-17-2026-minutes.pdf"},

  "June 2026 Meeting":
    {"packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20June%202026%20Packet.pdf"},

  "June 2026 Special Meeting":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20June%202026%20Agenda%20Special%20Meeting_0.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20June%202026%20Packet%20Special%20Meeting.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/June%20Spec.%202026%20minutes.pdf"},

  "May 2026":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20May%202026%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20May%202026%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/May%202026%20minutes.pdf"},

  "April 2026":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20April%202026%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20April%202026%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/April%202026%20minutes.pdf"},

  "March 2026":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20March%202026%20Agenda_0.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20March%202026%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/March%202026%20minutes.pdf"},

  "February 2026":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20February%202026%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20February%202026%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Feb%202026%20minutes.pdf"},

  "February 2026 Work Session":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20February%202026%20Work%20Session%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20February%202026%20Work%20Session%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/feb%202026%20special%20minutes.pdf"},

  "January 2026":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20January%202026%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20January%202026%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/January%202026%20minutes.pdf"},

  "December 2025":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20December%202025%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20December%202025%20Packet_0.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/December%202025%20minutes.pdf"},

  "December 2025 Special Meeting":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20December%203%202025%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20December%203%202025%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/December%203%202025%20minutes%20special%20meeting.pdf"},

  "November 2025":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20November%202025%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20November%202025%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/nov%2019_%202025%20minutes.pdf"},

  "October 2025":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20October%202025%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20October%202025%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/october%202025%20minutes.pdf"},

  "September 2025":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20September%202025%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20September%202025%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/September%2017%20minutes.pdf"},

  "August 2025":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20August%202025%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20August%202025%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/August%2020%20minutes.pdf"},

  "August 2025 Planning Commission and Board of Trustee Joint Meeting":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Planning%20Commission%20and%20Board%20of%20Trustees%20Joint%20Meeting%20Agenda%20August%2013%202025.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Planning%20Commission%20and%20Board%20of%20Trustees%20Joint%20Meeting%20Packet%20August%2013%202025.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/august%2013_%202025%20minutes.pdf"},

  "July 2025":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20July%202025%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20July%202025%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/July%2016%20minutes.pdf"},

  "July 2025 Special Meeting":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20July%20Special%20Meeting%202025%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20July%20Special%20Meeting%202025%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/July%209%20minutes.pdf"},

  "June 2025":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20June%202025%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20June%202025%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/June%2018%20minutes.pdf"},

  "June 2025 Planning Commission and Board of Trustee Joint Meeting":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Planning%20Commission%20and%20Board%20of%20Trustees%20Joint%20Meeting%20Agenda%20June%2011%202025.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/June%2011%20minutes.pdf"},

  "May 2025":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20May%202025%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20May%202025%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/minutes%20may%2021%202025.pdf"},

  "May 2025 Planning Commission and Board of Trustee Joint Meeting":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Planning%20Commission%20and%20Board%20of%20Trustees%20Joint%20Meeting%20Agenda%20May%2014%202025.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Planning%20Commission%20and%20Board%20of%20Trustees%20Joint%20Meeting%20Packet%20May%2014%202025.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/minutes%20may%2014%202025.pdf"},

  "April 2025":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20April%202025%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20April%202025%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/minutes%20april%2016%202025.pdf"},

  "March 2025":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20March%202025%20Agenda_0.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20March%202025%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/minutes%20mar%2019%202025.pdf"},

  "March 2025 Special Meeting":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20March%203rd%202025%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20March%203rd%202025%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/minutes%20mar%203%202025.pdf"},

  "February 2025":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20February%202025%20Agenda_0.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20February%202025%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/minutes%20feb%2019%202025.pdf"},

  "January 2025 Special Session":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20January%202025%20Agenda%20Special%20Meeting.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20January%202025%20Packet%20Special%20Meeting.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/minutes%20jan%2030%202025.pdf"},

  "January 2025":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20January%202025%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20January%202025%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/minutes%20jan%2015%202025.pdf"},

  "December 2024":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20December%20%202024%20Agenda%20.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20December%20%202024%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/minutes%20December%202024.pdf"},

  "November 2024":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20November%20%202024%20Agenda%20.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20November%20%202024%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/minutes%20November%202024.pdf"},

  "October 2024":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20October%202024%20Agenda%20_0.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20October%202024%20Packet_0.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/October%2016_%202024%20minutes.pdf"},

  "September 2024":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20September%202024%20Agenda%20_0.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20September%202024%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/September_%202024%20minutes.pdf"},

  "September 2024 Planning Commission and Board of Trustee Joint Meeting":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Planning%20Commission%20and%20Board%20of%20Trustees%20Joint%20Meeting%20Agenda%20September%2011%202024.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Planning%20Commission%20and%20Board%20of%20Trustees%20Joint%20Meeting%20Packet%20September%2011%202024_0.pdf"},

  "August 2024":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20August%2021%202024%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20August%2021%202024%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/August%2021_%202024%20minutes.pdf"},

  "July 2024":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20July%2017%202024%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20July%2017%202024%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/July%2017_%202024%20minutes.pdf"},

  "June 2024":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20June%2019%202024%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20June%2019%202024%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/June%2019_%202024%20minutes.pdf"},

  "May 2024":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20May%2015%202024%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20May%2015%202024%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/May%2015_%202024%20minutes.pdf"},

  "April 2024":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20April%2017%202024%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20April%2017%202024%20Packet.pdf"},

  "March 2024":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20March%2020%202024%20Agenda_1.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20March%2020%202024%20Packet_1.pdf"},

  "March 2024 VCUP Public Forum":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20March%207%202024%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/March%207%20VCUP%20Public%20Forum%20Handouts_without%20CT.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/3.7.24.pdf"},

  "March 2024 VCUP Special Session":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20March%206%202024%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20March%206%202024%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/3.6.24.pdf"},

  "February 2024":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20February%2028%202024%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20February%2028%202024%20Packet.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/2.28.24.pdf"},

  "February 2024 Sewer Work Session":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20Feb%2015%202024%20Agenda.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Rico%20Wastewater%20Collection%20and%20Treatment%20System%20%281%29.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/2.15.24.pdf"},

  "January 2024":
    {"agenda":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20January%2017%202024%20Agenda_0.pdf","packet":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/Board%20of%20Trustees%20January%2017%202024%20Packet_0.pdf","minutes":"https://townofrico.colorado.gov/sites/g/files/lrnvjt3111/files/documents/1.17.24.pdf"}
};

function getCountyCachedMeetings() {
  const out = COUNTY_CACHED_DATA.map(m => {
    const eventDate = localDate(m.date);
    // Explicit agendaUrl override (used for entities not on CivicClerk, e.g.
    // the SSR Housing Code Update meetings whose packets are in DocumentCenter).
    const link = m.agendaUrl
      ? m.agendaUrl
      : (m.civicClerkId
          ? COUNTY_CIVICCLERK_BASE + m.civicClerkId + '/files'
          : COUNTY_CIVICCLERK_FALLBACK);
    const categoryLabel = m.type === 'planning'  ? 'Planning Commission'
                        : m.type === 'ssr'       ? 'SSR Roundtable'
                        : /board/i.test(m.title || '') ? 'Board Meeting'
                        : 'Meeting';

    return {
      title: m.title,
      link,
      description: m.note || '',
      eventDate,
      eventDates: '',
      eventTimes: m.time || '',
      location: m.location || '',
      source: 'county',
      sourceLabel: 'San Miguel County',
      category: categoryLabel,
      canceled: false,
      hasAgenda: !!(m.agendaUrl || m.civicClerkId),
      agendaLink: m.agendaUrl
        ? m.agendaUrl
        : (m.civicClerkId ? COUNTY_CIVICCLERK_BASE + m.civicClerkId + '/files' : null),
      packetUrl: m.packetUrl || null
    };
  });

  // The static COUNTY_CACHED_DATA list can fall behind the bot's agenda scraper
  // (which keeps MANUAL_SUMMARIES current). Surface any FUTURE San Miguel County
  // meeting that already has a generated summary but isn't in the cached list —
  // so freshly-scraped BOCC / Planning / commission meetings appear even before
  // the cache is regenerated. Dedup against the cache by date + board type.
  if (typeof MANUAL_SUMMARIES !== 'undefined' && MANUAL_SUMMARIES) {
    const todayMT = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Denver' });
    const ctok = (t) => /planning/i.test(t) ? 'pc'
      : /board of county commissioners|commissioners|bocc/i.test(t) ? 'bocc'
      : /open space/i.test(t) ? 'openspace'
      : /historic/i.test(t) ? 'historical'
      : (meetingBoardToken(t) || 'gen');
    const seen = {};
    // Key on the eventDate's LOCAL calendar day (localDateKey), NOT a Denver
    // toLocaleDateString round-trip. localDate() builds each eventDate from the
    // intended calendar date via `new Date(y, m, d)` (local midnight), so its
    // local Y-M-D always equals that date. Re-formatting through
    // timeZone:'America/Denver' on a UTC runner (CI) instead shifts local-
    // midnight back a day (Jul 9 00:00 UTC -> Jul 8 18:00 MT -> "2026-07-08"),
    // so the key stopped matching the raw "YYYY-MM-DD" date used on the summary
    // side below — and a renamed meeting's stale shadow slipped through. See the
    // Jul 8/9 joint-work-session dedup test.
    out.forEach(m => { if (m.eventDate) seen[localDateKey(m.eventDate) + '|' + ctok(m.title)] = 1; });
    // The county sometimes RENAMES a meeting (e.g. "Board of County
    // Commissioners Work Session" -> "...Special - In Norwood at Sheriff Annex",
    // "Planning Commission Meeting" -> "...Joint Work Session"), which leaves the
    // older placeholder-keyed entry behind. Both share the same date+board, so we
    // must surface exactly ONE — and it has to be the CURRENT one (which carries
    // the real agenda summary), not whichever key happened to be inserted first.
    // So group future summary keys by date+board and keep the RICHEST: a real
    // summary beats an "agenda not posted yet" placeholder; among equals, the
    // longer (more detailed) text wins.
    const isPlaceholder = (s) => !s || /hasn['’]?t been posted|not (yet )?(been )?posted|no agenda (items|detail)|nothing to summarize|not available yet|isn['’]?t available/i.test(s);
    // The bot stores each meeting's real agenda deep link (the CivicClerk
    // /event/<id>/files/agenda/<fileId> URL) in MEETING_AGENDA_META, keyed by
    // the SAME source|date|title as the summary. Without it this fallback used
    // to link the bare portal home — so a card that HAD a full agenda summary
    // still sent readers to a directory listing instead of the agenda (caught
    // on the Jul 15 2026 BOCC digest card).
    const agendaMeta = (typeof MEETING_AGENDA_META !== 'undefined' && MEETING_AGENDA_META) ? MEETING_AGENDA_META : {};
    const best = {};   // dk -> { rawTitle, eventDate, summary, agendaUrl }
    for (const key of Object.keys(MANUAL_SUMMARIES)) {
      if (key.slice(0, 7).toLowerCase() !== 'county|') continue;
      const parts = key.split('|');
      const date = parts[1];
      if (!date || date < todayMT) continue;                 // future meetings only
      const eventDate = localDate(date);
      if (!eventDate || isNaN(eventDate.getTime())) continue;
      const rawTitle = (parts.slice(2).join('|') || 'County Meeting')
        .replace(/\s*-\s*[A-Z][a-z]{2}\s+\d{1,2}\s+\d{4}\s*$/, '').trim() || 'County Meeting';
      const dk = date + '|' + ctok(rawTitle);
      if (seen[dk]) continue;                                // already covered by the static cache
      const summary = String(MANUAL_SUMMARIES[key] || '');
      const metaEntry = agendaMeta[key];
      const agendaUrl = (metaEntry && typeof metaEntry === 'object' && metaEntry.agendaUrl) || '';
      const cur = best[dk];
      const better = !cur
        || (isPlaceholder(cur.summary) && !isPlaceholder(summary))              // real beats placeholder
        || (isPlaceholder(cur.summary) === isPlaceholder(summary) && summary.length > cur.summary.length);
      if (better) best[dk] = { rawTitle, eventDate, summary, agendaUrl };
    }
    for (const dk of Object.keys(best)) {
      const b = best[dk];
      const agendaLink = b.agendaUrl || COUNTY_CIVICCLERK_FALLBACK;
      out.push({
        title: b.rawTitle,
        link: agendaLink,
        description: b.summary,
        eventDate: b.eventDate,
        eventDates: '',
        eventTimes: '',
        location: '',
        source: 'county',
        sourceLabel: 'San Miguel County',
        category: /planning/i.test(b.rawTitle) ? 'Planning Commission' : /board/i.test(b.rawTitle) ? 'Board Meeting' : 'Meeting',
        canceled: false,
        hasAgenda: !!b.agendaUrl,
        agendaLink
      });
    }
  }

  return out;
}

function getMVMeetings() {
  return MV_CACHED_DATA.map(m => {
    const eventDate = localDate(m.date);
    const hasAgenda = !!m.agendaUrl;
    const link = m.agendaUrl || (m.board === 'drb' ? MV_DRB_URL : MV_TC_URL);

    let description = '';
    if (m.note) {
      description = m.note;
    }
    // No generic "Agenda available" fallback — the "Agenda Posted →" button already signals this

    return {
      title: m.special ? m.title + ' -- Special Meeting' : m.title,
      link,
      description,
      eventDate,
      eventDates: '',
      eventTimes: m.time || '',
      location: m.location || '',
      source: 'mv',
      sourceLabel: 'Mountain Village',
      category: m.board === 'drb' ? 'DRB Meeting' : 'Meeting',
      canceled: false,
      hasAgenda,
      agendaLink: m.agendaUrl || null,
      packetUrl: m.packetUrl || null
    };
  });
}

function getSchoolMeetings() {
  // Map each entry to a card object first
  const cards = SCHOOL_CACHED_DATA.map(m => {
    const eventDate = localDate(m.date);
    // ParentSquare hrefs are protocol-relative ("//files.smartsites…") — a bare
    // "//" link breaks in email clients and the .ics, so force https.
    const agendaUrl = m.agendaUrl ? String(m.agendaUrl).replace(/^\/\//, 'https://') : null;
    const hasAgenda = !!agendaUrl;
    const link = agendaUrl || SCHOOL_BOARD_URL;

    let description = '';
    if (m.note) {
      description = m.note;
    } else if (hasAgenda) {
      description = 'Agenda/packet available (PDF).';
    }

    return {
      title: m.special ? m.title + ' -- Special Meeting' : m.title,
      link,
      description,
      eventDate,
      eventDates: '',
      eventTimes: m.time || '',
      location: m.location || '',
      source: 'school',
      sourceLabel: 'School District R-1',
      category: m.special ? 'Special Meeting' : 'Board Meeting',
      canceled: false,
      hasAgenda,
      // The district's posted file IS the full packet (…_mm_packet.pdf).
      packetUrl: m.packetUrl || (/packet/i.test(agendaUrl || '') ? agendaUrl : null),
      _rawTime: m.time || ''
    };
  });

  // Merge same-day pairs (e.g. Work Session 3:30 PM + Monthly Meeting 5:15 PM
  // on the same date) into a single combined card so they don't look like
  // duplicates.  The earlier meeting's time is shown first; the later meeting's
  // title becomes the suffix.  Agenda link from whichever entry has one.
  const merged = [];
  const seen = new Set();
  for (let i = 0; i < cards.length; i++) {
    if (seen.has(i)) continue;
    const a = cards[i];
    const dateKey = a.eventDate ? a.eventDate.toISOString().slice(0, 10) : null;
    let combined = false;
    for (let j = i + 1; j < cards.length; j++) {
      if (seen.has(j)) continue;
      const b = cards[j];
      const bKey = b.eventDate ? b.eventDate.toISOString().slice(0, 10) : null;
      if (dateKey && bKey === dateKey) {
        // Same day — merge: keep earlier time, combine title, keep any agenda
        const aTime = a._rawTime;
        const bTime = b._rawTime;
        const earlier = (!aTime || (bTime && aTime <= bTime)) ? a : b;
        const later   = earlier === a ? b : a;
        const hasAgendaCombined = earlier.hasAgenda || later.hasAgenda;
        const combinedLink = (earlier.hasAgenda ? earlier.link : null) || (later.hasAgenda ? later.link : null) || earlier.link;
        // Build a short title: strip common "Telluride Board of Education " prefix, join with " & "
        const shorten = t => t.replace(/^(Telluride\s+)?Board of Education\s+/i, '').replace(/\s*--\s*Special Meeting$/i, '');
        const combinedTitle = 'Telluride Board of Education ' + shorten(earlier.title) + ' & ' + shorten(later.title);
        const combinedTime = aTime && bTime ? aTime + ' & ' + bTime : (aTime || bTime);
        merged.push(Object.assign({}, earlier, {
          title: combinedTitle,
          link: combinedLink,
          eventTimes: combinedTime,
          hasAgenda: hasAgendaCombined,
          packetUrl: earlier.packetUrl || later.packetUrl || null
        }));
        seen.add(i);
        seen.add(j);
        combined = true;
        break;
      }
    }
    if (!combined) {
      seen.add(i);
      merged.push(a);
    }
  }

  // Strip internal helper field
  return merged.map(({ _rawTime, ...rest }) => rest);
}

function getFireMeetings() {
  return FIRE_CACHED_DATA.map(m => {
    const eventDate = localDate(m.date);
    const hasAgenda = !!m.agendaUrl;
    const link = m.agendaUrl || FIRE_BOARD_URL;

    let description = '';
    if (m.note) {
      description = m.note;
    } else if (hasAgenda) {
      description = 'Board agenda available (PDF).';
    }

    return {
      title: m.special ? m.title + ' -- Special Meeting' : m.title,
      link,
      description,
      eventDate,
      eventDates: '',
      eventTimes: m.time || '',
      location: m.location || '',
      source: 'fire',
      sourceLabel: 'Fire District',
      category: m.special ? 'Special Meeting' : 'Board Meeting',
      canceled: false,
      hasAgenda,
      packetUrl: m.packetUrl || null
    };
  });
}

function getMedMeetings() {
  return MED_CACHED_DATA.map(m => {
    const eventDate = localDate(m.date);
    const hasAgenda = !!m.agendaUrl;
    const link = m.agendaUrl || MED_BOARD_URL;

    let description = '';
    if (m.note) {
      description = m.note;
    } else if (hasAgenda) {
      description = 'Board agenda available (PDF).';
    }

    return {
      title: m.special ? m.title + ' -- Special Meeting' : m.title,
      link,
      description,
      eventDate,
      eventDates: '',
      eventTimes: m.time || '',
      location: m.location || '',
      source: 'med',
      sourceLabel: 'Medical Center',
      category: m.special ? 'Special Meeting' : 'Board Meeting',
      canceled: false,
      hasAgenda,
      packetUrl: m.packetUrl || null
    };
  });
}

function getNorwoodMeetings() {
  const boardUrls = { bot: NORWOOD_BOT_URL, pz: NORWOOD_PZ_URL, nwc: NORWOOD_NWC_URL, san: NORWOOD_SAN_URL };
  return NORWOOD_CACHED_DATA.map(m => {
    const eventDate = localDate(m.date);
    const hasAgenda = !!m.agendaUrl;
    const link = m.agendaUrl || boardUrls[m.board] || NORWOOD_BOT_URL;

    let description = '';
    if (m.note) {
      description = m.note;
    }

    return {
      title: m.title,
      link,
      description,
      eventDate,
      eventDates: '',
      eventTimes: '',
      location: '1670 Naturita St, Norwood CO 81423',
      source: 'norwood',
      sourceLabel: 'Norwood',
      category: 'Meeting',
      canceled: false,
      hasAgenda,
      packetUrl: m.packetUrl || null
    };
  });
}

function getOphirMeetings() {
  const boardUrls = { ga: OPHIR_GA_URL, pz: OPHIR_PZ_URL };
  return OPHIR_CACHED_DATA.map(m => {
    const eventDate = localDate(m.date);
    const hasAgenda = !!m.agendaUrl;
    const link = m.agendaUrl || boardUrls[m.board] || OPHIR_GA_URL;

    let description = '';
    if (m.note) {
      description = m.note;
    }

    return {
      title: m.title,
      link,
      description,
      eventDate,
      eventDates: '',
      eventTimes: '',
      location: 'Town of Ophir, CO 81426',
      source: 'ophir',
      sourceLabel: 'Ophir',
      category: 'Meeting',
      canceled: false,
      hasAgenda,
      // Ophir posts one combined 'GA Meeting Packet'; show it as the packet too.
      packetUrl: m.packetUrl || (/packet/i.test(m.agendaUrl || '') ? m.agendaUrl : null)
    };
  });
}

function getAirportMeetings() {
  return AIRPORT_CACHED_DATA.map(m => {
    const eventDate = localDate(m.date);
    return {
      title: m.title,
      link: m.packetUrl || AIRPORT_BOARD_URL,
      description: m.note || 'Regular board meeting of the Telluride Regional Airport Authority.',
      eventDate,
      eventDates: '',
      eventTimes: m.time || '12:00 PM',
      location: m.location || 'Terminal Observation Lounge, Telluride Regional Airport',
      source: 'airport',
      sourceLabel: 'TEX',
      category: 'Meeting',
      canceled: false,
      // TRAA posts one packet PDF (agenda included) per meeting.
      hasAgenda: !!m.packetUrl,
      packetUrl: m.packetUrl || null
    };
  });
}

function getSmartMeetings() {
  return SMART_CACHED_DATA.map(m => {
    const eventDate = localDate(m.date);
    const hasAgenda = !!m.agendaUrl;
    const link = m.agendaUrl || SMART_BOARD_URL;

    let description = '';
    if (m.note) {
      description = m.note;
    } else if (hasAgenda) {
      description = m.packetUrl
        ? 'Board agenda and full meeting packet available (PDF).'
        : 'Board agenda available (PDF).';
    }

    return {
      title: m.special ? m.title + ' -- Special Meeting' : m.title,
      link,
      description,
      eventDate,
      eventDates: '',
      eventTimes: m.time || '',
      location: m.location || '',
      source: 'smart',
      sourceLabel: 'SMART Transit',
      category: m.special ? 'Special Meeting' : 'Board Meeting',
      canceled: false,
      hasAgenda,
      packetUrl: m.packetUrl || null
    };
  });
}

// TMVOA (Telluride Mountain Village Owners Association) — a private HOA, not
// a government body, so it's clearly labeled as such in sourceLabel. Covers
// the Gondola Leadership Committee, Gondola Subcommittee, Board of Directors,
// Investment Committee, Annual Members Meeting, and the joint Town-of-
// Mountain-Village Merchant Meetings — everything on TMVOA's own
// meeting-materials listing page. Rebuilt every run by syncTMVOAAgendas().
function getTMVOAMeetings() {
  if (typeof TMVOA_CACHED_DATA === 'undefined') return [];
  return TMVOA_CACHED_DATA.map(m => {
    const eventDate = localDate(m.date);
    const hasAgenda = !!m.agendaUrl;
    const link = m.agendaUrl || TMVOA_URL;

    let description = '';
    if (hasAgenda) {
      description = m.packetUrl
        ? 'Agenda and meeting materials available (PDF).'
        : 'Agenda available (PDF).';
    }

    return {
      title: m.title,
      link,
      description,
      eventDate,
      eventDates: '',
      eventTimes: '',
      location: m.location || '',
      source: 'tmvoa',
      sourceLabel: 'TMVOA',
      category: 'Board Meeting',
      canceled: false,
      hasAgenda,
      packetUrl: m.packetUrl || null
    };
  });
}

// Ridgway Town Council + Planning Commission. Surfaces RIDGWAY_CACHED_DATA
// stubs (each tagged board:'council'|'pc') and pulls the agenda/packet PDF
// from RIDGWAY_AGENDA_MAP by date (the bot refreshes that map from the two
// colorado.gov board pages every 6h). Same single "Town of Ridgway" entity.
// City of Ouray (the city government; Ouray County is getOurayMeetings()).
// Real rows come from BoardBook (OURAY_CITY_CACHED_DATA, rebuilt every refresh)
// with the actual start time, address and agenda/packet PDF. BoardBook lists a
// meeting only once its agenda posts (~a week out), so the City's published
// regular schedule fills the weeks beyond: City Council 1st & 3rd Monday at
// 6:00 PM (a Monday holiday moves it to Tuesday — Labor Day 2026 → Tue Sep 8,
// which BoardBook confirms) and Planning Commission 2nd Tuesday at 4:00 PM.
// A projected meeting is dropped as soon as BoardBook has that body within
// two days of it.
function getOurayCityMeetings() {
  const rows = (typeof OURAY_CITY_CACHED_DATA !== 'undefined') ? OURAY_CITY_CACHED_DATA : [];
  const listUrl = (typeof OURAY_CITY_URL !== 'undefined') ? OURAY_CITY_URL : 'https://meetings.boardbook.org/Public/Organization/2503';
  const LOC = 'Ouray Community Center, 320 6th Ave, Ouray, CO 81427';
  const base = (m) => ({
    eventDates: '', source: 'ouraycity', sourceLabel: 'City of Ouray', canceled: false,
    category: m.board === 'pc' ? 'Planning Commission' : (/work session/i.test(m.title || '') ? 'Work Session' : 'City Council'),
  });
  const out = rows.map(m => Object.assign(base(m), {
    title: m.title,
    link: m.agendaUrl || listUrl,
    description: m.note || '',
    eventDate: localDate(m.date),
    eventTimes: m.time || '',
    location: m.location || LOC,
    hasAgenda: !!m.agendaUrl,
    agendaLink: m.agendaUrl || null,
    packetUrl: m.packetUrl || null,
  }));

  const pad = (n) => String(n).padStart(2, '0');
  const key = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const nth = (y, mo, dow, n) => { const f = new Date(y, mo, 1).getDay(); return new Date(y, mo, 1 + ((dow - f + 7) % 7) + 7 * (n - 1)); };
  const lastMon = (y, mo) => { const d = new Date(y, mo + 1, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };
  const holidays = (y) => new Set([nth(y, 0, 1, 3), nth(y, 1, 1, 3), lastMon(y, 4), nth(y, 8, 1, 1),
    new Date(y, 0, 1), new Date(y, 6, 4), new Date(y, 10, 11), new Date(y, 11, 25)].map(key));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const horizon = new Date(today.getTime() + 60 * 86400000);
  // Only a REGULAR meeting stands in for a projected one — a work session or
  // special at 4 PM must not hide the 6 PM regular meeting the same day.
  const posted = (board, d) => rows.some(m => (m.board || 'council') === board && !/work session|special|joint/i.test(m.title || '') && Math.abs(localDate(m.date) - d) <= 2 * 86400000);
  const project = (board, d, time, title) => {
    if (d < today || d > horizon || posted(board, d)) return;
    out.push(Object.assign(base({ board, title }), {
      title, link: listUrl,
      description: "Regular meeting on the City of Ouray's published schedule. The agenda is usually posted on BoardBook about a week ahead.",
      eventDate: d, eventTimes: time, location: LOC,
      hasAgenda: false, agendaLink: null, packetUrl: null,
    }));
  };
  for (let i = 0; i <= 2; i++) {
    const b = new Date(today.getFullYear(), today.getMonth() + i, 1);
    const y = b.getFullYear(), mo = b.getMonth(), hol = holidays(y);
    for (const n of [1, 3]) {
      let d = nth(y, mo, 1, n);
      if (hol.has(key(d))) d = new Date(y, mo, d.getDate() + 1);
      project('council', d, '6:00 PM', 'Ouray City Council Regular Meeting');
    }
    project('pc', nth(y, mo, 2, 2), '4:00 PM', 'Ouray Planning Commission Regular Meeting');
  }
  // Standing Zoom (OURAY_CITY_ZOOM, from the City's own pages). Council's room
  // is published for REGULAR meetings only; the Planning Commission's for all.
  const zoomCfg = (typeof OURAY_CITY_ZOOM !== 'undefined') ? OURAY_CITY_ZOOM : {};
  for (const m of out) {
    const z = m.category === 'Planning Commission' ? zoomCfg.pc
      : (/regular/i.test(m.title || '') ? zoomCfg.council : null);
    if (!z) continue;
    m.zoomUrl = z.zoomUrl; m.zoomMeetingId = z.meetingId; m.zoomPasscode = z.passcode; m.zoomPhone = z.phone;
  }
  return out.sort((a, b) => a.eventDate - b.eventDate);
}

function getRidgwayMeetings() {
  if (typeof RIDGWAY_CACHED_DATA === 'undefined') return [];
  const amap = (typeof RIDGWAY_AGENDA_MAP !== 'undefined') ? RIDGWAY_AGENDA_MAP : {};
  const PC_URL = 'https://townofridgway.colorado.gov/i-want-to/ridgway-planning-commission';
  return RIDGWAY_CACHED_DATA.map(m => {
    const eventDate = localDate(m.date);
    const agendaUrl = m.agendaUrl || amap[m.date] || null;
    const hasAgenda = !!agendaUrl;
    const isPC = m.board === 'pc';
    const baseUrl = isPC ? PC_URL : (typeof RIDGWAY_COUNCIL_URL !== 'undefined' ? RIDGWAY_COUNCIL_URL : PC_URL);
    return {
      title: m.title,
      link: agendaUrl || baseUrl,
      description: m.note || (hasAgenda ? 'Agenda and full meeting packet available (PDF).' : ''),
      eventDate,
      eventDates: '',
      eventTimes: m.time || '',
      location: m.location || '',
      source: 'ridgway',
      sourceLabel: 'Town of Ridgway',
      category: /special/i.test(m.title) ? 'Special Meeting' : (isPC ? 'Planning Commission' : 'Town Council'),
      canceled: false,
      hasAgenda,
      // Ridgway posts ONE combined 'Agenda & Packet' PDF — it is the packet.
      packetUrl: agendaUrl || null
    };
  });
}

// Town of Rico Board of Trustees. Rico meets the 3rd Wednesday of every month
// at 7:00 PM (Rico Town Hall, 2 Commercial St). Rather than hand-seed stubs,
// we GENERATE the upcoming regular meetings deterministically from that
// schedule (so future meetings always appear, even before the bot runs), then
// enrich each with its Agenda/Packet/Minutes PDFs from RICO_AGENDA_MAP, keyed
// by "<Month> <Year>" and refreshed from the Board of Trustees page every 6h.
function getRicoMeetings() {
  const MONTHS = ['January','February','March','April','May','June','July',
                  'August','September','October','November','December'];
  const boardUrl = (typeof RICO_BOARD_URL !== 'undefined')
    ? RICO_BOARD_URL
    : 'https://townofrico.colorado.gov/government/board-of-trustees';
  const amap = (typeof RICO_AGENDA_MAP !== 'undefined') ? RICO_AGENDA_MAP : {};

  // 3rd Wednesday (weekday 3) of a given year/month (month is 0-based).
  function thirdWednesday(year, month) {
    const firstDow = new Date(year, month, 1).getDay();      // 0=Sun..6=Sat
    const firstWed = 1 + ((3 - firstDow + 7) % 7);
    return firstWed + 14;
  }

  const out = [];
  const now = new Date();
  // Generate the current month + next 3 months of regular meetings. gov-hub.html
  // filters to today→+30d, so this always yields the next 1–2 upcoming meetings
  // while staying correct as the window rolls forward month to month.
  for (let i = 0; i <= 3; i++) {
    const base = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const year = base.getFullYear();
    const month = base.getMonth();
    const day = thirdWednesday(year, month);
    const dateStr = MONTHS[month] + ' ' + day + ', ' + year;
    const eventDate = localDate(dateStr);
    const monthKey = MONTHS[month] + ' ' + year;
    const docs = amap[monthKey] || {};
    const agendaUrl = docs.agenda || null;
    const hasAgenda = !!agendaUrl;
    out.push({
      title: 'Rico Board of Trustees Regular Meeting',
      link: agendaUrl || boardUrl,
      description: hasAgenda
        ? 'Board agenda and full meeting packet available (PDF).'
        : 'Regular monthly meeting of the Rico Board of Trustees. The agenda and packet are typically posted the Wednesday before the meeting.',
      eventDate,
      eventDates: '',
      eventTimes: '7:00 PM',
      location: 'Rico Town Hall, 2 Commercial St, Rico',
      source: 'rico',
      sourceLabel: 'Town of Rico',
      category: 'Board Meeting',
      canceled: false,
      hasAgenda,
      agendaLink: agendaUrl,
      packetUrl: docs.packet || null,
      minutesUrl: docs.minutes || null
    });
  }
  return out;
}

// Ouray County meetings (Board of County Commissioners + Planning Commission).
// content-refresh.js scrapes Ouray County's CivicPlus AgendaCenter RSS into
// MANUAL_SUMMARIES under the 'ouray|<date>|<agenda text>' source, but there's
// no OURAY_CACHED_DATA array or getter — so Ouray meetings never surfaced on
// the site or in the weekly digest. We surface upcoming meetings straight from
// those summary keys (the bot keeps them fresh): the board is inferred from the
// agenda text and the generated summary rides along as the description.
function getOurayMeetings() {
  const out = [];
  const seen = {};
  // BOCC: real CivicClerk rows (OURAY_COUNTY_CACHED_DATA — time, location,
  // agenda + packet). Added 2026-09-29; before that Ouray County only showed
  // meetings that had a summary, and the summaries' source feed had gone dry.
  const rows = (typeof OURAY_COUNTY_CACHED_DATA !== 'undefined') ? OURAY_COUNTY_CACHED_DATA : [];
  for (const m of rows) {
    const eventDate = localDate(m.date);
    if (!eventDate || isNaN(eventDate.getTime())) continue;
    seen[localDateKey(eventDate) + '|' + (m.board === 'pc' ? 'pc' : 'bocc')] = 1;
    out.push({
      title: m.title,
      link: m.agendaUrl || (m.civicClerkId ? 'https://ouraycoco.portal.civicclerk.com/event/' + m.civicClerkId + '/files' : 'https://ouraycoco.portal.civicclerk.com/'),
      description: m.note || '',
      eventDate,
      eventDates: '',
      eventTimes: m.time || '',
      location: m.location || 'Ouray County, CO',
      source: 'ouray',
      sourceLabel: 'Ouray County',
      category: m.board === 'pc' ? 'Planning Commission' : (/work session/i.test(m.title) ? 'Work Session' : 'Board of County Commissioners'),
      canceled: false,
      hasAgenda: !!m.agendaUrl,
      agendaLink: m.agendaUrl || null,
      packetUrl: m.packetUrl || null
    });
  }
  // Planning Commission (still on AgendaCenter): summary-derived, as before.
  if (typeof MANUAL_SUMMARIES === 'undefined' || !MANUAL_SUMMARIES) return out;
  for (const key of Object.keys(MANUAL_SUMMARIES)) {
    if (key.slice(0, 6).toLowerCase() !== 'ouray|') continue;
    const parts = key.split('|');
    const date = parts[1];
    const raw = (parts.slice(2).join('|') || '').toLowerCase();
    const eventDate = localDate(date);
    if (!eventDate || isNaN(eventDate.getTime())) continue;
    const isPC = /planning commission/.test(raw);
    const isBOCC = /board of county commissioners|\bcommissioners\b|\bbocc\b/.test(raw);
    // Board-only title; the "Ouray County" entity rides on sourceLabel (consumers
    // that build a heading prefix it with the source — e.g. weekly-email.js).
    const title = isPC ? 'Planning Commission' : isBOCC ? 'Board of County Commissioners' : 'Meeting';
    // BOCC now comes from CivicClerk above; only fall back for PC / other.
    if (!isPC && rows.length) continue;
    const dk = date + '|' + title;
    if (seen[dk] || seen[date + '|' + (isPC ? 'pc' : 'bocc')]) continue; seen[dk] = 1;
    out.push({
      title,
      link: 'https://ouraycountyco.gov/AgendaCenter',
      description: MANUAL_SUMMARIES[key] || '',
      eventDate,
      eventDates: '',
      eventTimes: '',
      location: 'Ouray County, CO',
      source: 'ouray',
      sourceLabel: 'Ouray County',
      category: isPC ? 'Planning Commission' : 'Board of County Commissioners',
      canceled: false,
      hasAgenda: false,
      packetUrl: null
    });
  }
  return out;
}

function getTownAgendaLink(title, eventDate) {
  if (!eventDate) return TOWN_CIVICWEB_FALLBACK;
  const dateKey = localDateKey(eventDate);
  // Try exact title match first
  const exactKey = title + '|' + dateKey;
  let meetingId = TOWN_CIVICWEB_IDS[exactKey];
  // Try partial match on date only
  if (!meetingId) {
    for (const key of Object.keys(TOWN_CIVICWEB_IDS)) {
      if (key.endsWith('|' + dateKey)) {
        meetingId = TOWN_CIVICWEB_IDS[key];
        break;
      }
    }
  }
  if (!meetingId) return null;
  return TOWN_CIVICWEB_BASE + meetingId;
}

// Bot-synced upcoming Telluride board/commission meetings — Town Council,
// Planning & Zoning Commission, Telluride Housing Authority Subcommittee, Ethics
// Commission, and the joint P&Z/HARC subcommittee. Populated by
// content-refresh.js syncTellurideBoardMeetings() from the CivicWeb
// MeetingsService (HARC stays in TELLURIDE_CACHED_DATA above). Empty until the
// next content-refresh run. Each entry: {date,title,agendaUrl,hasAgenda,location,time}.
const TELLURIDE_BOARD_MEETINGS = [
  {
    date: "December 14, 2026",
    title: "Ecology Commission Work Session",
    agendaUrl: "https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8419",
    hasAgenda: true,
    location: "Wilkinson Public Library Meeting Room #6/Hybrid",
    time: "10:00 AM",
    civicwebId: 8419,
    packetUrl: "https://telluride-co.civicweb.net/document/450281/"
  },
  {
    date: "December 15, 2026",
    title: "Town Council",
    agendaUrl: "https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8047",
    hasAgenda: true,
    location: "Hybrid/Rebekah Hall, 113 W Columbia Ave",
    time: "9:30 AM",
    civicwebId: 8047,
    packetUrl: "https://telluride-co.civicweb.net/document/450218/"
  },
  {
    date: "December 15, 2026",
    title: "Special Joint Town Council",
    agendaUrl: "https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8366",
    hasAgenda: true,
    location: "Ah Haa School For the Arts - Launch Pad",
    time: "5:00 PM",
    civicwebId: 8366,
    packetUrl: "https://telluride-co.civicweb.net/document/450231/"
  },
  {
    date: "December 15, 2026",
    title: "Special Joint Historic & Architectural Review Commission",
    agendaUrl: "https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8367",
    hasAgenda: true,
    location: "Ah Haa School For the Arts - Launch Pad",
    time: "5:00 PM",
    civicwebId: 8367,
    packetUrl: "https://telluride-co.civicweb.net/document/450235/"
  },
  {
    date: "December 15, 2026",
    title: "Special Joint Planning & Zoning Commission",
    agendaUrl: "https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8368",
    hasAgenda: true,
    location: "Ah Haa School For the Arts - Launch Pad",
    time: "5:00 PM",
    civicwebId: 8368,
    packetUrl: "https://telluride-co.civicweb.net/document/450239/"
  },
  {
    date: "December 16, 2026",
    title: "Parks & Recreation Commission",
    agendaUrl: "https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8085",
    hasAgenda: true,
    location: "Hybrid/Rebekah Hall, 113 W Columbia Ave",
    time: "12:00 PM",
    civicwebId: 8085,
    packetUrl: "https://telluride-co.civicweb.net/document/450756/"
  },
  {
    date: "December 17, 2026",
    title: "Planning & Zoning Commission",
    agendaUrl: "https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8110",
    hasAgenda: true,
    location: "Hybrid/Rebekah Hall, 113 W Columbia Ave",
    time: "5:30 PM",
    civicwebId: 8110,
    packetUrl: "https://telluride-co.civicweb.net/document/450243/"
  },
  {
    date: "January 6, 2027",
    title: "Telluride Housing Authority Subcommittee",
    agendaUrl: "https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8434",
    hasAgenda: false,
    location: "Hybrid/Rebekah Hall, 113 W Columbia Ave",
    time: "9:00 AM",
    civicwebId: 8434
  },
  {
    date: "January 12, 2027",
    title: "Town Council",
    agendaUrl: "https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8330",
    hasAgenda: false,
    location: "Hybrid/Rebekah Hall, 113 W Columbia Ave",
    time: "10:00 AM",
    civicwebId: 8330
  },
  {
    date: "January 28, 2027",
    title: "Planning & Zoning Commission",
    agendaUrl: "https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8371",
    hasAgenda: false,
    location: "Hybrid/Rebekah Hall, 113 W Columbia Ave",
    time: "5:30 PM",
    civicwebId: 8371
  },
  {
    date: "February 2, 2027",
    title: "Town Council",
    agendaUrl: "https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8331",
    hasAgenda: false,
    location: "Hybrid/Rebekah Hall, 113 W Columbia Ave",
    time: "10:00 AM",
    civicwebId: 8331
  },
  {
    date: "February 8, 2027",
    title: "Intergovernmental Meeting",
    agendaUrl: "https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8340",
    hasAgenda: false,
    location: "TBD",
    time: "1:30 PM",
    civicwebId: 8340
  },
  {
    date: "February 23, 2027",
    title: "Town Council",
    agendaUrl: "https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8332",
    hasAgenda: false,
    location: "Hybrid/Rebekah Hall, 113 W Columbia Ave",
    time: "10:00 AM",
    civicwebId: 8332
  },
  {
    date: "February 25, 2027",
    title: "Planning & Zoning Commission",
    agendaUrl: "https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8373",
    hasAgenda: false,
    location: "Hybrid/Rebekah Hall, 113 W Columbia Ave",
    time: "5:30 PM",
    civicwebId: 8373
  },
  {
    date: "March 11, 2027",
    title: "Town Council Retreat",
    agendaUrl: "https://telluride-co.civicweb.net/Portal/MeetingInformation.aspx?Id=8339",
    hasAgenda: false,
    location: "TBD",
    time: "9:00 AM",
    civicwebId: 8339
  }
];

function getTellurideMeetings() {
  // HARC (hand-curated recurring schedule + bot-patched agenda links).
  const harc = TELLURIDE_CACHED_DATA.map(m => {
    const eventDate = localDate(m.date);
    // Explicit agendaUrl overrides everything (legacy/direct PDF links)
    // civicWebId uses the Town's CivicWeb portal (same system as County)
    // getTownAgendaLink also checks TOWN_CIVICWEB_IDS by title+date
    const civicWebLink = m.civicWebId
      ? TOWN_CIVICWEB_BASE + m.civicWebId
      : getTownAgendaLink(m.title, eventDate);
    const agendaLink = m.agendaUrl || civicWebLink;
    // A CivicWeb meeting PAGE existing does not mean the agenda is POSTED —
    // only an explicit hand/bot-set agendaUrl counts (2026-07-23 fix; the
    // bot-scraped MEETING_AGENDA_META rescues posted agendas downstream in
    // build-week-meetings, so real agendas still go green).
    const hasAgenda = !!m.agendaUrl;
    const link = agendaLink || TELLURIDE_HARC_URL;

    let description = '';
    if (m.note) {
      description = m.note;
    }

    return {
      title: m.special ? m.title + ' -- Special Meeting' : m.title,
      link,
      description,
      eventDate,
      eventDates: '',
      // Real CivicWeb time only. The old '5:00 PM' default showed the wrong
      // hour for specials (Sep 30 2026 HARC was 5:30 PM) — blank beats wrong.
      eventTimes: m.time || '',
      location: m.location || 'Rebekah Hall, 201 N. Pine Street, Telluride',
      source: 'telluride',
      sourceLabel: 'Town of Telluride',
      category: 'HARC Meeting',
      canceled: false,
      hasAgenda,
      agendaLink,
      packetUrl: m.packetUrl || null
    };
  });

  // Other Telluride bodies the bot surfaces from CivicWeb. Rendered generically
  // (no HARC-specific time/location defaults); summary + board-token matching is
  // handled by getMeetingSummary via meetingBoardToken.
  const list = (typeof TELLURIDE_BOARD_MEETINGS !== 'undefined' && Array.isArray(TELLURIDE_BOARD_MEETINGS)) ? TELLURIDE_BOARD_MEETINGS : [];
  const board = list.map(m => {
    const agendaLink = m.agendaUrl || '';
    return {
      packetUrl: m.packetUrl || null,
      title: m.title,
      link: agendaLink || (typeof TOWN_CIVICWEB_FALLBACK !== 'undefined' ? TOWN_CIVICWEB_FALLBACK : agendaLink),
      description: '',
      eventDate: localDate(m.date),
      eventDates: '',
      eventTimes: m.time || '',
      location: m.location || '',
      source: 'telluride',
      sourceLabel: 'Town of Telluride',
      category: m.title,
      canceled: false,
      hasAgenda: !!m.hasAgenda && !!agendaLink,
      agendaLink: agendaLink || null
    };
  });

  return harc.concat(board);
}

// Canonical "board token" for a meeting title, so the website's short card
// titles ("HARC Meeting", "Town Council Meeting") reconcile with the bot's
// CivicWeb-sourced summary keys ("Historic & Architectural Review Commission -
// Jun 17 2026", etc.). Returns '' when no known board matches.
function meetingBoardToken(title) {
  const s = String(title || '').toLowerCase();
  const hasPZ = /planning\s*(?:&|and)\s*zoning|planning commission|\bp&z\b/.test(s);
  const hasHARC = /\bharc\b|historic\s*(?:&|and)\s*architectural/.test(s);
  if (hasPZ && hasHARC) return 'joint';        // joint P&Z + HARC subcommittee
  if (hasHARC) return 'harc';
  if (/town council/.test(s)) return 'council';
  if (hasPZ) return 'pz';
  if (/housing authority/.test(s)) return 'housing';
  if (/ethics/.test(s)) return 'ethics';
  if (/parks?\s*(?:&|and)?\s*rec/.test(s)) return 'parks';
  if (/open space/.test(s)) return 'openspace';
  if (/gondola/.test(s)) return 'gondola';
  return '';
}

function getMeetingSummary(item) {
  if (!item.eventDate) return '';
  // AI_SUMMARIES is defined inline ONLY in gov-hub.html; referencing it bare on
  // any other surface (digest, content-review, source-health) threw a
  // ReferenceError here, silently swallowed by callers' try/catch — so this
  // resolver never ran there. Alias through a typeof guard: never throws;
  // degrades to {} off-page, uses the real store on gov-hub.
  const _AI = (typeof AI_SUMMARIES !== 'undefined' && AI_SUMMARIES) ? AI_SUMMARIES : {};
  const dateKey = localDateKey(item.eventDate);
  const cleanTitle = item.title.replace(/ -- CANCELED$/, '');
  const exactKey = item.source + '|' + dateKey + '|' + cleanTitle;

  // 1. Check AI summaries (from Firestore via Cloud Function)
  if (_AI[exactKey] && _AI[exactKey].shortSummary) {
    const s = _AI[exactKey].shortSummary;
    if (isBadSummary(s)) return '';
    return s;
  }

  // 2. Check manual/fallback summaries
  if (MANUAL_SUMMARIES[exactKey]) return MANUAL_SUMMARIES[exactKey];

  // 2.5 Board-token match. The website card title (e.g. "HARC Meeting") often
  // differs from the bot's CivicWeb-sourced summary key (e.g. "Historic &
  // Architectural Review Commission - Jun 17 2026"). Map both to a canonical
  // board token and match on it — this resolves multi-meeting days where the
  // single-meeting partial match (step 3) gives up. Prefer the full commission
  // agenda over a "Chair" variant, then the longest substantive summary; a
  // 40-char floor + isBadSummary() keep stubs from surfacing.
  const itemTok = meetingBoardToken(cleanTitle);
  if (itemTok) {
    const prefix = item.source + '|' + dateKey + '|';
    const pickBest = (store, getText) => {
      const hits = Object.keys(store)
        .filter(k => k.indexOf(prefix) === 0 && meetingBoardToken(k.slice(prefix.length)) === itemTok)
        .sort((a, b) => (/chair/i.test(a) - /chair/i.test(b)) || (getText(b).length - getText(a).length));
      for (const k of hits) { const s = getText(k); if (s && s.length >= 40 && !isBadSummary(s)) return s; }
      return '';
    };
    const mm = pickBest(MANUAL_SUMMARIES, k => MANUAL_SUMMARIES[k] || '');
    if (mm) return mm;
    const am = pickBest(_AI, k => (_AI[k] && _AI[k].shortSummary) || '');
    if (am) return am;
  }

  // 3. Partial match in manual summaries (source + date, single meeting)
  for (const key of Object.keys(MANUAL_SUMMARIES)) {
    if (key.startsWith(item.source + '|' + dateKey + '|')) {
      const matchCount = Object.keys(MANUAL_SUMMARIES).filter(k => k.startsWith(item.source + '|' + dateKey + '|')).length;
      if (matchCount === 1) return MANUAL_SUMMARIES[key];
    }
  }

  // 4. Partial match in AI summaries
  const aiKeys = Object.keys(_AI).filter(k => k.startsWith(item.source + '|' + dateKey + '|'));
  if (aiKeys.length === 1 && _AI[aiKeys[0]].shortSummary) {
    const s = _AI[aiKeys[0]].shortSummary;
    if (isBadSummary(s)) return '';
    return s;
  }

  return '';
}

function getMeetingZoomLink(item) {
  if (!item.eventDate) return '';
  // School district always uses the same link
  if (item.source === 'school') return SCHOOL_ZOOM_LINK;
  const dateKey = localDateKey(item.eventDate);
  const exactKey = item.source + '|' + dateKey + '|' + item.title.replace(/ -- CANCELED$/, '').replace(/ -- Special Meeting$/, '');
  if (MEETING_ZOOM_LINKS[exactKey]) return MEETING_ZOOM_LINKS[exactKey];
  // Try partial match
  for (const key of Object.keys(MEETING_ZOOM_LINKS)) {
    if (key.startsWith(item.source + '|' + dateKey + '|')) {
      const matchCount = Object.keys(MEETING_ZOOM_LINKS).filter(k => k.startsWith(item.source + '|' + dateKey + '|')).length;
      if (matchCount === 1) return MEETING_ZOOM_LINKS[key];
    }
  }
  return '';
}

function getMeetingPasscode(item) {
  if (!item || !item.eventDate) return null;

  // School district -- extract passcode from URL parameter
  if (item.source === 'school') {
    const url = SCHOOL_ZOOM_LINK;
    const pwdMatch = url.match(/[?&]pwd=([^&]+)/);
    return pwdMatch ? { id: '865 8512 4120', passcode: pwdMatch[1], phone: '' } : null;
  }

  const dateKey = localDateKey(item.eventDate);
  const cleanTitle = item.title.replace(/ -- CANCELED$/, '').replace(/ -- Special Meeting$/, '');
  const exactKey = item.source + '|' + dateKey + '|' + cleanTitle;

  // Try exact match
  if (MEETING_PASSCODES[exactKey]) return MEETING_PASSCODES[exactKey];

  // Try partial match on source + date (if only one meeting that date)
  const datePrefix = item.source + '|' + dateKey + '|';
  const dateMatches = Object.keys(MEETING_PASSCODES).filter(k => k.startsWith(datePrefix));
  if (dateMatches.length === 1) return MEETING_PASSCODES[dateMatches[0]];

  return null;
}

// Steering committee roster for steering.html — names only (see the privacy
// note in scripts/steering-refresh.js: member emails are never committed).
// Synced weekly from the steering@livabletelluride.org Google Group by
// steering-refresh.js; empty until that workflow's Google Workspace
// credentials are configured (see docs/operations.md).
const STEERING_MEMBERS = [];

const STEERING_LAST_SYNCED = '';
