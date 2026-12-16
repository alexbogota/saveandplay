// Reads the giveaways of the official stores (Epic Games Store, Steam, GOG) into data/free-games.json. docs/free-games.md.
// Daily in the workflow «Update deals» (its own step: a failure here never stops the prices). By hand: npm run free -- --dry-run
//
//   node scripts/free-games.mjs [--dry-run]
//
// One request to the GamerPower API, then one request for each NEW giveaway to see where its link leads (the answer is kept in the file
// by id, so a giveaway is asked once). Only a link to a game page of an official store is kept (scripts/lib/free-games.mjs).
// Settings: "free" in data/deals-rules.json (enabled, source, stores, keepEndedDays, pauseMs).
// For tests: FREE_SOURCE_FILE (the API answer from a file), FREE_LOCATIONS_FILE ({ "<id>": "<where the link leads>" } instead of asking),
// FREE_FILE (instead of data/free-games.json), RULES_FILE, FREE_NOW (a fixed time), REPORT_DIR.
// Exit code: 0 written (or nothing to change), 1 the API did not answer or the answer is not a list: the old file stays.

import { readFileSync, writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { freeSettings, mergeFree, freeReport } from './lib/free-games.mjs';

const UA = 'SaveAndPlay-free-games/1.0 (+https://saveandplay.com)';
const here = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const pathOf = (env, rel) => (process.env[env] ? resolve(process.env[env]) : here(rel));
const readJson = (p, fallback) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch (e) { if (fallback !== undefined) return fallback; throw e; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchList(source) {
  if (process.env.FREE_SOURCE_FILE) return readJson(resolve(process.env.FREE_SOURCE_FILE));
  const res = await fetch(source, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (res.status === 201) return []; // GamerPower: "no active giveaways"
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// Where the giveaway link leads: the first redirect only (we never open the store page itself here).
async function locationOf(url) {
  const res = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  const loc = res.headers.get('location');
  if (res.status >= 300 && res.status < 400 && loc) return new URL(loc, url).toString();
  return null;
}

export async function main(argv = process.argv.slice(2)) {
  const dry = argv.includes('--dry-run');
  const now = process.env.FREE_NOW ? Date.parse(process.env.FREE_NOW) : Date.now();
  const rules = readJson(pathOf('RULES_FILE', '../data/deals-rules.json'), {});
  const s = freeSettings(rules);
  if (!s.enabled) { console.log('Free games are off ("free.enabled" in data/deals-rules.json).'); return 0; }
  const fileName = pathOf('FREE_FILE', '../data/free-games.json');
  const old = readJson(fileName, { games: [], notStore: {} });

  let items;
  try {
    items = await fetchList(s.source);
    if (!Array.isArray(items)) throw new Error('the answer is not a list');
  } catch (e) {
    console.log(`GamerPower did not answer (${e.message}): data/free-games.json is left as it was.`);
    return 1;
  }

  // The link of every giveaway: known ones from the old file, new ones asked once (a pause between requests: their limit is 10 a second).
  const given = process.env.FREE_LOCATIONS_FILE ? readJson(resolve(process.env.FREE_LOCATIONS_FILE)) : null;
  const known = new Map([...(old.games ?? []).map((g) => [String(g.id), g.storeUrl]), ...Object.entries(old.notStore ?? {})]);
  const locations = {};
  let asked = 0;
  for (const gp of items) {
    const id = String(gp?.id);
    if (known.has(id)) { locations[id] = known.get(id); continue; }
    if (given) { locations[id] = given[id] ?? null; continue; }
    if (!gp?.open_giveaway_url) continue;
    if (asked++) await sleep(s.pauseMs);
    try { locations[id] = await locationOf(gp.open_giveaway_url); } catch { locations[id] = null; }
  }

  const { file, report } = mergeFree({ old, items, locations, now, settings: s });
  const md = freeReport({ report, dry });
  console.log(md);
  console.log(`(asked where ${asked} new links lead)`);
  const reportDir = pathOf('REPORT_DIR', '../drafts/');
  mkdirSync(reportDir, { recursive: true });
  writeFileSync(resolve(reportDir, 'free-games.md'), md + '\n');
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
  if (dry) return 0;
  // the time alone never makes a new commit: the file is written only when a giveaway or its state changed
  const same = JSON.stringify({ ...old, updatedAt: null }) === JSON.stringify({ ...file, updatedAt: null });
  if (same) { console.log('Nothing changed in the giveaways.'); return 0; }
  writeFileSync(fileName, JSON.stringify(file, null, 2) + '\n');
  console.log(`Written: ${fileName}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
