# Digestgram

Digestgram writes digests of a Telegram channel bubble by walking Telegram's similar-channels graph and filtering posts at every step.

## Language

### The project

**Project**:
One investigation: its collections, with the selections and analyses made from them. Everything in a project can be combined.
_Avoid_: workspace, feed, bubble (a project can hold collections from several bubbles)

**Brief**:
A project's statement of what it is about: description, interview answers, keywords, topic statement, coverage, sections, filter rules and source note. Everything in it except the description, the answers and the keywords is written in the digest language.
_Avoid_: prompt, topic (the topic statement is one part of the brief)

**Topic statement**:
One sentence of the brief, in the digest language, saying what the digest is about.
_Avoid_: topic (alone), topic draft

**Coverage**:
The brief's ranked list of topics the digest should cover, most important first. Five or fewer is recommended; more is allowed.
_Avoid_: scope, topics

**Section**:
A heading the digest is organised under. The brief lists three to five of them, in order and in the digest language.
_Avoid_: block (a section holds blocks), chapter

**Filter rule**:
A condition under which Jev drops a post and a digest’s readers rate it least important, phrased as "Drop posts that …". The writer never sees it.
_Avoid_: exclusion (the earlier name for the same idea, not phrased so a filter can act on it)

**Source note**:
One or two sentences of fact about who a project's channels are, such as their stance. It is never a writing instruction.
_Avoid_: voice note, style note

**Keywords**:
The Telegram search terms the planner finds a project's channels with, in the language the channels post in.
_Avoid_: tags

