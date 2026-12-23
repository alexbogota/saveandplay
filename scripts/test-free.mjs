// Tests for the free games (giveaways): scripts/lib/free-games.mjs, scripts/free-games.mjs, scripts/lib/free-posts.mjs. No internet.
// The whole way through show, approve and send is tested in scripts/test-post-bluesky.mjs (with the fake Bluesky).
//   npm run free:test
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cleanTitle, storeOf, endsOnOf, toGame, mergeFree, freeReport, isRunning, FREE_DEFAULTS } from './lib/free-games.mjs';
import { freePostsFor, parseFreePost, freeProblems, freeHistory, postable, shortDay, freeSettingsProblems, FREE_POST_DEFAULTS } from './lib/free-posts.mjs';
import { dayKey, graphemes, shortenForPost } from './lib/bsky-posts.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const NOW = Date.parse('2026-12-16T15:00:00Z'); // 10:00 in Bogota
const TODAY = dayKey(NOW);

// GamerPower items like the real answer of 16 Dec 2026
const gp = (id, title, extra = {}) => ({
  id, title, type: 'Game', platforms: 'PC, Epic Games Store', end_date: '2026-12-31 23:59:00', published_date: '2026-12-14 17:50:51',
  image: `https://www.gamerpower.com/offers/1b/${id}.jpg`, thumbnail: `https://www.gamerpower.com/offers/1/${id}.jpg`,
  gamerpower_url: `https://www.gamerpower.com/g${id}`, open_giveaway_url: `https://www.gamerpower.com/open/g${id}`, worth: '$4.99', users: 1000, ...extra,
});
const EPIC = (s) => `https://store.epicgames.com/p/${s}`;

test('titles: the store and "Giveaway" go, the game stays', () => {
  assert.equal(cleanTitle('Courier of the Dead (Epic Games) Giveaway'), 'Courier of the Dead');
  assert.equal(cleanTitle('Dwarven Realms (Steam) Key Giveaway'), 'Dwarven Realms');
  assert.equal(cleanTitle('Dual Chroma: Academy Carols (itch.io) Giveaway'), 'Dual Chroma: Academy Carols');
  assert.equal(cleanTitle('Shadow Tactics (GOG) Giveaway'), 'Shadow Tactics');
  assert.equal(cleanTitle('Game (2024 Edition) Giveaway'), 'Game (2024 Edition)', 'a bracket that is not a store stays');
});

test('only a game page of an official store counts', () => {
  assert.deepEqual(storeOf('https://store.epicgames.com/p/courier-of-the-dead-a4dcd9?x=1#y'), { store: 'Epic Games Store', url: 'https://store.epicgames.com/p/courier-of-the-dead-a4dcd9' });
  assert.deepEqual(storeOf('https://store.steampowered.com/app/123/Name/'), { store: 'Steam', url: 'https://store.steampowered.com/app/123/Name/' });
  assert.deepEqual(storeOf('https://www.gog.com/en/game/foo'), { store: 'GOG', url: 'https://www.gog.com/en/game/foo' });
  for (const bad of ['https://na.alienwarearena.com/ucf/show/1', 'https://freebies.indiegala.com/x', 'https://store.onstove.com/x', 'https://someone.itch.io/game',
    'https://store.epicgames.com/', 'https://store.steampowered.com/search/?q=x', 'http://store.epicgames.com/p/x', 'not a url']) assert.equal(storeOf(bad), null, bad);
  assert.equal(endsOnOf('2027-01-03 23:59:00'), '2027-01-03');
  assert.equal(endsOnOf('N/A'), null);
});

test('an API item as our record', () => {
  const g = toGame(gp(3887, 'Courier of the Dead (Epic Games) Giveaway', { published_date: '2026-12-15 18:42:05', end_date: '2027-01-03 23:59:00' }), { store: 'Epic Games Store', url: EPIC('c') });
  assert.deepEqual(g, {
    id: 3887, slug: 'courier-of-the-dead', title: 'Courier of the Dead', store: 'Epic Games Store', storeUrl: EPIC('c'),
    image: 'https://www.gamerpower.com/offers/1b/3887.jpg', endsOn: '2027-01-03', publishedAt: '2026-12-15T18:42:05.000Z', gamerpowerUrl: 'https://www.gamerpower.com/g3887',
  });
  assert.equal(toGame(gp(1, 'X Giveaway', { type: 'DLC' }), { store: 'Steam', url: 'u' }), null);
  assert.equal(toGame(gp(1, 'X Giveaway', { platforms: 'Xbox One' }), { store: 'Steam', url: 'u' }), null);
});

