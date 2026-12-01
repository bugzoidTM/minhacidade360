/**
 * E2E dos fluxos críticos (F1-T2): o navegador de verdade contra a API LOCAL (banco PostgreSQL+PostGIS em memória,
 * dados fictícios, `apps/api/dev/dev-local.ts`) e o site em MODO PRODUÇÃO (`next start` do build), com a CSP de
 * produção. Nada de rede externa, nada de dado real. Portas próprias (4362/3362) para não brigar com o dev.
 *
 *   pnpm build                      (o site precisa estar construído)
 *   pnpm --filter @mc360/e2e run e2e
 *
 * Um teste por vez (workers: 1): os testes mudam o estado da mesma base em memória, que nasce limpa a cada execução.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const API_PORT = Number(process.env.E2E_API_PORT ?? 4362);
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 3362);
const EXPLORER_PORT = Number(process.env.E2E_EXPLORER_PORT ?? 4364);

if (!existsSync(new URL('../web/.next/BUILD_ID', import.meta.url))) {
  throw new Error(
    'O site não está construído: rode `pnpm build` (ou `pnpm --filter @mc360/web run build`) antes do E2E.',
  );
}
if (!existsSync(new URL('../explorer/dist/index.html', import.meta.url))) {
  throw new Error(
    'O Explorer não está construído: rode `pnpm build` (ou `pnpm --filter @mc360/explorer run build`) antes do E2E.',
  );
}

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]]
    : [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    locale: 'pt-BR',
    timezoneId: 'America/Bahia',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // WebGL do Explorer (F1B) por software (SwiftShader): o mesmo desenho na máquina com ou sem placa de vídeo (CI).
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // No celular (tela estreita, toque): o visitante, a varredura de acessibilidade e o Explorer.
    {
      name: 'celular',
      use: { ...devices['Pixel 7'] },
      testMatch: /(01-visitante|08-acessibilidade|10-explorer)/,
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @mc360/api run dev:local',
      cwd: root,
      url: `http://127.0.0.1:${API_PORT}/healthz`,
      env: { DEV_API_PORT: String(API_PORT) },
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: `pnpm --filter @mc360/web exec next start -H 127.0.0.1 -p ${WEB_PORT}`,
      cwd: root,
      url: `http://127.0.0.1:${WEB_PORT}/healthz`,
      env: {
        MC_ENV: 'local',
        MC_API_URL: `http://127.0.0.1:${API_PORT}`,
        // Páginas públicas sem cache de dados: a mudança feita no teste aparece na hora.
        MC_PUBLIC_REVALIDATE: '0',
        // Link guia → Explorer 3D (F1B-06) só na cidade fictícia do Explorer.
        MC_EXPLORER_CIDADES: 'explorer-demo',
      },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      // Explorer construído (dist/), servido pelo preview do Vite com a MESMA CSP do nginx de produção.
      command: `pnpm --filter @mc360/explorer exec vite preview --host 127.0.0.1 --port ${EXPLORER_PORT} --strictPort`,
      cwd: root,
      url: `http://127.0.0.1:${EXPLORER_PORT}/explorar/`,
      env: { MC_API_URL: `http://127.0.0.1:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
