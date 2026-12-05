import { describe, expect, it } from "vitest";
import { linkLabelSpans } from "./index.js";

describe("linkLabelSpans", () => {
  it("finds the label of a link", () => {
    const text = "See [`resources/persona.md`](./persona.md) for the persona.";
    const spans = linkLabelSpans(text);
    expect(spans).toHaveLength(1);
    const [span] = spans;
    expect(
      text.slice((span as [number, number])[0], (span as [number, number])[1]),
    ).toBe("[`resources/persona.md`]");
  });

  it("finds every label in a document", () => {
    const text = "[one](./one.md) and [two](./two.md)";
    expect(linkLabelSpans(text)).toHaveLength(2);
  });

  it("finds nothing when there is no link", () => {
    expect(linkLabelSpans("`resources/persona.md` is a path.")).toEqual([]);
  });
});
