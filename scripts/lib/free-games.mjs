// Free games (giveaways) of the official stores: Epic Games Store, Steam, GOG (decided 16 Dec 2026, docs/free-games.md).
// Source: the GamerPower API (https://www.gamerpower.com/api-read, read 16 Dec 2026): free for personal and commercial use, with attribution
// and an active link to GamerPower.com where the data is shown; at most 10 requests a second; the data may not be sold or claimed as our own.
// Only giveaways whose link leads straight to a game page of an official store are kept: no key sites and no sign-up giveaways
// (Alienware Arena, IndieGala freebies, Stove, itch.io). The reader claims the game on the store page; we add no affiliate link.
//
// Pure functions. scripts/free-games.mjs fetches and writes data/free-games.json; the site shows /free/ and /free/<slug>/ (src/lib/free-games.ts);
// scripts/lib/free-posts.mjs makes the Bluesky posts.

import { slug } from './deal-paths.mjs';

export const FREE_DEFAULTS = {
  enabled: false,
  source: 'https://www.gamerpower.com/api/giveaways?platform=pc&type=game&sort-by=date',
  // host of the store -> its name and the part of the address every game page has (a link to the home page of a store is not a giveaway)
  stores: {
    'store.epicgames.com': { name: 'Epic Games Store', page: '/p/' },
    'store.steampowered.com': { name: 'Steam', page: '/app/' },
    'www.gog.com': { name: 'GOG', page: '/game/' },
  },
  keepEndedDays: 30, // an ended giveaway keeps its page this long (old posts link to it), with "This giveaway has ended"
  pauseMs: 300,      // between two requests to GamerPower (their limit is 10 a second)
};

export const freeSettings = (rules) => ({ ...FREE_DEFAULTS, ...(rules?.free ?? {}) });

const STORE_WORDS = '\\((?:epic games(?: store)?|steam|gog(?:\\.com)?|pc|itch\\.?io|indiegala|stove|drm-free|ubisoft(?: connect)?|ea app|origin|prime gaming|amazon)\\)';

