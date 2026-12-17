// Tests for the morning alarm (scripts/lib/health.mjs, scripts/health.mjs, healthOf in scripts/update-deals.mjs). No internet.
//   npm run health:test
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { plural, ageRu, dayRu, daysRu, dealKey, gameOf, repeatAlerts, silenceAlerts, healthAlerts, healthText, HEALTH_DEFAULTS } from './lib/health.mjs';

process.env.UPDATE_DEALS_AS_MODULE = '1';
const { healthOf } = await import('./update-deals.mjs');
const here = (p) => fileURLToPath(new URL(p, import.meta.url));

const NOW = Date.parse('2026-12-16T15:00:00Z');
const H = 3600e3;
const D = 24 * H;
const iso = (t) => new Date(t).toISOString();
const deals = (n) => Array.from({ length: n }, (_, i) => ({ store: 'GOG', title: `Game ${i}` }));
const fresh = { ranAt: iso(NOW - 5 * H), deals: 12, errors: [], steam: { checked: 20, noAnswer: 0 }, kinguin: { generatedAt: iso(NOW - 10 * H), inFile: 6 } };
const kOk = { enabled: true, generatedAt: iso(NOW - 10 * H), inFile: 6, from: 'live' };
// one sent post: account, the time, the game page, the handle
const post = (account, at, game, handle = 'saveandplay.com', status = 'sent') => ({
  key: `${account}|${iso(at).slice(0, 10)}|/deals/gog/${game}/`, account, handle, status, at: iso(at),
  text: `${game.replace(/-/g, ' ')}: -85% at GOG\n$2.99 (was $19.99)\n\nhttps://saveandplay.com/deals/gog/${game}/\nAd`,
});
const accounts = [{ id: 'prices', label: 'prices (@saveandplay.com)', cadenceDays: 1 }, { id: 'retro', label: 'retro (@retro)', cadenceDays: 1 }];
const healthy = (extra = {}) => healthAlerts({ now: NOW, deals: deals(12), report: fresh, kinguin: kOk, sent: [], accounts, settings: {}, ...extra });

test('Russian words: plural, ages, days', () => {
  assert.deepEqual([1, 2, 5, 11, 21, 22, 25].map((n) => plural(n, ['день', 'дня', 'дней'])), ['день', 'дня', 'дней', 'дней', 'день', 'дня', 'дней']);
  assert.equal(ageRu(30 * H), '30 ч');
  assert.equal(ageRu(53 * D + 3 * H), '53 дня');
  assert.equal(dayRu(NOW), '16 дек');
  assert.equal(daysRu([Date.parse('2026-12-05T10:00:00Z'), Date.parse('2026-11-29T10:00:00Z'), Date.parse('2026-12-03T10:00:00Z'), Date.parse('2026-12-03T20:00:00Z')]), '29 ноя, 3, 5 дек');
});

test('only the deal posts of the brief count: not the guide, not "play together"', () => {
  assert.deepEqual(dealKey('prices|2026-12-16|/deals/gog/x/'), { account: 'prices', day: '2026-12-16', path: '/deals/gog/x/' });
  assert.equal(dealKey('prices|article|/guides/x/'), null);
  assert.equal(dealKey('prices|coop-2026-12-16|/servers/warband/'), null);
  assert.equal(dealKey('mastodon:prices|2026-12-16|/deals/gog/x/').account, 'mastodon:prices');
  assert.equal(gameOf(post('prices', NOW, 'this-war-of-mine')), 'this war of mine');
  assert.equal(gameOf({ key: 'prices|2026-12-16|/deals/gog/x/', text: 'no discount line' }), '/deals/gog/x/');
});

test('a healthy day has no alarm and says OK', () => {
  assert.deepEqual(healthy(), []);
  assert.match(healthText([]), /^HEALTH: OK/);
});

test('fewer deals on the site than the limit', () => {
  const a = healthy({ deals: deals(2) });
  assert.equal(a.length, 1);
  assert.match(a[0], /^На сайте 2 скидки, а должно быть не меньше 8/);
  assert.deepEqual(healthy({ deals: deals(2), settings: { minDeals: 2 } }), [], 'the limit comes from data/health.json');
});

