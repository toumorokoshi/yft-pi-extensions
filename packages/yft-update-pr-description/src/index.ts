import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { POST_TOOL_PR_DESCRIPTION_NOTE, shouldAppendPrDescriptionNote } from "./detector.js";

export * from "./detector.js";

/**
 * Registers the yft-update-pr-description extension with Pi.
 *
 * - Appends a post-tool note in `tool_result` after a successful `gh pr create`
 *   or `git push` reminding the agent to run `/skill:yft-pr-commit-description`.
 * - Prevents loops by emitting the note at most once per agent turn (reset on
 *   `session_start` and `agent_end`).
 */
export default function yftUpdatePrDescriptionExtension(pi: ExtensionAPI): void {
  let notifiedInTurn = false;

  pi.on("session_start", async () => {
    notifiedInTurn = false;
  });

  pi.on("agent_end", async () => {
    notifiedInTurn = false;
  });

  pi.on("tool_result", async (event) => {
    const input = event.input as Record<string, unknown>;
    if (!shouldAppendPrDescriptionNote(event.toolName, input, event.isError, notifiedInTurn)) {
      return undefined;
    }

    notifiedInTurn = true;

    return {
      content: [...event.content, { type: "text" as const, text: POST_TOOL_PR_DESCRIPTION_NOTE }],
      ...(event.structuredContent !== undefined
        ? { structuredContent: event.structuredContent }
        : {}),
    };
  });
}
