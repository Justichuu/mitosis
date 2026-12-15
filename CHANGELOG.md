# Changelog

Every notable change to this project, newest first, written for the people who use it, not a list of commits.
Format: Keep a Changelog 2.0.0 (keepachangelog.com/en/2.0.0). Versions: ChuuVersion, tags invented in U's naming: up to 8 faces of 1, 0 and u with a dot (u.1.0u, 1u10.01uu).
Stages: experimental, staging (waiting for a Review yes), stable (HEAD at a version tag); manifests keep their formats.
A release moves everything under Unreleased to `## [VERSION] - YYYY-MM-DD`; empty sections are left out.
Each entry carries its tag: [W] witnessed, naming the run that showed it; [R] reasoned; [A] asserted.
Not checked says what was not, and the one thing that would settle it.

## [Unreleased]

### Fixed

- 2026-12-14 [R] `speak.mjs`: a sentence given with no `--means` flag is no longer dropped (its first word was skipped when the flag was absent). Not run: no shell was available.
- 2026-12-14 [R] `speak.mjs`: the miss log works again (`appendFileSync` and the `misses.jsonl` path were missing, so an unknown sentence threw).

### Changed

- 2026-12-14 [R] README: corrected the output folder, the answer half-life, the check-loosening line, the rule wording, the `covers covers.size=etsy` example, the stemming example, the file list and the settled-math line, each against the source.

### Not checked

- 2026-12-14 [W] No tests, commands or links were run in this pass. `node prove.mjs` and the commands in the README still need a run.
