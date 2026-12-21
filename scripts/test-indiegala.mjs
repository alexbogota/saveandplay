// Checks for the reading of the IndieGala feed (scripts/lib/indiegala-feed.mjs) and what the price update does with it. No internet.
//   npm run indiegala:test
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFeedPages, verdict, FEED_LIMITS } from './lib/indiegala-feed.mjs';

process.env.UPDATE_DEALS_AS_MODULE = '1';
const { mergeIndieGala, whyFailed } = await import('./update-deals.mjs');
const here = (p) => fileURLToPath(new URL(p, import.meta.url));

const page = (n, total) => `<rss><channel><totalPages>${total}</totalPages><item>p${n}</item></channel></rss>\n`;
const timeout = () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
// answers(page, try) -> a text or an Error. The clock moves only by the pauses and by `cost` ms per request.
async function read(answers, { limits, cost = 0 } = {}) {
  let t = 0;
  const asked = [];
  const count = {};
  const r = await readFeedPages({
    getPage: async (p) => { asked.push(p); count[p] = (count[p] ?? 0) + 1; t += cost; const a = answers(p, count[p]); if (a instanceof Error) throw a; return a; },
    log: () => {}, now: () => t, sleep: async (ms) => { t += ms; }, limits,
  });
  return { ...r, asked };
}

test('all pages answer: read once, in order', async () => {
  const r = await read((p) => page(p, 3));
  assert.deepEqual(r.asked, [1, 2, 3]);
  assert.deepEqual(r.items, ['<item>p1</item>', '<item>p2</item>', '<item>p3</item>']);
  assert.deepEqual(r.failed, []);
});

test('20 December: page 4 of 8 does not answer once: it is asked again after the others, nothing is lost', async () => {
  const r = await read((p, n) => (p === 4 && n === 1 ? timeout() : page(p, 8)));
  assert.deepEqual(r.asked, [1, 2, 3, 4, 5, 6, 7, 8, 4]);
  assert.equal(r.items.length, 8);
  assert.equal(r.items[3], '<item>p4</item>');
});

test('18 December: the first page does not answer at first', async () => {
  const r = await read((p, n) => (p === 1 && n < 3 ? timeout() : page(p, 2)));
  assert.equal(r.items.length, 2);
});

test('a page cut in the middle or a guard page is not an answer', async () => {
  const r = await read((p, n) => (p === 2 && n === 1 ? page(2, 2).slice(0, 40) : p === 1 && n === 1 ? '<html>Just a moment</html>' : page(p, 2)));
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.asked, [1, 1, 2, 2]);
});

test('a page that never answers is named, the others are used; no page at all is an error', async () => {
  const r = await read((p) => (p === 2 ? timeout() : page(p, 3)));
  assert.deepEqual(r.failed, [2]);
  assert.equal(r.items.length, 2);
  assert.equal(r.asked.filter((p) => p === 2).length, FEED_LIMITS.tries);
  await assert.rejects(read(() => timeout()), /did not answer \(4 tries\): no answer in time/);
});

test('the time limit of the whole reading is kept', async () => {
  const r = await read((p) => page(p, 10), { cost: 1000, limits: { budgetMs: 5000, pauseMs: 0 } });
  assert.deepEqual(r.failed, [6, 7, 8, 9, 10]);
  assert.ok(FEED_LIMITS.budgetMs + FEED_LIMITS.timeoutMs < 40 * 60e3);
});

test('no game that fits is a note, not an error; Steam not answering is an error', () => {
  const none = verdict({ pages: 4, failed: [], passed: 3, picked: 0, skipped: { steamNotFound: 2, adult: 1, steamNoAnswer: 0 } });
  assert.equal(none.error, undefined);
  assert.match(none.notes[0], /ни одна игра не подошла/);
  assert.match(verdict({ pages: 3, failed: [], passed: 46, picked: 0, skipped: { steamNoAnswer: 44 } }).error, /Steam не ответил на 44 из 46/);
  assert.deepEqual(verdict({ pages: 8, failed: [], passed: 20, picked: 10, skipped: {} }), { notes: [], partial: false });
  const part = verdict({ pages: 8, failed: [4], passed: 20, picked: 10, skipped: {} });
  assert.ok(part.partial && /4 из 8/.test(part.notes[0]));
});

