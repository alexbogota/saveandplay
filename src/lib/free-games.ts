// Free games (giveaways) of the official stores: data/free-games.json, written once a day by scripts/free-games.mjs (docs/free-games.md).
// Used by /free/ (the list) and /free/<slug>/ (one page per giveaway, the page the Bluesky posts link to).
// The data comes from GamerPower: every page that shows it carries the attribution with a link (their terms).
import data from '../../data/free-games.json';

export interface FreeGame {
  id: number;
  slug: string;
  title: string;
  store: string;
  storeUrl: string;
  image: string | null;
  endsOn: string | null; // the last day (YYYY-MM-DD); the store page has the exact hour
  publishedAt: string | null;
  gamerpowerUrl: string | null;
  firstSeenAt: string;
  endedAt?: string;
}

export const freeGames = (data.games ?? []) as FreeGame[];
export const freeUpdatedAt: string | undefined = data.updatedAt;
export const freePath = (g: { slug: string }) => `/free/${g.slug}/`;

// The site is built after each daily update, so "running" is decided at build time; the page also checks the day in the browser.
const today = new Date().toISOString().slice(0, 10);
export const isRunning = (g: FreeGame) => !g.endedAt && (!g.endsOn || g.endsOn >= today);
// Ending soonest first (a giveaway without an end day goes last), then the newest.
export const runningGames = freeGames
  .filter(isRunning)
  .sort((a, b) => (a.endsOn ?? '9999').localeCompare(b.endsOn ?? '9999') || String(b.publishedAt).localeCompare(String(a.publishedAt)));

// "2026-12-17" -> "December 17, 2026" (the day only: the hour in the data is not reliable)
export const dayText = (d: string, withYear = true) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });

export const coverAlt = (g: FreeGame) => `Cover art for ${g.title}`;
export const GAMERPOWER = 'https://www.gamerpower.com';
