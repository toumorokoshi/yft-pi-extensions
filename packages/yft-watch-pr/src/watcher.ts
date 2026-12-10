export const DEFAULT_POLL_INTERVAL_SECONDS = 60;
export const MIN_POLL_INTERVAL_SECONDS = 10;

/**
 * Informational-only bots ignored by default so they don't wake the agent.
 * Actionable review bots (e.g. cursor[bot], bugbot[bot], coderabbitai[bot],
 * copilot-pull-request-reviewer[bot]) are intentionally NOT in this list.
 */
export const DEFAULT_IGNORED_BOTS = new Set([
  "vercel[bot]",
  "netlify[bot]",
  "codecov[bot]",
  "coveralls[bot]",
  "dependabot[bot]",
  "renovate[bot]",
]);

export const FAILING_CHECK_CONCLUSIONS = new Set([
  "FAILURE",
  "TIMED_OUT",
  "ACTION_REQUIRED",
  "STARTUP_FAILURE",
  "ERROR",
]);

export const PENDING_CHECK_STATUSES = new Set([
  "IN_PROGRESS",
  "QUEUED",
  "PENDING",
  "WAITING",
  "REQUESTED",
]);

export interface PrCheckRun {
  name: string;
  status: string;
  conclusion: string | null;
  detailsUrl: string | null;
  workflowName: string | null;
}

export interface PrComment {
  id: string;
  author: string;
  isBot: boolean;
  body: string;
  createdAt: string;
  url: string | null;
}

export interface PrReviewThread {
  id: string;
  isResolved: boolean;
  isOutdated: boolean;
  path: string | null;
  line: number | null;
  comments: PrComment[];
}

export interface PrReview {
  id: string;
  author: string;
  isBot: boolean;
  state: string;
  body: string;
  submittedAt: string;
  url: string | null;
}

export interface PrSnapshot {
  number: number;
  url: string;
  title: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  isDraft: boolean;
  headRefOid: string;
  headRefName: string;
  baseRefName: string;
  mergeable: string;
  mergeStateStatus: string;
  checks: PrCheckRun[];
  reviewThreads: PrReviewThread[];
  comments: PrComment[];
  reviews: PrReview[];
}

export interface WatchState {
  prNumber: number;
  prUrl: string;
  headRefOid: string;
  seenCommentIds: ReadonlySet<string>;
  seenReviewIds: ReadonlySet<string>;
  reportedFailures: ReadonlySet<string>;
  reportedConflictForHead: string | null;
  reportedBehindForHead: string | null;
  reportedReadyForHead: string | null;
  ignoredBots: ReadonlySet<string>;
}

export type WatchEvent =
  | { type: "ci_failure"; check: PrCheckRun }
  | { type: "review_thread_comment"; thread: PrReviewThread; comment: PrComment }
  | { type: "pr_comment"; comment: PrComment }
  | { type: "changes_requested"; review: PrReview }
  | { type: "merge_conflict"; baseRefName: string }
  | { type: "branch_behind"; baseRefName: string }
  | { type: "ready_to_merge" }
  | { type: "merged" }
  | { type: "closed" };

export interface DiffResult {
  nextState: WatchState;
  events: WatchEvent[];
  shouldStop: boolean;
}

export type WatchCommand =
  | { action: "start"; prRef?: string; intervalSeconds: number; includeExisting: boolean }
  | { action: "stop" }
  | { action: "status" }
  | { action: "check" }
  | { action: "error"; message: string };

/**
 * Parses `/yft-watch-pr` command arguments into a structured command.
 */