test('merge: new, still running, ended (kept with its page), dropped after keepEndedDays, the same title on two stores', () => {
  const items = [gp(1, 'Alpha (Epic Games) Giveaway'), gp(2, 'Beta (Epic Games) Giveaway'), gp(3, 'Gamma (Steam) Key Giveaway'), gp(4, 'Alpha (Steam) Giveaway', { platforms: 'PC, Steam' })];
  const locations = { 1: EPIC('alpha'), 2: EPIC('beta'), 3: 'https://na.alienwarearena.com/x', 4: 'https://store.steampowered.com/app/9/Alpha/' };
  const first = mergeFree({ old: null, items, locations, now: NOW, settings: {} });
  assert.deepEqual(first.file.games.map((g) => [g.id, g.slug, g.store]), [[1, 'alpha', 'Epic Games Store'], [2, 'beta', 'Epic Games Store'], [4, 'alpha-steam', 'Steam']]);
  assert.deepEqual(first.file.notStore, { 3: 'https://na.alienwarearena.com/x' }, 'a non-store link is remembered, so it is not asked again');
  assert.deepEqual(first.report.skipped, { 'na.alienwarearena.com': 1 });
  assert.equal(first.report.added.length, 3);
  assert.ok(first.file.games.every((g) => g.firstSeenAt === new Date(NOW).toISOString()));

  // a day later Beta is gone from the answer: it ended; its page stays
  const later = NOW + 864e5;
  const second = mergeFree({ old: first.file, items: [items[0], items[3]], locations, now: later, settings: {} });
  const beta = second.file.games.find((g) => g.id === 2);
  assert.equal(beta.endedAt, new Date(later).toISOString());
  assert.deepEqual(second.report.ended, ['Beta (Epic Games Store)']);
  assert.equal(second.file.games.find((g) => g.id === 1).firstSeenAt, new Date(NOW).toISOString(), 'the first day is kept');
  assert.equal(second.file.games.find((g) => g.id === 4).slug, 'alpha-steam', 'an address once given never changes');
  assert.equal(isRunning(beta, dayKey(later)), false);
  // after keepEndedDays the page goes
  const third = mergeFree({ old: second.file, items: [items[0]], locations, now: later + 31 * 864e5, settings: {} });
  assert.ok(!third.file.games.some((g) => g.id === 2));
  assert.deepEqual(third.report.dropped, ['Beta']);
  // a giveaway still in the answer after its last day counts as ended
  const past = mergeFree({ old: null, items: [gp(5, 'Old (Epic Games) Giveaway', { end_date: '2026-12-10 23:59:00' })], locations: { 5: EPIC('old') }, now: NOW, settings: {} });
  assert.ok(past.file.games[0].endedAt);
  assert.match(freeReport({ report: first.report, dry: false }), /Идут сейчас: 3\.[\s\S]*Не взяты \(ведут не на страницу игры в официальном магазине\): na\.alienwarearena\.com 1/);
});

test('the command: reads the list, asks only new links, writes the file with the time of the read; a failed read keeps the old file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'free-test-'));
  const rules = { free: { ...FREE_DEFAULTS, enabled: true } };
  writeFileSync(join(dir, 'rules.json'), JSON.stringify(rules));
  writeFileSync(join(dir, 'api.json'), JSON.stringify([gp(1, 'Alpha (Epic Games) Giveaway'), gp(3, 'Gamma (Steam) Key Giveaway')]));
  writeFileSync(join(dir, 'locations.json'), JSON.stringify({ 1: EPIC('alpha'), 3: 'https://na.alienwarearena.com/x' }));
  const env = { ...process.env, RULES_FILE: join(dir, 'rules.json'), FREE_SOURCE_FILE: join(dir, 'api.json'), FREE_LOCATIONS_FILE: join(dir, 'locations.json'), FREE_FILE: join(dir, 'free.json'), REPORT_DIR: dir, FREE_NOW: new Date(NOW).toISOString(), GITHUB_STEP_SUMMARY: '' };
  const run = (extra = {}) => spawnSync(process.execPath, [here('./free-games.mjs')], { env: { ...env, ...extra }, encoding: 'utf8' });
  let r = run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const f = JSON.parse(readFileSync(join(dir, 'free.json'), 'utf8'));
  assert.deepEqual(f.games.map((g) => g.title), ['Alpha']);
  assert.match(readFileSync(join(dir, 'free-games.md'), 'utf8'), /Идут сейчас: 1/);
  assert.equal(f.checkedAt, new Date(NOW).toISOString());
  r = run({ FREE_NOW: new Date(NOW + 3600e3).toISOString() });
  const f2 = JSON.parse(readFileSync(join(dir, 'free.json'), 'utf8'));
  assert.equal(f2.checkedAt, new Date(NOW + 3600e3).toISOString(), 'every good read is written: the alarm sees that the reader works');
  assert.deepEqual(f2.games, f.games);
  // the API does not answer: the old file stays, exit code 1
  writeFileSync(join(dir, 'api.json'), '{"status":0}');
  r = run({ FREE_NOW: new Date(NOW + 7200e3).toISOString() });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /left as it was/);
  assert.equal(JSON.parse(readFileSync(join(dir, 'free.json'), 'utf8')).checkedAt, new Date(NOW + 3600e3).toISOString(), 'a failed read changes nothing');
  // switched off
  writeFileSync(join(dir, 'rules.json'), JSON.stringify({ free: { enabled: false } }));
  assert.match(run().stdout, /Free games are off/);
});

