import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src"), "server-only": path.resolve(import.meta.dirname, "src/test/empty.ts") } },
  test: { include: ["src/**/*.test.ts", "e2e/ui-audit/static/**/*.test.ts"], environment: "node" },
});
