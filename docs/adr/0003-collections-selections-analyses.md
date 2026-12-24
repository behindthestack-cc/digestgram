# Collections, selections and analyses are separate, and never overwritten

A run used to own everything it produced: channels, posts, one prefilter and Jev verdict per post, one filter verdict per post, and a digest. Filtering the same posts a second time meant walking again, and a second verdict would have replaced the first. So what a run produces is now three things. A **collection** is what a walk read. A **selection** is one filtering of a collection. An **analysis** is one prompt run on one selection, and the digest is one kind of it. One collection can have many selections, and one selection many analyses. The **run** stays as the record of a job, with its status, events and cost, and points at what it made.

**None of the three changes once it is finished.** Other criteria, thresholds or prompts make a new version next to the old one. A collection and a selection each keep a snapshot of what shaped them, because the project and the config file change later. An analysis keeps a snapshot too, since 0.5.0: what shaped its digest, read once when it was started (criteria, sections, source note, language, effort, window, models and limits). A digest also keeps what it has always kept in its own data: its topic statement, window, models and app version. The price is more rows and a few repeated values. It is worth paying in a research tool: a result that can't be explained, or that changed after it was cited, is useless. The alternatives were to copy the posts for every filtering, which wastes space and loses the link between two selections, or to keep one current filtering with a history, which makes comparing two of them the exception instead of the normal case.

**What steers the walk is separate from what selects the posts.** The walk topic decides which channels are explored, and it should be broad. The selection criteria decide which posts are kept, and they can be narrow and differ for each question. The criteria start as a copy of the walk topic.

## Consequences

- The channel score and the gate result belong to the collection: they say why the walk went where it went. They aren't recomputed for another selection.
- The filter model's verdicts belong to the analysis and not to the selection, because they serve the digest only.
- A collection from a failed or cancelled walk is kept and marked incomplete.
- The database module offers no function that changes a finished collection or selection. Deleting is allowed.
- Databases from before this are converted once, at the first start. What a run never recorded is marked in its snapshot as reconstructed or unknown, and never shown as if it had been recorded.
- ADR 0002 still decides which stage sees which part of the brief. The topic and coverage that Jev sees come from the walk topic during the walk and from the selection criteria in a selection. As long as both are the same, nothing changes for Jev.
