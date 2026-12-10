import { spawn, type ChildProcess } from "node:child_process";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  buildGraphqlSnapshotArgs,
  buildPrResolveArgs,
  parseGraphqlPrResponse,
  parsePrCoordinates,
  type PrCoordinates,
} from "./github.js";
import {
  createInitialWatchState,
  diffPrSnapshot,
  formatAgentPrompt,
  formatStatusText,
  parseWatchCommand,
  type PrSnapshot,
  type WatchState,
} from "./watcher.js";

export * from "./github.js";
export * from "./watcher.js";

const STATUS_KEY = "yft-watch-pr";

export interface KeepAliveProcess {
  kill(signal?: NodeJS.Signals | number): boolean;
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
}

export type SpawnKeepAliveFn = () => KeepAliveProcess;

export function defaultSpawnKeepAlive(): KeepAliveProcess {
  const child: ChildProcess = spawn("sleep", ["infinity"], {
    stdio: "ignore",
  });
  child.on("error", () => {
    // Ignore spawn errors on platforms without `sleep infinity`
  });
  return child;
}

export interface WatchPrExtensionOptions {
  spawnKeepAlive?: SpawnKeepAliveFn;
}

/**
 * Creates the yft-watch-pr extension registration function with optional
 * dependency injection for testing.
 */
