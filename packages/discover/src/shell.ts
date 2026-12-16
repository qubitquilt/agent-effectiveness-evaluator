/**
 * Shell heredocs, and why their bodies are not code.
 *
 * A heredoc body is data. The shell writes it to a file or to a pipe, and it
 * never runs it. A test script that writes a TypeScript file with a heredoc
 * does not read the environment variables that TypeScript names, and a read
 * inside a heredoc is not a read by the repository.
 */

/**
 * The opening of a heredoc.
 *
 * A here-string (`<<<`) is not a heredoc: it feeds the command a string and
 * has no body, so the lookbehind keeps the third `<` from opening one.
 */
const HEREDOC_PATTERN = /(?<!<)<<-?\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/;

/**
 * Blank the bodies of shell heredocs, keeping every line.
 *
 * The line count is kept so that a finding still points at the line the read
 * is on. The body lines become empty strings, and the opening and closing
 * lines stay, because they are the shell's own code.
 */
export function stripShellHeredocs(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  let delimiter: string | null = null;
  for (const line of lines) {
    if (delimiter !== null) {
      if (line.trim() === delimiter) {
        delimiter = null;
        out.push(line);
      } else {
        out.push("");
      }
      continue;
    }
    const match = HEREDOC_PATTERN.exec(line);
    if (match) {
      delimiter = match[1] as string;
      out.push(line);
      continue;
    }
    out.push(line);
  }
  return out.join("\n");
}

/** The extensions whose heredocs hold data rather than code. */
const SHELL_EXTENSIONS = new Set([".sh", ".bash", ".zsh"]);

/** Whether a file is a shell script. */
export function isShellScript(extension: string): boolean {
  return SHELL_EXTENSIONS.has(extension);
}

/**
 * One variable assigned inside a template the code writes as a shell script.
 *
 * The generated script is what reads the variable, and the code that writes
 * it is where the assignment is written, so the site sits in the generating
 * file. The value is the literal the assignment sets, when the assignment
 * sets one: `NAME=3`, `export NAME="3"` and the shell's own default form
 * `NAME=${NAME:-3}` all carry `3`. An assignment that expands something else
 * (`NAME=$OTHER`, a template interpolation) has no literal value, and the
 * token is what was written instead, for a constant to resolve against.
 */
export interface GeneratedScriptAssignment {
  name: string;
  /** Offset of the variable name in the source text. */
  at: number;
  /** The right-hand side as written, or the identifier it interpolates. */
  token: string;
  /** The literal value the assignment sets, or null when it sets none. */
  value: string | null;
}

/** One string or template literal in a source file, with where it sits. */
interface ScriptLiteral {
  start: number;
  end: number;
  contentStart: number;
  content: string;
  /** Decoded character index to source offset, when escapes were decoded. */
  indexMap: number[] | null;
}

const JS_LITERAL_EXTENSIONS = new Set([
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
]);

type LiteralFamily = "js" | "py" | "go";

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * One quoted string, read whole, with its escapes decoded.
 *
 * The decoder keeps a map from decoded characters back to source offsets,
 * because a script built as `"export NAME=3\n"` carries its assignments on
 * one source line behind escape sequences, and a finding still has to point
 * at that line. An unterminated string ends at the newline, as it does in
 * the languages that allow no multiline single-quoted strings.
 */
function readQuoted(
  text: string,
  start: number,
  quote: string,
): { literal: ScriptLiteral; end: number } {
  let decoded = "";
  const indexMap: number[] = [];
  let index = start + 1;
  while (index < text.length) {
    const ch = text[index] as string;
    if (ch === quote) {
      return {
        literal: {
          start,
          end: index + 1,
          contentStart: start + 1,
          content: decoded,
          indexMap,
        },
        end: index + 1,
      };
    }
    if (ch === "\n") break;
    if (ch === "\\") {
      const next = text[index + 1];
      if (next === undefined) break;
      decoded +=
        next === "n" ? "\n" : next === "t" ? "\t" : next === "r" ? "\r" : next;
      indexMap.push(index);
      index += 2;
      continue;
    }
    decoded += ch;
    indexMap.push(index);
    index++;
  }
  return {
    literal: {
      start,
      end: index,
      contentStart: start + 1,
      content: decoded,
      indexMap,
    },
    end: index,
  };
}

