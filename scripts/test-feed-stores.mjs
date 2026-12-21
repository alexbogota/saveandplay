// Checks for the stores with a ready list ("feedStores" in data/deals-rules.json, updateFeedStore in scripts/lib/kinguin.mjs). No internet.
//   npm run stores:test
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { updateFeedStore, updateKinguin } from './lib/kinguin.mjs';
import { buildPost, channelWithDefaults } from './lib/posts.mjs';

process.env.UPDATE_DEALS_AS_MODULE = '1';
process.env.DAILY_BRIEF_AS_MODULE = '1';
const { isPostDay } = await import('./daily-brief.mjs');
const { isExcluded, problem, feedStoresOf } = await import('./update-deals.mjs');
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const rules = JSON.parse(readFileSync(here('../data/deals-rules.json'), 'utf8'));
const k = rules.feedStores.gamesporium;
const { accounts } = JSON.parse(readFileSync(here('../data/accounts.json'), 'utf8'));
const NOW = Date.now();
const hours = (h) => new Date(NOW - h * 3600e3).toISOString();
const link = (n, target = `https://gamesporium.com/products/game-${n}?variant=${n}`) => `https://flcoz.com/g/abc123/?f_id=26884&ulp=${encodeURIComponent(target)}`;
const item = (n, over = {}) => ({
  steamId: 1000 + n, title: `Game ${n}™`, productName: `Game ${n}`, productId: String(9000 + n), price: 8, steamPrice: 10, steamWas: 20, savingsPct: 20,
  reviews: { total: 1000 * n, positivePct: 90 }, url: link(n), image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${1000 + n}/header.jpg`, checkedAt: hours(1), ...over,
});
const fileOf = (deals) => ({ generatedAt: hours(1), deals });
const run = (deals, file) => updateFeedStore({ deals, rules, now: NOW, file, isExcluded, k });
const gog = { store: 'GOG', title: 'Game 1', steamId: 1001, price: 6, was: 20, discountPct: 70, url: 'https://www.gog.com/en/game/game_1', checkedAt: hours(1) };

test('an entry is honest: compared with the current Steam price, no marketplace mark, no made-up region, our subid in the link', () => {
  const [d] = run([], fileOf([item(1)])).deals;
  assert.equal(problem(d), '');
  assert.deepEqual([d.store, d.title, d.price, d.was, d.discountPct, d.compareTo], ['Gamesporium', 'Game 1', 8, 10, 20, 'Steam']);
  assert.ok(!('marketplace' in d) && !('region' in d));
  assert.equal(d.productId, '9001');
  assert.ok(d.affiliateUrl.startsWith('https://flcoz.com/g/abc123/?subid=site&f_id=26884&ulp='));
  assert.ok(d.url.startsWith('https://gamesporium.com/products/'));
});

test('links: only the Admitad address of the rules, only to the store itself', () => {
  for (const url of [link(1).replace('flcoz.com', 'evil.example'), link(1, 'https://evil.example/x'), link(1, 'https://gamesporium.com.evil.example/x'), link(1, 'https://evilgamesporium.com/x')]) {
    assert.equal(run([], fileOf([item(1, { url })])).out.skipped.badLink, 1, url);
  }
});

test('a game that costs about the same as on Steam is not shown', () => {
  assert.equal(run([], fileOf([item(1, { price: 9.5, savingsPct: 5 })])).out.skipped.savings, 1);
});

test('limits and refresh: 5 new a day, a game that left the list is removed, other stores are untouched', () => {
  const items = Array.from({ length: 20 }, (_, i) => item(i + 1));
  let deals = [gog];
  const seen = [];
  for (let i = 0; i < 4; i++) { deals = run(deals, fileOf(items)).deals; seen.push(deals.length - 1); }
  assert.deepEqual(seen, [5, 10, 15, 15]);
  const next = run(deals, fileOf([item(20, { price: 7, savingsPct: 30 })]));
  assert.deepEqual(next.deals.map((d) => `${d.store} ${d.price}`), ['GOG 6', 'Gamesporium 7']);
});

test('a shop does not lose its game because GOG has it too (the site shows the cheapest); a Kinguin key of the game is left out', () => {
  const both = run([gog], fileOf([item(1), item(2)])).deals;
  assert.equal(both.filter((d) => d.store === 'Gamesporium').length, 2);
  const kinguin = {
    steamId: 1002, title: 'Game 2', kinguinId: '1', price: 5, steamPrice: 10, savingsPct: 50, reviews: { total: 5000, positivePct: 90 }, region: 'Steam GLOBAL', image: '', checkedAt: hours(1),
    url: `https://ficca2021.com/g/abc/?f_id=1&ulp=${encodeURIComponent('https://www.kinguin.net/en/category/1/game')}`,
  };
  const r = updateKinguin({ deals: both, rules, now: NOW, file: fileOf([kinguin]), isExcluded });
  assert.equal(r.out.skipped.officialHasIt, 1);
});