test('a partly read feed keeps the old entries, a whole one replaces them', () => {
  const old = [{ store: 'IndieGala', title: 'A', url: 'a', steamId: 1 }, { store: 'IndieGala', title: 'B', url: 'b', steamId: 2 }, { store: 'GOG', title: 'G', url: 'g' }];
  const fresh = [{ store: 'IndieGala', title: 'A', url: 'a2', steamId: 1 }];
  const partly = mergeIndieGala(old, fresh, { partial: true });
  assert.deepEqual(partly.deals.map((d) => d.url), ['g', 'a2', 'b']);
  assert.deepEqual(partly.kept, ['B']);
  assert.deepEqual(mergeIndieGala(old, fresh).deals.map((d) => d.url), ['g', 'a2']);
});

test('the reason of a failure is the error itself, not a line of Node code', () => {
  const said = whyFailed('Feed page 3', '      Error.captureStackTrace(err);\n            ^\n\nDOMException [TimeoutError]: The operation was aborted due to timeout\n');
  assert.match(said, /Причина: DOMException \[TimeoutError\]/);
  assert.ok(!said.includes('captureStackTrace'));
});

// The whole program with a fake IndieGala script: what the morning alarm will read.
function wholeRun(info, list) {
  const dir = mkdtempSync(join(tmpdir(), 'indiegala-test-'));
  const file = (n, x) => { writeFileSync(join(dir, n), typeof x === 'string' ? x : JSON.stringify(x)); return join(dir, n); };
  const now = new Date();
  const old = { store: 'IndieGala', title: 'Old', url: 'https://www.indiegala.com/store/game/old/1', price: 5, was: 20, discountPct: 75, checkedAt: new Date(now - 24 * 3600e3).toISOString() };
  const script = file('fake.mjs', `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(join(dir, 'info.json'))}, ${JSON.stringify(JSON.stringify(info))});\nwriteFileSync(${JSON.stringify(join(dir, 'ig.json'))}, ${JSON.stringify(JSON.stringify(list))});\n`);
  const env = {
    ...process.env, UPDATE_DEALS_AS_MODULE: '', GITHUB_STEP_SUMMARY: '', INDIEGALA_SCRIPT: script, INDIEGALA_OUT: join(dir, 'ig.json'), INDIEGALA_INFO: join(dir, 'info.json'),
    RULES_FILE: file('rules.json', { indiegala: { enabled: true }, dropOlderThanHours: 48 }), DEALS_FILE: file('deals.json', [old]), HISTORY_FILE: file('history.json', {}), REPORT_DIR: dir,
  };
  const res = spawnSync(process.execPath, [here('./update-deals.mjs')], { env, encoding: 'utf8' });
  const read = (n) => { try { return JSON.parse(readFileSync(join(dir, n), 'utf8')); } catch { return null; } };
  return { res, deals: read('deals.json'), health: read('deals-health.json') };
}

test('the whole program: an empty but good answer leaves no error for the morning alarm', () => {
  const r = wholeRun({ pages: 4, failed: [], passed: 3, picked: 0, skipped: {} }, []);
  assert.equal(r.res.status, 0, r.res.stderr);
  assert.deepEqual(r.health.errors, []);
  assert.equal(r.deals.length, 0, 'the sale is over, the old game leaves the site');
  assert.match(r.res.stdout, /ни одна игра не подошла/);
});

test('the whole program: a missing page keeps the old game and leaves no error', () => {
  const r = wholeRun({ pages: 8, failed: [4], passed: 3, picked: 0, skipped: {} }, []);
  assert.deepEqual(r.health.errors, []);
  assert.deepEqual(r.deals.map((d) => d.title), ['Old']);
});
