'use strict';
/**
 * Decides whether a sent Customer.io newsletter is already on the blog.
 *
 * A send counts as posted when its title is already listed, or when someone
 * archived it by hand in digest/one-off/ under a near date (those files were
 * sometimes dated the day before the send, and may carry a different title).
 *
 * A near-dated file belongs to ONE newsletter. Files another send already
 * accounts for are ignored; before 2026-12-30 they were not, so "Date change:
 * Med Center board meets this Friday" (Dec 16) was taken for the Dec 15
 * newsletter and never posted.
 */
const DATE_RE = /(\d{4}-\d{2}-\d{2})\.html$/;
const base = (f) => String(f || '').split('/').pop();

// Files already accounted for by a recorded newsletter.
function claimedFiles(manifest) {
  const out = new Set();
  for (const e of Object.values(manifest || {})) {
    if (e && e.file) out.add(base(e.file));
    if (e && e.matched) out.add(base(e.matched));
  }
  return out;
}

/**
 * @param nearDates  acceptable YYYY-MM-DD dates, in order of preference
 * @returns null when it still needs posting, else { matched: filename | null }
 */
function findExisting({ titleListed, nearDates, files, manifest }) {
  const claimed = claimedFiles(manifest);
  for (const d of nearDates) {
    const hit = files.find((f) => (f.match(DATE_RE) || [])[1] === d && !claimed.has(base(f)));
    if (hit) return { matched: hit };
  }
  return titleListed ? { matched: null } : null;
}

module.exports = { claimedFiles, findExisting };
