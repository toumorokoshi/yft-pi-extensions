# Design Decision Log

## 2026-12-10: Bootstrap `yft-pi-extensions` Monorepo

- **Monorepo with npm workspaces (`packages/*`)**: Allows each `yft-*` extension to be developed, tested, and packaged independently while sharing tooling (ESLint, Prettier, TypeScript, Vitest, `just`).
- **Dual GitHub + npm-ready bundle design**:
  - Root `package.json` includes `"pi.extensions"` pointing to all individual `packages/yft-*/src/index.ts` entry points so `pi install git:github.com/toumorokoshi/yft-pi-extensions` works directly from GitHub without a build or publish step.
  - `packages/yft-pi-extensions/` mirrors the bundle as an npm workspace package depending on all `yft-*` packages, keeping future npm publishing straightforward.
- **`@earendil-works/pi-coding-agent` & `@earendil-works/pi-tui`**: Used as `devDependencies` at the root and `peerDependencies` (`^1.9.0`) in extension packages, replacing the deprecated `@mariozechner/*` package names.
- **Manifest validation (`scripts/validate-packages.mjs`)**: Added to `just lint` so missing `yft-` prefixes, broken entry points, or bundle/root manifest drift fail CI immediately.
