/// <reference types="@cloudflare/vitest-plugin/types" />

import type { D1Migration } from "@cloudflare/vitest-plugin";

import type { RepoFiles } from "./global-setup";

// Module augmentation (this file is a module, so these merge with the real
// declarations instead of replacing them).
declare module "vitest" {
  interface ProvidedContext {
    /** Read once by tests/global-setup.ts from ./migrations. */
    d1Migrations: D1Migration[];
    /** The handover guide and the repo layout, read in the Node context. */
    repoFiles: RepoFiles;
  }
}

export {};