/** The offset just past the interpolation that opens at `openBrace`. */
function interpolationEnd(text: string, openBrace: number): number {
  let depth = 0;
  let index = openBrace;
  while (index < text.length) {
    const ch = text[index] as string;
    if (ch === "/" && text[index + 1] === "/") {
      const newline = text.indexOf("\n", index);
      index = newline < 0 ? text.length : newline + 1;
      continue;
    }
    if (ch === "/" && text[index + 1] === "*") {
      const close = text.indexOf("*/", index + 2);
      index = close < 0 ? text.length : close + 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      index = readQuoted(text, index, ch).end;
      continue;
    }
    if (ch === "`") {
      index = templateEnd(text, index);
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return index + 1;
    }
    index++;
  }
  return text.length;
}

/**
 * The offset just past the template literal that opens at `start`.
 *
 * An interpolation can carry a string or a nested template of its own, so
 * the closing backtick is the one at interpolation depth zero, not the
 * first backtick the text happens to hold.
 */
function templateEnd(text: string, start: number): number {
  let index = start + 1;
  while (index < text.length) {
    const ch = text[index] as string;
    if (ch === "\\") {
      index += 2;
      continue;
    }
    if (ch === "`") return index + 1;
    if (ch === "$" && text[index + 1] === "{") {
      index = interpolationEnd(text, index + 1);
      continue;
    }
    index++;
  }
  return text.length;
}

/** Every string and template literal in a JavaScript or TypeScript file. */
function jsScriptLiterals(text: string): ScriptLiteral[] {
  const literals: ScriptLiteral[] = [];
  let index = 0;
  while (index < text.length) {
    const ch = text[index] as string;
    if (ch === "/" && text[index + 1] === "/") {
      const newline = text.indexOf("\n", index);
      index = newline < 0 ? text.length : newline + 1;
      continue;
    }
    if (ch === "/" && text[index + 1] === "*") {
      const close = text.indexOf("*/", index + 2);
      index = close < 0 ? text.length : close + 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const read = readQuoted(text, index, ch);
      literals.push(read.literal);
      index = read.end;
      continue;
    }
    if (ch === "`") {
      const end = templateEnd(text, index);
      const closing = end > index + 1 && text[end - 1] === "`" ? end - 1 : end;
      literals.push({
        start: index,
        end,
        contentStart: index + 1,
        content: text.slice(index + 1, closing),
        indexMap: null,
      });
      index = end;
      continue;
    }
    index++;
  }
  return literals;
}

/** Every string literal in a Python file, triple-quoted ones included. */
function pythonScriptLiterals(text: string): ScriptLiteral[] {
  const literals: ScriptLiteral[] = [];
  let index = 0;
  while (index < text.length) {
    const ch = text[index] as string;
    if (ch === "#") {
      const newline = text.indexOf("\n", index);
      index = newline < 0 ? text.length : newline + 1;
      continue;
    }
    const triple = text.startsWith('"""', index)
      ? '"""'
      : text.startsWith("'''", index)
        ? "'''"
        : null;
    if (triple !== null) {
      const close = text.indexOf(triple, index + 3);
      const end = close < 0 ? text.length : close + 3;
      literals.push({
        start: index,
        end,
        contentStart: index + 3,
        content: text.slice(index + 3, close < 0 ? text.length : close),
        indexMap: null,
      });
      index = end;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const read = readQuoted(text, index, ch);
      literals.push(read.literal);
      index = read.end;
      continue;
    }
    index++;
  }
  return literals;
}

/**
 * Every string literal in a Go file.
 *
 * A raw string has no escapes to decode. An interpreted string is decoded
 * like any other quoted string, because a script built as
 * `"#!/bin/sh\nexport NAME=3\n"` carries its assignments behind `\n`
 * escapes on one source line. Rune literals are skipped, not collected:
 * they hold one character, never a script.
 */
function goScriptLiterals(text: string): ScriptLiteral[] {
  const literals: ScriptLiteral[] = [];
  let index = 0;
  while (index < text.length) {
    const ch = text[index] as string;
    if (ch === "/" && text[index + 1] === "/") {
      const newline = text.indexOf("\n", index);
      index = newline < 0 ? text.length : newline + 1;
      continue;
    }
    if (ch === "/" && text[index + 1] === "*") {
      const close = text.indexOf("*/", index + 2);
      index = close < 0 ? text.length : close + 2;
      continue;
    }
    if (ch === '"') {
      const read = readQuoted(text, index, ch);
      literals.push(read.literal);
      index = read.end;
      continue;
    }
    if (ch === "'") {
      index = readQuoted(text, index, ch).end;
      continue;
    }
    if (ch === "`") {
      const close = text.indexOf("`", index + 1);
      const end = close < 0 ? text.length : close + 1;
      literals.push({
        start: index,
        end,
        contentStart: index + 1,
        content: text.slice(index + 1, close < 0 ? text.length : close),
        indexMap: null,
      });
      index = end;
      continue;
    }
    index++;
  }
  return literals;
}

