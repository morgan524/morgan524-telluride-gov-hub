# Email the Town Council (ask-council.html)

A reader fills in name, email, where they live and a message, and presses Send.
The site Worker (`livabletelluride-rss-proxy`) emails them a link; the message
goes to the Town only after they open it and press "Send my email".

- `POST /council-email` saves the message as `pending` in Firestore
  `council_emails/{id}` and emails the link. `GET /council-email-confirm` shows
  it and sends nothing (mail scanners open links). `POST` sends it, once.
- **Live since 2026-12-29** (`CC_LIVE = true`).
- **Test mode:** while `CC_LIVE` is `false` in the Worker, the final email goes
  only to info@livabletelluride.org (`CC_TEST_TO`). A message written in test
  mode can never be sent after launch.
- One Customer.io transactional email goes to all recipients, from
  news@news.livabletelluride.org as "Name via Livable Telluride", with the
  writer as reply-to and bcc. New addresses are created unsubscribed.
- Recipients are listed twice: `CC_TO` (Worker) and `TO` (ask-council.html).
  Change both when the Council or Town Manager changes. Source:
  telluride.gov/89/Mayor-Town-Council and the staff directory (2026-12-29).
- `lives` uses `PC_LIVES`, the same list as plan comments.
- Daily caps (KV): 4 per address, 20 per connection, 500 in all.
- If a send ends in doubt (dropped connection), the record stays `sending` and
  is not sent again. Check Customer.io before setting it back to `pending`.
- Both emails use Customer.io transactional template 2, "Site email - no
  unsubscribe link" (layout "Digest - no footer"). The default layout adds an
  Unsubscribe link. The Town's copy is filed under the neutral record
  `council-email-sender`, so a click there can never unsubscribe the writer.
