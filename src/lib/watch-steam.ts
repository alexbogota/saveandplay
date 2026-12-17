// The watch list state: data/watch-steam.json, written once a day by scripts/watch-steam.mjs (docs/watch-steam.md):
// is each watched game (now: Grand Theft Auto VI) on Steam yet. Used by /gta-6-pc/.
import data from '../../data/watch-steam.json';

export interface WatchState {
  title: string;
  page: string | null;
  found: { appid: number; name: string; url: string; firstSeenAt: string } | null;
  checkedAt: string;
}

export const watchOf = (id: string): WatchState | null => ((data.games ?? {}) as Record<string, WatchState>)[id] ?? null;
