# @aee/discover

Builds the repository model: surfaces, services, commands, configuration
variables, documents, and a name index.

Everything downstream reads the model rather than the filesystem, so a check
never walks a repository a second time with a different set of rules.

## What it holds

- `src/walk.ts` - the file walk, the skip rules, the vendored document prefixes,
  and the archive document pattern.
- `src/model.ts` - the inventories and the `RepoModel` type.
- `src/shell.ts` - shell heredocs, whose bodies are data rather than code, and
  the assignments a template the code writes as a shell script makes.

## Rules that exist because of a measured false positive

- A nested checkout inside the repository is a different repository. Its files
  are not part of this one.
- A directory belonging to a tool, such as `.bmad-core/` or `.openhands/`,
  holds that tool's documentation, not the repository's. Links inside those
  files point at the tool's layout.
- A document under `plans/`, `adrs/`, `retros/`, `audits/` or a benchmark
  snapshot describes history. It is an archive band document, not a current
  one.
- Environment variables that belong to the machine, such as `HOME` and
  `NODE_ENV`, are not application configuration.
- A read of an environment variable inside a test file is not a configuration
  requirement.
- An assignment inside a template the code writes to a `.sh` path, hands to
  a shell command, or carries a shebang is a read in the generating file,
  with the assigned value as its fallback. The generated script is what
  reads the variable. A template written to a non-shell path, and a prose
  template with no shell link, contribute no reads, however many
  assignments they show. Templates are read in JavaScript/TypeScript,
  Python and Go files only.
