/**
 * Gera os PNG dos ícones da PWA a partir dos SVG em apps/web/public/icons (usa o Chromium do Playwright; nada de
 * biblioteca de imagem nova). Rodar de novo só quando o desenho mudar:
 *   pnpm --filter @mc360/e2e exec node scripts/gerar-icones.mjs
 */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const dir = new URL('../../web/public/icons/', import.meta.url);
const jobs = [
  ['icone.svg', 'icone-192.png', 192],
  ['icone.svg', 'icone-512.png', 512],
  ['icone-maskable.svg', 'icone-maskable-512.png', 512],
  ['icone-maskable.svg', 'apple-touch-icon.png', 180],
];
const browser = await chromium.launch();
try {
  for (const [src, out, size] of jobs) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    const svg = readFileSync(new URL(src, dir), 'utf8');
    await page.setContent(
      `<html><body style="margin:0"><img alt="" width="${size}" height="${size}" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"></body></html>`,
    );
    await page.screenshot({
      path: new URL(out, dir).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
      omitBackground: true,
    });
    await page.close();
    console.log(`ok ${out} (${size}x${size})`);
  }
} finally {
  await browser.close();
}
