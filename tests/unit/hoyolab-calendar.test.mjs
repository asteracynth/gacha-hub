import test from 'node:test';
import assert from 'node:assert/strict';
import { isCalendarPost } from '../../crawler/sources/hoyolab.mjs';

test('isCalendarPost accepts genuine event calendar posts', () => {
  const valid = [
    'Version 7.3 Event Calendar',
    '✨ The Petit Planet Season of Snowfall event calendar is here!',
    'Honkai: Star Rail Version 4.7 Event Calendar - Phase I',
    'Zenless Zone Zero Version 3.4 Event Calendar Vol. 2'
  ];
  for (const title of valid) {
    assert.equal(isCalendarPost(title), true, `expected true for: ${title}`);
  }
});

test('isCalendarPost rejects wallpaper, download, giveaway and non-schedule posts', () => {
  const invalid = [
    'The Version 7.3 Event Calendar exclusive wallpaper is now available!',
    'Version 7.3 Event Calendar Mobile & PC Wallpapers',
    'Event Calendar Phone Background Pack',
    'Event Calendar Sticker Set & Avatar Frame',
    'Event Calendar Downloadable Icons',
    'Event Calendar Fan Art Contest & Giveaway',
    'Event Calendar Official Merch Collection',
    'Bộ hình nền Event Calendar Phiên Bản 7.3',
    'Quà tải về Event Calendar cho điện thoại',
    'Version 7.3 Update Details',
    '',
    null
  ];
  for (const title of invalid) {
    assert.equal(isCalendarPost(title), false, `expected false for: ${title}`);
  }
});
