// Updates data/deals.json by itself: fresh prices, ended sales removed, new good deals added.
//
//   npm run update-deals                  on your computer (changes data/deals.json and data/history.json)
//   npm run update-deals -- --dry-run     only shows what would change, writes nothing
//   GitHub -> Actions -> "Update deals"   every morning by itself, or press Run workflow
//
// What it does, store by store:
//   IndieGala  runs scripts/indiegala-candidates.mjs (IndieGala's own sale feed + the rules from that script:
//              known publisher, 60%+ off, Steam reviews) and takes its list as the new IndieGala deals. A slow feed page is asked again;
//              when a page never answers, the games of the other pages are used and the old entries stay (until dropOlderThanHours).
//   Stores with a feed (Gamesporium)  the same way as Kinguin below: a small ready list of saveandplay-feeds, settings in "feedStores" of
//              data/deals-rules.json. One block = one store. They run before Kinguin.
//   GOG        asks GOG's open catalog for the current price of every GOG game already in deals.json
//              (the sale is over -> the game is removed), reads the sale end date from the game's page,
//              then adds up to a few new best-selling discounted games that pass the quality rules in data/deals-rules.json
//              (enough GOG reviews, and the same Steam check as for IndieGala).
//   Kinguin    reads the small ready list data/kinguin.json of the PUBLIC repo saveandplay-feeds (that repo reads the big Kinguin feed
//              and compares every key with the current Steam price; the address is in data/deals-rules.json). Here the list is checked
//              again with our own rules (scripts/lib/kinguin.mjs) and only a few games a day are added (maxNew, maxTotal).
//              Runs after GOG and IndieGala, so a game that they already sell is not shown from Kinguin.
//   Loaded     reads the small file data/loaded.json (name, price, address of PC Steam keys), written once a day by scripts/loaded-fetch.mjs from
//              the deals page of Loaded. Every game is matched with Steam by the exact name; the key is shown only when it is cheaper than the
//              CURRENT Steam price by minSavings %. Rules: scripts/lib/loaded.mjs. Switched on by "loaded.enabled" in data/deals-rules.json. Runs last.
// Then: games listed in "exclude" are removed, a price nobody checked for dropOlderThanHours is removed (we show nothing
// rather than an old price), one price snapshot per deal per day goes to data/history.json.
// Covers (the "image" field) are filled by "npm run covers", the GitHub workflow runs it after this program.
//
// Safe by design: if a store does not answer, its old entries are left as they were (and disappear after
// dropOlderThanHours). Prices are never guessed. Nothing is published.
//
// For tests: DEALS_FILE, HISTORY_FILE, RULES_FILE, ACCOUNTS_FILE, REPORT_DIR, INDIEGALA_SCRIPT, INDIEGALA_OUT,
// STEAM_MOCK_FILE, UPDATE_NOW, FEED_TIMEOUT_MS, FEED_PAUSE_MS, GOG_CATALOG_URL, GOG_PAGE_ORIGIN, KINGUIN_FILE (a local copy of kinguin.json), FEED_STORES_DIR (a folder with <store>.json files), INDIEGALA_INFO, LOADED_FILE (a local copy of loaded.json).

import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { appendFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { makeClient, lookup, topDiscounted, endDate } from './lib/gog.mjs';
import { updateKinguin, updateFeedStore } from './lib/kinguin.mjs';
import { verdict } from './lib/indiegala-feed.mjs';
import { updateLoaded, affiliateLink as loadedLink } from './lib/loaded.mjs';
import { gogFacts, nicheMiss } from './lib/facts.mjs';

const UA = 'SaveAndPlay-prices/1.0 (+https://saveandplay.com)';
const HOUR = 3600e3;
const INDIEGALA_TIMEOUT = 40 * 60e3;

// ---------- small helpers ----------

const path = (envName, rel) => (process.env[envName] ? resolve(process.env[envName]) : fileURLToPath(new URL(rel, import.meta.url)));
const readJson = async (file, fallback) => {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (e) {
    if (fallback !== undefined && e.code === 'ENOENT') return fallback;
    throw new Error(`Не удалось прочитать ${file}: ${e.message}`);
  }
};
const money = (n) => `$${Number(n).toFixed(2)}`;

export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); // same as src/lib/deals.ts
export const dealId = (d) => slug(`${d.store}-${d.title}`);
export const gogSlug = (url) => url?.match(/gog\.com\/(?:[a-z]{2}\/)?game\/([a-z0-9_]+)/i)?.[1]?.toLowerCase() ?? null;

