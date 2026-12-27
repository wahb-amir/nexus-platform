import { BACKEND_ENV_FIELDS } from "@/config/env.schema.js";
import { DefaultReporter } from "vitest/reporters";
import { testEnv } from "./test-env.js";

export default class EnvMismatchReporter extends DefaultReporter {
  override onFinished(
    ...args: Parameters<DefaultReporter["onFinished"]>
  ): void {
    super.onFinished(...args);
    this.warnOnMismatch();
  }

  private warnOnMismatch(): void {
    const backendEnvFields = new Set<string>(BACKEND_ENV_FIELDS);
    const missingFields = BACKEND_ENV_FIELDS.filter(
      (field) => !Object.hasOwn(testEnv, field),
    );
    const unexpectedFields = Object.keys(testEnv).filter(
      (field) => !backendEnvFields.has(field),
    );

    if (missingFields.length === 0 && unexpectedFields.length === 0) {
      return;
    }

    const color = process.env.NO_COLOR === undefined ? "\u001B[1;33m" : "";
    const reset = color ? "\u001B[0m" : "";
    process.stdout.write(
      [
        "",
        `${color}⚠ TEST/BACKEND ENVIRONMENT MISMATCH${reset}`,
        missingFields.length > 0 && `  Missing: ${missingFields.join(", ")}`,
        unexpectedFields.length > 0 &&
          `  Unexpected: ${unexpectedFields.join(", ")}`,
        "  Update tests/test-env.ts to match the backend environment fields.",
        "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
}
