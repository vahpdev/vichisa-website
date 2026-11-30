import { readD1Migrations } from "@cloudflare/vitest-plugin";

interface SetupContext {
  provide(key: string, value: unknown): void;
}

/** Reads the real migrations once, in the Node context, for tests/setup.ts. */
export default async function setup({ provide }: SetupContext): Promise<void> {
  provide("d1Migrations", await readD1Migrations("./migrations"));
}
