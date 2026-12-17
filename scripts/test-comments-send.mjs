// Tests for sending the approved replies (drafts, the owner's "ок" and "стоп", the sender, the daily numbers).
// No internet and no real account: small fake Bluesky servers run on this computer.
//   npm run comments:test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commentAccounts, file } from './lib/comments.mjs';
import { sendSettings, sendProblems, replyProblems, graphemes, similarity, linkFacets, gapMs, stampOf, pendingItems, itemKey, kindOf, sentWithin, earlierTexts } from './lib/comments-send.mjs';
import { fullAcct, withMention } from './lib/mastodon-posts.mjs';

const PASSWORD = 'test-password-not-real';
const ME = { did: 'did:plc:me', handle: 'saveandplay.com' };
const main = commentAccounts('prices')[0].account;
const S = sendSettings(main);

// ---- the text rules -----------------------------------------------------------------------------------------------
test('settings: Bluesky accounts send with their own password; Mastodon sends with its own token (16 Dec 2026)', () => {
  const by = Object.fromEntries(commentAccounts().map(({ id, account }) => [id, sendSettings(account)]));
  assert.equal(by.prices.enabled, true);
  assert.equal(by['prices-wide'].enabled, true, 'the wide mode is the same account');
  assert.equal(by['prices-wide'].dailyLimit, 30, 'the wide mode has the same ceiling of 30 a day');
  assert.equal(by.prices.dailyLimit, 30);
  for (const [id, env] of [['cozy', 'BSKY_APP_PASSWORD_COZY'], ['retro', 'BSKY_APP_PASSWORD_RETRO'], ['cozy-wide', 'BSKY_APP_PASSWORD_COZY'], ['retro-wide', 'BSKY_APP_PASSWORD_RETRO']]) {
    assert.equal(by[id].enabled, true, `${id} sends`);
    assert.equal(by[id].passwordEnv, env, `${id} uses the app password of its own account, never the main one`);
    assert.equal(by[id].dailyLimit, 30, `${id}: the ceiling is 30 a day`);
    assert.equal(by[id].allowLinks, false, `${id} keeps the text rules of the main account`);
    assert.ok(by[id].blockNames.includes('gg.deals'), `${id} keeps the list of names that are never written`);
  }
  for (const id of ['mastodon-prices', 'mastodon-prices-wide']) {
    assert.equal(by[id].enabled, true, `${id} sends`);
    assert.equal(by[id].platform, 'mastodon');
    assert.equal(by[id].tokenEnv, 'MASTODON_ACCESS_TOKEN', `${id} sends with the Mastodon token`);
    assert.equal(by[id].passwordEnv, null, `${id} never uses a Bluesky password`);
    assert.equal(by[id].dailyLimit, 10, `${id}: the owner's ceiling for Mastodon is 10 a day`);
    assert.equal(by[id].allowLinks, false, `${id} keeps the text rules of the main account`);
    assert.equal(by[id].allowHashtags, false, `${id}: no hashtags in replies`);
    assert.ok(by[id].blockNames.includes('gg.deals'), `${id} keeps the list of names that are never written`);
  }
  for (const { id, account } of commentAccounts()) assert.deepEqual(sendProblems(account), [], id);
  assert.equal(S.passwordEnv, 'BSKY_APP_PASSWORD');
  assert.ok(S.gapSeconds[0] >= 60, 'at least a minute between replies while the repository is public');
});

test('settings: a niche account that searches under the main login cannot send with the main password', () => {
  const cozy = commentAccounts('cozy')[0].account;
  const bad = { ...cozy, send: { enabled: true, handle: cozy.handle, passwordEnv: cozy.passwordEnv } };
  assert.match(sendProblems(bad).join(' '), /app password of this account itself/);
  assert.deepEqual(sendProblems({ ...bad, send: { ...bad.send, passwordEnv: 'BSKY_APP_PASSWORD_COZY' } }), []);
  const m = { ...main, platform: 'mastodon', send: { ...main.send, handle: main.handle } };
  assert.match(sendProblems(m).join(' '), /tokenEnv is missing/);
  assert.match(sendProblems(m).join(' '), /passwordEnv must be null for Mastodon/);
  assert.deepEqual(sendProblems({ ...m, send: { ...m.send, passwordEnv: null, tokenEnv: 'MASTODON_ACCESS_TOKEN' } }), []);
  assert.match(sendProblems({ ...main, platform: 'nostr', send: { ...main.send, handle: main.handle } }).join(' '), /only for Bluesky and Mastodon/);
});

test('reply rules: good replies pass', () => {
  const ok = [
    'Backlog first is a solid plan. If you do wait, look at the price history before buying so you know what a real low looks like.',
    'Nice find. Worth remembering that GOG copies are DRM-free, so you can keep the installer and play offline whenever you like.',
    "On Steam's search page you can narrow results by operating system, so you only see games with a Mac version.",
    'Waiting it out paid off, nice. Hope the scares lived up to it 👻',
    'GOG.com sells every game DRM-free, and itch.io is DRM-free too.',
  ];
  for (const t of ok) assert.deepEqual(replyProblems(t, { s: S, context: 'Should I buy it on Steam now or wait?' }), [], t);
});

test('reply rules: each problem is named', () => {
  const p = (t, context = 'Is this game worth it on Steam?', extra = {}) => replyProblems(t, { s: S, context, ...extra }).join(' | ');
  assert.match(p(''), /empty/);
  assert.match(p('a'.repeat(301)), /too long: 301 characters, the limit is 300/);
  assert.match(p('Check https://saveandplay.com/deals/gog/x/ for it'), /has a link/);
  assert.match(p('Prices on saveandplay.com are tracked daily.'), /names the site saveandplay\.com|names "saveandplay"/);
  assert.match(p('Try gg.deals to compare the prices first.'), /names "gg\.deals"/);
  assert.equal(p('gg.deals is a handy one. Check whether a price is from an official store.', 'I always use gg.deals before buying'), '', 'fine when the author named it first');
  assert.match(p('Kinguin is a marketplace, so check the seller rating first.'), /names "kinguin"/);
  assert.match(p('This one is great #pcgaming'), /hashtag/);
  assert.equal(p('My #1 pick for a long flight is a short puzzle game.'), '', '#1 is not a hashtag');
  assert.match(p('@someone.bsky.social has a good list for that'), /starts with @name/);
  assert.match(p('Ask @someone.bsky.social, they know this genre well.'), /mentions someone/);
  assert.match(p('Great pick 🎮🔥'), /2 emoji, at most 1/);
  assert.match(p('Это хорошая игра для вечера.'), /Russian letters/);
  assert.match(p('"Nice find, enjoy the game tonight."'), /in quotes/);
  assert.match(p('Reply: nice find, enjoy the game.'), /label/);
  assert.match(p('It is $9.99 on GOG right now, a good price.'), /price or a discount that is not in the post \(\$9\.99\)/);
  assert.match(p('It is 75% off on GOG this week.'), /75%/);
  assert.equal(p('At $2 that is a steal, enjoy it.', 'Found a $2 game on GOG!'), '', 'a price the author wrote is fine');
  assert.equal(p('I agree 100% with waiting for the sale.'), '', '"100%" is not a discount');
  assert.match(p('Follow us for more tips like this.'), /follow us/);
  assert.match(p('That is the lowest ever price for it.'), /lowest ever/);
});

test('reply rules: repeats and near-repeats are caught, in the batch and against earlier replies', () => {
  const a = 'Backlog first is a solid plan. If you wait, check the price history so you know what a real low looks like.';
  const b = 'Backlog first is a solid plan. If you wait, check the price history so you know what a good low looks like.';
  const c = 'Nice find. GOG copies are DRM-free, so you can keep the installer and play offline whenever you like.';
  assert.ok(similarity(a, b) >= 0.6, `a and b are near-copies (${similarity(a, b).toFixed(2)})`);
  assert.ok(similarity(a, c) < 0.2, 'different replies are not alike');
  assert.match(replyProblems(a, { s: S, earlier: [{ text: a, at: '2026-10-19T10:00:00Z' }] }).join(), /same text was already used \(2026-10-19\)/);
  assert.match(replyProblems(b, { s: S, earlier: [{ text: a, at: '2026-10-19T10:00:00Z' }] }).join(), /too similar to an earlier reply/);
  assert.match(replyProblems(b, { s: S, batch: [{ n: 1, text: a }] }).join(), /too similar to draft 1/);
  assert.deepEqual(replyProblems(c, { s: S, earlier: [{ text: a }], batch: [{ n: 1, text: a }] }), []);
});

test('helpers: characters are counted like Bluesky does, links get byte positions, pauses depend on the repository', () => {
  assert.equal(graphemes('👨‍👩‍👧 ok'), 4, 'a family emoji is one character');
  const text = 'Café 👻 https://saveandplay.com/deals/gog/x/. Ad';
  const [f] = linkFacets(text);
  const bytes = Buffer.from(text, 'utf8');
  assert.equal(bytes.subarray(f.index.byteStart, f.index.byteEnd).toString('utf8'), 'https://saveandplay.com/deals/gog/x/', 'the dot after the link is not part of it');
  const s = { gapSeconds: [60, 180], gapSecondsPrivate: [15, 30] };
  const old = process.env.COMMENTS_GAP_SCALE;
  delete process.env.COMMENTS_GAP_SCALE;
  try {
    assert.equal(gapMs(s, false, () => 0), 60000);
    assert.equal(gapMs(s, false, () => 1), 180000);
    assert.equal(gapMs(s, true, () => 0.5), 22500);
  } finally { if (old != null) process.env.COMMENTS_GAP_SCALE = old; }
  assert.match(stampOf(Date.parse('2026-10-20T15:03:09Z')), /^20261020-150309$/);
});