test('a stale or broken file changes nothing and names the store', () => {
  const r = run([gog], { generatedAt: hours(50), deals: [] });
  assert.equal(r.ok, false);
  assert.match(r.out.problems[0], /Gamesporium/);
});

test('the real settings: every store is complete, and only its own account posts it', () => {
  assert.ok(feedStoresOf(rules).length >= 1);
  for (const [key, s] of feedStoresOf(rules)) {
    for (const f of ['store', 'source', 'targetHost', 'maxNew', 'maxTotal', 'minSavings', 'maxSavings', 'maxFileAgeHours', 'subid']) assert.ok(s[f], `${key}.${f}`);
    assert.equal(typeof s.marketplace, 'boolean');
    assert.ok(s.linkHosts.length);
    for (const [id, a] of Object.entries(accounts)) if (id !== `prices-${key}`) assert.ok(!(a.stores ?? []).includes(s.store), `${id} must not post ${s.store}`);
  }
});

const candidate = { id: 'gamesporium-avorion', kind: 'deal', title: 'Avorion', store: 'Gamesporium', price: 9.99, was: 12.49, discount: 20, endsAt: null, priceCheckedAt: '2026-12-22T15:12:00Z', history: { days: 2, lowest: false }, whyToday: [], discountRank: 1, marketplace: false, compareTo: 'Steam' };
const channelOf = (name, over = {}) => channelWithDefaults('prices-gamesporium', name, { ...accounts['prices-gamesporium'].channels[name], ...over });
const post = (channel) => buildPost({ candidate, channel, links: { site: 'https://saveandplay.com' }, day: '2026-12-22', every: 2 });

test('the post: compared with the current Steam price, link to our page, Ad last', () => {
  for (const name of ['bluesky', 'mastodon']) {
    const { text, length, max } = post(channelOf(name));
    assert.match(text, /^Avorion: \$9\.99 at Gamesporium,?\s20% below the current Steam price \(\$12\.49\)\.\nSteam key/);
    assert.ok(text.includes('https://saveandplay.com/deals/gamesporium/avorion/'));
    assert.equal(text.split('\n').at(-1), 'Ad');
    assert.ok(length <= max && !/marketplace|WINTERSALE/i.test(text));
  }
});

test('the post must not claim an old price or the words of the store', () => {
  const t = (line) => () => post(channelOf('bluesky', { template: [line, '{link}', '{tags}\n{disclosure}'] }));
  assert.throws(t('{title}: {price} (was {was})'), /current Steam price/);
  assert.throws(t('{title}: {price}, -{discount}%, below the current Steam price ({was})'), /no old price/);
  assert.throws(t('{title}: {price}, below the current Steam price ({was}), official key'), /words of the store/);
});

test('Gamesporium and Kinguin never post on the same day', () => {
  for (let i = 0; i < 20; i++) {
    const now = Date.parse('2026-12-22T12:00:00Z') + i * 24 * 3600e3;
    assert.notEqual(isPostDay(accounts['prices-gamesporium'].cadence, now), isPostDay(accounts['prices-kinguin'].cadence, now));
  }
});

test('the whole program: the store gets into deals.json, a store whose file is missing is one error and does not stop the other', () => {
  const dir = mkdtempSync(join(tmpdir(), 'stores-test-'));
  const file = (n, x) => { writeFileSync(join(dir, n), JSON.stringify(x)); return join(dir, n); };
  file('gamesporium.json', fileOf([item(1), item(2)]));
  const env = {
    ...process.env, UPDATE_DEALS_AS_MODULE: '', GITHUB_STEP_SUMMARY: '', FEED_STORES_DIR: dir, REPORT_DIR: dir, DEALS_FILE: file('deals.json', []), HISTORY_FILE: file('history.json', {}),
    RULES_FILE: file('rules.json', { steam: rules.steam, dropOlderThanHours: 48, feedStores: { about: 'x', gamesporium: k, other: { ...k, store: 'Other' }, off: { ...k, enabled: false } } }),
  };
  const res = spawnSync(process.execPath, [here('./update-deals.mjs')], { env, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const health = JSON.parse(readFileSync(join(dir, 'deals-health.json'), 'utf8'));
  assert.deepEqual(health.byStore, { Gamesporium: 2 });
  assert.equal(health.errors.length, 1);
  assert.match(health.errors[0], /^Other: /);
  assert.match(res.stdout, /## Gamesporium: обновлено 0, добавлено 2, убрано 0/);
});
