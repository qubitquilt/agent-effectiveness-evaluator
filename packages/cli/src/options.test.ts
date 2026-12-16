import { parseArgs } from "node:util";
import { describe, expect, it } from "vitest";
import { CLI_OPTIONS } from "./options.js";

/**
 * The command line surface is a contract, and it is not exercised by the rest
 * of the suite. A flag that is documented and accepted by the help text but
 * missing from the parser fails silently: the run uses the default and the
 * report says nothing about it.
 */
function parse(argv: string[]) {
  return parseArgs({
    args: argv,
    allowPositionals: true,
    options: CLI_OPTIONS,
  });
}

describe("the command line options", () => {
  it("accepts every option the help text advertises", () => {
    const { values } = parse([
      "--json",
      "r.json",
      "--md",
      "r.md",
      "--baseline",
      "b.json",
      "--out",
      "o.json",
      "--fixtures",
      "f",
      "--suite",
      "s.json",
      "--corpus",
      "c.json",
      "--repo-name",
      "boop",
      "--probe",
      "p.json",
      "--decisions",
      "d.json",
      "--claims",
      "c.json",
      "--model",
      "m",
      "--limit",
      "3",
      "--repeat",
      "5",
      "--timeout",
      "1000",
      "--record",
      "records",
      "--record-raw",
      "--recording",
      "records/probe-1.ndjson",
      "--manifest",
      "records/probe-1.meta.json",
      "--against",
      "aee-probe-report.json",
      "--observe",
      "--quiet",
    ]);
    expect(values.json).toBe("r.json");
    expect(values.md).toBe("r.md");
    expect(values.baseline).toBe("b.json");
    expect(values.out).toBe("o.json");
    expect(values.fixtures).toBe("f");
    expect(values.suite).toBe("s.json");
    expect(values.corpus).toBe("c.json");
    expect(values["repo-name"]).toBe("boop");
    expect(values.probe).toBe("p.json");
    expect(values.decisions).toBe("d.json");
    expect(values.claims).toBe("c.json");
    expect(values.model).toBe("m");
    expect(values.limit).toBe("3");
    expect(values.repeat).toBe("5");
    expect(values.timeout).toBe("1000");
    expect(values.record).toBe("records");
    expect(values["record-raw"]).toBe(true);
    expect(values.recording).toBe("records/probe-1.ndjson");
    expect(values.manifest).toBe("records/probe-1.meta.json");
    expect(values.against).toBe("aee-probe-report.json");
    expect(values.observe).toBe(true);
    expect(values.quiet).toBe(true);
  });

  it("keeps the repository and the command as positionals", () => {
    const { positionals } = parse(["pilot", "/path/to/repo"]);
    expect(positionals).toEqual(["pilot", "/path/to/repo"]);
  });

  it("rejects an option it does not declare", () => {
    expect(() => parse(["--not-an-option", "x"])).toThrow();
  });
});