/** The offset of the bracket that matches the one at `open`, or -1. */
function matchingBracket(
  text: string,
  open: number,
  family: LiteralFamily,
): number {
  let depth = 0;
  let index = open;
  while (index < text.length) {
    const ch = text[index] as string;
    if (family !== "py" && ch === "/" && text[index + 1] === "/") {
      const newline = text.indexOf("\n", index);
      index = newline < 0 ? text.length : newline + 1;
      continue;
    }
    if (family !== "py" && ch === "/" && text[index + 1] === "*") {
      const close = text.indexOf("*/", index + 2);
      index = close < 0 ? text.length : close + 2;
      continue;
    }
    if (family === "py" && ch === "#") {
      const newline = text.indexOf("\n", index);
      index = newline < 0 ? text.length : newline + 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      if (
        family === "py" &&
        (text.startsWith('"""', index) || text.startsWith("'''", index))
      ) {
        const delimiter = text.slice(index, index + 3);
        const close = text.indexOf(delimiter, index + 3);
        index = close < 0 ? text.length : close + 3;
        continue;
      }
      index = readQuoted(text, index, ch).end;
      continue;
    }
    if (ch === "`") {
      if (family === "go") {
        const close = text.indexOf("`", index + 1);
        index = close < 0 ? text.length : close + 1;
      } else {
        index = templateEnd(text, index);
      }
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") {
      depth--;
      if (depth === 0) return index;
    }
    index++;
  }
  return -1;
}

/**
 * Where the statement holding a call at `at` begins.
 *
 * The boundary is the start of the logical line: scanning backwards, a
 * closing bracket opens a level a matching opening bracket closes, and a
 * newline or semicolon at level zero ends the statement, unless the line
 * above ends with a continuation (a trailing backslash, or in JavaScript
 * an operator or comma) or the line below begins with a method-chain dot
 * or a bracket. The semicolon matters for JavaScript written with them;
 * the newline matters for Python, Go, and JavaScript written without them
 * (ASI style), where the previous semicolon may be a whole file away.
 * Without that bound, the context of a call spans previous statements, and
 * an interpreter named three lines earlier makes an unrelated call look
 * like a shell command.
 */
function statementStartBefore(
  text: string,
  at: number,
  family: LiteralFamily,
): number {
  let depth = 0;
  const floor = Math.max(0, at - 2000);
  for (let index = at - 1; index > floor; index--) {
    const ch = text[index] as string;
    if (ch === ")" || ch === "]" || ch === "}") depth++;
    else if (ch === "(" || ch === "[" || ch === "{") depth--;
    else if (ch === ";" && depth <= 0) return index + 1;
    else if (ch === "\n" && depth <= 0) {
      let previous = index - 1;
      while (
        previous >= 0 &&
        (text[previous] === "\r" ||
          text[previous] === " " ||
          text[previous] === "\t")
      ) {
        previous--;
      }
      const prevCh = text[previous];
      if (prevCh === "\\") continue;
      if (family === "js") {
        if (prevCh !== undefined && ",=+-*/%&|^?:.".includes(prevCh)) {
          continue;
        }
        let next = index + 1;
        while (next < at && /\s/.test(text[next] as string)) next++;
        const nextCh = text[next];
        if (nextCh === "." || nextCh === "(" || nextCh === "[") continue;
      }
      return index + 1;
    }
  }
  return floor > 0 ? at - 300 : 0;
}

/** One call in a source file, and the statement that holds it. */
interface CallSpan {
  start: number;
  end: number;
  name: string;
  text: string;
  context: string;
  contextStart: number;
}

/**
 * The calls a pattern names, each with its text and its statement.
 *
 * The statement matters as much as the call: `Path("run.sh").write_text(x)`
 * names the script before the call that writes it, and a path held in a
 * variable is named in the arguments, not beside the data.
 */
function callSpans(
  text: string,
  pattern: RegExp,
  family: LiteralFamily,
): CallSpan[] {
  const calls: CallSpan[] = [];
  pattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const open = text.indexOf("(", match.index);
    if (open < 0) continue;
    const close = matchingBracket(text, open, family);
    if (close < 0) continue;
    const contextStart = statementStartBefore(text, match.index, family);
    calls.push({
      start: match.index,
      end: close + 1,
      name: match[1] as string,
      text: text.slice(match.index, close + 1),
      context: text.slice(contextStart, close + 1),
      contextStart,
    });
  }
  return calls;
}

