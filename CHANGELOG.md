# Changelog

All notable changes to Digestgram are listed here, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). While the version is 0.x, a breaking
change or a new feature is a minor bump and a fix-only release is a patch bump; see
"Versions and upgrading" in the README. Breaking changes get their own "Breaking" section with the
manual steps.

## [Unreleased]

### Added

- The digest language select, in the new-project wizard and on the Project page, offers "auto" plus Spanish, German, French, Italian, Portuguese, Polish, Dutch, Turkish, Ukrainian, Russian and English. Existing values stay valid.
- A writer A/B script, `scripts/writer-ab.ts`, replays one stored run's writer selection through the frozen old writer prompt and the new one with two writer models, proofreads each digest and writes a Markdown report: attributions per paragraph, average and p90 words per sentence, sentences with more than two numbers, spelling errors before and after the proofreading pass (hunspell dictionaries for es, en and ru, dev dependencies) and the total cost. It opens the database read-only.

### Changed

- The writer is told the digest language as a sentence written in that language, and "auto" detects the language of the first 20 posts of the writer selection, so a Spanish, Portuguese or Ukrainian bubble is no longer written in English or Russian.
- The new-project wizard's lookback select takes its options from the same list as Run now and the Project page.

## [0.2.0] - 2026-12-05

Spec: [#32](https://github.com/behindthestack-cc/digestgram/issues/32), semantic versioning.

### Added

- The app version is printed in the startup line (`Digestgram 0.2.0 running on http://...`) and shown in the footer of the navigation sidebar on every page.
- `GET /api/version` answers `{ version }`. The version is read from `package.json` relative to the module, so it is also right inside the Docker image.
- Every new run and every new digest is stamped with the app version that produced it (`appVersion` in the stored run stats and digest meta, no schema change). The digest sidebar shows it as a "Version" row; digests and runs stored before this release carry no stamp and show no row.
- The release procedure for agents, in `docs/agents/releasing.md`.

### Changed

- The Telegram client reports the app's real version as its `appVersion` instead of a hardcoded `0.1.0`.

## [0.1.0] - 2026-12-05

Initial prototype.

[Unreleased]: https://github.com/behindthestack-cc/digestgram/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/behindthestack-cc/digestgram/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/behindthestack-cc/digestgram/releases/tag/v0.1.0
