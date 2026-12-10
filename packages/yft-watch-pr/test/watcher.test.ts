import { describe, expect, it } from "vitest";
import {
  createInitialWatchState,
  diffPrSnapshot,
  formatAgentPrompt,
  formatStatusText,
  parseWatchCommand,
  type PrSnapshot,
} from "../src/watcher.js";

function makeSnapshot(overrides: Partial<PrSnapshot> = {}): PrSnapshot {
  return {
    number: 42,
    url: "https://github.com/toumorokoshi/yft-pi-extensions/pull/42",
    title: "feat: add watcher",
    state: "OPEN",
    isDraft: false,
    headRefOid: "aaaa1111",
    headRefName: "feat/watch-pr",
    baseRefName: "main",
    mergeable: "MERGEABLE",
    mergeStateStatus: "BLOCKED",
    checks: [],
    reviewThreads: [],
    comments: [],
    reviews: [],
    ...overrides,
  };
}

describe("parseWatchCommand", () => {
  it("parses empty args as start on current branch with 60s interval", () => {
    expect(parseWatchCommand("")).toEqual({
      action: "start",
      intervalSeconds: 60,
      includeExisting: true,
    });
  });

  it("parses stop, status, and check subcommands", () => {
    expect(parseWatchCommand("stop")).toEqual({ action: "stop" });
    expect(parseWatchCommand("off")).toEqual({ action: "stop" });
    expect(parseWatchCommand("status")).toEqual({ action: "status" });
    expect(parseWatchCommand("check")).toEqual({ action: "check" });
  });

  it("parses PR ref, --since-now, and --interval", () => {
    expect(parseWatchCommand("123 --since-now --interval 30")).toEqual({
      action: "start",
      prRef: "123",
      intervalSeconds: 30,
      includeExisting: false,
    });
    expect(parseWatchCommand("--interval=45 https://github.com/a/b/pull/9")).toEqual({
      action: "start",
      prRef: "https://github.com/a/b/pull/9",
      intervalSeconds: 45,
      includeExisting: true,
    });
  });

  it("rejects invalid intervals and unknown flags", () => {
    expect(parseWatchCommand("--interval 5").action).toBe("error");
    expect(parseWatchCommand("--bogus").action).toBe("error");
  });
});

describe("diffPrSnapshot", () => {
  it("detects new CI failures once per commit and resets when headRefOid changes", () => {
    const initial = makeSnapshot({
      checks: [
        {
          name: "lint",
          status: "COMPLETED",
          conclusion: "FAILURE",
          detailsUrl: "https://github.com/x/y/runs/1",
          workflowName: "CI",
        },
      ],
    });
    const state0 = createInitialWatchState(initial, { includeExisting: true });

    const first = diffPrSnapshot(state0, initial);
    expect(first.events).toHaveLength(1);
    expect(first.events[0]?.type).toBe("ci_failure");

    // Same commit, same failure -> no duplicate event
    const second = diffPrSnapshot(first.nextState, initial);
    expect(second.events).toHaveLength(0);

    // New commit with failure -> reported again
    const newCommit = makeSnapshot({
      headRefOid: "bbbb2222",
      checks: initial.checks,
    });
    const third = diffPrSnapshot(second.nextState, newCommit);
    expect(third.events).toHaveLength(1);
    expect(third.events[0]?.type).toBe("ci_failure");
  });

  it("detects human and actionable bot comments while ignoring resolved threads and noisy bots", () => {
    const base = makeSnapshot();
    const state0 = createInitialWatchState(base, { includeExisting: false });

    const updated = makeSnapshot({
      reviewThreads: [
        {
          id: "t1",
          isResolved: false,
          isOutdated: false,
          path: "src/index.ts",
          line: 10,
          comments: [
            {
              id: "c1",
              author: "cursor[bot]",
              isBot: true,
              body: "Bugbot: potential null dereference",
              createdAt: "2026-12-10T06:00:00Z",
              url: null,
            },
          ],
        },
        {
          id: "t2",
          isResolved: true,
          isOutdated: false,
          path: "src/old.ts",
          line: 3,
          comments: [
            {
              id: "c2",
              author: "reviewer",
              isBot: false,
              body: "Already fixed",
              createdAt: "2026-12-10T06:00:00Z",
              url: null,
            },
          ],
        },
      ],
      comments: [
        {
          id: "c3",
          author: "vercel[bot]",
          isBot: true,
          body: "Preview deployed!",
          createdAt: "2026-12-10T06:01:00Z",
          url: null,
        },
        {
          id: "c4",
          author: "alice",
          isBot: false,
          body: "Please add a unit test.",
          createdAt: "2026-12-10T06:02:00Z",
          url: null,
        },
      ],
    });

    const diff = diffPrSnapshot(state0, updated);
    expect(diff.events.map((e) => e.type)).toEqual(["review_thread_comment", "pr_comment"]);
    const prompt = formatAgentPrompt(updated, diff.events);
    expect(prompt).toContain("cursor[bot]");
    expect(prompt).toContain("src/index.ts:10");
    expect(prompt).toContain("alice");
    expect(prompt).not.toContain("vercel[bot]");
  });

  it("detects merge conflicts, branch behind, ready_to_merge, and stops on merged/closed", () => {
    const state0 = createInitialWatchState(makeSnapshot(), { includeExisting: false });

    const conflictSnap = makeSnapshot({
      mergeable: "CONFLICTING",
      mergeStateStatus: "DIRTY",
    });
    const conflictDiff = diffPrSnapshot(state0, conflictSnap);
    expect(conflictDiff.events.map((e) => e.type)).toEqual(["merge_conflict"]);

    const cleanSnap = makeSnapshot({
      headRefOid: "cccc3333",
      mergeable: "MERGEABLE",
      mergeStateStatus: "CLEAN",
      checks: [
        {
          name: "test",
          status: "COMPLETED",
          conclusion: "SUCCESS",
          detailsUrl: null,
          workflowName: "CI",
        },
      ],
    });
    const cleanDiff = diffPrSnapshot(conflictDiff.nextState, cleanSnap);
    expect(cleanDiff.events.map((e) => e.type)).toEqual(["ready_to_merge"]);
    expect(formatAgentPrompt(cleanSnap, cleanDiff.events)).toBeNull();

    const mergedDiff = diffPrSnapshot(cleanDiff.nextState, makeSnapshot({ state: "MERGED" }));
    expect(mergedDiff.shouldStop).toBe(true);
    expect(mergedDiff.events.map((e) => e.type)).toEqual(["merged"]);
  });
});

describe("formatStatusText", () => {
  it("summarizes failing, running, and unresolved counts", () => {
    const snap = makeSnapshot({
      checks: [
        {
          name: "lint",
          status: "COMPLETED",
          conclusion: "FAILURE",
          detailsUrl: null,
          workflowName: null,
        },
        {
          name: "test",
          status: "IN_PROGRESS",
          conclusion: null,
          detailsUrl: null,
          workflowName: null,
        },
      ],
      reviewThreads: [
        { id: "t1", isResolved: false, isOutdated: false, path: "a.ts", line: 1, comments: [] },
      ],
    });
    expect(formatStatusText(snap, "#42")).toBe(
      "PR #42: watching (1 failing, 1 running, 1 unresolved)",
    );
  });
});