const SHELL_PATH = /["'`]([^"'`\n]*\.(?:sh|bash|zsh))["'`]/;
const NON_SHELL_PATH =
  /["'`]([^"'`\n]*\.(?:md|markdown|txt|json|html?|xml|ya?ml|toml|csv|log))["'`]/;
const SHELL_INTERPRETER = /["'`](?:\/[\w.\-]*\/)?(?:sh|bash|zsh)["'`]/;
// A `-c` argument alone never makes a call a shell command (`python3 -c`,
// `tar -c`, `git -c` all take one); the interpreter check above it is what
// counts, so `sh -c` qualifies through its interpreter, not its flag. The
// shebang anchors at the start of the template (after optional blank
// space), not at any line inside it: a script quoted in prose documentation
// is not a script this code writes.
const SHELL_FLAG = /\bshell\s*[:=]\s*(?:true|True)\b/;
const SHEBANG = /^\s*#!.*\b(?:sh|bash|zsh)\b/;

/**
 * Where the statement starting before `from` ends, bounded and string-aware.
 *
 * A semicolon at bracket depth zero ends it in every family. A newline at
 * depth zero ends it in Python and Go, and in JavaScript written without
 * semicolons, unless the line above ends with a continuation or the line
 * below begins with one. The bound matters for path variables: an
 * assignment's value is searched only within its own statement, so in ASI
 * style a `.sh` literal two statements below cannot make an earlier
 * variable a script path, nor consume its assignment in a wider match.
 */
function statementEnd(
  text: string,
  from: number,
  family: LiteralFamily,
): number {
  const limit = Math.min(text.length, from + 200);
  let depth = 0;
  for (let index = from; index < limit; index++) {
    const ch = text[index] as string;
    if (ch === "'" || ch === '"') {
      if (
        family === "py" &&
        (text.startsWith('"""', index) || text.startsWith("'''", index))
      ) {
        const delimiter = text.slice(index, index + 3);
        const close = text.indexOf(delimiter, index + 3);
        index = close < 0 ? limit : close + 2;
        continue;
      }
      index = readQuoted(text, index, ch).end - 1;
      continue;
    }
    if (ch === "`") {
      index =
        (family === "go"
          ? text.indexOf("`", index + 1) + 1
          : templateEnd(text, index)) - 1;
      if (index < 0) return limit;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") depth--;
    else if (ch === ";" && depth <= 0) return index;
    else if (ch === "\n" && depth <= 0) {
      let previous = index - 1;
      while (
        previous >= from &&
        (text[previous] === "\r" ||
          text[previous] === " " ||
          text[previous] === "\t")
      ) {
        previous--;
      }
      const prevCh = text[previous];
      if (prevCh === "\\") continue;
      if (family === "js") {
        if (prevCh !== undefined && ",=+-*/%&|^?:.".includes(prevCh)) {
          continue;
        }
        let next = index + 1;
        while (next < limit && /\s/.test(text[next] as string)) next++;
        const nextCh = text[next];
        if (nextCh === "." || nextCh === "(" || nextCh === "[") continue;
      }
      return index;
    }
  }
  return limit;
}

/**
 * The variables a file holds a path with one of `extensions` in.
 *
 * The path is only a literal away: a constant names `runner.sh`, and the
 * write that uses the constant names nothing a scan for `.sh` can see. The
 * same tracking applies to non-shell paths, because the exclusion of a
 * template written as documentation has to see `notes.md` held in a
 * variable exactly as the inclusion of a script sees `runner.sh` held in
 * one. An assignment is read at the start of a statement (after a newline,
 * a semicolon, a brace, a closing paren or an `else`, so a braceless
 * conditional body and a second assignment on one line count), and only
 * its own statement is searched for the literal.
 */
function pathVariables(
  text: string,
  extensions: string,
  family: LiteralFamily,
): Set<string> {
  const names = new Set<string>();
  const quoted = new RegExp(`["'\`](?:[^"'\`\n]*\\.)(?:${extensions})["'\`]`);
  const assignments =
    /(?:^|[;{\n)]|\belse)\s*(?:export\s+)?(?:const\s+|let\s+|var\s+)?([A-Za-z_$][\w$]*)\s*(?::[^=\n]+?)?(?::=|=)(?!=)/gm;
  let match: RegExpExecArray | null;
  while ((match = assignments.exec(text)) !== null) {
    const from = match.index + match[0].length;
    const segment = text.slice(from, statementEnd(text, from, family));
    if (quoted.test(segment)) names.add(match[1] as string);
  }
  return names;
}

/**
 * The kind of path a variable holds at a use of it, by its last assignment.
 *
 * A path variable is a variable like any other: it can be assigned a
 * documentation path, used, then assigned a script path, used again.
 * Membership in a file-wide set of names cannot tell those two uses apart,
 * so the kind is read from the last assignment before the use, exactly as
 * an owner link is read forwards from its assignment. An assignment whose
 * value carries no path literal (a computed path) makes the kind unknown
 * from there on.
 */
function pathKindAt(
  text: string,
  name: string,
  useAt: number,
  family: LiteralFamily,
): "shell" | "non-shell" | null {
  const assignments = new RegExp(
    `(?:^|[;{\\n)]|\\belse)\\s*(?:export\\s+)?(?:const\\s+|let\\s+|var\\s+)?${escapeRegExp(name)}\\s*(?::[^=\\n]+?)?(?::=|=)(?!=)`,
    "gm",
  );
  let last: RegExpExecArray | null = null;
  let match: RegExpExecArray | null;
  while ((match = assignments.exec(text)) !== null) {
    if (match.index >= useAt) break;
    last = match;
  }
  if (last === null) return null;
  const from = last.index + last[0].length;
  const segment = text.slice(from, statementEnd(text, from, family));
  if (SHELL_PATH.test(segment)) return "shell";
  if (NON_SHELL_PATH.test(segment)) return "non-shell";
  return null;
}

/** The receiver a call is made on, when it is made on one. */
function receiverOf(text: string, start: number): string | null {
  const before = text.slice(Math.max(0, start - 40), start);
  const match = /([A-Za-z_$][\w$]*)\s*\.\s*$/.exec(before);
  return match ? (match[1] as string) : null;
}

/**
 * Whether a call is a shell command, by its name or by what it carries.
 *
 * `execSync` runs a shell by definition, and so do `os.system` and a call
 * that names an interpreter or passes `shell: true`. A bare `exec` counts
 * only destructured (no receiver) or on a `child_process` binding under one
 * of its usual names, because the same spelling is a RegExp method on any
 * other receiver, and in Python a builtin that runs code in the current
 * namespace.
 */
function isShellExecCall(
  call: CallSpan,
  text: string,
  family: LiteralFamily,
): boolean {
  if (SHELL_INTERPRETER.test(call.context) || SHELL_FLAG.test(call.context)) {
    return true;
  }
  if (
    call.name === "execSync" ||
    call.name === "execFileSync" ||
    call.name === "execFile" ||
    call.name === "spawnSync" ||
    call.name === "spawn"
  ) {
    return true;
  }
  if (call.name === "system" || call.name === "popen") {
    const receiver = receiverOf(text, call.start);
    return receiver === null || receiver === "os";
  }
  if (call.name !== "exec" || family !== "js") return false;
  const receiver = receiverOf(text, call.start);
  return (
    receiver === null ||
    receiver === "cp" ||
    receiver === "child_process" ||
    receiver === "childProcess" ||
    receiver === "process"
  );
}

/**
 * The variable a literal is assigned to, in the same statement.
 *
 * The assignment is read at the start of a statement (after a newline, a
 * semicolon, a comma, a brace, a closing paren or an `else`), because a
 * `NAME=` inside a string or a comparison is not a binding, and because a
 * statement can begin mid-line after the previous statement's semicolon or
 * continue a declaration list after a comma. The last such assignment
 * before the literal wins, so in a multi-declarator declaration the owner
 * is the declarator that actually holds the literal. A literal a function
 * returns belongs to that function, so the write that calls it can be found.
 *
 * The result says which kind of owner it is, because the two are linked to
 * a sink differently: a function can be called from anywhere in the file,
 * including above its definition, while a variable's value flows only
 * forwards, until the variable is assigned again.
 */
function ownerOf(
  text: string,
  at: number,
  statementStart: number,
): { name: string; callable: boolean } | null {
  const before = text.slice(statementStart, at);
  if (/\breturn\s*$/.test(before)) {
    const declarations =
      /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>|([A-Za-z_$][\w$]*)\s*:?=\s*(?:async\s*)?function\b/g;
    let owner: string | null = null;
    let match: RegExpExecArray | null;
    while ((match = declarations.exec(text)) !== null) {
      if (match.index >= at) break;
      owner = (match[1] ?? match[2] ?? match[3] ?? owner) as string;
    }
    if (owner !== null) return { name: owner, callable: true };
  }
  const assignments =
    /(?:^|[;,\n{)]|\belse)\s*(?:export\s+)?(?:const\s+|let\s+|var\s+)?([A-Za-z_$][\w$]*)\s*(?::[^=\n]+?)?(?::=|=)(?!=)/gm;
  // The search starts one character before the statement, on its boundary
  // character, so an assignment right after that boundary matches: the
  // boundary itself is the anchor the pattern consumes.
  assignments.lastIndex = Math.max(0, statementStart - 1);
  let owner: string | null = null;
  let match: RegExpExecArray | null;
  while ((match = assignments.exec(text)) !== null) {
    if (match.index >= at) break;
    owner = match[1] as string;
  }
  return owner === null ? null : { name: owner, callable: false };
}

/**
 * The token and literal value a shell assignment's right-hand side carries.
 *
 * A quoted value is its contents, and a trailing comment after the closing
 * quote is not part of it. A bare word is itself, because the shell reads
 * it as a literal even though the generating language would read it as a
 * name. The shell's default form (`${NAME:-3}`) carries the default, but
 * only for the variable being assigned: in `OTHER=${NAME:-3}` the `3` is
 * what NAME falls back to, not what OTHER receives when neither is set, so
 * it seeds no fallback for OTHER. A reference with no default (`$OTHER`,
 * an interpolation of anything but a plain identifier) carries no literal
 * at all. An escaped `\${…}` in a template literal is literal shell text,
 * so the backslash is not part of the expansion.
 */
function parseShellValue(
  rawInput: string,
  family: LiteralFamily,
  assignedName?: string,
): {
  token: string;
  value: string | null;
} {
  const raw = rawInput.trim();
  if (raw === "") return { token: '""', value: "" };
  let inner = "";
  let token = "";
  let quoted = false;
  const first = raw[0] as string;
  if (first === '"' || first === "'") {
    let close = -1;
    for (let index = 1; index < raw.length; index++) {
      if (raw[index] === "\\") {
        index++;
        continue;
      }
      if (raw[index] === first) {
        close = index;
        break;
      }
    }
    if (close > 0) {
      inner = raw.slice(1, close);
      token = raw.slice(0, close + 1);
      quoted = true;
    }
  }
  if (!quoted) {
    let bare = raw;
    const comment = /\s+#/.exec(bare);
    if (comment) bare = bare.slice(0, comment.index).trim();
    if (bare === "") return { token: '""', value: "" };
    inner = bare.split(/\s+/)[0] as string;
    while (inner.endsWith(";")) inner = inner.slice(0, -1);
    token = inner;
  }
  if (inner.startsWith("\\$")) inner = inner.slice(1);
  const expansion = /^\$\{([A-Z][A-Z0-9_]*)(?::?([-:=]))?([^}]*)\}$/.exec(
    inner,
  );
  if (expansion && expansion[2]) {
    if (assignedName !== undefined && expansion[1] !== assignedName) {
      return { token: inner, value: null };
    }
    const fallback = parseShellValue(
      (expansion[3] ?? "").trim(),
      family,
      assignedName,
    );
    return { token: fallback.token, value: fallback.value };
  }
  if (expansion) return { token: expansion[1] as string, value: null };
  if (/^\$\{[\s\S]+\}$/.test(inner)) {
    const expression = inner.slice(2, -1).trim();
    const literal =
      /^"([^"]*)"$/.exec(expression) ?? /^'([^']*)'$/.exec(expression);
    if (literal) return { token: inner, value: literal[1] as string };
    if (/^[A-Za-z_$][\w$]*$/.test(expression)) {
      return { token: expression, value: null };
    }
    if (/^-?[0-9]+(?:\.[0-9]+)?$/.test(expression)) {
      return { token: expression, value: expression };
    }
    return { token: inner, value: null };
  }
  // A Python f-string interpolates with bare braces, where the other
  // families interpolate with `${}`: `NAME={value}` sets no literal.
  if (family === "py" && /^\{[\s\S]+\}$/.test(inner)) {
    const expression = inner.slice(1, -1).trim();
    const literal =
      /^"([^"]*)"$/.exec(expression) ?? /^'([^']*)'$/.exec(expression);
    if (literal) return { token: inner, value: literal[1] as string };
    if (/^[A-Za-z_$][\w$]*$/.test(expression)) {
      return { token: expression, value: null };
    }
    if (/^-?[0-9]+(?:\.[0-9]+)?$/.test(expression)) {
      return { token: expression, value: expression };
    }
    return { token: inner, value: null };
  }
  if (inner.includes("$")) return { token, value: null };
  return { token, value: inner };
}

