// Dates of Steam's own sales and fests: data/steam-sales.json, written once a day by scripts/steam-sales.mjs (docs/steam-sales.md)
// from Steam's public calendar for developers. Used by /steam-sales/.
import data from '../../data/steam-sales.json';

export interface SteamEvent {
  kind: 'sale' | 'fest' | 'nextfest';
  name: string;
  start: string | null; // YYYY-MM-DD; null when Steam has not announced the dates (tbd)
  end: string | null;
  tbd?: boolean;
  cancelled?: boolean;
}

export const steamEvents = (data.events ?? []) as SteamEvent[];
export const steamSalesCheckedAt: string | null = data.checkedAt ?? null;
export const steamSalesSource: string = data.source;

// The day the site is built (UTC). The page script below repeats the same rules with the visitor's date.
export const today = new Date().toISOString().slice(0, 10);
export const notEnded = (e: SteamEvent, day = today) => Boolean(e.tbd || (e.end && e.end >= day));
export const isOn = (e: SteamEvent, day = today) => Boolean(e.start && e.end && !e.cancelled && e.start <= day && day <= e.end);

const fmt = (iso: string, withYear = true) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
export const dayText = fmt;
export const datesText = (e: SteamEvent) => (e.start && e.end ? `${fmt(e.start, e.start.slice(0, 4) !== e.end.slice(0, 4))} – ${fmt(e.end)}` : 'Dates not announced yet');
