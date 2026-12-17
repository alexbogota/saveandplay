---
layout: ../../layouts/Article.astro
title: "How to make a RedM server for Red Dead Redemption 2 roleplay: what you need, what it costs, the rules"
description: "Start your own Red Dead Redemption 2 roleplay server on RedM: the free Cfx license key, the 48-player limit, frameworks like VORP, renting or hosting at home, prices, and what Rockstar's rules forbid you to sell."
updated: 2026-12-17
image: /og/red-dead-redemption-2-roleplay-server-redm.png
imageAlt: "A card titled Your own Red Dead 2 roleplay server. Left box, Every player needs: Red Dead Redemption 2 on PC, fully updated, and the RedM client. Right box, The server needs: a free Cfx license key, and a paid Element Club plan for more than 48 players. Source: Cfx and Survival Servers pages, read December 17, 2026."
hostGame: "Red Dead Redemption 2 (RedM)"
hosts:
  survivalServers:
    path: /services/game_servers/red_dead_redemption_2/
    facts:
      - "txAdmin comes installed, with a MySQL database for frameworks like VORP or RSG."
      - "Plans from 10 to 128 player slots."
      - "Mods, resources and scripts can be uploaded over FTP."
---

Red Dead Redemption 2 roleplay servers, where players live as ranchers, lawmen and outlaws, run on **RedM**. RedM is a multiplayer mod for Red Dead Redemption 2 on PC, made by Cfx.re, the team behind FiveM for GTA V. It does not use Red Dead Online: each server is its own world with its own rules and scripts. Rockstar now runs it (Rockstar's license for FiveM and RedM calls fivem.net and redm.net "Rockstar's websites").

This guide lists what you need before you start, the two ways to run a server, what it costs, and what Rockstar's rules say about making money from it. Every fact comes from the pages listed under Sources, read on December 17, 2026.

## What every player needs

- **Red Dead Redemption 2 on PC.** The Cfx documentation says RedM "requires a fully updated installation of Red Dead Redemption 2" and does not work with pirated copies. It names the Rockstar Games Store, Steam and the Epic Games Store as common places to buy it.
- **The RedM client** from redm.net.

RedM is PC only. Survival Servers' FAQ says it plainly: "every player needs the PC version of the game". Friends on PlayStation or Xbox cannot join.

## What the server needs

1. **A free license key.** RedM servers run on the same kind of key as FiveM servers, made on the Cfx Portal (Survival Servers calls it "your free Cfx.re license key").
2. **A player limit that fits.** Survival Servers' FAQ says a standard key allows up to 48 players with OneSync, and that more than 48 needs your own Cfx.re Element Club subscription, "the same as on FiveM". A server for a group of friends does not need it.
3. **A framework, if you want roleplay.** A framework adds characters, inventories, jobs and an economy. The Cfx documentation lists VORP as a RedM framework; Survival Servers also names RedEM:RP and RSG. Survival Servers says a framework like VORP or RSG needs a MySQL database for player data.
4. **A computer that stays on.** Survival Servers' FAQ says a RedM server needs "a fast quad-core CPU, at least 8 GB of RAM and SSD storage, and more for 30+ players".

## Rent a server or run it at home

**At home.** Survival Servers' page describes the steps for running RedM yourself: download the latest server files, add a `server.cfg` and the default resources (cfx-server-data), set up a MySQL database if you use a framework, add your license key to `server.cfg`, and start the server with the extra setting `+set gamename rdr3`. Its FAQ adds that you have to open port 30120 on your router, and handle server builds and updates yourself. Your PC must stay on while people play.

**Rented.** A game server host runs the machine in a data center. On Survival Servers you order a plan, then add your Cfx license key in txAdmin, which comes installed.

For the general choice, read our guide on [whether to rent a server or host at home](/servers/rent-a-server-or-host-at-home/).

## What it costs

| | Price on December 17, 2026 |
|---|---|
| Cfx license key | Free |
| Element Club (only for more than 48 players) | Paid; see the Cfx Portal |
| Survival Servers, 10 slots for 3 days | $2.69 |
| Survival Servers, 32 slots | $21.95 a month |
| Survival Servers, 128 slots | $68.95 a month |
| Red Dead Redemption 2 | Every player buys their own copy |

The host prices are the regular prices on its Red Dead Redemption 2 page that day, without the holiday coupon it showed. Prices change, so check the order page.

## Rules for making money from your server

Rockstar's Creator Platform License Agreement (updated September 10, 2026) covers both FiveM and RedM. Its section 3.1 lists ways you may **not** make money from a server, including:

- real-money gambling or any way for players to cash out real money;
- loot boxes, gacha or other paid chance-based features;
- selling in-game currency for real money;
- selling Rockstar's own virtual items;
- running the server as the "official" server of a brand or sponsor, or putting third-party ads and sponsorships into your content;
- anything with cryptocurrencies or NFTs.

The agreement says this list "is not exhaustive". Read the full agreement before you sell anything. This is not legal advice.

## What we did not check

- We have not tested RedM servers from any host.
- The player limit and the hardware numbers come from Survival Servers' FAQ, not from a Cfx page.
- The price of Element Club, which is sold on the Cfx Portal.

Running GTA V instead? Read [how to make a FiveM server for GTA V roleplay](/servers/gta-5-roleplay-server-fivem/).

## Sources

<ul class="sources">
<li><a href="https://docs.fivem.net/docs/client-manual/where-to-buy-rdr3/" rel="noopener">Cfx documentation: Where to Buy Red Dead Redemption 2</a>, read December 17, 2026</li>
<li><a href="https://docs.fivem.net/docs/server-manual/frameworks/" rel="noopener">Cfx documentation: Frameworks</a>, read December 17, 2026</li>
<li><a href="https://redm.net/" rel="noopener">RedM</a>, read December 17, 2026</li>
<li><a href="https://fivem.net/terms" rel="noopener">Rockstar Games: Creator Platform License Agreement</a> (PDF, updated September 10, 2026), read December 17, 2026</li>
<li><a href="https://www.survivalservers.com/services/game_servers/red_dead_redemption_2/" rel="noopener nofollow">Survival Servers: Red Dead Redemption 2 Server Hosting</a>, read December 17, 2026</li>
</ul>
