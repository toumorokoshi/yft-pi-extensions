# Add npm Publishing Workflow

## Description

If/when publishing `yft-*` individual packages and `yft-pi-extensions` to the npm registry is desired in addition to direct GitHub installs, add an automated release workflow (e.g. Changesets or GitHub Actions publish on tag).

## Suggested Approach

- Configure `publishConfig` (`"access": "public"`) on each `packages/yft-*` package.
- Add a GitHub Actions workflow triggered on release tags or Changesets PRs to publish all workspace packages in dependency order.
