---
layout: ../../layouts/Article.astro
title: "How to make a FiveM server for GTA V roleplay: what you need, what it costs, the rules"
description: "Start your own GTA V roleplay server on FiveM: the free license key, the 48-player limit, frameworks like ESX and Qbox, renting or hosting at home, prices, and what Rockstar's rules forbid you to sell."
updated: 2026-12-17
image: /og/gta-5-roleplay-server-fivem.png
imageAlt: "A card titled Your own GTA V roleplay server. Left box, Every player needs: GTA V on PC, fully updated, and the FiveM client. Right box, The server needs: a free Cfx license key, and a paid Element Club plan for more than 48 players. Source: Cfx documentation, read December 17, 2026."
hostGame: "GTA V (FiveM)"
hosts:
  survivalServers:
    path: /services/game_servers/grand_theft_auto_5/
    facts:
      - "txAdmin comes set up in the control panel."
      - "Plans from 10 to 64 player slots."
      - "GTA V Enhanced is listed as supported (Early Access)."
      - "The FAQ says the host runs the server's MySQL database and the backups; you bring your Cfx server key."
---

GTA V roleplay servers, where players hold jobs, run businesses and act out a life in Los Santos, run on **FiveM**. FiveM is a multiplayer mod for GTA V on PC. It does not use GTA Online: each server is its own world, with its own rules and scripts. FiveM is made by Cfx.re, and Rockstar now runs it (Rockstar's license for FiveM and RedM calls fivem.net and redm.net "Rockstar's websites").

Waiting for GTA VI instead? It is not on PC yet: see [is GTA 6 on PC?](/gta-6-pc/), checked every day.

This guide lists what you need before you start, the two ways to run a server, what it costs, and what Rockstar's rules say about making money from it. Every fact comes from the pages listed under Sources, read on December 17, 2026.

## What every player needs

- **GTA V on PC.** The FiveM documentation says FiveM "requires a fully updated installation of GTAV" and does not work with pirated copies. It names the Rockstar Games Store, Steam, the Epic Games Store, Amazon and the Xbox Store as common places to buy it.
- **The FiveM client** from fivem.net. Survival Servers puts it simply: every player who joins needs GTA V on PC and the FiveM client.

So your friends cannot join from a console. FiveM is PC only.

## What the server needs

1. **A free license key.** Every FiveM server runs on a key from the Cfx Portal (portal.cfx.re). The FiveM documentation asks you to register it before anything else.
2. **A player limit that fits.** A standard key allows up to 48 players. The Cfx guide for hosting providers says that "to use more than 48 slots, you will need FiveM Element Club Argentum or above", a paid subscription from the Cfx Portal. A server for a group of friends does not need it.
3. **A framework, if you want roleplay.** A framework is the base that adds characters, jobs, money and inventories. The FiveM documentation lists ESX, ND, Qbox and vRP for FiveM. Survival Servers also names QBCore. Its setup notes say that ESX and similar frameworks keep player data in a MySQL database.
4. **A computer that stays on.** Either your own machine or a rented server (next section).

## Rent a server or run it at home

**At home.** The FiveM documentation has a step-by-step guide that uses txAdmin, a web page that sets the server up for you:

1. Download the recommended server build from the FiveM server download page and extract it (for example to `C:\FXServer\server`).
2. Run `FXServer.exe`. A page opens in your browser: link your Cfx account, make an admin password and name the server.
3. Pick a recipe, for example "CFX Default FiveM". The documentation warns that some recipes need a database server.
4. Paste your license key and click Run Recipe, then "Save & Run Server".

A FiveM for GTA V Enhanced server also needs the Microsoft Visual C++ 2017 Redistributable, and its files have other names (`cfx-server.exe`). The documentation calls the Linux version "a courtesy port" and says problems are more likely to be fixed on Windows. To let friends in from outside your home, you also have to forward the server's port on your router. Your PC must stay on while people play.

**Rented.** A game server host runs the machine in a data center. The Cfx guide calls this "the fastest and easiest way to set up a FiveM server". On Survival Servers, for example, you order a plan, paste your Cfx key into the control panel and finish the setup in txAdmin.

Cfx keeps its own list of "authorized hosting partners" on fivem.net: GPORTAL, Shockbyte, Nitrado, Nodecraft, xREALM and ZAP-Hosting. The same page says that an Element Club subscription comes with a month of free server hosting from one of those partners. Survival Servers, the host linked at the end of this guide, is not on that list. Whichever host you pick, the server runs on your own Cfx key.

For the general choice, read our guide on [whether to rent a server or host at home](/servers/rent-a-server-or-host-at-home/).

## What it costs

| | Price on December 17, 2026 |
|---|---|
| Cfx license key | Free |
| Element Club (only for more than 48 players) | Paid; see the Cfx Portal |
| Survival Servers, 10 slots for 3 days | $3.00 |
| Survival Servers, 32 slots | $22.50 a month |
| Survival Servers, 64 slots | $41.50 a month |
| GTA V | Every player buys their own copy |

The host prices are the regular prices on its GTA V page that day, without the holiday coupon it showed. Prices change, so check the order page.

## Rules for making money from your server

Many roleplay servers sell perks to cover their costs. Rockstar's Creator Platform License Agreement (updated September 10, 2026) covers FiveM and RedM. Its section 3.1 lists ways you may **not** make money from a server, including:

- real-money gambling or any way for players to cash out real money;
- loot boxes, gacha or other paid chance-based features;
- selling in-game currency for real money;
- selling Rockstar's own virtual items;
- running the server as the "official" server of a brand or sponsor, or putting third-party ads and sponsorships into your content;
- anything with cryptocurrencies or NFTs.

The agreement says this list "is not exhaustive". On fivem.net, Cfx calls Tebex its "exclusive monetization partner". Read the full agreement before you sell anything. This is not legal advice.

## What we did not check

- We have not tested FiveM servers from any host.
- The price of Element Club, which is sold on the Cfx Portal.
- How much memory a busy roleplay server needs: the FiveM pages we read do not give a number.

Running Red Dead Redemption 2 instead? Read [how to make a RedM server for Red Dead Redemption 2 roleplay](/servers/red-dead-redemption-2-roleplay-server-redm/).

## Sources

<ul class="sources">
<li><a href="https://docs.fivem.net/docs/server-manual/setting-up-a-server/" rel="noopener">Cfx documentation: Setting Up a Server</a>, read December 17, 2026</li>
<li><a href="https://docs.fivem.net/docs/server-manual/setting-up-a-server-txadmin/" rel="noopener">Cfx documentation: Setting up a server using txAdmin</a>, read December 17, 2026</li>
<li><a href="https://docs.fivem.net/docs/server-manual/setting-up-a-server-vanilla/" rel="noopener">Cfx documentation: Setting Up a Vanilla FXServer</a> (the Linux note), read December 17, 2026</li>
<li><a href="https://docs.fivem.net/docs/server-manual/game-server-hosting-providers/" rel="noopener">Cfx documentation: Setting Up a Server Using a Game Server Hosting Provider</a>, read December 17, 2026</li>
<li><a href="https://docs.fivem.net/docs/server-manual/frameworks/" rel="noopener">Cfx documentation: Frameworks</a>, read December 17, 2026</li>
<li><a href="https://docs.fivem.net/docs/client-manual/where-to-buy-gtav/" rel="noopener">Cfx documentation: Where to Buy GTAV</a>, read December 17, 2026</li>
<li><a href="https://fivem.net/server-hosting" rel="noopener">FiveM: Server hosting</a> (authorized partners, Tebex), read December 17, 2026</li>
<li><a href="https://fivem.net/terms" rel="noopener">Rockstar Games: Creator Platform License Agreement</a> (PDF, updated September 10, 2026), read December 17, 2026</li>
<li><a href="https://www.survivalservers.com/services/game_servers/grand_theft_auto_5/" rel="noopener nofollow">Survival Servers: GTA V FiveM Server Hosting</a>, read December 17, 2026</li>
</ul>
