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
