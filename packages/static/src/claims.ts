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
export type ClaimKind = "env-default" | "env-optional";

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
  /**
   * What the document says about the variable: the value it defaults to, or
   * `optional` when the document says the variable can be left unset.
   */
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
  "(?:`[^`]+`|\"[^\"]+\"|'[^']+'|[0-9]+(?:\\.[0-9]+)*(?:\\s*(?:mib|gib|kib|mb|gb|kb|milliseconds?|msecs?|ms|seconds?|secs?|minutes?|mins?|min|hours?|hrs?|hr|h|m|k))?)";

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
    `\\bdefault\\s*=\\s*(${VALUE})`,
    `\\bdefault[:\\s]+(${VALUE})`,
    `(${VALUE})\\s*\\(default\\)`,
  ].join("|"),
  "gi",
);

/**
 * Every shape a document uses to call a configuration variable optional.
 *
 * The shapes are the ones a real document writes: "`FOO` (optional)",
 * "optional `FOO`", "`FOO` is not required", "`FOO` can be omitted". A marker
 * is bound to a variable by position, on the same terms as a default marker,
 * and a bare "optional" in a sentence about something else binds to nothing.
 */
const OPTIONAL_MARKER = new RegExp(
  [
    "\\boptional\\b",
    "\\bnot\\s+required\\b",
    "\\b(?:can|may)\\s+be\\s+(?:omitted|left\\s+unset|skipped|ignored)\\b",
    "\\bno\\s+need\\s+to\\s+(?:set|configure|provide|export)\\b",
    "\\bis\\s+not\\s+needed\\b",
    "\\bis\\s+unnecessary\\b",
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
 *
 * A heading that names one variable binds the one default marker in its
 * section. Configuration references give every variable its own heading and
 * state the default below it, on a line that never repeats the name. The
 * section rule is the line rule stretched over a section: exactly one
 * marker, and no other variable named on the marker's line.
 *
 * The same line grammar reads the other claim a document makes about a
 * variable's presence: that it is optional. The marker binds to the nearest
 * name on the line, never across the end of a sentence, and the claim is
 * emitted only when that name is one the code reads. An unread token in
 * capitals is as often a keyword as a variable, and letting it win the marker
 * loses a claim rather than inventing one. That claim is checked against the
 * config-requirement decision, which already says which variables the code
 * cannot run without.
 */
export function extractClaims(repo: RepoModel): DocClaim[] {
  const claims: DocClaim[] = [];
  const seen = new Set<string>();
  const read = new Set(
    repo.configVars.filter((variable) => !variable.testOnly).map((v) => v.name),
  );
  const add = (claim: DocClaim): void => {
    if (seen.has(claim.id)) return;
    seen.add(claim.id);
    claims.push(claim);
  };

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
      const optional = optionalMarkersIn(line);
      if (markers.length === 0 && optional.length === 0) continue;
      const optionalBound =
        optional.length > 0
          ? optionalBindings(line, mentions, optional)
          : new Set<number>();

      for (let position = 0; position < mentions.length; position++) {
        const mention = mentions[position] as {
          name: string;
          at: number;
          end: number;
        };
        if (!read.has(mention.name)) continue;
        const next = mentions[position + 1];

        if (markers.length > 0) {
          const value = bindValue(mention, next, markers, mentions);
          if (value) {
            add({
              id: `${doc.relative}:${index + 1}:${mention.name}`,
              kind: "env-default",
              file: doc.relative,
              line: index + 1,
              variable: mention.name,
              value,
              text: line.trim(),
            });
          }
        }

        if (optionalBound.has(position)) {
          add({
            id: `${doc.relative}:${index + 1}:${mention.name}:optional`,
            kind: "env-optional",
            file: doc.relative,
            line: index + 1,
            variable: mention.name,
            value: "optional",
            text: line.trim(),
          });
        }
      }
    }

    for (const claim of headingClaims(doc, lines, read)) {
      const pair = `${claim.variable}|${claim.value}`;
      const already = claims.some(
        (candidate) =>
          candidate.file === claim.file &&
          `${candidate.variable}|${candidate.value}` === pair,
      );
      if (already || seen.has(claim.id)) continue;
      seen.add(claim.id);
      claims.push(claim);
    }
  }

  return claims;
}

/** The variable a heading names, when it names exactly one variable. */
const HEADING = /^#{1,6}\s+(.*)$/;