export function parseWatchCommand(rawArgs: string): WatchCommand {
  const tokens = rawArgs.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return {
      action: "start",
      intervalSeconds: DEFAULT_POLL_INTERVAL_SECONDS,
      includeExisting: true,
    };
  }

  const first = tokens[0]?.toLowerCase() ?? "";
  if (first === "stop" || first === "off" || first === "cancel") {
    return { action: "stop" };
  }
  if (first === "status") {
    return { action: "status" };
  }
  if (first === "check" || first === "now") {
    return { action: "check" };
  }

  let intervalSeconds = DEFAULT_POLL_INTERVAL_SECONDS;
  let includeExisting = true;
  let prRef: string | undefined;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) {
      continue;
    }
    if (token === "--since-now") {
      includeExisting = false;
      continue;
    }
    if (token === "--interval" || token === "-i") {
      const next = tokens[i + 1];
      const parsed = next ? Number(next) : NaN;
      if (!Number.isFinite(parsed) || parsed < MIN_POLL_INTERVAL_SECONDS) {
        return {
          action: "error",
          message: `Invalid interval "${next ?? ""}". Must be a number >= ${MIN_POLL_INTERVAL_SECONDS} seconds.`,
        };
      }
      intervalSeconds = Math.floor(parsed);
      i += 1;
      continue;
    }
    if (token.startsWith("--interval=")) {
      const value = token.slice("--interval=".length);
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < MIN_POLL_INTERVAL_SECONDS) {
        return {
          action: "error",
          message: `Invalid interval "${value}". Must be a number >= ${MIN_POLL_INTERVAL_SECONDS} seconds.`,
        };
      }
      intervalSeconds = Math.floor(parsed);
      continue;
    }
    if (token.startsWith("-")) {
      return { action: "error", message: `Unknown option: ${token}` };
    }
    if (prRef !== undefined) {
      return { action: "error", message: `Unexpected argument: ${token}` };
    }
    prRef = token;
  }

  return {
    action: "start",
    ...(prRef !== undefined ? { prRef } : {}),
    intervalSeconds,
    includeExisting,
  };
}

/**
 * Builds the unique key for tracking a check failure on a specific commit.
 */
export function failureKey(headRefOid: string, checkName: string): string {
  return `${headRefOid}:${checkName}`;
}

/**
 * Creates the initial watcher state from a PR snapshot.
 * When `includeExisting` is false, existing comments, reviews, and failures
 * are marked as already seen so only future updates trigger the agent.
 */
export function createInitialWatchState(
  snapshot: PrSnapshot,
  options: { includeExisting: boolean; ignoredBots?: ReadonlySet<string> } = {
    includeExisting: true,
  },
): WatchState {
  const ignoredBots = options.ignoredBots ?? DEFAULT_IGNORED_BOTS;

  if (options.includeExisting) {
    return {
      prNumber: snapshot.number,
      prUrl: snapshot.url,
      headRefOid: snapshot.headRefOid,
      seenCommentIds: new Set(),
      seenReviewIds: new Set(),
      reportedFailures: new Set(),
      reportedConflictForHead: null,
      reportedBehindForHead: null,
      reportedReadyForHead: null,
      ignoredBots,
    };
  }

  const seenCommentIds = new Set<string>();
  for (const comment of snapshot.comments) {
    seenCommentIds.add(comment.id);
  }
  for (const thread of snapshot.reviewThreads) {
    for (const comment of thread.comments) {
      seenCommentIds.add(comment.id);
    }
  }

  const seenReviewIds = new Set(snapshot.reviews.map((review) => review.id));
  const reportedFailures = new Set<string>();
  for (const check of snapshot.checks) {
    if (isCheckFailing(check)) {
      reportedFailures.add(failureKey(snapshot.headRefOid, check.name));
    }
  }

  return {
    prNumber: snapshot.number,
    prUrl: snapshot.url,
    headRefOid: snapshot.headRefOid,
    seenCommentIds,
    seenReviewIds,
    reportedFailures,
    reportedConflictForHead: isConflicting(snapshot) ? snapshot.headRefOid : null,
    reportedBehindForHead: isBehind(snapshot) ? snapshot.headRefOid : null,
    reportedReadyForHead: isReadyToMerge(snapshot) ? snapshot.headRefOid : null,
    ignoredBots,
  };
}

export function isCheckFailing(check: PrCheckRun): boolean {
  return check.conclusion !== null && FAILING_CHECK_CONCLUSIONS.has(check.conclusion.toUpperCase());
}

export function isCheckPending(check: PrCheckRun): boolean {
  const status = check.status.toUpperCase();
  if (PENDING_CHECK_STATUSES.has(status)) {
    return true;
  }
  return status !== "COMPLETED" && check.conclusion === null;
}

export function isConflicting(snapshot: PrSnapshot): boolean {
  return snapshot.mergeable === "CONFLICTING" || snapshot.mergeStateStatus === "DIRTY";
}

export function isBehind(snapshot: PrSnapshot): boolean {
  return snapshot.mergeStateStatus === "BEHIND";
}

