# Releasing

How an agent cuts a Digestgram release. `package.json`'s `version` is the single source of truth; the git tag `vX.Y.Z` and the GitHub release must match it.

## When to release

- After each merged spec, or for a standalone fix.
- Never per ticket: tickets inside a spec do not get their own release.

## Choosing the bump

On the 0.x line:

- A **breaking change** (see `GLOSSARY.md`) or a new feature is a **minor** bump.
- A fix-only release is a **patch** bump.

A change is breaking only if an existing **install** needs a manual step afterwards: its data directory (SQLite database, Telegram session, stored settings), `config/config.yaml` keys or `.env` variables. Changes to the UI, the HTTP API (`/api/*`) and the digests written by new runs are never breaking. 1.0 comes later, once the data directory is settled.

## Writing the changelog entry

Add the entry to `CHANGELOG.md` (Keep a Changelog format) before bumping, in its own commit or in the spec's last commit:

- While the work is in progress, entries go under `## [Unreleased]`. When releasing, move them under a new `## [X.Y.Z] - YYYY-MM-DD` heading (the release date) and leave `## [Unreleased]` empty above it.
- A link to the spec issue (for a standalone fix, the issue it closes).
- Update the link references at the bottom of the file: point `[Unreleased]` at `compare/vX.Y.Z...HEAD` and add `[X.Y.Z]: .../compare/v<previous>...vX.Y.Z`.
- `Added`, `Changed`, `Fixed` lists as needed.
- When the release has a breaking change, a `### Breaking` section with the manual upgrade steps, in the order the person must do them.

## Commands

From a clean `main` that contains the merged spec and the changelog entry:

```bash
npm version patch|minor          # bumps package.json and package-lock.json, commits, tags vX.Y.Z
git push --follow-tags
gh release create vX.Y.Z --title vX.Y.Z --notes "<the notes copied from that CHANGELOG.md entry>"
```

Do not use a GitHub Action, conventional commits or release-please.
