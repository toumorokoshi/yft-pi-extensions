export type PrTriggerCommand = "gh pr create" | "git push";

export const POST_TOOL_PR_DESCRIPTION_NOTE =
  "\n\n[yft-update-pr-description] Note: A PR was created or commits were pushed. Run `/skill:yft-pr-commit-description` (or follow the `yft-pr-commit-description` skill) to update the PR description.";

const GH_PR_CREATE_RE = /\bgh\s+pr\s+create\b/;
const GIT_PUSH_RE = /\bgit\s+push\b/;

/**
 * Detects whether a shell command invokes `gh pr create` or `git push`.
 * Returns the matched trigger command, or null if neither is present.
 */
export function detectPrTriggerInCommand(command: string): PrTriggerCommand | null {
  if (GH_PR_CREATE_RE.test(command)) {
    return "gh pr create";
  }

  if (GIT_PUSH_RE.test(command)) {
    return "git push";
  }

  return null;
}

/**
 * Pure predicate for `tool_result` events: returns true when a successful `bash`
 * tool call ran `gh pr create` or `git push` and we have not already notified
 * in the current agent turn.
 */
export function shouldAppendPrDescriptionNote(
  toolName: string,
  input: Record<string, unknown>,
  isError: boolean,
  alreadyNotifiedInTurn: boolean,
): boolean {
  if (isError || alreadyNotifiedInTurn || toolName !== "bash") {
    return false;
  }

  const command = typeof input.command === "string" ? input.command : "";
  return detectPrTriggerInCommand(command) !== null;
}
