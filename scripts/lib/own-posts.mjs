// "Own" posts: a post that is not a deal, a guide, a play-together or a free-game post, for example news about a PC game
// (decided 21 Dec 2026, the first one: the release date of Voivod: The Nuclear Warrior). The owner and the chat write it by hand,
// the owner says «ок» like for the others, the program posts exactly that text at its hour and checks it again right before it goes.
// Used by scripts/post-bluesky.mjs (Bluesky and Mastodon).
//
// The posts live in data/own-posts.json:
// { "posts": [ {
//     "id": "voivod-release-2027-01",                       one short name, never reused (it is in the key of the post: each post once per account)
//     "link": "https://store.steampowered.com/app/3589910", the ONE link of the post (an official store page, no affiliate link)
//     "expires": "2027-01-26",                              the last day (Bogota) it may still be posted
//     "bluesky":  { "prices": "<the text>" },               account id -> the text of the post (the link inside the text, as written)
//     "mastodon": { "prices": "<the text>" }
// } ] }
// No "Ad" line (there is no affiliate link), no prices, English only, one link on an official store page. The chat shows the text to the owner first.

import { readFileSync } from 'node:fs';
import { file } from './comments.mjs';
import { graphemes, MAX_GRAPHEMES, shortenForPost, dayKey, itemKey } from './bsky-posts.mjs';
import { countedLength, MASTODON_MAX_CHARS } from './mastodon-posts.mjs';

// Only official pages of stores and of the developers' platforms: a news post must not lead to a shop with an affiliate link or to a random site.
export const OWN_HOSTS = ['store.steampowered.com', 'gog.com', 'www.gog.com', 'store.epicgames.com', 'itch.io'];
const hostAllowed = (host) => OWN_HOSTS.includes(host) || host.endsWith('.itch.io');

export function readOwnPosts() {
  try { const d = JSON.parse(readFileSync(file('data', 'own-posts.json'), 'utf8')); return Array.isArray(d.posts) ? d.posts : []; } catch { return []; }
}

export const ownKey = (accountId, id, path) => itemKey(accountId, `own-${id}`, path);

// What is wrong with one entry of data/own-posts.json (settings, not today's checks).
export function ownEntryProblems(e) {
  const p = [];
  if (!/^[a-z0-9-]+$/.test(String(e.id ?? ''))) p.push('id must be lowercase letters, digits and dashes');
  let u = null;
  try { u = new URL(e.link); } catch { p.push('link is not an address'); }
  if (u && (u.protocol !== 'https:' || !hostAllowed(u.host))) p.push(`link must be an https page of ${OWN_HOSTS.join(', ')} or *.itch.io`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(e.expires ?? ''))) p.push('expires must be a day like 2027-01-26');
  if (!Object.keys(e.bluesky ?? {}).length && !Object.keys(e.mastodon ?? {}).length) p.push('no text: add "bluesky" and/or "mastodon" with account id -> text');
  return p;
}

// Today's own posts for one account on one platform ('bluesky' or 'mastodon'): [{ text, link, path, id, key, title }].
// keys = keys of posts sent (status "sent") or approved and waiting: each post once per account.
export function ownPostsFor(acc, platform, { posts = readOwnPosts(), keys = [], now = Date.now() } = {}) {
  const today = dayKey(now);
  const out = [];
  for (const e of posts) {
    const text = e?.[platform]?.[acc.id];
    if (!text || ownEntryProblems(e).length || e.expires < today) continue;
    let path = null;
    try { path = new URL(e.link).pathname; } catch { continue; }
    const k = ownKey(platform === 'mastodon' ? `mastodon:${acc.id}` : acc.id, e.id, path);
    if (keys.includes(k)) continue;
    out.push({ text: String(text).replace(/\r/g, '').trim(), link: e.link, path, id: e.id, key: k, title: e.id });
  }
  return out;
}

// A post text (approved earlier) back into its parts, for the checks of the sender.
export function parseOwnPost(raw) {
  const text = String(raw ?? '').replace(/\r/g, '').trim();
  if (!text) return { noPost: 'the file is empty' };
  const all = text.match(/https?:\/\/\S+/g) ?? [];
  const link = all[0] ?? null;
  let path = null;
  try { path = link ? new URL(link).pathname : null; } catch { /* reported by ownProblems */ }
  return { text, link, path, links: all.length, kind: 'own' };
}

// What is wrong with the post (an empty list means it may go). The post must still be in data/own-posts.json and not past its last day.
export function ownProblems(post, { acc, posts = readOwnPosts(), now = Date.now() }) {
  const p = [];
  const text = post.text ?? '';
  if (!text) return ['the post is empty'];
  if (post.links !== 1 || !post.link || !post.path) { p.push(`the post must have exactly one link (it has ${post.links ?? 0})`); }
  else {
    let host = null;
    try { host = new URL(post.link).host; } catch { /* the entry check below reports it */ }
    if (!host || !hostAllowed(host)) p.push(`the link must go to an official page of ${OWN_HOSTS.join(', ')} or *.itch.io`);
    const e = posts.find((x) => x.link === post.link);
    if (!e) p.push('the link is not in data/own-posts.json any more');
    else if (e.expires < dayKey(now)) p.push(`the post expired on ${e.expires}`);
  }
  if (text.split('\n').map((l) => l.trim()).filter(Boolean).at(-1) === (acc.channel.disclosure ?? 'Ad')) p.push('no "Ad" line: an own post has no affiliate link');
  if (/#ad\b/i.test(text)) p.push('the tag #ad is not used');
  if (/lowest (price )?ever|all[- ]time low|best price ever|historical low/i.test(text)) p.push('"lowest ever" is not allowed');
  if (/[\u0400-\u04FF]/.test(text)) p.push('English only');
  if (/\$\d/.test(text)) p.push('no prices in an own post');
  if (acc.platform === 'mastodon') {
    const max = Math.min(Number(acc.channel.maxChars) || MASTODON_MAX_CHARS, MASTODON_MAX_CHARS);
    const n = countedLength(text, acc.channel.linkChars ?? 23);
    if (n > max) p.push(`the post is ${n} characters, Mastodon allows ${max}`);
  } else {
    const n = graphemes(shortenForPost(text, post.link));
    if (n > MAX_GRAPHEMES) p.push(`the post is ${n} characters, Bluesky allows ${MAX_GRAPHEMES}`);
  }
  return p;
}
