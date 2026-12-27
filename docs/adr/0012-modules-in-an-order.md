# The server is made of modules in one order, and a check reads their imports

The folders of `src/server/` imported each other in circles, eleven pairs of them, and one list of all routes imported every folder. So nearly every test loaded nearly all of the server, and nobody could say which tests a change concerns. No circle was between files: each came from the folder a file lay in. Now **every file of the server belongs to one module, and the modules stand in one order**. A module imports itself and the modules that stand earlier, and never one beside it. `modules.mjs` holds the order and is the only place that does. `npm run typecheck` reads all imports against it.

**An order, not a search for circles.** An order can't have a circle. A wrong import is named by its two files, whereas a circle has no culprit. Lists of allowed modules for each module would say the same in 25 places. Two modules on one level that come to need each other are a decision: one goes below the other, what both need goes below both, or it is handed in as an argument (ADR 0010).

**Imports of types count**, as in ADR 0011 and for the same reason. The order holds with them, so there is one rule and not two.

**Entry points stand where something is hidden.** A module that hides at least a third of its files, its routes not counted, lists the files that others may import. A new use of an inner file costs one line in `modules.mjs`, which the review sees. The others hide less than that, and their rule is what they import: the database (ADR 0011), settings, the base, what every answer needs, the filter, the readers, the reconciler, the selections and the projects. The models are listed all the same. They hide nothing yet, but a second way to ask one belongs behind the names that are there.

**Routes lie in the module whose data they show.** Each file of routes exports a function that takes the app. `appWith` in `http/app.ts` makes an app from such functions and gives it what every answer needs: nothing kept by the browser, a body that may be empty, and errors as JSON. Nobody gets an app without these. `api.ts` names all routes. ADR 0010 rejected features that register themselves, because a missing one says nothing. Here a missing one is missing in a list: a test compares the routes of that list, and the check is red for a file of routes that isn't in it. Routes that join modules on one level, or that belong to none with a folder, stay in `api/`.

**The walk and the digest are one module**, `pipeline`. The walk writes the digest and the digest knows nothing of the walk, so the order would allow two. It would change where files lie and nothing else.

**Tests and scripts may import past an entry point.** A test of an inner rule is a good test where docs/coding-standards.md says so, and scripts measure the inside of one module. A test that asks routes names the ones it asks. The whole app is for rules about every route, such as the privacy of comments (ADR 0004).

## What the check can't see

- A type written in place, `import('./x').T`, isn't read by its parser. The check therefore forbids `import(` in `src/`, except in `App.tsx`, which loads its pages that way. A type written so in `App.tsx` would go unseen.
- It says who imports whom, not whether a file lies in the right module.

It is red when it read less than there is: a file that wasn't read, a file of no module or of two, or a name in `modules.mjs` that has no file.

## Considered Options

- **A package for each module.** The boundary would be harder to cross, but every module would need its own build for one app that one person runs.
- **Entry points for every module.** About 100 more names, all of files that are used from outside anyway.
- **All routes in one layer on top.** No file would move, but the modules would need 104 entry points instead of 73.
- **Modules for the client too.** Its folders share parts in twelve pairs. Only two rules are checked: nobody but `main.tsx` imports `App.tsx`, and nobody but `App.tsx` imports from `pages/`. `src/shared/` and the client take nothing from the server but the types of the stored snapshots.

## Consequences

- A change to a feature such as comments, combining, a refresh or the exports concerns less than a quarter of the test files. A change to the database, the readers, the record of a run, the filter, the selections or the walk still concerns more. Nearly every test stores something, and a recorded walk is where many begin. No order of modules changes that.
- What is kept in memory of deleted posts is still told by a registration (ADR 0011). It stands in the file that keeps it, so an app of a few routes has it wherever it has something to forget.
