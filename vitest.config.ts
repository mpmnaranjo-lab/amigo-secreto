import { defineConfig } from 'vitest/config';

// Pruebas unitarias: algoritmo de sorteo y validadores (sin base de datos).
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.spec.ts'],
    environment: 'node',
    testTimeout: 20_000,
  },
});
