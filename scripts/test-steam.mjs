// Checks for the Steam review lookup of scripts/steam.mjs (no network): npm run steam:test
// The answers below have the shape of IStoreBrowseService/GetItems (checked live on 16 Dec 2026).

import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewsOf, reviewsUrl } from './steam.mjs';

test('a known game gives count, % positive and the label', () => {
  const item = { appid: 413150, id: 413150, success: 1, name: 'Stardew Valley', reviews: { summary_filtered: { review_count: 911033, percent_positive: 98, review_score: 9, review_score_label: 'Overwhelmingly Positive' } } };
  assert.deepEqual(reviewsOf(item), { pos: 892812, total: 911033, pct: 98, desc: 'Overwhelmingly Positive' });
});

test('a game with few reviews keeps Steam\'s own % (not one recounted from rounded numbers)', () => {
  const item = { id: 1051630, success: 1, reviews: { summary_filtered: { review_count: 8, percent_positive: 12, review_score: 0, review_score_label: '8 user reviews' } } };
  const r = reviewsOf(item);
  assert.equal(r.total, 8);
  assert.equal(r.pct, 12);
});

test('a game without reviews counts as 0 reviews (the deal rules then skip it)', () => {
  assert.deepEqual(reviewsOf({ id: 5, success: 1, name: 'New game' }), { pos: 0, total: 0, pct: 0, desc: null });
});

test('an app Steam does not know gives null', () => {
  assert.equal(reviewsOf({ appid: 0, id: 999999999, success: 15, name: '' }), null);
  assert.equal(reviewsOf(undefined), null);
});

test('the request asks for reviews of the given apps, US store, English', () => {
  const url = new URL(reviewsUrl([413150, '70']));
  assert.equal(url.origin + url.pathname, 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/');
  const input = JSON.parse(url.searchParams.get('input_json'));
  assert.deepEqual(input.ids, [{ appid: 413150 }, { appid: 70 }]);
  assert.equal(input.context.country_code, 'US');
  assert.equal(input.data_request.include_reviews, true);
});
