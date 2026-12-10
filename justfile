default:
    just --list

# Run all linters, format checks, typechecks, and package manifest validation
lint:
    npm run lint
    npm run format:check
    npm run typecheck
    npm run validate

# Format all files with prettier
format:
    npm run format

# Auto-fix formatting and lint issues
fix:
    npm run format
    npm run lint:fix

# Run all unit tests
test:
    npm run test

# Validate workspace packages and bundle manifests
validate:
    npm run validate
