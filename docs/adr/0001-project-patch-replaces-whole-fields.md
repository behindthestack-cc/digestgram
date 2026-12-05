# A project PATCH replaces whole fields, validated as on create

`PATCH /api/projects/:id` accepts any subset of a project's top-level fields (name, brief, seeds, project settings), and each field it receives is validated exactly as on create and then replaces the stored value whole. There is no deep merge: `{ settings: { depth: 2 } }` is refused with a 400, because the settings are incomplete, rather than merged into the stored settings. We chose this so that one schema says what a valid project is, for create and patch alike, and so that a stored project is always complete. A deep merge would have accepted partial settings, at the price of a second schema and merge rules for nested objects and arrays. The only client, the Project page, already sends the full merged settings.

## Consequences

- The project module validates at its edge (`createProjectFrom(body)`, `patchProject(id, body)`, each returning a result rather than throwing). Next to them it keeps a trusted, unvalidated `createProject(input)` for code and tests that already hold a typed project; the frozen test suites create projects through it, some with no seeds. There is deliberately no unvalidated update.
- An unknown project is a 404 whatever the body; only a body for an existing project is validated.
- Project rows stored before this decision with incomplete settings are read back as stored: the fallback defaults apply only to a column that is empty or unparsable, not field by field.
