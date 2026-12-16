import { defineConfig } from "vitest/config";
import path from "node:path";

const root = path.dirname(new URL(import.meta.url).pathname);

export default defineConfig({
  resolve: {
    alias: {
      "@aee/core": path.join(root, "packages/core/src/index.ts"),
      "@aee/discover": path.join(root, "packages/discover/src/index.ts"),
      "@aee/static": path.join(root, "packages/static/src/index.ts"),
      "@aee/report": path.join(root, "packages/report/src/index.ts"),
      "@aee/probe": path.join(root, "packages/probe/src/index.ts"),
      "@aee/evals": path.join(root, "evals/src/index.ts"),
      "@aee/driver-opencode": path.join(
        root,
        "packages/driver-opencode/src/index.ts",
      ),
    },
  },
  test: {
    include: ["packages/**/*.test.ts", "evals/**/*.test.ts"],
    environment: "node",
  },
});