// "Courier of the Dead (Epic Games) Giveaway" -> "Courier of the Dead"; "Dwarven Realms (Steam) Key Giveaway" -> "Dwarven Realms"
export function cleanTitle(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/\s+(?:key\s+)?giveaway$/i, '')
    .replace(new RegExp(`\\s*${STORE_WORDS}$`, 'i'), '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Where the giveaway link leads -> { store, url } when it is a game page of an official store (the address without ? and #), else null.
export function storeOf(location, stores = FREE_DEFAULTS.stores) {
  let u;
  try { u = new URL(location); } catch { return null; }
  const s = stores[u.hostname];
  if (u.protocol !== 'https:' || !s || !u.pathname.includes(s.page)) return null;
  return { store: s.name, url: `${u.origin}${u.pathname}` };
}

const hostOf = (location) => { try { return new URL(location).hostname; } catch { return 'no address'; } };

// "2027-01-03 23:59:00" -> "2027-01-03"; "N/A" -> null. GamerPower gives the day right; the hour is often a placeholder, so only the day is kept.
export const endsOnOf = (s) => String(s ?? '').match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
const isoOf = (s) => { const t = Date.parse(`${String(s ?? '').replace(' ', 'T')}Z`); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const https = (u) => (/^https:\/\//.test(String(u ?? '')) ? String(u) : null);

// One API item as our record (the store page is already known). null = not a PC game giveaway.
export function toGame(gp, where) {
  const title = cleanTitle(gp?.title);
  if (!title || gp?.type !== 'Game' || !/\bPC\b/.test(String(gp?.platforms ?? ''))) return null;
  return {
    id: gp.id,
    slug: slug(title),
    title,
    store: where.store,
    storeUrl: where.url,
    image: https(gp.image) ?? https(gp.thumbnail),
    endsOn: endsOnOf(gp.end_date),
    publishedAt: isoOf(gp.published_date),
    gamerpowerUrl: https(gp.gamerpower_url),
  };
}

// A giveaway counts as running on the day `today` (YYYY-MM-DD, UTC) when it has not ended and its last day has not passed.
export const isRunning = (g, today) => !g.endedAt && (!g.endsOn || g.endsOn >= today);

// The new file from the old one and today's answer of the API.
// items: the API answer; locations: { id: where its link leads } for every item (from the old file or asked now).
// Returns { file, report }. An ended giveaway (not in the answer any more, or its last day passed) keeps its page keepEndedDays days.
export function mergeFree({ old, items, locations, now, settings }) {
  const s = { ...FREE_DEFAULTS, ...settings };
  const nowIso = new Date(now).toISOString();
  const today = nowIso.slice(0, 10);
  const before = new Map((old?.games ?? []).map((g) => [g.id, g]));
  const report = { running: [], added: [], ended: [], dropped: [], skipped: {} };
  const fresh = [];
  const seen = {}; // id -> host, for the items that are not an official store page (not asked again tomorrow)
  for (const gp of Array.isArray(items) ? items : []) {
    const loc = locations[gp?.id];
    const where = loc ? storeOf(loc, s.stores) : null;
    if (!where) {
      const host = loc ? hostOf(loc) : 'link not read';
      if (loc) seen[gp.id] = loc;
      report.skipped[host] = (report.skipped[host] ?? 0) + 1;
      continue;
    }
    const g = toGame(gp, where);
    if (!g) { report.skipped['not a PC game'] = (report.skipped['not a PC game'] ?? 0) + 1; continue; }
    const was = before.get(g.id);
    fresh.push({ ...g, slug: was?.slug ?? g.slug, firstSeenAt: was?.firstSeenAt ?? nowIso });
    if (!was) report.added.push(`${g.title} (${g.store})`);
  }
  const ids = new Set(fresh.map((g) => g.id));
  const kept = [];
  for (const g of old?.games ?? []) {
    if (ids.has(g.id)) continue;
    const endedAt = g.endedAt ?? nowIso;
    if (!g.endedAt) report.ended.push(`${g.title} (${g.store})`);
    if (now - Date.parse(endedAt) > s.keepEndedDays * 864e5) { report.dropped.push(g.title); continue; }
    kept.push({ ...g, endedAt });
  }
  // a giveaway whose last day has passed but is still in the answer counts as ended too
  for (const g of fresh) if (g.endsOn && g.endsOn < today) g.endedAt = before.get(g.id)?.endedAt ?? nowIso;
  // one page per game: a second giveaway of the same title (another store) gets the store in its address; an address once given never changes
  const taken = new Set(kept.map((g) => g.slug));
  for (const g of fresh) {
    if (before.has(g.id)) { taken.add(g.slug); continue; }
    if (taken.has(g.slug)) g.slug = slug(`${g.title} ${g.store}`);
    taken.add(g.slug);
  }
  const games = [
    ...fresh.filter((g) => !g.endedAt).sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt))),
    ...[...fresh.filter((g) => g.endedAt), ...kept].sort((a, b) => String(b.endedAt).localeCompare(String(a.endedAt))),
  ];
  report.running = games.filter((g) => isRunning(g, today)).map((g) => `${g.title} (${g.store}${g.endsOn ? `, until ${g.endsOn}` : ''})`);
  return {
    file: {
      _doc: 'Written by scripts/free-games.mjs (workflow «Update deals»), never by hand. Giveaways of the official stores only, from GamerPower (attribution with a link on every page that shows them). docs/free-games.md',
      checkedAt: nowIso, // the time of the last good read (the morning alarm looks at it)
      source: 'https://www.gamerpower.com',
      games,
      notStore: seen,
    },
    report,
  };
}

// The report for the run page (Summary), in Russian like the other reports of the workflow.
export function freeReport({ report, dry }) {
  const L = [`## Бесплатные игры (Epic, Steam, GOG)${dry ? ' (пробный запуск, ничего не записано)' : ''}`, ''];
  L.push(`Идут сейчас: ${report.running.length}.`, ...report.running.map((x) => `- ${x}`), '');
  if (report.added.length) L.push(`Новые (${report.added.length}):`, ...report.added.map((x) => `- ${x}`), '');
  if (report.ended.length) L.push(`Закончились (${report.ended.length}):`, ...report.ended.map((x) => `- ${x}`), '');
  if (report.dropped.length) L.push(`Страницы убраны (закончились больше месяца назад): ${report.dropped.join(', ')}`, '');
  const sk = Object.entries(report.skipped);
  if (sk.length) L.push(`Не взяты (ведут не на страницу игры в официальном магазине): ${sk.map(([h, n]) => `${h} ${n}`).join(', ')}.`, '');
  return L.join('\n');
}
