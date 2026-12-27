import { vi } from "vitest";
import { testEnv } from "../test-env.js";

vi.mock("@/config/env.js", () => ({
  env: testEnv,
}));
