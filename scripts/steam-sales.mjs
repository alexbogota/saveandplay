// Reads the dates of Steam's own sales and fests into data/steam-sales.json for the page /steam-sales/. docs/steam-sales.md.
// Daily in the workflow «Update deals» (its own step: a failure here never stops the prices). By hand: npm run steam-sales -- --dry-run
//
//   node scripts/steam-sales.mjs [--dry-run]
//
// One request to Steam's public calendar for developers (Steamworks: Upcoming Steam Events). The page is the truth: the file is written
// again from it after every good read. Settings: "steamSales" in data/deals-rules.json (enabled, source).
// For tests: STEAM_SALES_SOURCE_FILE (the page from a file), STEAM_SALES_FILE (instead of data/steam-sales.json), RULES_FILE, STEAM_SALES_NOW.
// Exit code: 0 written, 1 the page did not answer or no longer looks like the calendar: the old file stays (its checkedAt gets old, and
// the morning alarm says so: "maxSteamSalesAgeHours" in data/health.json).

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { steamSalesSettings, parseSteamEvents, looksRight } from './lib/steam-sales.mjs';

const UA = 'SaveAndPlay-steam-sales/1.0 (+https://saveandplay.com)';
const here = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const pathOf = (env, rel) => (process.env[env] ? resolve(process.env[env]) : here(rel));
const readJson = (p, fallback) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch (e) { if (fallback !== undefined) return fallback; throw e; } };

const DOC = 'Dates of Steam\'s own sales and fests, read daily by scripts/steam-sales.mjs (workflow «Update deals») from Steam\'s public calendar for developers. Do not edit: the next read writes it again. docs/steam-sales.md.';

async function fetchPage(source) {
  if (process.env.STEAM_SALES_SOURCE_FILE) return readFileSync(resolve(process.env.STEAM_SALES_SOURCE_FILE), 'utf8');
  const res = await fetch(source, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

export async function main(argv = process.argv.slice(2)) {
  const dry = argv.includes('--dry-run');
  const now = process.env.STEAM_SALES_NOW ? Date.parse(process.env.STEAM_SALES_NOW) : Date.now();
  const s = steamSalesSettings(readJson(pathOf('RULES_FILE', '../data/deals-rules.json'), {}));
  if (!s.enabled) { console.log('Steam sale dates are off ("steamSales.enabled" in data/deals-rules.json).'); return 0; }

  let events;
  let page = '';
  try {
    page = await fetchPage(s.source);
    events = parseSteamEvents(page);
  } catch (e) {
    console.log(`The Steam calendar did not answer (${e.message}): data/steam-sales.json is left as it was.`);
    return 1;
  }
  if (!looksRight(events)) {
    console.log('The Steam calendar page has no seasonal sale with dates any more (the page changed?): data/steam-sales.json is left as it was. Check scripts/lib/steam-sales.mjs.');
    // what came instead, to see it in the log of the run
    const plain = page.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const at = Math.max(0, plain.search(/[A-Za-z]+ Sale 20\d\d \|/));
    console.log(`Got ${page.length} characters, title "${page.match(/<title>([^<]*)/)?.[1]?.trim() ?? ''}", text: ${plain.slice(at, at + 600)}`);
    return 1;
  }

  const file = { _doc: DOC, checkedAt: new Date(now).toISOString(), source: s.source, events };
  for (const e of events) console.log(`- ${e.name}: ${e.tbd ? 'dates not announced' : `${e.start} – ${e.end}`}${e.cancelled ? ' (cancelled)' : ''}`);
  if (dry) { console.log(`Dry run: ${events.length} events, nothing written.`); return 0; }
  writeFileSync(pathOf('STEAM_SALES_FILE', '../data/steam-sales.json'), JSON.stringify(file, null, 2) + '\n');
  console.log(`Wrote data/steam-sales.json: ${events.length} events.`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main().then((code) => process.exit(code), (e) => { console.error(e); process.exit(1); });
