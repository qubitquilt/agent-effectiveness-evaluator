# CLAUDE.md - Agent Guide

# Shared guidance

This paragraph is identical in both files and is long enough to count toward
the similarity measurement that detects duplicated agent guidance.

## Commands

- Run the build before the tests.
- Run the linter before opening a pull request.
- Keep the type checker green at every commit.

## Conventions

- Every exported function carries a short comment.
- Every module has one responsibility.
- Tests live beside the code they cover.

## Workflow

1. Read the issue.
2. Change the smallest part that resolves it.
3. Run the checks your change needs.
4. Open a pull request with a description of what changed and why.

## Notes

The text continues so that the two files are long enough to be measured as
duplicates rather than as a short stub.

## Assumptions

- The fixture repository is the whole system under test.
- No external service is required for the checks in this suite.