// Why a deal cannot be shown, or '' when it is fine.
export function problem(d) {
  if (!d || typeof d.title !== 'string' || !d.title || typeof d.store !== 'string' || typeof d.url !== 'string') return 'нет названия, магазина или адреса';
  if (![d.price, d.was, d.discountPct].every(Number.isFinite)) return 'цена или скидка не число';
  if (!(d.price > 0 && d.price < d.was)) return 'цена не меньше старой цены';
  if (Math.abs(Math.round((1 - d.price / d.was) * 100) - d.discountPct) > 2) return 'скидка не сходится с ценами';
  if (!d.checkedAt || Number.isNaN(Date.parse(d.checkedAt))) return 'нет даты проверки';
  return '';
}

// ---------- IndieGala ----------

// The new list of IndieGala deals replaces the old one; covers already found are kept.
// partial = some pages of the feed did not answer: a game that is not in the new list may be on them, so its old entry stays
// (with its old checkedAt: tidy() removes it when the price gets too old).
export function mergeIndieGala(deals, fresh, { partial = false } = {}) {
  const old = deals.filter((d) => d.store === 'IndieGala');
  const byUrl = new Map(old.map((d) => [d.url, d]));
  const bySteam = new Map(old.filter((d) => d.steamId).map((d) => [d.steamId, d]));
  const next = fresh.map((f) => {
    const prev = byUrl.get(f.url) ?? bySteam.get(f.steamId);
    return prev?.image && !f.image ? { ...f, image: prev.image } : f;
  });
  const nextUrls = new Set(next.map((d) => d.url));
  const nextSteam = new Set(next.map((d) => d.steamId).filter(Boolean));
  const kept = partial ? old.filter((o) => !nextUrls.has(o.url) && !nextSteam.has(o.steamId)) : [];
  return {
    deals: [...deals.filter((d) => d.store !== 'IndieGala'), ...next, ...kept],
    added: next.filter((n) => !byUrl.has(n.url)).map((d) => d.title),
    dropped: old.filter((o) => !nextUrls.has(o.url) && !kept.includes(o)).map((d) => d.title),
    kept: kept.map((d) => d.title),
    refreshed: next.filter((n) => byUrl.has(n.url)).length,
  };
}

// The reason a child program failed, in one short line for the report: the error lines it printed
// ("Error: Feed page 1: HTTP 403", "[cause]: ...") and the last thing it said before stopping.
export function whyFailed(said, complained) {
  const lines = complained.split('\n').map((l) => l.trim()).filter(Boolean);
  const errors = lines.filter((l) => /^(\w*Error\b(?!\.)|DOMException\b|\[cause\]|Caused by|code:)/.test(l)).slice(0, 3);
  const reason = (errors.length ? errors : lines.slice(-2)).join(' | ');
  const last = said.split('\n').map((l) => l.trim()).filter(Boolean).pop();
  return [reason && `Причина: ${reason.slice(0, 300)}`, last && `Последняя строка перед остановкой: ${last.slice(0, 160)}`].filter(Boolean).join('. ') || 'Программа ничего не написала.';
}