test('the price update: no record, too old, its errors, Steam not answering', () => {
  assert.match(healthy({ report: null })[0], /Нет записи о последнем обновлении цен/);
  assert.match(healthy({ report: { ...fresh, ranAt: iso(NOW - 50 * H) } })[0], /^Цены не обновлялись 2 дня \(последний удачный запуск Update deals 14 дек\)/);
  assert.deepEqual(healthy({ report: { ...fresh, ranAt: iso(NOW - 47 * H) } }), [], 'GitHub delays: up to 48 h is normal');
  const err = healthy({ report: { ...fresh, errors: ['Kinguin: файлу Kinguin 121.8 ч, а можно не больше 36 ч'] } });
  assert.deepEqual(err, ['Update deals 16 дек: Kinguin: файлу Kinguin 121.8 ч, а можно не больше 36 ч']);
  // the real numbers of the broken update of 15 Dec 2026: 14 of 20 new games got no answer from Steam
  assert.match(healthy({ report: { ...fresh, steam: { checked: 20, noAnswer: 14 } } })[0], /^Steam не ответил на 14 из 20 проверок новых игр/);
  assert.deepEqual(healthy({ report: { ...fresh, steam: { checked: 4, noAnswer: 4 } } }), [], 'too few games asked to judge');
  assert.deepEqual(healthy({ report: { ...fresh, steam: { checked: 20, noAnswer: 10 } } }), [], 'half is not more than half');
});

test('Kinguin: an old file, an empty file, read from the record, switched off', () => {
  // the real file of 16 Dec 2026: made on 11 Dec, 0 games
  const a = healthy({ kinguin: { enabled: true, generatedAt: '2026-12-11T02:44:17.789Z', inFile: 0, from: 'live' } });
  assert.deepEqual(a, ['Файлу Kinguin 5 дней: программа Kinguin deals (репозиторий saveandplay-feeds) его не обновляет.', 'В файле Kinguin 0 игр: ключи Kinguin на сайт не попадут.']);
  assert.deepEqual(healthy({ kinguin: { ...kOk, generatedAt: iso(NOW - 47 * H) } }), []);
  assert.match(healthy({ kinguin: { ...kOk, inFile: 0, from: 'record' } })[0], /по записи последнего обновления цен/);
  assert.match(healthy({ kinguin: { enabled: true, generatedAt: null, from: 'record' } })[0], /^Файл Kinguin не прочитан/);
  assert.deepEqual(healthy({ kinguin: { enabled: false } }), []);
});

test('repeats: the same game more than once in 7 days on one handle, while it still goes on', () => {
  const sent = [
    post('prices', NOW - 6 * D, 'this-war-of-mine'),
    post('prices-2', NOW - 4 * D, 'this-war-of-mine'), // prices-2 is the same handle: its followers see the repeat
    post('prices', NOW - 1 * H, 'this-war-of-mine'),
    post('prices', NOW - 9 * D, 'simcity-4'), // older than 7 days
    post('prices-2', NOW - 2 * H, 'simcity-4'),
    post('prices', NOW - 3 * D, 'deponia', 'saveandplay.com', 'skipped'), // not posted
    post('prices', NOW - 2 * H, 'deponia'),
  ];
  const a = repeatAlerts({ now: NOW, sent, settings: HEALTH_DEFAULTS });
  assert.deepEqual(a, ['@saveandplay.com: «this war of mine» вышла 3 раза за 7 дней (10, 12, 16 дек).']);
  // the next day the handle posts new games: the old repeat is history, no alarm
  const later = [...sent, post('prices', NOW + 1 * D, 'hitman-2'), post('prices-2', NOW + 1 * D + H, 'the-saboteur')];
  assert.deepEqual(repeatAlerts({ now: NOW + 1 * D + 2 * H, sent: later, settings: HEALTH_DEFAULTS }), []);
  // other handles are counted on their own
  const two = [post('retro', NOW - 3 * D, 'hitman', 'retro'), post('prices', NOW - H, 'hitman')];
  assert.deepEqual(repeatAlerts({ now: NOW, sent: two, settings: HEALTH_DEFAULTS }), []);
  assert.equal(repeatAlerts({ now: NOW, sent, settings: { ...HEALTH_DEFAULTS, maxSameGame: 3 } }).length, 0, 'the limit comes from data/health.json');
});

