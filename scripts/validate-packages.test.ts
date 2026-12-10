import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { validateRepoPackages } from "./validate-packages.mjs";

const tempDirs: string[] = [];

function createTempRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yft-pi-validate-"));
  tempDirs.push(dir);
  return dir;
}

function writeJson(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
}

function writeText(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("validateRepoPackages", () => {
  it("passes for a valid monorepo with an individual extension and bundle", () => {
    const root = createTempRepo();
    writeJson(path.join(root, "package.json"), {
      name: "yft-pi-extensions-monorepo",
      pi: { extensions: ["./packages/yft-demo/src/index.ts"] },
    });

    writeJson(path.join(root, "packages/yft-demo/package.json"), {
      name: "yft-demo",
      keywords: ["pi-package"],
      pi: { extensions: ["./src/index.ts"] },
    });
    writeText(path.join(root, "packages/yft-demo/README.md"), "# yft-demo\n");
    writeText(path.join(root, "packages/yft-demo/src/index.ts"), "export default () => {};\n");

    writeJson(path.join(root, "packages/yft-pi-extensions/package.json"), {
      name: "yft-pi-extensions",
      keywords: ["pi-package"],
      pi: { extensions: ["./src/yft-demo.ts"] },
      dependencies: { "yft-demo": "^0.1.0" },
    });
    writeText(path.join(root, "packages/yft-pi-extensions/README.md"), "# yft-pi-extensions\n");
    writeText(
      path.join(root, "packages/yft-pi-extensions/src/yft-demo.ts"),
      'export { default } from "yft-demo";\n',
    );

    const result = validateRepoPackages(root);
    expect(result).toEqual({ ok: true, errors: [] });
  });

  it("fails when a package is not prefixed with yft-", () => {
    const root = createTempRepo();
    writeJson(path.join(root, "package.json"), { pi: { extensions: [] } });
    writeJson(path.join(root, "packages/bad-pkg/package.json"), {
      name: "bad-pkg",
      keywords: ["pi-package"],
      pi: { extensions: ["./src/index.ts"] },
    });
    writeJson(path.join(root, "packages/yft-pi-extensions/package.json"), {
      name: "yft-pi-extensions",
      keywords: ["pi-package"],
      pi: { extensions: ["./src/index.ts"] },
    });
    writeText(
      path.join(root, "packages/yft-pi-extensions/src/index.ts"),
      "export default () => {};\n",
    );

    const result = validateRepoPackages(root);
    expect(result.ok).toBe(false);
    expect(result.errors).toContain('Package directory "bad-pkg" must be prefixed with "yft-".');
  });

  it("fails when root manifest or bundle is missing an individual extension", () => {
    const root = createTempRepo();
    writeJson(path.join(root, "package.json"), {
      name: "yft-pi-extensions-monorepo",
      pi: { extensions: [] },
    });

    writeJson(path.join(root, "packages/yft-demo/package.json"), {
      name: "yft-demo",
      keywords: ["pi-package"],
      pi: { extensions: ["./src/index.ts"] },
    });
    writeText(path.join(root, "packages/yft-demo/src/index.ts"), "export default () => {};\n");

    writeJson(path.join(root, "packages/yft-pi-extensions/package.json"), {
      name: "yft-pi-extensions",
      keywords: ["pi-package"],
      pi: { extensions: ["./src/placeholder.ts"] },
      dependencies: {},
    });
    writeText(
      path.join(root, "packages/yft-pi-extensions/src/placeholder.ts"),
      "export default () => {};\n",
    );

    const result = validateRepoPackages(root);
    expect(result.ok).toBe(false);
    expect(result.errors).toContain(
      'Root package.json "pi.extensions" is missing "./packages/yft-demo/src/index.ts" from yft-demo.',
    );
    expect(result.errors).toContain(
      'Bundle package "yft-pi-extensions" is missing "yft-demo" in "dependencies".',
    );
    expect(result.errors).toContain(
      'Bundle package "yft-pi-extensions" is missing "./src/yft-demo.ts" in "pi.extensions".',
    );
  });

  it("fails when a package is missing a README.md", () => {
    const root = createTempRepo();
    writeJson(path.join(root, "package.json"), {
      name: "yft-pi-extensions-monorepo",
      pi: { extensions: ["./packages/yft-demo/src/index.ts"] },
    });

    writeJson(path.join(root, "packages/yft-demo/package.json"), {
      name: "yft-demo",
      keywords: ["pi-package"],
      pi: { extensions: ["./src/index.ts"] },
    });
    writeText(path.join(root, "packages/yft-demo/src/index.ts"), "export default () => {};\n");

    writeJson(path.join(root, "packages/yft-pi-extensions/package.json"), {
      name: "yft-pi-extensions",
      keywords: ["pi-package"],
      pi: { extensions: ["./src/yft-demo.ts"] },
      dependencies: { "yft-demo": "^0.1.0" },
    });
    writeText(path.join(root, "packages/yft-pi-extensions/README.md"), "# yft-pi-extensions\n");
    writeText(
      path.join(root, "packages/yft-pi-extensions/src/yft-demo.ts"),
      'export { default } from "yft-demo";\n',
    );

    const result = validateRepoPackages(root);
    expect(result.ok).toBe(false);
    expect(result.errors).toContain("packages/yft-demo is missing a README.md.");
  });
});
