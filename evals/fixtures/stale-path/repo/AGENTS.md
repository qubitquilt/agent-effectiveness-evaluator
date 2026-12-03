# Fixture Agent Guide

The legacy receiver moved. The old entry point is gone.

- `apps/legacy/main.ts` was the previous entry point.
- `src/index.ts` is the current entry point.

## Assumptions

- The fixture repository is the whole system under test.
- No external service is required for the checks in this suite.
