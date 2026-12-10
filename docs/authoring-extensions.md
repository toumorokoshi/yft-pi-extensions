# Authoring a New `yft-*` Extension

Every extension in this repository lives under `packages/yft-<name>/` and must be prefixed with `yft-`.

## 1. Create the Package Directory

Create `packages/yft-<name>/` with:

- `package.json`:
  - `"name": "yft-<name>"`
  - `"keywords": ["pi-package"]`
  - `"pi": { "extensions": ["./src/index.ts"] }`
  - `"peerDependencies"` for `@earendil-works/pi-coding-agent` and `@earendil-works/pi-tui`
- `tsconfig.json` extending `../../tsconfig.base.json`
- `README.md` documenting the extension's purpose, commands/behavior, and installation/usage
- `src/index.ts` exporting a default `ExtensionAPI` registration function (keeping pure logic in separate exported functions for unit testing)
- `test/index.test.ts` with Vitest unit tests

## 2. Register in the Combined Bundle & Root Manifest

1. Add `"yft-<name>": "^0.1.0"` to `dependencies` in `packages/yft-pi-extensions/package.json`.
2. Add `packages/yft-pi-extensions/src/yft-<name>.ts` re-exporting `yft-<name>`:
   ```ts
   export { default } from "yft-<name>";
   ```
3. Add `"./src/yft-<name>.ts"` to `"pi.extensions"` in `packages/yft-pi-extensions/package.json`.
4. Add `"./packages/yft-<name>/src/index.ts"` to `"pi.extensions"` in the root `package.json`.

## 3. Verify

```bash
npm install
just fix
just lint
just test
```

`just lint` runs `scripts/validate-packages.mjs`, which verifies naming, manifests, and bundle synchronization.
