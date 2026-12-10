import { describe, expect, it } from "vitest";
import yftHelloFromBundle from "../src/yft-hello.js";
import yftHelloDirect from "yft-hello";

describe("yft-pi-extensions bundle", () => {
  it("re-exports yft-hello", () => {
    expect(yftHelloFromBundle).toBe(yftHelloDirect);
  });
});
