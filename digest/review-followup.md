# Review follow-up: 2026-11-29 (Week Ahead, Nov 30 – Dec 6)

The Week Ahead is John's approved draft, locked Saturday (`digest/weekly.lock.json`).
Any change to it breaks the approval hash and the Monday 7 AM send is skipped until
you re-approve, so I left the file alone and fixed the causes in code/data instead.
Everything below is one decision: **re-approve with these edits on the Review Desk,
or send as is.** If you re-approve, the first three are the ones worth making.

1. **Intro — "the proposed resale sits at 57%…"** (Housing Authority Subcommittee).
   The agenda item is a request for an exception to the capital-improvement limit:
   a $160,000 roof replacement that equals 57% of the purchase price. Nothing is
   being resold. The body card is right; the intro recasts it.
   Recommended edit: replace
   "a high-stakes deed-restriction dispute over a Colorado Avenue unit at Gold Run — the proposed resale sits at 57% of the original $279,200 purchase price, nearly double the hard 30% absolute appreciation cap written into the older restriction,"
   with
   "a request for an exception to the capital-improvement limits under a deed restriction at Gold Run — the proposed $160,000 roof replacement equals 57% of the original $279,200 purchase price, well beyond the 30% absolute cap written into the older restriction,".

2. **Intro — "two related appeals"** (Friday's Special Town Council). The packet
   lists one appeal (Pascal Villiger, 208 S Fir Street) argued on two grounds. The
   bot's own summary ended "Council will hear both appeals", which the intro picked
   up; I corrected that summary at the source. Recommended edit: replace
   "to hear two related appeals over a building" with
   "to hear a single appeal over a building".

3. **Sunday Dec 6 — Ridgway Film Club card.** The event is gone from the
   Ouray/Ridgway calendar and its link returns 404. Recommend deleting the card
   (it appears in the main What to Attend list and again in the Ridgway/Ouray
   regional copy).

4. **Thursday's BOCC card — "two distinct parts. First, …"** The card shows only the
   first part because the digest cuts the summary at ~520 characters. Cosmetic.
   If editing anyway: replace "A special BOCC session with two distinct parts. First, budget adjustments for 2027:"
   with "A special BOCC session covering budget adjustments for 2027:".

5. **Thursday's Alibi "Private Event" — "…can reach out to:"** The source text ends
   "reach out directly to the venue for more information"; the dangling colon came
   in with the hand edits. If editing anyway: replace "can reach out to:" with
   "can reach out to the venue directly."

Already handled, no action needed:

- P&Z Dec 3 card says no agenda yet but shows "View agenda →". Real, and a code
  bug: the stub wording "hasn't posted an agenda yet" slipped past the
  agenda-pending test. Fixed at the source (digest, audit script, Gov-Hub
  placeholder detector, new test). The link in this email just opens the empty
  CivicWeb meeting page, so I left it.
- "Zach Cartya" is spelled that way in the Retreat agenda. Not an error.
- "Also at 10:00 AM" for the BOCC after the 9:00 AM retreat reads as "also on
  Thursday"; the BOCC does start at 10:00. Not an error.

No re-render was run: the only digest is your locked draft, which the render job
preserves, so a re-render would have changed nothing.