async function runIndieGala() {
  const script = process.env.INDIEGALA_SCRIPT ? resolve(process.env.INDIEGALA_SCRIPT) : fileURLToPath(new URL('./indiegala-candidates.mjs', import.meta.url));
  const out = path('INDIEGALA_OUT', '../drafts/indiegala.json');
  const infoFile = path('INDIEGALA_INFO', '../drafts/indiegala-info.json');
  await rm(out, { force: true }); // an old file must never be mistaken for a new answer
  await rm(infoFile, { force: true });
  // Its output still goes to the log, and we keep a copy so the report can say WHY it failed.
  let said = '';
  let complained = '';
  const code = await new Promise((done) => {
    const child = spawn(process.execPath, [script], { stdio: ['ignore', 'pipe', 'pipe'], cwd: fileURLToPath(new URL('..', import.meta.url)) });
    const timer = setTimeout(() => child.kill(), INDIEGALA_TIMEOUT);
    child.stdout.on('data', (b) => ((said = (said + b).slice(-4000)), process.stdout.write(b)));
    child.stderr.on('data', (b) => ((complained = (complained + b).slice(-4000)), process.stderr.write(b)));
    child.on('close', (c) => (clearTimeout(timer), done(c)));
    child.on('error', () => (clearTimeout(timer), done(-1)));
  });
  if (code !== 0) throw new Error(`программа IndieGala закончилась с ошибкой (код ${code}). ${whyFailed(said, complained)}`);
  const list = JSON.parse(await readFile(out, 'utf8'));
  if (!Array.isArray(list)) throw new Error('программа IndieGala не записала список игр: старые записи оставлены');
  const v = verdict(await readJson(infoFile));
  if (v.error) throw new Error(v.error);
  return { list, notes: v.notes, partial: v.partial };
}

// ---------- GOG ----------

export const isExcluded = (rules, d) => (rules.exclude ?? []).some((x) => d.url?.includes(x) || d.title?.toLowerCase() === String(x).toLowerCase());

