import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { DRAFT_PR_SYSTEM_INSTRUCTION, POST_TOOL_DRAFT_NOTE, evaluateToolCall } from "./policy.js";

export * from "./policy.js";

/**
 * Registers the yft-draft-pr extension with Pi.
 *
 * - Enforces `--draft` / `draft: true` on GitHub PR creation (auto-correcting in `tool_call`).
 * - Appends a post-tool note in `tool_result` whenever PR creation was auto-corrected.
 * - Blocks publishing a PR unless the user explicitly runs `/yft-allow-publish`.
 * - Adds a proactive policy reminder via `before_agent_start`.
 */
export default function yftDraftPrExtension(pi: ExtensionAPI): void {
  let allowPublish = false;
  const autoCorrectedToolCalls = new Set<string>();

  pi.on("session_start", async () => {
    allowPublish = false;
    autoCorrectedToolCalls.clear();
  });

  pi.registerCommand("yft-allow-publish", {
    description:
      "Allow the agent to publish a GitHub PR (one-shot). Pass 'off' to revoke or 'status' to check.",
    handler: async (args, ctx) => {
      const subcommand = args.trim().toLowerCase();
      if (subcommand === "off" || subcommand === "cancel" || subcommand === "revoke") {
        allowPublish = false;
        ctx.ui.notify("PR publishing allowance revoked.", "info");
        return;
      }

      if (subcommand === "status") {
        ctx.ui.notify(
          allowPublish
            ? "PR publishing is currently ALLOWED for the next publish action."
            : "PR publishing is currently BLOCKED (draft-only mode).",
          "info",
        );
        return;
      }

      allowPublish = true;
      ctx.ui.notify("PR publishing allowed for the next publish action.", "info");
    },
  });

  pi.on("before_agent_start", async (event) => {
    return {
      systemPrompt: `${event.systemPrompt}\n\n${DRAFT_PR_SYSTEM_INSTRUCTION}`,
    };
  });

  pi.on("tool_call", async (event) => {
    const input = event.input as Record<string, unknown>;
    const decision = evaluateToolCall(event.toolName, input, allowPublish);

    if (decision.blocked) {
      return {
        block: true,
        reason: decision.reason,
      };
    }

    if (decision.autoCorrected) {
      autoCorrectedToolCalls.add(event.toolCallId);
    }

    if (decision.consumedPublishAllowance) {
      allowPublish = false;
    }

    return undefined;
  });

  pi.on("tool_result", async (event) => {
    const wasAutoCorrected = autoCorrectedToolCalls.delete(event.toolCallId);
    if (!wasAutoCorrected || event.isError) {
      return undefined;
    }

    return {
      content: [...event.content, { type: "text" as const, text: POST_TOOL_DRAFT_NOTE }],
      ...(event.structuredContent !== undefined
        ? { structuredContent: event.structuredContent }
        : {}),
    };
  });
}
