// Checks for the watch list (scripts/lib/watch-steam.mjs, scripts/watch-steam.mjs). Run: npm run watch-steam:test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { matchesOf, nextState } from './lib/watch-steam.mjs';
import { main } from './watch-steam.mjs';

const GTA = { id: 'gta-6', title: 'Grand Theft Auto VI', match: '^Grand Theft Auto (VI|6)\\b', page: '/gta-6-pc/' };
// The real answer of December 17, 2026: only an older game comes back.
const NOW_ANSWER = { total: 1, items: [{ type: 'app', name: 'Grand Theft Auto: Vice City – The Definitive Edition', id: 1546990 }] };
const FOUND_ANSWER = { total: 2, items: [...NOW_ANSWER.items, { type: 'app', name: 'Grand Theft Auto VI', id: 9999990 }] };

test('only a game whose name matches counts', () => {
  assert.deepEqual(matchesOf(NOW_ANSWER, GTA), []);
  assert.deepEqual(matchesOf({ items: [{ type: 'app', name: 'Grand Theft Auto V Enhanced', id: 3240220 }] }, GTA), []);
  assert.deepEqual(matchesOf({ items: [{ type: 'app', name: 'Grand Theft Auto VIII', id: 5 }] }, GTA), []);
  assert.deepEqual(matchesOf({ items: [{ type: 'bundle', name: 'Grand Theft Auto VI', id: 7 }] }, GTA), []);
  assert.deepEqual(matchesOf(FOUND_ANSWER, GTA), [{ appid: 9999990, name: 'Grand Theft Auto VI', url: 'https://store.steampowered.com/app/9999990/' }]);
});

test('the day it was first seen stays; a found game stays found', () => {
  const a = nextState(null, matchesOf(FOUND_ANSWER, GTA), '2027-02-01T10:00:00.000Z');
  assert.equal(a.found.firstSeenAt, '2027-02-01T10:00:00.000Z');
  const b = nextState(a, matchesOf(FOUND_ANSWER, GTA), '2027-02-02T10:00:00.000Z');
  assert.equal(b.found.firstSeenAt, '2027-02-01T10:00:00.000Z');
  assert.equal(b.checkedAt, '2027-02-02T10:00:00.000Z');
  assert.equal(nextState(b, [], '2027-02-03T10:00:00.000Z').found.appid, 9999990);
  assert.equal(nextState(null, [], '2027-02-03T10:00:00.000Z').found, null);
});

test('the program writes the state, and keeps the old state of a game Steam did not answer for', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'watch-'));
  const answers = join(dir, 'answers.json');
  const out = join(dir, 'watch.json');
  const rules = join(dir, 'rules.json');
  writeFileSync(rules, JSON.stringify({ watchSteam: { enabled: true, games: [GTA] } }));
  writeFileSync(answers, JSON.stringify({ 'gta-6': NOW_ANSWER }));
  Object.assign(process.env, { WATCH_ANSWERS_FILE: answers, WATCH_FILE: out, RULES_FILE: rules, WATCH_NOW: '2026-12-17T12:00:00Z' });
  const log = console.log;
  console.log = () => {};
  try {
    assert.equal(await main([]), 0);
    let file = JSON.parse(readFileSync(out, 'utf8'));
    assert.deepEqual(file.games['gta-6'], { title: 'Grand Theft Auto VI', page: '/gta-6-pc/', found: null, checkedAt: '2026-12-17T12:00:00.000Z' });
    writeFileSync(answers, JSON.stringify({}));
    process.env.WATCH_NOW = '2026-12-18T12:00:00Z';
    assert.equal(await main([]), 1);
    file = JSON.parse(readFileSync(out, 'utf8'));
    assert.equal(file.games['gta-6'].checkedAt, '2026-12-17T12:00:00.000Z');
    writeFileSync(answers, JSON.stringify({ 'gta-6': FOUND_ANSWER }));
    assert.equal(await main([]), 0);
    assert.equal(JSON.parse(readFileSync(out, 'utf8')).games['gta-6'].found.appid, 9999990);
  } finally {
    console.log = log;
    for (const k of ['WATCH_ANSWERS_FILE', 'WATCH_FILE', 'RULES_FILE', 'WATCH_NOW']) delete process.env[k];
  }
});
