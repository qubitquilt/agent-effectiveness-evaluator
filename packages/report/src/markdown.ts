import type { Scorecard } from "@aee/core";

function line(text: string): string {
  return `${text}\n`;
}

function table(headers: string[], rows: string[][]): string {
  const out = [
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
  ];
  for (const row of rows) out.push(`| ${row.join(" | ")} |`);
  return out.join("\n");
}

/**
 * Render the scorecard for a human.
 *
 * The order is deliberate: the verdict, then what blocks it, then the evidence.
 * Nothing that does not change a decision appears above the blocking list.
 */
export function renderMarkdown(scorecard: Scorecard): string {
  const out: string[] = [];
  const { score, level, levelName, repo } = scorecard;

  out.push(`# Agent Effectiveness: ${repo.name}\n`);
  out.push(
    `**${score}/100**, Level ${level} (${levelName})${
      scorecard.blockers.length > 0
        ? `, ${scorecard.blockers.length} blocker(s)`
        : ""
    }\n`,
  );
  out.push(line(`Input digest: \`${scorecard.inputDigest}\``));

  out.push("## What blocks the next level\n");
  if (scorecard.blockingNextLevel.length === 0) {
    out.push(line("Nothing. Every gate for the next level clears."));
  } else {
    for (const id of scorecard.blockingNextLevel) {
      const check = scorecard.checks.find((c) => c.id === id);
      if (!check) {
        out.push(`- **${id}**: not evaluated in this tier\n`);
        continue;
      }
      out.push(`- **${check.title}**: ${check.detail}\n`);
    }
  }

  out.push("\n## Pillars\n");
  out.push(
    table(
      ["Pillar", "Score", "Weight", "Checks", "Note"],
      scorecard.pillars.map((p) => [
        p.id,
        p.score === null ? "not measured" : String(p.score),
        p.weight.toFixed(2),
        `${p.passed}/${p.checks}`,
        p.note ?? "",
      ]),
    ),
  );

  out.push("\n\n## Checks\n");
  out.push(
    table(
      ["Check", "Result", "Detail"],
      scorecard.checks.map((c) => [
        c.id,
        !c.applicable ? "n/a" : c.pass ? "pass" : "FAIL",
        c.detail,
      ]),
    ),
  );

  const failing = scorecard.checks.filter((c) => c.applicable && !c.pass);
  if (failing.length > 0) {
    out.push("\n\n## Findings\n");
    for (const check of failing) {
      out.push(`### ${check.id}\n`);
      out.push(line(check.detail));
      for (const finding of check.findings.slice(0, 25)) {
        const location = finding.file
          ? `${finding.file}${finding.line ? `:${finding.line}` : ""}`
          : "repository";
        out.push(`- \`${location}\`: ${finding.detail}\n`);
      }
      if (check.findings.length > 25) {
        out.push(line(`  and ${check.findings.length - 25} more`));
      }
      out.push("\n");
    }
  }

  out.push("\n## Coverage\n");
  out.push(
    table(
      ["Measured", "Count"],
      [
        ["files", String(scorecard.coverage.files)],
        ["documents", String(scorecard.coverage.docs)],
        ["links", String(scorecard.coverage.links)],
        ["anchors", String(scorecard.coverage.anchors)],
        ["path claims", String(scorecard.coverage.pathClaims)],
        ["commands", String(scorecard.coverage.commands)],
        ["configuration variables", String(scorecard.coverage.configVars)],
        ["services", String(scorecard.coverage.services)],
        ["packages", String(scorecard.coverage.packages)],
        [
          "checks evaluated",
          `${scorecard.coverage.checksApplicable}/${scorecard.coverage.checksTotal}`,
        ],
      ],
    ),
  );

  if (scorecard.notMeasured.length > 0) {
    out.push("\n\n## Not measured\n");
    for (const item of scorecard.notMeasured) {
      out.push(`- ${item.pillar ?? item.check}: ${item.reason}\n`);
    }
  }

  out.push("\n\n## Calibration\n");
  out.push(
    line(
      `Calibration set \`${scorecard.calibration.calibrationSet}\` (${scorecard.calibration.calibrationSize} repositories).`,
    ),
  );
  if (scorecard.thresholds.thresholdSource === "built-in-defaults") {
    out.push(
      line(
        "Thresholds fell back to the built-in defaults because `evals/thresholds.json` was not found. The values are generated from the same calibration output, but this scan did not read the shipped calibration file.",
      ),
    );
  }
  out.push(
    line(
      `Moving any single pillar weight by +/-20% changes the score by at most ${scorecard.calibration.weightSensitivityPoints} points.`,
    ),
  );
  const bandWeights = scorecard.calibration.bandWeights ?? [];
  for (const weight of bandWeights) {
    const label = weight.basis === "policy" ? "Reason" : "Provenance";
    out.push(
      `- \`BAND_WEIGHTS.${weight.band}\` = ${weight.value} (${weight.basis}). ${label}: ${weight.reason}\n`,
    );
  }
  if (
    scorecard.calibration.bandWeightEstimator &&
    bandWeights.some((w) => w.basis === "policy")
  ) {
    out.push(
      line(
        `The policy weights are replaced only by a measurement: ${scorecard.calibration.bandWeightEstimator}. The pilot's ablation arms are not that estimator; they measure the contribution of removing documents, conditional on the model.`,
      ),
    );
  }

  const stabilityOf = (key: string): string => {
    const stability = scorecard.thresholds.stability?.[key];
    const fields = [
      stability?.leaveOneOutMin,
      stability?.leaveOneOutMax,
      stability?.bootstrapLow,
      stability?.bootstrapHigh,
    ];
    if (!stability || fields.some((field) => typeof field !== "number"))
      return "";
    return ` Stability: leave-one-out ${stability.leaveOneOutMin}-${stability.leaveOneOutMax}, bootstrap 95% ${stability.bootstrapLow}-${stability.bootstrapHigh}.`;
  };

  out.push("\n## Thresholds\n");
  out.push(
    table(
      ["Threshold", "Value", "Source"],
      [
        [
          "missing paths per 1000",
          String(scorecard.thresholds.pathMissingPer1k),
          `${scorecard.thresholds.provenance.pathMissingPer1k ?? "calibration"}${stabilityOf("pathMissingPer1k")}`,
        ],
        [
          "ambiguous paths per 1000",
          String(scorecard.thresholds.pathAmbiguousPer1k),
          `${scorecard.thresholds.provenance.pathAmbiguousPer1k ?? "calibration"}${stabilityOf("pathAmbiguousPer1k")}`,
        ],
        [
          "entry file lines",
          `${scorecard.thresholds.entryMinLines}-${scorecard.thresholds.entryMaxLines}`,
          scorecard.thresholds.provenance.entryLines ?? "calibration",
        ],
        [
          "entry duplicate ratio",
          String(scorecard.thresholds.entryDuplicateRatio),
          scorecard.thresholds.provenance.entryDuplicateRatio ?? "calibration",
        ],
        [
          "env blocker percent",
          String(scorecard.thresholds.envBlockerPercent),
          scorecard.thresholds.provenance.envBlockerPercent ?? "calibration",
        ],
      ],
    ),
  );

  const decision = scorecard.calibration.decisionEvidence;
  if (decision) {
    out.push("\n## Decision tier\n");
    out.push(
      line(
        `The ${decision.answeredBy === "model" ? "decision model" : "deterministic baseline"} answered, chosen by the ${decision.routedBy}.`,
      ),
    );
    out.push(
      line(
        `${decision.documented} of the ${decision.required} configuration variables the code cannot run without are documented. The model was ${decision.model}, and the decision cost $${decision.cost.toFixed(4)}.`,
      ),
    );
  }

  const claim = scorecard.calibration.claimEvidence;
  if (claim) {
    out.push("\n## Claim tier\n");
    out.push(
      line(
        `The ${claim.answeredBy === "model" ? "decision model" : "deterministic baseline"} answered, chosen by the ${claim.routedBy}.`,
      ),
    );
    out.push(
      line(
        claim.model
          ? `${claim.contradicted} of the ${claim.claims} documented defaults are contradicted by the code. The model was ${claim.model}, and the decision cost $${claim.cost.toFixed(4)}.`
          : `${claim.contradicted} of the ${claim.claims} documented defaults are contradicted by the code, at a cost of $${claim.cost.toFixed(4)}.`,
      ),
    );
    if (claim.unsettled > 0) {
      out.push(
        line(
          `${claim.unsettled} could not be settled: the code shows no single default for them.`,
        ),
      );
    }
    if ((claim.optionalClaims ?? 0) > 0) {
      out.push(
        line(
          `${claim.optionalContradicted ?? 0} of the ${claim.optionalClaims} variables documented as optional are required by the code.`,
        ),
      );
      if ((claim.optionalUnsettled ?? 0) > 0) {
        out.push(
          line(
            `${claim.optionalUnsettled} of those could not be settled: the code's requirement is not decisive.`,
          ),
        );
      }
    }
  }

  return out.join("\n");
}