// ---- a folder like the chat and the workflow have after "comments-branch.sh load" ------------------------------------
let seq = 0;
function tempRoot() {
  const root = mkdtempSync(join(tmpdir(), 'send-'));
  mkdirSync(join(root, 'data'));
  mkdirSync(join(root, 'drafts'));
  copyFileSync(file('data', 'comments-accounts.json'), join(root, 'data', 'comments-accounts.json'));
  return root;
}
const put = (root, name, data) => writeFileSync(join(root, 'drafts', name), JSON.stringify(data, null, 2));
const read = (root, name) => JSON.parse(readFileSync(join(root, 'drafts', name), 'utf8'));
const files = (root, prefix) => readdirSync(join(root, 'drafts')).filter((f) => f.startsWith(prefix)).sort();

function mkPost(o = {}) {
  const id = ++seq;
  const handle = o.handle ?? `author${id}.bsky.social`;
  return {
    uri: `at://did:plc:a${id}/app.bsky.feed.post/3p${id}`,
    cid: `cid${id}`,
    author: { did: `did:plc:a${id}`, handle, viewer: o.authorViewer ?? {} },
    record: { $type: 'app.bsky.feed.post', text: o.text ?? `Should I buy game number ${id} on Steam now or wait for a sale?`, createdAt: new Date(Date.now() - (o.ageH ?? 3) * 36e5).toISOString(), ...(o.reply ? { reply: o.reply } : {}) },
    viewer: o.viewer ?? {},
    likeCount: 0, replyCount: 0,
  };
}
const webUrl = (p) => `https://bsky.app/profile/${p.author.handle}/post/${p.uri.split('/').pop()}`;
const asCandidate = (p, extra = {}) => ({ uri: p.uri, url: webUrl(p), handle: p.author.handle, name: '', text: p.record.text, createdAt: p.record.createdAt, likes: 0, replies: 0, group: 'waitForSale', question: true, heated: false, media: null, ...extra });
const item = (n, p, text, extra = {}) => ({ n, uri: p.uri, url: webUrl(p), author: p.author.handle, context: p.record.text, text, edited: false, ...extra });
function approvedFile(root, items, { block = 'prices', agoMin = 1, stamp = '20261020-100000' } = {}) {
  const at = Date.now() - agoMin * 60000;
  const name = `comments-approved-${block}-${stamp}-${stampOf(at)}.json`;
  put(root, name, { account: block, handle: 'saveandplay.com', platform: 'bluesky', drafts: `comments-drafts-${block}-${stamp}.json`, approvedAt: new Date(at).toISOString(), items });
  return name;
}

const T = [
  'Backlog first is a solid plan. If you wait, check the price history so you know what a real low looks like.',
  'Nice find. GOG copies are DRM-free, so you can keep the installer and play offline whenever you like.',
  "Steam's search page can filter by operating system, so you only see games that run on your machine.",
  'Older RTS games are a safe bet for a low-end PC, and the store page lists the system requirements before you buy.',
  'Waiting it out paid off, nice. Hope the scares lived up to it.',
  'A controller helps a lot with that one, and the Steam Deck verified badge on the store page is worth a look.',
  'Demos are a great way to try before buying, and many of them stay up after the festival ends.',
  'Short games are perfect for a flight, and most of them save often so you can stop at any moment.',
];

function run(script, root, { env = {}, args = [], cwd } = {}) {
  const path = fileURLToPath(new URL(`./${script}`, import.meta.url));
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path, ...args], { cwd, env: { ...process.env, COMMENTS_ROOT: root, COMMENTS_RETRY_MS: '1', COMMENTS_GAP_SCALE: '0', GITHUB_STEP_SUMMARY: '', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('close', (code) => resolve({ code, out }));
  });
}
const drafts = (root, args, env) => run('comments-drafts.mjs', root, { args, env });

// ---- the chat: drafts and the owner's "ок" ---------------------------------------------------------------------------
function chatRoot() {
  const root = tempRoot();
  const posts = [mkPost(), mkPost({ text: 'Found a $2 game on GOG, is it any good for a long flight?' }), mkPost(), mkPost()];
  put(root, 'comments-prices.json', { madeAt: new Date().toISOString(), normal: posts.map((p) => asCandidate(p)), heated: [] });
  writeFileSync(join(root, 'in.json'), JSON.stringify([
    { post: webUrl(posts[0]), text: T[0] },
    { post: webUrl(posts[1]), text: 'At $2 that is a steal. GOG copies are DRM-free, so it will run offline on the plane too.' },
    { post: posts[2].uri, text: T[2], verify: 'проверить, что фильтр по ОС есть в поиске Steam' },
    { post: webUrl(posts[3]), text: T[3] },
  ]));
  return { root, posts };
}

test('drafts: checked, numbered and saved BEFORE they are shown; the list shows the exact texts', async () => {
  const { root, posts } = chatRoot();
  const r = await drafts(root, ['new', '--account', 'prices', '--stamp', '20261020-150000', '--in', join(root, 'in.json')]);
  assert.equal(r.code, 0, r.out);
  const d = read(root, 'comments-drafts-prices-20261020-150000.json');
  assert.equal(d.items.length, 4);
  assert.deepEqual(d.items.map((x) => x.n), [1, 2, 3, 4]);
  assert.equal(d.items[2].uri, posts[2].uri, 'a post can be given by its at:// address too');
  assert.equal(d.items[2].verify, 'проверить, что фильтр по ОС есть в поиске Steam');
  assert.equal(d.handle, 'saveandplay.com');
  for (const it of d.items) assert.ok(r.out.includes(`   Reply: ${it.text}`), 'the exact text is printed');
  assert.match(r.out, /VERIFY: проверить/);
  assert.match(r.out, /Add drafts\/comments-drafts-prices-20261020-150000\.json to the SAVE command/);
  assert.match(r.out, /Room now: 30/);
  // saved drafts never change: the same stamp again is refused
  const again = await drafts(root, ['new', '--account', 'prices', '--stamp', '20261020-150000', '--in', join(root, 'in.json')]);
  assert.equal(again.code, 1);
  assert.match(again.out, /exists already/);
});

test('drafts: a draft with a problem saves nothing and says what to fix', async () => {
  const { root, posts } = chatRoot();
  const stranger = mkPost();
  writeFileSync(join(root, 'bad.json'), JSON.stringify([
    { post: webUrl(posts[0]), text: 'Check https://example.com for that.' },
    { post: webUrl(stranger), text: T[1] },
    { post: webUrl(posts[2]), text: 'Это хорошая игра.' },
  ]));
  const r = await drafts(root, ['new', '--account', 'prices', '--stamp', '20261020-150001', '--in', join(root, 'bad.json')]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /1: has a link/);
  assert.match(r.out, /2: .* is not in the list of prices/);
  assert.match(r.out, /3: has Russian letters/);
  assert.deepEqual(files(root, 'comments-drafts-'), []);
});

test('drafts: one reply per person, and an account without its own sending is sent by hand', async () => {
  const { root, posts } = chatRoot();
  const same = mkPost({ handle: posts[0].author.handle });
  const list = read(root, 'comments-prices.json');
  list.normal.push(asCandidate(same));
  put(root, 'comments-prices.json', list);
  writeFileSync(join(root, 'two.json'), JSON.stringify([{ post: webUrl(posts[0]), text: T[0] }, { post: webUrl(same), text: T[4] }]));
  const r = await drafts(root, ['new', '--account', 'prices', '--stamp', '20261020-150002', '--in', join(root, 'two.json')]);
  assert.equal(r.code, 1);
  assert.match(r.out, /2: a second draft for @author\d+\.bsky\.social in this batch/);
  // an account without its own sending (here Mastodon with its "send+" taken out) is still sent by hand
  const cfg = JSON.parse(readFileSync(join(root, 'data', 'comments-accounts.json'), 'utf8'));
  delete cfg.accounts['mastodon-prices']['send+'];
  writeFileSync(join(root, 'data', 'comments-accounts.json'), JSON.stringify(cfg));
  const byHand = await drafts(root, ['new', '--account', 'mastodon-prices', '--stamp', '20261020-150003', '--in', join(root, 'two.json')]);
  assert.equal(byHand.code, 4);
  assert.match(byHand.out, /SENT BY HAND/);
});

test('approve: "ок" takes every draft except VERIFY ones; numbers, skips and the owner\'s own texts work', async () => {
  const { root } = chatRoot();
  assert.equal((await drafts(root, ['new', '--account', 'prices', '--stamp', '20261020-150000', '--in', join(root, 'in.json')])).code, 0);
  let r = await drafts(root, ['approve', '--account', 'prices', '--ok', 'all']);
  assert.equal(r.code, 0, r.out);
  let [name] = files(root, 'comments-approved-');
  let a = read(root, name);
  assert.deepEqual(a.items.map((x) => x.n), [1, 2, 4], 'the VERIFY draft 3 is left out of a plain "ок"');
  assert.match(r.out, /VERIFY drafts the owner did not name: 3/);
  assert.match(r.out, /NEXT, ONE command: bash scripts\/comments-branch\.sh save drafts\/comments-approved-prices-20261020-150000-\d{8}-\d{6}\.json && gh workflow run "Send comments" -R alexbogota\/saveandplay --ref main/);
  // the same drafts again: nothing is approved twice
  r = await drafts(root, ['approve', '--account', 'prices', '--ok', 'all']);
  assert.match(r.out, /NOTHING TO SEND/);
  assert.match(r.out, /already approved and waiting/);

  // a fresh folder: only some numbers, one of them his own text, one VERIFY named on purpose
  const two = chatRoot();
  assert.equal((await drafts(two.root, ['new', '--account', 'prices', '--stamp', '20261020-150000', '--in', join(two.root, 'in.json')])).code, 0);
  r = await drafts(two.root, ['approve', '--account', 'prices', '--ok', '1,3', '--edit', '4', 'Older RTS games run well on a low-end PC. Keep your workers busy and scout early.']);
  assert.equal(r.code, 0, r.out);
  [name] = files(two.root, 'comments-approved-');
  a = read(two.root, name);
  assert.deepEqual(a.items.map((x) => x.n), [1, 3, 4]);
  assert.equal(a.items[2].text, 'Older RTS games run well on a low-end PC. Keep your workers busy and scout early.');
  assert.equal(a.items[2].edited, true);
  assert.ok(a.items[1].verify, 'a VERIFY draft goes when the owner names its number');

  // his own text with a problem: nothing is approved, the reason is given
  const three = chatRoot();
  assert.equal((await drafts(three.root, ['new', '--account', 'prices', '--stamp', '20261020-150000', '--in', join(three.root, 'in.json')])).code, 0);
  r = await drafts(three.root, ['approve', '--account', 'prices', '--ok', 'all', '--skip', '2', '--edit', '1', 'Get it on gg.deals, it is cheaper there.']);
  assert.equal(r.code, 1);
  assert.match(r.out, /1: names "gg\.deals"/);
  assert.deepEqual(files(three.root, 'comments-approved-'), []);
});

