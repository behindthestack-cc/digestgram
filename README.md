# Digestgram

Digestgram reads what Telegram channels post about a subject and helps you find out what they say, with
every claim tied to the post it comes from. It runs on your own computer, reads with your own Telegram
account and asks models that you pay for through OpenRouter. All but its classifier can instead be asked
through [your own Claude subscription](#using-a-claude-subscription). It also writes digests: a readable
summary with its sources.

## A piece of research, from start to finish

Suppose you report on a port town where a new ferry line is planned. The channels and posts are invented.

1. **Collect.** You name a channel or two, such as *Harbour Desk*, and say what interests you. Digestgram goes on to the channels that Telegram calls similar and keeps their posts of the time you ask for, up to a number per channel. This is a **collection**, and it never changes.
2. **Select.** A model judges which posts are about the ferry; you say what counts and how strict to be. The result is a **selection**. You see what was left out, and can make another beside it without collecting again.
3. **Ask.** “What do people expect the ferry to change?” Models read every selected post and give a table, each row with a quote from its post, and a short written answer above it.
4. **Check.** Code looks for each quote in its post and marks what isn't there. Read the post before you rely on a row: a translation, a date or a “not” can be wrong.
5. **Combine.** You collected the port town and, later, the town across the water. **Change seed channels** on the project’s page, collect again and put the two together: every post says which of the two it came from. What share of each says the ferry comes too late?
6. **Repeat.** A month later, **Refresh** collects anew and repeats your selections and questions. The app shows which posts are new or changed, and which findings are.

## Why?

We wanted to test MiniMax's models on real work. So we built Digestgram, something we'd been meaning to try for a while. minimax/minimax-m4 runs the interview, writes the brief and writes the digest, while minimax/minimax-m3.1-flash does the cheap reading.

Everything else is there to give those two models a realistic workload: the Telegram walk, the deterministic prefilter, the Jev classifier and the expansion gate. That means hundreds of raw posts, with the expensive calls saved for what survives the filters. 

Heads up: this was vibe-coded in one sitting, and MiniMax M4 wrote the code too. So the model was tested twice, as the coding agent that built the app and as the model running inside it. There was no spec, no design review and no collaboration, just under an hour of coding and about $5 in API tokens for everything, test runs included. The figures under Reasoning models and Cost are real measurements from that session. It works, but treat it as a prototype.

Update: after that session, the code was refactored with Claude (Claude Code).

## Screenshots

All of them show invented channels and posts.

![Projects](docs/screenshots/projects.jpg)

*Projects — a project is one investigation: a description, seed channels and a walk depth. A run reads the channels; what it read, the digests and the answers stay.*

![The planner's interview](docs/screenshots/wizard.jpg)

*New project — `minimax/minimax-m4` looks the bubble up and interviews you in rounds before any channel is read; the answers become the brief the stages are held to (see The interview).*

![Project page](docs/screenshots/project.jpg)

*Project — its questions, its collections with the selections and digests of each, then the brief (topic statement, coverage, sections, filter rules, source note), the seed channels, and the settings for the next run, including a per-project model effort.*

![A selection](docs/screenshots/selection.jpg)

*Selection — what one run or one round of filtering kept and dropped, post by post with the reason. From here you make a new selection, write a digest of the length you choose or ask a question.*

![A new selection](docs/screenshots/new-selection.jpg)

*New selection — move the thresholds and see how many posts stay and which sit near the line, before anything is stored. It asks no model.*

![Two selections compared](docs/screenshots/compare.jpg)

*Compare — two selections of one collection side by side: what both keep, and what only one does.*

![Asking a question](docs/screenshots/question.jpg)

*Ask a question — your own or a ready one, with columns you name yourself or have suggested. Every kept post is read in full (see Asking questions).*

![An answer](docs/screenshots/answer.jpg)

*Answer — the written answer with numbers that lead to the findings, the findings that say the same, and the counts made from the verified ones.*

![A stored digest](docs/screenshots/digest.jpg)

*Digest — the stored HTML document: summary, themes, sections with their sources. Its page names the selection it was made from, and shows the funnel, the models and what it cost.*

![Digest library](docs/screenshots/library.jpg)

*Digests — every digest is a database row with its sources, funnel and cost, readable any time later.*

![Settings](docs/screenshots/settings.jpg)

*Settings — reasoning effort for the pipeline, the planner, the readers and the reconciler, overridable at runtime without touching `config/config.yaml`.*

## Collections, selections and digests

A walk is the slow and careful part: it reads channels on your own Telegram account. What it reads is
kept, so you can filter it again as often as you like without walking again.

```
run ──▶ collection                every channel and every post the walk read, frozen
          ├── selection 1 ──▶ digest      the posts that met one set of criteria
          └── selection 2 ──▶ digest      other criteria or thresholds, from the same posts
                                          Compare shows what differs between 1 and 2
```

- A **collection** is the posts that one walk read, kept or not, or that a merge or a refresh put together (see below).
- A **selection** is one filtering of a collection: the posts that met its topic, coverage, filter rules and thresholds.
- A **digest** is written from one selection.

Two things decide what a selection keeps. The **prefilter** is a set of fixed rules (length, adverts, repeated posts) and costs
nothing. **Jev** is the model that judges each remaining post, for a small price (see The four stages).

Nothing that is finished changes. Other values make a new selection next to the old one, and a new
digest is written beside the earlier ones. "Run now" walks and selects, and then runs what you chose beside it: nothing, the digest or a prompt.

### Filtering again

The project page lists your collections, with the selections and digests of each. A collection has its
own page with its channels, all its posts, and a search that matches part of a word (it ignores upper
and lower case, accents and the Persian and Arabic forms of the same letter).

1. Open a selection and choose **New selection**. The form starts as a copy of it.
2. Change what you want: the thresholds, the topic, coverage and filter rules, the model, or the prefilter's rules.
3. The preview shows how many posts and channels would be kept, with posts just above and just below the line, and, where Jev has to be asked, the cost first.
4. Choose **Make this selection** (**Ask Jev and make this selection** where Jev has to be asked). Then **Compare** it with the old one on the collection's page, or **Write digest** from it.

Some posts have no answer from Jev, because a request failed or Jev refused. They are not dropped.
**Ask again** makes a new selection in which only they are asked.

A project can also have a **walk topic** of its own: a broad topic that decides where the walk goes,
while the brief decides which posts are kept (see The interview).

### Comments

The comments under a post show how people react to it, which can be the opposite of what the post says. They are never read during a walk: you fetch them for the posts a selection kept, when you want them. One fetch makes a **comment set**, with a page of its own.

**1. Fetch.** Open a selection and choose **Fetch comments**. Say which posts (all kept ones, those with the most comments, or posts you mark) and which comments of each: **spread** from the first to the last (the default; evenly by number, not by time), **the newest**, or those with **the most reactions or replies** among the oldest 1,000. Set a limit per post (also as a share of a post’s comments) and one for the whole fetch. The form says how long it takes and what judging costs. Your Telegram account only reads: it joins nothing and sends nothing, so a discussion group that can only be read by joining it is skipped, with the reason. A selection that has posts without an answer from Jev can fetch too.

**2. Read.** Jev judges each comment with its post and the comment it answers: does it **support** the post, **oppose** it, **both**, or take **no side**, and is it **hostile or hateful** (insults, threats or contempt for groups of people; sharp criticism alone is not). Where Jev wasn’t sure enough it says **unsure**. Each post shows these as shares from 20 judged comments on, as counts below that, and a number opens the comments behind it. Comments without text and those of the channel, of anonymous admins and of bots are not judged. Without an OpenRouter key, or with Jev switched off, the comments are only fetched. A share is a hint to read the comments and not a result: in Persian and Russian the judgement was only tried on 200 comments, and for and against can be mixed up, above all under short or ironic posts ([measurement](docs/research/comment-judgement.md)). In other languages it has not been measured. A comment of nothing but emoji is judged like any other; that was tried on two only.

**3. Ask your own questions.** In the fetch form, or later on the set’s page with **Add a question**, ask Jev about every comment: a yes/no question such as “Does the comment ask for proof?”, or a choice from a list such as “What is it about?” with the values *price*, *quality* and *delivery* (“none of these” is added). Up to 10 questions, up to 12 values each. How well Jev answers your own questions hasn’t been measured.

**4. Find and compare.** The set’s page can filter and sort its posts, such as *More against than for* or *Many hostile comments*, or by a share of one of your values (“at least 60 % say price”). It shows example comments for, against, both and hostile, chosen by a stated rule, and, for two posts or more, all posts together and each channel.

**5. Ask a question about them.** When you **Ask a question** of the selection, tick **Read the comments too**, pick the set, and, if you like, read **only the posts with these comments**. The supplied prompt **Reaction in the comments** asks whom or what each comment is aimed at, with which argument and in what tone. In the result:

- Whether a comment is **for, against, no side, unsure or not judged** comes from Jev and never from the reader, and belongs to the whole comment, not to the quoted words. The page gives the numbers together.
- The line under a statement (how many comments, under how many posts) is counted by the app; the sentence above it is written by the model.
- In the CSV, `a comment, not known which` under *said in* means that the reader named a comment it wasn’t given; such a finding is unverified.

**6. Export.** The set’s page exports the whole set as one ZIP, however you have filtered it: `posts.csv` (a row per post with all counts and shares), `comments.csv` (a row per chosen comment with its text and what Jev said) and a method note. Commenters are numbered within one post only, so the files don’t say who wrote under several posts. A share is empty below 20 comments; the count stays. An empty cell isn’t a 0, and the column `not asked yet` counts the comments Jev hasn’t been asked about; the method note says how to read the numbers.

#### What is protected, and what isn’t

A commenter is stored as a number that holds within one collection (“Commenter 17”). So that the same account gets the same number again, a keyed hash of it (a code made with a secret key) is stored beside it. The app stores no commenter’s name, username, account number or picture. That protects screens, exports and analyses, and not more. Whoever has the database, with its keys, and a list of account numbers can match them. Every comment links to Telegram, where the author’s name is. A person can name themselves or others in a text, and texts are stored and exported as written. So treat the database as personal data.

No page, filter or search lists what one commenter wrote under several posts, and analyses and exports count commenters within one post only. The page of a comment set keeps one number from post to post, so a reader can notice the same number twice, and it says when few accounts wrote much of the set. The numbers describe the commenters under those posts, not what the public thinks.

**Where texts go.** No text goes to Telegram. The models are asked through OpenRouter; with the chat models on
[your Claude subscription](#using-a-claude-subscription), all of those below but Jev are asked at Anthropic:

- **Jev**, for its judgement and for your own questions about comments, gets each comment with its post and the comment it answers. The app adds no commenter’s number, date or link, and says of an answered comment only whether the channel itself wrote it.
- **The reader’s model**, for a question with comments, its trial and a follow-up that reads them, gets the comments with their post and their dates. Commenters are numbered anew under each post. It also makes the translations.
- **The model that makes the answer** gets what the reader noted (quotes or their translations, days and the values of your columns), and which of it the same commenter wrote under one post.
- A digest and **Suggest columns** send no comments.

**What deleting removes.** Deleting a comment set, or its selection, collection or project, deletes its comments. The quotes in a question that read the set stay until you delete the question too, which happens by itself when its selection, collection or project goes. Files you exported and backups made before still hold what they held.

### What costs money

Jev's answers are stored, so asking the same question about the same post costs nothing the second time. On
[your Claude subscription](#using-a-claude-subscription), the calls below that don't go to Jev cost no dollars;
they count against your plan.

| Free | Costs model calls |
|---|---|
| Reading posts and comments, searching, filtering the list, comparing, exporting, deleting | A walk: Jev judges every post that passes the prefilter |
| Merging, combining, seeing what changed | **Refresh**: what it walks, reads and writes anew (the price is shown first), and **Write what changed** |
| Moving a threshold, in the preview and in a new selection | A new topic, coverage, filter rules or model: Jev is asked about every post that passed the prefilter (unless that question was asked before) |
| Stricter prefilter rules that let no new post through | Prefilter rules that let posts through that Jev has no answer for (see below) |
| | **Ask again**: only the posts without an answer |
| | **Write digest**: the readers, the writer and the proofreading pass |
| | **Fetch comments**: Jev judges every comment with text (without a key the fetch is free) |
| | **Ask a question**, its trial, **Suggest columns** and **Write the answer again** |
| | **Add a question** to a comment set: Jev is asked it about every comment |
| | **The scope check**, which starts by itself beside a question, and on a digest’s page by its button: at most 0.03 USD each |

A question costs the readers and then the answer's requests, which group, check and write; a follow-up costs
the same again, and a trial reads 20 posts only. The range the form shows for a question is wide on purpose, and
it can still be passed: the endpoint that answers can charge more than the listed price ([#156](https://github.com/behindthestack-cc/digestgram/issues/156)). The form says what a new selection or question will cost before you start it, and the run shows
the real cost afterwards. On a collection of 5,496 posts, other criteria cost $0.08 (193 requests to
`typesafe/jev-1.16`, $0.08 estimated), and a digest of the 361 posts that were kept cost $0.19 and took
about nine minutes. The amounts in this README are OpenRouter's, and prices change.

Because a repeated post can take the place of one that was dropped, changing a prefilter rule can let
posts through even when you tighten it. For selections made before 0.5.0 that didn't store what Jev was
asked, such a change asks Jev about every post that passes again. The form shows this before you start.

### Thresholds, and what a filter misses

Jev gives each post a probability that it is relevant and a signal score (how much substance it has),
both from 0 to 1. A post is kept when both reach their threshold. Lower values keep more posts, and more
irrelevant ones with them.

A new selection starts from 0.30 and 0.15 (the walk keeps its 0.55 and 0.35; see Configuration), lower than
before 0.6.0, so it keeps more; selections you have keep their values.

**A filter can miss relevant posts.** Measured on 656 stored posts
([report](docs/research/jev-languages.md)), at the thresholds 0.55 and 0.35 `jev-1.16` missed
31% of the relevant posts in the Persian collection and 7% in the Russian ones. The older `jev-1.14` missed
50% and 15%. The language doesn't seem to be the cause, a narrow topic inside a field that nearly every
post is about does. So read what was dropped: look at the posts near the line in the preview, search the
collection for a word, and lower the thresholds where you find relevant posts below them. Jev also wavers
near the line (asked twice, 38 of 300 verdicts changed), which is one more reason to compare selections
that reuse the same answers.

The app warns when a selection keeps almost nothing (under 1% of the posts read, or fewer than 10),
almost everything (over 60%), when more than 5% of the posts Jev was to judge have no answer, and when the
collection is incomplete. A digest, a question or a comment set made from such an incomplete selection says that
posts may be missing from it. A question also warns when more than 20% of its findings are unverified (and at least 5 are),
and a trial that read 10 posts or more warns when none of them, or at least 95% of them, gave a finding. A
warning says what to try and can be closed; where it can, it has a button that prepares it. It never stops you.

## Asking questions

A digest is one question: "what is being talked about?". Open a selection and choose **Ask a question** to
ask your own, such as who says what about something, or what happened and when. You describe the
**columns** of the table you want (what each row is about, and whether a column takes free text or one of
a list of values), or let the app **Suggest columns** from your question, usually for less than a cent (it
sends your question and the selection's criteria, no posts). Values of a list are shown as you typed them,
whatever the language of the answer.

**Does the question fit?** A selection holds what its criteria asked for. Ask it about something else
and most of what was written may be missing, so the app checks this for you (see **The scope check**
below).

**Try it first.** A trial reads 20 random posts of the selection and shows the rows they give, without a
written answer, usually for less than a cent. Change the question or a column and try again before you pay
for the whole selection. The form shows the estimated cost of both before anything is sent.

**What you get.** Each row is a **finding**, tied to the post it came from, and above the table a written
answer that names the findings it rests on. It is short on purpose and chooses; where it names fewer than
all, the page says how many, and the table has them all. Code checks each finding's quote against its post
and marks it:

- **verified** (no mark): the post says these words.
- **wording corrected**: the reader's words differed in form alone, such as a lost comma, the case of a letter (also in a unit), все/всё or a left-out emoji. The post's own words are shown, and the finding counts as verified.
- **unverified**: the quote isn't in the post, or the post says nearly the same in words that could mean something else, or the reader named a post it wasn't given. It isn't counted and doesn't reach the answer.
- **excluded**: you took it out, with a reason if you like. You can take it back. An answer already written stays as it was and says so; **Write the answer again** brings it up to date.

Translations and converted dates are made by the model and can be wrong. Where a column holds a full day
(YYYY-MM-DD), code compares it with what the post, or the comment it is from, says (a day of the Iranian calendar, a
day without a year, a weekday) and marks **the day doesn't fit the post**, with a filter, a CSV column and a line in
the method note; the answer is then given the post's own words instead. It marks only what it can tell for certain,
so an unmarked day isn't confirmed: check a date at the post.

**Counts and groups.** The answer is made in steps: a model puts together the findings that say the same, then
the spellings of a name (column by column; not in columns of sentences, nor for values that begin with a digit),
compares the groups where it took several requests, checks every group before anything is counted, and writes.
A step with nothing to do sends nothing, so one finding means one request. A finding the check doesn't confirm
stands alone, so a number of channels can be too low, but it doesn't come from a group nobody checked. Under a
group stand only the values all its findings share. Where a request that groups or checks gets no usable reply,
the answer is still written and says that the same statement may stand twice. A reading in which no request ever gets a usable reply stops early.

"**Every post was read**" means that every post the selection kept went to a reader, in parts. It doesn't
mean that a model noticed everything in it. Parts that failed are listed with the reason and can be read
again, and a question with unread parts doesn't count as finished.

**Keep and reuse.** Save a question as a **saved prompt** with its columns and settings, for any project.
The app also supplies prompts (who holds which position, a timeline of events); to change one, change a copy.
A project's **Run now** can then run a prompt after the walk: nothing (what a new project starts with),
the digest, or a supplied or saved prompt. Every result has a box for a **follow-up question**: ask it about
all the posts, or only those the result cites. Findings you mark can become a new selection, free.

**Export.** A question's ZIP has all its findings as CSV, the answer as Markdown and HTML, and a
**method note** that says how the result was made: seeds, dates, criteria, models, the posts left at each
stage, and what was unverified, excluded or not read. A digest's ZIP has the digest and its method note. In
the CSV, an apostrophe stands before whatever a spreadsheet would read as a formula, also inside a text.

**What a digest or an answer can get wrong.** The quote check covers quotes and nothing else. A
translation can be wrong, a date can be converted wrongly, a "not" can get lost, one source can be counted
twice, a topic can be left out, and the language named above a quote is guessed by code. Read the posts
behind what you rely on.

## The scope check

A few seconds after you write a question, the app starts a **scope check**: does the selection hold the
posts your question is about? It takes about a minute, and you don't have to wait for it.

**A digest's check waits for you.** On a digest's page, a button with its price starts it. It reads some
of the kept and left-out posts and says roughly how many that matter the filter left out; often it can
only give a wide range. There is one check for one selection, shown by every digest of it, and digests
written before have the button too. A digest that **Run now** writes waits for it as well. Until you press
it, the method note of the digest says that no check was made; afterwards it says what the check found.

**What it costs.** Usually about a cent, and at most 0.03 USD for one check (a project can set another
limit). A larger sample, which only you can start, may cost more: its button says how much. A check runs once
per question and selection, and what it cost is shown with its result. A question's check spends this by
itself, so you may want to switch it off. On the Claude subscription the second model costs no dollars: it
reads at most 60 posts in a check, and at most 300 in a larger sample. Jev keeps its share of the check's
dollar limit, two thirds of it.

**How to switch it off.** For one question: untick **Check whether the question fits** on the form. For a
project: in the project's settings, under **Scope check**. For everything: under **Settings**, or
`scopeCheck.automatic: false` in `config/config.yaml` (the switch in the app wins over the file). With
the automatic start off, there is still a button to check by hand. The same two places in the app, or
`scopeCheck.automaticDigest: true`, make a digest's check start by itself too, but only while the checks of
questions do.

**How it looks.** It asks Jev about a random sample of the posts the selection kept and of those Jev
left out, and searches the left-out ones for words that match your question. A **second model** then
reads some of the posts that Jev is unsure about. From this, code works out how many posts that matter
you have and how many were left out. No model decides on the result. A digest's check doesn't ask Jev again
and searches nothing: it uses the answers Jev gave when the selection was made.

**Expect it to leave questions open.** A check says which of these results are still possible, and often
two or more are; with a rare subject it can't tell without you, and reading the left-out posts it shows
helps most. On one real question with four selections, one clear result came in 8 of 100 checks of the
largest and in none of the smaller ones.

| Result | What it means |
|---|---|
| The question fits | The selection holds at least 80% of the posts that matter. It says so only if the whole range does. |
| May miss some | It holds 50% to 80% of them. |
| Made for something else | It holds less than half. |
| Too little in the collection | There are fewer than 20 posts that matter in everything that was walked. A filter won't help; another walk might. |
| Not sure | The range covers two of these, and it says which. Where three or more are left it says that it can't tell, gives no share and shows the left-out posts the second model calls matching, for you to judge. It offers a larger sample where one could settle it. |

Beside a bad result stands one way out: lower thresholds, a wider or narrower selection, or a new
collection. It opens a filled-in form; opening it asks and costs nothing. Nothing is changed for you.

**You can help where it isn't sure.** Beside each left-out post that the second model calls matching
stand **Matters** and **Doesn't matter**. Judging asks no model and costs nothing: the result is worked
out again at once from your answers, some or all of them, and the method note says how many posts were
judged by hand. The answers are kept with the check and used by a later check of the same question;
press an answer again to take it back. The result allows for about one wrong answer in twenty, which is
an assumption; leave a post open when you are unsure.

Judging helps, but it is no cure. On three selections that held less than half of the posts that matter,
the check alone almost never ruled out "The question fits". With all the listed posts judged (4 to 6), it
ruled it out in 68 to 95 of 100 checks (less often if you are stricter than the second model), and still
named one clear result in only 7 to 12. The answers in that measurement were made up from the models' own
answers: no human has judged any list.

**What a result can't tell you.** The numbers are estimates, so look at the range and not only at the
number in front of it. A large selection with only a few posts that matter is the hardest case. If
posts that matter get under 5% from Jev, the check misses them, and its range is then too favourable
for the selection, in up to about a third of the checks, and in more than half where every post of such
a selection was asked. Judging the listed posts doesn't repair this: if you are stricter than the
second model about what matters, the range can be too favourable in up to about 6 of 10 such checks.
This should be rare: two stronger models found no matching post among those they read there (156 and
201). No human has checked it. The second model is often wrong about a single post. The check knows
only posts the walk collected, never comments, and it can't tell whether your question is a good one.
Words of one language are sometimes not suggested when that language is only a very small share of the
posts, so add names and local words yourself. How the check did on real posts is in
[the measurement](docs/research/scope-check.md).

**What it skips.** A selection you chose by hand from findings. A question that reads comments gets no
check by itself, and a question of only the posts a result cites gets none at all. Where only the posts
with comments are read, the check is still about all posts of the selection.

**What is kept.** The check, its answers per post and its cost are stored in the database beside the
question or digest, never inside its stored result, and they go when you delete the selection. The
method note in an export always says what the check found, or why there is none.

**Settings.** `scopeCheck` in `config/config.yaml`: `automatic`, `automaticDigest`, `secondReader`
(false: no second model, with wider ranges), `readerModel`, `readerEffort`, `postsPerRequest`. A project
can also set its own borders between the results, sizes of the samples (300 selected and 1,200 left-out
posts), limit of cost, second model and search words that always count.

## Combining, origins, refreshing and what changed

### Merging and combining

To study two sides of one subject, keep them in one project, because only collections of one project can be merged:

1. Give the project the channels of one side and press **Run now**.
2. Under **Seed channels**, choose **Change seed channels**, take out the first side’s, add the other side’s and save. This changes what **Run now** and new collections start from. What was collected stays, a refresh keeps the channels its collection began with, and the brief and the walk topic stay as they are.
3. Press **Run now** again.
4. **Merge collections**, give each part a short name such as the side’s, and then press **Make a selection** on the merged collection’s page.
5. **Ask a question** of it: every post carries its origin, and the answer can compare the sides.

**Merge collections**, on a project's page, puts two or more of its collections into a new one, such as two
weeks of the same channels or two towns: each post once, with the later reading of it. **Combine with
another selection**, on a selection's page, makes a selection from two: what either kept, both, or one and
not the other. On Compare, each group of posts can become a selection too. Where the two are of different
collections, those are merged first. Neither merging nor combining asks a model; a selection
made with criteria from a merged collection asks Jev only about posts it has no stored answer for. The
originals stay as they are and can be deleted. A combination can't tell what nobody asked: a post that one
side's collection never had was judged by nobody there, and a post Jev didn't answer doesn't count as kept.

The app warns where the two cover clearly different times, where one holds more than ten times the posts
of the other, where a combination is nearly its original and where one of them is incomplete. It never
stops you.

### Where a post came from

In a merged collection and a combined selection each post has an **origin**: the collection that had it, or
the side that kept it, under a short name you choose. Code works it out, not a model. A post of several
origins counts under each. Origins differ in size, so compare **shares, not counts**: the app shows the
share of an origin's posts from 20 posts on. When a selection of a merged collection drops repeated texts,
the app counts how many posts that took from each part.

A question tells the models where each post came from, so that the answer can compare the origins. With
**Don’t tell the models the origins** no request of the question names or counts them; channel names are
still sent, so a model may still guess. A digest of a combined selection names both sides to its writer.

### Refreshing

**Refresh**, on a collection's page, does it again as a new collection: the walk from the same seed
channels, which may reach other channels, or a reading of the same channels only. Then it repeats the
selections, questions and digests you tick, with their recorded settings. You see each step's time and
price first. The old collection stays as it was.

Where a result was made with the other model source (the Claude subscription or OpenRouter) than the
switch in Settings names now, you choose once for the whole refresh: **today's models**, which is
preselected, or **the original models**. Both show what they cost. The other results keep their models
either way. Another reader model reads every post of a question again, so some differences come from the
model. The original can't be chosen while its source can't be asked, such as past the usage stop. Where
today's models are held back by the stop or a reached limit, the page says so before you start. The missing
parts of a question are always read by the models it began with, at their source.

What is already known isn't paid for again: Jev is asked about new and edited posts, and a question reads
only those, taking over the findings of unchanged posts. Its written answer is made anew, and a digest is
written anew in full. Comments are fetched again only if you tick it. A selection that was combined, chosen
from findings or made of a comparison is not repeated. With the same channels, one without a public name
can't be asked for, and its posts are missing.

### What changed

For a collection and its refresh the app lists what is **new**, **edited** (the text differs),
**no longer returned by Telegram** and unchanged. It costs nothing. A post that only fell under the limit of
posts, outside the time or in a channel that wasn't read is **not comparable**, never a change. “No longer
returned” doesn't mean deleted: it may be hidden, and the app can't know why. Comments aren't compared one by
one.

A repeated analysis says near its top how many findings are new, with a link to **What is new**: the
posts read, channels and shares before and now. The table says of each finding whether it is **known**,
**new**, **gone**, **read differently** or can't be compared, and why. Code decides all of this, not a
model. A model reads a post differently each time, so a finding on one side only, of words that stood in
the post both times, is read differently and never news. A finding that is only kept now, or outside the
new window, is not news from Telegram. A changed number in an edited post is news; where the post was
edited and the finding stayed, read both versions. A second fetch of comments can bring other comments,
so findings of comments often can't be compared. The export lists the findings that are only in the
earlier analysis in `only-before.csv`.

You can ask for a written answer to what changed. You see its price first; it reads no post again and
stands beside the answer. It can say that a new finding repeats a known one, from the same channel or
from another.

## Requirements

- Node.js 22+ (developed on 26)
- A Telegram **user** account (not a bot) and an application from <https://my.telegram.org>
- An OpenRouter key from <https://openrouter.ai/settings/keys>, also with a Claude subscription, because Jev is always asked there
- Optional: a Claude subscription and [Claude Code](#using-a-claude-subscription) 2.1.345 or newer

> Telegram only exposes "similar channels" (`channels.getChannelRecommendations`) to user
> accounts. That is why the app logs in as you. Telegram may ask for a membership before it
> names a channel’s similar channels, and joining is then the way to expand that channel. The app
> joins only with `telegram.joinPublicChannels: true`. Non-Premium accounts get a shorter list per
> channel.

## Quick start

```bash
npm install
cp .env.example .env      # fill in TELEGRAM_API_ID, TELEGRAM_API_HASH, TELEGRAM_PHONE, OPENROUTER_API_KEY
npm run build             # builds the web UI
npm start                 # http://127.0.0.1:4477
```

Then open <http://127.0.0.1:4477> and follow the **Setup** wizard. You can also leave `.env`
empty and enter both keys in the wizard; they are stored in the local SQLite database.

For development: `npm run dev` (API, with reload) and `npm run dev:client` (Vite on :5173,
proxying `/api`).

To run it in Docker, see [In Docker](#in-docker).

## Using a Claude subscription

If you pay for a Claude plan, Digestgram can ask every model but Jev (planner, readers, reconciler, writer,
proofreader and the scope check's second model) through Claude Code, logged in with your plan. One switch
in **Settings** moves them all; it is off at the start, and Digestgram never changes it by itself. You still
need the OpenRouter key, because Jev is always asked there. Digestgram has no Claude login of its own and
never asks you for a token.

### On your computer

1. Install Claude Code, version 2.1.345 or newer. On macOS and Linux:

   ```bash
   curl -fsSL https://claude.ai/install.sh | bash
   ```

   In Windows PowerShell:

   ```powershell
   irm https://claude.ai/install.ps1 | iex
   ```

2. Log in with your Claude plan. A login that costs dollars, such as an Anthropic Console account, is refused.

   ```bash
   claude auth login
   ```

3. Open the **Setup** page and choose **Test connection** in the card **Claude subscription (optional)**. It sends one tiny request on your plan and says **Working**, or what is wrong and what to do. If it says **Not installed** although `claude --version` works in a new terminal, start Digestgram again from that terminal.
4. In **Settings**, under **Chat models**, choose **Claude subscription**. This sends a tiny request too; if it fails, the switch stays on OpenRouter and the page says why.

An `ANTHROPIC_API_KEY` in your environment or in `.env` is not passed on to Claude Code, so nothing is billed to it.

### In Docker

The image includes Claude Code, which makes it about 300 to 350 MB larger. A login made inside a container is
lost with the container, so you give it a token instead. If you use OpenRouter alone, skip steps 2 and 3 and
leave `-e CLAUDE_CODE_OAUTH_TOKEN` out of step 4.

1. In Digestgram's folder, build the image:

   ```bash
   docker build -t digestgram .
   ```

2. Install Claude Code on your computer (step 1 above), make a token and copy it:

   ```bash
   claude setup-token
   ```

3. Put the token into your shell's environment. Run this line by itself, in bash or zsh. It waits and shows nothing: paste the token and press Enter.

   ```bash
   read -rs CLAUDE_CODE_OAUTH_TOKEN && export CLAUDE_CODE_OAUTH_TOKEN
   ```

4. Start the container from the same terminal:

   ```bash
   docker run --rm -p 127.0.0.1:4477:4477 -v digestgram:/app/data -e CLAUDE_CODE_OAUTH_TOKEN digestgram
   ```

5. Open <http://127.0.0.1:4477>, follow the **Setup** wizard and enter your keys there. Then test the connection and switch it on, as in steps 3 and 4 above. If the token is wrong, the test says that **the login or token was refused**.

The page can be opened from your own computer only. The token isn't part of any command, and Digestgram hands it
to Claude Code without storing or showing it. Your keys, your Telegram login and everything you collect are in the
volume `digestgram` and stay when the container is gone; if you already run Digestgram in Docker, name your own
volume or folder there. To start again, repeat step 4, in a new terminal steps 3 and 4.

### Which models are asked

The planner, the reconciler, the writer and the scope check's second model ask Claude Sonnet 5.5; the readers
and the proofreader Claude Haiku 5.5. The second model isn't Haiku, because in a measurement Haiku called about
3 to 4 times as many Persian posts relevant as a stronger model did ([measurement](docs/research/unclear-posts.md)).

With the switch on, Settings lets you give each role another model. Only an exact version is taken, such as
`claude-haiku-5-5`: an alias such as `sonnet` or `latest` would change your results without notice. Saving one
sends one tiny request to see that your plan can use it. A job that is running keeps the models it began with.

Forms, saved prompts and projects hold only OpenRouter's names. While the switch is on Claude, such a field
shows its saved name, says which Claude model is asked instead and can't be changed. The name counts again
when the switch is back on OpenRouter. Your effort settings go on working, but `minimal` is sent as `low`.

### What counts against your plan

Every request to a chat model counts, also those that a page makes, such as the interview, suggested columns and
the sample paragraph, the scope check that starts by itself beside a question, and the tiny connection tests.
Digestgram counts them as 0 USD and shows their tokens; a form shows the expected tokens before you start,
beside what Jev costs. Claude Code adds a few hundred tokens of its own to each request.

### The usage stop

Digestgram asks nothing further once 80% of your weekly usage limit is used, so that your own work with Claude
has room. Settings shows the used share and when it resets, and lets you change the percentage or turn the stop
off. Until the first answer of Claude Code has told the share, the stop can't work, and Settings says so.

- Up to 8 requests of running jobs may be on their way when the stop comes, and they finish. (8 is twice `llm.maxConcurrency` in `config.yaml`.)
- A stopped job says when the limit resets and is never moved to OpenRouter. What was read is kept: after the reset you can continue a digest on the page of its run, read a question's missing parts and check a scope check again.
- A reached limit, also the 5-hour one, stops a job too, even with the usage stop turned off.
- **Paid extra usage:** if your plan goes on over its limit for money, Digestgram keeps the answer that came and then asks nothing more, even with the usage stop turned off. The requests that were on their way may cost you dollars.
- If you changed your plan, run the connection test on the Setup page, so that the new limits count at once. The tests themselves are never held back.

Work that needs only Jev goes on: walks, selections and the judging of comments.

### Where your texts go

With the switch on, your texts go to Anthropic instead of OpenRouter, except those for Jev, which still go to
OpenRouter. Claude Code gets no tools, so a post can't make it do anything on your computer. The one exception
is the planner's lookup, which gets the web search; its request holds your description and no post.

### Terms

Anthropic doesn't let third-party products offer a claude.ai login; a person may use the unmodified Claude Code
with their own subscription; no explicit ruling was found for an app that calls it.

## The four stages

```
seeds ──▶ walk similar channels ──▶ deterministic prefilter ──▶ Jev classifier
              ▲                            │                        │
              └──── expansion gate ◀───────┴────────────────────────┘
                                                                    ▼
                                        readers ──▶ writer model ──▶ HTML digest (SQLite)
```

| # | Stage | Model | What it does |
|---|-------|-------|--------------|
| 1 | Deterministic prefilter | none | Drops empty/link-only/emoji-only posts, ads matching regexes, posts outside the language allow-list, low-view posts and near-duplicates (64-bit simhash) across the whole bubble. |
| 2 | Jev classifier | `typesafe/jev-1.16` | A typed decision model on OpenRouter's decisions endpoint. Per post it returns P(relevant), a 0–3 signal score and a kind. Dozens of posts per request. |
| 3 | Readers | `minimax/minimax-m3.1-flash` | Read every surviving post in parts and write for each a one-line gist, a topic tag and an importance score. |
| 4 | Writer | `minimax/minimax-m4` | Gets the most important posts in full and further ones as gists, within `llm.writerMaxInputChars`, and produces a structured document, validated with a schema (one repair round), then rendered to standalone HTML. |

A digest is **short** (about 300 words), **medium** (about 900, the default) or **long** (about 2,500). You choose it where you start the digest, and the project remembers it. Each project can also change the writer's instructions; the output form, the rules for citing posts and the length are added by the app whatever they say.

**Quotes.** From version 0.6.0, code checks every quote of a digest against its post: it shows the post's own wording, or a translation that is labelled as one with the original a click away, and leaves out what the post doesn't say. Quotes of digests written before weren't checked.

**The expansion gate.** Before a channel's similar channels are requested, its posts must
survive stages 1 and 2 by the walk's thresholds (`crawl.expandMinKeptPosts`, `crawl.expandMinChannelScore`). Channels
that fail are not expanded, so dead ends never multiply. This is what keeps a depth-2 walk
from turning into hundreds of channels.

## Configuration

Everything is in [`config/config.yaml`](config/config.yaml) — crawl limits, the gate,
prefilter rules and regexes, Jev thresholds, model ids, digest sections. Secrets come from
`.env` or the wizard. The model ids of the chat roles name OpenRouter's models; Claude models are chosen in
[Settings](#which-models-are-asked). Invalid regexes in `adPatterns` are skipped with a warning; `(?i)` and
`\b` are supported (the latter is made Unicode-aware).

Notable knobs:

- `crawl.maxDepth` — default walk depth (each project overrides it in the UI)
- `crawl.expandMinKeptPosts` / `expandMinChannelScore` — the gate
- `jev.relevanceThreshold` / `jev.minSignal` — the walk's keep rule per post: it decides which channels are expanded
- `selection.relevanceThreshold` / `selection.minSignal` — the keep rule for the posts of a selection, and so of the digest. For each one that is not set: the `jev` value if you changed it from the shipped one, else 0.30 and 0.15 for `typesafe/jev-1.16` (and the `jev` value for another Jev model). The Settings page shows the value and where it comes from. Lower ones keep more posts without walking into more channels. A filter can miss relevant posts, up to half of them when the topic is narrow ([measurement](docs/research/jev-languages.md))
- `jev.model` — the classifier; a config file that names one keeps it
- `llm.readerModel` — the model of the readers; empty uses `llm.filterModel`
- `llm.maxConcurrency` — how many model requests go out at once, 4 by default; the readers have twice as many, unless it is 1. On the Claude subscription, the jobs together run at most as many requests at once as the readers have, 8 by default. A lower number helps if the endpoint refuses requests for being too many. A refused reader waits and tries again, for up to about five minutes. Reading for a question about 1,015 posts takes about 10 minutes (about 14 with 4 readers at once): worked out from measured requests, not timed.
- `llm.reconcilerModel` — the model that makes a question's answer (groups, names, check, text); empty uses `llm.writerModel`. The check of the groups has an output limit of its own, 8,000 tokens, or less where `llm.writerMaxTokens` or the model allows less
- `analysis.partChars` — the characters of posts one reader reads in one request, 12,000 by default
- `llm.writerMaxInputChars` — how much of the posts the writer gets for a medium digest: most of it for posts in full, the rest for further posts as gists. A short digest gets half of it, a long one twice it
- `llm.readerReasoningEffort` — effort of every reader, of a question and of a digest, `low` by default: they mostly extract, and more thinking about a big part can run into the output limit
- `llm.reconcilerReasoningEffort` — effort of the model that groups and checks a question's findings and writes the answer, `low` by default: with more, its thinking can take all the room of a request
- `llm.reasoningEffort` — see below; `minimal` | `low` | `medium` | `high` | `null`. Every project can override it under **Walk settings → Model effort**; the global value preselects the dropdown for new projects.
- `llm.plannerReasoningEffort` — effort for the planner's lookup, interview rounds and summary, `high` by default: they shape every later stage.
- `llm.proofread` / `llm.proofreadModel` — the proofreading pass (see below).
- `llm.plannerWebSearch` — whether the lookup may use web search (default `true`).
- `crawl.lookbackHours` — the lookback new projects start with; 168 hours (7 days).
- `comments.perPost` / `comments.total` — how many comments a fetch reads at most per post (100) and in all (5,000), unless the form says otherwise.
- `comments.hostileFrom` — from which of Jev’s probabilities on a comment counts as hostile or hateful (0.5); a set keeps the value it was fetched with

- `scopeCheck.*` — the scope check (see **The scope check**)

The four efforts can be changed at runtime on the **Settings** page. The app stores the change in
SQLite and it wins over `config/config.yaml`, so the file (comments included) is never rewritten;
**Back to config.yaml** drops the override again.
- `llm.writerMaxTokens` / `llm.writerTimeoutMs` — output budget and timeout for the writer. These settings decide the room of short and medium digests. A long one gets 48,000 tokens and the time to write them, or these settings where they are more, never more than the model can write
- `telegram.maxRequestsPerSecond`, `floodWaitMaxSeconds` — politeness
- `telegram.joinPublicChannels` — may the app join a channel to get its similar channels (off by default); `telegram.maxJoinsPerRun` — the most channels a walk joins

### Reasoning models

This section is about OpenRouter's models; for Claude models see [Which models are asked](#which-models-are-asked).
`minimax/minimax-m4` reasons before it answers. Left uncapped it puts **every** completion
token into `reasoning`, stops with `finish_reason: length` and returns an empty `content` —
measured on a 55-post writer prompt: 8 000 reasoning tokens and no digest, and 16 000 tokens
still produced nothing. `llm.reasoningEffort` is therefore sent with every chat request;
`low` is the default for the pipeline stages and `high` for the planner's lookup, rounds and
summary. `reasoning.max_tokens` is silently ignored by this provider and
`reasoning.enabled: false` is rejected ("Reasoning is mandatory for this endpoint").

If a response still comes back empty, `chat()` retries: it lowers the effort when the budget
went into reasoning, and grows `max_tokens` when the answer itself was cut off. A JSON answer
that began and was cut off is asked for once more with the same request and twice the room, up
to 32,000 tokens; a reader's part and the findings to be grouped are halved instead. If that is not enough, the run fails and says what to raise. The posts and the
selection are kept, so the digest can be written again without walking.

The planner asks for **4–7 seed hubs**; if the model returns fewer, unranked candidates are
topped up by size (channels it explicitly rejected are never promoted). A silent channel is never
preselected, and neither is one beyond the 14 whose last post is looked up, so there can be fewer than four.

## Cost

The dollar figures below are OpenRouter's. On [your Claude subscription](#using-a-claude-subscription) only Jev
costs dollars.

Jev is billed per input token only (output is free) and is the cheapest stage by far. A
depth-2 run over a few dozen channels is typically well under a dollar; every run reports
its exact cost, and the digest shows it too.

Measured on a live depth-1 run with `jev-1.14` (8 channels, 226 posts, 51 in the digest; `jev-1.16` costs about half as much):

| Stage | Calls | Cost |
|-------|-------|------|
| Jev | 7 | $0.0052 |
| Cheap filter (`minimax-m3.1-flash`) | 4 | $0.0050 |
| Writer (`minimax-m4`, effort `low`) | 1 | $0.033 – $0.041 |

The writer dominates. On the same 55-post corpus, `reasoningEffort: minimal` wrote a valid
digest in 62 s for $0.017 versus 115 s for $0.041 at `low` — roughly 2× faster and 2.4×
cheaper, at the price of a slightly thinner synthesis.

Measured on 2026-12-24 with `minimax/minimax-m3.1-flash` as the reader and `minimax/minimax-m4` as the
writer, from version 0.6.0, which reads every post of a selection:

| What | Cost |
|------|------|
| A digest of 67, 360 and 1,015 posts | $0.03, $0.18 and $0.22 (0.5.0 read 359 of the 1,015) |
| A question on 74 posts (a timeline with four columns, 267 findings), about 6 minutes | $0.23: $0.05 reading, $0.17 the answer (the form had said $0.03 to $0.25) |
| Writing an answer from about 200 to 270 findings | $0.13 to $0.17 |

Measured with the same two models on a question that reads comments, 74 comments under 3 posts read in 3 parts:

| What | Cost |
|------|------|
| The question, asked twice | $0.031 and $0.049: the second time the model thought longer |
| Its trial, asked twice | $0.008 and $0.012 |

These are two runs, not a promise. What reading comments needs is in [Reading the comments of public channels](docs/research/telegram-comments.md).

A long digest costs and takes more: one of 360 posts, at effort `medium`, cost $0.23 (the app showed $0.10 to $0.42 before the start) and took about nine minutes, half of it proofreading, which now thinks no harder than low and so should be faster.

Prices are OpenRouter's and change.

## Versions and upgrading

The app version lives in `package.json` (`version`) and is the one source of truth: it is printed in the startup line, shown in the footer of the navigation sidebar on every page (`GET /api/version` feeds it), used as the Telegram client's `appVersion`, and stamped on every new run and digest (the digest sidebar shows it next to the models and the cost; older runs and digests carry no stamp). Releases are tagged `vX.Y.Z` and published on GitHub with the notes from [`CHANGELOG.md`](CHANGELOG.md), which lists what changed in each version.

Digestgram is on the 0.x line: a breaking change or a new feature is a minor bump, a fix-only release is a patch bump, and 1.0 comes once the data directory is settled. A **breaking change** is one after which an existing install needs a manual step before it works again: its data directory (SQLite database, Telegram session, stored settings), the `config/config.yaml` keys or the `.env` variables. Changes to the UI, the HTTP API (`/api/*`) and the digests written by new runs are never breaking (see `GLOSSARY.md`). Breaking changes are listed under a "Breaking" heading in the changelog, with the manual steps. The version number in `package.json` never changes your stored data by itself. The database has a version of its own, which only goes up when a release changes how data is stored (see **The first start after updating**). A Digestgram that is older than its database refuses to open it and says why.

The release procedure for agents is in [`docs/agents/releasing.md`](docs/agents/releasing.md).

### Getting the new version

**If your last version was before 0.9.0, don't run the commands below.** `git pull` would take you past 0.9.0, which your database needs: follow [Coming from a version before 0.9.0](#coming-from-a-version-before-090) instead.

Stop Digestgram. With git, run `git pull`, `npm ci` and `npm run build`, then `npm start`. If you changed `config/config.yaml` and the shipped file has changed too, git stops at it. Put yours aside, pull, and put it back; an older file works as it is:

```bash
cp config/config.yaml config.yaml.mine
git checkout config/config.yaml
git pull
cp config.yaml.mine config/config.yaml
npm ci
npm run build
```

Your file then still names the model it named before (`model` under `jev`). To use the new default, write `typesafe/jev-1.16` there: it misses fewer relevant posts than `jev-1.14` and costs half as much.

With Docker, get the new version the same way, build the image (`docker build -t <image> .`) and start it as before.

### Coming from a version before 0.9.0

This version opens databases from version 6 on, which is what Digestgram 0.9.0 stores. 0.9.0 is the last release that converts older databases, and it saves a backup first. So start 0.9.0 once, and then get the new version.

This is for you if your last version was older than 0.9.0. It is also for you if you already got the new version and it stopped with a message that names this section: nothing was changed, so begin at the same place. An old backup (`digestgram.v0-…` to `digestgram.v5-…`) goes the same way; put it in place with the lines under [Going back to the version before](#going-back-to-the-version-before), never by copying it over the database.

The shipped `config/` is the same in 0.9.0 and in this version.

**With git.** Stop Digestgram. Get 0.9.0 and start it (the first two lines put your `config/config.yaml` aside, because git doesn't switch versions over a file that you changed):

```bash
cp config/config.yaml config.yaml.mine
git checkout config/config.yaml
git fetch --tags
git checkout v0.9.0
npm ci
npm run build
cp config.yaml.mine config/config.yaml
npm start
```

Wait for `Converted the database to version 6.`, then stop it (Ctrl+C). Now get the new version:

```bash
cp config/config.yaml config.yaml.mine
git checkout config/config.yaml
git checkout main
git pull
npm ci
npm run build
cp config.yaml.mine config/config.yaml
npm start
```

**Without git.** Stop Digestgram. Download the source code of [release v0.9.0](https://github.com/behindthestack-cc/digestgram/releases/tag/v0.9.0) and unpack it. Copy your `data/` folder, `config/config.yaml` and, if you have one, `.env` into it. Run `npm ci`, `npm run build` and `npm start` there, wait for the line above and stop it. Then do the same with the new release and the `data/` folder of the 0.9.0 one.

**With Docker.** Stop the container. Get the source of 0.9.0 (with git, the first block above up to `git checkout v0.9.0`, then `cp config.yaml.mine config/config.yaml`), build its image (`docker build -t <image> .`) and start it once the way you always do. Look for `Converted the database to version 6.` in `docker logs <container>`, then stop it. Then do the same with the new version.

In all three ways: if 0.9.0 itself stops with a message (too little disk space, another program has the database open, rows that belong to no run or project), solve that with 0.9.0 first. [Its README](https://github.com/behindthestack-cc/digestgram/blob/v0.9.0/README.md#the-first-start-after-updating) explains it.

### The first start after updating

This version converts nothing: it uses the same database as 0.9.0. When a later version changes how data is stored, its first start **converts your database**. You don't run a command and you don't change your config. The console says what happens. When 0.9.0 converts a database of 0.8.x, it reads:

```
Converting the database at /path/to/data/digestgram.sqlite from version 5 to 6.
  backup     : /path/to/data/digestgram.v5-20260101T120000Z.backup.sqlite
  to go back : ...
Converted the database to version 6.
```

**After a conversion, the older version can't open the database any more**: it stops at the start with a message.

Before changing anything, the app copies the database to the **backup** file, next to the database, with the same file permissions. It can hold your API keys, so keep it as private as the database. The conversion is all or nothing: if anything fails, your database stays as it was.

A database that has to be converted stays as it was, and the start stops with a message, when:

- another program has the database open (a second Digestgram, a database viewer): close it and start again;
- there is too little free disk space: you need about four times the size of the database plus 16 MB;
- the backup can't be written, for example because the folder is read-only.

Starting a second time converts nothing and makes no second backup.

A run that was still running when the server stopped is shown as failed at the next start. This happens only when no other program has the database open.

### Going back to the version before

**To 0.9.0** you only need the older code: it reads the same database, so what you did since the update stays. Stop Digestgram, then:

```bash
cp config/config.yaml config.yaml.mine
git checkout config/config.yaml
git fetch --tags
git checkout v0.9.0
npm ci
npm run build
cp config.yaml.mine config/config.yaml
npm start
```

With Docker, build the image from that source and start it the way you did before. Without git, download the source code of [release v0.9.0](https://github.com/behindthestack-cc/digestgram/releases/tag/v0.9.0), copy your `data/` folder, `config/config.yaml` and, if you have one, `.env` into it, and run `npm ci`, `npm run build` and `npm start` there.

**Further back than 0.9.0**, you need a backup, because those versions stored data differently: see [Going back to the version before in 0.9.0](https://github.com/behindthestack-cc/digestgram/blob/v0.9.0/README.md#going-back-to-the-version-before).

**After a later conversion**, the way back is the backup that it made. What you did after the update isn't in it; that stays in the converted database, which these steps move into a folder of its own. Stop Digestgram, close anything else that has the database open, and put the name of your backup (the `backup` line of the console) in the second line:

```bash
cd data
backup=digestgram.v6-<date>.backup.sqlite
aside=converted
ls "$backup" && mkdir "$aside" && mv digestgram.sqlite* "$aside"/ && cp -p "$backup" digestgram.sqlite
cd ..
```

If the name is wrong or the folder `converted` is already there, you see a message and nothing has changed. Don't copy the backup over the database without moving it first, together with its `-wal` file: SQLite would go on showing the converted one. Then get the version you came from and start it, as above with its tag instead of `v0.9.0`.

If you set `storage.dbPath` in `config/config.yaml`, the database, the backup and the working files are in that folder. Use the name you gave instead of `digestgram.sqlite` in the commands.

**With Docker**, the database is in the volume or folder that you mounted at `/app/data`. Stop the container, then run the same lines in a throwaway container with the image you have. Here `<data>` is the name of the volume or the full path of the folder, and `<image>` is the image:

```bash
docker run --rm -v <data>:/app/data -w /app/data <image> sh -c '
  backup=digestgram.v6-<date>.backup.sqlite
  aside=converted
  ls "$backup" && mkdir "$aside" && mv digestgram.sqlite* "$aside"/ && cp -p "$backup" digestgram.sqlite
'
```

### Going forward again

Stop Digestgram and get the new version as in [Getting the new version](#getting-the-new-version), with `git checkout main` just before `git pull`. If you only went back to the code of 0.9.0, that is all.

If you put a backup in place, there are two ways to go on. With what you have in the old version: start the new one, which converts it again, with a new backup; a database from before 0.9.0 has to go [through 0.9.0](#coming-from-a-version-before-090) first. Or with the converted database that you moved aside: put it back before you start, and what you did in the old version meanwhile stays in the folder `from-old`:

```bash
cd data
mkdir from-old && mv digestgram.sqlite* from-old/ && mv converted/digestgram.sqlite* .
cd ..
```

With Docker, run the middle line in a throwaway container, as for the way back.

### Copying the database

Copy it while Digestgram is stopped. After an ordinary stop (Ctrl+C or `docker stop`) `digestgram.sqlite` alone is complete. If the app crashed or was killed, copy its `-wal` file too, or use `.backup` in `sqlite3`. **A text dump is no backup here**: `sqlite3`'s `.dump` leaves out the version number of the database, and Digestgram refuses to open what you restore from it. A database restored from a dump also has lost the protection against old versions, even after its version is set by hand, so an older version (0.3.x) isn't stopped from writing into it.

## Your data

Everything lives in `data/` (or where `storage.dbPath` and `storage.sessionPath` point):

```
data/
  digestgram.sqlite                          projects, runs, collections, selections, digests, comments, scope checks, and keys entered in the wizard
  digestgram.sqlite-wal, digestgram.sqlite-shm   SQLite's working files; they belong to the database
  digestgram.v<n>-<date>.backup.sqlite          the database as it was before a conversion
  telegram.session                           your Telegram login
```

Delete the backup when you no longer need the way back; the app never does. The same goes for a `converted` folder left from going back.

## The interview

The new-project wizard runs a multi-round interview, modelled on a grilling session, before any channel is read. It ends in a brief you edit and confirm.

**The lookup.** Before the first round the planner looks the bubble up on its own: one planner call with web search (through OpenRouter the Exa engine, at most 5 results per search; on the Claude subscription Claude Code's own web search, which the planner is asked to use at most 3 times) returns Telegram search keywords and a short fact sheet, then Telegram is searched with those keywords and the largest channels found are read, their last ten posts each, without joining the channels and truncated. Silent channels are passed over: the lookup reads on until it has three that aren't silent, and reads at most six in all. A channel is silent if it has no post in the last 7 days, or within `crawl.lookbackHours` if that is longer. Only the description goes to the web search. The wizard shows what the lookup found (sources, channels, number of searches) with its cost or tokens. If Telegram is not connected, that part is skipped with a note; if the web search fails the lookup goes on without it, and if the model is unreachable a static first round asks the digest language, the coverage and the filter rules. Switch the web search off with `llm.plannerWebSearch: false`.

**Rounds.** Each round asks up to five questions whose prerequisites are settled, in the language of your description. The first question is always the digest language. Every question has a prefilled **recommended answer**, an **own answer** option (on choice, multi-choice and text questions) and **Doesn't matter**, which takes the recommendation and tells the planner not to follow the question up. Every round ends with an "Anything else?" box, the **round note**, which the next round reads. "Good enough, build the brief" is visible from the first round and takes the open round's recommendations as its answers; the interview stops after four rounds at most. Answered rounds collapse. If a round call fails, the wizard offers Retry and keeps "Good enough". "Skip, I'll write the brief myself" skips the planner and starts from a summary with your description as the topic statement and the digest language detected from it.

**The summary.** The interview ends with a summary of the brief that you edit and confirm: the topic statement, coverage, sections, filter rules and source note, written in the digest language, and the keywords (Telegram search terms, in the language the channels post in). If it is not what you meant, "Not quite" revises the summary you edited, once. If the planner cannot write the summary it is built without it from your description and your coverage and filter-rule answers, and labelled "Built without the planner".

**The brief.** A brief is made of fields in the digest language: a one-sentence topic statement; coverage, ranked topics (five or fewer are recommended); three to five sections (headings); filter rules phrased as "Drop posts that ..."; and a source note of facts about who the channels are. Each stage sees only the fields it can act on (ADR 0002): Jev gets the topic statement and coverage plus the filter rules, the readers of a digest topic statement, coverage and filter rules, and the writer the topic statement, coverage, sections and source note, never the description, your answers or the filter rules. Old briefs load as stored; saving one from the Project page writes it in the new shape.

**The walk topic.** A project can also have a walk topic of its own, broader than the brief: it decides which channels the walk goes to, and the brief's topic, coverage and filter rules decide which posts are kept. The wizard also suggests the seed channels by it. It is closed by default in the wizard and on the Project page, and the interview offers one only when your subject is clearly narrower than what the channels post about. With one, Jev is asked a second time after the walk, and "Run now" says what that adds.

**The brief check.** Before a brief is saved, editing it shows warnings for fields not in the digest language, more than five coverage topics, a section count outside three to five, filter rules that do not start with "Drop posts that ...", vague words, writing instructions and time spans. The check never blocks saving, and it does not look at the description or the answers.

**The sample paragraph.** Before saving, the wizard writes one paragraph from five posts of your chosen seeds (the most-viewed post of each seed first, from the last 20 posts, after the prefilter), with the writer's own prompt and the effort picked in the settings step, so you can judge the brief by what it writes. It is proofread when proofreading is on, shows its cost, and **Regenerate** writes another one after a change. Nothing is stored.

## The digest language and the proofreading pass

The digest language is set per project (**auto** or one of es, de, fr, it, pt, pl, nl, tr, ru, uk, en) and is stored only in the project settings. The writer is told it as an instruction sentence written in that language; **auto** detects it from the first 20 posts of the writer selection.

After the writer, a cheap **proofreading pass** fixes only spelling, grammar and glued words in the digest. It never thinks harder than low, whatever the project or Settings say, and less where they ask for less. A string whose numbers, @handles, links or post ids changed, or whose length moved by more than 15 percent, keeps the writer's wording, and a failed pass keeps the digest as written. It runs as its own phase and its cost is part of the run cost. `llm.proofread` (default `true`) switches it off; `llm.proofreadModel` picks the model (empty uses `llm.filterModel`).

## The window

The window is never part of the interview or the brief. Its default is a project setting, the **lookback**: new projects start at 7 days (`crawl.lookbackHours`: 168), and you change it on the Project page. **Run now** has a window select that overrides it for that one run only.

## The writer A/B script

`scripts/writer-ab.ts` compares the old writer prompt (frozen in `scripts/writerAb/oldWriterPrompt.ts`) with the new one across two writer models on one stored run's writer selection, proofreads each digest and writes a Markdown report: attributions per paragraph, words per sentence (average and p90), sentences with more than two numbers, spelling errors before and after the proofreading pass (es, en and ru) and the total cost. The report notes when the old prompt asked for another language than the one measured (it detects only ru and en, so on an `auto` language it may have asked for English or Russian). It makes live OpenRouter calls and opens the database read-only, so point `--db` at a copy. Where the chat models of that database are on the Claude subscription, the proofreading pass asks Claude instead ([#299](https://github.com/behindthestack-cc/digestgram/issues/299)).

```bash
npx tsx scripts/writer-ab.ts --db <copy.sqlite> [--run <id>] [--models a,b] [--out report.md]
```

## Project layout

```
config/config.yaml        all tunables
modules.mjs               the modules of src/server/ in their order and the files others may import (ADR 0012)
src/server/
  api.ts                  the server's app (Fastify): buildApp(), the list of all routes
  api/                    the routes of no module below, or of modules that may not import each other: setup, the chat models’ settings, projects, planner, walk topic, collections, names, deletion, runs, the start of a run, new selection, prompts
  http/                   app.ts: appWith(...routes), an app of any routes, with what every answer needs: no copy kept by the browser, a body that may be empty, errors as JSON; beside it what routes of several modules share
  <module>/routes.ts, <module>/*Routes.ts   the routes of a module lie beside the data they show: selections, analyses, questions, scopeCheck, export, combined, combine, changes, findingNews, comments, refresh
  db.ts                   the database module's front; the queries are in db/, one file per part; the module imports nothing above it (ADR 0011)
  config.ts, secrets.ts   YAML + env, secret resolution
  sqlite.ts               the SQLite connection: getDb, the read-only one for the scripts, and closing it when the server stops
  db/open.ts, db/convert.ts  opening the database (version check, the refusals and their messages) and converting it (backup, all or nothing)
  db/schema.ts            every table and index, what a new database is made from
  db/conversions.ts       the list of conversions, from version 6 on; empty for now
  db/refusal.ts, db/transactions.ts   the message of a refused database; transactions and sole use of the file
  db/newRun.ts            the one function that stores a new run
  db/projects.ts          the projects as they are stored: reading, creating, updating, the remembered choices
  db/mergedInfo.ts, db/combinedView.ts   what a merged collection says of its parts; a recorded combination and whether its sides are still there
  runs.ts, runs/          the record of a run, the same for every job: phases, counts, cost, events, cancel and end; imports no feature folder (ADR 0010)
  runNow.ts, thenRun.ts   “Run now” joined to what follows its walk; the chosen prompt, asked of the selection
  atStart.ts              what the start of the server does with the runs that a stopped one left
  projects.ts             the project: checks what a request sends to create or patch one, with one schema for both (ADR 0001)
  selections/             making a selection from another one: the preview, the cost estimate, reused answers, the prefilter replayed over a collection, the job
  analyses/               writing a digest from a selection, as a job
  combine/, combined/     merging collections; a selection from two others
  refresh/                repeating a collection with its selections, questions and digests
  changes/, findingNews/  what changed between two collections and what is new in the findings
  readers/                going through every post of a selection in parts, whatever for: the split, the limits, the requests side by side, finding a quote in its post
  questions/              asking a question of a selection: what the readers are told, checking their answer into findings, the job, the requests rebuilt from the snapshot; posts.ts is the one place for which posts a question reads, view.ts makes of a stored analysis what a page, a file or a request shows; mix.ts mixes a drawn order by the origins of a combination, madeFor.ts keeps what a selection from a way out was made for, toSelection.ts makes a selection from findings
  scopeCheck/             the scope check: the draw, the search, the second model's reading, the estimate, the result and the way out; ADR 0006
  comments/               fetching the comments under a selection’s posts (a port of its own, which joins nothing) and Jev’s judgement of them
  export/                 the ZIP of a result: CSV, Markdown, HTML and the method note
  version.ts              appVersion(): package.json's version; startupLine(host, port)
  snapshot.ts             the snapshot of a collection, a selection and a question: what shaped it, each value recorded, reconstructed or unknown
  telegram.ts             MTProto: auth, search, join, similar channels, posts
  llm.ts                  the chat gateway (OpenRouter, or Claude Code for a model on the subscription) and OpenRouter's decisions client
  structuredChat.ts       parseJsonReply and chatJson: JSON chat calls with repair rounds
  usage.ts                what a model call cost, and the cost an error carries when its attempts were paid for
  outputLimit.ts, writerLimit.ts   the room a model's answer gets, and the time for it
  planner.ts              the lookup and the seed suggestions
  interview.ts            the interview: runInterviewRound, the summary and answer validation
  sample.ts               the sample paragraph
  walkTopicSuggestion.ts, walkTopicCost.ts   the offer of a walk topic and what asking twice costs
  filter/                 which posts a criterion keeps; used by the pipeline, the selections and others
    prefilter.ts          stage 1
    jev.ts                stage 2
    secondReader.ts       the scope check's second model: several posts in one request, a yes or no for each
    brief.ts              the brief fields each stage sees (ADR 0002)
  models/                 mostOutput.ts, the most tokens a model writes; claudeCode.ts, the one way the app calls Claude Code;
                          roles.ts, which model each chat role is asked; usageStop.ts, what Claude Code said of the plan and what that holds back
  pipeline/
    digestTask.ts         stage 3: what a digest’s reader is asked, and what code makes of its answer
    expansionGate.ts      the expansion gate: judgeLevel decides which channels get expanded
    digestCorpus.ts       digest corpus selection: selectDigestCorpus, behind a filter port and a reporter
    walk.ts               the walk: walkBubble reads a bubble level by level behind a three-operation Telegram port
    walkTopic.ts          whether the walk asks Jev something else than the criteria do
    criteriaSelection.ts  the second question of a run with a walk topic of its own
    mtprotoTelegram.ts    the MTProto adapter for that port, a thin layer over telegram.ts
    writer.ts             stage 4
    quotes.ts             the quotes of a digest, checked against their posts
    proofread.ts          the proofreading pass after the writer and its guard
    renderer.ts           document → HTML
    digest.ts             from a selection's posts to a stored digest, for "Run now" and "Write digest"
    replay.ts             replayWriterInput: a stored run's writer input, for the diagnostic scripts
    runPlan.ts            what shapes a new run, read once from the project and the config, and its snapshots
    walkLedger.ts         what the record of a walk holds beyond any run's: its channels, levels and posts kept
    runWalk.ts            the job of a walk, of “Run now” and of a refresh alike
    run.ts                the walk of “Run now”: the window, the walk, the second question, then what follows or the digest
    lookback.ts           the bounds of a lookback, of a project and of one run
src/shared/               types and rules that the server and the pages use alike, such as search spelling, comparing texts for being the same, warnings and reasons; subscription.ts, what a model on the Claude subscription is called and what it takes
src/client/               React UI (setup wizard, project wizard, live run, digest reader); AppVersion.tsx is the navigation sidebar's version footer, DigestVersion.tsx the digest sidebar's version row. Only main.tsx imports App.tsx, and nothing outside pages/ but App.tsx imports from pages/
  navigation/route.ts     the addresses: Route, parseHash, navigate
  appState.ts             the app's state that pages and parts read: useApp
  runs/follow.ts          asks again how a run, a question, a refresh, a scope check or a comment set stands, also after a failure, and never lets a late answer replace a newer one
CHANGELOG.md              what changed in each release (Keep a Changelog)
docs/agents/releasing.md  the release procedure for agents
tests/                    unit tests + a full pipeline integration test with mocks
  comments/, questions/, scopeCheck/   the tests of these modules, one file per topic
  recorded/               frozen: what 0.3.1 and 0.5.0 answered on their frozen databases, compared by recorded.test.ts and recorded.0.5.0.test.ts, and what 0.3.1 printed at its start
  fixtures/               frozen/ (databases of version 6, with invented data, as SQL: what 0.9.0 makes of those that 0.3.1, 0.4.0 and 0.5.0 left), stored-snapshots.json (the snapshots that 0.6.0 to 0.8.0 stored, one of each shape), days-0.6.0-requests.json and writerAb050/ (what earlier releases sent and wrote), bubble.ts (the shared bubble with its Telegram and model fakes), memoryBubble.ts (the in-memory bubble for the walk's unit tests), staged.ts and scopeApp.ts (set up whole cases for tests), real-projects.json (the two real local project rows, exactly as stored)
  helpers/                shared test helpers (appOf.ts: the app of a test, with only the routes it names; wholeApp.ts: the app with all routes, for rules about every route; frozenDb.ts: builds a frozen database; databaseShape.ts: the shape of a database, to compare two; v0Database.ts: the smallest database of version 0, for the refusals; hangingConversion.ts: a conversion that a test kills in the middle; storedRows.ts: the SQL with which tests read stored channels, posts and verdicts; serverProcess.ts and the preload*.ts files: the real server as a process, with fakes loaded first; runLedgerOracle.ts: the run ledger oracle's scenarios and normalisation; runRecord.ts: the recorder of the run record oracle; walkOracle.ts: the walk oracle's scenarios and recorder; claudeStandIn.ts and claude-stand-in.cjs: a program that stands in for `claude`, so that no test asks a real model; structuredChatOracle.ts: the structured chat oracle's fetch recorder, reply builders, console capture and normalisation; realProjectsOracle.ts: the real-projects oracles' throwaway config, project loader, fixed posts and golden comparison)
  golden/                 the frozen golden oracles: the expansion gate's scenario files at its root, golden/digest-readers/ for the requests to a digest's readers and writer, golden/digest-readers-run/ for the run stats and events of the same runs, golden/run-ledger/ for the run row, golden/run-record/ for the row and events of every kind of run, golden/walk/ for the walk's Telegram calls, golden/structured-chat/ for the structured chat call sites, golden/real-projects/ for the two real projects' Jev request, filter prompts, writer input and prompts and the gateway request bodies
scripts/                  typecheck.mjs, check-modules.mjs and check-lists.mjs (what `npm run typecheck` runs), test-changed.mjs (`npm run test:changed`), mistakes.ts and mistakes/ (`npm run mistakes`, see “Deliberate mistakes”), probe and replay diagnostics, record-answers.ts (writes down what the app answers on a database, to compare two versions), capture-golden.ts (captures all golden sets), writer-ab.ts (the writer A/B script: old vs new prompt, two models, proofread, Markdown report; needs live OpenRouter calls and reads `--db` read-only, so point it at a copy), writerAb/ (the frozen old writer prompt and the script's metrics), jev-languages.ts (measures how well the decision model judges posts in one language; live OpenRouter calls, `--db` read-only, results in docs/research/jev-languages.md), jevLanguages/ (its sample, questions, metrics and report), comment-judgement.ts (how often Jev and a strong model agree about stored comments; live OpenRouter calls, results in docs/research/comment-judgement.md), commentJudgement/ (its sample, requests and report), digest-ab.ts (the digest of release 0.5.0 beside today's), cheap-judge.ts and cheapJudge/ (a cheaper model beside Jev on the same posts), scope-check.ts and scopeMeasure/ (how the scope check does on real posts; results in docs/research/scope-check.md)
```

## Tests

```bash
npm test
npm run typecheck
npm run lint                           # the linter alone
npx vitest run tests/walk.test.ts      # one file
npm run test:changed                   # the tests a change can affect
```

`npm run test:changed` takes the files that differ from `origin/main` (or those you name after `--`) and runs the tests that import them, that start Node as a process when the server, `src/shared/` or `scripts/` changed, that read a folder of sources they lie in, or that name a changed stored file or its folder. Above a quarter of all tests it runs nothing, says so and ends with an error (`-- --anyway` runs them, `-- --list` only names them). It can't see a test that reaches a file only through the app's code, such as `config.yaml`, nor what touches every test without an import: `package-lock.json`, the `tsconfig` files, and what `vite.config.ts` and the tests' setup files import. Of a deleted source file it can't tell who imported it.

**Where a test lies.** The tests of comments, questions and the scope check lie in `tests/comments/`, `tests/questions/` and `tests/scopeCheck/`, one file per topic: look there for the test of a rule before writing another. All others lie in `tests/`, also those that concern several modules. What the scope check does with comments is in its folder; what questions do with them is in theirs and in `tests/`.

GitHub runs the tests, the types and the build on every push of a branch (`.github/workflows/checks.yml`).

`npm run typecheck` runs `tsc` and is also red for:

- **an import against the order of the modules** (`modules.mjs`, ADR 0012), the rules of the database module (ADR 0011) or those of the client. It names both files and what to do instead. Also for a file of routes that `api.ts` doesn't name.
- **a lint problem** in `src/` or `tests/`, found by oxlint (`.oxlintrc.json`). `npm run lint` runs it alone.
- **unused code**, found by knip (`knip.json`): a file, an export or a type that nothing imports, and a package that nothing uses.
- **a list of old problems that got longer.**

**The lists of old problems.** What oxlint and knip found when they were added doesn't fail. It is on `oxlint-suppressions.json`, counted per file and rule, and on `.knip-suppressions.json`, by name. Both lists may only get shorter: `scripts/check-lists.mjs` is red when a rule has more on a list than on `main`, or than at a commit you name (`node scripts/check-lists.mjs <commit>`). If `main` got a shorter list since your branch started, merge it in.

| | oxlint | knip |
|---|---|---|
| After fixing an old problem or deleting its file, take it off the list | `npm run lint -- --prune-suppressions` | `npx knip --prune-suppressions` |
| After moving a file on the list, or a merge conflict in it, delete the list and write it again; never merge it by hand | `npm run lint -- --suppress-all` | `npx knip --suppress-all` |

A list written again also holds any new problem of yours. The check of the lists then names it.

**What knip needs to know.** A file that is started or loaded by its name has to be an `entry` in `knip.json`; the tests and what lies directly in `scripts/` are entries already. Of a file that some code loads as a whole, such as `src/server/util.ts`, every export counts as used, so knip can't see what is unused there.

On your machine, all test runs share one limit, also those of other checkouts: a run takes one of 4 places and at most 2 processes, and `npm test` takes all 4 places and as many processes as vitest likes. A run that finds no place says so and waits. `tests/helpers/places.ts` does this for every command that starts vitest, so `VITEST_MAX_FORKS` has no effect.

The pause of 250 ms after each channel takes no time in the tests; `tests/pause.api.test.ts` checks that the app really waits.

`tests/recorded.test.ts` compares the app's answers on the frozen database of 0.3.1, as 0.9.0 converted it, with the recorded ones in `tests/recorded/`, and `tests/recorded.0.5.0.test.ts` does the same for 0.5.0. Never record the answers again to make a test pass. `tests/interrupted.test.ts` stops a real server in the middle of a run and starts it again. `tests/selections.test.ts`, `tests/analyses.test.ts` and `tests/finished.test.ts` cover the database module: several selections and analyses beside each other, and finished ones that refuse every write. `tests/snapshots.test.ts` rebuilds a run's walk settings and Jev requests from its snapshots; `tests/snapshotVersions.test.ts` reads the snapshots that earlier releases stored.
`tests/run.integration.test.ts` runs the whole pipeline against mocked Telegram and model
responses and asserts the walk, the gate, the funnel, the cost ledger and the stored digest.
`tests/run.golden.test.ts` replays the same walk against the frozen oracle in `tests/golden/`.
`tests/digestReaders.golden.test.ts` records every outbound chat call, what the readers stored of each post and the digest row per scenario against the frozen goldens in `tests/golden/digest-readers/`, and `tests/digestReaders.run.golden.test.ts` the run stats and events in `tests/golden/digest-readers-run/`. `tests/digestCorpus.test.ts` covers `selectDigestCorpus` on its own with a stub filter port and no database (stage decision, fallback, budget, caps, reporter calls). `tests/replay.test.ts` checks that the replay rebuilds the writer call of a run. `tests/expansionGate.test.ts` covers the gate on its own. `tests/api.test.ts` covers the HTTP layer (bodyless POSTs, malformed JSON, status codes).
`tests/run.ledger.golden.test.ts` replays the run scenarios (the full walk, cancel requests at each stage, expansion refused, a failing writer or render) and records the run row phase by phase, the channel rows and the event stream against the frozen goldens in `tests/golden/run-ledger/`; `tests/run.ledger.render.golden.test.ts` does the same for the one scenario with a failing digest renderer (its own file because the mock is per file). `tests/runRecord.golden.test.ts` records the row and the events of every other kind of run, word for word, as the database gets them (by temporary triggers, recorder in `tests/helpers/runRecord.ts`) against the frozen goldens in `tests/golden/run-record/`; capture them with `CAPTURE_GOLDEN=1 npx vitest run tests/runRecord.golden.test.ts`, only when the record is meant to change. `tests/walk.golden.test.ts` replays 13 walk scenarios (seeds, failures, caps, already-read and already-queued candidates) and records the ordered log of Telegram calls and pauses, the run row, events, channel rows, stored posts with their prefilter and Jev verdicts and the bubble edges in insertion order against the frozen goldens in `tests/golden/walk/` (recorder in `tests/helpers/walkOracle.ts`). `tests/walk.test.ts` covers `walkBubble` on its own, one small bubble at a time, with no module mocks: it runs on the in-memory bubble (`tests/fixtures/memoryBubble.ts`, a set of channels with their posts and similar channels that implements the Telegram port and records every port call in order), the real run ledger on the temporary SQLite, a stub `classify` and a recording `pause`. It covers breadth-first order, diamonds and cycles, depth 0 and the depth limit, the gate, the three expansion refusals, the channel cap, seeds, failed reads, the 250 ms pauses, the prefilter's hand-off to `classify` and cancel requests. `tests/structuredChat.golden.test.ts` calls the structured chat call sites through their public functions: the lookup (`lookupBubble`), the interview's round and summary (`runInterviewRound`, in the suites `round`, `round-followup`, `round-localized`, `summary`, `summary-correction` and `summary-fallback`), `suggestSeeds`, one reader request and `writeDigest`, against the real model gateway with a stubbed `fetch`, one upstream reply per case (valid, fenced, in prose, malformed, schema-breaking, no JSON, empty, HTTP 500 then success, HTTP 400; `round-localized`, `summary-correction` and `summary-fallback` run two cases each) plus the writer's reply sequences, and records the ordered requests, the result or exact error and the console lines against the frozen goldens in `tests/golden/structured-chat/` (recorder in `tests/helpers/structuredChatOracle.ts`). `tests/structuredChat.test.ts` covers `parseJsonReply` and `chatJson` on their own against a mocked gateway `chat` (failure kinds, normalise-before-validate, `json: true`, repair sequencing, summed usage, last model, `repaired`, errors escaping as the same object with the cost of the answers before them). `tests/run.failedCalls.test.ts` checks that a run is charged for writer, filter and proofreading calls that failed after paid attempts. `tests/largeRun.test.ts` runs a bubble of about 7,000 posts whose best posts are the oldest and checks that none is lost: not for the writer, not among the digest's sources, not in the replay.
`tests/realProjects.oracle.test.ts`, `tests/writer.oracle.test.ts` and `tests/gateway.oracle.test.ts` pin the behaviour for the two real local projects ("AI и технологии (live check)" and "PHP news", rows in `tests/fixtures/real-projects.json`, taken from a copy of the database and read back through the database module) against the frozen goldens in `tests/golden/real-projects/` (loader and golden comparison in `tests/helpers/realProjectsOracle.ts`): Jev's request for a fixed batch of posts, a digest reader's system and user prompts and the writer input (the test's frozen mirror of the input the run built before #44, which is no longer what the writer receives, and the input `buildWriterInput` builds since) and the live writer prompts (captured at the mocked gateway), and the exact request bodies `chat` and `chatJson` send without web search. `scripts/writerAb/oldWriterPrompt.ts` is the frozen old writer prompt and topic pair for the writer A/B script; its output for both projects is pinned too (`writer-old-prompt.*`) and never re-recorded. `scripts/digest-ab.ts` writes the digest of release 0.5.0 (kept in `scripts/writerAb/old050/`) and today's from the same posts of a copy of a database, with `--list` to find a selection and `--limit` in USD; `--new-only` puts only new ones beside the newest stored digest, and `--relevance` with `--signal` compares a stricter selection made from the stored answers. A missing golden fails; only `scripts/capture-golden.ts` writes one.

**Conversions of the database.** There are none right now: this version opens only databases of version 6, and the list in `conversions.ts` is empty. How a conversion runs is tested once, for all versions, in `tests/start.database.test.ts`, with made-up conversions: the backup before it, all or nothing, going back after a failure or a kill, no second conversion, the refusals, sole use of the file, and that 0.3.x stops on a converted database. "A new database has the shape of the frozen one" runs the list on the frozen databases of version 6 and compares every row, and the shape with that of a new database. A new version takes part in all of this by being in the list. `tests/recorded-start.test.ts` starts the real server on a new and on an existing data directory.

What a single conversion does with old rows is a test of its own. A change that adds a database version brings one, of its own step only, on a few rows that matter to that step: made in the test, on the version before. It is removed once the installs are converted, because a released conversion is never edited. No release needs a frozen database of its own. Where a new version of a snapshot or another stored value comes, a test reads the old one too: rows stay as they were written.

`tests/projects.test.ts` and `tests/projects.routes.test.ts` are the project oracle, captured from the code before the project module was extracted. What they expect of the projects has not changed since; the delete cascade was extended to collections, selections and analyses. They reach the code only through the database facade (`src/server/db.ts`) and HTTP. `tests/projects.test.ts` runs on a temporary SQLite and pins the fallbacks for a brief, settings or seeds column that is empty or does not parse (an empty brief, depth 1 / 72 hours / 100 posts / 60 channels / 12 similar / language `auto`, no seeds, and a parsable partial object read back as stored), the list's `runCount` and `digestCount`, the `createProject` and `getProject` round trip, and the delete cascade (runs with their events, collections, selections, analyses and digests). `tests/projects.routes.test.ts` drives an app of the project routes with `app.inject` on a temporary database and config and pins `POST /api/projects` (the 201 body and its defaults, and the 400 `{ error }` and exact message for each refusal), both GETs with the 404, `DELETE`, and the valid-body `PATCH` cases (a full `settings`, `name`, `brief` or `seeds` read back through GET, an unknown id answers 404), including the byte-identical check: a project created in the wizard's shape, then the full-settings PATCH the Project page sends, with the exact response body and the exact stored `settings_json` string. Generated ids and timestamps are checked by shape, never by value.

`tests/projects.patch.test.ts` pins the validated `PATCH /api/projects/:id` through an app of the project routes and `app.inject` on a temporary database and config. The rule (ADR 0001): each of `name`, `brief`, `seeds` and `settings` that is sent is validated as on create and replaces the stored value whole, with no deep merge; a field sent as `null`, partial settings, `seeds: []`, an out-of-range value, and a null, string, array or missing body are a 400 `{ error }` with the zod message and leave the row unchanged; an unknown id is a 404 whatever the body; `{}` is a 200 that only bumps `updatedAt`; and the six accepted changes to stored values (trimmed name, defaulted brief fields, stripped unknown keys, `null` participants, language `auto`, schema key order). It also pins the brief saves of the Project page's editor: a whole new-shape brief reloads equal to what was saved, a legacy brief is saved in the new shape (exclusions become filter rules, no `exclusions` key written), and blank list items are dropped.

The version work (spec #32) adds these tests. `tests/version.test.ts` covers `appVersion()` (it returns `package.json`'s version whatever the working directory) and the startup line (version, host and port). `tests/telegram.options.test.ts` checks that the Telegram client options report the app version and keep the device model. `tests/api.test.ts` covers `GET /api/version`. `tests/versionStamp.old-rows.test.ts` reads run and digest rows stored without `appVersion` through the temporary SQLite and checks the field is absent and the rest unchanged; `tests/run.integration.test.ts` asserts that a new run and its digest are stored with the real version. The golden oracles replace the version with a placeholder, so a version bump never needs a recapture. `tests/appVersion.render.test.tsx` and `tests/digestVersion.render.test.tsx` are the first client render tests: they render the sidebar footer and the digest sidebar's version row with `react-dom/server` in node, without a document, including the absent-version cases (nothing rendered, no placeholder). Most client tests work like that. Where effects, clicks or a page whose address changes matter, a test begins with `// @vitest-environment happy-dom` and mounts the page with `tests/helpers/mounted.tsx`.

## Deliberate mistakes

A test run that stays green doesn't say what it would miss. So a tool, Stryker, puts small mistakes into a copy of the code, such as `>` instead of `>=`, and runs the tests against each of them.

```bash
npm run mistakes -- run <module> [source files]   # on GitHub, for example `run comments`; saves a result
npm run mistakes -- list <result>                 # what no test noticed, and which tests notice the same
npm run mistakes -- compare <first> <second>      # red when a mistake noticed before isn't noticed any more
npm run mistakes -- new-tests <commit>            # on this machine, for the reviewer of a ticket: see below
```

**A run** of a whole module took 20 to 40 minutes, on at most 12 machines. Only one goes at a time, the next one waits. It needs `gh` and a clean working tree. It pushes your last commit as a tag `mistakes/<module>/…`, **which makes the commit public**, and removes the tag again. The result lies under your temporary folder, or under `--out <folder>`. Ctrl-C also cancels the run on GitHub, or says how to when it can't; when the command fails by itself, the run goes on and it says how to cancel it. A run ends at the first part that fails, and says what was red with a link to the log.

**What it tries:** one mistake per line. `comments` gets every kind, the other modules only comparisons and and/or; texts and object literals are never changed. It doesn't see tests that only start the app as a process of its own (`comments/stopped`, `interrupted`, `start.database`, `recorded-start`), nor what `recorded` reads in the process it starts.

**Reading a result:**

- After a timeout, or when the setup of a test file breaks, no test is named. `list` says for how many mistakes that holds: such a test may protect more than its number says.
- Some tests are red when they run alone, without any mistake. A mistake that only such tests noticed counts only if their whole files are red with it, too. `list` marks those it found; others may stand there unmarked, because not every test is tried alone.
- A test that fails now and then can make a mistake look noticed once. The result names the tests that were red once without any mistake.
- `compare` can't match every mistake after the code changed. Its last line says how many are left to check by hand, also when it is green.
- To check a mistake by hand, make the change in the source file, run `npx vitest run <test file>` a few times with the test that noticed it, and take the change back with `git checkout <source file>`.

### New tests that add nothing

For the reviewer of a ticket with more than 30 new tests. `npm run mistakes -- new-tests <commit>`, with the commit the ticket started from, lists the new tests whose mistakes are all noticed by another test too, beside those others. With 30 new tests or fewer (a row of a table counts as one) it says so and ends; `--all` runs it all the same.

**Reading the list.** It names tests to read, not to delete: which tests stay is decided by `docs/coding-standards.md`. In a trial only about 3 of 34 could go, so keep a test unless it checks the same as those named with it.

**How it runs.** On this machine, in one of the places for test runs. It changes no file and needs no `gh`. It puts one mistake into each changed line of `src` and runs the test files that the ticket added or changed.

**Time.** After 5 minutes, or `--minutes <n>`, it lists what it has and names the changed places it didn't try. In trials that was enough for a ticket with 60 new tests, but not for one with 41 whose changed lines run in long loops, nor for one with 104.

**What it can't judge** is listed too: tests that no mistake reached or that noticed none, tests that a timeout or a broken setup may hide, and changed lines without a mistake. It compares only the ticket's own test files, and doesn't see a test that only starts the app as a process of its own.

**Exit.** 0, whatever it finds. 2 when it couldn't judge anything, such as when a test of the ticket is red, or when the first run of the tests already took longer than the time it has: then give it longer or read the tests by hand.

## Live smoke probe

With `.env` filled in and a completed Telegram login, this checks every external integration
against the real services and prints real numbers — resolve, describe, read posts, prefilter,
similar channels, and one real Jev batch with its cost:

```bash
npm run probe                      # defaults to @DeepTechNET
npm run probe -- neurosphera       # any public channel
```

It uses the same session and configuration as the app, so it also tells you whether the
Telegram session is still valid.

`scripts/capture-golden.ts` runs the thirteen golden test files in capture mode (the walk, run, run-ledger, run-record, digest-readers, structured-chat, real-projects, brief-routing, writer and gateway oracle suites) and rewrites these golden sets: the expansion gate (the scenario files at the root of `tests/golden/`), the digest's readers (`tests/golden/digest-readers/`, plus `digest-readers-run/` for their run stats and events), the run ledger (`tests/golden/run-ledger/`), the record of every kind of run (`tests/golden/run-record/`), the walk (`tests/golden/walk/`), the structured chat call sites (`tests/golden/structured-chat/`) and the real-projects oracles (`tests/golden/real-projects/`, which include the writer's system prompt per digest language, `writer-system.<code>.txt`, from `tests/writer.language.test.ts`, and the `*.new-shape.json` goldens of the brief-routed input and prompts); run it only deliberately,
when the pinned behaviour is meant to change.

Two more diagnostics replay a stored run without re-crawling. They replay the run's writer input
(`replayWriterInput` in `src/server/pipeline/replay.ts`): the same posts, order, importance, gists,
truncation and channel list the run sent, from its stored filter verdicts. Values the run did not
store are reconstructed (window, project fields, language, effort, selection settings) and printed
with their source (digest meta, run stats, current project, current config). The effort argument
of `verify-writer` wins over a Settings override:

```bash
npx tsx scripts/verify-writer.ts <runId> [minimal|low|medium|high]   # writer only, with timing and cost
npx tsx scripts/diagnose-reasoning.ts <runId> [posts]                # compare reasoning settings
npx tsx scripts/writer-ab.ts --db <copy.sqlite> [--run <id>] [--models a,b] [--out report.md]   # writer A/B
npx tsx scripts/jev-languages.ts --db <copy.sqlite> --language fa --out <folder> [--estimate]             # how well Jev judges a language
npx tsx scripts/comment-judgement.ts --in <sample.jsonl> --out <folder> [--estimate]                       # how often Jev and a strong model agree about comments
```

## Notes and limits

- Telegram's API terms ask that data not be used to train AI models; this app only reads
  public channels to write digests for you.
- The app joins no channel unless `telegram.joinPublicChannels` is on, and never posts. With it on,
  it joins a public channel only where Telegram asks for a membership to name its similar channels;
  `telegram.maxJoinsPerRun` caps those joins per run.
- Using a Claude subscription was not tried on Windows. Digestgram starts a program named `claude` without a
  shell, so a Claude Code installed with npm, which is a script there, may be shown as **Not installed**.
- `FLOOD_WAIT` errors are retried up to `telegram.floodWaitMaxSeconds`; beyond that the run
  stops with a clear message instead of hammering the API.
