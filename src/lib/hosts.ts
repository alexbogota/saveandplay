// Game server hosts we link to. Every fact below is copied from the provider's own website
// on the date in "checkedOn". Do not add prices (they change) and do not add claims we have not seen on the site.
export interface Host {
  name: string;
  site: string;
  affiliateUrl: string;
  checkedOn: string;
  games: string;
  locations: string;
  facts: string[];
  // The affiliate link to the page of one game on the host's site (path from data/coop-games.json). Hosts without it are not used on game pages.
  gameUrl?: (path: string) => string;
}

// Direct affiliate program (no network, see docs/partners.md). ref = our account, trckit = campaign mark:
// "site" for every button; src/components/ClickMark.astro swaps it for the visit source on a real click (bots keep "site").
export const survivalServers: Host = {
  name: 'Survival Servers',
  site: 'https://www.survivalservers.com',
  affiliateUrl: 'https://www.survivalservers.com/?ref=alex70&trckit=site',
  // The ref mark works on any page of their site (checked October 22, 2026: the affiliate cookie is set on a game page too).
  gameUrl: (path) => `https://www.survivalservers.com${path}?ref=alex70&trckit=site`,
  checkedOn: 'October 22, 2026',
  games: 'More than 100 games, including cozy co-op games such as Stardew Valley, Core Keeper, Terraria and Necesse, plus Valheim, Palworld, Enshrouded and Minecraft.',
  locations: 'USA (Los Angeles, Seattle, Dallas, New York, Miami), Germany, France, Singapore.',
  facts: [
    'Servers are listed as set up instantly after payment.',
    'DDoS protection is listed for every server; automated off-site backups for selected games.',
    'You can switch the server location at any time, according to the feature list.',
    'Support is by ticket and email, with a community forum and a staff wiki.',
  ],
};

// Cards shown on /servers/ and under every server guide, in this order.
export const hosts: Host[] = [survivalServers];

// The same hosts by the key used in data/coop-games.json ("hosts": { "survivalServers": ... }).
export const hostsByKey: Record<string, Host> = { survivalServers };
