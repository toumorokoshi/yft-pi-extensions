# yft-hello

Starter `yft-*` extension for the [pi](https://pi.dev) (`@earendil-works/pi-coding-agent`) agent harness.

## Commands

- `/yft-hello [name]` — Displays a greeting notification (`Hello from yft-pi-extensions!` or `Hello from yft-pi-extensions, <name>!`).

## Installation

### Install just this extension (via GitHub)

Configure package filtering in `~/.pi/agent/settings.json` (or `.pi/settings.json` in a project):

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

### Install all `yft-*` extensions

```bash
pi install git:github.com/toumorokoshi/yft-pi-extensions
```

## Local Testing

```bash
pi -e ./packages/yft-hello/src/index.ts
```
