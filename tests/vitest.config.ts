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
    ],
    environment: "node",
    maxWorkers: 1,
  },
});
