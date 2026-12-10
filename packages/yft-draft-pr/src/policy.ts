export const DRAFT_PR_SYSTEM_INSTRUCTION =
  "Policy (yft-draft-pr): Always create GitHub pull requests as drafts (--draft). " +
  "Never publish a PR or mark it ready for review unless the user explicitly runs /yft-allow-publish.";

export const PUBLISH_BLOCKED_REASON =
  "Blocked by yft-draft-pr: PRs must remain drafts unless the user explicitly runs /yft-allow-publish.";

export const POST_TOOL_DRAFT_NOTE =
  "[yft-draft-pr] Note: --draft was automatically enforced on this PR creation. The PR is currently a draft.";

export interface ShellEvaluationResult {
  command: string;
  autoCorrected: boolean;
  isPublishAttempt: boolean;
  blocked: boolean;
  reason?: string;
}

export interface ToolCallPolicyResult {
  blocked: boolean;
  reason?: string;
  autoCorrected: boolean;
  consumedPublishAllowance: boolean;
}

interface ShellPart {
  segment: string;
  separator: string;
}

/**
 * Splits a shell command into segments and their trailing separators (`&&`, `||`, `;`, `|`, `\n`),
 * respecting single quotes, double quotes, and backslash escapes.
 */
export function splitShellSegments(command: string): ShellPart[] {
  const parts: ShellPart[] = [];
  let current = "";
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let escaped = false;

  for (let i = 0; i < command.length; i++) {
    const ch = command[i] ?? "";

    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }

    if (ch === "\\" && !inSingleQuote) {
      current += ch;
      escaped = true;
      continue;
    }

    if (ch === "'" && !inDoubleQuote) {
      inSingleQuote = !inSingleQuote;
      current += ch;
      continue;
    }

    if (ch === '"' && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
      current += ch;
      continue;
    }

    if (!inSingleQuote && !inDoubleQuote) {
      const twoChar = command.slice(i, i + 2);
      if (twoChar === "&&" || twoChar === "||") {
        parts.push({ segment: current, separator: twoChar });
        current = "";
        i += 1;
        continue;
      }

      if (ch === ";" || ch === "|" || ch === "\n") {
        parts.push({ segment: current, separator: ch });
        current = "";
        continue;
      }
    }

    current += ch;
  }

  parts.push({ segment: current, separator: "" });
  return parts;
}

/**
 * Extracts whitespace-separated tokens from a shell segment outside of quotes,
 * preserving whether each token was unquoted.
 */
function extractUnquotedTokens(text: string): Array<{ value: string; start: number; end: number }> {
  const tokens: Array<{ value: string; start: number; end: number }> = [];
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let escaped = false;
  let tokenStart = -1;
  let current = "";
  let hasQuote = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? "";

    if (escaped) {
      if (tokenStart === -1) tokenStart = i - 1;
      current += ch;
      escaped = false;
      continue;
    }

    if (ch === "\\" && !inSingleQuote) {
      if (tokenStart === -1) tokenStart = i;
      current += ch;
      escaped = true;
      continue;
    }

    if (ch === "'" && !inDoubleQuote) {
      if (tokenStart === -1) tokenStart = i;
      inSingleQuote = !inSingleQuote;
      hasQuote = true;
      current += ch;
      continue;
    }

    if (ch === '"' && !inSingleQuote) {
      if (tokenStart === -1) tokenStart = i;
      inDoubleQuote = !inDoubleQuote;
      hasQuote = true;
      current += ch;
      continue;
    }

    if (!inSingleQuote && !inDoubleQuote && /\s/.test(ch)) {
      if (tokenStart !== -1) {
        if (!hasQuote) {
          tokens.push({ value: current, start: tokenStart, end: i });
        }
        tokenStart = -1;
        current = "";
        hasQuote = false;
      }
      continue;
    }

    if (tokenStart === -1) tokenStart = i;
    current += ch;
  }

  if (tokenStart !== -1 && !hasQuote) {
    tokens.push({ value: current, start: tokenStart, end: text.length });
  }

  return tokens;
}

function hasUnquotedFlag(args: string, flags: readonly string[]): boolean {
  const tokens = extractUnquotedTokens(args);
  return tokens.some((token) => flags.includes(token.value));
}

