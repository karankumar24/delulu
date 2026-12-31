import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Belt and braces: a test that forgets to say where saves go must never reach the real ones.
    env: { DELULU_HOME: join(tmpdir(), 'delulu-test-store') },
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
  },
});
