import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/**
 * Builds a greeting message for the /yft-hello command.
 */
export function formatGreeting(args?: string): string {
  const target = args?.trim();
  return target ? `Hello from yft-pi-extensions, ${target}!` : "Hello from yft-pi-extensions!";
}

/**
 * Registers the yft-hello extension with Pi.
 */
export default function yftHelloExtension(pi: ExtensionAPI): void {
  pi.registerCommand("yft-hello", {
    description: "Display a greeting from yft-pi-extensions",
    handler: async (args, ctx) => {
      ctx.ui.notify(formatGreeting(args), "info");
    },
  });
}