/** One assignment in a literal's content, before its offset is resolved. */
interface ContentAssignment {
  name: string;
  atInContent: number;
  token: string;
  value: string | null;
}

/**
 * The shell assignments a literal's content holds.
 *
 * An assignment stands at the start of a line of the generated script, with
 * an optional `export`. A name in the middle of a sentence of prose is not
 * an assignment in a script, and a `${NAME:-default}` expansion standing
 * alone on a line (`: "${NAME:=3}"`) is one. A heredoc body inside the
 * generated script is data the script writes, not assignments the script
 * makes, so its lines are skipped exactly as heredoc bodies are skipped in
 * shell files themselves.
 */
function assignmentsInContent(
  content: string,
  family: LiteralFamily,
): ContentAssignment[] {
  const found: ContentAssignment[] = [];
  let offset = 0;
  let heredoc: string | null = null;
  for (const line of content.split("\n")) {
    if (heredoc !== null) {
      if (line.trim() === heredoc) heredoc = null;
      offset += line.length + 1;
      continue;
    }
    const assignment =
      /^(\s*(?:export\s+|declare\s+-\w+\s+|readonly\s+|local\s+)?)([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/.exec(
        line,
      );
    if (assignment) {
      const rhs = (assignment[3] ?? "").trim();
      if (!rhs.startsWith("(")) {
        const parsed = parseShellValue(rhs, family, assignment[2] as string);
        found.push({
          name: assignment[2] as string,
          atInContent: offset + (assignment[1] as string).length,
          token: parsed.token,
          value: parsed.value,
        });
      }
    } else {
      const expansion =
        /^\s*:?\s*["']?\$\{([A-Z][A-Z0-9_]*)\s*(?::?[-:=])([^}]*)\}/.exec(line);
      if (expansion) {
        const parsed = parseShellValue(
          (expansion[2] ?? "").trim(),
          family,
          expansion[1] as string,
        );
        found.push({
          name: expansion[1] as string,
          atInContent: offset + line.indexOf(expansion[1] as string),
          token: parsed.token,
          value: parsed.value,
        });
      }
    }
    const opened = HEREDOC_PATTERN.exec(line);
    if (opened) heredoc = opened[1] as string;
    offset += line.length + 1;
  }
  return found;
}

const WRITE_CALL =
  /\b(writeFileSync|writeFile|appendFileSync|appendFile|outputFileSync|outputFile|writeTextFile|write_text|writeText|WriteFile|write)\s*\(/g;
const EXEC_CALL =
  /\b(execSync|execFileSync|execFile|spawnSync|spawn|system|popen|Command|exec|run|Popen|call)\s*\(/g;

/**
 * The configuration variables a file assigns inside a generated shell script.
 *
 * A template the code writes into a `.sh` file is a script the repository
 * ships in everything but extension, and its assignments are configuration
 * reads the repository makes. Whether a template is a script is decided
 * from the file that holds it, in two ways: the template itself, or the
 * variable or function holding it, flows into a write of a `.sh` path or
 * into a shell command; or the template carries a shebang. A variable
 * flows forwards only, until it is assigned again, so a sink that mentions
 * the variable before this assignment, or after a later one, does not
 * link this template. A template written to a non-shell path is excluded
 * however script-like it reads, unless it also flows to a shell sink, and
 * a template with neither link is not counted, so an assignment quoted in
 * ordinary prose, however many assignments the prose shows, is not a read.
 */
export function generatedScriptAssignments(
  text: string,
  extension: string,
): GeneratedScriptAssignment[] {
  if (isShellScript(extension)) return [];
  let family: LiteralFamily;
  let literals: ScriptLiteral[];
  if (extension === ".py") {
    family = "py";
    literals = pythonScriptLiterals(text);
  } else if (extension === ".go") {
    family = "go";
    literals = goScriptLiterals(text);
  } else if (JS_LITERAL_EXTENSIONS.has(extension)) {
    family = "js";
    literals = jsScriptLiterals(text);
  } else {
    return [];
  }
  if (literals.length === 0) return [];
  // Most files hold no script template at all. Looking for sinks and owners
  // in those would be work spent proving nothing, so the assignments are
  // read first and a file with none of them is left alone.
  const candidates = literals
    .map((literal) => ({
      literal,
      assignments: assignmentsInContent(literal.content, family),
    }))
    .filter((candidate) => candidate.assignments.length > 0);
  if (candidates.length === 0) return [];

  const shellPaths = pathVariables(text, "sh|bash|zsh", family);
  const nonShellPaths = pathVariables(
    text,
    "md|markdown|txt|json|html?|xml|ya?ml|toml|csv|log",
    family,
  );
  // A path variable classifies a call by the path it holds at that call,
  // not by any path it ever held: the names are gathered file-wide, but
  // each use is read through `pathKindAt` at its own position.
  const holdsPathVariable = (
    call: CallSpan,
    names: Set<string>,
    kind: "shell" | "non-shell",
  ): boolean =>
    [...names].some((name) => {
      const use = new RegExp(`\\b${escapeRegExp(name)}\\b`).exec(call.context);
      if (use === null) return false;
      return (
        pathKindAt(text, name, call.contextStart + use.index, family) === kind
      );
    });
  const hasShellPath = (call: CallSpan): boolean =>
    SHELL_PATH.test(call.context) ||
    holdsPathVariable(call, shellPaths, "shell");
  const hasNonShellPath = (call: CallSpan): boolean =>
    NON_SHELL_PATH.test(call.context) ||
    holdsPathVariable(call, nonShellPaths, "non-shell");
  const writes = callSpans(text, WRITE_CALL, family);
  const execs = callSpans(text, EXEC_CALL, family);
  // Each write is classified once, here, rather than once per candidate
  // template: classification reads path variables through `pathKindAt`,
  // which scans the file, and the per-candidate exclusion below used to
  // redo that scan for the same call on every template.
  const writeKinds = new Map(
    writes.map((call) => [
      call,
      { shell: hasShellPath(call), nonShell: hasNonShellPath(call) },
    ]),
  );
  const shellWrites = writes.filter((call) => writeKinds.get(call)?.shell);
  const shellExecs = execs.filter((call) =>
    isShellExecCall(call, text, family),
  );

  const found: GeneratedScriptAssignment[] = [];
  for (const { literal, assignments } of candidates) {
    const statementStart =
      literal.start > 0 ? text.lastIndexOf(";", literal.start - 1) + 1 : 0;
    const ownerInfo = ownerOf(text, literal.start, statementStart);
    const owner = ownerInfo?.name ?? null;
    const ownerWord = owner ? new RegExp(`\\b${escapeRegExp(owner)}\\b`) : null;
    const holdsLiteral = (call: CallSpan): boolean =>
      literal.start >= call.start && literal.start < call.end;
    // A variable reaches a sink only after the assignment that holds this
    // template, and only until the variable is assigned again: a write of
    // the variable's earlier value does not link a later template that
    // merely reuses the name, and a reassignment between this template and
    // the sink means the sink receives the later value, not this one. A
    // function owner is called from anywhere, so its uses link regardless
    // of order.
    const reassigned =
      ownerInfo !== null && !ownerInfo.callable
        ? new RegExp(
            `(?:^|[;,\\n{)]|\\belse)\\s*(?:export\\s+)?(?:const\\s+|let\\s+|var\\s+)?${escapeRegExp(ownerInfo.name)}\\s*(?::[^=\\n]+?)?(?::=|=)(?!=)`,
            "m",
          )
        : null;
    const holdsOwner = (call: CallSpan): boolean => {
      if (ownerWord === null || ownerInfo === null) return false;
      const use = ownerWord.exec(call.text);
      if (use === null) return false;
      if (ownerInfo.callable) return true;
      const useAt = call.start + use.index;
      if (useAt < literal.end) return false;
      return !reassigned?.test(text.slice(literal.end, useAt));
    };
    const linked =
      shellWrites.some((call) => holdsLiteral(call) || holdsOwner(call)) ||
      shellExecs.some((call) => holdsLiteral(call) || holdsOwner(call));
    const strongContent = SHEBANG.test(literal.content);
    const writtenElsewhere = writes.some((call) => {
      const kind = writeKinds.get(call);
      return (
        kind !== undefined &&
        !kind.shell &&
        kind.nonShell &&
        (holdsLiteral(call) || holdsOwner(call))
      );
    });
    if (!linked && writtenElsewhere) continue;
    if (!linked && !strongContent) continue;
    for (const assignment of assignments) {
      const decodedAt = assignment.atInContent;
      const at =
        literal.indexMap !== null
          ? (literal.indexMap[decodedAt] ?? literal.contentStart + decodedAt)
          : literal.contentStart + decodedAt;
      found.push({
        name: assignment.name,
        at,
        token: assignment.token,
        value: assignment.value,
      });
    }
  }
  return found;
}
