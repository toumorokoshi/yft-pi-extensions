# yft-draft-pr

A [pi](https://pi.dev) (`@earendil-works/pi-coding-agent`) extension that enforces creating GitHub pull requests as drafts and blocks publishing them unless explicitly authorized by the user.

## Behavior

1. **Proactive System Prompt Rule (`before_agent_start`)**:
   Instructs the agent on every turn to create PRs as drafts and not publish them unless `/yft-allow-publish` has been run.
2. **Auto-Corrected Draft Creation (`tool_call`)**:
   - Rewrites `gh pr create` commands without `--draft` / `-d` (or with `--draft=false`) to include `--draft`.
   - Enforces `draft=true` on `gh api` PR creation calls and `draft: true` on custom/MCP `create_pull_request` tools.
3. **Post-Tool Note (`tool_result`)**:
   Appends `[yft-draft-pr] Note: --draft was automatically enforced on this PR creation. The PR is currently a draft.` whenever a PR creation call was auto-corrected.
4. **Publish Gate (`/yft-allow-publish`)**:
   - Blocks `gh pr ready` (except `gh pr ready --undo`), GraphQL `markPullRequestReadyForReview`, `PATCH` requests setting `draft: false`, and custom `update_pull_request` calls setting `draft: false` / `ready: true`.
   - Run `/yft-allow-publish` to grant a **one-shot** allowance for the next publish action.
   - Run `/yft-allow-publish off` to revoke the allowance, or `/yft-allow-publish status` to check it.

## Installation

### Install just this extension (via GitHub)

Configure package filtering in `~/.pi/agent/settings.json` (or `.pi/settings.json` in a project):

```json
{
  "packages": [
    {
      "source": "git:github.com/toumorokoshi/yft-pi-extensions",
      "extensions": ["packages/yft-draft-pr/src/index.ts"]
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
pi -e ./packages/yft-draft-pr/src/index.ts
```
