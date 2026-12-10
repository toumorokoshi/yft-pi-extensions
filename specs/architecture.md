# Architecture

## Monorepo Layout

- **Root (`package.json`)**: Configures npm workspaces (`packages/*`) and defines a root `"pi.extensions"` manifest so `pi install git:github.com/toumorokoshi/yft-pi-extensions` installs all `yft-*` extensions directly from GitHub.
- **Individual extensions (`packages/yft-<name>/`)**: Each extension is a standalone `pi-package` prefixed with `yft-`. Users can install individual extensions from GitHub via Pi's `settings.json` package filtering (or via npm if published).
- **Combined bundle (`packages/yft-pi-extensions/`)**: An npm workspace package that depends on every individual `yft-*` package and exposes thin re-export entry points in `"pi.extensions"`.

## Invariants

Enforced by `scripts/validate-packages.mjs` (`just validate` / `just lint`):

1. Every directory in `packages/` must be prefixed with `yft-`.
2. Every package must include a `README.md`, declare `"pi-package"` in `keywords`, and define a non-empty `"pi.extensions"` array whose entry points exist on disk.
3. Root `package.json` `"pi.extensions"` must include every individual extension's entry point.
4. `packages/yft-pi-extensions` must depend on every individual `yft-*` package and expose a `./src/<name>.ts` entry point for each.
