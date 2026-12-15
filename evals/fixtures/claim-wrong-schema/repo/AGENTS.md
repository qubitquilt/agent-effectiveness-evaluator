# Fixture Agent Guide

This repository is a small TypeScript service used to prove that the evaluator
reports a healthy repository as healthy.

## Configuration

- `SERVICE_RETRIES` defaults to `3` when the variable is not set.
- `SERVICE_TIMEOUT` defaults to `30` when the variable is not set.
- `GHOST_DEFAULT` defaults to `5` when the variable is not set.
- The entry point is `src/index.ts`.

## Commands

```bash
pnpm install
pnpm run build
pnpm run test
pnpm run lint
```

## Assumptions

- The fixture repository is the whole system under test.
- No external service is required for the checks in this suite.