function replaceUnquotedDraftFalse(args: string): { updated: string; changed: boolean } {
  const tokens = extractUnquotedTokens(args);
  const targets = tokens.filter((token) => token.value === "--draft=false");
  if (targets.length === 0) {
    return { updated: args, changed: false };
  }

  let updated = args;
  for (let i = targets.length - 1; i >= 0; i--) {
    const target = targets[i];
    if (!target) continue;
    updated = `${updated.slice(0, target.start)}--draft${updated.slice(target.end)}`;
  }

  return { updated, changed: true };
}

const LEADING_ENV_RE =
  /^(\s*(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s]+)\s+)*)(gh\s+pr\s+create\b)([\s\S]*)$/;
const GH_PR_READY_RE =
  /^\s*(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s]+)\s+)*gh\s+pr\s+ready\b([\s\S]*)$/;
const GH_API_RE =
  /^(\s*(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s]+)\s+)*)(gh\s+api\b)([\s\S]*)$/;

function isPullsCreateEndpoint(segment: string): boolean {
  return /(?:^|[\s/"'])repos\/[^/\s]+\/[^/\s]+\/pulls(?:[\s"']|$)/.test(segment);
}

function isPullsUpdateEndpoint(segment: string): boolean {
  return /(?:^|[\s/"'])repos\/[^/\s]+\/[^/\s]+\/pulls\/\d+(?:[\s"']|$)/.test(segment);
}

function isPatchMethod(segment: string): boolean {
  return /(?:^|\s)(?:-X\s*PATCH|--method(?:=|\s+)PATCH)(?:\s|$)/i.test(segment);
}

function evaluateSegment(
  segment: string,
  publishAllowed: boolean,
): { segment: string; autoCorrected: boolean; isPublishAttempt: boolean } {
  // 1. `gh pr ready` (unless `--undo`, which converts back to draft)
  const readyMatch = GH_PR_READY_RE.exec(segment);
  if (readyMatch) {
    const rest = readyMatch[1] ?? "";
    if (!hasUnquotedFlag(rest, ["--undo"])) {
      return { segment, autoCorrected: false, isPublishAttempt: true };
    }
    return { segment, autoCorrected: false, isPublishAttempt: false };
  }

  // 2. GraphQL markPullRequestReadyForReview mutation
  if (/markPullRequestReadyForReview\b/.test(segment)) {
    return { segment, autoCorrected: false, isPublishAttempt: true };
  }

  // 3. `gh pr create` -> ensure `--draft`
  const createMatch = LEADING_ENV_RE.exec(segment);
  if (createMatch) {
    const prefix = createMatch[1] ?? "";
    const cmd = createMatch[2] ?? "gh pr create";
    const rest = createMatch[3] ?? "";

    const { updated: restWithoutFalse, changed: replacedFalse } = replaceUnquotedDraftFalse(rest);
    if (replacedFalse) {
      return {
        segment: `${prefix}${cmd}${restWithoutFalse}`,
        autoCorrected: true,
        isPublishAttempt: false,
      };
    }

    if (hasUnquotedFlag(rest, ["--draft", "-d", "--draft=true"])) {
      return { segment, autoCorrected: false, isPublishAttempt: false };
    }

    return {
      segment: `${prefix}${cmd} --draft${rest}`,
      autoCorrected: true,
      isPublishAttempt: false,
    };
  }

  // 4. `gh api` targeting `/pulls` or `/pulls/<number>`
  const apiMatch = GH_API_RE.exec(segment);
  if (apiMatch) {
    const rest = apiMatch[3] ?? "";
    const setsDraftFalse = /(?:^|\s)(?:-[fF]\s*draft=false|draft:=false)\b/.test(rest);

    if (isPullsUpdateEndpoint(segment) || isPatchMethod(segment)) {
      if (setsDraftFalse || /"draft"\s*:\s*false/.test(segment)) {
        return { segment, autoCorrected: false, isPublishAttempt: true };
      }
      return { segment, autoCorrected: false, isPublishAttempt: false };
    }

    if (isPullsCreateEndpoint(segment)) {
      if (setsDraftFalse) {
        const updated = segment.replace(
          /(-[fF]\s*)draft=false\b|(draft):=false\b/g,
          (_m, flagPrefix: string | undefined, bareKey: string | undefined) =>
            flagPrefix ? `${flagPrefix}draft=true` : `${bareKey}:=true`,
        );
        return { segment: updated, autoCorrected: true, isPublishAttempt: false };
      }

      const hasDraftTrue = /(?:^|\s)(?:-[fF]\s*draft=true|draft:=true)\b/.test(rest);
      if (!hasDraftTrue && !/"draft"\s*:\s*true/.test(segment)) {
        return {
          segment: `${segment.trimEnd()} -F draft=true`,
          autoCorrected: true,
          isPublishAttempt: false,
        };
      }
    }
  }

  // 5. `curl` targeting GitHub PR endpoints with `"draft": false`
  if (
    /\bcurl\b/.test(segment) &&
    /api\.github\.com\/repos\/[^/\s]+\/[^/\s]+\/pulls/.test(segment) &&
    /"draft"\s*:\s*false/.test(segment)
  ) {
    if (isPullsUpdateEndpoint(segment) || isPatchMethod(segment)) {
      return { segment, autoCorrected: false, isPublishAttempt: true };
    }
    if (!publishAllowed) {
      return {
        segment: segment.replace(/"draft"\s*:\s*false/g, '"draft": true'),
        autoCorrected: true,
        isPublishAttempt: false,
      };
    }
  }

  return { segment, autoCorrected: false, isPublishAttempt: false };
}

/**
 * Evaluates and optionally rewrites a shell command to enforce draft PR creation
 * and block publishing unless `publishAllowed` is true.
 */
export function evaluateShellCommand(
  command: string,
  publishAllowed: boolean,
): ShellEvaluationResult {
  const parts = splitShellSegments(command);
  let autoCorrected = false;
  let isPublishAttempt = false;

  const rewrittenParts = parts.map((part) => {
    const result = evaluateSegment(part.segment, publishAllowed);
    if (result.autoCorrected) autoCorrected = true;
    if (result.isPublishAttempt) isPublishAttempt = true;
    return `${result.segment}${part.separator}`;
  });

  if (isPublishAttempt && !publishAllowed) {
    return {
      command,
      autoCorrected: false,
      isPublishAttempt: true,
      blocked: true,
      reason: PUBLISH_BLOCKED_REASON,
    };
  }

  return {
    command: rewrittenParts.join(""),
    autoCorrected,
    isPublishAttempt,
    blocked: false,
  };
}

function isCreatePrToolName(toolName: string): boolean {
  return /(?:^|_)create_pull_request$|(?:^|_)create_pr$/i.test(toolName);
}

function isUpdatePrToolName(toolName: string): boolean {
  return /(?:^|_)update_pull_request$|(?:^|_)update_pr$/i.test(toolName);
}

/**
 * Evaluates a tool call event's `toolName` and mutable `input` object,
 * mutating `input` in place when auto-correcting PR creation to draft.
 */
export function evaluateToolCall(
  toolName: string,
  input: Record<string, unknown>,
  publishAllowed: boolean,
): ToolCallPolicyResult {
  if ((toolName === "bash" || toolName === "powershell") && typeof input.command === "string") {
    const res = evaluateShellCommand(input.command, publishAllowed);
    if (res.blocked) {
      return {
        blocked: true,
        reason: res.reason,
        autoCorrected: false,
        consumedPublishAllowance: false,
      };
    }

    if (res.autoCorrected) {
      input.command = res.command;
    }

    return {
      blocked: false,
      autoCorrected: res.autoCorrected,
      consumedPublishAllowance: res.isPublishAttempt && publishAllowed,
    };
  }

  if (isCreatePrToolName(toolName)) {
    const autoCorrected = input.draft !== true;
    if (autoCorrected) {
      input.draft = true;
    }
    return {
      blocked: false,
      autoCorrected,
      consumedPublishAllowance: false,
    };
  }

  if (isUpdatePrToolName(toolName)) {
    const isPublishAttempt =
      input.draft === false || input.ready === true || input.mark_ready === true;
    if (isPublishAttempt && !publishAllowed) {
      return {
        blocked: true,
        reason: PUBLISH_BLOCKED_REASON,
        autoCorrected: false,
        consumedPublishAllowance: false,
      };
    }
    return {
      blocked: false,
      autoCorrected: false,
      consumedPublishAllowance: isPublishAttempt && publishAllowed,
    };
  }

  return {
    blocked: false,
    autoCorrected: false,
    consumedPublishAllowance: false,
  };
}
