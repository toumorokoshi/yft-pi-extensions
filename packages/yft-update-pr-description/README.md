# yft-update-pr-description

A [pi](https://pi.dev) (`@earendil-works/pi-coding-agent`) extension that appends a post-tool reminder after `gh pr create` or `git push` to run `/skill:yft-pr-commit-description`.

## Behavior

1. **Post-Tool Reminder (`tool_result`)**:
   - Watches successful `bash` tool executions for `gh pr create` or `git push` (including chained commands).
   - Appends `[yft-update-pr-description] Note: A PR was created or commits were pushed. Run `/skill:yft-pr-commit-description`(or follow the`yft-pr-commit-description` skill) to update the PR description.` to the tool result content.
2. **Loop Prevention**:
   - Ignores `gh pr edit` and failed tool calls (`isError: true`).
   - Emits the note at most once per agent turn, resetting on `agent_end` and `session_start` so subsequent user turns can trigger it again without looping within a turn.

## Installation

### Install just this extension (via GitHub)

Configure package filtering in `~/.pi/agent/settings.json` (or `.pi/settings.json` in a project):

```json
{
  "packages": [
    {
      "source": "git:github.com/toumorokoshi/yft-pi-extensions",
      "extensions": ["packages/yft-update-pr-description/src/index.ts"]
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
pi -e ./packages/yft-update-pr-description/src/index.ts
```