test('approve: old drafts cannot be approved, and the daily limit is told in advance', async () => {
  const { root, posts } = chatRoot();
  put(root, 'comments-drafts-prices-20261019-100000.json', { account: 'prices', handle: 'saveandplay.com', platform: 'bluesky', stamp: '20261019-100000', madeAt: new Date(Date.now() - 30 * 36e5).toISOString(), items: [item(1, posts[0], T[0])] });
  let r = await drafts(root, ['approve', '--account', 'prices', '--ok', 'all']);
  assert.equal(r.code, 1);
  assert.match(r.out, /TOO OLD/);
  // 29 replies went out in the last 24 h: only one more fits
  const sent = Array.from({ length: 29 }, (_, i) => ({ block: 'prices', handle: 'saveandplay.com', n: i + 1, uri: `at://did:plc:x/app.bsky.feed.post/old${i}`, author: `p${i}.bsky.social`, text: `old reply ${i}`, status: 'sent', at: new Date(Date.now() - 36e5).toISOString() }));
  put(root, 'comments-sent-20261020-090000.json', { madeAt: new Date().toISOString(), entries: sent });
  assert.equal((await drafts(root, ['new', '--account', 'prices', '--stamp', '20261020-150000', '--in', join(root, 'in.json')])).code, 0);
  r = await drafts(root, ['approve', '--account', 'prices', '--ok', '1,2,4']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /DAILY LIMIT: only 1 more fit/);
});

// ---- the sender ----------------------------------------------------------------------------------------------------
function fakeBluesky({ posts = [], thread = {}, failText = null, identity = ME, feed = [] } = {}) {
  const created = [];
  const calls = [];
  const byUri = new Map(posts.map((p) => [p.uri, p]));
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      calls.push(url.pathname.split('/').pop());
      if (url.pathname.endsWith('createSession')) {
        const b = JSON.parse(body || '{}');
        if (b.password !== PASSWORD || b.identifier !== 'saveandplay.com') return send(401, { error: 'AuthenticationRequired', message: 'Invalid identifier or password' });
        return send(200, { accessJwt: 'jwt-send', did: identity.did, handle: identity.handle, didDoc: { service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example' }] } });
      }
      if (req.headers.authorization !== 'Bearer jwt-send') return send(401, { error: 'AuthenticationRequired', message: 'login needed' });
      if (url.pathname.endsWith('getPosts')) { const p = byUri.get(url.searchParams.get('uris')); return send(200, { posts: p ? [p] : [] }); }
      if (url.pathname.endsWith('getAuthorFeed')) return send(200, { feed: url.searchParams.get('actor') === identity.did ? feed : [] });
      if (url.pathname.endsWith('getPostThread')) {
        const uri = url.searchParams.get('uri');
        if (thread[uri] === 'blocked') return send(200, { thread: { $type: 'app.bsky.feed.defs#blockedPost', uri } });
        const p = byUri.get(uri);
        if (!p) return send(400, { error: 'NotFound', message: 'Post not found' });
        const replies = (thread[uri] ?? []).map((did) => ({ $type: 'app.bsky.feed.defs#threadViewPost', post: { uri: `at://${did}/app.bsky.feed.post/r`, author: { did } } }));
        return send(200, { thread: { $type: 'app.bsky.feed.defs#threadViewPost', post: p, replies } });
      }
      if (url.pathname.endsWith('createRecord')) {
        const b = JSON.parse(body);
        if (failText && b.record.text === failText.text) return send(failText.status, { error: failText.error, message: failText.message });
        created.push(b);
        return send(200, { uri: `at://${ME.did}/app.bsky.feed.post/reply${created.length}`, cid: `rc${created.length}` });
      }
      return send(404, { error: 'NotFound' });
    });
  });
  return { server, created, calls, base: () => `http://127.0.0.1:${server.address().port}` };
}
async function withServer(fake, fn) {
  await new Promise((r) => fake.server.listen(0, '127.0.0.1', r));
  try { return await fn(fake.base()); } finally { fake.server.close(); }
}
const sendEnv = (base, extra = {}) => ({ BSKY_API_BASE: base, BSKY_APP_PASSWORD: PASSWORD, REPO_PRIVATE: 'false', ...extra });

