# Review follow-up: 2026-12-06 (Week Ahead, Dec 7 – 13)

The Week Ahead is John's held copy (`digest/freeze.json` has `editor: true`) and
the approved draft is sha256-locked (`digest/weekly.lock.json`). I did not touch
`digest/week.html` and did not re-render. Every real problem below is fixed at
the source so next week's draft is right; what's left is whether to edit THIS
week's copy. **One decision: apply these edits on the Review Desk and
re-approve, or send as is.** If you re-approve, the first two are the ones worth
making.

1. **Mon Dec 7 — Bike & Brewery Tour** (East End and West End regional copies).
   A summer-only event in December. Mountain Village's page says "Every Monday,
   5:30 p.m. departure, summer season" and its December calendar shows no dates;
   our sync projected "every Monday" into winter. You pulled the same card from
   the Nov 7 draft. Recommend deleting the card in both regional copies.

2. **Tue Dec 8 — San Miguel County Historical Commission card.** The line
   "Reviews exterior changes and new construction in the historic district." is
   HARC's description (Telluride's body). The county commission advises the
   BOCC on County Historic Register landmark designations and has nothing to do
   with the historic district. It is also the only meeting with no agenda that
   lacks the "agenda hasn't been posted yet" note, which is why the reviewer saw
   it contradicting the intro. Recommended edit: replace the line with
   "The county's historic-preservation board advises the commissioners on
   landmark designations for the County Historic Register. The agenda hasn't
   been posted yet — details will follow closer to the meeting."

3. **Mon Dec 7 — Colorado Gives Day 2026** (main list and Ridgway/Ouray copy).
   The Sherbino's event is Dec 8; a timezone bug put the card under Monday. The
   card text itself is accurate ("Early giving is open now, and Colorado Gives
   Day is December 8"), so a Monday reminder is defensible. Your call: leave it,
   or move it to Tue Dec 8 (Chanukah in Mountain Village would then be the
   Tuesday card in the main list; one of them has to go).

Already handled, no action needed:

- Reviewer items 1 and 9 (intro omits a second Ouray work-session item / the
  Ouray County appeal hearing): the intro summarizes; the body cards have both.
  Not errors.
- Item 4 (WinterSing only under Sun Dec 13): the Sunday card names both
  performances (Fri Dec 11 7 PM and Sun Dec 13 4 PM). The Friday slot went to
  Mountain Lodge's generic "most Thursdays, Fridays and Saturdays all winter"
  listing (item 6) because it tied WinterSing on score. Standing series now
  score 20 points lower in `weekly-email.js`, so a dated event wins the day.
  The Friday card is accurate as written.
- Item 5 (intro mentions the EPA methane item, card doesn't): the card is the
  summary trimmed to ~520 characters at a sentence break. Not an error.
- Items 7 and 8 ("The town council", "governing council"): the Town of Ridgway
  tag sits above the line, and the Mountain Village sentence names the town.
  Not errors.

Source fixes committed today (all tests pass, 455/455):

- `scripts/weekly-email.js` — zone-less timestamps ("2026-12-08 00:00:00") are
  Mountain wall-clock, not UTC (Colorado Gives Day); county Historical
  Commission gets its own body description; "no agenda has been posted yet"
  reads as agenda-pending; standing-series listings score lower; "summer
  season" copy is skipped in Nov–Mar.
- `scripts/audit-meeting-summaries.js`, `scripts/lib/clean-text.js` — the same
  agenda-pending wording, so the audit, Gov-Hub and the digest agree.
- `scripts/content-refresh.js` — a Mountain Village weekly series whose "When"
  says "summer" is no longer projected into Nov–Apr. The Dec 7 Bike & Brewery
  rows drop out of `MOUNTAIN_VILLAGE_EVENTS` on the next content refresh.
- New test `scripts/test/weekly-email-event-dates.test.js`; the Historical
  Commission stub added to `agenda-pending-wording.test.js`.
