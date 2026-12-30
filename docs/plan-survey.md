# Plan survey (Carhenge and Shandoka Lot L)

`plan/survey.html` is the public survey; `plan/survey-results.html` is the private
results page (info@ sign-in). `survey.html?review` shows every screen on one page,
requires nothing and sends nothing.

- Answers go to the site Worker (`/plan-survey`) and are stored in Firestore
  `plan_survey/{id}`, which browsers cannot read or write.
- Anonymous answers are stored with no name, email or IP address. Named answers are
  `pending` until the person presses the button from the emailed link, then
  `verified`. A newer verified response from the same address marks the older one
  `replaced`. Verified and anonymous are always reported separately.
- The question names are listed in both `plan/survey.html` and the Worker's `PS_*`
  lists. The Worker drops any answer it does not know, so **add a new question in
  both places** (and in `Q`, `P` or `T` on the results page).
- Pushing `worker.js` to main deploys the Worker automatically.
- Spanish: the button at the top (or `survey.html?lang=es`) swaps the text using
  `plan/survey-es.js`, keyed by the exact English text. **Any English wording change
  needs the same change to its key there** (then bump `survey-es.js?v=`), or that line
  shows in English. Saved answers stay in English; `lang` records the language used,
  and the confirmation email and page follow it (`PS_MSG` in the Worker).
- **Design change on Dec. 30, 2026:** Livable Telluride's Carhenge card went from 147
  homes / 253 spaces to 134 homes / 244 spaces, with a new picture. Answers sent before
  then rated the earlier design; split by submission date when reporting `car_fit_lt`
  and anything else that depends on it.