test('sender: sends exactly the approved texts, as replies in the right thread, and skips what must not go, each with its reason', async () => {
  const root = tempRoot();
  const top = mkPost();
  const inThread = mkPost({ reply: { root: { uri: 'at://did:plc:root/app.bsky.feed.post/3root', cid: 'rootcid' }, parent: { uri: 'at://did:plc:mid/app.bsky.feed.post/3mid', cid: 'midcid' } } });
  const closed = mkPost({ viewer: { replyDisabled: true } });
  const deleted = mkPost();
  const answered = mkPost();
  const old = mkPost({ ageH: 60 });
  const sameAuthor = mkPost({ handle: top.author.handle });
  const blocks = mkPost({ authorViewer: { blockedBy: true } });
  const fake = fakeBluesky({ posts: [top, inThread, closed, answered, old, sameAuthor, blocks], thread: { [answered.uri]: [ME.did] } });
  const summaryFile = join(root, 'summary.md');
  approvedFile(root, [item(1, top, T[0]), item(2, inThread, T[1]), item(3, closed, T[2]), item(4, deleted, T[3]), item(5, answered, T[4]), item(6, old, T[5]), item(7, sameAuthor, T[6]), item(8, blocks, T[7])]);
  await withServer(fake, async (base) => {
    const r = await run('comments-send.mjs', root, { env: sendEnv(base, { GITHUB_STEP_SUMMARY: summaryFile }) });
    assert.equal(r.code, 0, r.out);
    assert.ok(!r.out.includes(PASSWORD), 'the password is never printed');
    assert.equal(fake.created.length, 2, r.out);
    const [a, b] = fake.created;
    assert.equal(a.record.text, T[0], 'the text is sent exactly as approved');
    assert.deepEqual(a.record.reply, { root: { uri: top.uri, cid: top.cid }, parent: { uri: top.uri, cid: top.cid } });
    assert.deepEqual(a.record.langs, ['en']);
    assert.equal(a.repo, ME.did);
    assert.equal(a.collection, 'app.bsky.feed.post');
    assert.deepEqual(b.record.reply, { root: { uri: 'at://did:plc:root/app.bsky.feed.post/3root', cid: 'rootcid' }, parent: { uri: inThread.uri, cid: inThread.cid } }, 'a reply to a reply keeps the top of the thread');
    assert.ok(!a.record.facets, 'no links, so no facets');
    const [name] = files(root, 'comments-sent-');
    const es = read(root, name).entries;
    const status = Object.fromEntries(es.map((e) => [e.n, `${e.status}: ${e.reason}`]));
    assert.equal(status[1], 'sent: sent');
    assert.equal(status[2], 'sent: sent');
    assert.equal(status[3], 'skipped: the author closed replies');
    assert.equal(status[4], 'skipped: the post is deleted or hidden');
    assert.equal(status[5], 'skipped: we already answered this post');
    assert.equal(status[6], 'skipped: the post is older than 48 h');
    assert.match(status[7], /^skipped: we replied to @author\d+\.bsky\.social less than 24 h ago$/);
    assert.equal(status[8], 'skipped: the author blocks us (or we block them)');
    assert.equal(es[0].replyUrl, 'https://bsky.app/profile/saveandplay.com/post/reply1');
    assert.equal(readFileSync(join(root, 'drafts', '.comments-new-files'), 'utf8'), `drafts/${name}\n`, 'the workflow knows which file to save');
    const sum = readFileSync(summaryFile, 'utf8');
    assert.match(sum, /Отправлено 2, пропущено 6/);
    assert.match(sum, /автор закрыл ответы/);
    assert.match(sum, /Паузы между ответами 60–180 с \(репозиторий открытый/);
    // a second run sends nothing again
    const r2 = await run('comments-send.mjs', root, { env: sendEnv(base) });
    assert.equal(r2.code, 0, r2.out);
    assert.equal(fake.created.length, 2, 'nothing goes twice');
    assert.match(r2.out, /0 approved replies waiting/);
  });
});

test('sender: the daily limit, an old approval, a "стоп", a changed rule and a near-repeat stop a reply', async () => {
  const root = tempRoot();
  const ps = Array.from({ length: 5 }, () => mkPost());
  const fake = fakeBluesky({ posts: ps });
  const earlier = Array.from({ length: 29 }, (_, i) => ({ block: 'prices', handle: 'saveandplay.com', n: i + 1, uri: `at://did:plc:x/app.bsky.feed.post/e${i}`, author: `e${i}.bsky.social`, text: `earlier reply number ${i} about something else entirely`, status: 'sent', at: new Date(Date.now() - 2 * 36e5).toISOString() }));
  earlier.push({ block: 'prices', handle: 'saveandplay.com', n: 99, uri: 'at://did:plc:x/app.bsky.feed.post/e99', author: 'e99.bsky.social', text: T[0], status: 'sent', at: new Date(Date.now() - 30 * 36e5).toISOString() });
  put(root, 'comments-sent-20261020-080000.json', { madeAt: new Date().toISOString(), entries: earlier });
  approvedFile(root, [item(1, ps[0], T[0].replace('real low', 'good low'))], { stamp: '20261020-090000', agoMin: 30 * 60 });
  approvedFile(root, [item(1, ps[2], 'Use code SAVE10 for this one, it works.'), item(2, ps[3], T[0].replace('real low', 'good low')), item(3, ps[1], T[1]), item(4, ps[4], T[3])], { stamp: '20261020-100000', agoMin: 5 });
  await withServer(fake, async (base) => {
    const r = await run('comments-send.mjs', root, { env: sendEnv(base) });
    assert.equal(r.code, 0, r.out);
    const es = read(root, files(root, 'comments-sent-').at(-1)).entries;
    const by = Object.fromEntries(es.map((e) => [e.uri, `${e.status}: ${e.reason}`]));
    assert.equal(by[ps[0].uri], 'skipped: approval older than 24 h');
    assert.equal(by[ps[1].uri], 'sent: sent');
    assert.match(by[ps[2].uri], /^skipped: text: has "use code"/);
    assert.match(by[ps[3].uri], /^skipped: text: too similar to an earlier reply/);
    assert.equal(by[ps[4].uri], 'waiting: daily limit (30 in 24 h)', '29 earlier ones in 24 h + 1 now = the limit of 30 (the reply of 30 h ago does not count)');
    assert.equal(fake.created.length, 1);
  });

  // "стоп": a cancel file written after the approval stops every reply approved before it
  const two = tempRoot();
  const q = [mkPost(), mkPost()];
  const fake2 = fakeBluesky({ posts: q });
  approvedFile(two, [item(1, q[0], T[0]), item(2, q[1], T[1])], { agoMin: 3 });
  put(two, 'comments-cancel-prices-20261020-120000.json', { account: 'prices', handle: 'saveandplay.com', at: new Date().toISOString(), all: true });
  await withServer(fake2, async (base) => {
    const r = await run('comments-send.mjs', two, { env: sendEnv(base) });
    assert.equal(r.code, 0, r.out);
    assert.equal(fake2.created.length, 0);
    assert.deepEqual(read(two, files(two, 'comments-sent-')[0]).entries.map((e) => e.reason), ['cancelled by the owner', 'cancelled by the owner']);
  });
});

test('pending: a reply held back by the daily limit is tried again later, a normal skip is final', () => {
  const approved = [{ name: 'a.json', data: { handle: 'x.bsky.social', account: 'cozy', approvedAt: '2026-10-20T00:00:00Z', items: [{ n: 1, uri: 'at://u/1' }, { n: 2, uri: 'at://u/2' }, { n: 3, uri: 'at://u/3' }, { n: 4, uri: 'at://u/4' }] } }];
  const e = (uri, status, reason) => ({ handle: 'x.bsky.social', uri, status, reason });
  const sent = [e('at://u/1', 'skipped', 'daily limit (10 in 24 h)'), e('at://u/2', 'waiting', 'daily limit (10 in 24 h)'), e('at://u/3', 'skipped', 'the post is deleted or hidden'), e('at://u/4', 'sent', 'sent')];
  const left = pendingItems({ approved, sent, cancels: [] }).map((i) => i.n);
  assert.deepEqual(left, [1, 2], 'old "skipped: daily limit" reports and "waiting" are tried again; a real skip and a sent reply are done');
});

test('sender: replies the owner sent by hand count too (the daily limit, one reply per person)', async () => {
  const root = tempRoot();
  const ps = [mkPost(), mkPost(), mkPost()];
  const ours = (i, to, ageH) => ({ post: { uri: `at://${ME.did}/app.bsky.feed.post/m${i}`, author: { did: ME.did, handle: ME.handle }, record: { text: `manual ${i}`, createdAt: new Date(Date.now() - ageH * 36e5).toISOString(), reply: { parent: { uri: 'x' }, root: { uri: 'x' } } } }, reply: { parent: { author: { handle: to } } } });
  // by hand today: one reply to the author of the first post, and 28 others; one more yesterday that does not count
  const feed = [ours(0, ps[0].author.handle, 3), ...Array.from({ length: 28 }, (_, i) => ours(i + 1, `m${i}.bsky.social`, 5)), ours(99, 'old.bsky.social', 30),
    { post: { uri: 'at://did:plc:me/app.bsky.feed.post/top', author: { did: ME.did }, record: { text: 'our own post', createdAt: new Date().toISOString() } } }];
  approvedFile(root, [item(1, ps[0], T[0]), item(2, ps[1], T[1]), item(3, ps[2], T[2])]);
  const fake = fakeBluesky({ posts: ps, feed });
  await withServer(fake, async (base) => {
    const r = await run('comments-send.mjs', root, { env: sendEnv(base) });
    assert.equal(r.code, 0, r.out);
    const es = read(root, files(root, 'comments-sent-')[0]).entries;
    assert.deepEqual(es.map((e) => e.status), ['skipped', 'sent', 'waiting'], r.out);
    assert.match(es[0].reason, /we replied to @author\d+\.bsky\.social less than 24 h ago/);
    assert.equal(es[2].reason, 'daily limit (30 in 24 h)', '29 by hand + 1 now = 30');
  });
});

test('sender: a dry run checks and posts nothing; a wrong password or a wrong account sends nothing', async () => {
  const root = tempRoot();
  const p = mkPost();
  approvedFile(root, [item(1, p, T[0])]);
  const fake = fakeBluesky({ posts: [p] });
  await withServer(fake, async (base) => {
    let r = await run('comments-send.mjs', root, { env: sendEnv(base), args: ['--dry-run'] });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /DRY RUN/);
    assert.equal(fake.created.length, 0);
    assert.deepEqual(files(root, 'comments-sent-'), [], 'a dry run saves nothing');
    r = await run('comments-send.mjs', root, { env: sendEnv(base, { BSKY_APP_PASSWORD: 'wrong-password-123' }) });
    assert.equal(r.code, 1);
    assert.match(r.out, /login as @saveandplay\.com failed/);
    assert.ok(!r.out.includes('wrong-password-123'));
    r = await run('comments-send.mjs', root, { env: sendEnv(base, { BSKY_APP_PASSWORD: '' }) });
    assert.equal(r.code, 1);
    assert.match(r.out, /no secret BSKY_APP_PASSWORD/);
    assert.equal(fake.created.length, 0);
  });
  const fake2 = fakeBluesky({ posts: [p], identity: { did: 'did:plc:other', handle: 'other.bsky.social' } });
  await withServer(fake2, async (base) => {
    const r = await run('comments-send.mjs', root, { env: sendEnv(base) });
    assert.equal(r.code, 1);
    assert.match(r.out, /the login is @other\.bsky\.social, not @saveandplay\.com/);
    assert.equal(fake2.created.length, 0);
  });
});

test('sender: when Bluesky says "slow down" it stops, and the next run goes on without a double reply', async () => {
  const root = tempRoot();
  const ps = [mkPost(), mkPost(), mkPost()];
  approvedFile(root, [item(1, ps[0], T[0]), item(2, ps[1], T[1]), item(3, ps[2], T[2])]);
  const fake = fakeBluesky({ posts: ps, failText: { text: T[1], status: 429, error: 'RateLimitExceeded', message: 'Rate Limit Exceeded' } });
  await withServer(fake, async (base) => {
    const r = await run('comments-send.mjs', root, { env: sendEnv(base) });
    assert.equal(r.code, 1, r.out);
    assert.equal(fake.created.length, 1);
    const es = read(root, files(root, 'comments-sent-')[0]).entries;
    assert.deepEqual(es.map((e) => e.status), ['sent', 'failed'], 'the third reply was not tried');
  });
  const fake2 = fakeBluesky({ posts: ps });
  await withServer(fake2, async (base) => {
    const r = await run('comments-send.mjs', root, { env: sendEnv(base) });
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(fake2.created.map((c) => c.record.text), [T[1], T[2]], 'the first reply is not sent again');
  });
});

const hasGit = process.platform !== 'win32' && spawnSync('git', ['--version']).status === 0;
test('sender: a "стоп" pushed while a run is going stops the replies that did not go yet', { skip: !hasGit && 'needs git (not on Windows)' }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'stop-'));
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, env, encoding: 'utf8' }); assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };
  const remote = join(base, 'remote.git');
  git(base, 'init', '-q', '--bare', '-b', 'main', remote);
  const work = join(base, 'work');
  git(base, 'clone', '-q', remote, work);
  git(work, 'checkout', '-q', '--orphan', 'comments');
  writeFileSync(join(work, 'comments-cancel-prices-20261020-120000.json'), JSON.stringify({ account: 'prices', handle: 'saveandplay.com', at: new Date().toISOString(), all: true }));
  git(work, 'add', '.');
  git(work, 'commit', '-qm', 'stop');
  git(work, 'push', '-q', 'origin', 'comments');
  const root = tempRoot();
  const p = mkPost();
  approvedFile(root, [item(1, p, T[0])], { agoMin: 2 });
  const fake = fakeBluesky({ posts: [p] });
  await withServer(fake, async (url) => {
    const r = await run('comments-send.mjs', root, { env: sendEnv(url, { COMMENTS_CANCEL_FROM_GIT: '1' }), cwd: work });
    assert.equal(r.code, 0, r.out);
    assert.equal(fake.created.length, 0, 'the "стоп" on the branch was seen before the reply went');
    assert.equal(read(root, files(root, 'comments-sent-')[0]).entries[0].reason, 'cancelled by the owner');
  });
});

