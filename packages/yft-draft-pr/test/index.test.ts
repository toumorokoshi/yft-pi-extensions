import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";
import yftDraftPrExtension, {
  DRAFT_PR_SYSTEM_INSTRUCTION,
  POST_TOOL_DRAFT_NOTE,
  PUBLISH_BLOCKED_REASON,
  evaluateShellCommand,
  evaluateToolCall,
} from "../src/index.js";

describe("evaluateShellCommand", () => {
  it("adds --draft to gh pr create when missing", () => {
    const res = evaluateShellCommand('gh pr create --title "feat: test" --body "hello"', false);
    expect(res.blocked).toBe(false);
    expect(res.autoCorrected).toBe(true);
    expect(res.command).toBe('gh pr create --draft --title "feat: test" --body "hello"');
  });

  it("does not modify gh pr create when --draft or -d is already present", () => {
    const withLong = evaluateShellCommand('gh pr create --draft --title "feat: test"', false);
    expect(withLong.autoCorrected).toBe(false);
    expect(withLong.command).toBe('gh pr create --draft --title "feat: test"');

    const withShort = evaluateShellCommand('gh pr create -d --title "feat: test"', false);
    expect(withShort.autoCorrected).toBe(false);
    expect(withShort.command).toBe('gh pr create -d --title "feat: test"');
  });

  it("still adds --draft when --draft only appears inside a quoted argument", () => {
    const res = evaluateShellCommand('gh pr create --title "add --draft flag"', false);
    expect(res.autoCorrected).toBe(true);
    expect(res.command).toBe('gh pr create --draft --title "add --draft flag"');
  });

  it("replaces --draft=false with --draft", () => {
    const res = evaluateShellCommand('gh pr create --title "x" --draft=false', false);
    expect(res.autoCorrected).toBe(true);
    expect(res.command).toBe('gh pr create --title "x" --draft');
  });

  it("handles chained shell commands", () => {
    const res = evaluateShellCommand(
      'git push -u origin HEAD && gh pr create --title "feat: chained"',
      false,
    );
    expect(res.autoCorrected).toBe(true);
    expect(res.command).toBe(
      'git push -u origin HEAD && gh pr create --draft --title "feat: chained"',
    );
  });

  it("blocks gh pr ready unless publishAllowed is true", () => {
    const blocked = evaluateShellCommand("gh pr ready 42", false);
    expect(blocked.blocked).toBe(true);
    expect(blocked.reason).toBe(PUBLISH_BLOCKED_REASON);

    const allowed = evaluateShellCommand("gh pr ready 42", true);
    expect(allowed.blocked).toBe(false);
    expect(allowed.isPublishAttempt).toBe(true);
  });

  it("allows gh pr ready --undo (converts back to draft)", () => {
    const res = evaluateShellCommand("gh pr ready --undo 42", false);
    expect(res.blocked).toBe(false);
    expect(res.isPublishAttempt).toBe(false);
  });

  it("allows gh pr edit without altering draft status", () => {
    const res = evaluateShellCommand('gh pr edit 42 --title "new title"', false);
    expect(res.blocked).toBe(false);
    expect(res.autoCorrected).toBe(false);
  });

  it("enforces draft=true on gh api PR creation and blocks PATCH draft=false", () => {
    const createApi = evaluateShellCommand(
      'gh api repos/owner/repo/pulls -f title="Test" -f head="feat" -f base="main"',
      false,
    );
    expect(createApi.blocked).toBe(false);
    expect(createApi.autoCorrected).toBe(true);
    expect(createApi.command).toContain("-F draft=true");

    const patchBlocked = evaluateShellCommand(
      "gh api -X PATCH repos/owner/repo/pulls/12 -F draft=false",
      false,
    );
    expect(patchBlocked.blocked).toBe(true);
  });

  it("blocks curl PATCH setting draft: false and GraphQL markPullRequestReadyForReview", () => {
    const curlBlocked = evaluateShellCommand(
      "curl -X PATCH https://api.github.com/repos/o/r/pulls/5 -d '{\"draft\": false}'",
      false,
    );
    expect(curlBlocked.blocked).toBe(true);

    const graphqlBlocked = evaluateShellCommand(
      "gh api graphql -f query='mutation { markPullRequestReadyForReview(input: {pullRequestId: \"1\"}) { clientMutationId } }'",
      false,
    );
    expect(graphqlBlocked.blocked).toBe(true);
  });
});

describe("evaluateToolCall", () => {
  it("mutates custom create_pull_request input to draft: true", () => {
    const input: Record<string, unknown> = { title: "PR", draft: false };
    const res = evaluateToolCall("create_pull_request", input, false);
    expect(res.blocked).toBe(false);
    expect(res.autoCorrected).toBe(true);
    expect(input.draft).toBe(true);
  });

  it("blocks custom update_pull_request when setting draft: false without allowance", () => {
    const input: Record<string, unknown> = { pull_number: 1, draft: false };
    const blocked = evaluateToolCall("update_pull_request", input, false);
    expect(blocked.blocked).toBe(true);

    const allowed = evaluateToolCall("update_pull_request", input, true);
    expect(allowed.blocked).toBe(false);
    expect(allowed.consumedPublishAllowance).toBe(true);
  });
});