test('silence: an account with no deal post for too long; cadence; no history; everyone silent', () => {
  const sent = [post('prices', NOW - 1 * D, 'a'), post('retro', NOW - 33 * D, 'b', 'retro')];
  assert.deepEqual(silenceAlerts({ now: NOW, sent, accounts, settings: HEALTH_DEFAULTS }), ['retro (@retro): ни одного поста со скидкой 33 дня (последний 13 ноя).']);
  // every second day (Kinguin): 5 days are allowed, not 4
  const k = [{ id: 'prices-kinguin', label: 'prices-kinguin', cadenceDays: 2 }, { id: 'prices', label: 'prices', cadenceDays: 1 }];
  const ks = [post('prices-kinguin', NOW - 4.5 * D, 'x'), post('prices', NOW - D, 'a')];
  assert.deepEqual(silenceAlerts({ now: NOW, sent: ks, accounts: k, settings: HEALTH_DEFAULTS }), []);
  assert.equal(silenceAlerts({ now: NOW, sent: [...ks.slice(1), post('prices-kinguin', NOW - 5.5 * D, 'x')], accounts: k, settings: HEALTH_DEFAULTS }).length, 1);
  // an account that never posted through the program is not judged (Mastodon before its first post)
  assert.deepEqual(silenceAlerts({ now: NOW, sent: [post('prices', NOW - D, 'a')], accounts: [...accounts, { id: 'mastodon:prices', label: 'M', cadenceDays: 1 }], settings: HEALTH_DEFAULTS }), []);
  // all silent = one line (the owner did not approve, or the sender is broken)
  const all = silenceAlerts({ now: NOW, sent: [post('prices', NOW - 6 * D, 'a'), post('retro', NOW - 9 * D, 'b', 'retro')], accounts, settings: HEALTH_DEFAULTS });
  assert.equal(all.length, 1);
  assert.match(all[0], /^Ни один аккаунт не выкладывал скидки 6 дней \(последний пост 10 дек\)/);
  // guide and "play together" posts do not count as deal posts
  const coop = [{ key: 'retro|coop-2026-12-16|/servers/x/', status: 'sent', at: iso(NOW - H), handle: 'retro' }, post('retro', NOW - 33 * D, 'b', 'retro'), post('prices', NOW - D, 'a')];
  assert.equal(silenceAlerts({ now: NOW, sent: coop, accounts, settings: HEALTH_DEFAULTS }).length, 1);
});

test('the giveaways: never read, or not read for more than 48 h (the reader broke quietly); switched off = not checked', () => {
  assert.deepEqual(healthy({ free: { enabled: true, checkedAt: iso(NOW - 30 * H) } }), []);
  assert.deepEqual(healthy({ free: { enabled: true, checkedAt: iso(NOW - 3 * D) } }), ['Список бесплатных раздач не обновлялся 3 дня (последний раз 13 дек): новые раздачи не попадут на сайт и в посты.']);
  assert.match(healthy({ free: { enabled: true, checkedAt: null } })[0], /ещё ни разу не прочитан/);
  assert.deepEqual(healthy({ free: { enabled: false, checkedAt: null } }), []);
  assert.deepEqual(healthy({ steamSales: { enabled: true, checkedAt: iso(NOW - 50 * H) } }), []);
  assert.deepEqual(healthy({ steamSales: { enabled: true, checkedAt: iso(NOW - 4 * D) } }), ['Даты распродаж Steam не обновлялись 4 дня (последний раз 12 дек): страница /steam-sales/ может показывать старые даты.']);
  assert.match(healthy({ steamSales: { enabled: true, checkedAt: null } })[0], /ещё ни разу не прочитаны/);
  assert.deepEqual(healthy({ steamSales: { enabled: false, checkedAt: null } }), []);
  const gta = (over) => ({ enabled: true, games: { 'gta-6': { title: 'Grand Theft Auto VI', page: '/gta-6-pc/', found: null, checkedAt: iso(NOW - 10 * H), ...over } } });
  assert.deepEqual(healthy({ watch: gta() }), []);
  assert.deepEqual(healthy({ watch: gta({ checkedAt: iso(NOW - 4 * D) }) }), ['Проверка «Grand Theft Auto VI в Steam» не шла 4 дня (data/watch-steam.json): страница /gta-6-pc/ может показывать старое.']);
  assert.deepEqual(healthy({ watch: gta({ found: { name: 'Grand Theft Auto VI', url: 'https://store.steampowered.com/app/9/', firstSeenAt: iso(NOW - 2 * H) } }) }),
    ['НОВОСТЬ: Grand Theft Auto VI появилась в Steam (Grand Theft Auto VI, https://store.steampowered.com/app/9/, впервые 16 дек). Страница /gta-6-pc/ уже это показывает; проверить её и сделать пост.']);
  assert.deepEqual(healthy({ watch: { ...gta({ checkedAt: null }), enabled: false } }), []);
});