test('cancel: "стоп" writes a cancel file for the replies that are still waiting', async () => {
  const root = tempRoot();
  const ps = [mkPost(), mkPost()];
  approvedFile(root, [item(1, ps[0], T[0]), item(2, ps[1], T[1])]);
  let r = await drafts(root, ['cancel', '--account', 'prices', '--n', '2']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /STOPPED: 1 approved reply/);
  assert.match(r.out, /gh run cancel/);
  const [c] = files(root, 'comments-cancel-');
  assert.deepEqual(read(root, c).keys, [itemKey('saveandplay.com', ps[1].uri)]);
  r = await drafts(root, ['cancel', '--account', 'prices']);
  assert.match(r.out, /STOPPED: 1 approved reply/, 'without numbers: every reply still waiting (number 2 was stopped already)');
  const cancels = files(root, 'comments-cancel-');
  assert.equal(cancels.length, 2, 'two "стоп" in the same second are two files, the first is not overwritten');
  const pending = pendingItems({ approved: [{ name: 'a', data: read(root, files(root, 'comments-approved-')[0]) }], sent: [], cancels: cancels.map((name) => ({ name, data: read(root, name) })) });
  assert.deepEqual(pending.map((p) => p.cancelled), [true, true]);
});

// ---- the daily numbers and the status the chat shows -----------------------------------------------------------------
test('stats: likes and replies of our replies; reposts, own posts, old and fresh replies are counted right', async () => {
  const root = tempRoot();
  const now = Date.now();
  const ours = (i, o) => ({ post: { uri: `at://${ME.did}/app.bsky.feed.post/s${i}`, author: { handle: 'saveandplay.com' }, record: { text: o.text, createdAt: new Date(now - o.ageH * 36e5).toISOString(), reply: { parent: { uri: 'x' }, root: { uri: 'x' } } }, likeCount: o.likes ?? 0, replyCount: o.replies ?? 0 }, reply: { parent: { author: { handle: `to${i}.bsky.social` } } } });
  const feed = [
    ours(1, { text: 'A reply that worked very well', ageH: 30, likes: 3, replies: 1 }),
    ours(2, { text: 'A reply with one like', ageH: 40, likes: 1 }),
    ours(3, { text: 'A reply nobody liked', ageH: 50 }),
    ours(4, { text: 'A fresh reply', ageH: 2, likes: 5 }),
    ours(5, { text: 'A very old reply', ageH: 24 * 20, likes: 9 }),
    { post: { uri: 'at://did:plc:me/app.bsky.feed.post/own', author: { handle: 'saveandplay.com' }, record: { text: 'Our own deal post', createdAt: new Date(now - 30 * 36e5).toISOString() }, likeCount: 7 } },
    { post: { uri: 'at://did:plc:z/app.bsky.feed.post/rp', author: { handle: 'someone.bsky.social' }, record: { text: 'reposted', createdAt: new Date(now - 30 * 36e5).toISOString(), reply: {} } }, reason: { $type: 'app.bsky.feed.defs#reasonRepost' } },
  ];
  put(root, 'comments-sent-20261020-090000.json', { madeAt: new Date().toISOString(), entries: [{ handle: 'saveandplay.com', uri: 'x', status: 'sent', replyUri: `at://${ME.did}/app.bsky.feed.post/s2`, at: new Date(now - 40 * 36e5).toISOString(), author: 'to2.bsky.social', text: 'A reply with one like' }] });
  const asked = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    asked.push(url.searchParams.get('actor'));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(url.searchParams.get('actor') === 'saveandplay.com' ? { feed } : { feed: [] }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const summaryFile = join(root, 'summary.md');
  try {
    const r = await run('comments-stats.mjs', root, { env: { BSKY_PUBLIC_BASE: `http://127.0.0.1:${server.address().port}`, GITHUB_STEP_SUMMARY: summaryFile } });
    assert.equal(r.code, 0, r.out);
    assert.ok(asked.includes('saveandplay.com') && asked.includes('cozygame.bsky.social') && asked.includes('retrogamedeals.bsky.social'), 'every Bluesky account, once per handle');
    assert.ok(!asked.includes('saveandplay@mastodon.social'), 'not Mastodon');
    const st = read(root, files(root, 'comments-stats-prices-')[0]);
    assert.equal(st.total, 4, 'four replies in 14 days (the old one, our own post and the repost are left out)');
    assert.deepEqual(st.mature, { count: 3, withLike: 2, withReply: 1, likes: 4, replies: 1, byProgram: 1 });
    assert.equal(st.top[0].text, 'A reply that worked very well');
    assert.equal(st.top[0].to, 'to1.bsky.social');
    assert.ok(!st.top.some((t) => t.text === 'A fresh reply'), 'a fresh reply had no time yet');
    assert.match(readFileSync(summaryFile, 'utf8'), /с лайком 2 \(67%\)/);
    assert.match(readFileSync(join(root, 'drafts', '.comments-new-files'), 'utf8'), /comments-stats-prices-/);
    // the chat sees it
    const s = await drafts(root, ['status']);
    assert.equal(s.code, 0, s.out);
    assert.match(s.out, /SENDING @saveandplay\.com \(prices: limit 30 in 24 h, prices-wide: limit 30 in 24 h\)/);
    assert.match(s.out, /QUALITY .*: 3 replies, 2 with a like \(67%\), 1 got a reply from a person/);
    assert.match(s.out, /likes 3, replies 1: "A reply that worked very well" \(to @to1\.bsky\.social\)/);
    assert.match(s.out, /Last run .*: 1 sent/);
  } finally {
    server.close();
  }
});

// ---- Mastodon (16 Dec 2026): the same drafts, "ок" and checks; the program sends with the access token ------------------------
const MTOKEN = 'test-mastodon-token-not-real';
const MS = sendSettings(commentAccounts('mastodon-prices')[0].account);
let mseq = 1000;
// A status as mastodon.social shows it. `acct` without @server = an account on mastodon.social itself.
function mkStatus(o = {}) {
  const id = `${++mseq}0000000000000`;
  const acct = o.acct ?? `author${mseq}@other.example`;
  const [user, host] = acct.split('@');
  return {
    id,
    account: { id: `a${mseq}`, acct, url: host ? `https://${host}/@${user}` : `https://mastodon.social/@${user}`, bot: o.bot ?? false, note: o.note ?? '' },
    content: `<p>${o.text ?? `Should I buy game number ${mseq} on Steam now or wait for a sale?`}</p>`,
    created_at: new Date(Date.now() - (o.ageH ?? 3) * 36e5).toISOString(),
    visibility: o.visibility ?? 'public',
    sensitive: o.sensitive ?? false,
    spoiler_text: o.spoiler ?? '',
    in_reply_to_id: null,
  };
}
const mUrl = (st) => `https://mastodon.social/@${st.account.acct}/${st.id}`;
const mItem = (n, st, text) => ({ n, uri: mUrl(st), url: mUrl(st), author: fullAcct(st.account.acct, st.account.url, 'mastodon.social'), context: st.content.replace(/<[^>]+>/g, ''), text, edited: false });
function mApproved(root, items, { agoMin = 1, stamp = '20261216-100000' } = {}) {
  const at = Date.now() - agoMin * 60000;
  const name = `comments-approved-mastodon-prices-${stamp}-${stampOf(at)}.json`;
  put(root, name, { account: 'mastodon-prices', handle: 'saveandplay@mastodon.social', platform: 'mastodon', drafts: `comments-drafts-mastodon-prices-${stamp}.json`, approvedAt: new Date(at).toISOString(), items });
  return name;
}
// One of our own statuses: a reply to the status `to` of someone else, `agoH` hours ago (by hand).
const myReply = (to, agoH = 1) => { const id = `9${++mseq}`; return { id, created_at: new Date(Date.now() - agoH * 36e5).toISOString(), in_reply_to_id: to.id, in_reply_to_account_id: to.account.id, mentions: [{ id: to.account.id, acct: to.account.acct, url: to.account.url }], url: `https://mastodon.social/@saveandplay/${id}` }; };

// Boosts (17 Dec 2026): an approved boost of the post `st`, and one of our own boosts in our feed, `agoH` hours ago (by hand or by the program).
const bItem = (n, st) => ({ n, kind: 'boost', uri: mUrl(st), url: mUrl(st), author: fullAcct(st.account.acct, st.account.url, 'mastodon.social'), context: st.content.replace(/<[^>]+>/g, '') });
function bApproved(root, items, { agoMin = 1, stamp = '20261217-100000' } = {}) {
  const at = Date.now() - agoMin * 60000;
  const name = `comments-approved-mastodon-boosts-${stamp}-${stampOf(at)}.json`;
  put(root, name, { account: 'mastodon-boosts', handle: 'saveandplay@mastodon.social', platform: 'mastodon', kind: 'boost', drafts: `comments-drafts-mastodon-boosts-${stamp}.json`, approvedAt: new Date(at).toISOString(), items });
  return name;
}
const myBoost = (st, agoH = 1) => ({ id: `9${++mseq}`, created_at: new Date(Date.now() - agoH * 36e5).toISOString(), in_reply_to_id: null, reblog: { id: st.id, account: st.account, url: mUrl(st) } });

function fakeMastodon({ statuses = [], replied = [], mine = [], boosted = [], acct = 'saveandplay' } = {}) {
  const created = [];
  const reblogs = [];
  const done = new Set(boosted);
  const byId = new Map(statuses.map((st) => [st.id, st]));
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (req.headers.authorization !== `Bearer ${MTOKEN}`) return send(401, { error: 'The access token is invalid' });
      const p = url.pathname;
      if (p === '/api/v1/accounts/verify_credentials') return send(200, { id: '42', acct, url: `https://mastodon.social/@${acct}` });
      if (p === '/api/v1/accounts/42/statuses') return send(200, mine);
      let m = p.match(/^\/api\/v1\/statuses\/(\d+)\/context$/);
      if (m) return byId.has(m[1]) ? send(200, { ancestors: [], descendants: replied.includes(m[1]) ? [{ id: '77', account: { id: '42' }, in_reply_to_id: m[1] }] : [] }) : send(404, { error: 'Record not found' });
      m = p.match(/^\/api\/v1\/statuses\/(\d+)$/);
      if (m && req.method === 'GET') return byId.has(m[1]) ? send(200, { ...byId.get(m[1]), reblogged: done.has(m[1]) }) : send(404, { error: 'Record not found' });
      m = p.match(/^\/api\/v1\/statuses\/(\d+)\/reblog$/);
      if (m && req.method === 'POST') {
        if (!byId.has(m[1])) return send(404, { error: 'Record not found' });
        reblogs.push({ id: m[1], ...JSON.parse(body || '{}') });
        done.add(m[1]);
        return send(200, { id: String(700 + reblogs.length), reblog: { ...byId.get(m[1]), url: mUrl(byId.get(m[1])), reblogged: true } });
      }
      if (p === '/api/v1/statuses' && req.method === 'POST') {
        created.push({ ...JSON.parse(body), idem: req.headers['idempotency-key'] });
        return send(200, { id: String(500 + created.length), url: `https://mastodon.social/@${acct}/${500 + created.length}` });
      }
      return send(404, { error: 'NotFound' });
    });
  });
  return { server, created, reblogs, base: () => `http://127.0.0.1:${server.address().port}` };
}
const mEnv = (base, extra = {}) => ({ MASTODON_API_BASE: base, MASTODON_ACCESS_TOKEN: MTOKEN, REPO_PRIVATE: 'false', ...extra });

