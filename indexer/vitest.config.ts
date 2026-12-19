import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
<<<<<<< HEAD
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      thresholds: {
        statements: 70,
        branches: 70,
        functions: 70,
        lines: 70,
      },
    },
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  },
});
