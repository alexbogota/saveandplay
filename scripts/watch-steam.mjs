// Asks Steam's store search once a day whether the games of the watch list are on Steam yet; writes data/watch-steam.json. docs/watch-steam.md.
// Daily in the workflow «Update deals» (its own step: a failure here never stops the prices). By hand: npm run watch-steam -- --dry-run
//
//   node scripts/watch-steam.mjs [--dry-run]
//
// Settings: "watchSteam" in data/deals-rules.json. One request per game.
// For tests: WATCH_ANSWERS_FILE ({ "<game id>": <the search answer> } instead of asking), WATCH_FILE (instead of data/watch-steam.json),
// RULES_FILE, WATCH_NOW.
// Exit code: 0 written, 1 Steam did not answer for some game: what was read is written, the others keep their old state and checkedAt
// (the morning alarm says so after 72 h: "maxWatchAgeHours" in data/health.json).

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { watchSettings, matchesOf, nextState } from './lib/watch-steam.mjs';

const UA = 'SaveAndPlay-watch/1.0 (+https://saveandplay.com)';
const here = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const pathOf = (env, rel) => (process.env[env] ? resolve(process.env[env]) : here(rel));
const readJson = (p, fallback) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch (e) { if (fallback !== undefined) return fallback; throw e; } };
const DOC = 'Watch list state, written daily by scripts/watch-steam.mjs (workflow «Update deals»): is each game of "watchSteam" in data/deals-rules.json on Steam yet. Do not edit. docs/watch-steam.md.';

export async function main(argv = process.argv.slice(2)) {
  const dry = argv.includes('--dry-run');
  const nowIso = new Date(process.env.WATCH_NOW ? Date.parse(process.env.WATCH_NOW) : Date.now()).toISOString();
  const s = watchSettings(readJson(pathOf('RULES_FILE', '../data/deals-rules.json'), {}));
  if (!s.enabled || !s.games.length) { console.log('The watch list is off or empty ("watchSteam" in data/deals-rules.json).'); return 0; }
  const fileName = pathOf('WATCH_FILE', '../data/watch-steam.json');
  const old = readJson(fileName, { games: {} });
  const given = process.env.WATCH_ANSWERS_FILE ? readJson(resolve(process.env.WATCH_ANSWERS_FILE)) : null;

  const games = {};
  let failed = 0;
  for (const g of s.games) {
    let answer;
    try {
      if (given) answer = given[g.id];
      else {
        const res = await fetch(s.search + encodeURIComponent(g.title), { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        answer = await res.json();
      }
      if (!answer || !Array.isArray(answer.items)) throw new Error('the answer has no list');
    } catch (e) {
      failed++;
      console.log(`${g.title}: Steam did not answer (${e.message}); the old state stays.`);
      if (old.games?.[g.id]) games[g.id] = old.games[g.id];
      continue;
    }
    games[g.id] = { title: g.title, page: g.page ?? null, ...nextState(old.games?.[g.id], matchesOf(answer, g), nowIso) };
    const f = games[g.id].found;
    console.log(`${g.title}: ${f ? `ON STEAM: ${f.name} ${f.url} (first seen ${f.firstSeenAt.slice(0, 10)})` : 'not on Steam'}.`);
  }
  if (dry) { console.log('Dry run: nothing written.'); return failed ? 1 : 0; }
  writeFileSync(fileName, JSON.stringify({ _doc: DOC, games }, null, 2) + '\n');
  return failed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main().then((code) => process.exit(code), (e) => { console.error(e); process.exit(1); });
