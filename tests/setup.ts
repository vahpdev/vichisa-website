import { beforeEach, inject } from "vitest";
import { applyD1Migrations, env, reset } from "cloudflare:test";

/**
 * Every test starts from an empty D1 database with the real migrations applied.
 * Fixtures are inserted by the tests that need them, never from a file with
 * real guest data.
 */
beforeEach(async () => {
  await reset();
  await applyD1Migrations(env.DB, inject("d1Migrations"));
});