export function isReadyToMerge(snapshot: PrSnapshot): boolean {
  if (snapshot.state !== "OPEN" || snapshot.isDraft) {
    return false;
  }
  if (snapshot.mergeStateStatus !== "CLEAN" && snapshot.mergeStateStatus !== "HAS_HOOKS") {
    return false;
  }
  if (snapshot.checks.some((check) => isCheckPending(check) || isCheckFailing(check))) {
    return false;
  }
  const hasUnresolvedThread = snapshot.reviewThreads.some(
    (thread) => !thread.isResolved && !thread.isOutdated,
  );
  return !hasUnresolvedThread;
}

function isIgnoredComment(comment: PrComment, ignoredBots: ReadonlySet<string>): boolean {
  return comment.isBot && ignoredBots.has(comment.author.toLowerCase());
}

/**
 * Purely diffs a new PR snapshot against the previous watcher state,
 * returning the updated state, any newly detected events, and whether
 * watching should stop (e.g. merged or closed).
 */
export function diffPrSnapshot(state: WatchState, snapshot: PrSnapshot): DiffResult {
  if (snapshot.state === "MERGED") {
    return {
      nextState: { ...state, headRefOid: snapshot.headRefOid },
      events: [{ type: "merged" }],
      shouldStop: true,
    };
  }

  if (snapshot.state === "CLOSED") {
    return {
      nextState: { ...state, headRefOid: snapshot.headRefOid },
      events: [{ type: "closed" }],
      shouldStop: true,
    };
  }

  const headChanged = snapshot.headRefOid !== state.headRefOid;
  const reportedFailures = headChanged ? new Set<string>() : new Set(state.reportedFailures);
  const seenCommentIds = new Set(state.seenCommentIds);
  const seenReviewIds = new Set(state.seenReviewIds);
  const events: WatchEvent[] = [];

  for (const check of snapshot.checks) {
    if (!isCheckFailing(check)) {
      continue;
    }
    const key = failureKey(snapshot.headRefOid, check.name);
    if (!reportedFailures.has(key)) {
      reportedFailures.add(key);
      events.push({ type: "ci_failure", check });
    }
  }

  for (const thread of snapshot.reviewThreads) {
    if (thread.isResolved || thread.isOutdated) {
      for (const comment of thread.comments) {
        seenCommentIds.add(comment.id);
      }
      continue;
    }
    for (const comment of thread.comments) {
      if (seenCommentIds.has(comment.id)) {
        continue;
      }
      seenCommentIds.add(comment.id);
      if (!isIgnoredComment(comment, state.ignoredBots)) {
        events.push({ type: "review_thread_comment", thread, comment });
      }
    }
  }

  for (const comment of snapshot.comments) {
    if (seenCommentIds.has(comment.id)) {
      continue;
    }
    seenCommentIds.add(comment.id);
    if (!isIgnoredComment(comment, state.ignoredBots)) {
      events.push({ type: "pr_comment", comment });
    }
  }

  for (const review of snapshot.reviews) {
    if (seenReviewIds.has(review.id)) {
      continue;
    }
    seenReviewIds.add(review.id);
    if (
      review.state === "CHANGES_REQUESTED" &&
      !(review.isBot && state.ignoredBots.has(review.author.toLowerCase()))
    ) {
      events.push({ type: "changes_requested", review });
    }
  }

  let reportedConflictForHead = headChanged ? null : state.reportedConflictForHead;
  if (isConflicting(snapshot) && reportedConflictForHead !== snapshot.headRefOid) {
    reportedConflictForHead = snapshot.headRefOid;
    events.push({ type: "merge_conflict", baseRefName: snapshot.baseRefName });
  }

  let reportedBehindForHead = headChanged ? null : state.reportedBehindForHead;
  if (isBehind(snapshot) && reportedBehindForHead !== snapshot.headRefOid) {
    reportedBehindForHead = snapshot.headRefOid;
    events.push({ type: "branch_behind", baseRefName: snapshot.baseRefName });
  }

  let reportedReadyForHead = headChanged ? null : state.reportedReadyForHead;
  if (isReadyToMerge(snapshot) && reportedReadyForHead !== snapshot.headRefOid) {
    reportedReadyForHead = snapshot.headRefOid;
    events.push({ type: "ready_to_merge" });
  }

  return {
    nextState: {
      ...state,
      headRefOid: snapshot.headRefOid,
      seenCommentIds,
      seenReviewIds,
      reportedFailures,
      reportedConflictForHead,
      reportedBehindForHead,
      reportedReadyForHead,
    },
    events,
    shouldStop: false,
  };
}