export function createYftWatchPrExtension(options: WatchPrExtensionOptions = {}) {
  const spawnKeepAlive = options.spawnKeepAlive ?? defaultSpawnKeepAlive;

  return function yftWatchPrExtension(pi: ExtensionAPI): void {
    let timer: ReturnType<typeof setInterval> | null = null;
    let keepAliveChild: KeepAliveProcess | null = null;
    let watchState: WatchState | null = null;
    let coords: PrCoordinates | null = null;
    let lastSnapshot: PrSnapshot | null = null;
    let lastPollAt: Date | null = null;
    let intervalSeconds = 60;
    let isPolling = false;
    let activeCtx: ExtensionContext | null = null;
    let watchCwd: string | undefined;

    function stopKeepAlive(): void {
      if (keepAliveChild) {
        try {
          keepAliveChild.kill("SIGTERM");
        } catch {
          // Process may have already exited
        }
        keepAliveChild = null;
      }
    }

    function startKeepAlive(): void {
      stopKeepAlive();
      keepAliveChild = spawnKeepAlive();
    }

    function stopWatch(ctx?: ExtensionContext, reason?: string): void {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      stopKeepAlive();
      watchState = null;
      coords = null;
      lastSnapshot = null;
      lastPollAt = null;
      watchCwd = undefined;
      isPolling = false;

      const uiCtx = ctx ?? activeCtx;
      uiCtx?.ui.setStatus(STATUS_KEY, undefined);
      if (reason && uiCtx) {
        uiCtx.ui.notify(reason, "info");
      }
    }

    async function fetchSnapshot(targetCoords: PrCoordinates, cwd?: string): Promise<PrSnapshot> {
      const result = await pi.exec(
        "gh",
        buildGraphqlSnapshotArgs(targetCoords),
        cwd ? { cwd } : undefined,
      );
      if (result.code !== 0) {
        throw new Error(result.stderr.trim() || `gh api graphql exited with code ${result.code}`);
      }
      return parseGraphqlPrResponse(result.stdout);
    }

    async function pollOnce(ctx?: ExtensionContext): Promise<void> {
      if (!watchState || !coords || isPolling) {
        return;
      }
      isPolling = true;
      const uiCtx = ctx ?? activeCtx;

      try {
        const snapshot = await fetchSnapshot(coords, watchCwd ?? uiCtx?.cwd);
        lastSnapshot = snapshot;
        lastPollAt = new Date();

        const diff = diffPrSnapshot(watchState, snapshot);
        watchState = diff.nextState;

        uiCtx?.ui.setStatus(STATUS_KEY, formatStatusText(snapshot, `#${coords.number}`));

        if (diff.events.some((event) => event.type === "merged")) {
          stopWatch(uiCtx ?? undefined, `PR #${snapshot.number} was merged. Stopped watching.`);
          return;
        }

        if (diff.events.some((event) => event.type === "closed")) {
          stopWatch(uiCtx ?? undefined, `PR #${snapshot.number} was closed. Stopped watching.`);
          return;
        }

        if (diff.events.some((event) => event.type === "ready_to_merge")) {
          uiCtx?.ui.notify(
            `PR #${snapshot.number} is green, approved, and ready to merge!`,
            "info",
          );
        }

        const prompt = formatAgentPrompt(snapshot, diff.events);
        if (prompt) {
          pi.sendMessage(
            {
              customType: STATUS_KEY,
              content: prompt,
              display: true,
              details: {
                prNumber: snapshot.number,
                headRefOid: snapshot.headRefOid,
                eventCount: diff.events.length,
              },
            },
            { triggerTurn: true, deliverAs: "followUp" },
          );
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        uiCtx?.ui.setStatus(
          STATUS_KEY,
          `PR #${coords.number}: poll error (${message.slice(0, 40)})`,
        );
      } finally {
        isPolling = false;
      }
    }

    pi.on("session_start", async (_event, ctx) => {
      activeCtx = ctx;
      stopWatch(ctx);
    });

    pi.on("session_shutdown", async () => {
      stopWatch();
      activeCtx = null;
    });

    pi.registerCommand("yft-watch-pr", {
      description:
        "Watch a GitHub PR every 60s for CI failures, comments, and merge blockers. Subcommands: stop, status, check.",
      handler: async (rawArgs, ctx) => {
        activeCtx = ctx;
        const cmd = parseWatchCommand(rawArgs);

        if (cmd.action === "error") {
          ctx.ui.notify(cmd.message, "error");
          return;
        }

        if (cmd.action === "stop") {
          if (!watchState) {
            ctx.ui.notify("PR watcher is not currently running.", "info");
            return;
          }
          const num = watchState.prNumber;
          stopWatch(ctx, `Stopped watching PR #${num}.`);
          return;
        }

        if (cmd.action === "status") {
          if (!watchState || !coords) {
            ctx.ui.notify("PR watcher is not currently running.", "info");
            return;
          }
          const lastChecked = lastPollAt ? lastPollAt.toISOString() : "never";
          ctx.ui.notify(
            `Watching PR #${coords.number} (${coords.url}) every ${intervalSeconds}s | head: ${watchState.headRefOid.slice(0, 7)} | last poll: ${lastChecked}`,
            "info",
          );
          return;
        }

        if (cmd.action === "check") {
          if (!watchState || !coords) {
            ctx.ui.notify("PR watcher is not currently running.", "info");
            return;
          }
          ctx.ui.notify(`Checking PR #${coords.number} now...`, "info");
          await pollOnce(ctx);
          return;
        }

        // Start watching
        stopWatch(ctx);
        const targetCwd = ctx.cwd;

        const resolveResult = await pi.exec(
          "gh",
          buildPrResolveArgs(cmd.prRef),
          targetCwd ? { cwd: targetCwd } : undefined,
        );
        if (resolveResult.code !== 0) {
          const detail = resolveResult.stderr.trim() || "no PR found for current branch";
          ctx.ui.notify(
            `Failed to resolve PR (cwd: ${targetCwd || "default"}): ${detail}`,
            "error",
          );
          return;
        }

        let resolvedCoords: PrCoordinates;
        let initialSnapshot: PrSnapshot;
        try {
          resolvedCoords = parsePrCoordinates(resolveResult.stdout);
          initialSnapshot = await fetchSnapshot(resolvedCoords, targetCwd);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          ctx.ui.notify(`Failed to load PR #${cmd.prRef ?? "current"}: ${message}`, "error");
          return;
        }

        if (initialSnapshot.state === "MERGED") {
          ctx.ui.notify(`PR #${initialSnapshot.number} is already merged.`, "info");
          return;
        }
        if (initialSnapshot.state === "CLOSED") {
          ctx.ui.notify(`PR #${initialSnapshot.number} is already closed.`, "info");
          return;
        }

        coords = resolvedCoords;
        watchCwd = targetCwd;
        intervalSeconds = cmd.intervalSeconds;
        watchState = createInitialWatchState(initialSnapshot, {
          includeExisting: cmd.includeExisting,
        });
        lastSnapshot = initialSnapshot;
        lastPollAt = new Date();

        startKeepAlive();
        ctx.ui.setStatus(STATUS_KEY, formatStatusText(lastSnapshot, `#${coords.number}`));
        ctx.ui.notify(
          `Started watching PR #${coords.number} (${coords.url}) every ${intervalSeconds}s.`,
          "info",
        );

        if (cmd.includeExisting) {
          const initialDiff = diffPrSnapshot(watchState, initialSnapshot);
          watchState = initialDiff.nextState;
          const initialPrompt = formatAgentPrompt(initialSnapshot, initialDiff.events);
          if (initialPrompt) {
            pi.sendMessage(
              {
                customType: STATUS_KEY,
                content: initialPrompt,
                display: true,
                details: {
                  prNumber: initialSnapshot.number,
                  headRefOid: initialSnapshot.headRefOid,
                  eventCount: initialDiff.events.length,
                },
              },
              { triggerTurn: true, deliverAs: "followUp" },
            );
          }
        }

        timer = setInterval(() => {
          void pollOnce();
        }, intervalSeconds * 1000);
      },
    });
  };
}

/**
 * Registers the yft-watch-pr extension with Pi.
 */
export default createYftWatchPrExtension();
