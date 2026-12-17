// Finds fresh Bluesky or Mastodon posts where a short, helpful reply from our account would fit. It never posts, likes or follows anything.
//
// The rules (which words to skip, how to score) are in data/comments-accounts.json, one block per account. The code has no account in it.
// Bluesky: the login uses an "app password" from the environment (GitHub Secret) or from the local .env file. It is used only to log in and is never printed.
// Mastodon ("platform": "mastodon"): no login. It reads the public hashtag timelines of the account's server (a hashtag is a "query" of a group). Mastodon has no search by words.
// Both platforms are turned into the same post shape (fromMastodon does it for Mastodon), so one set of rules (evaluate) judges them.
// For tests the root folder can be changed with COMMENTS_ROOT, the Bluesky server with BSKY_API_BASE and the Mastodon server with MASTODON_API_BASE.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = process.env.COMMENTS_ROOT ? resolve(process.env.COMMENTS_ROOT) : fileURLToPath(new URL('../../', import.meta.url));
export const file = (...parts) => resolve(ROOT, ...parts);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lc = (s) => String(s ?? '').toLowerCase();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Value of NAME in a .env file (KEY=value lines, optional quotes). Null if the file or the key is missing.
export function readEnvValue(path, name) {
  if (!existsSync(path)) return null;
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = raw.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m || m[1] !== name) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    return v;
  }
  return null;
}
export const loadPassword = (name) => (process.env[name] || readEnvValue(file('.env'), name) || '').trim() || null;

// The last part of a post link or at:// address (the post's own id), lower case. Used to recognise the same post in any spelling.
export const postKey = (s) => String(s ?? '').split(/[/?#]/).filter(Boolean).pop()?.toLowerCase() ?? '';

// Posts that Claude already showed to the owner (answered or not): every drafts/comments-shown-<account>.json and
// drafts/comments-shown-<account>-*.json, each a JSON array of post links (bsky.app links or at:// addresses). A broken file is ignored.
export function loadShown(id) {
  const dir = file('drafts');
  const keys = new Set();
  if (!existsSync(dir)) return keys;
  for (const f of readdirSync(dir)) {
    if (!(f === `comments-shown-${id}.json` || (f.startsWith(`comments-shown-${id}-`) && f.endsWith('.json')))) continue;
    try {
      for (const x of JSON.parse(readFileSync(resolve(dir, f), 'utf8'))) {
        const k = postKey(typeof x === 'string' ? x : x?.url ?? x?.uri);
        if (k) keys.add(k);
      }
    } catch { /* ignore */ }
  }
  return keys;
}

const DEFAULTS = { platform: 'bluesky', feeds: [], enabled: true, language: 'en', maxAgeHours: 30, minChars: 30, maxChars: 600, queriesPerRun: 4, queriesPerGroup: 1, perQuery: 40, pages: 1, maxCandidates: 12, maxHeated: 3, minScore: 5, showLimit: 8 };
export const withDefaults = (a) => {
  const handle = String(a.handle ?? '').replace(/^@/, '');
  const platform = a.platform ?? DEFAULTS.platform;
  // A Mastodon handle is name@server, and the server is where the hashtag timelines are read.
  return { ...DEFAULTS, ...a, platform, handle, ...(platform === 'mastodon' ? { instance: String(a.instance ?? handle.split('@')[1] ?? '').toLowerCase() } : {}) };
};

// A block can start from another one: "extends": "prices" takes all its settings; what the block writes itself replaces them.
// A key that ends with "+" adds to the inherited list instead of replacing it ("skipWords+": ["x"] = the inherited skipWords and x);
// for an object it adds entries ("groups+": { "newGroup": {...} } = the inherited groups and newGroup).
function resolveBlock(all, id, trail = []) {
  const raw = all[id];
  if (!raw) throw new Error(`no account "${id}" in data/comments-accounts.json`);
  if (!raw.extends) return raw;
  if (trail.includes(id)) throw new Error(`account "${id}" extends itself (${[...trail, id].join(' > ')})`);
  const base = resolveBlock(all, raw.extends, [...trail, id]);
  const out = { ...base };
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'extends') continue;
    if (k.endsWith('+')) {
      const name = k.slice(0, -1);
      // a list adds to the inherited list; an object adds its entries to the inherited object (new groups next to the inherited ones)
      out[name] = Array.isArray(v) ? [...(base[name] ?? []), ...v] : { ...(base[name] ?? {}), ...v };
    }
    else out[k] = v;
  }
  return out;
}

export function commentAccounts(only = null) {
  const all = JSON.parse(readFileSync(file('data', 'comments-accounts.json'), 'utf8')).accounts ?? {};
  const ids = only ? [only] : Object.keys(all);
  return ids.map((id) => ({ id, account: withDefaults(resolveBlock(all, id)) }));
}