/**
 * Formats actionable events into a prompt for the Pi agent.
 * Returns null if none of the events require agent action.
 */
export function formatAgentPrompt(snapshot: PrSnapshot, events: WatchEvent[]): string | null {
  const actionable = events.filter(
    (event) =>
      event.type !== "ready_to_merge" && event.type !== "merged" && event.type !== "closed",
  );

  if (actionable.length === 0) {
    return null;
  }

  const lines: string[] = [
    `[yft-watch-pr] PR #${snapshot.number} (${snapshot.title}) has ${actionable.length} update(s) requiring attention:`,
    `URL: ${snapshot.url} | Head: ${snapshot.headRefName} (${snapshot.headRefOid.slice(0, 7)})`,
    "",
  ];

  for (const event of actionable) {
    switch (event.type) {
      case "ci_failure": {
        const workflow = event.check.workflowName ? ` (${event.check.workflowName})` : "";
        const url = event.check.detailsUrl ? ` — ${event.check.detailsUrl}` : "";
        lines.push(
          `- **CI Failure**: \`${event.check.name}\`${workflow} concluded with \`${event.check.conclusion}\`${url}`,
        );
        break;
      }
      case "review_thread_comment": {
        const location =
          event.thread.path !== null
            ? `${event.thread.path}${event.thread.line !== null ? `:${event.thread.line}` : ""}`
            : "unknown location";
        const botTag = event.comment.isBot ? " [bot]" : "";
        lines.push(
          `- **Review Comment** by \`${event.comment.author}\`${botTag} on \`${location}\`:\n  > ${event.comment.body.replace(/\n/g, "\n  > ")}`,
        );
        break;
      }
      case "pr_comment": {
        const botTag = event.comment.isBot ? " [bot]" : "";
        lines.push(
          `- **PR Comment** by \`${event.comment.author}\`${botTag}:\n  > ${event.comment.body.replace(/\n/g, "\n  > ")}`,
        );
        break;
      }
      case "changes_requested": {
        const botTag = event.review.isBot ? " [bot]" : "";
        const body = event.review.body.trim() || "(no review body)";
        lines.push(
          `- **Changes Requested** by \`${event.review.author}\`${botTag}:\n  > ${body.replace(/\n/g, "\n  > ")}`,
        );
        break;
      }
      case "merge_conflict": {
        lines.push(
          `- **Merge Conflict**: Branch has conflicts with \`${event.baseRefName}\`. Rebase or merge \`${event.baseRefName}\` and resolve conflicts.`,
        );
        break;
      }
      case "branch_behind": {
        lines.push(
          `- **Branch Behind**: Branch is behind \`${event.baseRefName}\` and requires updating before merge.`,
        );
        break;
      }
    }
  }

  lines.push(
    "",
    "Please investigate and address these items (fix CI failures, respond to/resolve valid review feedback, or resolve conflicts), then push your changes.",
  );

  return lines.join("\n");
}

/**
 * Formats a concise statusline string for Pi's footer.
 */
export function formatStatusText(snapshot: PrSnapshot | null, prRef: string): string {
  if (!snapshot) {
    return `PR ${prRef}: watching`;
  }
  const failing = snapshot.checks.filter(isCheckFailing).length;
  const pending = snapshot.checks.filter(isCheckPending).length;
  const unresolved = snapshot.reviewThreads.filter((t) => !t.isResolved && !t.isOutdated).length;

  const parts: string[] = [];
  if (failing > 0) parts.push(`${failing} failing`);
  if (pending > 0) parts.push(`${pending} running`);
  if (unresolved > 0) parts.push(`${unresolved} unresolved`);
  if (isConflicting(snapshot)) parts.push("conflict");
  if (parts.length === 0 && isReadyToMerge(snapshot)) parts.push("ready to merge");

  const summary = parts.length > 0 ? ` (${parts.join(", ")})` : "";
  return `PR #${snapshot.number}: watching${summary}`;
}
