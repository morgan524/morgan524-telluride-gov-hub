'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { claimedFiles, findExisting } = require('../lib/newsletter-match');

const med = 'keep-commonspirit-out-of-our-med-center-2026-12-15.html';
const manifest = { 18: { date: '2026-12-15', file: 'digest/one-off/' + med } };
const near = (d, before, after) => [d, before, after];

test('a newsletter sent the day after another still gets posted', () => {
  assert.equal(findExisting({ titleListed: false, nearDates: near('2026-12-16', '2026-12-15', '2026-12-17'), files: [med], manifest }), null);
});
test('a second newsletter on the same day still gets posted', () => {
  assert.equal(findExisting({ titleListed: false, nearDates: near('2026-12-15', '2026-12-14', '2026-12-16'), files: [med], manifest }), null);
});
test('a hand-archived copy dated the day before is recognized, once', () => {
  const files = ['carhenge-rules-2026-09-27.html'];
  const nearDates = near('2026-09-28', '2026-09-27', '2026-09-29');
  const hit = findExisting({ titleListed: false, nearDates, files, manifest: {} });
  assert.deepEqual(hit, { matched: files[0] });
  const after = { 9: { file: null, matched: 'digest/one-off/' + files[0] } };
  assert.equal(findExisting({ titleListed: false, nearDates, files, manifest: after }), null);
});
test('a title already on the blog is never posted twice', () => {
  assert.deepEqual(findExisting({ titleListed: true, nearDates: ['2026-12-15'], files: [med], manifest }), { matched: null });
});
test('claimedFiles covers written and matched files', () => {
  assert.deepEqual([...claimedFiles({ 1: { file: 'a/x.html' }, 2: { file: null, matched: 'a/y.html' }, 3: { file: null } })], ['x.html', 'y.html']);
});
