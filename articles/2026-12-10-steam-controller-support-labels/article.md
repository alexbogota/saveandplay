---
layout: ../../layouts/Article.astro
section: guides
title: "Steam controller support: what Full, Partial and no label mean before you buy"
description: "Planning to play with a gamepad on a PC? Here is how to read the controller line on a Steam page, with four real games and what Valve's own rules say."
updated: 2026-12-10
image: /og/steam-controller-support-labels.png
imageAlt: "Four Steam games read on December 10, 2026 and their controller label. No Man's Sky: Full controller support. Thronebreaker: The Witcher Tales: Full controller support. This War of Mine: Partial controller support. SimCity 4 Deluxe Edition: no controller line."
---

If you play on a couch, or just prefer a gamepad to a keyboard, one line on the Steam page matters a lot: the controller support label. It is easy to miss and easy to misread.

The label is small, but it is written by the game's publisher, and it has three states: Full, Partial and nothing at all. This guide shows what each one tells you, what it does not, and what we found on four real Steam pages.

## The short version

- **Three states exist on a store page:** "Full controller support", "Partial Controller Support", or no controller line.
- **"Full" is a claim by the publisher.** Valve describes what full support should mean for developers, but we found no page saying Steam checks each game against it.
- **No line does not always mean "no gamepad".** Steam Input can make a gamepad work in games without native support, though Valve says some games run into problems.
- **A page can hide the label from a quick read.** Two of the four pages we read as plain text showed no controller line, yet Steam's own store data had one.

## Where the label is

On the store page, look at the sidebar or the feature list near the game description. Steam shows features such as "Single-player", "Steam Cloud" and "Family Sharing" as a list. Controller support is one entry in that list, written as "Full controller support" or "Partial Controller Support".

Steam also publishes the same data in a machine-readable form that its store uses. It has a field `controller_support` that is set to `full` for games with the Full label. For a game with the Partial label, that field was absent and only the category "Partial Controller Support" was present. Treat the category list as the source of truth.

## What we read on December 10, 2026

We read the store data of four games:

| Game | Controller line on the page |
|---|---|
| No Man's Sky | Full controller support |
| Thronebreaker: The Witcher Tales | Full controller support |
| This War of Mine | Partial Controller Support |
| SimCity 4 Deluxe Edition | none (only Single-player and Family Sharing listed) |

A note on method. We first opened the pages of No Man's Sky and This War of Mine as plain text, and neither showed any controller line. The store data showed "Full controller support" for the first and "Partial Controller Support" for the second. So if you copy a page into a tool and see no label, that does not prove the label is absent. Look at the page in a normal browser.

No Man's Sky also lists "Tracked Controller Support", "VR Supported", "DualShock Controller Support" and "DualSense Controller Support". These are separate entries. "Full controller support" is about regular gamepads. The others are about specific devices.

## What the three states mean

- **Full controller support.** The publisher says the game can be played with a controller from start to finish. Valve's developer page lists what it asks of games it calls fully supported, such as using the right controller button prompts on screen, publishing an official controller configuration, and not requiring mouse or keyboard input from a launcher.
- **Partial Controller Support.** The publisher says some parts work with a controller and some do not. We could not find a Valve page that defines "partial" in words. Our reading: expect at least some menus or actions to need a mouse or keyboard. Treat that as our reading, not Valve's definition.
- **No line.** The publisher did not declare controller support. That is not the same as "does not work".

## No label, but a gamepad may still work

Valve's developer documentation says Steam Input can make a controller work with games that lack native support. Steam passes gamepad input to the game as standard Xbox controller input. The same page names the most common cause of problems: games that do not let mouse and gamepad input work at the same time.

Practically, a game with no label may be playable with a gamepad through Steam's controller settings, but that is not promised by the store page. We did not test any of the four games with a controller.

## A five-minute check

1. Open the store page in a normal browser and find the feature list.
2. Look for "Full controller support" or "Partial Controller Support".
3. If you only play with a gamepad, treat "Partial" and "no line" as a question, not a no.
4. Read recent reviews and the discussion forum for the words "controller" or "gamepad".
5. Check whether a launcher or text entry might need a keyboard.
6. If it still turns out wrong, remember the refund window. Our guide to [how Steam refunds work](/guides/how-steam-refunds-work/) explains the 14-day, 2-hour rule.

## What we did not check

We did not play any of the four games or test a controller. We found no Valve page that defines the store labels "Full" and "Partial", so the description of "Partial" is our reading. The criteria for full support come from Valve's developer page and describe what Valve asks of developers, not an audit of each game. We did not check other stores or the Steam Deck rating, which is a different system. Pages can change after December 10, 2026.

## How we handle this

Some store links elsewhere on our site are affiliate links, and we mark them clearly. This guide contains no affiliate links, and it is written from the sources listed below. Read [how affiliate links work on our site](/disclosure/).

## Sources

- [No Man's Sky on Steam](https://store.steampowered.com/app/275850/No_Mans_Sky/)
- [This War of Mine on Steam](https://store.steampowered.com/app/282070/This_War_of_Mine/)
- [Thronebreaker: The Witcher Tales on Steam](https://store.steampowered.com/app/973760/Thronebreaker_The_Witcher_Tales/)
- [SimCity 4 Deluxe Edition on Steam](https://store.steampowered.com/app/24780/SimCity_4_Deluxe_Edition/)
- [Steamworks documentation: Getting started with Steam Input for developers](https://partner.steamgames.com/doc/features/steam_controller/getting_started_for_devs)
- [Steamworks documentation: Editing your store page](https://partner.steamgames.com/doc/store/editing)

Pages were read on December 10, 2026. Store pages can change, so check the feature list yourself before you buy.
