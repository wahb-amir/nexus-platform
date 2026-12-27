import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("../backend/src", import.meta.url)),
    },
  },
  test: {
    reporters: [
      fileURLToPath(new URL("./env-mismatch-reporter.ts", import.meta.url)),
    ],
    environment: "node",
    setupFiles: ["./setup.ts"],
  },
});
