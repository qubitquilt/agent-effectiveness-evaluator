import { describe, expect, it } from "vitest";
import {
  calibrationError,
  macroF1,
  measure,
  type LabelledCase,
} from "./evaluate.js";

const cases: LabelledCase[] = [
  {
    id: "a",
    decision: "config-requirement",
    entity: "A",
    evidence: "",
    label: 1,
  },
  {
    id: "b",
    decision: "config-requirement",
    entity: "B",
    evidence: "",
    label: 0,
  },
  {
    id: "c",
    decision: "config-requirement",
    entity: "C",
    evidence: "",
    label: 1,
  },
  {
    id: "d",
    decision: "config-requirement",
    entity: "D",
    evidence: "",
    label: 0,
  },
];

describe("measure", () => {
  it("scores accuracy against the labels", () => {
    const result = measure(cases, [0.9, 0.1, 0.8, 0.2]);
    expect(result.accuracy).toBe(1);
    expect(result.brier).toBeCloseTo(
      ((0.9 - 1) ** 2 + (0.1 - 0) ** 2 + (0.8 - 1) ** 2 + (0.2 - 0) ** 2) / 4,
      4,
    );
  });

  it("punishes confidence in the wrong direction", () => {
    const result = measure(cases, [0.1, 0.9, 0.2, 0.8]);
    expect(result.accuracy).toBe(0);
    expect(result.brier).toBeGreaterThan(0.5);
  });

  it("reports the cost per case", () => {
    const result = measure(cases, [0.5, 0.5, 0.5, 0.5], 0.004);
    expect(result.costPerCase).toBeCloseTo(0.001, 6);
  });

  it("handles an empty set", () => {
    const result = measure([], []);
    expect(result.cases).toBe(0);
    expect(result.brier).toBe(0);
  });
});

describe("calibrationError", () => {
  it("is zero when the confidence matches the observed rate", () => {
    const predictions = [
      { id: "a", probability: 1, label: 1, correct: true },
      { id: "b", probability: 0, label: 0, correct: true },
    ];
    expect(calibrationError(predictions)).toBeCloseTo(0, 6);
  });

  it("is large when a confident prediction is wrong", () => {
    const predictions = [
      { id: "a", probability: 1, label: 0, correct: false },
      { id: "b", probability: 0, label: 1, correct: false },
    ];
    expect(calibrationError(predictions)).toBeGreaterThan(0.9);
  });
});

describe("macroF1", () => {
  it("averages the F1 of every class", () => {
    const score = macroF1(
      [{ id: "a", decision: "d", entity: "A", evidence: "", label: 1 }],
      ["yes"],
      ["yes"],
    );
    expect(score).toBe(1);
  });

  it("is zero when every class is missed", () => {
    const score = macroF1(
      [{ id: "a", decision: "d", entity: "A", evidence: "", label: 1 }],
      ["no"],
      ["yes"],
    );
    expect(score).toBe(0);
  });
});