describe("yftDraftPrExtension", () => {
  type EventHandler = (event: Record<string, unknown>, ctx?: unknown) => Promise<unknown>;

  function setupExtension() {
    const handlers = new Map<string, EventHandler>();
    let commandHandler:
      | ((
          args: string,
          ctx: { ui: { notify: (msg: string, level: string) => void } },
        ) => Promise<void>)
      | undefined;

    const mockPi = {
      on: vi.fn((event: string, handler: EventHandler) => {
        handlers.set(event, handler);
        return () => {};
      }),
      registerCommand: vi.fn(
        (
          name: string,
          opts: {
            handler: NonNullable<typeof commandHandler>;
          },
        ) => {
          expect(name).toBe("yft-allow-publish");
          commandHandler = opts.handler;
        },
      ),
    } as unknown as ExtensionAPI;

    yftDraftPrExtension(mockPi);

    return { handlers, commandHandler: commandHandler! };
  }

  it("injects draft PR policy into before_agent_start systemPrompt", async () => {
    const { handlers } = setupExtension();
    const beforeAgentStart = handlers.get("before_agent_start");
    const result = (await beforeAgentStart?.({ systemPrompt: "Base prompt" })) as {
      systemPrompt: string;
    };
    expect(result.systemPrompt).toContain("Base prompt");
    expect(result.systemPrompt).toContain(DRAFT_PR_SYSTEM_INSTRUCTION);
  });

  it("auto-corrects gh pr create and appends post-tool note in tool_result", async () => {
    const { handlers } = setupExtension();
    const toolCall = handlers.get("tool_call");
    const toolResult = handlers.get("tool_result");

    const input = { command: 'gh pr create --title "feat"' };
    const callRes = await toolCall?.({
      type: "tool_call",
      toolCallId: "tc-1",
      toolName: "bash",
      input,
    });
    expect(callRes).toBeUndefined();
    expect(input.command).toBe('gh pr create --draft --title "feat"');

    const res = (await toolResult?.({
      type: "tool_result",
      toolCallId: "tc-1",
      toolName: "bash",
      input,
      content: [{ type: "text", text: "https://github.com/o/r/pull/1" }],
      structuredContent: { url: "https://github.com/o/r/pull/1" },
      isError: false,
    })) as { content: Array<{ type: string; text: string }>; structuredContent?: unknown };

    expect(res.content).toHaveLength(2);
    expect(res.content[1]?.text).toBe(POST_TOOL_DRAFT_NOTE);
    expect(res.structuredContent).toEqual({ url: "https://github.com/o/r/pull/1" });
  });

  it("gates publishing behind /yft-allow-publish as a one-shot allowance", async () => {
    const { handlers, commandHandler } = setupExtension();
    const toolCall = handlers.get("tool_call");
    const sessionStart = handlers.get("session_start");
    const notify = vi.fn();

    // Blocked initially
    const firstTry = (await toolCall?.({
      type: "tool_call",
      toolCallId: "tc-2",
      toolName: "bash",
      input: { command: "gh pr ready 1" },
    })) as { block?: boolean; reason?: string };
    expect(firstTry.block).toBe(true);
    expect(firstTry.reason).toBe(PUBLISH_BLOCKED_REASON);

    // Arm via /yft-allow-publish
    await commandHandler("", { ui: { notify } });
    expect(notify).toHaveBeenCalledWith(
      "PR publishing allowed for the next publish action.",
      "info",
    );

    // Allowed once
    const secondTry = await toolCall?.({
      type: "tool_call",
      toolCallId: "tc-3",
      toolName: "bash",
      input: { command: "gh pr ready 1" },
    });
    expect(secondTry).toBeUndefined();

    // Blocked again after one-shot is consumed
    const thirdTry = (await toolCall?.({
      type: "tool_call",
      toolCallId: "tc-4",
      toolName: "bash",
      input: { command: "gh pr ready 1" },
    })) as { block?: boolean };
    expect(thirdTry.block).toBe(true);

    // Arm then revoke via 'off', then arm and reset via session_start
    await commandHandler("", { ui: { notify } });
    await commandHandler("off", { ui: { notify } });
    const afterRevoke = (await toolCall?.({
      type: "tool_call",
      toolCallId: "tc-5",
      toolName: "bash",
      input: { command: "gh pr ready 1" },
    })) as { block?: boolean };
    expect(afterRevoke.block).toBe(true);

    await commandHandler("", { ui: { notify } });
    await sessionStart?.({});
    const afterSessionStart = (await toolCall?.({
      type: "tool_call",
      toolCallId: "tc-6",
      toolName: "bash",
      input: { command: "gh pr ready 1" },
    })) as { block?: boolean };
    expect(afterSessionStart.block).toBe(true);
  });
});
