import { env } from "cloudflare:test";
import type { Env } from "../../relay/src/types";

type TestEnv = Env & { TEST_MIGRATION: string };

export function testEnv(overrides: Partial<Env> = {}): TestEnv {
  const bindings = env as unknown as TestEnv;
  return { ...bindings, DB: bindings.DB, BOT_TOKEN: bindings.BOT_TOKEN,
    TEST_MIGRATION: bindings.TEST_MIGRATION, ...overrides };
}
