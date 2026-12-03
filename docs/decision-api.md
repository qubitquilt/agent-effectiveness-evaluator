# The decision tier

The decision tier answers the bounded questions a language model answers
badly: is this claim true, how bad is this, how much work is the fix. A
generative model estimates its own confidence poorly. A decision model returns
a calibrated probability, so a threshold means something.

This page records what was measured against the live API on 2026-12-03, so the
Tier 1 build starts from facts rather than from a price list.

## What was verified

| Fact                  | Value                                                            |
| --------------------- | ---------------------------------------------------------------- |
| Endpoint              | `POST https://openrouter.ai/api/alpha/decisions`                 |
| Model id              | `typesafe/jev-1.13`, and `typesafe/jev-1.14`                     |
| Resolved model        | `typesafe/jev-1.14-20261014`                                     |
| Question kinds        | `noul`, `choice`, `score`                                        |
| Questions per request | Many. Three were sent in one call and all three answered.        |
| Price                 | $0.042 per million input tokens, no charge for output            |
| Cost of one call      | $0.0000129 at 307 input tokens, $0.0000942 at 2,244 input tokens |
| Latency               | 244 ms for the 2,244 token call, round trip                      |

The cost per call is the number that decides the design. At 2,244 input
tokens a call costs about $0.000094. Verifying all 807 findings in the
18-repository calibration set costs about $0.08. The decision tier is never
the expensive part of this tool.

## The request shape

```json
{
  "model": "typesafe/jev-1.14",
  "state": "The evidence the decision is made from.",
  "questions": {
    "still_true": {
      "type": "noul",
      "instructions": "Is the documented command present in the Makefile?",
      "criteria": {
        "true": "The Makefile defines it",
        "false": "The Makefile does not define it"
      }
    },
    "severity": {
      "type": "choice",
      "instructions": "How badly does a command that does not exist hurt an agent?",
      "criteria": {
        "blocker": "The agent cannot proceed at all",
        "degrade": "The agent loses a step and recovers",
        "cosmetic": "No effect"
      }
    },
    "effort": {
      "type": "score",
      "instructions": "How much work is fixing a stale command reference?",
      "criteria": ["trivial", "small", "moderate", "large"]
    }
  }
}
```

## The answer shape

```json
{
  "model": "typesafe/jev-1.14-20261014",
  "answers": {
    "still_true": { "type": "noul", "noul": 0.22 },
    "severity": {
      "type": "choice",
      "choice": "blocker",
      "probabilities": { "blocker": 0.42, "degrade": 0.19, "cosmetic": 0.39 },
      "confidence": 0.13
    },
    "effort": {
      "type": "score",
      "score": 1,
      "legend": { "0": "trivial", "1": "small", "2": "moderate", "3": "large" },
      "probabilities": { "0": 0.53, "1": 0.17, "2": 0.07, "3": 0.23 },
      "confidence": 0
    }
  },
  "usage": { "input_tokens": 2244, "output_tokens": 75, "cost": 0.000094248 }
}
```

A `noul` answer carries one probability. A `choice` answer carries the winning
option, the probability of every option, and a confidence. A `score` answer
carries the level, the legend, the probability of every level, and a
confidence.

## What the measurement showed about calibration

Two probes were run against the same defect, a documented command with no
Makefile target behind it.

| Probe                                                              | Answer      | Reading                                                                    |
| ------------------------------------------------------------------ | ----------- | -------------------------------------------------------------------------- |
| "Does the Makefile define test-backend?" with the Makefile in hand | `noul` 0.06 | The model read the evidence and gave a low probability to the false claim. |
| The same defect without the Makefile in the state                  | `noul` 0.22 | Without evidence the model hedges upward.                                  |

The gap between 0.06 and 0.22 is the whole argument for putting the evidence
in the state. A decision model with no evidence is guessing, and a guess that
leans toward yes is worse than no verdict.

The `confidence` field deserves its own note. A `choice` answer can carry a
low confidence while still naming a winner. A low confidence is a reason to
route the case to a stronger model or to a human, not a reason to average it
away.

## Where the decision tier earns its place

| Decision           | Question kind | What it decides                                                      |
| ------------------ | ------------- | -------------------------------------------------------------------- |
| Claim verification | `noul`        | Whether a documentation claim still matches the code                 |
| Severity           | `choice`      | Whether a defect blocks an agent or merely slows it down             |
| Fix effort         | `score`       | The order of the fix queue                                           |
| Trip root cause    | `choice`      | Whether the guidance was wrong, missing, ambiguous, or the agent was |
| Next action        | `choice`      | Which probe to run next, which finding to fix first                  |

## The rule that governs the tier

**A decision model earns its seat or loses it.** On the labelled fixture set,
each decision is compared against a deterministic baseline that needs no model:
path existence, script existence, the name index. The comparison measures
accuracy, macro F1, the Brier score, and the calibration error. Where the
decision model does not beat the baseline, the baseline is used and the report
says which one ran.

This is the same rule the Tier 2 pilot obeys, and the same rule the thresholds
obey. Nothing enters the score without a measurement behind it.

## What is not built

The tier is designed and its API is verified. No client, no cache, no
calibration harness, and no fallback logic exist in the tree yet. The Tier 0
checks that a decision model would strengthen are deterministic and run
without it, so the tool is useful before this tier ships.
