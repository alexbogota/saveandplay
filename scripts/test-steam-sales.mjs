// Checks for the Steam sale dates (scripts/lib/steam-sales.mjs, scripts/steam-sales.mjs). Run: npm run steam-sales:test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseSteamEvents, looksRight, notEnded, isOn } from './lib/steam-sales.mjs';
import { main } from './steam-sales.mjs';

// A short copy of the Steamworks page as it looked on December 17, 2026.
const PAGE = `<div class="documentation_bbcode">Steam hosts a number of seasonal and thematic sales.<h2 class="bb_section"><a name="1"></a>Seasonal Sales</h2>Four times a year...<br>
<h2 class="bb_subsection"><a name="1"></a><strong>Winter Sale 2026</strong> | 17 December, 2026 - 4 January, 2027</h2> <h2 class="bb_subsection"><a name="1"></a><strong>Spring Sale 2027</strong> | 18 March, 2027 - 25 March, 2027</h2> <h2 class="bb_subsection"><a name="1"></a><strong>Autumn Sale 2027</strong> | TBD</h2>
<h2 class="bb_section"><a name="2"></a>Black Friday 2026</h2>From November 26th 10AM PT through November 30th 10AM PT...
<h2 class="bb_subsection"><a name="4"></a><strong>2027 Fests</strong></h2><table><tr><th>Event Dates</th><th>Theme</th><th>Registration</th></tr><tr><td>Jan 14<br>Jan 18</td><td>Desktop Companion Fest</td><td>R</td></tr><tr><td>Feb 8<br>Feb 15</td><td>Couch Co-Op Fest</td><td>R</td></tr><tr><td>Soon</td><td>Mystery Fest</td><td>R</td></tr></table>
<h2 class="bb_subsection"><a name="4"></a><strong>2026 Fests</strong></h2><table><tr><td>Dec 28<br>Jan 4</td><td>Snow &amp; Ice Fest</td><td>R</td></tr></table>
<h2 class="bb_subsection"><a name="7"></a>Next Fest | February 22 - March 1, 2027 | CANCELLED</h2><h2 class="bb_subsection"><a name="8"></a>Next Fest | June 14 - 21, 2027</h2></div>`;

test('reads seasonal sales, fests (also across the new year) and Next Fest, sorted by start', () => {
  const ev = parseSteamEvents(PAGE);
  assert.deepEqual(ev.map((e) => [e.name, e.start, e.end]), [
    ['Steam Winter Sale 2026', '2026-12-17', '2027-01-04'],
    ['Steam Snow & Ice Fest', '2026-12-28', '2027-01-04'],
    ['Steam Desktop Companion Fest', '2027-01-14', '2027-01-18'],
    ['Steam Couch Co-Op Fest', '2027-02-08', '2027-02-15'],
    ['Steam Next Fest', '2027-02-22', '2027-03-01'],
    ['Steam Spring Sale 2027', '2027-03-18', '2027-03-25'],
    ['Steam Next Fest', '2027-06-14', '2027-06-21'],
    ['Steam Autumn Sale 2027', null, null],
  ]);
  assert.equal(ev.find((e) => e.start === '2027-02-22').cancelled, true);
  assert.equal(ev.find((e) => e.start === '2027-06-14').cancelled, undefined);
  assert.equal(ev.at(-1).tbd, true);
  assert.equal(looksRight(ev), true);
});

test('a page without dated seasonal sales does not look right; wrong days are dropped', () => {
  assert.equal(looksRight(parseSteamEvents('<p>Page moved</p>')), false);
  assert.equal(looksRight(parseSteamEvents('<strong>Winter Sale 2026</strong> | TBD<')), false);
  assert.deepEqual(parseSteamEvents('<strong>Winter Sale 2026</strong> | 31 February, 2027 - 4 March, 2027<'), []);
});

test('on now and not ended', () => {
  const ev = parseSteamEvents(PAGE);
  const winter = ev[0];
  assert.equal(isOn(winter, '2026-12-16'), false);
  assert.equal(isOn(winter, '2026-12-17'), true);
  assert.equal(isOn(winter, '2027-01-04'), true);
  assert.equal(isOn(winter, '2027-01-05'), false);
  assert.equal(isOn(ev.find((e) => e.cancelled), '2027-02-25'), false);
  const left = notEnded(ev, '2027-01-05').map((e) => e.name);
  assert.equal(left.includes('Steam Winter Sale 2026'), false);
  assert.equal(left.includes('Steam Autumn Sale 2027'), true);
});

test('the program writes the file after a good read and keeps the old one after a bad read', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'steam-sales-'));
  const page = join(dir, 'page.html');
  const out = join(dir, 'steam-sales.json');
  const rules = join(dir, 'rules.json');
  writeFileSync(page, PAGE);
  writeFileSync(rules, JSON.stringify({ steamSales: { enabled: true } }));
  Object.assign(process.env, { STEAM_SALES_SOURCE_FILE: page, STEAM_SALES_FILE: out, RULES_FILE: rules, STEAM_SALES_NOW: '2026-12-17T12:00:00Z' });
  const log = console.log;
  console.log = () => {};
  try {
    assert.equal(await main(['--dry-run']), 0);
    assert.equal(existsSync(out), false);
    assert.equal(await main([]), 0);
    const file = JSON.parse(readFileSync(out, 'utf8'));
    assert.equal(file.checkedAt, '2026-12-17T12:00:00.000Z');
    assert.equal(file.events.length, 8);
    writeFileSync(page, '<p>Page moved</p>');
    process.env.STEAM_SALES_NOW = '2026-12-18T12:00:00Z';
    assert.equal(await main([]), 1);
    assert.equal(JSON.parse(readFileSync(out, 'utf8')).checkedAt, '2026-12-17T12:00:00.000Z');
    writeFileSync(rules, JSON.stringify({ steamSales: { enabled: false } }));
    assert.equal(await main([]), 0);
  } finally {
    console.log = log;
    for (const k of ['STEAM_SALES_SOURCE_FILE', 'STEAM_SALES_FILE', 'RULES_FILE', 'STEAM_SALES_NOW']) delete process.env[k];
  }
});

test('the page for a US visitor (GitHub) has the month first: the same dates are read', () => {
  const us = PAGE.replace(/(\d{1,2}) ([A-Z][a-z]+), (\d{4}) - (\d{1,2}) ([A-Z][a-z]+), (\d{4})/g, '$2 $1, $3 - $5 $4, $6');
  assert.match(us, /Winter Sale 2026<\/strong> \| December 17, 2026 - January 4, 2027/);
  assert.deepEqual(parseSteamEvents(us), parseSteamEvents(PAGE));
});
