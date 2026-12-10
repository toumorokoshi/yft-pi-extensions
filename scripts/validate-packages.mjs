import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BUNDLE_PACKAGE_NAME = "yft-pi-extensions";
const PACKAGE_PREFIX = "yft-";

/**
 * Reads and parses a JSON file, returning null if it does not exist or is invalid JSON.
 */
function readJson(filePath) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Normalizes a relative path (e.g. "./packages/yft-hello/src/index.ts") for comparison.
 */
function normalizeRelPath(relPath) {
  return path.posix.normalize(relPath.replace(/\\/g, "/"));
}

/**
 * Validates all workspace packages, the combined bundle package, and the root git manifest.
 * Returns { ok: boolean, errors: string[] }.
 */
export function validateRepoPackages(repoRoot) {
  const errors = [];
  const rootPkgPath = path.join(repoRoot, "package.json");
  const rootPkg = readJson(rootPkgPath);

  if (!rootPkg) {
    return { ok: false, errors: [`Missing or invalid root package.json at ${rootPkgPath}`] };
  }

  const packagesDir = path.join(repoRoot, "packages");
  if (!fs.existsSync(packagesDir)) {
    return { ok: false, errors: [`Missing packages directory at ${packagesDir}`] };
  }

  const entries = fs
    .readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const individualPackages = [];
  let bundlePkg = null;

  for (const dirName of entries) {
    if (!dirName.startsWith(PACKAGE_PREFIX)) {
      errors.push(`Package directory "${dirName}" must be prefixed with "${PACKAGE_PREFIX}".`);
      continue;
    }

    const pkgDir = path.join(packagesDir, dirName);
    const pkgJsonPath = path.join(pkgDir, "package.json");
    const pkg = readJson(pkgJsonPath);

    if (!pkg) {
      errors.push(`Missing or invalid package.json in packages/${dirName}`);
      continue;
    }

    if (pkg.name !== dirName) {
      errors.push(
        `Package name "${String(pkg.name)}" in packages/${dirName}/package.json must match directory name "${dirName}".`,
      );
    }

    if (!fs.existsSync(path.join(pkgDir, "README.md"))) {
      errors.push(`packages/${dirName} is missing a README.md.`);
    }

    const keywords = Array.isArray(pkg.keywords) ? pkg.keywords : [];
    if (!keywords.includes("pi-package")) {
      errors.push(`packages/${dirName}/package.json must include "pi-package" in "keywords".`);
    }

    const extensions = pkg.pi?.extensions;
    if (!Array.isArray(extensions) || extensions.length === 0) {
      errors.push(
        `packages/${dirName}/package.json must define a non-empty "pi.extensions" array.`,
      );
      continue;
    }

    for (const extPath of extensions) {
      const resolved = path.join(pkgDir, extPath);
      if (!fs.existsSync(resolved)) {
        errors.push(`packages/${dirName} declares missing extension entry point "${extPath}".`);
      }
    }

    if (dirName === BUNDLE_PACKAGE_NAME) {
      bundlePkg = { dirName, pkgDir, pkg };
    } else {
      individualPackages.push({ dirName, pkgDir, pkg });
    }
  }

  // Validate root package.json "pi.extensions" includes all individual extension entry points
  const rootExtensions = new Set(
    (Array.isArray(rootPkg.pi?.extensions) ? rootPkg.pi.extensions : []).map(normalizeRelPath),
  );

  for (const { dirName, pkg } of individualPackages) {
    for (const extPath of pkg.pi?.extensions ?? []) {
      const expectedRootPath = normalizeRelPath(path.posix.join("packages", dirName, extPath));
      if (!rootExtensions.has(expectedRootPath)) {
        errors.push(
          `Root package.json "pi.extensions" is missing "./${expectedRootPath}" from ${dirName}.`,
        );
      }
    }
  }

  // Validate combined bundle package
  if (!bundlePkg) {
    errors.push(`Missing combined bundle package at packages/${BUNDLE_PACKAGE_NAME}.`);
  } else {
    const bundleDeps = bundlePkg.pkg.dependencies ?? {};
    const bundleExts = new Set((bundlePkg.pkg.pi?.extensions ?? []).map(normalizeRelPath));

    for (const { dirName } of individualPackages) {
      if (!bundleDeps[dirName]) {
        errors.push(
          `Bundle package "${BUNDLE_PACKAGE_NAME}" is missing "${dirName}" in "dependencies".`,
        );
      }

      const expectedBundleEntry = normalizeRelPath(path.posix.join("src", `${dirName}.ts`));
      if (!bundleExts.has(expectedBundleEntry)) {
        errors.push(
          `Bundle package "${BUNDLE_PACKAGE_NAME}" is missing "./${expectedBundleEntry}" in "pi.extensions".`,
        );
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

function main() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(scriptDir, "..");
  const result = validateRepoPackages(repoRoot);

  if (!result.ok) {
    console.error("Package validation failed:");
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log("All yft-* packages and bundle manifests are valid.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
