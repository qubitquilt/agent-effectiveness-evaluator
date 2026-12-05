import { describe, expect, it } from "vitest";
import { isShellScript, stripShellHeredocs } from "./shell.js";

describe("stripShellHeredocs", () => {
  it("blanks the body of a heredoc", () => {
    const text = [
      "cat > file.ts <<'TS'",
      "export const x = process.env.SOME_FLAG;",
      "TS",
      "echo done",
    ].join("\n");
    const stripped = stripShellHeredocs(text);
    expect(stripped).not.toContain("SOME_FLAG");
    expect(stripped).toContain("echo done");
  });

  it("keeps every line, so a finding still points at the right line", () => {
    const text = ["one", "cat <<EOF", "two", "EOF", "three"].join("\n");
    const stripped = stripShellHeredocs(text);
    expect(stripped.split("\n")).toHaveLength(text.split("\n").length);
    expect(stripped.split("\n")[2]).toBe("");
    expect(stripped.split("\n")[4]).toBe("three");
  });

  it("handles a delimiter with a dash", () => {
    const text = ["cat <<-EOF", "body", "\tEOF", "after"].join("\n");
    const stripped = stripShellHeredocs(text);
    expect(stripped).not.toContain("body");
    expect(stripped).toContain("after");
  });

  it("leaves a shell script with no heredoc alone", () => {
    const text = "echo $HOME\nls -la\n";
    expect(stripShellHeredocs(text)).toBe(text);
  });

  it("does not read a here-string as a heredoc", () => {
    const text = ['cat <<< "hello"', "echo done"].join("\n");
    expect(stripShellHeredocs(text)).toBe(text);
  });
});

describe("isShellScript", () => {
  it("names the shell extensions", () => {
    expect(isShellScript(".sh")).toBe(true);
    expect(isShellScript(".bash")).toBe(true);
    expect(isShellScript(".zsh")).toBe(true);
    expect(isShellScript(".ts")).toBe(false);
    expect(isShellScript(".go")).toBe(false);
  });
});