// get = polite fetcher, steam = (title) => info | null, link = (url) => affiliate link
// niches = [{ select, minDiscount }] of the niche accounts that sell GOG games (Cozy, Retro, ...), taken from data/accounts.json by main().
export async function updateGog({ deals, rules, now, get, steam, link, niches = [] }) {
  const g = rules.gog;
  const s = rules.steam;
  const nowIso = new Date(now).toISOString();
  const out = { refreshed: [], dropped: [], unknown: [], added: [], addedNiche: [], skippedNiche: { notNiche: 0, notOnSteam: 0, fewReviews: 0, lowScore: 0, adult: 0, steamError: 0 }, skipped: { notOnSteam: 0, fewReviews: 0, lowScore: 0, adult: 0, steamError: 0 }, problems: [], answered: 0, found: 0 };
  const existing = deals.filter((d) => d.store === 'GOG');
  const result = [];

  for (const d of existing) {
    const id = gogSlug(d.url);
    if (!id) {
      result.push(d);
      out.unknown.push(`${d.title}: в адресе нет названия игры GOG`);
      continue;
    }
    const r = await lookup(get, d.title, id);
    if (r.error) {
      result.push(d);
      out.problems.push(`${d.title}: ${r.error}`);
      continue;
    }
    out.answered++;
    if (!r.product) {
      result.push(d);
      out.unknown.push(`${d.title}: каталог такую игру не нашёл, запись оставлена`);
      continue;
    }
    const p = r.product;
    if (p.pct < g.keepMinDiscount) {
      out.dropped.push(`${d.title} (скидка ${p.pct}%)`);
      continue;
    }
    const end = await endDate(get, d.url, now);
    if (end.error) out.problems.push(`${d.title}: страница игры не открылась (${end.error})`);
    const next = { ...d, was: p.base, price: p.final, discountPct: p.pct, checkedAt: nowIso, ...(link ? { affiliateUrl: link(d.url) } : {}) };
    if (end.iso) next.endsAt = end.iso;
    else if (!(d.endsAt && Date.parse(d.endsAt) > now)) delete next.endsAt;
    if (!end.error && !end.iso) out.problems.push(`${d.title}: на странице игры нет даты конца акции`);
    out.refreshed.push(p.final !== d.price ? `${d.title}: ${money(d.price)} → ${money(p.final)}` : `${d.title}: без изменений`);
    result.push(next);
  }

  // New games: best sellers on sale that pass the rules, then the Steam check.
  const room = Math.min(g.maxNew, Math.max(0, g.maxTotal - result.filter((d) => d.status !== 'gog-niche').length)); // niche games have their own limit
  const nz = rules.gogNiche;
  const nicheOn = !!(nz?.enabled && niches.length && steam && nz.catalogPages > 0);
  let catalog = null; // the best sellers on sale, read once for both the general and the niche pass
  if ((room > 0 && g.catalogPages > 0 && steam) || nicheOn) {
    catalog = await topDiscounted(get, Math.max(g.catalogPages, nicheOn ? nz.catalogPages : 0));
    out.problems.push(...catalog.problems);
    out.found = catalog.products.length;
  }
  if (room > 0 && g.catalogPages > 0 && steam) {
    const products = catalog.products.slice(0, g.catalogPages * 48);
    const have = new Set(existing.map((d) => gogSlug(d.url)));
    const pool = products
      .filter((p) => !have.has(p.slug) && !isExcluded(rules, { url: p.url, title: p.title }))
      .filter((p) => p.pct >= g.minDiscount && p.base >= g.minBase && p.reviews >= g.minReviews && p.rating >= g.minRating)
      .sort((a, b) => b.base - b.final - (a.base - a.final));
    const perPublisher = {};
    let checked = 0;
    for (const p of pool) {
      if (out.added.length >= room || checked >= g.maxChecked) break;
      if ((perPublisher[p.publisher] ?? 0) >= g.maxPerPublisher) continue;
      checked++;
      let info = null;
      try {
        info = await steam(p.title);
      } catch {
        out.skipped.steamError++;
        continue;
      }
      const why = !info ? 'notOnSteam' : info.total < s.minReviews ? 'fewReviews' : info.pct < s.minPositive ? 'lowScore' : info.descriptors?.some((x) => s.adultFlags.includes(x)) ? 'adult' : '';
      if (why) {
        out.skipped[why]++;
        continue;
      }
      const end = await endDate(get, p.url, now);
      const deal = {
        store: 'GOG',
        title: p.title.replace(/[™®©]/g, '').trim(),
        currency: 'USD',
        was: p.base,
        price: p.final,
        discountPct: p.pct,
        url: p.url,
        image: '',
        status: 'gog-catalog',
        checkedAt: nowIso,
        ...(end.iso ? { endsAt: end.iso } : {}),
        ...(link ? { affiliateUrl: link(p.url) } : {}),
        steamId: info.appid,
      };
      perPublisher[p.publisher] = (perPublisher[p.publisher] ?? 0) + 1;
      out.added.push(`${deal.title}: ${money(p.final)} (−${p.pct}%)`);
      result.push(deal);
    }
  }
  // Niche pass: older / quieter games that the niche accounts (Cozy, Retro, ...) can post but the general quality rules above never let in.
  // Looser numbers (gogNiche in data/deals-rules.json), a deeper look into the catalog, and the game must fit the select rule of at least one niche account.
  if (nicheOn) {
    const today = nowIso.slice(0, 10);
    const ns = { ...s, ...(nz.steam ?? {}) };
    const have = new Set(result.map((d) => gogSlug(d.url)));
    const room2 = Math.min(nz.maxNew, Math.max(0, nz.maxTotal - result.filter((d) => d.status === 'gog-niche').length));
    const pool = catalog.products
      .filter((p) => p.raw && !have.has(p.slug) && !isExcluded(rules, { url: p.url, title: p.title }))
      .filter((p) => p.base >= nz.minBase && p.reviews >= nz.minReviews && p.rating >= nz.minRating)
      .filter((p) => {
        const facts = gogFacts(p.raw, today);
        const fits = niches.some((n) => p.pct >= n.minDiscount && !nicheMiss(facts, n.select));
        if (!fits) out.skippedNiche.notNiche++;
        return fits;
      })
      .sort((a, b) => b.pct - a.pct || b.reviews - a.reviews);
    let checked = 0;
    for (const p of pool) {
      if (out.addedNiche.length >= room2 || checked >= nz.maxChecked) break;
      checked++;
      let info = null;
      try {
        info = await steam(p.title);
      } catch {
        out.skippedNiche.steamError++;
        continue;
      }
      const why = !info ? 'notOnSteam' : info.total < ns.minReviews ? 'fewReviews' : info.pct < ns.minPositive ? 'lowScore' : info.descriptors?.some((x) => ns.adultFlags.includes(x)) ? 'adult' : '';
      if (why) {
        out.skippedNiche[why]++;
        continue;
      }
      const end = await endDate(get, p.url, now);
      result.push({
        store: 'GOG',
        title: p.title.replace(/[™®©]/g, '').trim(),
        currency: 'USD',
        was: p.base,
        price: p.final,
        discountPct: p.pct,
        url: p.url,
        image: '',
        status: 'gog-niche',
        checkedAt: nowIso,
        ...(end.iso ? { endsAt: end.iso } : {}),
        ...(link ? { affiliateUrl: link(p.url) } : {}),
        steamId: info.appid,
      });
      out.addedNiche.push(`${p.title.replace(/[™®©]/g, '').trim()}: ${money(p.final)} (−${p.pct}%)`);
    }
  }
  const ok = out.answered > 0 || out.found > 0 || existing.length === 0;
  return { deals: [...result, ...deals.filter((d) => d.store !== 'GOG')], out, ok };
}