test('Mastodon helpers: a name always with its server; the reply starts with @author; a plain @name is a mention on Mastodon only', () => {
  assert.equal(fullAcct('coa100', 'https://mastodon.social/@coa100', 'mastodon.social'), 'coa100@mastodon.social');
  assert.equal(fullAcct('Violet@Sunny.Garden', 'https://sunny.garden/@violet', 'mastodon.social'), 'violet@sunny.garden');
  assert.equal(withMention('  Nice find.', 'violet@sunny.garden'), '@violet@sunny.garden Nice find.');
  assert.match(replyProblems('Ask @mod about it, they know the rules.', { s: MS }).join(' '), /mentions someone with @/);
  assert.deepEqual(replyProblems('Ask @mod about it, they know the rules.', { s: S }).filter((p) => /mentions/.test(p)), [], 'on Bluesky a plain @word mentions nobody');
  assert.match(replyProblems('Ask @violet@sunny.garden about it.', { s: S }).join(' '), /mentions someone with @/);
  assert.match(replyProblems('@violet Nice find.', { s: MS }).join(' '), /the program puts the @name of the author in front by itself/);
  assert.deepEqual(replyProblems(T[0], { s: MS, context: 'Should I buy it on Steam now or wait?' }), [], 'a good reply passes on Mastodon too');
});

test('Mastodon drafts: checked, saved and approved like Bluesky; the program sends them (not "sent by hand")', async () => {
  const root = tempRoot();
  const a = mkStatus({ acct: 'violet@sunny.garden' });
  const b = mkStatus({ acct: 'coa100' });
  const cand = (st) => ({ uri: mUrl(st), url: mUrl(st), handle: fullAcct(st.account.acct, st.account.url, 'mastodon.social'), name: '', text: st.content.replace(/<[^>]+>/g, ''), createdAt: st.created_at, likes: 0, replies: 0, group: 'broadAsk', question: true, heated: false, media: null });
  put(root, 'comments-mastodon-prices.json', { madeAt: new Date().toISOString(), normal: [cand(a), cand(b)], heated: [] });
  writeFileSync(join(root, 'bad.json'), JSON.stringify([{ post: mUrl(a), text: `@violet ${T[0]}` }, { post: mUrl(b), text: T[1] }]));
  let r = await drafts(root, ['new', '--account', 'mastodon-prices', '--stamp', '20261216-150000', '--in', join(root, 'bad.json')]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /1: starts with @name: a reply needs no @name \(the program puts the @name of the author in front by itself\)/);
  writeFileSync(join(root, 'in.json'), JSON.stringify([{ post: mUrl(a), text: T[0] }, { post: mUrl(b), text: T[1] }]));
  r = await drafts(root, ['new', '--account', 'mastodon-prices', '--stamp', '20261216-150001', '--in', join(root, 'in.json')]);
  assert.equal(r.code, 0, r.out);
  const d = read(root, 'comments-drafts-mastodon-prices-20261216-150001.json');
  assert.equal(d.platform, 'mastodon');
  assert.equal(d.handle, 'saveandplay@mastodon.social');
  assert.deepEqual(d.items.map((x) => x.author), ['violet@sunny.garden', 'coa100@mastodon.social']);
  assert.match(r.out, /Room now: 10/);
  r = await drafts(root, ['approve', '--account', 'mastodon-prices', '--ok', 'all']);
  assert.equal(r.code, 0, r.out);
  const [name] = files(root, 'comments-approved-mastodon-prices-');
  const ap = read(root, name);
  assert.equal(ap.platform, 'mastodon');
  assert.deepEqual(ap.items.map((x) => x.text), [T[0], T[1]]);
  assert.match(r.out, /gh workflow run "Send comments"/);
});

test('Mastodon sender: sends exactly the approved text after @author, in reply to the post, as visible as it, and skips what must not go', async () => {
  const root = tempRoot();
  const remote = mkStatus({ acct: 'violet@sunny.garden' });
  const local = mkStatus({ acct: 'coa100', visibility: 'unlisted', spoiler: 'Game spoilers' });
  const followersOnly = mkStatus({ visibility: 'private' });
  const deleted = mkStatus();
  const answered = mkStatus();
  const old = mkStatus({ ageH: 60 });
  const sameAuthor = mkStatus({ acct: 'violet@sunny.garden' });
  const mention = mkStatus();
  const fake = fakeMastodon({ statuses: [remote, local, followersOnly, answered, old, sameAuthor, mention], replied: [answered.id] });
  const summaryFile = join(root, 'summary.md');
  mApproved(root, [mItem(1, remote, T[0]), mItem(2, local, T[1]), mItem(3, followersOnly, T[2]), mItem(4, deleted, T[3]), mItem(5, answered, T[4]), mItem(6, old, T[5]), mItem(7, sameAuthor, T[6]), mItem(8, mention, 'Ask @mod there, they know the rules of that server well.')]);
  await withServer(fake, async (base) => {
    const r = await run('comments-send.mjs', root, { env: mEnv(base, { GITHUB_STEP_SUMMARY: summaryFile }) });
    assert.equal(r.code, 0, r.out);
    assert.ok(!r.out.includes(MTOKEN), 'the token is never printed');
    assert.equal(fake.created.length, 2, r.out);
    const [a, b] = fake.created;
    assert.equal(a.status, `@violet@sunny.garden ${T[0]}`, 'the approved text, after the @name of the author');
    assert.equal(a.in_reply_to_id, remote.id);
    assert.equal(a.visibility, 'public');
    assert.equal(a.language, 'en');
    assert.equal(a.spoiler_text, undefined, 'no content warning when the post has none');
    assert.match(a.idem, /^[0-9a-f]{32}$/);
    assert.equal(b.status, `@coa100 ${T[1]}`, 'an account of our own server is written without the server');
    assert.equal(b.visibility, 'unlisted', 'as visible as the post it answers');
    assert.equal(b.spoiler_text, 'Game spoilers', 'the content warning of the post is kept');
    assert.notEqual(a.idem, b.idem);
    const [name] = files(root, 'comments-sent-');
    const es = read(root, name).entries;
    const status = Object.fromEntries(es.map((e) => [e.n, `${e.status}: ${e.reason}`]));
    assert.equal(status[1], 'sent: sent');
    assert.equal(status[2], 'sent: sent');
    assert.equal(status[3], 'skipped: the post is not public (followers only or a direct message)');
    assert.equal(status[4], 'skipped: the post is deleted or hidden');
    assert.equal(status[5], 'skipped: we already answered this post');
    assert.equal(status[6], 'skipped: the post is older than 48 h');
    assert.equal(status[7], 'skipped: we replied to @violet@sunny.garden less than 24 h ago');
    assert.match(status[8], /^skipped: text: mentions someone with @/);
    assert.equal(es[0].replyUrl, 'https://mastodon.social/@saveandplay/501');
    assert.equal(es[0].handle, 'saveandplay@mastodon.social');
    const sum = readFileSync(summaryFile, 'utf8');
    assert.match(sum, /### @saveandplay@mastodon\.social/);
    assert.match(sum, /Отправлено 2, пропущено 6/);
    assert.match(sum, /пост не публичный/);
  });
});

test('Mastodon sender: replies sent by hand count too (the daily limit of 10, one reply per person); our own threads do not', async () => {
  const root = tempRoot();
  const first = mkStatus({ acct: 'pat@games.example' });
  const second = mkStatus();
  const third = mkStatus();
  const others = Array.from({ length: 8 }, () => mkStatus());
  const ownThread = { id: '9111', created_at: new Date(Date.now() - 36e5).toISOString(), in_reply_to_id: '9000', in_reply_to_account_id: '42', mentions: [] };
  // by hand today: 1 to the author of the first post + 8 others = 9; a reply in our own thread and one from yesterday do not count
  const mine = [myReply(first, 2), ...others.map((o) => myReply(o, 3)), ownThread, myReply(mkStatus(), 30)];
  const fake = fakeMastodon({ statuses: [first, second, third], mine });
  mApproved(root, [mItem(1, first, T[0]), mItem(2, second, T[1]), mItem(3, third, T[2])]);
  await withServer(fake, async (base) => {
    const r = await run('comments-send.mjs', root, { env: mEnv(base) });
    assert.equal(r.code, 0, r.out);
    const [name] = files(root, 'comments-sent-');
    const es = read(root, name).entries;
    assert.equal(es[0].reason, 'we replied to @pat@games.example less than 24 h ago', 'a reply by hand to the same person counts');
    assert.equal(es[1].status, 'sent', '9 by hand + this one = 10');
    assert.equal(es[2].status, 'waiting');
    assert.equal(es[2].reason, 'daily limit (10 in 24 h)');
    assert.equal(fake.created.length, 1);
  });
});

test('Mastodon sender: no token, a token of another account, a dry run: nothing is posted', async () => {
  const st = mkStatus();
  const root = tempRoot();
  mApproved(root, [mItem(1, st, T[0])]);
  let fake = fakeMastodon({ statuses: [st] });
  await withServer(fake, async (base) => {
    let r = await run('comments-send.mjs', root, { env: mEnv(base, { MASTODON_ACCESS_TOKEN: '' }) });
    assert.equal(r.code, 1);
    assert.match(r.out, /no secret MASTODON_ACCESS_TOKEN/);
    r = await run('comments-send.mjs', root, { env: mEnv(base, { DRY_RUN: 'true' }) });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /1\. @author\d+@other\.example: checked/);
    assert.deepEqual(files(root, 'comments-sent-'), [], 'a dry run saves nothing');
    assert.equal(fake.created.length, 0);
  });
  fake = fakeMastodon({ statuses: [st], acct: 'someoneelse' });
  await withServer(fake, async (base) => {
    const r = await run('comments-send.mjs', root, { env: mEnv(base) });
    assert.equal(r.code, 1);
    assert.match(r.out, /the token belongs to @someoneelse, not @saveandplay/);
    assert.equal(fake.created.length, 0);
  });
});

