# Design Decision Log

## 2026-12-10: Bootstrap `yft-pi-extensions` Monorepo

- **Monorepo with npm workspaces (`packages/*`)**: Allows each `yft-*` extension to be developed, tested, and packaged independently while sharing tooling (ESLint, Prettier, TypeScript, Vitest, `just`).
- **Dual GitHub + npm-ready bundle design**:
  - Root `package.json` includes `"pi.extensions"` pointing to all individual `packages/yft-*/src/index.ts` entry points so `pi install git:github.com/toumorokoshi/yft-pi-extensions` works directly from GitHub without a build or publish step.
  - `packages/yft-pi-extensions/` mirrors the bundle as an npm workspace package depending on all `yft-*` packages, keeping future npm publishing straightforward.
- **`@earendil-works/pi-coding-agent` & `@earendil-works/pi-tui`**: Used as `devDependencies` at the root and `peerDependencies` (`^1.9.0`) in extension packages, replacing the deprecated `@mariozechner/*` package names.
- **Manifest validation (`scripts/validate-packages.mjs`)**: Added to `just lint` so missing `yft-` prefixes, broken entry points, or bundle/root manifest drift fail CI immediately.

## 2026-12-10: Add `yft-draft-pr` Extension

- **Auto-correct PR creation in `tool_call` + post-tool note in `tool_result`**: Instead of blocking `gh pr create` without `--draft` (which wastes an agent turn), `yft-draft-pr` mutates `event.input.command` (or `input.draft = true` for custom PR tools) in place and appends a `tool_result` note so the agent knows `--draft` was enforced.
- **One-shot `/yft-allow-publish` gate (Option B)**: Publishing actions (`gh pr ready`, GraphQL `markPullRequestReadyForReview`, `PATCH` with `draft: false`, or custom `update_pull_request` with `draft: false` / `ready: true`) are blocked by default. Only the user-invoked `/yft-allow-publish` command arms a one-shot allowance, which is consumed on the next publish call or cleared on `session_start` / `/yft-allow-publish off`.
- **Proactive `before_agent_start` system prompt rule**: Appends a short policy reminder to the turn's `systemPrompt` so the agent knows up front to submit draft PRs and not attempt publishing without user authorization.

## 2026-12-10: Require Per-Extension `README.md` Files

- **Per-package `README.md` across `packages/yft-*`**: Added `README.md` files for `yft-hello`, `yft-draft-pr`, and the `yft-pi-extensions` bundle so each package documents its commands/behavior and installation independently.
- **Policy & validation enforcement**: Updated `AGENTS.md`, `docs/authoring-extensions.md`, `specs/architecture.md`, and `scripts/validate-packages.mjs` to require and validate a `README.md` in every `packages/yft-*` directory.

## 2026-12-10: Add `yft-watch-pr` Extension

- **Single GraphQL query per 60s poll**: Queries PR metadata, `statusCheckRollup`, `reviewThreads`, `comments`, and `reviews` in one `gh api graphql` call to minimize GitHub API rate-limit usage (60 req/hr).
- **Pure snapshot diffing (`diffPrSnapshot`)**: Separates state transitions and watermark tracking (`seenCommentIds`, `seenReviewIds`, `reportedFailures` per `headRefOid`) from `ExtensionAPI` and `gh` execution for deterministic unit testing.
- **Follow-up message delivery (`deliverAs: "followUp"`)**: Batches all new actionable events from a poll into a single `pi.sendMessage(..., { triggerTurn: true, deliverAs: "followUp" })` so mid-turn agent work is not interrupted.
- **Long-lived `sleep infinity` keep-alive process**: Spawns `sleep infinity` while the watcher is active and kills it (`SIGTERM`) on `/yft-watch-pr stop`, PR merge/close, or `session_shutdown` so Pi recognizes the session as actively watching.

## 2026-12-10: Fix CI Checkout for SHA-256 Git Repository

- **Set `GIT_DEFAULT_HASH: sha256` in `.github/workflows/ci.yml`**: This repository uses Git's `sha256` object format, causing `actions/checkout@v4` (which runs `git init` with the default `sha1` format) to fail with `fatal: couldn't find remote ref ...`. Setting `GIT_DEFAULT_HASH: sha256` on the `check` job ensures `git init` uses `sha256` to match the remote.

## 2026-12-11: Add `yft-update-pr-description` Extension

- **Post-tool `tool_result` note instead of `sendUserMessage`**: Appends a text note to `tool_result.content` after successful `bash` calls matching `gh pr create` or `git push`, instructing the agent to run `/skill:yft-pr-commit-description`. This avoids spawning an extra user-message turn while keeping the reminder inline with the command result.
- **Per-turn loop prevention**: Ignores `gh pr edit` and failed tool calls, and tracks `notifiedInTurn` (reset on `session_start` and `agent_end`) so at most one reminder is emitted per agent turn even if multiple pushes/creates occur.