/**
 * The claims a document makes in one variable's own section.
 *
 * Configuration references often give every variable a heading and state its
 * default lines below it, on a line that never names the variable again:
 *
 *     ### `SERVICE_RETRIES`
 *
 *     Values: `1` to `9` | Default = `3`
 *
 * The heading binds the value on the same terms the line grammar binds the
 * variable beside its marker. The section has to hold one distinct default
 * value: a section stating two different defaults is ambiguous, and which
 * one belongs to the heading variable is the wording of the section, not a
 * fact. Restating the same value counts once. A marker
 * line that names another variable is not counted, unless that name is the
 * value itself ("defaults to `SMTP_USER`"), because then the line is about
 * the other variable.
 *
 * A section ends at a heading of the same or a higher level. A deeper
 * heading (a `#### Default` subsection under a `### VARIABLE` heading) does
 * not end it, so a default stated there still binds to the section variable.
 * Fenced code blocks are ignored entirely: an example `.env` block is not a
 * claim, and a `#` comment line inside a fence is not a heading. Setext
 * headings (a title underlined with `===` or `---`) count as headings at
 * levels 1 and 2.
 */
function headingClaims(
  doc: {
    relative: string;
    text: string;
  },
  lines: string[],
  read: Set<string>,
): DocClaim[] {
  const claims: DocClaim[] = [];
  let section: { var: string; level: number } | null = null;
  let markers: { value: string; line: number; text: string }[] = [];
  let inFence = false;
  let fenceChar: string | null = null;

  const flush = (): void => {
    // Restatements of the same value are one claim: a `- Default: \`2\``
    // line and a later "it defaults to 2" sentence state one fact. Two
    // different values in one section are ambiguous and yield nothing.
    if (section && new Set(markers.map((marker) => marker.value)).size === 1) {
      const marker = markers[0] as {
        value: string;
        line: number;
        text: string;
      };
      claims.push({
        id: `${doc.relative}:${marker.line}:${section.var}`,
        kind: "env-default",
        file: doc.relative,
        line: marker.line,
        variable: section.var,
        value: marker.value,
        text: marker.text,
      });
    }
    markers = [];
  };

  const onHeading = (text: string, level: number): void => {
    if (section && level > section.level) return;
    flush();
    section = null;
    VARIABLE.lastIndex = 0;
    const names = new Set(
      [...text.matchAll(VARIABLE)].map((match) => match[1] as string),
    );
    if (names.size !== 1) return;
    const name = [...names][0] as string;
    if (read.has(name)) section = { var: name, level };
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();

    const fence = /^(```+|~~~+)/.exec(trimmed);
    if (fence) {
      const ch = (fence[1] as string)[0] as string;
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
      } else if (ch === fenceChar) {
        inFence = false;
        fenceChar = null;
      }
      continue;
    }
    if (inFence) continue;

    // A setext heading: this line underlined by === or ---. The title line
    // itself is the heading text, and the underline is consumed with it.
    const next = (lines[index + 1] ?? "").trim();
    const setextLevel = /^=+$/.test(next) ? 1 : /^-+$/.test(next) ? 2 : 0;
    if (setextLevel > 0 && trimmed.length > 0 && !/^[#>\-|*+]/.test(trimmed)) {
      onHeading(trimmed, setextLevel);
      index++;
      continue;
    }

    const heading = HEADING.exec(trimmed);
    if (heading) {
      const level = (trimmed.match(/^#+/)?.[0] ?? "#").length;
      onHeading(heading[1] as string, level);
      continue;
    }
    if (!section || !trimmed) continue;

    VARIABLE.lastIndex = 0;
    const mentions = [...line.matchAll(VARIABLE)].map((match) => match[1]);
    for (const marker of defaultMarkersIn(line)) {
      const foreign = mentions.some(
        (name) => name !== section?.var && name !== marker.value,
      );
      if (foreign) continue;
      markers.push({
        value: marker.value,
        line: index + 1,
        text: trimmed,
      });
    }
  }
  flush();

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
    // A value can start with `~` when it is a home-relative path
    // ("defaults to `~/.config/openchamber`"), which is how directory
    // defaults are usually written. Other leading punctuation is prose.
    if (!/^[A-Za-z0-9~]/.test(raw)) continue;
    markers.push({ value: raw, at: match.index });
  }
  return markers.sort((a, b) => a.at - b.at);
}

/**
 * Whether a position sits inside a backtick code span.
 *
 * An odd number of backticks before it opens a span that has not closed yet.
 * The grammar's variables are written in single-backtick spans, so the parity
 * is the shape it has to read.
 */
function insideCodeSpan(line: string, at: number): boolean {
  const before = line.slice(0, at).match(/`/g);
  return (before?.length ?? 0) % 2 === 1;
}

/** Every marker in a line that calls a variable optional. */
function optionalMarkersIn(line: string): { at: number; end: number }[] {
  const markers: { at: number; end: number }[] = [];
  OPTIONAL_MARKER.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = OPTIONAL_MARKER.exec(line)) !== null) {
    // "not optional", "non-optional", "isn't optional" and "never optional"
    // say the opposite. The word "optional" is what is negated; the marker
    // "not required" is itself a way of saying optional and is kept.
    if (match[0].toLowerCase() === "optional") {
      // A marker inside a code span is a literal, not a claim about the
      // variable beside it: "`FOO` controls the `optional` middleware".
      if (insideCodeSpan(line, match.index)) continue;
      const before = line.slice(Math.max(0, match.index - 24), match.index);
      if (
        /(?:^|\W)(?:not(?:\s+strictly)?|never|non|isn'?t|no\s+longer)\s*[-\s]*$/i.test(
          before,
        )
      ) {
        continue;
      }
    }
    markers.push({ at: match.index, end: match.index + match[0].length });
  }
  return markers;
}