// ---- the posts ---------------------------------------------------------------------------------------------------------------------------
const acc = { id: 'prices', channel: { utmSource: 'bluesky-prices', disclosure: 'Ad', free: { enabled: true, maxPerDay: 2 } }, settings: { maxDayAge: 1 } };
const game = (slug, title, endsOn, extra = {}) => ({ id: slug.length, slug, title, store: 'Epic Games Store', storeUrl: EPIC(slug), image: null, endsOn, publishedAt: '2026-12-14T00:00:00.000Z', firstSeenAt: '2026-12-15T00:00:00.000Z', ...extra });
const GAMES = [
  game('courier-of-the-dead', 'Courier of the Dead', '2027-01-03'),
  game('skull-and-bones', 'Skull and Bones Deluxe Edition', '2026-12-17'),
  game('bunnyhop', 'Bunnyhop', '2026-12-31'),
  game('last-day', 'Last Day', TODAY),
  game('over', 'Over', '2026-12-20', { endedAt: '2026-12-16T00:00:00.000Z' }),
  game('no-end', 'No End', null, { store: 'GOG', storeUrl: 'https://www.gog.com/en/game/no-end' }),
];

test('which giveaways: ending soonest first, never on its last day, never after it ended, each once, at most maxPerDay a day', () => {
  assert.equal(postable(GAMES[3], TODAY), false, 'its last day is too late');
  const day1 = freePostsFor(acc, { games: GAMES, keys: [], now: NOW });
  assert.deepEqual(day1.map((p) => p.game), ['Skull and Bones Deluxe Edition', 'Bunnyhop']);
  assert.equal(day1[0].text, `Skull and Bones Deluxe Edition is free on Epic Games Store until Dec 17.\n\nhttps://saveandplay.com/free/skull-and-bones/?utm_source=bluesky-prices&utm_medium=social&utm_campaign=free-${TODAY}\n\n#PCGaming #FreeGames #EpicGames`);
  assert.equal(day1[1].text.split('\n')[0], 'Free on Epic Games Store until Dec 31: Bunnyhop.', 'the next post takes the next line');
  assert.equal(day1[0].key, `prices|free-${TODAY}|/free/skull-and-bones/`);
  // one went out today: one more today
  const one = freePostsFor(acc, { games: GAMES, keys: [day1[0].key], now: NOW });
  assert.deepEqual(one.map((p) => p.game), ['Bunnyhop']);
  // both went out: nothing more today
  assert.match(freePostsFor(acc, { games: GAMES, keys: day1.map((p) => p.key), now: NOW }).noPost, /maxPerDay = 2/);
  // the next day: the giveaways already posted are not offered again; a giveaway without an end day says "right now"
  const next = NOW + 864e5;
  const day2 = freePostsFor(acc, { games: GAMES, keys: day1.map((p) => p.key), now: next });
  assert.deepEqual(day2.map((p) => p.game), ['Courier of the Dead', 'No End']);
  assert.match(day2[1].text, /^(No End is free on GOG right now\.|Free on GOG right now: No End\.|GOG is giving away No End right now\.)\n/);
  assert.match(day2[1].text, /#PCGaming #FreeGames #GOG$/);
  // nothing left
  const all = [...day1, ...day2].map((p) => p.key);
  assert.match(freePostsFor(acc, { games: GAMES, keys: all, now: next + 864e5 }).noPost, /no new giveaway/);
  // other accounts' posts do not count; switched off = null
  assert.equal(freePostsFor({ ...acc, id: 'cozy' }, { games: GAMES, keys: all, now: NOW }).length, 2);
  assert.equal(freePostsFor({ ...acc, channel: { free: { enabled: false } } }, { games: GAMES, now: NOW }), null);
  assert.deepEqual(freeHistory('prices', ['prices|free-2026-12-16|/free/a/', 'prices|2026-12-16|/deals/gog/a/', 'cozy|free-2026-12-16|/free/b/']), [{ day: '2026-12-16', slug: 'a', key: 'prices|free-2026-12-16|/free/a/' }]);
  assert.equal(shortDay('2027-01-03'), 'Jan 3');
});

test('the checks: a good post passes; each problem is named; the sender lets the last day through, never an ended one', () => {
  const [p] = freePostsFor(acc, { games: GAMES, keys: [], now: NOW });
  const post = parseFreePost(p.text);
  assert.equal(post.slug, 'skull-and-bones');
  assert.equal(post.day, TODAY);
  assert.deepEqual(freeProblems(post, { acc, games: GAMES, now: NOW }), []);
  assert.ok(graphemes(shortenForPost(p.text, post.link)) <= 300);
  const bad = (text, games = GAMES, now = NOW) => freeProblems(parseFreePost(text), { acc, games, now }).join(' | ');
  assert.match(bad(`${p.text}\nAd`), /no "Ad" line/);
  assert.match(bad(p.text.replace('until Dec 17.', 'until Dec 17. Was $59.99.')), /no prices/);
  assert.match(bad(`${p.text} #ad`), /#ad/);
  assert.match(bad(p.text.replace('utm_medium=social', 'utm_medium=x')), /utm_medium=social/);
  assert.match(bad(`${p.text}\nhttps://store.epicgames.com/p/x`), /exactly one link/);
  assert.match(bad(p.text, GAMES.filter((g) => g.slug !== 'skull-and-bones')), /not in data\/free-games\.json/);
  assert.match(bad(p.text, GAMES.map((g) => (g.slug === 'skull-and-bones' ? { ...g, endedAt: 'x' } : g))), /has ended/);
  // the next day (its last day): the morning cannot approve it any more, the sender may still post an approval made the day before
  const lastDay = Date.parse('2026-12-17T15:00:00Z');
  assert.match(bad(p.text, GAMES, lastDay), /ends today/);
  assert.deepEqual(freeProblems(post, { acc, games: GAMES, now: lastDay, sending: true }), []);
  assert.match(freeProblems(post, { acc, games: GAMES, now: Date.parse('2026-12-18T15:00:00Z'), sending: true }).join(), /has ended/);
  assert.match(bad(p.text, GAMES, NOW + 3 * 864e5), /too old/);
  assert.deepEqual(freeSettingsProblems(FREE_POST_DEFAULTS), []);
  assert.match(freeSettingsProblems({ ...FREE_POST_DEFAULTS, maxPerDay: 0, lines: ['no title here'] }).join(), /maxPerDay[\s\S]*free\.lines/);
});

test('Mastodon: its own key and its own count, its own length limit (500, a link is 23), the same rules', () => {
  const masto = { id: 'prices', platform: 'mastodon', channel: { utmSource: 'mastodon-prices', disclosure: 'Ad', maxChars: 500, linkChars: 23, free: { enabled: true, maxPerDay: 2 } }, settings: { maxDayAge: 1 } };
  const blue = freePostsFor(acc, { games: GAMES, keys: [], now: NOW }).map((p) => p.key);
  const made = freePostsFor(masto, { games: GAMES, keys: blue, now: NOW });
  assert.deepEqual(made.map((p) => p.game), ['Skull and Bones Deluxe Edition', 'Bunnyhop'], 'what went out on Bluesky is still offered on Mastodon');
  assert.equal(made[0].key, `mastodon:prices|free-${TODAY}|/free/skull-and-bones/`);
  assert.match(made[0].link, /utm_source=mastodon-prices&/);
  assert.match(freePostsFor(masto, { games: GAMES, keys: made.map((p) => p.key), now: NOW }).noPost, /maxPerDay = 2/);
  assert.equal(freePostsFor(acc, { games: GAMES, keys: made.map((p) => p.key), now: NOW }).length, 2, 'and the other way round');
  const check = (text) => freeProblems(parseFreePost(text), { acc: masto, games: GAMES, now: NOW }).join(' | ');
  assert.equal(check(made[0].text), '');
  assert.equal(check(`${'x'.repeat(300)}\n${made[0].text}`), '', 'longer than 300 is fine, the 300 is only Bluesky');
  assert.match(check(`${'x'.repeat(480)}\n${made[0].text}`), /characters, Mastodon allows 500/);
  assert.match(check(`${made[0].text}\nAd`), /no "Ad" line/);
});
