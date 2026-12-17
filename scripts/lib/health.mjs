// The morning alarm (decided 16 Dec 2026, docs/decisions.md, docs/health.md): what is broken, in plain Russian, for the FIRST lines of the
// morning message («день saveandplay»). From late October to 16 Dec 2026 the site shrank from about 40 deals to 2 and Retro, Cozy and
// Kinguin went silent, and nobody saw it for 7 weeks: every program was "green", because the checks looked at whether a program ran,
// not at what it found. These checks look at the result.
//
// Pure functions (no files, no network): scripts/health.mjs reads the inputs and prints. Inputs:
//   deals     data/deals.json: what the site shows
//   report    data/deals-health.json: the last price update (written by scripts/update-deals.mjs, healthOf)
//   kinguin   { enabled, generatedAt, inFile, from }: the ready Kinguin file of saveandplay-feeds (read live, or the update's record of it)
//   free      { enabled, checkedAt }: the giveaways file data/free-games.json (scripts/free-games.mjs writes checkedAt after every good read)
//   steamSales { enabled, checkedAt }: the Steam sale dates data/steam-sales.json (scripts/steam-sales.mjs, the same way)
//   watch     { enabled, games: { <id>: { title, page, found, checkedAt } } }: the watch list data/watch-steam.json (scripts/watch-steam.mjs).
//             A game that appeared on Steam is NEWS for the owner, said first like a problem (it needs a post and a look at its page).
//   sent      the posts the program sent: entries of posts-sent-*.json (comments branch, loaded into drafts/), or null = not loaded
//   accounts  the posting accounts: [{ id, label, cadenceDays }] (Bluesky and Mastodon accounts the program publishes for)
//   settings  data/health.json (the limits); missing keys come from HEALTH_DEFAULTS

export const HEALTH_DEFAULTS = {
  minDeals: 8,                 // fewer deals on the site = new games are not coming in
  maxUpdateAgeHours: 48,       // the price update must have run in this time (GitHub starts scheduled runs up to 22 h late since Nov 2026)
  maxKinguinAgeHours: 48,      // the same for the Kinguin file (one run a day + the same delays)
  maxFreeAgeHours: 48,         // the same for the list of giveaways (data/free-games.json, read in the same workflow as the prices)
  maxSteamSalesAgeHours: 72,   // the Steam sale dates (data/steam-sales.json, the same workflow; they change rarely, so a day more)
  maxWatchAgeHours: 72,        // the watch list (data/watch-steam.json: is GTA VI on Steam yet), the same workflow
  steamMinChecked: 5,          // the Steam check counts only when the update asked about at least this many new games
  steamMaxNoAnswerShare: 0.5,  // ... and more than this share of them got no answer
  repeatDays: 7,               // one game more than maxSameGame times in this many days on one account = alarm
  maxSameGame: 1,
  silentDays: 4,               // an account with no deal post for longer than this (plus its cadence) = alarm
};

const HOUR = 3600e3;
const DAY = 24 * HOUR;
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

