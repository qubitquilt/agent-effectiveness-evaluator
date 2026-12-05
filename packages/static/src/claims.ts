import type { RepoModel } from "@aee/discover";

/**
 * The claims a document makes about the code.
 *
 * A claim is a sentence that asserts something about the repository, and the
 * question is whether the code agrees. The static tier already checks the
 * claims it can verify by reading the tree: the paths resolve and the
 * commands exist. The claims here are the ones it cannot, because the code
 * says what they mean in a value rather than in a name.
 */
export type ClaimKind = "env-default";

export interface DocClaim {
  /** The identifier of the claim, stable across runs. */
  id: string;
  kind: ClaimKind;
  /** The document the claim is in. */
  file: string;
  /** The line the claim is on. */
  line: number;
  /** The configuration variable the claim is about. */
  variable: string;
  /** The value the document says the variable defaults to. */
  value: string;
  /** The sentence the claim is in. */
  text: string;
}

/**
 * The value a default marker can name.
 *
 * A quoted token, a backticked token, or a number with an optional unit.
 * A bare word is not a value: "defaults to their own value" names no value,
 * and the grammar that accepted it produced a claim that measured the
 * wording of the sentence.
 */
const VALUE =
  "(?:`[^`]+`|\"[^\"]+\"|'[^']+'|[0-9]+(?:\\.[0-9]+)?(?:\\s*(?:mib|gib|kib|mb|gb|kb|milliseconds?|msecs?|ms|seconds?|secs?|minutes?|mins?|min|hours?|hrs?|hr|h|m|k))?)";

/**
 * Every shape a documented default takes, in one pattern.
 *
 * The shapes are alternations rather than five patterns, because five
 * patterns found the same default twice: the shape with the parenthesis and
 * the shape without it both matched, and a line whose segment held two
 * markers for one default was dropped as ambiguous.
 */
const DEFAULT_MARKER = new RegExp(
  [
    `\\bdefault(?:s|ed)?\\s+is\\s+(${VALUE})`,
    `\\bdefaults?\\s+to\\s+(${VALUE})`,
    `\\(\\s*default[:\\s]+(${VALUE})`,
    `\\bdefault[:\\s]+(${VALUE})`,
    `(${VALUE})\\s*\\(default\\)`,
  ].join("|"),
  "gi",
);

/** The variable a claim is about, in the backticks the documents use. */
const VARIABLE = /`([A-Z][A-Z0-9_]{2,})`/g;

/**
 * The values that are not defaults.
 *
 * A document that says "defaults to empty" is not claiming a value the code
 * can hold, and a document that says "defaults to a sibling of the work tree"
 * is describing a shape.
 */
const NOT_A_VALUE = new Set(["empty", "none", "null", "nil", "unset"]);

/**
 * Extract the claims a repository's documents make about its configuration.
 *
 * The grammar looks for a documented default value of a configuration
 * variable. It is deliberately narrow, and every rule in it was measured
 * against a real document.
 *
 * The value binds to the variable it sits beside. A line that reads "default
 * 20, `BOOP_CHUNK_MAX_LINES` (default 800)" states two defaults, and the
 * first one belongs to the variable named before it. Taking the first value
 * on the line bound the wrong default to the wrong variable.
 *
 * A line that names several variables and states several defaults is read in
 * order. A table row names three variables and then gives each one a
 * default, and the order of the sentence is the order of the values.
 *
 * A line whose counts do not match is not a claim about any one variable.
 * The value is bound to the segment between the variable and the next one,
 * and a segment with two defaults in it is ambiguous.
 *
 * The variable has to be one the code reads. A backticked word in capitals is
 * not a configuration variable, and a claim about one is not a claim about
 * the repository's configuration. Every one of those was a false positive
 * when the grammar accepted them.
 */
export function extractClaims(repo: RepoModel): DocClaim[] {
  const claims: DocClaim[] = [];
  const seen = new Set<string>();
  const read = new Set(
    repo.configVars.filter((variable) => !variable.testOnly).map((v) => v.name),
  );

  for (const doc of repo.docs) {
    const lines = doc.text.split("\n");
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index] ?? "";
      if (line.trim().length < 15) continue;

      const mentions: { name: string; at: number; end: number }[] = [];
      VARIABLE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = VARIABLE.exec(line)) !== null) {
        mentions.push({
          name: match[1] as string,
          at: match.index,
          end: match.index + match[0].length,
        });
      }
      if (mentions.length === 0) continue;

      const markers = defaultMarkersIn(line);
      if (markers.length === 0) continue;

      for (let position = 0; position < mentions.length; position++) {
        const mention = mentions[position] as {
          name: string;
          at: number;
          end: number;
        };
        if (!read.has(mention.name)) continue;
        const next = mentions[position + 1];
        const value = bindValue(mention, next, markers, mentions);
        if (!value) continue;

        const id = `${doc.relative}:${index + 1}:${mention.name}`;
        if (seen.has(id)) continue;
        seen.add(id);

        claims.push({
          id,
          kind: "env-default",
          file: doc.relative,
          line: index + 1,
          variable: mention.name,
          value,
          text: line.trim(),
        });
      }
    }
  }

  return claims;
}

/** A default marker and where it sits. */
interface Marker {
  value: string;
  at: number;
}

/** Every default marker in a line, with the value it names. */
function defaultMarkersIn(line: string): Marker[] {
  const markers: Marker[] = [];
  DEFAULT_MARKER.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DEFAULT_MARKER.exec(line)) !== null) {
    const group = match.slice(1).find((part) => part !== undefined);
    const raw = (group ?? "").replace(/[`"']/g, "").trim();
    if (!raw || raw.length > 40) continue;
    if (NOT_A_VALUE.has(raw.toLowerCase())) continue;
    if (!/^[A-Za-z0-9]/.test(raw)) continue;
    markers.push({ value: raw, at: match.index });
  }
  return markers.sort((a, b) => a.at - b.at);
}

/**
 * The value a variable is bound to.
 *
 * The segment between this variable and the next one holds the value when it
 * holds exactly one. When the line names as many variables as it states
 * defaults, the values are read in order. Anything else is ambiguous, and an
 * ambiguous claim is not a claim.
 */
function bindValue(
  mention: { name: string; at: number; end: number },
  next: { at: number } | undefined,
  markers: Marker[],
  mentions: { name: string; at: number }[],
): string | null {
  const after = markers.filter(
    (marker) => marker.at >= mention.end && (next ? marker.at < next.at : true),
  );
  if (after.length === 1) return (after[0] as Marker).value;

  if (markers.length === mentions.length && markers.length > 1) {
    const position = mentions.indexOf(mention);
    const marker = markers[position];
    return marker ? marker.value : null;
  }

  return null;
}
