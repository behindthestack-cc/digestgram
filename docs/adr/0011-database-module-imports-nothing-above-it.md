# The database module imports nothing above it, and what is only stored has a name and a type of its own

`src/server/db/` was called the database layer, but its queries also completed what the pages show. Reading an analysis added its origins, checked its days and split its posts into parts again. For that, eight of its files imported questions, readers, days, combining and the projects’ rules, some of which import the database again, and so loading the module loaded 55 files that aren’t its own. Six of them would do. Now **`src/server/db/` and `src/server/db.ts` import nothing above them**. Whoever needs an analysis with everything it shows asks the module of that feature, which reads what is stored and completes it.

**The rule.** A file of the database module, `src/server/db.ts` included, may import:

- other files of the database module, and `src/shared/`
- `src/server/sqlite.ts`, which opens the database
- `src/server/snapshot.ts` and the files beside it named `snapshot*.ts`, the schemas of what is stored as JSON
- modules of Node (`node:`), and no package from `node_modules`

The three files below keep to a rule of their own, so that nothing comes in through them. `sqlite.ts` imports only `config.ts`, `db/open.ts`, `db/refusal.ts` and `src/shared/`. `snapshot*.ts` and `config.ts` import only files of their own kind, `src/shared/`, modules of Node and the packages that read their formats (`zod`, `yaml`).

**Imports of types count too.** A type that a table’s row is written from belongs to the database module, and a feature takes it from there. Leaving types out would have been less work, but then the module could not be read, moved or made a package without the features, and two of them could still each need the other’s types.

**What is stored and what is complete have different names and types.** `storedAnalysis` and `storedFindings` give what the tables hold. `analysisView` and `findingsOf` in `src/server/questions/view.ts` give what a page, a file or a comparison shows. The parts that only the second has are keys that must be there, with `undefined` where there is nothing to show. A route that sends the stored result, or a new place that forgets one of these parts, gets a type error. With the same name in both places, or with optional keys, nobody would notice a page without its origins.

**What is kept in memory of deleted texts is told by a registration**: `whenTextsGo`, like `whenCollectionGoes` and `whenSelectionGoes`. ADR 0010 rejected registrations, because one that is missing says nothing. Here it can’t be missing where it matters: it stands in the file through which everything else reaches what is kept in memory, such as `days/findings.ts` for the checked days. A process that never loaded that file has nothing in memory to forget. So a new registration stands beside what is kept, and never in a file that starts the server.

## Considered Options

- **Moving the rules into the database module.** Fewer files would change, but the checks of days, the splitting into parts and the origins would then belong to the database, and it would still know every feature.
- **Handing the completing functions in as arguments**, as ADR 0010 does for runs. Every reader of an analysis would have to pass them, although most need only its state.

## Consequences

- What only reads tables stays in the database module even when it serves one feature, such as whether the sides of a combination are still there.
- A caller that needs the state, the counts or the settings of an analysis takes `storedAnalysis`. It is cheaper: the origins of an unfinished analysis need its posts.
- Queries outside `src/server/db/` stay where they are. The rule says what the database module imports, not where SQL may stand.
- Writing the rows of a project lies in the database module, so `db/projects.ts` exports `updateProject`, which checks nothing. It is for the project module (`projects.ts`), which checks a request first, and for the two remembered choices only. `db.ts` doesn’t export it, so the rule of ADR 0001 stands.
