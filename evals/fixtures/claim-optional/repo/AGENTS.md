# Fixture Agent Guide

This repository is a small TypeScript service used to prove that a documented
optional variable the code cannot run without is reported.

## Configuration

`SERVICE_PORT` is optional. The server picks a free port when it is unset.

`SERVICE_HOST` is optional. It defaults to 127.0.0.1.

The entry point is `src/index.ts`.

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
