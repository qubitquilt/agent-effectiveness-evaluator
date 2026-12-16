/**
 * The options the command line accepts.
 *
 * They live in their own module so a test can assert the surface without
 * running the command. The command line is a contract, and a flag that the
 * help text advertises but the parser does not declare fails silently: the run
 * uses the default and the report says nothing about it.
 */
export const CLI_OPTIONS = {
  json: { type: "string" },
  md: { type: "string" },
  baseline: { type: "string" },
  out: { type: "string" },
  fixtures: { type: "string" },
  suite: { type: "string" },
  corpus: { type: "string" },
  "repo-name": { type: "string" },
  model: { type: "string" },
  "with-derived": { type: "boolean" },
  record: { type: "string" },
  "record-raw": { type: "boolean" },
  observe: { type: "boolean" },
  limit: { type: "string" },
  repeat: { type: "string" },
  probe: { type: "string" },
  decisions: { type: "string" },
  claims: { type: "string" },
  labels: { type: "string" },
  recording: { type: "string" },
  manifest: { type: "string" },
  against: { type: "string" },
  repo: { type: "string", multiple: true },
  margin: { type: "string" },
  split: { type: "string" },
  timeout: { type: "string" },
  quiet: { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;
