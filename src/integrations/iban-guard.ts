import type { AstroIntegration } from "astro";

import { IBAN, IBAN_PENDING } from "../config";
import { validateIban } from "../lib/iban";

/**
 * PP-48 · stops a wrong account number from shipping.
 *
 * The site is built with `output: "server"`, so no page is rendered during
 * the build: a check inside a page would only run when that page is first
 * requested in production. This integration runs at the end of the build
 * instead, so a typo in the account number fails the build rather than
 * putting a wrong number in front of every guest.
 */
export function ibanGuard(): AstroIntegration {
  return {
    name: "vichisa-iban-guard",
    hooks: {
      "astro:build:done": () => {
        const problems = validateIban(IBAN, IBAN_PENDING);
        if (problems.length > 0) {
          throw new Error(
            `El IBAN de src/config.ts no es válido:\n  - ${problems.join("\n  - ")}\n` +
              "Corrígelo o deja IBAN_PENDING en true.",
          );
        }
      },
    },
  };
}
