# yft-pi-extensions

A monorepo of `yft-` prefixed extensions for the [pi](https://pi.dev) (`@earendil-works/pi-coding-agent`) agent harness.

Supports both **installing all extensions as a combined bundle** and **installing individual `yft-*` extensions** directly from GitHub.

## Installation (via GitHub)

### Install all extensions (combined bundle)

```bash
pi install git:github.com/toumorokoshi/yft-pi-extensions
```

To update all extensions later:

```bash
pi update
```

### Install individual `yft-*` extensions

To install only specific extensions from this repository, configure package filtering in `~/.pi/agent/settings.json` (or `.pi/settings.json` in a project):

```json
{
  "packages": [
    {
      "source": "git:github.com/toumorokoshi/yft-pi-extensions",
      "extensions": ["packages/yft-hello/src/index.ts"]
    }
  ]
}
```

## Available Extensions

| Package                     | Description                                                             | Entry Point                                       |
| --------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------- |
| `yft-hello`                 | Starter extension registering `/yft-hello`                              | `packages/yft-hello/src/index.ts`                 |
| `yft-draft-pr`              | Enforces draft PRs and gates publishing                                 | `packages/yft-draft-pr/src/index.ts`              |
| `yft-watch-pr`              | Polls PRs every 60s for CI, comments, and conflicts                     | `packages/yft-watch-pr/src/index.ts`              |
| `yft-update-pr-description` | Reminds the agent to update PR descriptions after PR create or git push | `packages/yft-update-pr-description/src/index.ts` |
| `yft-pi-extensions`         | Combined bundle of all `yft-*` extensions                               | `packages/yft-pi-extensions/package.json`         |

## Development

### Prerequisites

- Node.js >= 22
- [`just`](https://github.com/casey/just)

### Common Commands

```bash
npm install      # Install dependencies and link workspace packages
just lint        # Run ESLint, Prettier check, TypeScript typecheck, and manifest validation
just test        # Run all unit tests (vitest)
just fix         # Auto-format and auto-fix lint issues
```

### Local Testing with Pi

```bash
pi -e ./packages/yft-hello/src/index.ts
```

See [docs/authoring-extensions.md](docs/authoring-extensions.md) for instructions on adding a new `yft-*` extension.
