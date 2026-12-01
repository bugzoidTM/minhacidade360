import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Um projeto por pacote. Testes de banco rodam por padrão em PostgreSQL+PostGIS embutido (PGlite);
 * com TEST_DATABASE_URL a mesma suíte roda também contra um PostgreSQL real (usado no CI).
 */
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'domain',
          root: './packages/domain',
          include: ['test/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'db',
          root: './packages/db',
          include: ['test/**/*.test.ts'],
          environment: 'node',
          testTimeout: 60_000,
          hookTimeout: 180_000,
          // Cada arquivo sobe um PostgreSQL em WASM (ou um banco temporário): um por vez.
          fileParallelism: false,
        },
      },
      {
        test: {
          name: 'etl',
          root: './packages/etl',
          include: ['test/**/*.test.ts'],
          environment: 'node',
          testTimeout: 60_000,
        },
      },
      {
        test: {
          name: 'contracts',
          root: './packages/contracts',
          include: ['test/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'api',
          root: './apps/api',
          include: ['test/**/*.test.ts'],
          environment: 'node',
          testTimeout: 60_000,
          hookTimeout: 180_000,
        },
      },
      {
        test: {
          name: 'web',
          root: './apps/web',
          include: ['test/**/*.test.{ts,tsx}'],
          environment: 'node',
          setupFiles: ['./test/setup.ts'],
        },
      },
      {
        test: {
          name: 'ui',
          root: './packages/ui',
          include: ['test/**/*.test.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: ['./test/setup.ts'],
        },
      },
      {
        // Explorer (F1B): só as partes puras (link, rota, aparelho, roteiro de câmera, fork seletivo). A cena 3D é
        // testada no navegador (apps/e2e/tests/10-explorer.spec.ts).
        resolve: {
          alias: {
            '@gev': fileURLToPath(
              new URL('./apps/explorer/vendor/gods-eye-view/src', import.meta.url),
            ),
          },
        },
        test: {
          name: 'explorer',
          root: './apps/explorer',
          include: ['test/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'tooling',
          root: './tests/tooling',
          include: ['**/*.test.ts'],
          environment: 'node',
        },
      },
    ],
  },
});
