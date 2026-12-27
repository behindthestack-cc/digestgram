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
