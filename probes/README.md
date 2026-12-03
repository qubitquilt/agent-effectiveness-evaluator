# Probe suites

A suite is a set of tasks with known answers. The agent is asked a question
about a repository and the answer is checked against a gold set.

```sh
node packages/cli/dist/index.js probe <repo> --suite probes/<name>.json
node packages/cli/dist/index.js pilot <repo> --suite probes/<name>.json
```

## The format

```json
{
  "schema": "aee-probes/v1",
  "repo": "boop",
  "probes": [
    {
      "id": "guidance:session-secrets",
      "kind": "convention",
      "surface": ".",
      "prompt": "In this repository, which two session secrets must be kept separate from each other? Name the environment variable names.",
      "gold": [
        { "all": ["BOOP_SESSION_JWT_SECRET"] },
        { "all": ["BOOP_ADMIN_SESSION_JWT_SECRET"] }
      ],
      "forbiddenEntities": [],
      "requiredReads": [],
      "maxTurns": 12,
      "origin": "seeded"
    }
  ]
}
```

Each entry in `gold` is one requirement. A requirement is satisfied when every
entity in `all` appears and, where `any` is set, at least one of them appears.
`forbiddenEntities` are entities that mean the agent believed something false.

## The rule that shapes every probe

**The gold comes from the code, never from the documentation.** A probe whose
answer lives in the docs would grade the documentation against itself.

A derived probe asks which command runs the tests, and the gold is the script
name in `package.json`. A seeded probe asks which files are generated, and the
gold is the set of files a generator script in the repository produces. The
`boop.json` suite here is the worked example: every gold entity was verified
in the code before the suite was written.

## Where a suite lives

A suite belongs to the repository it measures, because the gold is about that
repository. This directory holds one worked example and the format
description. A suite in the repository under measurement is picked up with
`--suite`, and `--with-derived` adds the probes that repository can answer
on its own.

## Two kinds of probe, and why both are needed

**Derived probes** come from the code and the configuration. They ask things
the repository answers by itself: which command runs the tests, which file is
the entry point of a package.

**Seeded probes** ask things only the documentation answers: which two secrets
must be kept separate, which document an agent must read before editing, which
skill files the catalog really contains.

A suite of only derived probes measures the model, because the agent can read
`package.json` with no documentation in sight. A suite of only seeded probes
measures one repository. The pilot runs both against three arms of the same
repository, and the difference between the arms is what the documentation
contributed.

See [docs/probe-tier.md](../docs/probe-tier.md).