// ---- Mastodon boosts (17 Dec 2026): the owner approves posts to boost; the program shares them as they are, at most 3 a day ------------
test('settings: the boost block sends with the Mastodon token, at most 3 a day, one boost per author in a week', () => {
  const b = commentAccounts('mastodon-boosts')[0].account;
  const s = sendSettings(b);
  assert.equal(b.mode, 'boost');
  assert.equal(s.enabled, true);
  assert.equal(s.platform, 'mastodon');
  assert.equal(s.tokenEnv, 'MASTODON_ACCESS_TOKEN');
  assert.equal(s.passwordEnv, null);
  assert.equal(s.dailyLimit, 3, 'the owner: "не больше 3ех в день" to begin with');
  assert.equal(s.maxPerRun, 3);
  assert.equal(s.perAuthorHours, 168, 'one boost per author in 7 days');
  assert.equal(b.handle, commentAccounts('mastodon-prices')[0].account.handle, 'the same account as the replies');
  assert.deepEqual(sendProblems(b), []);
  assert.match(sendProblems({ ...main, mode: 'boost' }).join(' '), /boosts \(mode "boost"\) work only for Mastodon/);
});

test('boosts: a reply and a boost of the same post are two items with their own limits; «стоп» of the boosts stops only the boosts', () => {
  const h = 'saveandplay@mastodon.social';
  const uri = mUrl(mkStatus());
  const at = new Date(Date.now() - 6e4).toISOString();
  const approved = [
    { name: 'comments-approved-mastodon-prices-1.json', data: { account: 'mastodon-prices', handle: h, approvedAt: at, items: [{ n: 1, uri, text: T[0] }] } },
    { name: 'comments-approved-mastodon-boosts-1.json', data: { account: 'mastodon-boosts', handle: h, kind: 'boost', approvedAt: at, items: [{ n: 1, kind: 'boost', uri }] } },
  ];
  assert.equal(itemKey(h, uri, 'boost'), `${itemKey(h, uri)}|boost`);
  let p = pendingItems({ approved, sent: [], cancels: [] });
  assert.deepEqual(p.map(kindOf).sort(), ['boost', 'reply']);
  const sentBoost = { handle: h, uri, kind: 'boost', status: 'sent', at, author: 'x@y.example' };
  const sentReply = { handle: h, uri, status: 'sent', at, author: 'x@y.example', text: T[0] };
  assert.deepEqual(pendingItems({ approved, sent: [sentBoost], cancels: [] }).map(kindOf), ['reply'], 'a boost that went does not make the reply done');
  assert.deepEqual(pendingItems({ approved, sent: [sentReply], cancels: [] }).map(kindOf), ['boost'], 'and the other way round (a report without "kind" is a reply)');
  const now = Date.now();
  assert.deepEqual(sentWithin([sentBoost, sentReply], h, 24, now), [sentReply], 'the replies count only replies');
  assert.deepEqual(sentWithin([sentBoost, sentReply], h, 24, now, 'boost'), [sentBoost], 'the boosts count only boosts');
  assert.deepEqual(earlierTexts({ approved, sent: [sentBoost], handle: h, now }).map((x) => x.text), [T[0]], 'a boost has no text of ours');
  const later = new Date().toISOString();
  p = pendingItems({ approved, sent: [], cancels: [{ name: 'c', data: { handle: h, kind: 'boost', at: later, all: true } }] });
  assert.deepEqual(Object.fromEntries(p.map((x) => [kindOf(x), x.cancelled])), { reply: false, boost: true }, '«стоп репосты» stops only the boosts');
  p = pendingItems({ approved, sent: [], cancels: [{ name: 'c', data: { handle: h, at: later, all: true } }] });
  assert.deepEqual(Object.fromEntries(p.map((x) => [kindOf(x), x.cancelled])), { reply: true, boost: true }, '«стоп» of the replies stops everything still waiting');
});

test('boosts: drafts are posts without text, at most 3, one per author; «ок» approves them, a changed text is refused', async () => {
  const root = tempRoot();
  const sts = [mkStatus({ acct: 'dev@indie.example' }), mkStatus(), mkStatus(), mkStatus(), mkStatus({ acct: 'dev@indie.example' })];
  const cand = (st) => ({ uri: mUrl(st), url: mUrl(st), handle: fullAcct(st.account.acct, st.account.url, 'mastodon.social'), name: '', text: st.content.replace(/<[^>]+>/g, ''), createdAt: st.created_at, likes: 2, replies: 0, boosts: 1, followers: 300, group: 'sales', deal: true, media: null });
  put(root, 'comments-mastodon-boosts.json', { madeAt: new Date().toISOString(), normal: sts.map(cand), heated: [] });
  const input = (list) => { const f = join(root, `in-${++seq}.json`); writeFileSync(f, JSON.stringify(list)); return f; };
  let r = await drafts(root, ['new', '--account', 'mastodon-boosts', '--stamp', '20261217-090000', '--in', input([{ post: mUrl(sts[0]), text: 'Nice find!' }, ...sts.slice(1).map((st) => ({ post: mUrl(st) }))])]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /1: a boost has no text: leave "text" out/);
  assert.match(r.out, /5: a second boost for @dev@indie\.example in this batch: one boost per person/);
  assert.match(r.out, /5 boosts: at most 3 a day, keep the best 3/);
  assert.deepEqual(files(root, 'comments-drafts-'), [], 'nothing saved');
  r = await drafts(root, ['new', '--account', 'mastodon-boosts', '--stamp', '20261217-090001', '--in', input(sts.slice(0, 3).map((st) => ({ post: mUrl(st) })))]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /BOOSTS of mastodon-boosts \(@saveandplay@mastodon\.social\): 3, saved as drafts\/comments-drafts-mastodon-boosts-20261217-090001\.json/);
  assert.match(r.out, /1\. @dev@indie\.example · https:\/\/mastodon\.social\/@dev@indie\.example\/\d+\n {3}Post: .+\n {3}Boost: shared as it is, no text of ours/);
  assert.match(r.out, /Daily limit of boosts of @saveandplay@mastodon\.social: 3 in 24 h\. Boosted by the program in the last 24 h: 0, approved and waiting: 0\. Room now: 3\./);
  const d = read(root, 'comments-drafts-mastodon-boosts-20261217-090001.json');
  assert.equal(d.kind, 'boost');
  assert.equal(d.platform, 'mastodon');
  assert.ok(d.items.every((x) => x.kind === 'boost' && !('text' in x)), 'no text of ours');
  r = await drafts(root, ['approve', '--account', 'mastodon-boosts', '--ok', 'all', '--edit', '1', 'Nice find!']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /a boost has no text to change/);
  assert.deepEqual(files(root, 'comments-approved-'), []);
  r = await drafts(root, ['approve', '--account', 'mastodon-boosts', '--ok', '1,3']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /APPROVED 2 of 3 \(mastodon-boosts, @saveandplay@mastodon\.social\): 1, 3/);
  assert.match(r.out, /how many boosts go/);
  assert.match(r.out, /gh workflow run "Send comments"/);
  const [name] = files(root, 'comments-approved-mastodon-boosts-');
  const ap = read(root, name);
  assert.equal(ap.kind, 'boost');
  assert.deepEqual(ap.items.map((x) => [x.n, x.kind, x.uri]), [[1, 'boost', mUrl(sts[0])], [3, 'boost', mUrl(sts[2])]]);
  // the room counts the approved boosts that wait; a post approved already is not drafted again
  r = await drafts(root, ['new', '--account', 'mastodon-boosts', '--stamp', '20261217-090002', '--in', input([{ post: mUrl(sts[1]) }, { post: mUrl(sts[3]) }])]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /approved and waiting: 2\. Room now: 1\./);
  assert.match(r.out, /Only 1 more fit today/);
  r = await drafts(root, ['new', '--account', 'mastodon-boosts', '--stamp', '20261217-090003', '--in', input([{ post: mUrl(sts[0]) }])]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /1: this post was already boosted or approved/);
});

