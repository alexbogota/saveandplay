// Watch list: games that are not on Steam (on PC) yet. Once a day scripts/watch-steam.mjs asks Steam's store search for each of them and
// writes data/watch-steam.json. When a game appears, the morning alarm says it first (scripts/lib/health.mjs) and its page shows it.
// First game: Grand Theft Auto VI (page /gta-6-pc/, decided 17 Dec 2026). docs/watch-steam.md.
// Settings: "watchSteam" in data/deals-rules.json: { enabled, search, games: [{ id, title, match, page }] }. A new game = a new line there.

export const WATCH_DEFAULTS = {
  enabled: true,
  search: 'https://store.steampowered.com/api/storesearch/?cc=us&l=en&term=',
  games: [],
};

export const watchSettings = (rules) => ({ ...WATCH_DEFAULTS, ...(rules?.watchSteam ?? {}) });

// The Steam apps of one search answer whose name matches the game (match: a regular expression, case ignored).
export function matchesOf(answer, game) {
  const re = new RegExp(game.match, 'i');
  return (answer?.items ?? [])
    .filter((it) => it?.type === 'app' && Number.isInteger(it.id) && re.test(String(it.name ?? '')))
    .map((it) => ({ appid: it.id, name: String(it.name), url: `https://store.steampowered.com/app/${it.id}/` }));
}

// The new state of one game: found keeps the day it was first seen; a game that disappears from the search keeps "found" (a store page
// does not go away by itself; a hand check decides).
export function nextState(old, found, nowIso) {
  if (found.length) return { found: { ...found[0], firstSeenAt: old?.found?.firstSeenAt ?? nowIso }, checkedAt: nowIso };
  return { found: old?.found ?? null, checkedAt: nowIso };
}
