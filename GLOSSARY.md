# Digestgram

Digestgram writes digests of a Telegram channel bubble by walking Telegram's similar-channels graph and filtering posts at every step.

## Language

### The project

**Project**:
A bubble someone wants digested: the brief that says what it is about, its seeds and its project settings. Runs and digests belong to a project.
_Avoid_: workspace, feed

**Brief**:
A project's statement of what it is about: description, interview answers, keywords, topic statement, coverage, sections, filter rules and source note. Everything in it except the description, the answers and the keywords is written in the digest language.
_Avoid_: prompt, topic (the topic statement is one part of the brief)

**Topic statement**:
One sentence of the brief, in the digest language, saying what the digest is about.
_Avoid_: topic (alone), topic draft

**Coverage**:
The brief's ranked list of at most five topics the digest should cover, most important first.
_Avoid_: scope, topics

**Section**:
A heading the digest is organised under. The brief lists three to five of them, in order and in the digest language.
_Avoid_: block (a section holds blocks), chapter

**Filter rule**:
A condition under which Jev and the filter model drop a post, phrased as "Drop posts that …". The writer never sees it.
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

### The interview

**Planner**:
The model that looks a bubble up, interviews the user, and drafts the brief and the seed suggestions.
_Avoid_: wizard (that is the UI), assistant

**Lookup**:
What the planner finds out on its own before the first round: a fact sheet from a web search, and recent posts of the largest channels its keywords find on Telegram.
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
A post that passed both the prefilter and Jev, and so may reach the digest.
_Avoid_: kept post, post after Jev ("kept" is only a per-stage verb: the prefilter keeps a post, Jev keeps a post)

**Filter model**:
The cheap chat-model pass over the surviving posts that gives each one a filter verdict; it may be skipped.
_Avoid_: LLM filter (Jev is an LLM too), cheap filter

**Filter verdict**:
The filter model's keep or drop, one-line gist and importance for one surviving post.
_Avoid_: LLM verdict

### The expansion gate

**Expansion gate**:
The per-channel test that decides whether a channel's similar channels are requested, based on its surviving posts and its channel score.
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
The most channels a run may expand. Despite its name it counts expansions, not the channels actually joined (see issue #4).
_Avoid_: join limit

**Expansion refused**:
A channel that passed the expansion gate but that the walk could not or would not expand, such as one with no public username, one met after the join cap was reached, or one whose similar channels could not be fetched.
_Avoid_: gated out, held back

### The writer's input

**Digest corpus**:
The ranked posts the writer may read: the surviving posts the filter model kept, or all surviving posts when the filter model was skipped or kept nothing.
_Avoid_: corpus (alone, it is ambiguous with the surviving posts), posts after filter

**Writer selection**:
The head of the digest corpus that fits the writer's item cap and input budget: the posts the writer actually reads.
_Avoid_: posts in digest (the writer may not cite all of them)

**Replay**:
Rebuilding a stored run's writer selection from its stored filter verdicts, without crawling or calling the filter model again.
_Avoid_: rerun, re-crawl

**Repair round**:
The writer's second request, which tells the model why its first answer was rejected.
_Avoid_: retry (the gateway retries empty answers and failed requests on its own, without telling the model anything), repair attempt

### After the writer

**Proofreading pass**:
A cheap model call after the writer that may fix only spelling, grammar and glued words in the digest. A string whose numbers, links or post ids changed keeps its original wording.
_Avoid_: copy edit, second pass, repair round (that is the writer's own second request)

### The run

**Window**:
The time span a run reads posts from: the project's lookback, or the lookback given to that run.
_Avoid_: lookback (that is the project's default), date range

**Funnel**:
A run's counts of channels and posts at each stage: channels discovered, read, expanded and gated out; posts read, kept by the prefilter, surviving, in the digest corpus and in the writer selection. A channel whose expansion was refused counts as read, but neither as expanded nor as gated out.
_Avoid_: stats (a run's stats also hold its run cost and timings), pipeline counts

**Run cost**:
What a run spent on models, charged either to Jev or to chat (the filter model, the writer and the proofreading pass), with the two added up as its total.
_Avoid_: LLM cost (Jev is an LLM too), spend

**Cancel request**:
A request to stop a running run. It is honoured only while the walk is under way, once the step in progress finishes; a request that arrives after the walk has ended is ignored, and the run goes on to write its digest.
_Avoid_: abort, stop

### Releases

**Install**:
One copy of Digestgram that someone runs, together with its data directory (database, Telegram session) and its configuration (`config.yaml` and `.env`).
_Avoid_: deployment, instance

**Breaking change**:
A change after which an existing install, or its data, needs a manual step before it works again. Changes to the UI, the HTTP API and the digests written by new runs are never breaking.
_Avoid_: major change, incompatible change
