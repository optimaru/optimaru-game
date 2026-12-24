import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Unit tests are plain TypeScript on Node: generators, validators, scoring, parsers, and the compiled engine
// itself (public/engine/*.wasm loads under Node too). Browser behavior is covered by Playwright (tests/e2e/).
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: ['src/**/*.test.ts', 'engine/**/*.test.ts', 'tests/unit/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
  },
});
