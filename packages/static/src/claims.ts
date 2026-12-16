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