**Project settings**:
A project's own values for its next run: walk depth, lookback, posts per channel, the channel and similar-channel caps, digest language and model effort.
_Avoid_: walk settings (the UI's heading, but language and effort are not part of the walk), config (that is the app-wide file)

**Digest language**:
The one language a project's digest and its brief are written in, kept in its project settings. "auto" means it is detected from the writer selection.
_Avoid_: output language, locale

**Lookback**:
How far back a project's runs read posts unless a run is given its own.
_Avoid_: time window (it is never part of the brief), period

### The dataset

**Collection**:
The channels a walk reached and every post it read there, kept or not, frozen as they were read. A merge of collections makes one too, and a refresh. One collection can have many selections.
_Avoid_: dataset (alone, it is ambiguous with a selection), crawl, corpus

**Merged collection**:
A collection made from two or more collections of one project, its parts, and not by a walk. It holds each post once, with the later reading of it, and remembers which parts had it. The parts stay as they are, and can be deleted without changing it.
_Avoid_: combined collection, union, combined selection (that is made of selections)

**Part**:
One of the collections a merged collection was made from. A post can be in several parts and is held once.
_Avoid_: side (that is a selection in a combined selection), reading part

**Short name**:
The name under which a part or a side stands beside posts, findings and counts. The user types it, the app suggests it, and no two of one merge or combination are alike.
_Avoid_: label, alias

**Walk topic**:
The broad topic that decides which channels a walk explores: a topic statement and coverage, without filter rules. It shapes the collection, not which of its posts are used. A project has one of its own only where it asks Jev something else than the brief does; otherwise the criteria are used for both.
_Avoid_: selection criteria (those are narrower and can change without a new walk)

**Selection**:
One filtering of a collection: the posts that met its selection criteria. Changing the criteria makes a new selection next to the old one; it never overwrites it. A selection chosen from findings has no criteria: it keeps the posts that the chosen findings of an analysis came from.
_Avoid_: writer selection (the few posts the writer reads), filter result

**Selection criteria**:
What a selection asks of each post, with its thresholds. They start as a copy of the walk topic and can be narrowed for each question.
_Avoid_: walk topic, filter prompt

**Snapshot**:
What shaped a collection or a selection, kept with it from the moment it is made: its topic or criteria, settings, thresholds and model. Each value is marked as recorded, reconstructed or unknown, because runs from before 0.4.0 didn't store all of them.
_Avoid_: project settings (those can change afterwards), backup

**Analysis**:
One prompt run on one selection, with its result. A selection can have many analyses. One that isn't the digest is a **question** on the pages.
_Avoid_: query, report

**Scope check**:
A measurement of whether a question fits a selection, made before the analysis: random samples of the selected and the left-out posts are asked the question for the posts, and code estimates how many matching posts each group has, with a range. It looks at posts, never at their comments. A question's check starts by itself unless switched off. A digest's check is of its selection's criteria, asked as the question, and waits for a button unless the user says otherwise. No check changes anything or holds anything up.
_Avoid_: coverage check (coverage is the brief's list of topics), validation, brief check (that one reads the brief, not the posts)

**Search words**:
The words and parts of words a scope check looks for in all posts of the collection, suggested by the cheap reader model or written by the user. Left-out posts that hold one are the check's **matches by search**; they are counted apart from the random sample.
_Avoid_: keywords (those find a project's channels)

**Second model**:
The chat model that reads, after Jev, a random draw of the posts of a scope check by how sure Jev was, so that Jev's misses and wrong answers are allowed for. It is often wrong about a single post; what it counts is used, not what it says of one.
_Avoid_: stronger model, confirmed (nothing it says is certain), reader (those of an analysis)

**Question for the posts**:
The one yes-or-no sentence a scope check asks about each post, made from the analysis's question and what its columns ask for. The user can change it.
_Avoid_: selection criteria (those filter a selection)

**Left out**:
Said of a post that passed the prefilter and that the selection didn't keep, also one that Jev gave no answer for. Posts that the prefilter dropped, near-duplicates and posts without text are neither: they are **not sampled**.
_Avoid_: rejected, dropped (that is the prefilter's)

**Matching**:
Said of a post that helps to answer the question of a scope check: the second model says so, or, where it didn't read the post, Jev's probability is at least one half.
_Avoid_: relevant (that is said of a post and the selection criteria)

**Judged by hand**:
Said of a left-out post of a scope check that a person has called **matters** or **doesn't matter**. The answer takes the place of the second model's, for this check and later ones of the same question; the result is worked out again and no model is asked.
_Avoid_: confirmed (nothing a model said is)

**Result** (of a scope check):
One of **fits**, **may miss some**, **made for something else** and **too little**, decided by code from the ranges. **Not sure** is said where the range covers more than one; with three or more left the check says that it **can't tell**, and gives no share; **not measured** where too few posts got an answer.
_Avoid_: verdict (that is Jev's or a digest's filter's), score

**Way out**:
The one button beside a result that opens a filled-in form: lower thresholds, a wider or narrower selection, or a new collection. Opening it asks, makes and saves nothing.
_Avoid_: fix, repair

**Unclear**:
Said of a post about which Jev's probability is neither clearly yes nor clearly no, so that the second model reads it.
_Avoid_: unsure (that is the check's result and a stance of a comment)

**Marked day**:
A full day in a column that code compared with the post, or comment, it is from and found not to fit. The day stays as the model wrote it; it doesn't reach a written answer. An unmarked day isn't confirmed.
_Avoid_: wrong date, corrected date

**Digest**:
A kind of analysis that sums up a selection as a readable document with its sources. It is one kind among several, not the purpose of a project.
_Avoid_: report, summary

**Origin**:
The collection or selection a post came from, kept as a label on the post when several are combined, so an analysis can compare them. In a merged collection it is the short name of each part that had the post, in a combined selection that of each side that kept it; a post can have several, and counts under each, or none. It is worked out by code and belongs to a post, never to a commenter. A question can be asked with the origins hidden from the models.
_Avoid_: source (that is the post a finding or digest cites), made from (that is said of results, not of posts)

**Made from**:
Said of a selection or an analysis that started from an earlier result: a selection from another one or from chosen findings, a question about cited posts. It stays, and says so, when the earlier one is deleted.
_Avoid_: origin (that is a post's label), parent

**Combined selection**:
A selection made from two others: the posts in either, in both, or in the first but not the second of what each kept, or one group of their comparison. It has no criteria or thresholds of its own; it says what was combined and keeps what each of the two said of every post, also after they are deleted.
_Avoid_: merge (alone, it is ambiguous with merging collections)

**Side**:
One of the two selections a combined selection was made from, under its short name. A post's origin there is each side that kept it.
_Avoid_: part (that is a collection in a merged collection), input

**Taken by a repeat**:
Said of a post of a merged collection that the prefilter left out as the same text as a post that only another origin has. It is counted for each origin, so that a side doesn't look quieter than it was.
_Avoid_: duplicate (alone, it says nothing of whose text remained)

**Refresh**:
Repeating a collection as a new one, with its own recorded settings: its walk (or, for the same channels, a reading of the channels it read before), then the selections and analyses you chose. Nothing that is already known is paid for again, and the old collection stays as it was.
_Avoid_: update (the old collection stays as it was), rerun

**Line**:
What one collection, selection or analysis and its refreshes make together, the newest first. Each remembers what it is a refresh of, also after that was deleted.
_Avoid_: history, version chain

**What changed**:
The comparison of two collections of a line. A post is **new** (published after the earlier reading of its channel, and only the later one has it), **edited** (both have it and its text differs), **no longer returned by Telegram** (published before the earlier reading, in the time and channel both covered, and only the earlier one has it), **unchanged** or not comparable. It also says which channels were read both times. The earlier reading always stands first. Comments aren't compared one by one.
_Avoid_: diff, deleted post (the app can't know why Telegram no longer returns it)

**Covered**:
What one reading could have seen of a channel: from the start of its time window to when the channel was read, but only as far back as it really read. A walk records whether it reached the start of the window or was cut by its limit.
_Avoid_: searched, complete

**Not comparable**:
A post that only one of two readings has, where the other couldn't have seen it or nobody knows. It is counted with its reason and is never a change.
_Avoid_: missing, unknown post

**What is new**:
Said of a repeated analysis: every finding of it and of an earlier one of its line in one group, decided by code. **Known** (the same finding: same post or comment, same fixed values, overlapping quotes), **known, its post edited since**, **new** (from a new or edited post, or one kept only now), **gone** (its post outside the window, not kept, no longer returned, or edited), **read differently**, or **can't be compared**. In an edited post two findings aren't the same where a number in one quote stands nowhere in the other version of the text: the old one is gone and the new one new. Two analyses with another question, other columns or another language aren't compared.
_Avoid_: deleted finding, changed finding

**Read differently**:
Said of a finding on one side only, although its words were in the post both times and the post was read twice. A model reads otherwise each time, so it is never new or gone.
_Avoid_: false news, lost finding

**Change answer**:
The written answer to what changed, made from the stored findings of two analyses without reading a post again, with the app's numbers for before and now under each statement. It is kept beside the analysis' answer, also after the earlier analysis is deleted.
_Avoid_: delta report, changelog

**Taken-over finding**:
A finding of a refreshed analysis that was copied from the analysis before it, because the post's text and what the reader is asked are unchanged. It says from which analysis it comes and when the post was read.
_Avoid_: cached finding, imported finding

**Saved prompt**:
A question with its columns and its settings, kept for reuse in any project. A user's own is saved; the digest is one of the prompts supplied with the app.
_Avoid_: template, preset

**Supplied prompt**:
A prompt that comes with the app and is improved with it. The user changes a copy.
_Avoid_: built-in template, default prompt

**Wording**:
The text of a supplied prompt as one version of the app has it. It has a number, and a result names the prompt and that number. (A finding's "wording corrected" is about its quote, see Corrected quote.)
_Avoid_: revision, version (that is the app's or the database's)

**Column**:
One piece of information a prompt asks for in every finding, such as the group or its position.
_Avoid_: field (that is a part of the brief)

**Trial**:
A question tried on a few posts of a selection, to judge it before paying for the full run. It is not an analysis: it has no written answer, isn't listed with the results and can't be cited.
_Avoid_: sample paragraph (that one judges the brief), preview

**Method note**:
The part of an export that says how a result was made: seeds, dates, criteria, models, the posts left at each stage, and what was unverified, excluded or not read.
_Avoid_: colophon, metadata

**Finding**:
One row of an analysis's result table, tied to the post it came from, or to the comment under a post it came from. The analysis's written answer is based on its findings.
_Avoid_: result (that is the whole analysis), fact

**Excluded finding**:
A finding that the user took out by hand. While it is excluded it isn't counted and isn't sent to the reconciler. The mark is kept beside it with its time and reason, and can be taken back. An answer already written stays as it was.
_Avoid_: deleted, hidden, rejected

**Verified finding**:
A finding whose quote the code found in its post: word for word, or (a **corrected quote**) differing in form alone. Only verified, not excluded findings reach the written answer.
_Avoid_: true finding, confirmed (the code checks the words, not the claim)

**Entry**:
One post in full with some of its comments, as a reader is given it. A post whose comments don't fit in one entry has several; it is counted once and is read only when all of them were.
_Avoid_: chunk, piece

**Reading part**:
One piece of a selection that one request to a reader reads: whole posts or entries, up to a number of characters. Failed or unread ones can be read again. Where the pages speak of a question's or a digest's reading, they call it a part.
_Avoid_: batch, chunk, part (alone, outside a reading: that is a collection in a merged one)

**Digest length**:
Short, medium or long: what decides a digest's words, how many posts the writer gets in full and how much it may write. The project keeps the last choice.
_Avoid_: detail level, fidelity

**Digest instructions**:
The writer's editable text of a project's digest, on style and structure. The output form, the rules for citing posts and the length are not part of it.
_Avoid_: writer prompt (that is the whole request)

**Cited posts**:
The posts a result rests on: those a digest links to or quotes, or those of the verified findings an answer names. A follow-up question can be asked of only these.
_Avoid_: sources, kept posts (those are all posts of a selection)

**Unverified finding**:
A finding whose quote can't be taken for what its post says: it isn't there, or the post says nearly the same in words that could mean something else (then the post's words are shown), or its post wasn't given to the reader. It isn't counted and doesn't reach the written answer.
_Avoid_: false finding (the claim may still be right)

**Corrected quote**:
The passage of a post that is shown for a quote that differs from it in form alone, such as case, punctuation, optional vowel marks, the same letter written another way or an emoji left out, at one place only. The finding counts as verified and keeps what the reader wrote.
_Avoid_: using it for a nearly right quote (90 % the same): the post's words are shown for that too, but the finding is unverified

**Reader**:
The cheap model that reads one part of a selection and extracts findings from it. An analysis uses as many readers as the selection's length needs.
_Avoid_: agent

**Reconciler**:
The strong model that groups the readers' findings, puts spellings of a name together, checks the groups and writes the analysis's answer from them.
_Avoid_: orchestrator (it does not split the work or start readers), writer (that one writes a digest)

**Group**:
Findings that say the same, put together by the reconciler and checked by a request of their own before they are counted. It shows only the values all its findings share. A finding the check doesn't confirm stands alone.
_Avoid_: cluster, topic (that is the brief's)

**Comment**:
A public reply under a channel's post. Comments are fetched for the posts of a selection, never during the walk.
_Avoid_: reply, post

**Comment set**:
The comments one fetch read under posts of one selection, with what was asked for and, for each post, how far it got. A new fetch makes a new set. A selection can have many.
_Avoid_: comment batch, thread (that is the comments under one post)

**Stance**:
What Jev said of a comment towards its post, or towards what the post reports: support, oppose, mixed (both) or unrelated. Unrelated is a comment that takes no side: it is about something else, only asks or informs, or doesn't show its side. A stance that Jev wasn't sure enough of is **unsure**, whatever Jev leaned to. A comment takes a side when it is for or against; a mixed one counts as neither. The four stances and the unsure ones add up to all comments judged for their stance; percentages are of those, never of the ones that take a side alone. In an analysis it is the **side** of a comment towards its post: the stance as Jev judged the whole comment when the question was asked, or not judged. It belongs to the comment, not to a finding's quote, and no reader or writer of the analysis works it out.
_Avoid_: sentiment, opinion (of the public)

**Hostile**:
Said of a comment that holds insults, threats or contempt for groups of people, by Jev's probability and the set's limit. Sharp criticism alone is not.
_Avoid_: toxic, hate speech (a legal term)

**Own question**:
A yes/no question or a choice from a list that the user writes and Jev answers about every comment of a set, beside stance and hostility. A choice always has “none of these”. It has answers and no answer, never unsure, and its shares are among the comments that have an answer to it.
_Avoid_: question (alone, in the project that is one of an analysis or of the interview), tag, label

**Reaction**:
The numbers of one post's judged comments: the stances and the hostile ones, with how many comments they rest on. A comment the channel, an anonymous admin or a bot wrote, or one without text, is in none.
_Avoid_: reactions (those are Telegram's emoji on a post), public opinion

**Commenter**:
An account that wrote a comment, a person or a channel writing under its own name, known only by a number that holds within one collection. A bot, the channel that posted and an anonymous admin are shown as what they are and are not commenters.
_Avoid_: user (that is the person using Digestgram), author

### The interview

**Planner**:
The model that looks a bubble up, interviews the user, and drafts the brief and the seed suggestions.
_Avoid_: wizard (that is the UI), assistant

**Lookup**:
What the planner finds out on its own before the first round: a fact sheet from a web search, and recent posts of the largest channels its keywords find on Telegram. It goes on past silent channels, and the questions rest on those only if all the channels it read are silent.
_Avoid_: research, context

**Interview**:
The planner's rounds of questions that settle the user's decisions about a project, ending in the interview summary.
_Avoid_: questionnaire (the earlier one-shot form), survey

**Round**:
One step of the interview: up to five questions whose prerequisites are settled, closed by the round note.
_Avoid_: step (the wizard has steps), page

**Recommended answer**:
The planner's own answer to its question, prefilled, and taken as given unless the user changes it.
_Avoid_: default, suggestion

**Own answer**:
An answer the user writes instead of, or on top of, the offered options. It outranks them, and the next round follows it up when it is unclear.
_Avoid_: custom answer, other

**Doesn't matter**:
An answer that takes the recommended answer and tells the planner not to follow the question up.
_Avoid_: skip, no answer

**Round note**:
What the user writes in a round's "Anything else?" box. The next round reads it.
_Avoid_: comment, feedback

**Question target**:
The project setting or brief field an interview question's answer fills.
_Avoid_: mapping, binding

**Interview summary**:
The brief as it will be stored, shown at the end of the interview for the user to edit and confirm.
_Avoid_: recap

**Brief check**:
The warnings the fields a user can edit in a brief get before it is saved: mixed languages, more than five coverage topics, vague words, writing instructions or time spans. The description and the interview answers are not checked, and the check never blocks saving.
_Avoid_: validation, lint

**Sample paragraph**:
One paragraph the writer drafts from a few posts of the chosen seeds before a project is saved, so the user can judge the brief by its output.
_Avoid_: preview, test digest

### The walk

**Bubble**:
The channels a project is about, reached from its seeds by following Telegram's similar channels.
_Avoid_: graph, network

**Seed**:
A channel the project names as a starting point of the walk.
_Avoid_: root, start channel

**Silent channel**:
A channel without a post in the window, or in the 7 days before the window's end if the window is shorter. The window is the project's lookback; for the lookup, which comes before the project, it is the default one. A channel without any post is silent too. One whose last post couldn't be read is not: it is **not known**.
_Avoid_: inactive channel, dead channel

**Walk**:
A run's breadth-first reading of the bubble, level by level, from the seeds down to the project's depth.
_Avoid_: crawl, BFS

**Similar channels**:
The channels Telegram recommends for a channel.
_Avoid_: recommendations, neighbours

**Level**:
The channels whose posts are read at one depth of the walk; the expansion gate judges them together.
_Avoid_: hop, layer, ring

### Filtering

**Surviving post**:
A post that passed both the prefilter and Jev in one selection, and so may reach that selection's digest. The same post can survive one selection and not another.
_Avoid_: kept post, post after Jev ("kept" is only a per-stage verb: the prefilter keeps a post, Jev keeps a post)

**Walk's thresholds** and **selection's thresholds**:
The two pairs of relevance and signal limits (`jev` and `selection` in the config) that judge the same answer of Jev. The walk's decide where the walk goes, the selection's which posts survive.
_Avoid_: thresholds (alone, when the two can differ)

**Without an answer**:
Said of a post Jev was asked about and gave no verdict on, because the request failed or Jev refused the post. It is neither surviving nor dropped. Said of a comment too, when Jev was asked and gave no answer; it can be asked again.
_Avoid_: dropped, off topic, failed post

**Filter model**:
The cheap chat-model pass that stood between Jev and the writer up to release 0.5.0; readers have its place. `llm.filterModel` still names the model of the proofreading pass and, when no reader model is set, of the readers.
_Avoid_: LLM filter (Jev is an LLM too), cheap filter

**Filter verdict**:
The one-line gist, topic and importance that a digest's reader (before 0.6.0, the filter model, which could also drop) gave one surviving post. It belongs to the digest it was made for.
_Avoid_: LLM verdict

### The expansion gate

**Expansion gate**:
The per-channel test that decides whether a channel's similar channels are requested, based on the posts that pass by the walk's thresholds and on its channel score.
_Avoid_: gate check, channel filter

**Channel score**:
A 0..1 measure of how relevant and signal-rich a channel's posts are, damped for channels with few surviving posts.
_Avoid_: channel rating, relevance score

**Gate sample**:
The first classified posts of a channel, up to a fixed number, from which its channel score is measured. It includes posts Jev dropped, on purpose: it measures the channel, not only its survivors.
_Avoid_: scoring window

**Gated out**:
A channel that failed the expansion gate: too few surviving posts, or a channel score below the threshold.
_Avoid_: using it for a channel that passed the gate but was not expanded (that is Expansion refused)

**Expanded**:
A channel that passed the expansion gate and whose similar channels the walk fetched.
_Avoid_: joined (requesting similar channels does not always join the channel)

**Join cap**:
The most channels a walk may join to get their similar channels. It counts joins, not expanded channels: a channel that needs no membership, or that the account is a member of already, doesn't count. A request to join that waits for approval counts, and so does one Telegram never answered. While joining is off, nothing is joined and the cap has no effect.
_Avoid_: join limit

**Expansion refused**:
A channel that passed the expansion gate but that the walk could not or would not expand, such as one with no public username, one that needs a membership while joining is off or the join cap is reached, or one whose similar channels could not be fetched.
_Avoid_: gated out, held back

### The writer's input

**Digest corpus**:
The surviving posts of the selection a digest is written from. Readers read every one of them.
_Avoid_: corpus (alone, it is ambiguous with the surviving posts), posts after filter

**Writer selection**:
What the writer gets of the digest corpus within its input budget: the most important posts in full and further ones as gists, taken channel by channel inside one importance.
_Avoid_: posts in digest (the writer may not cite all of them)

**Replay**:
Rebuilding the writer selection of a stored run's digest from its selection and the verdicts kept with it, without walking or asking a reader again.
_Avoid_: rerun, re-crawl

**Repair round**:
The writer's second request, which tells the model why its first answer was rejected.
_Avoid_: retry (the gateway retries empty answers and failed requests on its own, without telling the model anything), repair attempt

### After the writer

**Proofreading pass**:
A cheap model call after the writer that may fix only spelling, grammar and glued words in the digest. A string whose numbers, links or post ids changed keeps its original wording. It never thinks harder than low.
_Avoid_: copy edit, second pass, repair round (that is the writer's own second request)

### The run

**Run**:
The record of one job: its status, phase, events, cost and models, and which collection, selection and digest it made. A walk with a walk topic of its own makes two selections and points at the one made with the criteria. Deleting the digest leaves the run, its collection and its selection.
_Avoid_: job (alone), crawl

**Then run**:
What “Run now” does with the selection it made: nothing, the digest, or a supplied or saved prompt. The project remembers the last choice.
_Avoid_: follow-up (that is a further question about a result), pipeline

**Incomplete**:
Said of a collection or selection whose walk or filtering didn't finish, such as after a cancel or a failed Jev request. It is kept as it is and never changes. Where the walk and the filtering ran to their end and only a few posts are without an answer, the pages give their number instead.
_Avoid_: partial, broken

**Window**:
The time span a run reads posts from: the project's lookback, or the lookback given to that run.
_Avoid_: lookback (that is the project's default), date range

**Funnel**:
A run's counts of channels and posts at each stage, as they stood for that run's own selection (with a walk topic of its own, the walk's count of surviving posts is kept beside it): channels discovered, read, expanded and gated out; posts read, kept by the prefilter, surviving, in the digest corpus and in the writer selection. A channel whose expansion was refused counts as read, but neither as expanded nor as gated out.
_Avoid_: stats (a run's stats also hold its run cost and timings), pipeline counts

**Run cost**:
What a run spent on models, charged either to Jev or to chat (the readers, the writer and the proofreading pass), with the two added up as its total. Requests on the Claude subscription count as nothing, and their tokens are shown instead.
_Avoid_: LLM cost (Jev is an LLM too), spend

**Model source**:
Where an install's chat models are asked: OpenRouter or the Claude subscription. It holds for all chat roles together. Jev is always asked through OpenRouter. A result keeps the model source it was made with.
_Avoid_: provider (OpenRouter has providers of its own), backend

**Claude subscription**:
The user's own Claude plan, used through the Claude Code that they installed and logged in to. Requests on it have no price; they count towards its usage limit.
_Avoid_: Claude API (that is paid by the token), Claude account

**Usage limit**:
What a Claude subscription allows in a time span, such as a week. Anthropic sets it, and it resets at a known time.
_Avoid_: quota, rate limit (that is about too many requests at once)

**Usage stop**:
The share of the weekly usage limit at which Digestgram asks the Claude subscription nothing further, so that the user's own work has room. The user can change it or turn it off.
_Avoid_: usage limit (that is Anthropic's), cap

**Paid extra usage**:
What a plan can allow after its usage limit is reached: further requests, which cost the user dollars. It counts as the limit being reached: once Digestgram sees it, it asks nothing further, though requests already on their way may be paid.
_Avoid_: overage, credit (that is OpenRouter's)

**Cancel request**:
A request to stop a running run. It is taken only while Digestgram is working on that run. A walk honours it while the walk is under way, while Jev is asked the criteria after a walk with a walk topic of its own, and while the digest's readers read, once the step in progress finishes; a request that arrives after the writer has started is refused.
_Avoid_: abort, stop

### Releases

**Install**:
One copy of Digestgram that someone runs, together with its data directory (database, Telegram session) and its configuration (`config.yaml` and `.env`).
_Avoid_: deployment, instance

**Breaking change**:
A change after which an existing install, or its data, needs a manual step before it works again. Changes to the UI, the HTTP API and the digests written by new runs are never breaking.
_Avoid_: major change, incompatible change
