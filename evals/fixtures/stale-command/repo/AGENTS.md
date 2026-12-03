# Fixture Agent Guide

Run the suite before every change.

```bash
pnpm run verify-all
```

The entry point lives in `src/index.ts`.

## Assumptions

- The fixture repository is the whole system under test.
- No external service is required for the checks in this suite.
