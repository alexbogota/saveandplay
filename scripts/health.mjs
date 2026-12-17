// The morning alarm: prints the section HEALTH (the checks are in scripts/lib/health.mjs, the limits in data/health.json, docs/health.md).
//   node scripts/health.mjs        (scripts/morning.mjs runs it right after loading the comments branch into drafts/)
// Read-only. It reads data/deals.json, data/deals-health.json (the last price update), data/deals-rules.json (Kinguin and the giveaways on or off),
// data/free-games.json (when the giveaways were read last), data/steam-sales.json (when the Steam sale dates were read last),
// data/accounts.json, data/health.json, drafts/posts-sent-*.json and the ready Kinguin file of saveandplay-feeds (one request; when it fails,
// the price update's record of that file is used and the line says so).
// For tests: COMMENTS_ROOT (another folder instead of this repository), HEALTH_NOW (a fixed time), HEALTH_KINGUIN_FILE (a local Kinguin file).
// Exit code 0 (the alarms are text for the chat), 1 only when data/deals.json cannot be read.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { file } from './lib/comments.mjs';
import { loadSent, publishAccounts, readAccounts } from './lib/bsky-posts.mjs';
import { mastodonAccounts } from './lib/mastodon-posts.mjs';
import { healthAlerts, healthText, dayRu } from './lib/health.mjs';

function readJson(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    if (fallback !== undefined) return fallback;
    throw new Error(`cannot read ${path}: ${e.message}`);
  }
}

// The posting accounts the silence check looks at: every account the program publishes deal posts for, on Bluesky and on Mastodon.
function postingAccounts() {
  const all = readAccounts();
  const cadence = (id) => all[id]?.cadence?.everyDays ?? 1;
  return [
    ...publishAccounts().filter((a) => a.settings.enabled).map((a) => ({ id: a.id, label: `${a.id} (@${a.handle})`, cadenceDays: cadence(a.id) })),
    ...mastodonAccounts().filter((a) => a.settings.enabled).map((a) => ({ id: `mastodon:${a.id}`, label: `Mastodon ${a.id} (@${a.handle})`, cadenceDays: cadence(a.id) })),
  ];
}

async function kinguinState(rules, report) {
  const k = rules.kinguin;
  if (!k?.enabled) return { enabled: false };
  const record = { enabled: true, generatedAt: report?.kinguin?.generatedAt ?? null, inFile: report?.kinguin?.inFile ?? null, from: 'record' };
  try {
    let f;
    if (process.env.HEALTH_KINGUIN_FILE) f = readJson(process.env.HEALTH_KINGUIN_FILE);
    else {
      const res = await fetch(k.source, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      f = await res.json();
    }
    return { enabled: true, generatedAt: f?.generatedAt ?? null, inFile: Array.isArray(f?.deals) ? f.deals.length : null, from: 'live' };
  } catch {
    return record;
  }
}

export async function health() {
  const now = process.env.HEALTH_NOW ? Date.parse(process.env.HEALTH_NOW) : Date.now();
  const raw = readJson(file('data', 'deals.json'));
  const deals = Array.isArray(raw) ? raw : raw.deals ?? [];
  const report = readJson(file('data', 'deals-health.json'), null);
  const rules = readJson(file('data', 'deals-rules.json'), {});
  const settings = readJson(file('data', 'health.json'), {});
  const kinguin = await kinguinState(rules, report);
  const free = { enabled: rules.free?.enabled === true, checkedAt: readJson(file('data', 'free-games.json'), {})?.checkedAt ?? null };
  const steamSales = { enabled: rules.steamSales?.enabled === true, checkedAt: readJson(file('data', 'steam-sales.json'), {})?.checkedAt ?? null };
  const watch = { enabled: rules.watchSteam?.enabled === true && (rules.watchSteam?.games ?? []).length > 0, games: readJson(file('data', 'watch-steam.json'), {})?.games ?? {} };
  for (const g of rules.watchSteam?.games ?? []) if (watch.enabled && !watch.games[g.id]) watch.games[g.id] = { title: g.title, page: g.page, found: null, checkedAt: null };
  const dir = file('drafts');
  const loaded = existsSync(dir) && readdirSync(dir).some((n) => n.startsWith('posts-sent-') && n.endsWith('.json'));
  const sent = loaded ? loadSent() : null;
  const alerts = healthAlerts({ now, deals, report, kinguin, free, steamSales, watch, sent, accounts: postingAccounts(), settings });
  const notes = [
    `checked: ${deals.length} deals on the site; last price update ${report?.ranAt ? `${report.ranAt.slice(0, 16).replace('T', ' ')} UTC` : 'unknown'}; ` +
      (kinguin.enabled ? `Kinguin file of ${kinguin.generatedAt ? dayRu(kinguin.generatedAt) : '?'} (${kinguin.from === 'live' ? 'read now' : 'from the update record'}), ${kinguin.inFile ?? '?'} games; ` : 'Kinguin off; ') +
      (free.enabled ? `giveaways read ${free.checkedAt ? dayRu(free.checkedAt) : 'never'}; ` : '') +
      (steamSales.enabled ? `Steam sale dates read ${steamSales.checkedAt ? dayRu(steamSales.checkedAt) : 'never'}; ` : '') +
      (watch.enabled ? `watch list: ${Object.values(watch.games).map((g) => `${g.title} ${g.found ? 'ON STEAM' : 'not on Steam'}`).join(', ')}; ` : '') +
      (sent ? `${sent.length} sent-post records` : 'NO sent-post records in drafts/ (repeats and silence not checked: run bash scripts/comments-branch.sh load first)'),
  ];
  return healthText(alerts, { notes });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(await health());
  } catch (e) {
    console.log(`HEALTH: the check could not run: ${e.message}`);
    process.exit(1);
  }
}
