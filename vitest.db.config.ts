import { defineConfig } from 'vitest/config';

// Pruebas de base de datos: migraciones reales sobre PGlite (PostgreSQL en WASM) con RLS.
export default defineConfig({
  test: {
    include: ['tests/db/**/*.db.spec.ts'],
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 180_000,
    pool: 'forks',
    fileParallelism: false,
  },
});
