# Fixture Agent Guide

This repository is a small TypeScript service used to prove that the evaluator
reports a healthy repository as healthy.

## Configuration

### `SERVICE_RETRIES`

Retries for failed upstream calls. Default is `5`.

### `SERVICE_TIMEOUT`

Timeout for upstream calls in seconds. Values: `1` to `120` | Default = `30`

### `SERVICE_HOME`

Directory for local state. The default is `~/.service`.

### `SERVICE_HOST`

Bind host for the service. Default is 127.0.0.1.

### `SERVICE_AMBIGUOUS`

Mode for the worker pool. Default is `2`. The staging override defaults to `9` instead.

### `GHOST_DEFAULT`

Retries for the ghost worker. Default is `7`.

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
