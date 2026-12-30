import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const backendSrc = fileURLToPath(new URL("../backend/src", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": backendSrc,
    },
  },
  test: {
    reporters: [
      fileURLToPath(new URL("./env-mismatch-reporter.ts", import.meta.url)),
    ],
    projects: [
      {
        resolve: {
          alias: {
            "@": backendSrc,
          },
        },
        test: {
          name: "unit",

          include: [
            "unit/**/*.test.ts",
          ],

          setupFiles: [
            "./setup/setup.ts",
          ],
        },
      },

      {
        resolve: {
          alias: {
            "@": backendSrc,
          },
        },
        test: {
          name: "integration",
          globalSetup: ["./setup/integration.global.ts"],

          include: [
            "integration/**/*.test.ts",
          ],

          setupFiles: [
            "./setup/setup.ts",
            "./setup/integration.setup.ts",
          ],

          testTimeout: 30000,
          hookTimeout: 60000,
        },
      },

      {
        resolve: {
          alias: {
            "@": backendSrc,
          },
        },
        test: {
          name: "e2e",

          include: [
            "e2e/**/*.test.ts",
          ],

          setupFiles: [
            "./setup/setup.ts",
          ],
        },
      },
    ],
    environment: "node",
    minWorkers: 1,
    maxWorkers: 2,
    maxConcurrency: 2,
    coverage: {
      allowExternal: true,
      include: ["**/backend/src/**/*.ts"],
      reporter: ["text", "html", "json-summary"],
    },
  },
});
