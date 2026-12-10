# `yft-watch-pr`

A Pi extension that polls a GitHub pull request every 60 seconds for CI failures, human or bot review comments, and merge blockers, feeding batched updates back into the agent loop.

## Behavior

1. **60-Second GraphQL Polling (`/yft-watch-pr`)**:
   Resolves the current branch's PR (or an explicit PR number/URL) via `gh pr view` and queries `gh api graphql` every 60 seconds.
2. **Actionable Event Detection**:
   - New CI failures (`FAILURE`, `TIMED_OUT`, `ACTION_REQUIRED`, `STARTUP_FAILURE`, `ERROR`) scoped to the current `headRefOid`.
   - New unresolved, non-outdated review thread comments and PR conversation comments from humans or actionable bots (e.g., Bugbot/Cursor, Copilot, CodeRabbit).
   - `CHANGES_REQUESTED` reviews.
   - Merge conflicts (`CONFLICTING` / `DIRTY`) and out-of-date branches (`BEHIND`).
   - Lifecycle transitions (`ready_to_merge`, `MERGED`, `CLOSED`).
3. **Non-Interrupting Agent Delivery**:
   Coalesces all new actionable events per poll into a single `pi.sendMessage(..., { triggerTurn: true, deliverAs: "followUp" })` call.
4. **Keep-Alive Process**:
   Spawns `sleep infinity` while the watcher is active and kills it when stopped, merged/closed, or on `session_shutdown`.
