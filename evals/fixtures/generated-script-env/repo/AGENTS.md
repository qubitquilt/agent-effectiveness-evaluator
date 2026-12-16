# Fixture Agent Guide

This repository is a small TypeScript service used to prove that the evaluator
reports a healthy repository as healthy.

## Layout

- `src/index.ts` holds the entry point, which writes the runner script the
  service executes.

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
