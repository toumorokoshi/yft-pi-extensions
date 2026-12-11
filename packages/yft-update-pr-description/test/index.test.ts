import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";
import yftUpdatePrDescriptionExtension, {
  POST_TOOL_PR_DESCRIPTION_NOTE,
  detectPrTriggerInCommand,
  shouldAppendPrDescriptionNote,
} from "../src/index.js";

describe("detectPrTriggerInCommand", () => {
  it("detects gh pr create", () => {
    expect(detectPrTriggerInCommand('gh pr create --draft --title "feat: test"')).toBe(
      "gh pr create",
    );
  });

  it("detects git push", () => {
    expect(detectPrTriggerInCommand("git push -u origin HEAD")).toBe("git push");
  });

  it("detects chained commands", () => {
    expect(detectPrTriggerInCommand('git add . && git commit -m "wip" && git push')).toBe(
      "git push",
    );
    expect(detectPrTriggerInCommand('cd repo && gh pr create --title "x"')).toBe("gh pr create");
  });

  it("ignores gh pr edit and unrelated commands", () => {
    expect(detectPrTriggerInCommand('gh pr edit 42 --body "updated"')).toBeNull();
    expect(detectPrTriggerInCommand("git status")).toBeNull();
  });
});

describe("shouldAppendPrDescriptionNote", () => {
  it("returns true for successful bash gh pr create or git push when not yet notified", () => {
    expect(
      shouldAppendPrDescriptionNote("bash", { command: "gh pr create --draft" }, false, false),
    ).toBe(true);
    expect(
      shouldAppendPrDescriptionNote("bash", { command: "git push origin main" }, false, false),
    ).toBe(true);
  });

  it("returns false when tool call errored", () => {
    expect(
      shouldAppendPrDescriptionNote("bash", { command: "git push origin main" }, true, false),
    ).toBe(false);
  });

  it("returns false when already notified in the current turn", () => {
    expect(
      shouldAppendPrDescriptionNote("bash", { command: "git push origin main" }, false, true),
    ).toBe(false);
  });

  it("returns false for non-bash tools", () => {
    expect(
      shouldAppendPrDescriptionNote("read", { command: "git push origin main" }, false, false),
    ).toBe(false);
  });
});

describe("yftUpdatePrDescriptionExtension", () => {
  function setupExtension() {
    const handlers = new Map<string, (event: unknown, ctx: unknown) => Promise<unknown>>();
    const pi = {
      on: vi.fn((event: string, handler: (event: unknown, ctx: unknown) => Promise<unknown>) => {
        handlers.set(event, handler);
      }),
    } as unknown as ExtensionAPI;

    yftUpdatePrDescriptionExtension(pi);
    return { handlers };
  }

  it("appends the skill note once per turn and resets on agent_end", async () => {
    const { handlers } = setupExtension();
    const toolResult = handlers.get("tool_result")!;
    const agentEnd = handlers.get("agent_end")!;

    const first = (await toolResult(
      {
        toolName: "bash",
        input: { command: "git push -u origin feat" },
        isError: false,
        content: [{ type: "text", text: "Everything up-to-date" }],
      },
      {},
    )) as { content: Array<{ type: string; text: string }> };

    expect(first).toBeDefined();
    expect(first.content).toHaveLength(2);
    expect(first.content[1]?.text).toBe(POST_TOOL_PR_DESCRIPTION_NOTE);

    // Second push/create in the same turn is suppressed to prevent loops
    const second = await toolResult(
      {
        toolName: "bash",
        input: { command: "gh pr create --draft" },
        isError: false,
        content: [{ type: "text", text: "https://github.com/o/r/pull/1" }],
      },
      {},
    );
    expect(second).toBeUndefined();

    // After agent_end, the next turn can trigger again
    await agentEnd({}, {});

    const nextTurn = (await toolResult(
      {
        toolName: "bash",
        input: { command: "git push" },
        isError: false,
        content: [{ type: "text", text: "ok" }],
      },
      {},
    )) as { content: Array<{ type: string; text: string }> };

    expect(nextTurn).toBeDefined();
    expect(nextTurn.content[1]?.text).toBe(POST_TOOL_PR_DESCRIPTION_NOTE);
  });

  it("preserves structuredContent when present and resets on session_start", async () => {
    const { handlers } = setupExtension();
    const toolResult = handlers.get("tool_result")!;
    const sessionStart = handlers.get("session_start")!;

    const res = (await toolResult(
      {
        toolName: "bash",
        input: { command: "gh pr create --draft" },
        isError: false,
        content: [{ type: "text", text: "created" }],
        structuredContent: { url: "https://github.com/o/r/pull/2" },
      },
      {},
    )) as { structuredContent?: unknown };

    expect(res.structuredContent).toEqual({ url: "https://github.com/o/r/pull/2" });

    await sessionStart({}, {});

    const afterReset = await toolResult(
      {
        toolName: "bash",
        input: { command: "git push" },
        isError: false,
        content: [{ type: "text", text: "ok" }],
      },
      {},
    );
    expect(afterReset).toBeDefined();
  });
});