// A custom feed address as people copy it from the browser (https://bsky.app/profile/NAME/feed/ID) or as an at:// address.
export function parseFeedUrl(s) {
  const t = String(s ?? '').trim();
  const m = t.match(/^https?:\/\/bsky\.app\/profile\/([^/\s]+)\/feed\/([A-Za-z0-9._~-]+)\/?$/) || t.match(/^at:\/\/([^/\s]+)\/app\.bsky\.feed\.generator\/([A-Za-z0-9._~-]+)$/);
  return m ? { actor: m[1], rkey: m[2] } : null;
}

// A hashtag query of a Mastodon group: "steamdeck", or "steam+sale" = posts with the tag steam AND the tag sale (letters, digits and _ only, no #).
const TAG_QUERY = /^[\p{L}\p{N}_]+(\+[\p{L}\p{N}_]+){0,3}$/u;
export function parseTagQuery(q) {
  const t = String(q ?? '').trim().replace(/^#/, '');
  if (!TAG_QUERY.test(t)) return null;
  const [tag, ...all] = t.split('+');
  return { tag, all };
}

export function configProblems(a) {
  const p = [];
  const mastodon = a.platform === 'mastodon';
  if (a.platform && !['bluesky', 'mastodon'].includes(a.platform)) p.push(`platform "${a.platform}" is not known (use bluesky or mastodon)`);
  if (a.mode != null && !['reply', 'boost'].includes(a.mode)) p.push(`mode "${a.mode}" is not known (reply, or boost for a list of posts to boost)`);
  if (a.mode === 'boost' && !mastodon) p.push('mode "boost" works only for Mastodon');
  if (!a.handle) p.push('handle is missing');
  else if (mastodon && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a.handle)) p.push('handle must look like name@server (for example saveandplay@mastodon.social)');
  if (!mastodon && !a.passwordEnv) p.push('passwordEnv is missing (the name of the variable that holds the app password)');
  if (a.loginAs != null && (mastodon || typeof a.loginAs !== 'string' || !a.loginAs.trim())) p.push('loginAs must be a Bluesky handle (the account whose login is used to search), and only for Bluesky');
  if (a.showLimit != null && (!Number.isInteger(a.showLimit) || a.showLimit < 1)) p.push('showLimit must be a whole number (how many posts the chat shows at once)');
  const g = a.groups;
  if (!g || !Object.keys(g).length) p.push('groups is empty');
  else for (const [k, v] of Object.entries(g)) {
    if (!Array.isArray(v?.queries) || !v.queries.length) p.push(`group "${k}" has no queries`);
    else if (mastodon) for (const q of v.queries) if (!parseTagQuery(q)) p.push(`group "${k}": "${q}" is not a hashtag (letters and digits only, no spaces; "steam+sale" means both tags)`);
  }
  const names = new Set(Object.keys(g ?? {}));
  if (mastodon && (a.feeds ?? []).length) p.push('feeds work only for Bluesky (for Mastodon use groups with hashtags)');
  else for (const f of a.feeds ?? []) {
    if (!f?.name) p.push('a feed has no name');
    else if (names.has(f.name)) p.push(`feed "${f.name}" has the same name as a group`);
    else if (!parseFeedUrl(f.url)) p.push(`feed "${f.name}": url must look like https://bsky.app/profile/NAME/feed/ID`);
    if (f?.name) names.add(f.name);
  }
  return p;
}