test('no sent posts loaded: repeats and silence are not checked (the rest is)', () => {
  assert.deepEqual(healthAlerts({ now: NOW, deals: deals(12), report: fresh, kinguin: kOk, sent: null, accounts, settings: {} }), []);
});

test('the text for the chat: alarms first, with the order to tell the owner first', () => {
  const t = healthText(['a', 'b'], { notes: ['checked: x'] });
  assert.equal(t.split('\n')[0].startsWith('HEALTH: 2 problems. ALERT: tell the owner these FIRST'), true);
  assert.ok(t.includes('\n- a\n- b\n(checked: x)'));
  assert.ok(healthText(['a']).startsWith('HEALTH: 1 problem.'));
});

test('healthOf: what the price update records for the alarm', () => {
  const gog = { out: { added: ['x', 'y'], addedNiche: ['z'], skipped: { notOnSteam: 6, fewReviews: 0, lowScore: 0, adult: 0, steamError: 14 }, skippedNiche: { notNiche: 70, notOnSteam: 1, fewReviews: 2, lowScore: 0, adult: 0, steamError: 2 } } };
  const h = healthOf({ now: NOW, deals: [{ store: 'GOG' }, { store: 'GOG' }, { store: 'Kinguin' }], gog, kinguinFile: { generatedAt: '2026-12-11T02:44:17.789Z', deals: [] }, errors: ['e'] });
  assert.deepEqual(h, {
    ranAt: iso(NOW), deals: 3, byStore: { GOG: 2, Kinguin: 1 }, errors: ['e'],
    steam: { checked: 2 + 20 + 1 + 5, noAnswer: 16 }, // the games that did not fit a niche were never asked
    kinguin: { generatedAt: '2026-12-11T02:44:17.789Z', inFile: 0 },
  });
  assert.equal(healthOf({ now: NOW, deals: [], gog: null, kinguinFile: null, errors: [] }).kinguin, null);
});

test('the command: reads the folder, the sent posts and the Kinguin file, prints the alarm', () => {
  const root = mkdtempSync(join(tmpdir(), 'health-test-'));
  mkdirSync(join(root, 'data'));
  mkdirSync(join(root, 'drafts'));
  const real = (f) => readFileSync(here(`../data/${f}`), 'utf8');
  writeFileSync(join(root, 'data', 'accounts.json'), real('accounts.json'));
  writeFileSync(join(root, 'data', 'health.json'), real('health.json'));
  writeFileSync(join(root, 'data', 'deals-rules.json'), JSON.stringify({ kinguin: { enabled: true, source: 'https://example.invalid/kinguin.json' } }));
  writeFileSync(join(root, 'data', 'deals.json'), JSON.stringify(deals(2)));
  writeFileSync(join(root, 'data', 'deals-health.json'), JSON.stringify(fresh));
  writeFileSync(join(root, 'kinguin.json'), JSON.stringify({ generatedAt: '2026-12-11T02:44:17.789Z', deals: [] }));
  const env = { ...process.env, COMMENTS_ROOT: root, HEALTH_NOW: iso(NOW), HEALTH_KINGUIN_FILE: join(root, 'kinguin.json') };
  const run = () => spawnSync(process.execPath, [here('./health.mjs')], { env, encoding: 'utf8' });

  let r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^HEALTH: 3 problems\. ALERT/);
  assert.ok(r.stdout.includes('- На сайте 2 скидки'));
  assert.ok(r.stdout.includes('- Файлу Kinguin 5 дней'));
  assert.ok(r.stdout.includes('NO sent-post records in drafts/'));

  writeFileSync(join(root, 'drafts', 'posts-sent-20261216-100000.json'), JSON.stringify({ entries: [post('retro', NOW - 33 * D, 'b', 'retrogamedeals.bsky.social'), post('prices', NOW - H, 'a')] }));
  r = run();
  assert.ok(r.stdout.includes('- retro (@retrogamedeals.bsky.social): ни одного поста со скидкой 33 дня (последний 13 ноя).'), r.stdout);
  assert.ok(r.stdout.includes('2 sent-post records'));

  // the Kinguin file cannot be read: the record of the price update is used, and the line says so
  r = spawnSync(process.execPath, [here('./health.mjs')], { env: { ...env, HEALTH_KINGUIN_FILE: join(root, 'missing.json') }, encoding: 'utf8' });
  assert.ok(!r.stdout.includes('Файлу Kinguin'), 'the record says the file is 10 h old');
  assert.ok(r.stdout.includes('from the update record'));
});
