import { defineConfig } from "vitest/config";

// Most tests start an in-process database, some start two. Shared CI machines need longer than the default 5 seconds.
export default defineConfig({ test: { include: ["test/**/*.test.ts"], testTimeout: 30_000 } });
