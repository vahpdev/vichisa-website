import * as cloudflare from "cloudflare:workers";

/**
 * Typed access to the Worker bindings declared in `src/env.d.ts`.
 *
 * Astro 6 removed `Astro.locals.runtime.env`; the supported API is the
 * `cloudflare:workers` module. `@cloudflare/workers-types` does not declare its
 * `env`/`waitUntil` exports yet, so they are described here once instead of
 * scattering casts through the routes.
 */
const runtime = cloudflare as unknown as {
  env: Env;
  waitUntil(promise: Promise<unknown>): void;
};

export function getEnv(): Env {
  return runtime.env;
}

/** Runs a promise after the response is sent (email delivery, cleanup). */
export function waitUntil(promise: Promise<unknown>): void {
  runtime.waitUntil(promise);
}

/** Auth must fail closed: no secret means no codes and no sessions. */
export function requireSessionSecret(env: Env): string {
  const secret = env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET is missing or shorter than 32 characters");
  }
  return secret;
}
