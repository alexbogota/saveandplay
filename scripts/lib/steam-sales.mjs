// The dates of Steam's own sales from Steam's public calendar for developers (Steamworks: "Upcoming Steam Events").
// scripts/steam-sales.mjs reads the page once a day and writes data/steam-sales.json; the page /steam-sales/ shows it. docs/steam-sales.md.
// Settings: "steamSales" in data/deals-rules.json (enabled, source).
//
// Three kinds of lines are read from the page (anything else is ignored):
//   seasonal sales  <strong>Winter Sale 2026</strong> | 17 December, 2026 - 4 January, 2027      (or "| TBD")
//                   a visitor from the US (GitHub too) gets the month first: | December 17, 2026 - January 4, 2027
//   themed fests    a table under <strong>2027 Fests</strong>: <td>Jan 14<br>Jan 18</td><td>Desktop Companion Fest</td>
//   Next Fest       Next Fest | June 14 - 21, 2027   or   Next Fest | February 22 - March 1, 2027 | CANCELLED

export const STEAM_SALES_DEFAULTS = {
  enabled: true,
  source: 'https://partner.steamgames.com/doc/marketing/upcoming_events',
};

export const steamSalesSettings = (rules) => ({ ...STEAM_SALES_DEFAULTS, ...(rules?.steamSales ?? {}) });

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const monthOf = (word) => MONTHS[String(word ?? '').slice(0, 3).toLowerCase()] ?? null;
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const text = (s) => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim();
// A real day only (2027-02-30 is refused).
const validDay = (s) => { const d = new Date(`${s}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; };

export function parseSteamEvents(html) {
  const src = String(html ?? '');
  const events = [];
  const add = (e) => {
    if (e.start && (!validDay(e.start) || !validDay(e.end) || e.end < e.start)) return;
    if (!events.some((o) => o.kind === e.kind && o.name === e.name && o.start === e.start)) events.push(e);
  };

  for (const m of src.matchAll(/<strong>\s*([A-Za-z]+ Sale \d{4})\s*<\/strong>\s*\|\s*([^<]+)</g)) {
    const name = `Steam ${text(m[1])}`;
    const when = text(m[2]);
    const us = when.match(/^([A-Za-z]+) (\d{1,2}),? (\d{4}) ?[-–] ?([A-Za-z]+) (\d{1,2}),? (\d{4})/);
    const d = us ? [us[0], us[2], us[1], us[3], us[5], us[4], us[6]] : when.match(/^(\d{1,2}) ([A-Za-z]+),? (\d{4}) ?[-–] ?(\d{1,2}) ([A-Za-z]+),? (\d{4})/);
    if (d && monthOf(d[2]) && monthOf(d[5])) add({ kind: 'sale', name, start: iso(d[3], monthOf(d[2]), d[1]), end: iso(d[6], monthOf(d[5]), d[4]) });
    else if (/^TBD\b/i.test(when)) add({ kind: 'sale', name, start: null, end: null, tbd: true });
  }

  const parts = src.split(/<strong>\s*(\d{4}) Fests\s*<\/strong>/);
  for (let i = 1; i < parts.length; i += 2) {
    const year = Number(parts[i]);
    const table = parts[i + 1].match(/<table>[\s\S]*?<\/table>/)?.[0] ?? '';
    for (const r of table.matchAll(/<tr>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>/g)) {
      const [a, b] = r[1].split(/<br\s*\/?>/i).map(text);
      const pa = a?.match(/^([A-Za-z]+)\.? (\d{1,2})$/);
      const pb = (b || a)?.match(/^([A-Za-z]+)\.? (\d{1,2})$/);
      if (!pa || !pb || !monthOf(pa[1]) || !monthOf(pb[1])) continue;
      const sm = monthOf(pa[1]);
      const em = monthOf(pb[1]);
      add({ kind: 'fest', name: `Steam ${text(r[2])}`, start: iso(year, sm, pa[2]), end: iso(em < sm ? year + 1 : year, em, pb[2]) });
    }
  }

  for (const m of src.matchAll(/Next Fest \| ([A-Za-z]+) (\d{1,2}) ?- ?(?:([A-Za-z]+) )?(\d{1,2}), (\d{4})( \| CANCELLED)?/g)) {
    const sm = monthOf(m[1]);
    const em = m[3] ? monthOf(m[3]) : sm;
    if (!sm || !em) continue;
    const y = Number(m[5]);
    const e = { kind: 'nextfest', name: 'Steam Next Fest', start: iso(em < sm ? y - 1 : y, sm, m[2]), end: iso(y, em, m[4]) };
    if (m[6]) e.cancelled = true;
    add(e);
  }

  const order = { sale: 0, nextfest: 1, fest: 2 };
  return events.sort((x, y) => (x.start ?? '9999').localeCompare(y.start ?? '9999') || order[x.kind] - order[y.kind]);
}

// The page must still look like the calendar we know: at least one seasonal sale with dates. Otherwise the old file is kept.
export const looksRight = (events) => events.some((e) => e.kind === 'sale' && e.start);

// Events that have not ended on `today` (YYYY-MM-DD); a sale without dates (TBD) stays.
export const notEnded = (events, today) => events.filter((e) => e.tbd || (e.end && e.end >= today));
export const isOn = (e, today) => Boolean(e.start && !e.cancelled && e.start <= today && today <= e.end);