// ---------- Kinguin ----------

// The ready list from the public repo (or a local file for tests). Three tries, then an error: the old entries stay as they were.
async function loadList(k, localFile) {
  if (localFile) return readJson(resolve(localFile));
  let last;
  for (let i = 1; i <= 3; i++) {
    try {
      const res = await fetch(k.source, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      last = e;
      if (i < 3) await new Promise((done) => setTimeout(done, 2000 * i));
    }
  }
  throw new Error(`файл ${k.source} не открылся: ${last.message}`);
}

// ---------- other stores with a ready list ----------

// The settings of the stores: "feedStores" of the rules, without the explanation.
export const feedStoresOf = (rules) => Object.entries(rules.feedStores ?? {}).filter(([, k]) => k && typeof k === 'object' && k.enabled);

// ---------- Loaded ----------

// The small file written by scripts/loaded-fetch.mjs (or a local file for tests).
async function loadLoaded(k) {
  return readJson(process.env.LOADED_FILE ? resolve(process.env.LOADED_FILE) : fileURLToPath(new URL(`../${k.file}`, import.meta.url)));
}

// Steam lookups for the title and the price (the tests give a mock file: titles -> info, "price:<appid>" -> dollars).
let steamTools;
async function getSteam() {
  if (steamTools) return steamTools;
  if (process.env.STEAM_MOCK_FILE) {
    const mock = await readJson(resolve(process.env.STEAM_MOCK_FILE));
    steamTools = { steam: async (title) => (title in mock ? mock[title] : null), steamPrice: async (appid) => mock[`price:${appid}`] ?? null };
  } else {
    const { steamInfo, steamPriceUsd } = await import('./steam.mjs');
    steamTools = { steam: (title) => steamInfo(title), steamPrice: (appid) => steamPriceUsd(appid) };
  }
  return steamTools;
}

// ---------- clean-up and history ----------

// Final checks on the whole list. Returns the list and what was removed.
export function tidy(deals, rules, now) {
  const removed = { excluded: [], invalid: [], stale: [] };
  const kept = [];
  for (const d of deals) {
    const why = problem(d);
    if (isExcluded(rules, d)) removed.excluded.push(d.title);
    else if (why) removed.invalid.push(`${d.title}: ${why}`);
    else if (now - Date.parse(d.checkedAt) > rules.dropOlderThanHours * HOUR) removed.stale.push(`${d.title} (${d.store}), цена проверена ${d.checkedAt.slice(0, 10)}`);
    else kept.push(d);
  }
  const rank = (d) => ['GOG', 'IndieGala'].indexOf(d.store) + 1 || 99;
  return { deals: kept.map((d, i) => [d, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]), removed };
}

// One price snapshot per deal per day (a second run on the same day only refreshes today's line). Same format as scripts/make-drafts.mjs.
export function snapshot(history, deals, today) {
  for (const d of deals) {
    const rows = (history[dealId(d)] ??= []);
    const row = { date: today, price: d.price, was: d.was };
    if (rows.at(-1)?.date === today) rows[rows.length - 1] = row;
    else rows.push(row);
  }
  return history;
}

// ---------- the health file ----------

// What the morning check needs to know about this run (scripts/health.mjs, section HEALTH of scripts/morning.mjs).
// Saved next to data/deals.json as deals-health.json and committed with it by the workflow. Only facts, no verdicts:
// the limits live in data/health.json, so they can change without a new run.
export function healthOf({ now, deals, gog, kinguinFile, errors }) {
  const byStore = {};
  for (const d of deals) byStore[d.store] = (byStore[d.store] ?? 0) + 1;
  const sum = (o, leave = []) => Object.entries(o ?? {}).reduce((n, [k, v]) => (leave.includes(k) ? n : n + (Number(v) || 0)), 0);
  const o = gog?.out;
  return {
    ranAt: new Date(now).toISOString(),
    deals: deals.length,
    byStore,
    errors,
    // new games asked in Steam (main and niche pass) and how many of them got no answer
    steam: o ? { checked: o.added.length + sum(o.skipped) + o.addedNiche.length + sum(o.skippedNiche, ['notNiche']), noAnswer: (o.skipped.steamError ?? 0) + (o.skippedNiche.steamError ?? 0) } : null,
    kinguin: kinguinFile ? { generatedAt: kinguinFile.generatedAt ?? null, inFile: Array.isArray(kinguinFile.deals) ? kinguinFile.deals.length : null } : null,
  };
}

// ---------- the report ----------

export function report({ now, dry, before, after, ig, gog, kg, fs = [], ld, removed, errors }) {
  const L = [];
  const list = (title, items) => items.length && L.push(`${title} (${items.length}):`, ...items.map((i) => `- ${i}`), '');
  L.push(`# Обновление цен, ${new Date(now).toISOString().slice(0, 16).replace('T', ' ')} UTC${dry ? ' (пробный запуск, ничего не записано)' : ''}`, '');
  L.push(`Было записей: ${before}, стало: ${after}.`, '');
  if (errors.length) list('Ошибки', errors);
  if (ig) {
    L.push(`## IndieGala: обновлено ${ig.refreshed}, добавлено ${ig.added.length}, убрано ${ig.dropped.length}`, '');
    list('Добавлены', ig.added);
    list('Убраны (акция кончилась или игра больше не проходит правила)', ig.dropped);
    list('Оставлены со старой ценой (часть ленты не ответила)', ig.kept ?? []);
    list('Замечания', ig.notes ?? []);
  }
  if (gog) {
    const o = gog.out;
    L.push(`## GOG: обновлено ${o.refreshed.length}, добавлено ${o.added.length}, убрано ${o.dropped.length}`, '');
    list('Новые', o.added);
    if (o.addedNiche.length || o.skippedNiche.notNiche) {
      list('Новые для ниш (Cozy, Retro)', o.addedNiche);
      L.push(`Отбор для ниш: не подошли по жанру/году ${o.skippedNiche.notNiche}, не прошли проверку Steam ${o.skippedNiche.notOnSteam + o.skippedNiche.fewReviews + o.skippedNiche.lowScore + o.skippedNiche.adult}`, '');
    }
    list('Убраны (акция кончилась)', o.dropped);
    list('Цены', o.refreshed);
    list('Не удалось уточнить', [...o.unknown, ...o.problems]);
    const sk = o.skipped;
    L.push(`Новые игры не прошли проверку Steam: нет в Steam ${sk.notOnSteam}, мало отзывов ${sk.fewReviews}, низкая оценка ${sk.lowScore}, взрослый контент ${sk.adult}, Steam не ответил ${sk.steamError}. Найдено скидок в каталоге: ${o.found}.`, '');
  }
  for (const { store, out: o } of [...fs, ...(kg ? [{ store: 'Kinguin', out: kg.out }] : [])]) {
    L.push(`## ${store}: обновлено ${o.refreshed.length}, добавлено ${o.added.length}, убрано ${o.dropped.length}`, '');
    list('Новые', o.added);
    list('Убраны', o.dropped);
    list('Цены', o.refreshed);
    list('Замечания', o.problems);
    const sk = o.skipped;
    L.push(`В файле ${o.inFile} игр (ему ${o.fileAgeHours} ч), прошли наши правила ${o.valid}. Не прошли: запись повреждена ${sk.invalid}, скидка к Steam вне границ ${sk.savings}, мало отзывов ${sk.fewReviews}, низкая оценка ${sk.lowScore}, нет региона ${sk.noRegion}, ссылка не прошла проверку ${sk.badLink}, в списке exclude ${sk.excluded}, игру уже продаёт обычный магазин ${sk.officialHasIt}, повтор ${sk.duplicate}.`, '');
  }
  if (ld) {
    const o = ld.out;
    L.push(`## Loaded: обновлено ${o.refreshed.length}, добавлено ${o.added.length}, убрано ${o.dropped.length}`, '');
    list('Новые', o.added);
    list('Убраны', o.dropped);
    list('Цены', o.refreshed);
    list('Замечания', o.problems);
    const sk = o.skipped;
    L.push(`В файле ${o.inFile} игр (ему ${o.fileAgeHours} ч), проверено в Steam ${o.checked}, прошли наши правила ${o.valid}. Не прошли: запись повреждена ${sk.invalid}, ссылка не прошла проверку ${sk.badLink}, нет в Steam ${sk.notOnSteam}, название не совпало точно ${sk.notSameName}, мало отзывов ${sk.fewReviews}, низкая оценка ${sk.lowScore}, взрослый контент ${sk.adult}, игру уже продаёт обычный магазин ${sk.officialHasIt}, нет цены Steam ${sk.noSteamPrice}, ключ не дешевле Steam на нужную долю ${sk.notCheaper}, слишком дёшево (подозрительно) ${sk.tooGood}, в списке exclude ${sk.excluded}, Steam не ответил ${sk.steamError}, повтор ${sk.duplicate}, не успели проверить (лимит за запуск) ${sk.notChecked}.`, '');
  }
  list('Убрано как исключённое (data/deals-rules.json)', removed.excluded);
  list('Убрано как некорректное', removed.invalid);
  list('Убрано: цену слишком давно не проверяли', removed.stale);
  return L.join('\n');
}

// ---------- run ----------

async function main() {
  const now = process.env.UPDATE_NOW ? Date.parse(process.env.UPDATE_NOW) : Date.now();
  const dry = process.argv.includes('--dry-run');
  const dealsFile = path('DEALS_FILE', '../data/deals.json');
  const historyFile = path('HISTORY_FILE', '../data/history.json');
  const healthFile = process.env.HEALTH_FILE ? resolve(process.env.HEALTH_FILE) : resolve(dirname(dealsFile), 'deals-health.json');
  const rules = await readJson(path('RULES_FILE', '../data/deals-rules.json'));
  const accounts = await readJson(path('ACCOUNTS_FILE', '../data/accounts.json'), {});
  const original = await readJson(dealsFile);
  const history = await readJson(historyFile, {});
  const today = new Date(now).toISOString().slice(0, 10);
  const nowIso = new Date(now).toISOString();

  let deals = structuredClone(original);
  const errors = [];
  let ig = null;
  let gog = null;
  let kg = null;
  const fs = [];
  let ld = null;
  let kinguinFile = null;
  let updatedStores = 0;

  if (rules.indiegala?.enabled) {
    try {
      const { list, notes, partial } = await runIndieGala();
      const merged = mergeIndieGala(deals, list, { partial });
      deals = merged.deals;
      ig = { ...merged, notes };
      updatedStores++;
    } catch (e) {
      errors.push(`IndieGala: ${e.message}`);
    }
  }

  if (rules.gog?.enabled) {
    try {
      const get = makeClient({ ua: UA, timeoutMs: Number(process.env.FEED_TIMEOUT_MS) || 20000, pauseMs: Number(process.env.FEED_PAUSE_MS ?? 1000) });
      let steam = null;
      if (process.env.STEAM_MOCK_FILE) {
        const mock = await readJson(resolve(process.env.STEAM_MOCK_FILE));
        steam = async (title) => (title in mock ? mock[title] : null);
      } else {
        const { steamInfo } = await import('./steam.mjs');
        steam = (title) => steamInfo(title);
      }
      const template = accounts.links?.gogDeeplink;
      const link = template ? (url) => `${template}?subid=site&ulp=${encodeURIComponent(url)}` : null;
      const niches = Object.values(accounts.accounts ?? {})
        .filter((a) => a.select && a.enabled !== false && (a.stores ?? []).includes('GOG'))
        .map((a) => ({ select: a.select, minDiscount: a.minDiscount ?? 50 }));
      const r = await updateGog({ deals, rules, now, get, steam, link, niches });
      if (r.ok) {
        deals = r.deals;
        gog = r;
        updatedStores++;
      } else {
        errors.push(`GOG: каталог не ответил (${r.out.problems.slice(0, 2).join('; ') || 'нет данных'}), записи оставлены как были`);
      }
    } catch (e) {
      errors.push(`GOG: ${e.message}`);
    }
  }

  // The other stores with a ready list (Gamesporium): before Kinguin, because they are stores, not marketplaces of private sellers.
  for (const [key, k] of feedStoresOf(rules)) {
    try {
      const file = await loadList(k, process.env.FEED_STORES_DIR && resolve(process.env.FEED_STORES_DIR, `${key}.json`));
      const r = updateFeedStore({ deals, rules, now, file, isExcluded, k });
      if (r.ok) {
        deals = r.deals;
        fs.push({ store: k.store, out: r.out });
        updatedStores++;
      } else {
        errors.push(`${k.store}: ${r.out.problems.join('; ')}. Записи оставлены как были`);
      }
    } catch (e) {
      errors.push(`${k.store ?? key}: ${e.message}. Записи оставлены как были`);
    }
  }

  // Kinguin goes last: it needs the final list of the stores above to leave out games that a store already sells.
  if (rules.kinguin?.enabled) {
    try {
      const file = await loadList(rules.kinguin, process.env.KINGUIN_FILE);
      kinguinFile = file;
      const r = updateKinguin({ deals, rules, now, file, isExcluded });
      if (r.ok) {
        deals = r.deals;
        kg = r;
        updatedStores++;
      } else {
        errors.push(`Kinguin: ${r.out.problems.join('; ')}. Записи оставлены как были`);
      }
    } catch (e) {
      errors.push(`Kinguin: ${e.message}. Записи оставлены как были`);
    }
  }

  // Loaded goes after Kinguin; both are key sellers, so neither hides the other (only an official store does).
  if (rules.loaded?.enabled) {
    try {
      const file = await loadLoaded(rules.loaded);
      const base = accounts.links?.loadedDeeplink;
      if (!base) throw new Error('в data/accounts.json нет links.loadedDeeplink');
      const link = (url) => loadedLink(base, url, rules.loaded.linkHosts, rules.loaded.subid);
      const r = await updateLoaded({ deals, rules, now, file, isExcluded, ...(await getSteam()), link });
      if (r.ok) {
        deals = r.deals;
        ld = r;
        updatedStores++;
      } else {
        errors.push(`Loaded: ${r.out.problems.join('; ')}. Записи оставлены как были`);
      }
    } catch (e) {
      errors.push(`Loaded: ${e.message}. Записи оставлены как были`);
    }
  }

  const { deals: finalDeals, removed } = tidy(deals, rules, now);
  const md = report({ now, dry, before: original.length, after: finalDeals.length, ig, gog, kg, fs, ld, removed, errors });
  console.log(md);

  const reportDir = path('REPORT_DIR', '../drafts/');
  await mkdir(reportDir, { recursive: true });
  await writeFile(resolve(reportDir, 'deals-update.md'), md + '\n');
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');

  if (!updatedStores) {
    console.error('Ни один магазин не ответил, data/deals.json не тронут.');
    process.exitCode = 1;
    return;
  }
  if (!finalDeals.length) console.log('Внимание: после обновления не осталось ни одной скидки.');
  if (dry) return;
  await writeFile(dealsFile, JSON.stringify(finalDeals, null, 2) + '\n');
  await writeFile(historyFile, JSON.stringify(snapshot(history, finalDeals, today), null, 2) + '\n');
  await writeFile(healthFile, JSON.stringify(healthOf({ now, deals: finalDeals, gog, kinguinFile, errors }), null, 2) + '\n');
  console.log(`Записано: ${dealsFile}, ${historyFile}, ${healthFile} (${nowIso.slice(0, 16)} UTC).`);
}

// Running the file always updates. Only the tests set this variable, to import the functions without running it.
if (!process.env.UPDATE_DEALS_AS_MODULE) await main();
