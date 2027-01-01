'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseStartTime, parseEventPage, locationOf } = require('../lib/telluride-com.js');

test('parseStartTime reads the start of a time or range', () => {
  assert.equal(parseStartTime('3 - 6pm'), '3:00 PM');
  assert.equal(parseStartTime('6:30 - 8:30pm'), '6:30 PM');
  assert.equal(parseStartTime('8pm'), '8:00 PM');
  assert.equal(parseStartTime('6pm'), '6:00 PM');
  assert.equal(parseStartTime('10am - 2pm'), '10:00 AM');
  assert.equal(parseStartTime('10 - 2pm'), '10:00 AM');
  assert.equal(parseStartTime('11 - 11:45am'), '11:00 AM');
  assert.equal(parseStartTime('7:30 p.m.'), '7:30 PM');
  assert.equal(parseStartTime('Noon - 4pm'), '12:00 PM');
  assert.equal(parseStartTime('Varies'), '');
  assert.equal(parseStartTime('7'), '');          // no am/pm anywhere: not guessed
  assert.equal(parseStartTime(''), '');
});

test('parseEventPage reads time, area and venue from the info box', () => {
  const html = '<div class=info-box__section><h3 class=info-box__subtitle>Dates</h3><ul><li>January 5, 2027</ul></div>' +
    '<div class=info-box__section><h3 class=info-box__subtitle>Time</h3><p>3 - 6pm</div>' +
    '<div class=info-box__section><h3 class=info-box__subtitle>Area</h3><p>Mountain Village</div>' +
    '<div class=info-box__section><h3 class=info-box__subtitle>Venue</h3><ul class=u-flush-bullets><li><a href=/business/heritage-plaza/>Heritage Plaza</a></ul><p><a class="get-directions" href="x">Get directions</a></div>';
  const info = parseEventPage(html);
  assert.deepEqual(info, { time: '3:00 PM', area: 'Mountain Village', venue: 'Heritage Plaza' });
  assert.equal(locationOf(info), 'Heritage Plaza, Mountain Village');
});

test('a page with no Time section gives no time', () => {
  const info = parseEventPage('<h3 class=info-box__subtitle>Area</h3><p>Telluride</div>');
  assert.equal(info.time, '');
  assert.equal(locationOf(info), 'Telluride, CO');
  assert.equal(locationOf({ time: '', area: '', venue: '' }), '');
});
