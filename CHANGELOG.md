# Changelog

All notable changes to Digestgram are listed here, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). While the version is 0.x, a breaking
change or a new feature is a minor bump and a fix-only release is a patch bump; see
"Versions and upgrading" in the README. Breaking changes get their own "Breaking" section with the
manual steps.

## [Unreleased]

## [0.12.0] - 2026-12-30

Spec: [#174](https://github.com/behindthestack-cc/digestgram/issues/174), use a Claude subscription for the chat models.

**What an existing install sees:**

- **The chat models stay on OpenRouter until you switch them.** Until then you see two new cards, "Claude subscription (optional)" on Setup and "Chat models" in Settings, and the four changes under "Fixed". Everything else in the app is asked, priced and exported as before.
- **A Docker image has to be built again, as with every version, and it is about 300 to 350 MB larger**, because it now includes Claude Code.
- There is nothing to do. There are no new settings in `config.yaml` or `.env`, the database stays at version 6 and nothing is converted.

### Added

- **The chat models can run on your own Claude subscription.** Settings → Chat models switches every role but Jev to the Claude Code that you installed and logged in to, version 2.1.345 or newer. Such requests cost 0 USD in the app and are shown with their tokens; forms show the expected tokens beside Jev's dollars. See "Using a Claude subscription" in the README ([#174](https://github.com/behindthestack-cc/digestgram/issues/174)).
- Setup says whether Claude Code is installed, logged in and answers, and what to run if not ([#175](https://github.com/behindthestack-cc/digestgram/issues/175)).
- The Claude model of each role can be chosen, as an exact version ([#178](https://github.com/behindthestack-cc/digestgram/issues/178)).
- A usage stop, on at 80% of the weekly usage limit: from then on nothing further is asked of the subscription. A reached limit and paid extra usage stop too ([#180](https://github.com/behindthestack-cc/digestgram/issues/180)).
- On the subscription the second model of a scope check is Claude Sonnet 5.5, because Haiku was clearly worse in a measurement. It reads at most 60 posts, or 300 in a larger sample ([#183](https://github.com/behindthestack-cc/digestgram/issues/183)).
- A refresh that repeats results of the other model source asks which to use, today's models or the original ones, with both amounts ([#182](https://github.com/behindthestack-cc/digestgram/issues/182)).
- The Docker image includes Claude Code, which takes a token of `claude setup-token` from `CLAUDE_CODE_OAUTH_TOKEN` ([#289](https://github.com/behindthestack-cc/digestgram/issues/289)).

### Changed

- The measurement script `scripts/cheap-judge.ts` refuses an OpenRouter model that is listed without a usable price, because `--max-usd` couldn't limit it ([#183](https://github.com/behindthestack-cc/digestgram/issues/183)).

### Fixed

- A scope check whose second model stopped halfway, because the key was refused, the credit was gone, there were too many requests or there was no connection, can be made again with "Check again". It reads only the rest, within what is left of the check's limit. Until now the rest stayed unread ([#169](https://github.com/behindthestack-cc/digestgram/issues/169)).
- A digest that was stopped by a refused key or missing credit, or cut off by a restart of the app, can be continued under "Continue this digest" on the page of its run. Only what wasn't read is asked, and then the digest is written. Until now you could only write it anew and pay for every post again; the page now says so beside that button. Digests that a refused key or missing credit stopped before this version can't be continued ([#181](https://github.com/behindthestack-cc/digestgram/issues/181)).
- "Go on" in a refresh, after the written answer to a question failed, asks the model and uses the settings that the refresh was planned with. Until now it took those of that moment, from `config.yaml` and Settings ([#182](https://github.com/behindthestack-cc/digestgram/issues/182)).
- The written answer to a question is no longer refused as unreadable when the model ends a section with an empty statement, one without text and without findings ([#303](https://github.com/behindthestack-cc/digestgram/issues/303)).

## [0.11.0] - 2026-12-28

Specs: [#253](https://github.com/behindthestack-cc/digestgram/issues/253), the app says what is true; [#254](https://github.com/behindthestack-cc/digestgram/issues/254), find and read Telegram channels reliably.

**What an existing install sees:**

- **The app joins no channel any more unless you switch that on;** see "Breaking".
- **Look at your `config.yaml` once if a setting in it has nothing after the colon.** It now means its default; see "Changed".
- **Walks take longer.** Reading posts now keeps to `telegram.maxRequestsPerSecond`, as every other request does. With the default settings that is about one minute more for 80 channels, and up to about five minutes in all with 400 posts per channel. These are calculated, not measured.
- **Walks may read more channels**, so Jev may be asked about more posts, which costs more. The join limit counts only joins now, so a walk no longer ends early at 40 expanded channels, and channels with a collectible name are found. `crawl.maxChannelsTotal` still ends every walk. Refreshing an older collection can reach further than the walk it repeats, and "Changes" then shows those channels as new.
- "Suggest from the brief" takes up to about 14 seconds longer, because it looks when the channels last posted.
- **`npm start` and the Docker image start the server another way.** Your commands stay the same; an image has to be built again, as with every version.
- There are no new settings. The database stays at version 6 and nothing is converted.

### Breaking

- **Joining channels is off by default** ([#4](https://github.com/behindthestack-cc/digestgram/issues/4)). Telegram sometimes wants your account to be a member before it names a channel's similar channels, and until now the app joined such a channel by itself. Now it is still read, but not expanded, and the run's log says why. This concerns you if your `config/config.yaml` has no `telegram.joinPublicChannels`, or if you use the file that comes with the app. Where your own file says `true`, nothing changes.
  1. To go on joining, set `telegram.joinPublicChannels: true` in `config/config.yaml` and start the app again.
  2. If your file has another word there, check it. `off` and `no` now mean off; until now they switched joining **on**, as any text did. true, yes, on and 1 switch it on; false, no, off and 0 switch it off, and an empty value means the default, off. With anything else the app doesn't start and names these words.

  Everyone else has nothing to do for this.

### Added

- The interview's lookup and "Suggest from the brief" show when each channel last posted. Silent channels are marked and not preselected, and the page says how many there are; you can still choose them. A channel is silent without a post in the last 7 days, or in the project's lookback if that is longer; the lookup goes by `crawl.lookbackHours` ([#59](https://github.com/behindthestack-cc/digestgram/issues/59)).
- The run's log names each channel that the app joined, asked to join or may have joined.

### Changed

- **An empty setting in `config.yaml` means its default**, also `""`, a variable that isn't set and a written `null`. Until now it could turn off Jev or give port 0, without a word. If you left one of the five reasoning efforts empty, nothing was sent for it; now its default is sent. Only there does a written `null` go on sending nothing ([#133](https://github.com/behindthestack-cc/digestgram/issues/133)).
- Lists of collections name the seed channels in which similar collections differ, and the form of a refresh says when it starts from other seed channels than the project has today ([#172](https://github.com/behindthestack-cc/digestgram/issues/172)).
- "New selection" can apply the values it shows where the old ones aren't known, with "Apply these values" ([#158](https://github.com/behindthestack-cc/digestgram/issues/158)).
- `telegram.maxJoinsPerRun` counts joins. Until now it counted every expanded channel, also where nothing was joined. With the limit reached, a walk goes on, and only a channel that needs a join isn't expanded ([#4](https://github.com/behindthestack-cc/digestgram/issues/4)).
- The interview's lookup goes on past silent channels, up to six in all, and its questions rest on the channels that still post ([#59](https://github.com/behindthestack-cc/digestgram/issues/59)).
- The page of a run shows "off" as its join cap while joining is off.
- The server's output has one line for each pause Telegram asks for, also for one that the app doesn't wait out.

### Fixed

- Reading posts keeps to the speed limit that protects your account; a walk and a fetch of comments at the same time share it ([#141](https://github.com/behindthestack-cc/digestgram/issues/141)).
- A pause that Telegram asks for is waited out up to `telegram.floodWaitMaxSeconds`. One of 31 to 60 seconds was taken for a lost connection, and the channel's posts were missing ([#139](https://github.com/behindthestack-cc/digestgram/issues/139)).
- During such a pause the app no longer shows you as logged out, and one while connecting no longer blocks the login until a restart. The steps of the login wait up to 20 seconds and otherwise say how long Telegram asked for ([#139](https://github.com/behindthestack-cc/digestgram/issues/139)).
- Channels with four letters in their name can be found, as seeds and for their comments, and so can channels with a collectible name. For a name that nobody holds the app says "No public channel named @x." ([#140](https://github.com/behindthestack-cc/digestgram/issues/140)).
- **Stopping the app ends within seconds**, also with pages open and a job under way. The job is broken off at once and marked as failed at the next start. The stop leaves one complete database file: a copy of `digestgram.sqlite` alone then holds everything ([#81](https://github.com/behindthestack-cc/digestgram/issues/81)).
- A page whose request fails asks again by itself and says so, instead of showing the error for good. It stops when the server says that there is nothing to find. A scope check above a result and "What is new" that can't be loaded say so too, instead of showing nothing ([#218](https://github.com/behindthestack-cc/digestgram/issues/218)).
- "What is new" no longer goes on saying "Writing" when its answer takes long to load ([#219](https://github.com/behindthestack-cc/digestgram/issues/219)).
- The page of a run shows only that run after you go there from another one ([#217](https://github.com/behindthestack-cc/digestgram/issues/217)).
- The log of a walk counts both numbers of "Jev kept N of M posts so far" over the whole walk ([#94](https://github.com/behindthestack-cc/digestgram/issues/94)).
- Channels that a walk ended before judging say "not counted" instead of "0 jev" ([#103](https://github.com/behindthestack-cc/digestgram/issues/103)).
- A cancel that comes too late is refused and the page says so, instead of being accepted and ignored ([#13](https://github.com/behindthestack-cc/digestgram/issues/13)).
- An unfinished question whose stored parts no longer fit its posts opens again, with its findings, and says that the number of posts read of each origin isn't known. Its answer can't be written, and "What is new" can't compare it; both say why ([#210](https://github.com/behindthestack-cc/digestgram/issues/210)).
- A number that a project's page refuses goes back to the stored value, and the page says which values are allowed ([#30](https://github.com/behindthestack-cc/digestgram/issues/30)).
- "Suggest from the brief" says when the brief has no keywords, instead of "Telegram search found nothing" ([#102](https://github.com/behindthestack-cc/digestgram/issues/102)).
- The start names the config file it read, also with `CONFIG_PATH` ([#95](https://github.com/behindthestack-cc/digestgram/issues/95)).
- The API answers a `limit` that isn't a whole number from 1 with an error that says so, and the events of an unknown run with a 404 ([#80](https://github.com/behindthestack-cc/digestgram/issues/80)).

## [0.10.0] - 2026-12-27

Specs: [#186](https://github.com/behindthestack-cc/digestgram/issues/186), the current schema is written down and the old conversions are deleted; [#202](https://github.com/behindthestack-cc/digestgram/issues/202), other pages keep answering while a digest starts and a question is priced; [#216](https://github.com/behindthestack-cc/digestgram/issues/216), pages show no late answers. Three more change only how the code is built: [#192](https://github.com/behindthestack-cc/digestgram/issues/192), [#211](https://github.com/behindthestack-cc/digestgram/issues/211) and [#225](https://github.com/behindthestack-cc/digestgram/issues/225).

**What an existing install sees:**

- **From 0.9.0 you have nothing to do.** The database stays at version 6, nothing is converted, there are no new settings, and you can go back to 0.9.0 at any time.
- **From a version before 0.9.0** you go through 0.9.0 once; see "Breaking".
- **Digests, questions and prices are the same as in 0.9.0.** What costs money hasn't changed.

### Breaking

- **Databases from before 0.9.0 are no longer converted.** This concerns you if your last version was older than 0.9.0, or if you put back a backup from then. Such a database is refused and left unchanged. Go through 0.9.0 once, which saves a backup and converts it:
  1. Stop Digestgram. With git: put a changed `config/config.yaml` aside, then `git fetch --tags`, `git checkout v0.9.0`, `npm ci`, `npm run build`, put your config back, `npm start`. Wait for `Converted the database to version 6.` and stop it.
  2. Get the new version: put the config aside again, `git checkout main`, `git pull`, `npm ci`, `npm run build`, put it back, `npm start`.

  With Docker: check out v0.9.0, build the image, start it once, look for the same line in `docker logs`, stop it, and do the same with the new version. The README has the commands, also without git, under "Coming from a version before 0.9.0". Everyone else has nothing to do.

### Changed

- A database of another program is refused instead of getting Digestgram's tables.

### Fixed

- On a slow connection, a page that follows a run, a refresh, a scope check or a comment set no longer goes back to an older state, and no longer shows the run or scope check you came from.
- Other pages keep answering on a large collection while a digest, a question or a trial starts, and while the price of a question is worked out, also with comments and in a refresh.
- The price of a question whose selection or comment set was deleted meanwhile is no longer shown; the form says that it is gone.
- A digest is written even if one stored verdict of its selection can’t be read.
- Cancelling a run while the prompt after it is being prepared stops that question too.
- A refresh no longer starts a question whose comments were deleted while its price was worked out.
- A question in a refresh no longer lacks what some posts say when the earlier answer it takes findings from is deleted while its price is worked out: those posts are read again.

## [0.9.0] - 2026-12-25

Spec: [#70](https://github.com/behindthestack-cc/digestgram/issues/70), combine collections and selections, refresh them, and see what changed.

**What an existing install sees:**

- **The first start converts your database** to version 6, once, and saves a backup next to it first. You don't run a command. From 0.7.x or 0.8.x no old row changes. Older versions can't open the database afterwards. "Going back to the version before" in the README has the steps, also the ones back to 0.8.0, which delete nothing.
- **What costs money:** nothing new by itself. Merging collections, combining selections and seeing what changed ask no model. A refresh and the written answer to what changed show their price first and start when you say so. The scope check still starts by itself beside a question, now also beside one on a combined selection and one that a refresh repeats; the refresh's price has it.
- **Refreshing a collection made with 0.3.x or older:** those versions didn't record every setting. Before the start, the page names each one that is missing and what is used instead, from the project, the config file or the app as they are now. Jev may be asked about all of its posts again, because the app can't tell that the old answers were to the same question.
- **No new settings**, and nothing has to be edited. Your `config.yaml`, `.env`, Telegram session and stored digests work as they are.

### Added

- **What is new in the findings**: a repeated analysis marks each finding as known (and whether its post was edited since, with both versions), new (with why), gone (with why), read differently by the model or not comparable, with a table of the gone ones, the numbers and the export; a written answer to what changed can be asked for, with its price before, from the stored findings and without reading a post again ([#164](https://github.com/behindthestack-cc/digestgram/issues/164)).
- **What changed**: two collections of a line can be compared: new and edited posts with the words that differ marked, posts Telegram no longer returns, channels that are new or gone, and what two selections newly kept; a post that only fell under a limit, outside the time or in an unread channel is listed as not comparable, never as a change ([#163](https://github.com/behindthestack-cc/digestgram/issues/163)).
- The **origin** of each post in merged collections and combined selections: lists, findings and exports show it and filter by it, a question tells the models where each post came from (or not, if you say so) and counts each side by code under every statement, and both say what the removal of repeated texts took from each side. The scope check of a question now works for combined selections ([#162](https://github.com/behindthestack-cc/digestgram/issues/162)).
- **Combined selections**: two selections, also of different collections, can be made into a new one that holds what either kept, what both kept, what one kept and the other didn't, or a group of the compare page; the sizes are seen before, each post keeps what both said of it, and it says what it was combined from after they are deleted ([#160](https://github.com/behindthestack-cc/digestgram/issues/160)).
- **Merged collections**: two or more collections of a project can be put together into a new one, after seeing what they share; each post is in it once and keeps which parts had it, the originals stay as they are, and Jev's stored answers are used again ([#159](https://github.com/behindthestack-cc/digestgram/issues/159)).
- **Refresh a collection**: one button repeats it with today’s posts, or with the same channels, and then its selections, questions and digests, with its own recorded settings; every step shows its time and price before the start, Jev’s stored answers are used again, and the findings of unchanged posts are taken over instead of read again ([#161](https://github.com/behindthestack-cc/digestgram/issues/161)).
- **Change seed channels** on a project’s page, so that one project can collect two sides of a subject and merge them; earlier collections keep theirs and say which they began with ([#165](https://github.com/behindthestack-cc/digestgram/issues/165)).
- **Warnings** where a comparison would mislead: the parts or sides cover clearly different times or differ more than tenfold in size, a combination is nearly its original, or a collection that is compared or refreshed is incomplete. The dialog of a deletion also says what stays: merged collections, refreshes, combined selections, questions that took findings over and written answers to what changed ([#165](https://github.com/behindthestack-cc/digestgram/issues/165)).

## [0.8.0] - 2026-12-25

Spec: [#68](https://github.com/behindthestack-cc/digestgram/issues/68), the scope check: does the question fit the selection?

**What an existing install sees:**

- **The scope check is on and starts by itself beside every question.** It makes model requests nobody asked for by hand, at most 0.03 USD for each check. Switch it off under **Settings**, or with `scopeCheck.automatic: false` in `config.yaml`, or for one project or one question.
- **A digest has a new button**, also a digest written before: it checks whether the filter left out posts that matter, at most 0.03 USD. Nothing is checked until you press it.
- **The first start converts your database** to version 5, once, and saves a backup next to it first. You don't run a command and no old row changes. Older versions can't open the database afterwards. "Going back to the version before" in the README has the steps, also the ones back to 0.7.0, which delete nothing.
- **New settings**, none of which you have to set: `scopeCheck` with `automatic` (true), `automaticDigest` (false), `secondReader` (true), `readerModel`, `readerEffort` (low) and `postsPerRequest` (10).
- **Nothing has to be edited.** Your `config.yaml`, `.env`, Telegram session and stored digests work as they are.

### Added

- The **scope check**: it says how many posts that matter a selection has and how many it left out, with ranges, and which results are still possible: the question fits, the selection may miss some, it was made for something else, or the collection has too little. Often two or more stay open, and with a rare subject it can't tell without you: on one real question with four selections, one clear result came in 8 of 100 checks of the largest and in none of the smaller ones. It offers a larger sample where one could settle it. See "The scope check" in the README, which also says what a result can't tell you ([#145](https://github.com/behindthestack-cc/digestgram/issues/145)).
- It **searches** the left-out posts for words that a model suggests or you write, so that a rare subject isn't missed ([#146](https://github.com/behindthestack-cc/digestgram/issues/146)).
- A **second model** reads the posts that Jev is unsure about, within the same limit of cost ([#147](https://github.com/behindthestack-cc/digestgram/issues/147)).
- Next to a bad result stands **one way out** that opens the right form, filled in: lower thresholds, a wider or narrower selection, or a new collection ([#149](https://github.com/behindthestack-cc/digestgram/issues/149)).
- The check of a digest's selection, against its own criteria, started by a button on the digest's page. Its result stands above the digest and the answer, and in the method note of an export ([#148](https://github.com/behindthestack-cc/digestgram/issues/148)).
- On the result of a check you can say of each left-out post that the second model calls matching whether it matters. The result is worked out again at once, without asking a model, and the method note says how many posts were judged by hand ([#167](https://github.com/behindthestack-cc/digestgram/issues/167)).
- A project can set the borders of the results, the sizes of the samples, its limit of cost, the second model and words that are always searched ([#148](https://github.com/behindthestack-cc/digestgram/issues/148)).
- A day in a finding that doesn't fit its post, or for a finding from a comment the comment, is marked, also in analyses made before, with a filter and a CSV column ([#150](https://github.com/behindthestack-cc/digestgram/issues/150)).

### Changed

- A marked day doesn't reach a written answer: the answer is given the words of the post instead ([#150](https://github.com/behindthestack-cc/digestgram/issues/150)).
- The method note of every export says what the scope check found, or why none was made ([#148](https://github.com/behindthestack-cc/digestgram/issues/148)). Where the check found a problem, the exported answer says so in one line under its title too ([#167](https://github.com/behindthestack-cc/digestgram/issues/167)).

### Fixed

- A long word or link typed into a text field no longer makes the page scroll sideways on a narrow screen ([#146](https://github.com/behindthestack-cc/digestgram/issues/146)).

## [0.7.0] - 2026-12-25

Spec: [#69](https://github.com/behindthestack-cc/digestgram/issues/69), the comments under the posts.

**What an existing install sees:**

- **The first start converts your database** to version 4, once, and saves a backup next to it first. You don't run a command and no old row changes. Older versions can't open the database afterwards. "Going back to the version before" in the README has the steps, also the ones back to 0.6.0, which delete nothing.
- **New settings**, none of which you have to set: `comments.perPost` (100), `comments.total` (5,000) and `comments.hostileFrom` (0.5).
- **Nothing has to be edited.** Your `config.yaml`, `.env`, Telegram session and stored digests work as they are.
- **What costs money:** nothing until you fetch comments or ask about them. Jev judges the comments of a fetch and the questions you add to a set; asking a question that reads comments costs the readers and the answer as any question does, and more the more comments there are. The cost is shown first. A fetch without an OpenRouter key is free.

### Added

- **Fetch the comments** under the kept posts of a selection, spread over each thread, the newest or those with the most reactions, with limits per post and in all. A commenter is a number within one collection; no name is stored. See "Comments" in the README, which also says what that does and doesn't protect.
- Jev says of each comment whether it is for or against its post and whether it is hostile. Each post shows the shares, with the comments behind each number.
- **Your own questions** about every comment, yes/no or a choice from a list, when you fetch or later.
- Filters and an order over the posts of a comment set, examples beside the numbers, and all posts and each channel put together.
- A question can **read the comments** of a selection, also only the posts that have them; a supplied prompt, "Reaction in the comments". Its answer counts comments, and the side of a comment towards its post comes from Jev.
- **Export** of a comment set as one ZIP: the posts with their counts and shares, the comments with their texts, and a method note.

### Fixed

- When a column of a question held short sentences, such as arguments, an answer could show different ones as the same single word, as if they were spellings of one name. Now only columns that hold names are put together like that.

## [0.6.0] - 2026-12-24

Spec: [#67](https://github.com/behindthestack-cc/digestgram/issues/67), ask any question of the posts.

**What an existing install sees:**

- **The first start converts your database** to version 3, once, and saves a backup next to it first. You don't run a command. Older versions can't open the database afterwards. "Going back to the version before" in the README has the steps, which delete nothing.
- **Settings that do nothing now.** `llm.filterStage`, `llm.autoSkipFilterMaxChars`, `llm.filterBatchPosts`, `digest.maxItemsForWriter` and `digest.writerPostChars` are accepted and named once at the start. Every post a digest is made from is read, so there is nothing for them to limit.
- **New settings**, none of which you have to set: `llm.readerModel`, `llm.reconcilerModel`, `llm.readerReasoningEffort` and `llm.reconcilerReasoningEffort` (both `low`), `analysis.partChars` (12,000). `llm.filterModel` is now the model of the readers where `llm.readerModel` is empty, and still of the proofreading pass.
- **"Run now" goes on as before** for existing projects (walk, select, write the digest). A new project starts with "then run: Nothing".
- **New selections have lower thresholds**, relevance 0.30 and signal 0.15 for `typesafe/jev-1.16`, so they keep more posts. Walk thresholds you changed still count, and the selections you have keep their values.
- **Quotes of digests are checked** by code from this version on. Digests written before aren't.
- **A long digest needs no change to your file.** `llm.writerMaxTokens` in an existing `config.yaml` still decides the room of short and medium digests; a long one gets 48,000 tokens or that number where it is more, never more than the model can write. Its cost is shown before the start.
- **Nothing has to be edited.** Your `config.yaml`, `.env`, Telegram session and stored digests work as they are.

### Added

- A digest comes in **three lengths**, short (about 300 words), medium (about 900, the default) and long (about 2,500), and each project can change the writer's **instructions**. A long one costs and takes more.
- **Ask a question of a selection:** columns you describe or that are suggested from your question, a table of findings tied to their posts, and a written answer above it. The cost is shown first.
- Findings that say the same are grouped and the spellings of a name put together, and every group is checked before it is counted. Where a grouping or a check gets no usable reply, the answer says so.
- A **trial** on 20 random posts, to judge a question before paying for all of them.
- Each finding's quote is checked against its post: verified, wording corrected or unverified. You can **exclude** a finding, take that back, and have the answer written again.
- Every post the selection kept is read, in parts. Parts that failed are listed with the reason and can be read again.
- **Saved prompts** that work in any project, and supplied ones (who holds which position, a timeline of events). "Run now" can run one after the walk.
- A **follow-up question** on every result, about all posts or only the cited ones, and a new selection from findings you mark.
- Two results of one selection can be read side by side.
- **Export** of a digest or a question as a ZIP with a method note; a question has all its findings as CSV.
- Warnings when many findings are unverified, when a trial's result can't tell the posts apart, and when a result was made from a selection or collection that is incomplete.

### Changed

- **A digest reads every post** of its selection, in parts, and the writer gets the most important ones in full and more as gists. Before, posts over a limit were never seen.
- A digest shows only words its post holds; a translation says it is one and has the original a click away, and it opens in print.
- A Persian, Arabic or Hebrew digest is laid out from the right.
- The proofreading of a digest thinks no harder than `low`, whatever effort the project or Settings ask for.
- The readers of posts run twice `llm.maxConcurrency` at once (8 by default), and wait out an endpoint that refuses requests for being too many.
- A field's “i” no longer takes its name away from the field for a screen reader, and clicking the name goes to the field.
- New digests say "1 channel" and "1 post", not "1 channels".

### Fixed

- A failed model request is reported in the app's own words, and is never paid for again in silence.
- The dialog that deletes a long-named question shows what will be deleted.

## [0.5.0] - 2026-12-24

Spec: [#66](https://github.com/behindthestack-cc/digestgram/issues/66), another selection from a collection without walking again.

**What an existing install sees:**

- **The first start converts your database** to version 2, and saves a backup next to it first. You don't run a command. Older versions can't open the database afterwards. The way back is the backup; "Going back to the version before" in the README has the steps, which delete nothing.
- **A new default model**, `typesafe/jev-1.16`. It misses fewer relevant posts than `jev-1.14` and costs half as much. A `config.yaml` that names a model keeps it, and the one shipped with 0.4.0 names `jev-1.14`: if you keep your own copy, change `model` under `jev` to get the new one.
- **The window of a digest ends when the walk finished reading**, not when the writing starts, also for "Run now".
- **Nothing has to be edited.** Your `config.yaml`, `.env`, Telegram session and stored digests work as they are. If you changed `config.yaml`, `git pull` stops at it; "Getting the new version" in the README has the lines that keep yours.

### Added

- A page for each collection with its channels, every post the walk read and its selections, and a page for each selection with its posts, why each was dropped, and the digests made from it. The project page lists them. Old addresses still work.
- Search in the posts of a collection, for part of a word, whatever the spelling: upper and lower case, accents, the Arabic and Persian forms of the same letter and ё/е count as the same. Filters by channel, date and reason, and all posts can be paged through.
- **New selection** from a collection without walking again, started from a copy of an existing one: thresholds (free, with a live preview of what is kept), topic, coverage, filter rules and model, and the prefilter's rules. Jev's stored answers are reused, and the cost is shown before anything is asked. **Ask again** asks only the posts without an answer.
- **Compare** two selections of one collection: the posts in both, only in the first and only in the second, with both verdicts and what differs between the criteria.
- **Write digest** from any selection. The digest says which selection and criteria it was made from.
- A **walk topic** of its own, broader than what a selection keeps. The interview offers one when your subject is much narrower than the channels.
- Names for collections and selections, and deleting them, with a list of what goes with them. Deleting a project shows the same list.
- Warnings when a selection keeps almost nothing or almost everything, when many posts have no answer and when a collection is incomplete, each with a button that prepares the next step.
- Thresholds of their own for selections: `selection.relevanceThreshold` and `selection.minSignal` in the config. Unset, they take the `jev` values, so nothing changes for a digest.
- The number of comments and reactions of each new post, and the report [how well Jev judges posts in Persian and Russian](docs/research/jev-languages.md), with the script that measured it.

### Changed

- The project page puts its collections first once it has one.
- Dates and amounts are written one way, "Dec 7, 2026" and "$0.08" ("under $0.01" for less than a cent).

### Fixed

- A digest whose answer reaches the output limit is asked for again with twice the room, up to 32,000 tokens, instead of failing after a repair round with the same limit. If that is not enough, the message says which setting to raise and what the calls cost ([#99](https://github.com/behindthestack-cc/digestgram/issues/99)).
- The log on a failed run's page shows its error once instead of twice.
- The Run page no longer scrolls sideways on a phone, and its list of posts leads to all of them ([#96](https://github.com/behindthestack-cc/digestgram/issues/96)).

## [0.4.0] - 2026-12-24

Spec: [#65](https://github.com/behindthestack-cc/digestgram/issues/65), collections, selections and analyses.

**The first start converts your database.** It saves a backup next to it first, and you don't need to do anything. Older versions can't open the database afterwards. The way back is the backup; "Going back to 0.3.1" in the README has the steps, which delete nothing. No manual step is needed, so this isn't a breaking change.

### Added

- What a run produces is stored as three separate things that are never overwritten: the collection (the channels and posts a walk read), the selection (one filtering of them) and the digest made from it. The collection and the selection each keep a snapshot of what shaped them: topic, seeds, window, settings, thresholds and model. Later versions will let you reuse them. Pages and digests look as before.
- The database records its version. An app that is older than the database refuses to open it and says why ([#31](https://github.com/behindthestack-cc/digestgram/issues/31)). 0.3.x stops with a message on a converted database.
- The command line scripts open the database read-only, and say in one line if it has to be converted first.

### Changed

- At the first start, stored runs are converted. It's all or nothing: it compares what went in with what came out, and if anything fails your database stays as it was. It needs about four times the size of the database plus 16 MB of free disk space, and no other program may have the database open.
- A run that was cut off because the server stopped is shown as failed at the next start, instead of running forever. This happens only when no other program has the database open.

## [0.3.1] - 2026-12-24

Three bug fixes. No manual step is needed; digests already stored stay as they are.

### Fixed

- A post cut in the middle of an emoji no longer makes OpenRouter refuse its whole Jev batch, which dropped up to 30 posts from the run ([#58](https://github.com/behindthestack-cc/digestgram/issues/58)).
- Digests of runs with more than 6,000 posts no longer lose notable entries, quote links and sources that point to older posts. The writer selection now takes every surviving post into account, where it stopped at 5,000, and the replay behind the diagnostic scripts reads all of a run's posts, so it rebuilds the selection the run used ([#62](https://github.com/behindthestack-cc/digestgram/issues/62)).
- Costs now include model attempts that failed: empty answers that were retried, calls that never gave a usable answer, and a writer whose run failed. Runs, digests and the new-project wizard showed too little whenever that happened ([#63](https://github.com/behindthestack-cc/digestgram/issues/63)).

## [0.3.0] - 2026-12-07

Spec: [#38](https://github.com/behindthestack-cc/digestgram/issues/38), digest quality.

### Added

- The new-project wizard runs a multi-round interview: a lookup first (web search through OpenRouter with Exa, then the three largest Telegram channels the keywords find, with its cost), then rounds of up to five questions, each with a recommended answer, an own answer and "Doesn't matter", a round note and "Good enough" from round 1, at most four rounds, ending in an editable summary with a one-time "Not quite" correction. The questions are asked in the description's language.
- The brief is now fields written in the digest language: topic statement, coverage (ranked; five or fewer recommended), three to five sections, filter rules ("Drop posts that ...") and a source note. A brief check warns about fields not in the digest language, too many topics, a section count outside three to five, filter rules that do not start with "Drop posts that ...", vague words, writing instructions and time spans, and never blocks saving.
- A sample paragraph, written from a few posts of the chosen seeds before the project is saved, with Regenerate and its cost.
- A cheap proofreading pass after the writer, guarded so it cannot change numbers, links or post ids, with config keys `llm.proofread` and `llm.proofreadModel`.
- The config key `llm.plannerWebSearch` switches the lookup's web search off.
- `POST /api/planner/lookup`, `/api/planner/round` and `/api/planner/sample`; `POST /api/planner/seeds` takes optional coverage and lookup channels.
- "Run now" has a window select that overrides the project's lookback for one run.
- The digest language select, in the new-project wizard and on the Project page, offers "auto" plus Spanish, German, French, Italian, Portuguese, Polish, Dutch, Turkish, Ukrainian, Russian and English. Existing values stay valid.
- A writer A/B script, `scripts/writer-ab.ts`, replays one stored run's writer selection through the frozen old writer prompt and the new one with two writer models, proofreads each digest and writes a Markdown report: attributions per paragraph, average and p90 words per sentence, sentences with more than two numbers, spelling errors before and after the proofreading pass (hunspell dictionaries for es, en and ru, dev dependencies) and the total cost. It opens the database read-only.

### Changed

- The writer follows explicit rules: facts stated directly with a source named only for an allegation, a contested claim or an exclusive, one fact per sentence, a native journalist's register, the 5-7 most important stories. It no longer sees the description, the interview answers or the filter rules, only the topic statement, coverage, sections and source note.
- New projects start with a 7-day lookback (`crawl.lookbackHours` is 168); existing projects keep theirs.
- Reasoning effort `llm.plannerReasoningEffort` now applies to the lookup, the interview rounds and the summary.
- The writer is told the digest language as a sentence written in that language, and "auto" detects the language of the first 20 posts of the writer selection.
- The new-project wizard's lookback select takes its options from the same list as Run now and the Project page.
- The old one-shot interview is removed: `POST /api/planner/questionnaire` and `POST /api/planner/brief`, with their client calls. This is not breaking: old projects, settings and a `config.yaml` without the new keys load and run with no manual step.

### Fixed

- The Project page's lookback select shows a stored lookback outside its list instead of showing 24 hours.
- Auto language detection: the writer is no longer given English or Russian for a Spanish, German, French, Italian, Portuguese, Polish, Dutch, Turkish or Ukrainian bubble; it recognises all eleven languages.
- A stored digest language outside the language table is passed on to the writer as is ("Write every string in <value>."), as before; the language select shows it as an option of its own.

## [0.2.0] - 2026-12-05

Spec: [#32](https://github.com/behindthestack-cc/digestgram/issues/32), semantic versioning.

### Added

- The app version is printed in the startup line (`Digestgram 0.2.0 running on http://...`) and shown in the footer of the navigation sidebar on every page.
- `GET /api/version` answers `{ version }`. The version is read from `package.json` relative to the module, so it is also right inside the Docker image.
- Every new run and every new digest is stamped with the app version that produced it (`appVersion` in the stored run stats and digest meta, no schema change). The digest sidebar shows it as a "Version" row; digests and runs stored before this release carry no stamp and show no row.
- The release procedure for agents, in `docs/agents/releasing.md`.

### Changed

- The Telegram client reports the app's real version as its `appVersion` instead of a hardcoded `0.1.0`.

## [0.1.0] - 2026-12-05

Initial prototype.

[Unreleased]: https://github.com/behindthestack-cc/digestgram/compare/v0.12.0...HEAD
[0.12.0]: https://github.com/behindthestack-cc/digestgram/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/behindthestack-cc/digestgram/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/behindthestack-cc/digestgram/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/behindthestack-cc/digestgram/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/behindthestack-cc/digestgram/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/behindthestack-cc/digestgram/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/behindthestack-cc/digestgram/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/behindthestack-cc/digestgram/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/behindthestack-cc/digestgram/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/behindthestack-cc/digestgram/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/behindthestack-cc/digestgram/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/behindthestack-cc/digestgram/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/behindthestack-cc/digestgram/releases/tag/v0.1.0
