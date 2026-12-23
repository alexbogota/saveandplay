// "Free game" posts for Bluesky and Mastodon: a giveaway of an official store (data/free-games.json) and a link to our page /free/<slug>/
// (decided 16 Dec 2026, docs/free-games.md). Posts people can share: no affiliate link (our page has none), so no "Ad" line, and no prices.
// Used by scripts/post-bluesky.mjs: `show` adds the posts of the day, the owner approves them with the others («ок все»), the sender checks
// each again right before it goes (the giveaway is still running, our page opens) and posts it. No model writes anything.
//
// Settings (data/accounts.json): accounts.<id>.channels.bluesky.free, and the same block in channels.mastodon.free (23 Dec 2026) = {
//   enabled: true,
//   maxPerDay: 2,              at most this many such posts a day (the day in Bogota, like the other posts)
//   baseTags: ["PCGaming", "FreeGames"],   hashtags of every such post
//   storeTags: { "Epic Games Store": "EpicGames" },   one more hashtag by store
//   lines: ["{title} is free on {store} until {until}.", ...],   the first line; the next giveaway takes the next line
//   linesNoEnd: ["{title} is free on {store} right now.", ...],  the same for a giveaway without an end day
//   template: ["{line}", "{link}", "{tags}"]   blocks joined with an empty line
// }
// Which giveaway: each one once per account, while at least one whole day is left (its last day is never posted: the store may end it in
// the morning). Ending soonest first, then the newest. The link has utm_campaign=free-YYYY-MM-DD: the day of the post.
// Bluesky and Mastodon count separately (the key of a Mastodon post starts with "mastodon:"): a giveaway posted on one is still offered on the other.

import { readFileSync } from 'node:fs';
import { file } from './comments.mjs';
import { SITE, graphemes, MAX_GRAPHEMES, shortenForPost, dayKey, itemKey } from './bsky-posts.mjs';
import { countedLength, MASTODON_MAX_CHARS } from './mastodon-posts.mjs';

export const FREE_POST_DEFAULTS = {
  enabled: false,
  maxPerDay: 2,
  baseTags: ['PCGaming', 'FreeGames'],
  storeTags: { 'Epic Games Store': 'EpicGames', Steam: 'Steam', GOG: 'GOG' },
  lines: [
    '{title} is free on {store} until {until}.',
    'Free on {store} until {until}: {title}.',
    '{store} is giving away {title} until {until}.',
  ],
  linesNoEnd: [
    '{title} is free on {store} right now.',
    'Free on {store} right now: {title}.',
    '{store} is giving away {title} right now.',
  ],
  template: ['{line}', '{link}', '{tags}'],
};

export function readFreeGames() {
  try { return JSON.parse(readFileSync(file('data', 'free-games.json'), 'utf8')).games ?? []; } catch { return []; }
}

export const freeSettings = (acc) => (acc?.channel?.free ? { ...FREE_POST_DEFAULTS, ...acc.channel.free } : null);

export function freeSettingsProblems(s) {
  const p = [];
  if (!Number.isInteger(s.maxPerDay) || s.maxPerDay < 1) p.push('free.maxPerDay must be a whole number, 1 or more');
  if (!Array.isArray(s.template) || !s.template.some((b) => String(b).includes('{link}'))) p.push('free.template must have {link}');
  for (const k of ['lines', 'linesNoEnd']) if (!Array.isArray(s[k]) || !s[k].length || s[k].some((l) => !String(l).includes('{title}'))) p.push(`free.${k} must be a list of lines, each with {title}`);
  return p;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const shortDay = (d) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`; // "2026-12-17" -> "Dec 17"
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

// Earlier "free game" posts of this account: from the keys "<account>|free-<day>|/free/<slug>/" of what was posted or is approved and waiting.
export function freeHistory(accountId, keys) {
  const out = [];
  for (const k of keys) {
    const [acc, tag, path] = String(k ?? '').split('|');
    const day = tag?.match(/^free-(\d{4}-\d{2}-\d{2})$/)?.[1];
    const slug = path?.match(/^\/free\/([a-z0-9-]+)\/$/)?.[1];
    if (acc === accountId && day && slug) out.push({ day, slug, key: k });
  }
  return out;
}

export const freeKey = (accountId, day, path) => itemKey(accountId, `free-${day}`, path);
// The account's name inside the key: "prices" on Bluesky, "mastodon:prices" on Mastodon (as in the other Mastodon posts).
export const freeAccountKey = (acc) => (acc?.platform === 'mastodon' ? `mastodon:${acc.id}` : acc.id);

// A giveaway may be posted on `today` when it has not ended and at least one whole day is left (its last day is never posted).
export const postable = (g, today) => !g.endedAt && (!g.endsOn || g.endsOn > today);

// Today's posts of one account: [] or [{ text, link, path, day, slug, key, game }] (at most maxPerDay, fewer when some went out today),
// or { noPost } when nothing is left. keys = the keys of posts sent (status "sent") or approved and waiting (any account; only this one's count).
export function freePostsFor(acc, { games = readFreeGames(), keys = [], now = Date.now() } = {}) {
  const s = freeSettings(acc);
  if (!s || !s.enabled) return null;
  const today = dayKey(now);
  const me = freeAccountKey(acc);
  const history = freeHistory(me, keys);
  const done = new Set(history.map((h) => h.slug));
  const todays = history.filter((h) => h.day === today);
  const room = s.maxPerDay - todays.length;
  const left = games
    .filter((g) => postable(g, today) && !done.has(g.slug))
    .sort((a, b) => (a.endsOn ?? '9999').localeCompare(b.endsOn ?? '9999') || String(b.publishedAt).localeCompare(String(a.publishedAt)));
  if (!left.length) return { noPost: todays.length ? `today's free game posts are already approved or sent (${todays.length})` : 'no new giveaway of Epic, Steam or GOG with a day or more left (data/free-games.json)' };
  if (room <= 0) return { noPost: `free.maxPerDay = ${s.maxPerDay}: today's are already approved or sent; ${left.length} more tomorrow` };
  const utm = acc.channel.utmSource ?? acc.channel.subid ?? acc.id;
  const before = history.filter((h) => h.day < today).length; // the next line for every new post, so the posts do not all start the same way
  return left.slice(0, room).map((g, i) => {
    const pool = g.endsOn ? s.lines : s.linesNoEnd;
    const fill = (t) => String(t).replaceAll('{title}', g.title).replaceAll('{store}', g.store).replaceAll('{until}', g.endsOn ? shortDay(g.endsOn) : '');
    const line = fill(pool[(before + todays.length + i) % pool.length]);
    const path = `/free/${g.slug}/`;
    const link = `${SITE}${path}?utm_source=${encodeURIComponent(utm)}&utm_medium=social&utm_campaign=free-${today}`;
    const tags = [...s.baseTags, s.storeTags?.[g.store]].filter(Boolean).filter((t, j, a) => a.indexOf(t) === j).map((t) => `#${t}`).join(' ');
    const text = s.template
      .map((b) => String(b).replaceAll('{line}', line).replaceAll('{link}', link).replaceAll('{tags}', tags).replaceAll('{title}', g.title))
      .join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
    return { text, link, path, day: today, slug: g.slug, key: freeKey(me, today, path), game: g.title };
  });
}

