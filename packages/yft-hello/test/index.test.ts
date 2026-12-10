import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";
import yftHelloExtension, { formatGreeting } from "../src/index.js";

describe("formatGreeting", () => {
  it("returns default greeting when no argument is provided", () => {
    expect(formatGreeting()).toBe("Hello from yft-pi-extensions!");
    expect(formatGreeting("   ")).toBe("Hello from yft-pi-extensions!");
  });

  it("includes trimmed target name when provided", () => {
    expect(formatGreeting("  pi  ")).toBe("Hello from yft-pi-extensions, pi!");
  });
});

describe("yftHelloExtension", () => {
  it("registers the /yft-hello command and notifies on invocation", async () => {
    let registeredHandler:
      | ((
          args: string,
          ctx: { ui: { notify: (msg: string, level: string) => void } },
        ) => Promise<void>)
      | undefined;

    const mockPi = {
      registerCommand: vi.fn((name: string, opts: { handler: typeof registeredHandler }) => {
        expect(name).toBe("yft-hello");
        registeredHandler = opts.handler;
      }),
    } as unknown as ExtensionAPI;

    yftHelloExtension(mockPi);
    expect(mockPi.registerCommand).toHaveBeenCalledTimes(1);

    const notify = vi.fn();
    await registeredHandler?.("world", { ui: { notify } });
    expect(notify).toHaveBeenCalledWith("Hello from yft-pi-extensions, world!", "info");
  });
});
