# yft-watch-pr

A [pi](https://pi.dev) (`@earendil-works/pi-coding-agent`) extension that polls a GitHub pull request every 60 seconds for CI failures, human/bot review comments, and merge blockers, and sends actionable updates back to the agent.

## Commands

- `/yft-watch-pr [pr-number-or-url]` — Start watching the current branch's PR (or an explicit PR) every 60 seconds.
  - `--since-now` — Ignore existing failures/comments and only notify on new updates.
  - `--interval <seconds>` — Override the default 60s poll interval (minimum 10s).
- `/yft-watch-pr check` — Poll immediately without waiting for the next interval.
- `/yft-watch-pr status` — Display the watched PR, head commit, and last poll timestamp.
- `/yft-watch-pr stop` — Stop watching and terminate the keep-alive process.

## Watched Events

- **CI failures**: New failing check runs or commit statuses on the current `headRefOid` (resets per commit when new commits are pushed).
- **Review comments**: Unresolved, non-outdated inline review thread comments and top-level PR comments from humans or actionable bots (such as Bugbot, Copilot, or CodeRabbit), while ignoring noisy informational bots (`vercel[bot]`, `netlify[bot]`, `codecov[bot]`, `coveralls[bot]`, `dependabot[bot]`, `renovate[bot]`).
- **`CHANGES_REQUESTED` reviews**: Top-level review requests for changes.
- **Merge conflicts / behind base**: `CONFLICTING` / `DIRTY` or `BEHIND` merge state statuses.
- **Ready to merge / Merged / Closed**: Notifies when ready to merge, and automatically stops watching (and kills the keep-alive process) when merged or closed.

## Keep-Alive Process

While a watch is active, `yft-watch-pr` spawns a long-lived `sleep infinity` child process and terminates it (`SIGTERM`) when watching is stopped, the PR merges/closes, or the Pi session shuts down.

## Installation

### Install just this extension (via GitHub)

```json
{
  "packages": [
    {
      "source": "git:github.com/toumorokoshi/yft-pi-extensions",
      "extensions": ["packages/yft-watch-pr/src/index.ts"]
    }
  ]
}
```

### Install all `yft-*` extensions

```bash
pi install git:github.com/toumorokoshi/yft-pi-extensions
```

## Local Testing

```bash
pi -e ./packages/yft-watch-pr/src/index.ts
```