// A post text (approved earlier) back into its parts, for the checks of the sender.
export function parseFreePost(raw) {
  const text = String(raw ?? '').replace(/\r/g, '').trim();
  if (!text) return { noPost: 'the file is empty' };
  const all = text.match(/https?:\/\/\S+/g) ?? [];
  const link = all.find((l) => l.startsWith(`${SITE}/free/`)) ?? null;
  let path = null;
  try { path = link ? new URL(link).pathname : null; } catch { /* reported by freeProblems */ }
  const slug = path?.match(/^\/free\/([a-z0-9-]+)\/$/)?.[1] ?? null;
  const day = link?.match(/utm_campaign=free-(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
  return { text, link, path, slug, day, links: all.length, kind: 'free' };
}

// sending = true: the check right before the post goes (the giveaway may be on its last day then, but must not have ended).
export function freeProblems(post, { acc, games = readFreeGames(), now = Date.now(), sending = false }) {
  const p = [];
  const text = post.text ?? '';
  if (!text) return ['the post is empty'];
  const today = dayKey(now);
  if (post.links !== 1 || !post.link || !post.slug) p.push(`the post must have exactly one link, to a giveaway page of ours: ${SITE}/free/<game>/ (it has ${post.links ?? 0})`);
  else {
    const g = games.find((x) => x.slug === post.slug);
    if (!g) p.push(`the giveaway "${post.slug}" is not in data/free-games.json any more`);
    else if (g.endedAt || (g.endsOn && g.endsOn < today)) p.push(`the giveaway of ${g.title} has ended`);
    else if (!sending && !postable(g, today)) p.push(`the giveaway of ${g.title} ends today (${g.endsOn}): too late for a post`);
    if (!post.link.includes('utm_medium=social')) p.push('the link needs utm_medium=social');
  }
  if (text.split('\n').at(-1).trim() === (acc.channel.disclosure ?? 'Ad')) p.push('no "Ad" line: a free game post has no affiliate link');
  if (/#ad\b/i.test(text)) p.push('the tag #ad is not used');
  if (/lowest (price )?ever|all[- ]time low|best price ever/i.test(text)) p.push('"lowest ever" is not allowed');
  if (/[Ѐ-ӿ]/.test(text)) p.push('English only');
  if (/\$\d/.test(text)) p.push('no prices in a free game post');
  if (acc.platform === 'mastodon') {
    const max = Math.min(Number(acc.channel.maxChars) || MASTODON_MAX_CHARS, MASTODON_MAX_CHARS);
    const n = countedLength(text, acc.channel.linkChars ?? 23);
    if (n > max) p.push(`the post is ${n} characters, Mastodon allows ${max}`);
  } else {
    const n = graphemes(shortenForPost(text, post.link));
    if (n > MAX_GRAPHEMES) p.push(`the post is ${n} characters, Bluesky allows ${MAX_GRAPHEMES}`);
  }
  const maxDayAge = acc.settings?.maxDayAge ?? 1;
  if (!post.day) p.push('the link has no date (utm_campaign=free-YYYY-MM-DD)');
  else if (daysBetween(post.day, today) > maxDayAge) p.push(`the post is for ${post.day}, too old`);
  else if (daysBetween(post.day, today) < 0) p.push(`the post is for ${post.day}, a day that has not come yet`);
  return p;
}
