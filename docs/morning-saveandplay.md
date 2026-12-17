# Morning run: phrase «день saveandplay»

Decided 21 Oct 2026 (docs/decisions.md). One phrase gives the owner EVERYTHING to approve in one message: the deal posts of the day, the post about the guide of the day and the comments of all accounts. One answer («ок все») and the programs do the rest. Claude never posts anything itself; nothing goes without the owner's «ок».

The steps and the short reply rules live in the skill `saveandplay-morning` (so the chat reads no long file in the morning). This file is the reference: change a rule here AND in the skill (propose_skills).

## The reading command (21 Oct: scripts/morning.mjs, `npm run morning:test`)
`cd REPO && git checkout -q main && git pull -q && node scripts/morning.mjs` (`--wide` for «день saveandplay 2», `--no-start` to never start the workflow by itself, `--stamp S` to fix the STAMP). It does in ONE command: `comments-branch.sh load`, `post-bluesky.mjs show`, `comments-drafts.mjs status`, `comments-show.mjs --all [--wide] --record-new-all STAMP`, and prints sections HEALTH (the alarm, since 16 Dec 2026, see below), LOAD, POSTS (one summary line, the posts exactly as printed), SENDING STATUS (limits and QUALITY only), COMMENTS (one block per account, then the SAVE command), NEXT.

## The alarm: section HEALTH (16 Dec 2026, docs/health.md)
The first section. `HEALTH: OK` = say nothing about it. `HEALTH: N problems. ALERT ...` = the FIRST lines of the message to the owner are these problems, in plain Russian, before the posts (they are already in Russian; shorten, do not soften). For a silent account add the reason from its `NO POST TODAY` line in POSTS. Do not try to fix anything in the morning run: say what is broken and go on with the posts and comments; the fix is a separate task in Claude Code.
STALE LIST / NO LIST: it starts the workflow «Comment candidates» once, waits up to 6 minutes, loads the branch again and runs the step with `--partial`. If gh is refused or the run fails, it runs with `--partial` anyway and prints an ACTION line for the owner (press Actions, Comment candidates, Run workflow). Exit code 1 = a part failed (the part says so).
It writes only the "shown" files in drafts/ and posts, approves and saves nothing: the replies (`comments-drafts.mjs new`), the SAVE command, the approvals and the owner's «ок» stay with the chat.

## After the owner's answer
- Posts: `node scripts/post-bluesky.mjs approve --ok all` (numbers, `--skip`; `--now` only if he asks for everything at once), then the ONE command it prints. «стоп»: `post-bluesky.mjs cancel`.
- Guide («ок статья» or «ок все»): it must be on the site before its post goes. If not, run the publish steps of `PUBLISH.md` (`article-tools.mjs take SLUG`, build, checks, commit, push to main). That is a deploy: do it only when his answer names the guide or says «ок все»; if the system blocks it, say that exactly one thing is blocked and wait for «влей в main». Its post waits for the page by itself.
- Comments: `comments-drafts.mjs approve --account ACCOUNT --ok all` (as in docs/comments-saveandplay.md, «Sending through the program»), then the ONE command it prints. Mastodon too since 16 Dec 2026 (`--account mastodon-prices`): nothing is sent by hand.
- Boosts (17 Dec 2026; «ок все» or «ок репосты»): `comments-drafts.mjs approve --account mastodon-boosts --ok all` (or the numbers he named), its file in the same ONE save command as the comments. At most 3 a day, no text (docs/comments-saveandplay-mastodon.md, "Boosts").
- Later («как дела»): `bash scripts/comments-branch.sh load`, read the newest `posts-sent-*.json`, tell which posts are live (links) and which wait for their hour.

## The hours (data/post-schedule.json)
Posts of ONE Bluesky account go `spacingHours` apart (2): the first at once, then every 2 h, in the order of `data/post-schedule.json` (since 16 Dec 2026: free game, prices, prices-2, article, play together, prices-kinguin). Cozy and Retro have their own lines. The sender on GitHub looks every hour (07:07-18:07 Bogota), so a post goes out within about an hour after its hour. Change the spacing or the order in `data/post-schedule.json` (no code change).

## Rules that stay
FREE GAME posts (16 Dec 2026, docs/free-games.md) come in POSTS like the others: a giveaway of Epic, Steam or GOG, no Ad line (no affiliate link), approved with «ок все», posted first. Post texts are made by the daily brief, never by a model; the program posts the exact approved text and checks it again right before it goes. The guide post has no `Ad` line. Mastodon posts (since 16 Dec 2026) come in POSTS as `MASTODON ...` after the Bluesky posts; the same «ок все» approves them and the program posts them at their hour, nothing is pasted by hand (docs/posts-bluesky.md, section Mastodon). Mastodon replies under other people's posts (since 16 Dec 2026) go like the other accounts: drafts through `comments-drafts.mjs new --account mastodon-prices` (`mastodon-prices-wide` with `--wide`), the same «ок» (he names the account: «ок mastodon»), at most 10 a day. The last line of the reading command says which accounts the program sends for: it wins over an older skill text.

## Skill text to change (propose_skills, waiting since 16 Dec 2026)
The skills `saveandplay-morning` and `post-for-today` on claude.ai still say Mastodon goes by hand, and `saveandplay-morning` does not know the section HEALTH yet. Proposed text for `saveandplay-morning`:
- New first rule of the message: "If the reading command printed `HEALTH: N problems. ALERT`, the message starts with those lines in plain Russian (for a silent account add the reason from POSTS), then the posts. `HEALTH: OK` = nothing about it." (The command itself says so too, so the chat follows it even before the skill is changed.)
- Step 4: "For each account sent by the program (`prices`, `mastodon-prices`, `cozy`, `retro`; with `--wide`: `prices-wide`, `mastodon-prices-wide`, `cozy-wide`, `retro-wide`) write ... (Mastodon: the FIRST link of each post). `SENT BY HAND` (exit 4): show the draft with the post link, he sends it by hand."
- Step 6: «ок mastodon» next to «ок cozy», «ок retro 1 2»; drop the line "Mastodon is still pasted by hand": Mastodon posts come in POSTS and go on «ок все».
- Rule Mastodon: "... never start with the author's @name (the program adds it) ... at most 10 a day, sent by the program." instead of "He sends it by hand."
- New (17 Dec 2026): the block `mastodon-boosts` (headed BOOSTS) is boosts, not replies: pick at most 3 posts, `new --account mastodon-boosts` with `[{"post": "<FIRST link>"}]` and no text, show them in their own block «Репосты в Mastodon»; «ок все» or «ок репосты» approves them (`approve --account mastodon-boosts`). The reading command prints this too (line `BOOSTS:`).
For `post-for-today`, step 5: Mastodon posts come in POSTS as `MASTODON ...` and the program posts them after «ок»; nothing is pasted by hand (docs/posts-bluesky.md, section Mastodon).
