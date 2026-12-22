# Plan page comments (Community Discussion)

Shared comments for `/plan/` (`plan/discussion.html`, plus the preview block on
the two comparison pages). Built 2026-12-21.

**Rule (Morgan, 2026-12-21):** no accounts. A visitor gives an email address
and a name to show. The name is required and is not verified, but the page must not
tell people a made-up name is fine (Morgan, 2026-12-22). The visitor gives the address, and **every** comment or reply is confirmed from an email that
quotes it back. There is no "this address already verified" shortcut, because
an address typed into a form proves nothing. A comment that is mean, or aimed
at a person rather than at a plan or decision, is never posted as written: the
email offers a reworded version, and the writer posts that version or nothing.

## Flow

1. `plan/app.js` (comment dialog) and `plan/discussion.js` (reply form) POST to
   the site Worker `livabletelluride-rss-proxy` at `/plan-comment`.
2. The Worker checks the tone with Claude (`pcReview`), stores the comment in
   Firestore `plan_comments/{id}` as `status: "pending"`, and sends the email
   through Customer.io's transactional API.
3. The emailed link opens `GET /plan-comment-confirm`, a small page that shows
   the text and a button. **Nothing is published on GET**: mail scanners follow
   links in incoming mail, so publishing takes the button's POST.
4. `GET /plan-comments` returns published comments (never the email address).
   `POST /plan-comment-agree` bumps the shared Agree count; no email needed.

## Things to know

- Firestore is written only by the Worker's service account. The rules'
  catch-all denies browsers, so no rules change was needed.
- A flagged comment can only be published as the suggested version; the
  original is kept on the record in `original` for the administrator.
- If the tone check cannot run, the comment is refused with a "try again"
  message. It is never posted unchecked.
- A transactional send creates a Customer.io person for a new address.
  Commenting is not a newsletter sign-up, so `pcSendEmail` creates a NEW
  address as `unsubscribed: true` first and leaves existing people untouched.
- Daily caps (KV `AI_USAGE`, keys `pc:<day>:…`): 12 comments per address, 30
  per IP, 200 Agree clicks per IP.
- Links are HMAC-signed with the same seed as Hub-Bub moderation
  (`MODERATION_SECRET`) and work for seven days.
- **Moderator delete:** the "Moderator" link in the Community Discussion footer
  signs in as info@livabletelluride.org (Firebase email and password, kept for
  the tab only). A trash icon then shows on every comment and reply.
  `POST /plan-comment-delete` re-checks the sign-in and sets `status: "removed"`.
- To remove (or restore) a comment by hand: set its `status` to anything but `published`
  in the Firebase console (or delete the document).
- The Worker needs `FIREBASE_SERVICE_ACCOUNT`, `ANTHROPIC_API_KEY`,
  `CUSTOMERIO_APP_API_KEY`, and the Customer.io track credentials.

## Where the commenter lives (required, 2026-12-22)

Every comment and reply must carry `lives`, one of: Telluride, Mountain
Village, Lawson Hill, Deep Creek and Down Valley, San Miguel County, Other.
The list is duplicated in `PC_LIVES` (Worker) and `LIVES`
(`plan/discussion.js`); change both together. The Worker rejects a submission
without a valid value. It is stored on the `plan_comments` record, returned by
`/plan-comments`, and shown beside the name ("Lives in Telluride"; "Other"
shows as "Lives elsewhere"). Comments posted before this date have none and
show nothing.
