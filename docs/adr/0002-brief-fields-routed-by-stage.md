# The brief is fields in the digest language, and each stage sees only its own

A brief used to be a free-text topic statement plus a list of exclusions, and Jev, the filter model and the writer all got the same pair. The writer also got the user's description in full. That made the writer copy brief wording into the digest ("Para contextualizar…"), and it made it attribute nearly every sentence once the exclusions mentioned unverified content. So the brief is now made of fields, all written in the digest language: the topic statement, coverage (ranked topics, five or fewer recommended), sections, filter rules and a source note. The digest language is stored in only one place, the project settings; the brief has no language field of its own. Each stage sees only the fields it can act on:

| Stage | Sees |
|---|---|
| Jev | topic statement plus coverage as `digest_topic`, filter rules as `excluded_from_digest` |
| Filter model | topic statement, ranked coverage, filter rules |
| Writer and sample paragraph | topic statement, ranked coverage, sections, source note, the digest language's instruction sentence |
| Proofreading pass | the digest language's instruction sentence |
| Seed ranking | topic statement and coverage (the walk topic's where a project has its own), description |

A digest written from a selection (the "Write digest" job) takes the topic statement and coverage, and for the filter model the filter rules, from the **selection's criteria**, not from the brief; where a selection doesn't know one of them, the brief's is taken and the digest's snapshot says so. Sections, source note, digest language and model effort come from the project. "Run now" writes from its own selection, whose criteria are a copy of the brief, so for it the table holds as it is.

A project can have a **walk topic** of its own, broader than the criteria, since 0.5.0. It is a field of the project and not of the brief, and it has a topic statement and coverage only. Where it asks Jev something else than the brief does, the two requests differ like this:

| Request | `digest_topic` | `excluded_from_digest` |
|---|---|---|
| Jev during the walk, which decides where the walk goes | the walk topic's statement and coverage | nothing in particular |
| Jev after the walk, which makes the selection the digest is written from | the brief's topic statement and coverage | the filter rules |

The walk asks without filter rules, because rules that drop what isn't about a topic are what make a walk narrow. The seed channels are ranked by the walk topic too, because the walk begins at them. The filter model, the writer and the proofreading pass never see it. A walk topic that would give the same question as the brief is treated as none: Jev is asked once.

**The writer never sees the description, the interview answers, the keywords or the filter rules.** Leaving the filter rules out is deliberate. Telling the writer what was dropped only invites it to mention or hedge about it, and the filters have already done the dropping. How the digest speaks about its sources is a fixed writer rule. The source note supplies only facts about the channels. The other option was to keep one shared topic pair for every stage. That is simpler, but it hands every stage prose it can't act on and the writer prose it will copy.

## Consequences

- Old brief rows are read as stored and are never rewritten on read (ADR 0001's rule). When `filterRules` is absent, `exclusions` is read as the filter rules. When coverage is absent, Jev's topic is the topic statement alone. When sections are absent, the writer uses the config's section ids. Jev's and the filter model's input for an old row stays byte-identical. The writer's input for an old row changes on purpose, because it no longer gets the description or the exclusions.
- Saving an old brief from the Project page writes it in the new shape: its exclusions become `filterRules`. The create/patch schema still accepts `exclusions` as a legacy key.
- Changing the digest language after the brief was written doesn't translate the brief. The brief check warns that the two disagree.
- Keywords are the one field the planner writes that may be in another language, because they are Telegram search terms in the language the channels post in. The description and the interview answers are the user's own words. They are kept read-only, and the brief check doesn't look at them.
- ADR 0003 separates the walk topic from the selection criteria. A project without a walk topic of its own asks both with the brief's topic statement, coverage and filter rules, and the first table holds as it is.
