# Coding standards

## Tests

A test stays only if it can fail for a realistic bug that a user or a caller would notice.

- **Keep:** rules of the app, reading and writing of formats, stored data, bugs that really happened, checks of a rule for the whole repo.
- **Remove:** a test that repeats a constant, checks how the code works instead of what it does, only shows that a mock answers, checks a library, or checks code that only passes something on.
- **Same rule, another value:** add a row to the existing test, and only if the code treats that value differently.
- **Replace, don't add:** when a new test covers what an old one covered, delete the old one in the same change.
- **Helper tests:** write as many as you need while building. Before handing off, delete those that don't meet the rule above.
- **The last test of a real rule stays.** If you are unsure, keep it.
- **A test names the routes it asks.** The whole app is for rules about every route.
- **More than 30 new tests in a ticket:** the reviewer runs `npm run mistakes -- new-tests <commit>` (the commit the ticket started from) and reads each test it lists beside the tests named with it. The list names candidates to read, and most of them stay. With 30 new tests or fewer it ends at once.

## Code

- Look in `src/shared`, `src/client/ui.tsx` and `src/server/util.ts` before writing a helper. Move a second copy to a shared place.
- Change the callers and delete the old name. Exceptions: stored data, snapshots, config keys.
- Comments say why, or give a unit or a limit. They never say what changed.
- No check for what the type already rules out. Exceptions: database rows, parsed JSON, answers of models and Telegram.
- Unexpected errors go to the central handler. A fallback is fine only if the user is told.
- Compute derived values during render. No `useMemo` or `useCallback` without a dependency that needs it or a measured cost.
- No optional prop without a caller.
