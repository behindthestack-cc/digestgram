# The brief is fields in the digest language, and each stage sees only its own

A brief used to be a free-text topic statement plus a list of exclusions, and Jev, the filter model and the writer all got the same pair. The writer also got the user's description in full. That made the writer copy brief wording into the digest ("Para contextualizar…"), and it made it attribute nearly every sentence once the exclusions mentioned unverified content. So the brief is now made of fields, all written in the digest language: the topic statement, coverage (ranked topics, five or fewer recommended), sections, filter rules and a source note. The digest language is stored in only one place, the project settings; the brief has no language field of its own. Each stage sees only the fields it can act on:

| Stage | Sees |
|---|---|
| Jev | topic statement plus coverage as `digest_topic`, filter rules as `excluded_from_digest` |
| Filter model | topic statement, ranked coverage, filter rules |
| Writer and sample paragraph | topic statement, ranked coverage, sections, source note, the digest language's instruction sentence |
| Proofreading pass | the digest language's instruction sentence |
| Seed ranking | topic statement, description, coverage |

A digest written from a selection (the "Write digest" job) takes the topic statement and coverage, and for the filter model the filter rules, from the **selection's criteria**, not from the brief; where a selection doesn't know one of them, the brief's is taken and the digest's snapshot says so. Sections, source note, digest language and model effort come from the project. "Run now" writes from its own walk's selection, whose criteria are a copy of the brief, so for it the table holds as it is.

**The writer never sees the description, the interview answers, the keywords or the filter rules.** Leaving the filter rules out is deliberate. Telling the writer what was dropped only invites it to mention or hedge about it, and the filters have already done the dropping. How the digest speaks about its sources is a fixed writer rule. The source note supplies only facts about the channels. The other option was to keep one shared topic pair for every stage. That is simpler, but it hands every stage prose it can't act on and the writer prose it will copy.

## Consequences

- Old brief rows are read as stored and are never rewritten on read (ADR 0001's rule). When `filterRules` is absent, `exclusions` is read as the filter rules. When coverage is absent, Jev's topic is the topic statement alone. When sections are absent, the writer uses the config's section ids. Jev's and the filter model's input for an old row stays byte-identical. The writer's input for an old row changes on purpose, because it no longer gets the description or the exclusions.
- Saving an old brief from the Project page writes it in the new shape: its exclusions become `filterRules`. The create/patch schema still accepts `exclusions` as a legacy key.
- Changing the digest language after the brief was written doesn't translate the brief. The brief check warns that the two disagree.
- Keywords are the one field the planner writes that may be in another language, because they are Telegram search terms in the language the channels post in. The description and the interview answers are the user's own words. They are kept read-only, and the brief check doesn't look at them.
- ADR 0003 separates the walk topic from the selection criteria. Until a project sets them apart, both are a copy of the brief's topic statement, coverage and filter rules, and this table holds as it is.