// 1 день, 2 дня, 5 дней
export function plural(n, [one, few, many]) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}
export const dayRu = (t) => { const d = new Date(t); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
// several times, oldest first -> "29 ноя, 3, 5 дек" (each day once)
export function daysRu(list) {
  const groups = [];
  for (const t of [...list].sort((a, b) => a - b)) {
    const d = new Date(t);
    const last = groups.at(-1);
    if (last && last.m === d.getUTCMonth()) { if (last.days.at(-1) !== d.getUTCDate()) last.days.push(d.getUTCDate()); }
    else groups.push({ m: d.getUTCMonth(), days: [d.getUTCDate()] });
  }
  return groups.map((g) => `${g.days.join(', ')} ${MONTHS[g.m]}`).join(', ');
}
// 30 ч, 3 дня
export function ageRu(ms) {
  const h = ms / HOUR;
  if (h < 48) return `${Math.round(h)} ч`;
  const d = Math.floor(h / 24);
  return `${d} ${plural(d, ['день', 'дня', 'дней'])}`;
}
const times = (n) => `${n} ${plural(n, ['раз', 'раза', 'раз'])}`;

// "prices|2026-12-16|/deals/gog/this-war-of-mine/" -> { account, day, path }; only the deal posts of the brief (not the guide, not "play together")
export function dealKey(key) {
  const [account, day, path] = String(key ?? '').split('|');
  if (!account || !/^\d{4}-\d{2}-\d{2}$/.test(day ?? '') || !String(path ?? '').startsWith('/deals/')) return null;
  return { account, day, path };
}

// "This War of Mine: -85% at GOG\n..." -> "This War of Mine" (the first line of the post up to the discount); the page path if that fails
export function gameOf(entry) {
  const first = String(entry?.text ?? '').split('\n')[0];
  const t = first.replace(/:\s*[-−–]\d+%.*$/, '').trim();
  return t && t !== first.trim() ? t : (dealKey(entry?.key)?.path ?? '?');
}

// Where a post was seen: one Bluesky handle can have several accounts of ours (prices, prices-2 and prices-kinguin are all @saveandplay.com),
// and a repeat is what its followers see, so repeats are counted per handle. Mastodon entries have their own handle (name@instance).
const streamOf = (e) => (e.handle ? `@${String(e.handle).replace(/^@/, '')}` : dealKey(e.key)?.account ?? '?');

export function repeatAlerts({ now, sent, settings }) {
  const s = { ...HEALTH_DEFAULTS, ...settings };
  const from = now - s.repeatDays * DAY;
  const posts = sent
    .filter((e) => e.status === 'sent' && dealKey(e.key) && Number.isFinite(Date.parse(e.at)) && Date.parse(e.at) > from && Date.parse(e.at) <= now)
    .map((e) => ({ e, at: Date.parse(e.at), path: dealKey(e.key).path, stream: streamOf(e) }));
  const out = [];
  for (const stream of [...new Set(posts.map((p) => p.stream))]) {
    const mine = posts.filter((p) => p.stream === stream).sort((a, b) => a.at - b.at);
    const latest = mine.at(-1).at;
    // only the games of the newest posting day of this handle: once it posts new games, the alarm is gone (old repeats are history)
    const recent = [...new Set(mine.filter((p) => p.at > latest - DAY).map((p) => p.path))];
    for (const path of recent) {
      const same = mine.filter((p) => p.path === path);
      if (same.length <= s.maxSameGame) continue;
      out.push(`${stream}: «${gameOf(same.at(-1).e)}» вышла ${times(same.length)} за ${s.repeatDays} ${plural(s.repeatDays, ['день', 'дня', 'дней'])} (${daysRu(same.map((p) => p.at))}).`);
    }
  }
  return out;
}

export function silenceAlerts({ now, sent, accounts, settings }) {
  const s = { ...HEALTH_DEFAULTS, ...settings };
  const lastOf = new Map(); // account id ("prices", "mastodon:prices") -> the time of its newest sent deal post
  for (const e of sent) {
    const k = dealKey(e.key);
    const at = Date.parse(e.at);
    if (e.status !== 'sent' || !k || !Number.isFinite(at) || at > now) continue;
    if (!lastOf.has(k.account) || at > lastOf.get(k.account)) lastOf.set(k.account, at);
  }
  // an account that never posted through the program is not judged (a new account, or Mastodon before its first post)
  const judged = accounts.filter((a) => lastOf.has(a.id)).map((a) => {
    const last = lastOf.get(a.id);
    const limit = (s.silentDays + Math.max(1, a.cadenceDays ?? 1) - 1) * DAY;
    return { a, last, silent: now - last > limit };
  });
  const silent = judged.filter((j) => j.silent);
  if (!silent.length) return [];
  if (silent.length === judged.length && judged.length > 1) {
    const last = Math.max(...judged.map((j) => j.last));
    return [`Ни один аккаунт не выкладывал скидки ${ageRu(now - last)} (последний пост ${dayRu(last)}). Если посты не одобрялись («ок все»), так и должно быть; если одобрялись, сломана отправка.`];
  }
  return silent.map(({ a, last }) => `${a.label}: ни одного поста со скидкой ${ageRu(now - last)} (последний ${dayRu(last)}).`);
}

export function healthAlerts({ now, deals, report, kinguin, free, steamSales, watch, sent, accounts, settings }) {
  const s = { ...HEALTH_DEFAULTS, ...settings };
  const out = [];
  const n = deals.length;
  if (n < s.minDeals) out.push(`На сайте ${n} ${plural(n, ['скидка', 'скидки', 'скидок'])}, а должно быть не меньше ${s.minDeals}: новые игры не добавляются, аккаунтам нечего выкладывать.`);

  if (!report?.ranAt || !Number.isFinite(Date.parse(report.ranAt))) out.push('Нет записи о последнем обновлении цен (data/deals-health.json): программа Update deals ещё ни разу не записала её или не дошла до конца.');
  else {
    const age = now - Date.parse(report.ranAt);
    if (age > s.maxUpdateAgeHours * HOUR) out.push(`Цены не обновлялись ${ageRu(age)} (последний удачный запуск Update deals ${dayRu(report.ranAt)}).`);
    for (const e of report.errors ?? []) out.push(`Update deals ${dayRu(report.ranAt)}: ${e}`);
    const st = report.steam;
    if (st && st.checked >= s.steamMinChecked && st.noAnswer / st.checked > s.steamMaxNoAnswerShare) {
      out.push(`Steam не ответил на ${st.noAnswer} из ${st.checked} проверок новых игр (Update deals ${dayRu(report.ranAt)}): новые игры не проходят отбор.`);
    }
  }

  if (kinguin?.enabled) {
    const at = Date.parse(kinguin.generatedAt);
    const where = kinguin.from === 'record' ? ' (по записи последнего обновления цен: сам файл сейчас не открылся)' : '';
    if (!Number.isFinite(at)) out.push(`Файл Kinguin не прочитан${where}: ключи Kinguin на сайт не попадут.`);
    else {
      if (now - at > s.maxKinguinAgeHours * HOUR) out.push(`Файлу Kinguin ${ageRu(now - at)}${where}: программа Kinguin deals (репозиторий saveandplay-feeds) его не обновляет.`);
      if (kinguin.inFile === 0) out.push(`В файле Kinguin 0 игр${where}: ключи Kinguin на сайт не попадут.`);
    }
  }

  if (free?.enabled) {
    const at = Date.parse(free.checkedAt);
    if (!Number.isFinite(at)) out.push('Список бесплатных раздач ещё ни разу не прочитан (data/free-games.json): страницы /free/ и посты FREE GAME пустые.');
    else if (now - at > s.maxFreeAgeHours * HOUR) out.push(`Список бесплатных раздач не обновлялся ${ageRu(now - at)} (последний раз ${dayRu(at)}): новые раздачи не попадут на сайт и в посты.`);
  }

  if (steamSales?.enabled) {
    const at = Date.parse(steamSales.checkedAt);
    if (!Number.isFinite(at)) out.push('Даты распродаж Steam ещё ни разу не прочитаны (data/steam-sales.json): страница /steam-sales/ пустая.');
    else if (now - at > s.maxSteamSalesAgeHours * HOUR) out.push(`Даты распродаж Steam не обновлялись ${ageRu(now - at)} (последний раз ${dayRu(at)}): страница /steam-sales/ может показывать старые даты.`);
  }

  if (watch?.enabled) {
    for (const g of Object.values(watch.games ?? {})) {
      if (g.found) out.push(`НОВОСТЬ: ${g.title} появилась в Steam (${g.found.name}, ${g.found.url}, впервые ${dayRu(g.found.firstSeenAt)}). Страница ${g.page ?? '(нет)'} уже это показывает; проверить её и сделать пост.`);
      const at = Date.parse(g.checkedAt);
      if (!Number.isFinite(at) || now - at > s.maxWatchAgeHours * HOUR) out.push(`Проверка «${g.title} в Steam» не шла ${Number.isFinite(at) ? ageRu(now - at) : 'ни разу'} (data/watch-steam.json): страница ${g.page ?? ''} может показывать старое.`);
    }
  }

  if (sent) out.push(...repeatAlerts({ now, sent, settings: s }), ...silenceAlerts({ now, sent, accounts, settings: s }));
  return out;
}

// The text of the HEALTH section. The first line tells the chat what to do with the alarms.
export function healthText(alerts, { notes = [] } = {}) {
  const head = alerts.length
    ? `HEALTH: ${alerts.length} ${alerts.length === 1 ? 'problem' : 'problems'}. ALERT: tell the owner these FIRST, at the very top of the message, in Russian, before the posts (for a silent account add the reason from its line in POSTS):`
    : 'HEALTH: OK, nothing to tell the owner.';
  return [head, ...alerts.map((a) => `- ${a}`), ...notes.map((x) => `(${x})`)].join('\n');
}
