import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createYftWatchPrExtension, type KeepAliveProcess } from "../src/index.js";

function makeGraphqlPayload(
  overrides: {
    state?: "OPEN" | "CLOSED" | "MERGED";
    headRefOid?: string;
    checks?: Array<{ name: string; status: string; conclusion: string | null }>;
  } = {},
) {
  return JSON.stringify({
    data: {
      repository: {
        pullRequest: {
          number: 42,
          url: "https://github.com/toumorokoshi/yft-pi-extensions/pull/42",
          title: "feat: watcher",
          state: overrides.state ?? "OPEN",
          isDraft: false,
          headRefOid: overrides.headRefOid ?? "aaaa1111",
          headRefName: "feat/watch-pr",
          baseRefName: "main",
          mergeable: "MERGEABLE",
          mergeStateStatus: "BLOCKED",
          comments: { nodes: [] },
          reviews: { nodes: [] },
          reviewThreads: { nodes: [] },
          commits: {
            nodes: [
              {
                commit: {
                  statusCheckRollup: {
                    contexts: {
                      nodes: (overrides.checks ?? []).map((check) => ({
                        __typename: "CheckRun",
                        name: check.name,
                        status: check.status,
                        conclusion: check.conclusion,
                        detailsUrl: null,
                        checkSuite: null,
                      })),
                    },
                  },
                },
              },
            ],
          },
        },
      },
    },
  });
}

describe("yft-watch-pr extension", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("spawns keep-alive on start, polls every 60s, sends followUp message on failure, and kills keep-alive on stop/merge", async () => {
    const killMock = vi.fn(() => true);
    const keepAliveProcess: KeepAliveProcess = { kill: killMock };
    const spawnKeepAlive = vi.fn(() => keepAliveProcess);

    const commands = new Map<
      string,
      { handler: (args: string, ctx: ExtensionContext) => Promise<void> }
    >();
    const handlers = new Map<
      string,
      Array<(event: unknown, ctx: ExtensionContext) => Promise<void>>
    >();

    let pollCount = 0;
    const execMock = vi.fn(async (_cmd: string, args: string[]) => {
      if (args[0] === "pr" && args[1] === "view") {
        return {
          stdout: JSON.stringify({
            number: 42,
            url: "https://github.com/toumorokoshi/yft-pi-extensions/pull/42",
          }),
          stderr: "",
          code: 0,
          killed: false,
        };
      }
      pollCount += 1;
      if (pollCount === 1) {
        return { stdout: makeGraphqlPayload(), stderr: "", code: 0, killed: false };
      }
      if (pollCount === 2) {
        return {
          stdout: makeGraphqlPayload({
            checks: [{ name: "test", status: "COMPLETED", conclusion: "FAILURE" }],
          }),
          stderr: "",
          code: 0,
          killed: false,
        };
      }
      return {
        stdout: makeGraphqlPayload({ state: "MERGED" }),
        stderr: "",
        code: 0,
        killed: false,
      };
    });

    const sendMessageMock = vi.fn();
    const notifyMock = vi.fn();
    const setStatusMock = vi.fn();

    const pi = {
      registerCommand: vi.fn(
        (
          name: string,
          def: { handler: (args: string, ctx: ExtensionContext) => Promise<void> },
        ) => {
          commands.set(name, def);
        },
      ),
      on: vi.fn((event: string, fn: (event: unknown, ctx: ExtensionContext) => Promise<void>) => {
        const list = handlers.get(event) ?? [];
        list.push(fn);
        handlers.set(event, list);
      }),
      exec: execMock,
      sendMessage: sendMessageMock,
    } as unknown as ExtensionAPI;

    const ctx = {
      cwd: "/tmp/worktree-repo",
      ui: {
        notify: notifyMock,
        setStatus: setStatusMock,
      },
    } as unknown as ExtensionContext;

    const register = createYftWatchPrExtension({ spawnKeepAlive });
    register(pi);

    const command = commands.get("yft-watch-pr");
    expect(command).toBeDefined();

    await command!.handler("", ctx);
    expect(execMock).toHaveBeenCalledWith("gh", ["pr", "view", "--json", "number,url"], {
      cwd: "/tmp/worktree-repo",
    });
    expect(spawnKeepAlive).toHaveBeenCalledTimes(1);
    expect(killMock).not.toHaveBeenCalled();
    expect(sendMessageMock).not.toHaveBeenCalled();

    // Advance 60s -> poll 2 detects CI failure and wakes agent
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sendMessageMock).toHaveBeenCalledTimes(1);
    expect(sendMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        customType: "yft-watch-pr",
        content: expect.stringContaining("CI Failure"),
      }),
      { triggerTurn: true, deliverAs: "followUp" },
    );

    // Advance 60s -> poll 3 sees MERGED, stops watcher and kills keep-alive process
    await vi.advanceTimersByTimeAsync(60_000);
    expect(killMock).toHaveBeenCalledWith("SIGTERM");
    expect(setStatusMock).toHaveBeenLastCalledWith("yft-watch-pr", undefined);
  });

  it("kills keep-alive process on manual stop and session_shutdown", async () => {
    const killMock = vi.fn(() => true);
    const spawnKeepAlive = vi.fn(() => ({ kill: killMock }));

    const commands = new Map<
      string,
      { handler: (args: string, ctx: ExtensionContext) => Promise<void> }
    >();
    const handlers = new Map<
      string,
      Array<(event: unknown, ctx: ExtensionContext) => Promise<void>>
    >();

    const pi = {
      registerCommand: vi.fn(
        (
          name: string,
          def: { handler: (args: string, ctx: ExtensionContext) => Promise<void> },
        ) => {
          commands.set(name, def);
        },
      ),
      on: vi.fn((event: string, fn: (event: unknown, ctx: ExtensionContext) => Promise<void>) => {
        const list = handlers.get(event) ?? [];
        list.push(fn);
        handlers.set(event, list);
      }),
      exec: vi.fn(async (_cmd: string, args: string[]) => {
        if (args[0] === "pr") {
          return {
            stdout: JSON.stringify({
              number: 42,
              url: "https://github.com/toumorokoshi/yft-pi-extensions/pull/42",
            }),
            stderr: "",
            code: 0,
            killed: false,
          };
        }
        return { stdout: makeGraphqlPayload(), stderr: "", code: 0, killed: false };
      }),
      sendMessage: vi.fn(),
    } as unknown as ExtensionAPI;

    const ctx = {
      ui: {
        notify: vi.fn(),
        setStatus: vi.fn(),
      },
    } as unknown as ExtensionContext;

    createYftWatchPrExtension({ spawnKeepAlive })(pi);
    const command = commands.get("yft-watch-pr")!;

    await command.handler("", ctx);
    expect(spawnKeepAlive).toHaveBeenCalledTimes(1);

    await command.handler("stop", ctx);
    expect(killMock).toHaveBeenCalledTimes(1);

    // Start again and test session_shutdown cleanup
    await command.handler("", ctx);
    expect(spawnKeepAlive).toHaveBeenCalledTimes(2);
    for (const fn of handlers.get("session_shutdown") ?? []) {
      await fn({}, ctx);
    }
    expect(killMock).toHaveBeenCalledTimes(2);
  });
});