test('Mastodon sender: boosts exactly the approved posts, as they are, and skips what must not be boosted', async () => {
  const root = tempRoot();
  const ok = mkStatus({ acct: 'dev@indie.example' });
  const local = mkStatus({ acct: 'studio' });
  const already = mkStatus();
  const spoiler = mkStatus({ spoiler: 'Flashing lights' });
  const sensitive = mkStatus({ sensitive: true });
  const unlisted = mkStatus({ visibility: 'unlisted' });
  const bot = mkStatus({ bot: true });
  const noBots = mkStatus({ note: '<p>Indie dev. <b>No bots</b> please.</p>' });
  const deleted = mkStatus();
  const old = mkStatus({ ageH: 60 });
  const fake = fakeMastodon({ statuses: [ok, local, already, spoiler, sensitive, unlisted, bot, noBots, old], boosted: [already.id] });
  const summaryFile = join(root, 'summary.md');
  bApproved(root, [ok, local, already, spoiler, sensitive, unlisted, bot, noBots, deleted, old].map((st, i) => bItem(i + 1, st)));
  await withServer(fake, async (base) => {
    const r = await run('comments-send.mjs', root, { env: mEnv(base, { GITHUB_STEP_SUMMARY: summaryFile }) });
    assert.equal(r.code, 0, r.out);
    assert.ok(!r.out.includes(MTOKEN), 'the token is never printed');
    assert.match(r.out, /10 approved replies \(10 of them boosts\) waiting/);
    assert.deepEqual(fake.reblogs, [{ id: ok.id, visibility: 'public' }, { id: local.id, visibility: 'public' }], 'only the approved posts, as public boosts');
    assert.equal(fake.created.length, 0, 'a boost writes no status of ours');
    const [name] = files(root, 'comments-sent-');
    const es = read(root, name).entries;
    assert.deepEqual(Object.fromEntries(es.map((e) => [e.n, `${e.status}: ${e.reason}`])), {
      1: 'sent: sent',
      2: 'sent: sent',
      3: 'skipped: we already boosted this post',
      4: 'skipped: the post has a content warning now',
      5: 'skipped: the post has a content warning now',
      6: 'skipped: the post is not public (only public posts are boosted)',
      7: 'skipped: the author is a bot account',
      8: 'skipped: the profile of the author says no bots or promo',
      9: 'skipped: the post is deleted or hidden',
      10: 'skipped: the post is older than 48 h',
    });
    assert.ok(es.every((e) => e.kind === 'boost' && e.handle === 'saveandplay@mastodon.social'));
    assert.equal(es[0].boostId, '701');
    assert.equal(es[0].replyUrl, mUrl(ok), 'the report links the post we boosted');
    const sum = readFileSync(summaryFile, 'utf8');
    assert.match(sum, /Отправлено 2, пропущено 8/);
    assert.match(sum, /✅ \[продвинут\]\(https:\/\/mastodon\.social\/@dev@indie\.example\/\d+\) \| 🔁 репост, без текста/);
    assert.match(sum, /мы уже продвигали этот пост/);
    assert.match(sum, /в профиле автора просьба: без ботов и рекламы/);
  });
});

test('Mastodon sender: at most 3 boosts in 24 h (boosts by hand count, replies do not), one boost per author in 7 days; replies go on', async () => {
  const root = tempRoot();
  const h = 'saveandplay@mastodon.social';
  const pat = mkStatus({ acct: 'pat@games.example' });
  const patBefore = mkStatus({ acct: 'pat@games.example' });
  const byProgram = mkStatus();
  const sts = [mkStatus(), mkStatus(), mkStatus()];
  // our feed: a boost by hand 2 h ago, the boost the program made 3 h ago, a boost of pat 5 days ago, and 4 replies today
  const mine = [myBoost(mkStatus(), 2), myBoost(byProgram, 3), myBoost(patBefore, 120), ...Array.from({ length: 4 }, () => myReply(mkStatus(), 1))];
  put(root, 'comments-sent-20261216-000000.json', { madeAt: new Date().toISOString(), entries: [
    { block: 'mastodon-boosts', handle: h, kind: 'boost', n: 1, uri: mUrl(byProgram), url: mUrl(byProgram), author: fullAcct(byProgram.account.acct, byProgram.account.url, 'mastodon.social'), status: 'sent', reason: 'sent', at: new Date(Date.now() - 3 * 36e5).toISOString() },
    { block: 'mastodon-prices', handle: h, n: 1, uri: mUrl(mkStatus()), author: 'someone@else.example', text: T[5], status: 'sent', reason: 'sent', at: new Date(Date.now() - 36e5).toISOString() },
  ] });
  mApproved(root, [mItem(1, pat, T[0])], { agoMin: 2 });
  bApproved(root, [bItem(1, pat), bItem(2, sts[0]), bItem(3, sts[1]), bItem(4, sts[2])]);
  const fake = fakeMastodon({ statuses: [pat, ...sts], mine });
  await withServer(fake, async (base) => {
    const r = await run('comments-send.mjs', root, { env: mEnv(base) });
    assert.equal(r.code, 0, r.out);
    const name = files(root, 'comments-sent-').find((f) => f !== 'comments-sent-20261216-000000.json');
    const es = read(root, name).entries;
    assert.deepEqual(Object.fromEntries(es.map((e) => [`${kindOf(e)} ${e.n}`, `${e.status}: ${e.reason}`])), {
      'reply 1': 'sent: sent',
      'boost 1': 'skipped: we boosted @pat@games.example less than 168 h ago',
      'boost 2': 'sent: sent',
      'boost 3': 'waiting: daily limit (3 in 24 h)',
      'boost 4': 'waiting: daily limit (3 in 24 h)',
    }, 'by hand 1 + by the program 1 + this one = 3; a reply to pat still goes');
    assert.equal(fake.created.length, 1);
    assert.equal(fake.created[0].in_reply_to_id, pat.id);
    assert.deepEqual(fake.reblogs.map((x) => x.id), [sts[0].id]);
    // the chat sees it
    const s = await drafts(root, ['status']);
    assert.equal(s.code, 0, s.out);
    assert.match(s.out, /SENDING @saveandplay@mastodon\.social \(mastodon-prices: limit 10 in 24 h, mastodon-boosts: limit 3 in 24 h, mastodon-prices-wide: limit 10 in 24 h\)/);
    assert.match(s.out, /Last run .*: 1 sent and 1 boosted; not sent: we boosted @pat@games\.example less than 168 h ago \(1\); daily limit \(3 in 24 h\) \(2\)\./);
    assert.match(s.out, /Boosts \(mastodon-boosts\): 2 of 3 in the last 24 h by the program, approved and waiting: 2, room now: 0\./);
  });
});

test('Mastodon sender: a dry run boosts nothing; «стоп» of the boosts stops them and the approved replies still go', async () => {
  const root = tempRoot();
  const [a, b, c] = [mkStatus(), mkStatus(), mkStatus()];
  mApproved(root, [mItem(1, c, T[0])], { agoMin: 3 });
  bApproved(root, [bItem(1, a), bItem(2, b)], { agoMin: 2 });
  const fake = fakeMastodon({ statuses: [a, b, c] });
  await withServer(fake, async (base) => {
    let r = await run('comments-send.mjs', root, { env: mEnv(base, { DRY_RUN: 'true' }) });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /1\. @author\d+@other\.example: boost checked/);
    assert.equal(fake.reblogs.length, 0);
    assert.equal(fake.created.length, 0);
    assert.deepEqual(files(root, 'comments-sent-'), [], 'a dry run saves nothing');
    r = await drafts(root, ['cancel', '--account', 'mastodon-boosts']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /STOPPED: 2 approved boosts of @saveandplay@mastodon\.social/);
    assert.match(r.out, /press the boost button under the post again/);
    const [cf] = files(root, 'comments-cancel-');
    assert.equal(read(root, cf).kind, 'boost');
    r = await run('comments-send.mjs', root, { env: mEnv(base) });
    assert.equal(r.code, 0, r.out);
    assert.equal(fake.reblogs.length, 0, 'stopped boosts never go');
    assert.equal(fake.created.length, 1, 'the approved reply still goes');
    const es = read(root, files(root, 'comments-sent-')[0]).entries;
    assert.deepEqual(es.map((e) => `${kindOf(e)} ${e.n}: ${e.status}: ${e.reason}`), ['reply 1: sent: sent', 'boost 1: skipped: cancelled by the owner', 'boost 2: skipped: cancelled by the owner']);
  });
});

// ---- the workflow ------------------------------------------------------------------------------------------------
test('the workflow: started by the chat or by hand (with a dry run), one at a time, saves what was sent even when stopped', () => {
  const wf = readFileSync(fileURLToPath(new URL('./comments-send-workflow.yml', import.meta.url)), 'utf8');
  assert.match(wf, /^name: Send comments$/m);
  assert.match(wf, /workflow_dispatch:\n\s+inputs:\n\s+dry_run:/);
  assert.match(wf, /group: send-comments\n\s+cancel-in-progress: false/);
  assert.match(wf, /BSKY_APP_PASSWORD: \$\{\{ secrets\.BSKY_APP_PASSWORD \}\}/);
  assert.match(wf, /MASTODON_ACCESS_TOKEN: \$\{\{ secrets\.MASTODON_ACCESS_TOKEN \}\}/);
  assert.match(wf, /REPO_PRIVATE: \$\{\{ github\.event\.repository\.private \}\}/);
  assert.match(wf, /COMMENTS_CANCEL_FROM_GIT: '1'/);
  assert.match(wf, /if: \$\{\{ always\(\) \}\}\n\s+run: \|\n\s+if \[ -s drafts\/\.comments-new-files \]/);
  assert.match(wf, /timeout-minutes: \$\{\{ github\.event\.repository\.private && 25 \|\| 90 \}\}/);
  assert.ok(!/toJSON\(secrets\)/.test(wf), 'only the named secrets reach the program');
  const live = fileURLToPath(new URL('../.github/workflows/comments-send.yml', import.meta.url));
  if (existsSync(live)) assert.equal(readFileSync(live, 'utf8').replace(/\r\n/g, '\n'), wf.replace(/\r\n/g, '\n'), 'scripts/comments-send-workflow.yml and .github/workflows/comments-send.yml are the same');
});