/**
 * Which variable each optional marker is bound to.
 *
 * Every marker binds at most one variable, and the nearest eligible one wins.
 * Binding each variable independently gave one marker to two variables: in
 * "`NTFY_URL` + optional `NTFY_TOKEN`" the word is next to the second name and
 * three characters from the first, and both were called optional.
 *
 * A table row is read by its subject. "| `STOCK_GROUP_N` / `EMAIL_GROUP_N` |
 * ... `STOCK_LIST` ... | Optional |" is a row about the first two names, with a
 * status cell that applies to the row. Binding by distance called the last
 * name in the description optional, and `LITELLM_MODEL`, which appears only
 * inside the description of another row's variable, was claimed the same way.
 * When the marker is a status cell, the variables in the row's first cell are
 * the ones it is about.
 *
 * A marker separated from the variable by the end of a sentence is not bound
 * either. "`LINEAR_CLIENT_SECRET` is read from settings.json. Optional with
 * PKCE." is a real claim, and this rule misses it; a rule that accepted it
 * also bound "optional" from one sentence to a variable in the next, and
 * precision is what this grammar is for.
 */
function optionalBindings(
  line: string,
  mentions: { name: string; at: number; end: number }[],
  markers: { at: number; end: number }[],
): Set<number> {
  const bound = new Set<number>();
  const table = line.trimStart().startsWith("|");
  const first = line.indexOf("|");
  const firstCellEnd =
    table && first >= 0
      ? (() => {
          const second = line.indexOf("|", first + 1);
          return second < 0 ? line.length : second;
        })()
      : -1;

  for (const marker of markers) {
    if (table && isStatusCell(line, marker)) {
      mentions.forEach((mention, index) => {
        if (mention.at < firstCellEnd) bound.add(index);
      });
      continue;
    }

    let best = -1;
    let bestGap = Number.POSITIVE_INFINITY;
    let tied = false;
    mentions.forEach((mention, index) => {
      if (bound.has(index)) return;
      const gap = optionalGap(line, mention, marker);
      if (gap === null) return;
      if (gap < bestGap) {
        best = index;
        bestGap = gap;
        tied = false;
      } else if (gap === bestGap) {
        tied = true;
      }
    });
    if (best >= 0 && !tied) bound.add(best);
  }

  return bound;
}

/** Whether a marker is a whole table cell, such as `| Optional |`. */
function isStatusCell(
  line: string,
  marker: { at: number; end: number },
): boolean {
  const start = line.lastIndexOf("|", marker.at) + 1;
  const end = line.indexOf("|", marker.end);
  const cell = line.slice(start, end < 0 ? line.length : end).trim();
  if (!cell) return false;
  OPTIONAL_MARKER.lastIndex = 0;
  const match = OPTIONAL_MARKER.exec(cell);
  if (!match || match.index !== 0) return false;
  // The rest of the cell is punctuation, or another marker word ("not
  // required"), never a description of something else.
  const rest = cell.slice(match[0].length);
  return /^[\s*_.)\]]*$/.test(rest);
}

/**
 * The distance between a marker and a variable, or null when they cannot be
 * bound.
 *
 * After the name, a whole clause is allowed, but not a sentence boundary. A
 * marker before the name has to be adjacent: only punctuation between them.
 */
function optionalGap(
  line: string,
  mention: { at: number; end: number },
  marker: { at: number; end: number },
): number | null {
  if (marker.at >= mention.end) {
    const gap = line.slice(mention.end, marker.at);
    if (gap.length > 120) return null;
    if (/[.!?](?:\s|$)/.test(gap)) return null;
    return marker.at - mention.end;
  }
  if (marker.end <= mention.at) {
    const gap = line.slice(marker.end, mention.at);
    // Only punctuation, in every shape a parenthetical or emphasis writes:
    // "(optional) `FOO`", "[optional] `FOO`", "*optional* `FOO`".
    if (!/^[\s:([`'")\]}_*-]*$/.test(gap)) return null;
    return mention.at - marker.end;
  }
  return null;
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
