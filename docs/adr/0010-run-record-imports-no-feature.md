# The record of a run imports no feature, and what follows a run is handed in

Every job keeps its record in the same way: status, phase, counts, cost, events, and an end that is told once. That record lived in the pipeline and called into the features itself. It kept the note of a scope check when a run ended, and “Run now” imported the questions and the scope check to go on after the walk. So each job loaded nearly the whole server, and the walk could not be read or tested without questions. Now **the record is a module of its own, `src/server/runs.ts`, that imports no feature folder**. What belongs to one kind of run is handed in from outside.

**What a job must not forget is a required argument.** The start of the server needs to know how to close checks that were waiting, a digest how to start its check, and a walk what comes after it. Each is a parameter without a default. Small files that know both sides hand them in: `runNow.ts` for “Run now” and `atStart.ts` for the start of the server. “Write digest” and the digest of a refresh hand in the check themselves. Whoever leaves one out gets a type error. The alternative was to let features register themselves when the server starts. A registration that is missing says nothing, and tests that call a function directly never see it.

## Consequences

- A kind counts its own numbers and writes its own closing sentence, in its own folder.
- A job can do something at two points of its end: before the row is closed, and after that but before the end is told. The two aren't interchangeable. A walk notes when its reading ended before the row is closed, because closing the row closes the collection too. A check's note is kept before the end is told, so that a page that hears of the end finds it.
- These two are optional, since most jobs need neither. One wrapper for walks and one for checks sets them, and the recorded runs in `tests/golden/run-record/` show when one is missing.
- The module does import the database layer, which knows every table, and there the end of a run also closes what it was making, a scope check included. The limit is the import of feature folders, not knowledge of the tables.
- `runNow.ts` still loads the walk, the questions and the scope check. It is the place that joins them, and nothing below it may import it.
