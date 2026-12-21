// Reads IndieGala's sale feed page by page, and does not give up on the first slow answer.
//
// Why (21 Dec 2026): on 18, 19 and 20 December one page of the feed did not answer in 60 seconds (IndieGala is slow in big sales: a page of
// 13 MB can take 1-2 minutes) and the whole IndieGala update failed, because every page was asked only once.
//
// Now a page that fails goes to the end of the queue and is asked again (up to `tries` times), while the others are read. When the time is
// over, or a page never answers, the pages that did answer are still used: the caller is told which are missing (failed).
// Only when not a single page answers is it an error.
//
// getPage(number, timeoutMs) -> the text of the page (throws when it does not answer). now and sleep are replaced in the tests.

const field = (xml, tag) => (xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)) || [, ''])[1].trim();

export const FEED_LIMITS = {
  timeoutMs: 150e3, // one page
  tries: 4, // how many times one page is asked
  budgetMs: 18 * 60e3, // all pages together (the whole IndieGala program has 40 minutes, the workflow 60)
  pauseMs: 2000, // between two pages
  retryPauseMs: 15e3, // after a page that did not answer
};

export async function readFeedPages({ getPage, log = console.log, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), limits = {} }) {
  const l = { ...FEED_LIMITS, ...limits };
  const deadline = now() + l.budgetMs;
  const read = new Map(); // page number -> its items
  const tries = new Map();
  const reasons = new Map();
  const failed = [];
  const queue = [1];
  let pages = null; // known after the first page that answers

  while (queue.length) {
    const page = queue.shift();
    const left = deadline - now();
    if (left <= 0) {
      failed.push(page);
      continue;
    }
    const n = (tries.get(page) ?? 0) + 1;
    tries.set(page, n);
    let ok = false;
    try {
      const xml = await getPage(page, Math.min(l.timeoutMs, left));
      const total = Number(field(xml, 'totalPages'));
      const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
      // The end of the file is there and it is a feed: a page cut in the middle or a guard page is not an answer.
      if (!total || !/<\/(rss|channel|items|feed|xml)[^>]*>\s*$/i.test(xml.slice(-200))) throw new Error(`the answer is not a whole feed page (${xml.length} characters)`);
      read.set(page, items);
      ok = true;
      if (pages === null) {
        pages = total;
        for (let p = 1; p <= pages; p++) if (p !== page) queue.push(p);
      }
      log(`Feed page ${page} of ${pages}: ${[...read.values()].reduce((s, x) => s + x.length, 0)} items so far${n > 1 ? ` (try ${n})` : ''}`);
    } catch (e) {
      const why = e?.name === 'TimeoutError' ? 'no answer in time' : (e?.message ?? String(e));
      reasons.set(page, why);
      log(`Feed page ${page}, try ${n}: ${why}`);
      if (n < l.tries) queue.push(page);
      else failed.push(page);
    }
    if (queue.length) await sleep(ok ? l.pauseMs : l.retryPauseMs);
  }

  if (!read.size) throw new Error(`the feed did not answer (${tries.get(1)} tries): ${reasons.get(1)}`);
  return { items: [...read.keys()].sort((a, b) => a - b).flatMap((p) => read.get(p)), pages, failed: failed.sort((a, b) => a - b) };
}

// What the result means for the site (scripts/update-deals.mjs). info = drafts/indiegala-info.json: { pages, failed, passed, skipped, picked }.
// No game that fits the rules is a normal answer: IndieGala's sales are often from small publishers. It is a fault only when the games could
// not be checked: Steam gave no answer for most of them (this is how the broken Steam address stayed unseen in November 2026).
export function verdict(info) {
  const passed = Number(info?.passed) || 0;
  const noAnswer = Number(info?.skipped?.steamNoAnswer) || 0;
  if (passed > 0 && noAnswer > passed / 2) return { error: `Steam не ответил на ${noAnswer} из ${passed} проверок игр IndieGala: старые записи оставлены` };
  const notes = [];
  if (info?.failed?.length) notes.push(`не ответили страницы ленты ${info.failed.join(', ')} из ${info.pages}: их игры остаются со старой ценой, пока она не старше срока`);
  if (!info?.picked) notes.push(`лента прочитана, но ни одна игра не подошла под правила (дошли до проверки в Steam: ${passed})`);
  return { notes, partial: Boolean(info?.failed?.length) };
}
