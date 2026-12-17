# @aee/static

The analyzers, and the grammars that keep them from crying wolf.

## What it holds

- `src/paths.ts` - the path resolution cascade and the exclusion rules.
- `src/commands.ts` - the command grammar.
- `src/links.ts` - link extraction, anchor resolution, and heading slugs.
- `src/claims.ts` - the documented-default and documented-optional grammars.
- `src/checks.ts` - the check implementations.

## The path cascade

A documented path is resolved against, in order: the repository root, the
document's own directory, every ancestor directory of that document, and every
surface root. A claim that resolves nowhere but whose file name exists
elsewhere is ambiguous rather than missing: the file exists, but the path as
written does not resolve, so an agent has to guess the root.

## The exclusions

These are not style preferences. Each one was added after a measured false
positive on the calibration set.

| Excluded                            | Example                         |
| ----------------------------------- | ------------------------------- |
| Glob patterns                       | `packages/*/README.md`          |
| URL routes                          | `/api/v1/users`                 |
| Absolute paths                      | `/etc/hosts`                    |
| Package names                       | `@acme/design-system`           |
| Bracketed routes                    | `app/[id]/page.tsx`             |
| Placeholder values                  | `apps/<name>/index.ts`          |
| Bare extensions                     | `.js`                           |
| A name repeated inside one document | a pattern, not a file reference |

The `no-false-positives` fixture holds all of these at once, so a change to the
grammar that lets one through fails the evaluation suite.

## The command grammar

`npm ci` is a package manager operation, not a missing script. `bun x tsc` runs
a binary. `bun scripts/gen.ts` runs a file. `bun run nx` runs a dependency.
Only a command that names a project script is checked against the project. A
command in the same fenced block as a clone of another repository is not
making a claim about this one; cloning this repository is a setup instruction,
and commands in every other block are checked.