// ---- Bluesky (read only) ----------------------------------------------------------------------------------------
export function createApi({ fetchImpl = globalThis.fetch, base = process.env.BSKY_API_BASE || 'https://bsky.social', timeoutMs = Number(process.env.COMMENTS_TIMEOUT_MS) || 20000, retryMs = Number(process.env.COMMENTS_RETRY_MS) || 2000 } = {}) {
  let jwt = null;
  const dids = {};
  async function call(path, { method = 'GET', params, body } = {}, attempt = 0) {
    const url = new URL(`/xrpc/${path}`, base);
    for (const [k, v] of Object.entries(params ?? {})) if (v != null) url.searchParams.set(k, String(v));
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(url, { method, headers: { 'content-type': 'application/json', ...(jwt ? { authorization: `Bearer ${jwt}` } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
    } catch (e) {
      clearTimeout(timer);
      if (attempt < 1) { await sleep(retryMs); return call(path, { method, params, body }, attempt + 1); }
      throw Object.assign(new Error(`cannot reach ${base}: ${e.message}`), { code: 'network' });
    }
    clearTimeout(timer);
    if ((res.status === 429 || res.status >= 500) && attempt < 1) { await sleep(retryMs); return call(path, { method, params, body }, attempt + 1); }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    if (!res.ok) throw Object.assign(new Error(json?.message || json?.error || `HTTP ${res.status}`), { code: res.status === 401 ? 'auth' : `http-${res.status}`, status: res.status });
    return json;
  }
  return {
    async login(identifier, password) {
      const j = await call('com.atproto.server.createSession', { method: 'POST', body: { identifier, password } });
      jwt = j?.accessJwt || null;
      if (!jwt) throw Object.assign(new Error('login gave no token'), { code: 'auth' });
    },
    // The newest posts for a search phrase, up to `pages` pages of `limit` posts (the server allows at most 100 per page).
    async search(q, { since, limit = 40, lang = 'en', pages = 1 } = {}) {
      const out = [];
      let cursor;
      for (let i = 0; i < Math.max(1, pages); i++) {
        const j = await call('app.bsky.feed.searchPosts', { params: { q, sort: 'latest', limit: Math.min(100, limit), lang, since, cursor } });
        out.push(...(j?.posts ?? []));
        cursor = j?.cursor;
        if (!cursor || !(j?.posts ?? []).length) break;
      }
      return out;
    },
    // The newest posts of a custom feed (somebody else's list of posts by topic). A feed address is a bsky.app link.
    async feedPosts(url, { limit = 100, pages = 1 } = {}) {
      const f = parseFeedUrl(url);
      if (!f) throw new Error(`not a feed address: ${url}`);
      let did = f.actor;
      if (!did.startsWith('did:')) {
        dids[did] ??= (await call('com.atproto.identity.resolveHandle', { params: { handle: did } }))?.did;
        did = dids[f.actor];
        if (!did) throw new Error(`cannot find the owner of the feed (${f.actor})`);
      }
      const feed = `at://${did}/app.bsky.feed.generator/${f.rkey}`;
      const out = [];
      let cursor;
      for (let i = 0; i < Math.max(1, pages); i++) {
        const j = await call('app.bsky.feed.getFeed', { params: { feed, limit: Math.min(100, limit), cursor } });
        for (const it of j?.feed ?? []) if (it?.post) out.push(it.post);
        cursor = j?.cursor;
        if (!cursor) break;
      }
      return out;
    },
    // Posts our account already answered (the post it answered and the top of its thread), so they are never offered again.
    async ownReplied(handle, limit = 50) {
      const j = await call('app.bsky.feed.getAuthorFeed', { params: { actor: handle, filter: 'posts_with_replies', limit } });
      const out = new Set();
      for (const it of j?.feed ?? []) {
        if (lc(it?.post?.author?.handle) !== lc(handle) || !it.reply) continue;
        if (it.reply.parent?.uri) out.add(it.reply.parent.uri);
        if (it.reply.root?.uri) out.add(it.reply.root.uri);
      }
      return out;
    },
  };
}

// ---- Mastodon (read only, no login) -----------------------------------------------------------------------------
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
// The text of a Mastodon post (it comes as HTML): paragraphs and line breaks become spaces, links keep their full address, hashtags and @names keep their signs.
export function htmlToText(html) {
  return String(html ?? '')
    .replace(/<br\s*\/?>|<\/(p|div|li|blockquote)>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') {
        const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

// What is attached to a Mastodon post, in the same few words as describeEmbed gives for Bluesky (the list holds only text; Claude cannot see pictures).
export function describeMastodonMedia(s) {
  const media = s?.media_attachments ?? [];
  const parts = [];
  const alts = (items) => items.map((m) => brief(m?.description, 160)).filter(Boolean);
  const images = media.filter((m) => m?.type === 'image');
  if (images.length) parts.push(`${images.length > 1 ? `${images.length} images` : 'image'}${alts(images).length ? `: ${alts(images).join(' / ')}` : ', no description'}`);
  const videos = media.filter((m) => m?.type === 'video' || m?.type === 'gifv');
  if (videos.length) parts.push(`video${alts(videos).length ? `: ${alts(videos).join(' / ')}` : ', no description'}`);
  if (media.some((m) => m?.type === 'audio')) parts.push('audio');
  if (s?.card?.title) parts.push(`link card: ${brief(s.card.title, 100)}`);
  return parts.length ? parts.join('; ') : null;
}

// A status from a Mastodon server -> the post shape that evaluate() reads (the shape of a Bluesky post).
// `home` is the server we read from and our account lives on: the link we give the owner opens the post on THAT server, where he is logged in, so one tap is enough to reply.
// (The id in a status is the id on the server we asked, not on the post's own server, so the link must use that server too.)
// Boosts are skipped (null): the original post is in the timeline by itself.
export function fromMastodon(s, home) {
  if (!s || s.reblog || !s.id || !s.account) return null;
  const local = String(s.account.acct ?? '');
  let host = '';
  try { host = new URL(s.account.url).hostname; } catch { /* no address */ }
  const acct = local.includes('@') ? local : `${local}@${host || home}`;
  const html = String(s.content ?? '');
  const anchors = (html.match(/<a\s[^>]*>/gi) ?? []).filter((a) => !/\b(hashtag|mention)\b/i.test(a));
  const url = `https://${home}/@${local}/${s.id}`;
  return {
    uri: url,
    webUrl: url,
    origin: typeof s.url === 'string' && s.url !== url ? s.url : undefined, // the post's own page on its own server (a second way to open it)
    author: {
      handle: acct,
      displayName: String(s.account.display_name ?? '').replace(/:[A-Za-z0-9_]+:/g, '').replace(/\s+/g, ' ').trim(),
      bot: s.account.bot === true,
      noindex: s.account.noindex === true,
      followers: Number.isFinite(s.account.followers_count) ? s.account.followers_count : null, // big accounts do not notice a boost
      note: htmlToText(s.account.note),
      labels: [],
    },
    record: {
      text: htmlToText(html),
      createdAt: s.created_at,
      langs: s.language ? [s.language] : undefined,
      facets: anchors.length ? [{ features: anchors.map(() => ({ $type: 'mastodon#link' })) }] : undefined,
      reply: s.in_reply_to_id ? { parent: {} } : undefined,
    },
    likeCount: s.favourites_count ?? 0,
    replyCount: s.replies_count ?? 0,
    repostCount: s.reblogs_count ?? 0, // the boost list leaves out posts that are popular already
    visibility: s.visibility ?? null,
    labels: [],
    sensitive: s.sensitive === true || !!String(s.spoiler_text ?? '').trim(),
    mediaNote: describeMastodonMedia(s),
  };
}

const USER_AGENT = 'saveandplay-comments/1.0 (+https://saveandplay.com)';
export function createMastodonApi({ instance, token = null, fetchImpl = globalThis.fetch, base = process.env.MASTODON_API_BASE || `https://${instance}`, timeoutMs = Number(process.env.COMMENTS_TIMEOUT_MS) || 20000, retryMs = Number(process.env.COMMENTS_RETRY_MS) || 2000 } = {}) {
  async function call(path, params = {}, attempt = 0) {
    const url = new URL(path, base);
    for (const [k, v] of Object.entries(params)) {
      if (Array.isArray(v)) for (const x of v) url.searchParams.append(k, String(x));
      else if (v != null) url.searchParams.set(k, String(v));
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': USER_AGENT, ...(token ? { authorization: `Bearer ${token}` } : {}) }, signal: ctl.signal });
    } catch (e) {
      clearTimeout(timer);
      if (attempt < 1) { await sleep(retryMs); return call(path, params, attempt + 1); }
      throw Object.assign(new Error(`cannot reach ${base}: ${e.message}`), { code: 'network' });
    }
    clearTimeout(timer);
    if ((res.status === 429 || res.status >= 500) && attempt < 1) { await sleep(retryMs); return call(path, params, attempt + 1); }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    if (!res.ok) throw Object.assign(new Error(json?.error || `HTTP ${res.status}`), { code: res.status === 401 || res.status === 403 ? 'auth' : `http-${res.status}`, status: res.status });
    return json;
  }
  return {
    async login() { /* the public timelines need no account */ },
    // The newest posts with a hashtag ("tag" or "tag+othertag"), newest first, up to `pages` pages. It stops early at posts older than `since`.
    async search(query, { since, limit = 40, pages = 1 } = {}) {
      const q = parseTagQuery(query);
      if (!q) throw new Error(`not a hashtag: ${query}`);
      const per = Math.max(1, Math.min(40, limit));
      const out = [];
      let maxId;
      for (let i = 0; i < Math.max(1, pages); i++) {
        const list = await call(`/api/v1/timelines/tag/${encodeURIComponent(q.tag)}`, { limit: per, max_id: maxId, 'all[]': q.all });
        if (!Array.isArray(list)) throw new Error('unexpected answer from Mastodon');
        for (const s of list) { const p = fromMastodon(s, instance); if (p) out.push(p); }
        const last = list.at(-1);
        if (list.length < per || !last?.id) break;
        if (since && Date.parse(last.created_at) < Date.parse(since)) break;
        maxId = last.id;
      }
      return out;
    },
    async feedPosts() { throw new Error('feeds are not used for Mastodon'); },
    // The ids of the posts our account already boosted (the boost list never offers them again). Our public feed, boosts included.
    async ownBoosted(handle, limit = 40) {
      const acct = await call('/api/v1/accounts/lookup', { acct: String(handle).split('@')[0] });
      const list = await call(`/api/v1/accounts/${acct?.id}/statuses`, { limit: Math.min(40, limit) });
      const out = new Set();
      for (const s of Array.isArray(list) ? list : []) if (s?.reblog?.id) out.add(String(s.reblog.id));
      return out;
    },
    // The ids of the posts our account already answered (the post it replied to), so they are never offered again.
    async ownReplied(handle, limit = 40) {
      const acct = await call('/api/v1/accounts/lookup', { acct: String(handle).split('@')[0] });
      const list = await call(`/api/v1/accounts/${acct?.id}/statuses`, { limit: Math.min(40, limit), exclude_reblogs: 'true' });
      const out = new Set();
      for (const s of Array.isArray(list) ? list : []) if (s?.in_reply_to_id) out.add(String(s.in_reply_to_id));
      return out;
    },
  };
}

// ---- choosing posts ---------------------------------------------------------------------------------------------
const BAD_LABELS = new Set(['porn', 'sexual', 'nudity', 'graphic-media', 'gore']);
const hasAny = (text, words) => (words ?? []).find((w) => text.includes(lc(w))) ?? null;
// What is attached to the post, in a few words, because the list holds only the text and Claude cannot see pictures:
// pictures (with the author's description if there is one), video, a link card, or a quoted post. Null when nothing is attached.
const brief = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
export function describeEmbed(embed) {
  if (!embed) return null;
  const both = String(embed.$type ?? '').endsWith('recordWithMedia#view');
  const media = both ? embed.media : embed;
  const quoted = both ? embed.record?.record : embed.record;
  const type = String(media?.$type ?? '');
  const parts = [];
  if (type.endsWith('images#view')) {
    const images = media.images ?? [];
    const alts = images.map((i) => brief(i?.alt, 160)).filter(Boolean);
    parts.push(`${images.length > 1 ? `${images.length} images` : 'image'}${alts.length ? `: ${alts.join(' / ')}` : ', no description'}`);
  } else if (type.endsWith('video#view')) {
    parts.push(`video${media.alt ? `: ${brief(media.alt, 160)}` : ', no description'}`);
  } else if (type.endsWith('external#view')) {
    parts.push(`link card: ${brief(media.external?.title, 100)}`);
  }
  if (quoted && String(quoted.$type ?? '').endsWith('viewRecord')) parts.push(`quotes @${quoted.author?.handle ?? '?'}: ${brief(quoted.value?.text, 140)}`);
  return parts.length ? parts.join('; ') : null;
}
export const webUrl = (post) => post.webUrl ?? `https://bsky.app/profile/${post.author.handle}/post/${post.uri.split('/').pop()}`;
// Has our account answered this post? Bluesky remembers post addresses (at://...), Mastodon remembers post ids.
const isAnswered = (set, uri) => set.has(uri) || set.has(postKey(uri));

// Whole-word match (so "switch" does not match "switching", "ds" does not match "kids"). Words may hold spaces. Hashtags count: "#pcgaming" has the word pcgaming.
const hasWord = (text, words) => (words ?? []).find((w) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(lc(w))}([^\\p{L}\\p{N}]|$)`, 'u').test(text)) ?? null;

// A rough guess whether the text is not English, because the "langs" tag of a post is often missing or wrong (a post can list "en" and still be Portuguese or Japanese).
const NOT_ENGLISH = new Set(('você voce não nao uma para com mais leia está jogo jogos ' + 'los las una por con más juego juegos ' + 'und ist nicht ein eine mit für auf der das spiel ' + 'les une est pas pour dans vous jeu jeux avec sur ' + 'della sono giochi gioco ' + 'het een niet ik').split(' '));
const ENGLISH = new Set('the and is to of in it for you this that with on are was my have just so but not be as at your if can what how'.split(' '));
export function looksNotEnglish(text) {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (!letters.length) return false;
  const other = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Thai}\p{Script=Devanagari}\p{Script=Hebrew}]/gu) ?? [];
  if (other.length / letters.length > 0.3) return true;
  let foreign = 0, english = 0;
  for (const w of lc(text).split(/[^\p{L}]+/u)) { if (NOT_ENGLISH.has(w)) foreign++; else if (ENGLISH.has(w)) english++; }
  return foreign >= 2 && foreign >= english;
}

// keep:true with a candidate, or keep:false with the reason (the reasons are counted in the report so the rules can be tuned).
export function evaluate(post, cfg, { now = Date.now(), group = null, query = null, ownReplied = new Set(), shown = new Set() } = {}) {
  if (cfg.mode === 'boost') return evaluateBoost(post, cfg, { now, group, query, ownReplied, shown });
  const no = (reason) => ({ keep: false, reason });
  const rec = post?.record ?? {};
  const text = String(rec.text ?? '').replace(/\s+/g, ' ').trim();
  const low = lc(text);
  const handle = post?.author?.handle ?? '';
  const name = lc(post?.author?.displayName);
  if (!post?.uri || !text || !handle) return no('empty');
  if (lc(handle) === lc(cfg.handle)) return no('own post');
  if (isAnswered(ownReplied, post.uri)) return no('already answered');
  if (shown.has(postKey(post.uri))) return no('already shown');
  const created = Date.parse(rec.createdAt ?? post.indexedAt ?? '');
  if (!Number.isFinite(created)) return no('no date');
  const ageH = (now - created) / 36e5;
  if (ageH > cfg.maxAgeHours) return no('too old');
  if (ageH < -1) return no('date in the future');
  const langs = rec.langs;
  if (Array.isArray(langs) && langs.length && !langs.some((l) => lc(l).startsWith(cfg.language))) return no('other language');
  if (looksNotEnglish(text)) return no('other language (text)');
  const labels = [...(post.labels ?? []), ...(post.author?.labels ?? [])].map((l) => lc(l?.val));
  if (labels.some((l) => BAD_LABELS.has(l))) return no('adult or graphic label');
  if (Array.isArray(post.threadgate?.record?.allow)) return no('replies are limited');
  // Mastodon only (these fields are missing on a Bluesky post): a bot account, a content warning, a person who asked not to be found, a profile that says "no bots / no promo".
  if (post.author?.bot) return no('bot, shop or studio');
  if (post.sensitive) return no('content warning');
  if (post.author?.noindex) return no('hidden from search');
  if (hasAny(lc(post.author?.note), cfg.skipBioWords)) return no('profile says no bots or promo');
  // A Bluesky name is name.server.tld; a Mastodon name is name@server. The words are looked for in the user name; for a Mastodon server also as whole parts of its address (gamedev.place, gamer-geek-news.com).
  const at = handle.indexOf('@');
  const who = lc(at > 0 ? handle.slice(0, at) : handle.split('.')[0]);
  const domain = at > 0 ? lc(handle.slice(at + 1)) : '';
  const domainParts = domain.split(/[.-]/);
  if (domain && (cfg.skipDomains ?? []).some((d) => domain === lc(d) || domain.endsWith(`.${lc(d)}`))) return no('bot, shop or studio');
  if ((cfg.skipAuthorWords ?? []).some((w) => who.includes(lc(w)) || domainParts.includes(lc(w)) || new RegExp(`(^|[^a-z0-9])${esc(lc(w))}([^a-z0-9]|$)`).test(name))) return no('bot, shop or studio');
  if (text.length < cfg.minChars) return no('too short');
  if (text.length > cfg.maxChars) return no('too long');
  if (hasAny(low, cfg.skipWords) || hasAny(name, cfg.skipWords)) return no('skip word');
  const g = cfg.groups?.[group] ?? cfg.feeds?.find((f) => f.name === group) ?? {};
  // A group may name its own required words instead of the account's (the GTA group: "gta", "fivem"... instead of "game", "steam").
  const need = g.requireAnyWord ?? cfg.requireAnyWord;
  if (need?.length && !hasAny(low, need)) return no('not about games');
  if (cfg.consoleWords?.length && hasWord(low, cfg.consoleWords) && !hasWord(low, cfg.pcWords)) return no('console only');
  const features = (rec.facets ?? []).flatMap((f) => f.features ?? []);
  const links = features.filter((x) => String(x?.$type).endsWith('#link')).length;
  if (links > 1) return no('many links');
  const tags = Math.max(features.filter((x) => String(x?.$type).endsWith('#tag')).length, (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length);
  if (links >= 1 && tags >= 3) return no('promo (link and hashtags)');
  if (cfg.maxHashtags != null && tags > cfg.maxHashtags) return no('too many hashtags'); // niche accounts: a post with a pile of hashtags is a creator's content, not a conversation

  const likes = post.likeCount ?? 0;
  const replies = post.replyCount ?? 0;
  const question = text.includes('?') || !!hasAny(low, cfg.questionWords);
  // Mastodon hashtag timelines are full of news and shop posts with a link; a real person with a question rarely adds a link.
  if (cfg.skipLinkPosts && links >= 1 && !question) return no('link post, not a question');
  if (g.requireQuestion && !question) return no('not a question'); // a group or a feed may accept only posts that ask something (feeds are full of creators' content)
  const topic = !!hasAny(low, cfg.topicWords);
  let score = (g.weight ?? 1);
  if (question) score += 3;
  if (topic) score += 2;
  if (replies <= 2) score += 1;
  if (replies > 15) score -= 2;
  if (likes >= 1 && likes <= 30) score += 1;
  if (ageH <= 6) score += 1;
  if (score < cfg.minScore) return no('low score');
  const heated = !!g.heated || (cfg.heatedPatterns ?? []).some((p) => new RegExp(p, 'i').test(text));
  return {
    keep: true,
    candidate: { uri: post.uri, url: webUrl(post), handle, name: post.author.displayName ?? '', text, createdAt: new Date(created).toISOString(), likes, replies, group, query, score, question, heated, isReply: !!rec.reply, origin: post.origin, media: post.mediaNote !== undefined ? post.mediaNote : describeEmbed(post.embed) },
  };
}

// ---- the boost list (mastodon-boosts, the owner's decision of 17 Dec 2026) ------------------------------------------
// A post worth BOOSTING: the own post of a real person or of a small developer about a PC game, best of all a sale, a free game or a find.
// A boost shows the post on our profile as it is, so the rules ask what we would be glad to show there. No question is needed, and a link
// and hashtags are fine (a developer's sale post has both). Big accounts and posts that many boosted already are left out: they do not notice us.
// The skip words of this mode are whole words or phrases (a politics word must not catch "computing").
const PERCENT_OFF = /\b\d{1,3}\s?%\s?off\b|-\d{1,2}\s?%/iu; // "40% off", "100% off", "-35%"
export function evaluateBoost(post, cfg, { now = Date.now(), group = null, query = null, ownReplied = new Set(), shown = new Set() } = {}) {
  const no = (reason) => ({ keep: false, reason });
  const rec = post?.record ?? {};
  const text = String(rec.text ?? '').replace(/\s+/g, ' ').trim();
  const low = lc(text);
  const handle = post?.author?.handle ?? '';
  const name = lc(post?.author?.displayName);
  if (!post?.uri || !text || !handle) return no('empty');
  if (lc(handle) === lc(cfg.handle)) return no('own post');
  if (isAnswered(ownReplied, post.uri)) return no('already boosted'); // the finder passes the posts WE boosted here
  if (shown.has(postKey(post.uri))) return no('already shown');
  if (rec.reply) return no('a reply, not a post');
  const created = Date.parse(rec.createdAt ?? post.indexedAt ?? '');
  if (!Number.isFinite(created)) return no('no date');
  const ageH = (now - created) / 36e5;
  if (ageH > cfg.maxAgeHours) return no('too old');
  if (ageH < -1) return no('date in the future');
  const langs = rec.langs;
  if (Array.isArray(langs) && langs.length && !langs.some((l) => lc(l).startsWith(cfg.language))) return no('other language');
  if (looksNotEnglish(text)) return no('other language (text)');
  const labels = [...(post.labels ?? []), ...(post.author?.labels ?? [])].map((l) => lc(l?.val));
  if (labels.some((l) => BAD_LABELS.has(l))) return no('adult or graphic label');
  if (post.visibility && post.visibility !== 'public') return no('not public');
  if (post.author?.bot) return no('bot account');
  if (post.sensitive) return no('content warning');
  if (post.author?.noindex) return no('hidden from search');
  if (hasAny(lc(post.author?.note), cfg.skipBioWords)) return no('profile says no bots or promo');
  const at = handle.indexOf('@');
  const who = lc(at > 0 ? handle.slice(0, at) : handle.split('.')[0]);
  const domain = at > 0 ? lc(handle.slice(at + 1)) : '';
  const domainParts = domain.split(/[.-]/);
  if (domain && (cfg.skipDomains ?? []).some((d) => domain === lc(d) || domain.endsWith(`.${lc(d)}`))) return no('bridge or other network');
  if ((cfg.skipAuthorWords ?? []).some((w) => who.includes(lc(w)) || domainParts.includes(lc(w)) || new RegExp(`(^|[^a-z0-9])${esc(lc(w))}([^a-z0-9]|$)`).test(name))) return no('shop, news or feed');
  if (/[a-z0-9-]\.(com|net|org|cc|gg|io|co|tv|news|info|mx|de|fr|uk|eu|me|xyz|shop|store)\b/i.test(name)) return no('shop, news or feed'); // a site's name ("DreamStation.cc") is a site, not a person
  if (text.length < cfg.minChars) return no('too short');
  if (text.length > cfg.maxChars) return no('too long');
  if (hasWord(low, cfg.skipWords) || hasWord(name, cfg.skipWords)) return no('skip word');
  const g = cfg.groups?.[group] ?? {};
  const need = g.requireAnyWord ?? cfg.requireAnyWord; // a group may name its own required words, as in the reply list
  if (need?.length && !hasAny(low, need)) return no('not about games');
  if (cfg.consoleWords?.length && hasWord(low, cfg.consoleWords) && !hasWord(low, cfg.pcWords)) return no('console only');
  if ((cfg.heatedPatterns ?? []).some((p) => new RegExp(p, 'i').test(text))) return no('heated topic');
  const features = (rec.facets ?? []).flatMap((f) => f.features ?? []);
  const links = features.filter((x) => String(x?.$type).endsWith('#link')).length;
  if (links > 2) return no('many links');
  const tags = Math.max(features.filter((x) => String(x?.$type).endsWith('#tag')).length, (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length);
  if (cfg.maxHashtags != null && tags > cfg.maxHashtags) return no('too many hashtags');
  const boosts = post.repostCount ?? 0;
  if (cfg.maxBoosts != null && boosts > cfg.maxBoosts) return no('popular already');
  const followers = post.author?.followers;
  if (cfg.maxFollowers != null && Number.isFinite(followers) && followers > cfg.maxFollowers) return no('big account');

  const likes = post.likeCount ?? 0;
  const replies = post.replyCount ?? 0;
  const deal = PERCENT_OFF.test(text) || !!hasWord(low, cfg.dealWords);
  const media = post.mediaNote !== undefined ? post.mediaNote : describeEmbed(post.embed);
  let score = g.weight ?? 1;
  if (deal) score += 3;
  if (media) score += 1;
  if (likes >= 1 && likes <= 50) score += 1;
  if (ageH <= 6) score += 1;
  if (replies > 20) score -= 2;
  if (score < cfg.minScore) return no('low score');
  return {
    keep: true,
    candidate: { uri: post.uri, url: webUrl(post), handle, name: post.author.displayName ?? '', text, createdAt: new Date(created).toISOString(), likes, replies, boosts, followers: Number.isFinite(followers) ? followers : null, group, query, score, deal, question: false, heated: false, isReply: false, origin: post.origin, media },
  };
}

// ---- rotation, pool, report -------------------------------------------------------------------------------------
// Up to `queriesPerGroup` queries (default 1) from each of n DIFFERENT groups per run; the next run goes on with the next groups and the next queries of each group.
// A group can set its own `pages` (how deep to read a busy search or hashtag), it is passed on with the query.
export function pickQueries(cfg, state, n = cfg.queriesPerRun) {
  const names = Object.keys(cfg.groups).filter((g) => cfg.groups[g].enabled !== false);
  if (!names.length) return [];
  state.cursor ??= 0;
  state.next ??= {};
  const take = Math.min(n, names.length);
  const per = Math.max(1, Math.floor(Number(cfg.queriesPerGroup) || 1));
  const out = [];
  for (let i = 0; i < take; i++) {
    const g = names[(state.cursor + i) % names.length];
    const qs = cfg.groups[g].queries;
    for (let j = 0; j < Math.min(per, qs.length); j++) {
      const k = (state.next[g] ?? 0) % qs.length;
      out.push({ group: g, query: qs[k], ...(cfg.groups[g].pages ? { pages: cfg.groups[g].pages } : {}) });
      state.next[g] = k + 1;
    }
  }
  state.cursor = (state.cursor + take) % names.length;
  return out;
}

// The pool holds every fresh candidate found in the last hours, so a run does not hide what the previous run found.
// Posts found in earlier runs stay in the pool for a while. They are checked again by the CURRENT rules every time, so a new rule (or a switched-off group) takes effect at once and does not wait for old posts to expire.
// Only the saved candidate is available here (no labels, no attached links), so the check uses the text, the author and the numbers.
function recheck(c, cfg, now) {
  const g = cfg.groups?.[c.group] ?? cfg.feeds?.find((f) => f.name === c.group);
  if (g?.enabled === false) return { keep: false, reason: 'source switched off' };
  const links = (String(c.text).match(/https?:\/\/\S+/g) ?? []).map(() => ({ $type: 'app.bsky.richtext.facet#link' }));
  const post = {
    uri: c.uri, webUrl: c.url, origin: c.origin, author: { handle: c.handle, displayName: c.name, followers: c.followers ?? null }, likeCount: c.likes, replyCount: c.replies, repostCount: c.boosts ?? 0, mediaNote: c.media ?? null,
    record: { text: c.text, createdAt: c.createdAt, facets: links.length ? [{ features: links }] : undefined, reply: c.isReply ? { parent: {} } : undefined },
  };
  return evaluate(post, cfg, { now, group: c.group, query: c.query });
}

export function updatePool(state, found, cfg, now, ownReplied = new Set(), shown = new Set()) {
  state.pool ??= {};
  const fresh = new Set(found.map((c) => c.uri));
  const removed = {};
  for (const [uri, c] of Object.entries(state.pool)) {
    if (fresh.has(uri)) continue;
    const r = recheck(c, cfg, now);
    if (r.keep) state.pool[uri] = { ...c, ...r.candidate, media: c.media, firstSeen: c.firstSeen };
    else { delete state.pool[uri]; if (!['too old'].includes(r.reason)) removed[r.reason] = (removed[r.reason] ?? 0) + 1; }
  }
  for (const c of found) state.pool[c.uri] = { ...c, firstSeen: state.pool[c.uri]?.firstSeen ?? new Date(now).toISOString() };
  for (const [uri, c] of Object.entries(state.pool)) {
    if ((now - Date.parse(c.createdAt)) / 36e5 > cfg.maxAgeHours || isAnswered(ownReplied, uri) || shown.has(postKey(uri))) delete state.pool[uri];
  }
  const all = Object.values(state.pool).sort((a, b) => b.score - a.score || Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return { normal: all.filter((c) => !c.heated).slice(0, cfg.maxCandidates), heated: all.filter((c) => c.heated).slice(0, cfg.maxHeated), removed };
}

const ago = (iso, now) => {
  const h = (now - Date.parse(iso)) / 36e5;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))}m` : `${Math.round(h)}h`;
};

export const reportLine = (c, i, now) => `${i + 1}. @${c.handle}${c.name ? ` (${c.name.slice(0, 40)})` : ''} · ${ago(c.createdAt, now)} · likes ${c.likes} · replies ${c.replies}${c.boosts != null ? ` · boosts ${c.boosts}` : ''}${c.question ? ' · question' : ''}${c.deal ? ' · deal' : ''} · ${c.group}\n   ${c.url}${c.origin ? `\n   original: ${c.origin}` : ''}\n   ${c.text.slice(0, 280)}${c.media ? `\n   [${c.media}]` : ''}`;

export function renderReport(id, account, { searched, stats, picked, now }) {
  const line = (c, i) => reportLine(c, i, now);
  const out = [
    `# ${account.mode === 'boost' ? 'Boost' : 'Comment'} candidates: ${id} (@${account.handle})`,
    `Made ${new Date(now).toISOString().slice(0, 16)}Z. Searched: ${searched.map((s) => `${s.group}: ${s.query}`).join(' | ') || 'nothing'}.`,
    `Posts below: ${picked.normal.length}${picked.heated.length ? ` + ${picked.heated.length} heated` : ''}. Dropped in this run: ${Object.entries(stats).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}.`,
    '',
    account.mode === 'boost' ? '## Posts to boost (shared as they are, no text of ours)' : '## Posts',
    picked.normal.length ? picked.normal.map(line).join('\n') : '(no fresh fitting posts right now)',
  ];
  if (picked.heated.length) out.push('', '## Heated topics (AI debates etc.): reply only neutrally, with facts', picked.heated.map(line).join('\n'));
  return out.join('\n') + '\n';
}
