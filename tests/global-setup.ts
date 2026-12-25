import { readD1Migrations } from "@cloudflare/vitest-plugin";

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

interface SetupContext {
  provide(key: string, value: unknown): void;
}

/**
 * The handover guide and the repo layout are read here, in the Node context:
 * the test files themselves run inside workerd, which has no filesystem.
 */
export interface RepoFiles {
  guide: string;
  packageJson: string;
  pageFiles: string[];
}

/** Reads the real migrations once, in the Node context, for tests/setup.ts. */
export default async function setup({ provide }: SetupContext): Promise<void> {
  provide("d1Migrations", await readD1Migrations("./migrations"));

  const guide = readFileSync(join("./docs", "guia-novios.md"), "utf8");
  const packageJson = readFileSync(join("./package.json"), "utf8");
  const pageFiles = readdirSync(join("./src", "pages"), { recursive: true })
    .map((entry) => String(entry))
    .filter((entry) => entry.endsWith(".astro") || entry.endsWith(".ts"))
    .map((entry) => entry.replace(/\\/g, "/").replace(/\.(astro|ts)$/, ""));

  provide("repoFiles", { guide, packageJson, pageFiles } satisfies RepoFiles);
}
