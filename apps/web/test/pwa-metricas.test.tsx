// @vitest-environment jsdom
/**
 * PWA (F1-07b) e métricas sem dado pessoal (F1-07c) no navegador: o que é enviado (e quando NÃO é), o clique em contato
 * virando "contato iniciado", o manifesto e a aba "Números" da moderação.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import manifest from '../src/app/manifest';
import { CityNumbers } from '../src/components/Numbers';
import { ContactTracker, TrackView } from '../src/components/Track';
import { track, trackingAllowed } from '../src/lib/analytics';
import { json, mockApi } from './mock-api';

afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, 'globalPrivacyControl', {
    value: undefined,
    configurable: true,
  });
});

describe('envio das métricas', () => {
  it('manda só o evento (slugs públicos), sem cookie novo, e sobrevive à saída da página', () => {
    const calls = mockApi({ 'POST /v1/eventos': () => json(204) });
    track({ tipo: 'perfil', cidade: 'cidade-demo', empresa: 'padaria-estrela' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toEqual({
      tipo: 'perfil',
      cidade: 'cidade-demo',
      empresa: 'padaria-estrela',
    });
    const init = vi.mocked(fetch).mock.calls[0]![1]!;
    expect(init).toMatchObject({ method: 'POST', keepalive: true, credentials: 'same-origin' });
    expect(document.cookie).toBe('');
  });

  it('"não me acompanhe" (GPC ou DNT) não manda nada', () => {
    expect(trackingAllowed({ globalPrivacyControl: true })).toBe(false);
    expect(trackingAllowed({ doNotTrack: '1' })).toBe(false);
    expect(trackingAllowed({})).toBe(true);
    const calls = mockApi({ 'POST /v1/eventos': () => json(204) });
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true });
    track({ tipo: 'visita', cidade: 'cidade-demo', pagina: 'cidade' });
    expect(calls).toHaveLength(0);
  });

  it('falha de rede nunca quebra a página', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('sem rede'))),
    );
    expect(() => track({ tipo: 'busca', cidade: 'cidade-demo', resultado: 'sem' })).not.toThrow();
  });

  it('a visita é mandada uma vez; o clique num canal de contato vira "contato iniciado"', () => {
    const calls = mockApi({ 'POST /v1/eventos': () => json(204) });
    const { rerender } = render(
      <>
        <TrackView event={{ tipo: 'perfil', cidade: 'cidade-demo', empresa: 'oficina-do-ze' }} />
        <ContactTracker city="cidade-demo" business="oficina-do-ze" />
        <a href="https://wa.me/5573999990000" data-mc-contato="whatsapp">
          WhatsApp
        </a>
        <a href="/outra">Outro link</a>
      </>,
    );
    rerender(
      <>
        <TrackView event={{ tipo: 'perfil', cidade: 'cidade-demo', empresa: 'oficina-do-ze' }} />
        <ContactTracker city="cidade-demo" business="oficina-do-ze" />
        <a href="https://wa.me/5573999990000" data-mc-contato="whatsapp">
          WhatsApp
        </a>
        <a href="/outra">Outro link</a>
      </>,
    );
    const stop = (e: Event) => e.preventDefault(); // jsdom não navega
    document.addEventListener('click', stop);
    fireEvent.click(screen.getByText('WhatsApp'));
    fireEvent.click(screen.getByText('Outro link'));
    document.removeEventListener('click', stop);
    expect(calls.map((c) => c.body)).toEqual([
      { tipo: 'perfil', cidade: 'cidade-demo', empresa: 'oficina-do-ze' },
      { tipo: 'contato', cidade: 'cidade-demo', empresa: 'oficina-do-ze', canal: 'whatsapp' },
    ]);
  });
});

describe('PWA', () => {
  it('manifesto instalável: nome, cor, abre como aplicativo e ícones que existem (inclusive o "maskable")', () => {
    const m = manifest();
    expect(m).toMatchObject({
      name: 'MinhaCidade360',
      start_url: '/',
      display: 'standalone',
      lang: 'pt-BR',
    });
    const sizes = (m.icons ?? []).map((i) => `${i.sizes}:${i.purpose}`);
    expect(sizes).toEqual(['192x192:any', '512x512:any', '512x512:maskable']);
    for (const i of m.icons ?? [])
      expect(existsSync(join(__dirname, '..', 'public', i.src)), i.src).toBe(true);
  });

  it('o service worker só guarda a interface: nunca /api nem página de empresa', () => {
    const sw = readFileSync(join(__dirname, '..', 'public', 'sw.js'), 'utf8');
    expect(sw).toContain("const OFFLINE = '/offline'");
    expect(sw).toMatch(/req\.mode === 'navigate'[\s\S]*fetch\(req\)/); // navegação sempre pela rede
    expect(sw).toContain("url.pathname.startsWith('/_next/static/')");
    expect(sw).not.toMatch(/cache\.put\([^)]*api/);
  });
});

describe('aba Números da moderação', () => {
  it('mostra o resumo do período, canais e empresas mais procuradas; troca de período', async () => {
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/numeros': (_b, url) =>
        json(200, {
          from: '2026-11-23',
          to: '2026-11-29',
          days: Array.from({ length: Number(url.searchParams.get('dias')) }, (_, i) => ({
            day: `2026-11-${String(i + 1).padStart(2, '0')}`,
            visits: 2,
            profiles: 3,
            contacts: 1,
            searchesWithResults: 1,
            searchesWithoutResults: 1,
            explorerOpens: 2,
            explorerLayers: 1,
            explorerFlights: 1,
            explorerProfiles: 1,
          })),
          contactsByChannel: { whatsapp: 4, telefone: 3 },
          businesses: [
            { slug: 'padaria-estrela', name: 'Padaria Estrela', profiles: 9, contacts: 4 },
          ],
        }),
    });
    const { container } = render(<CityNumbers city="cidade-demo" />);
    expect(await screen.findByText('30 no período · 7 nos últimos 7 dias')).toBeTruthy();
    expect(screen.getByText('60 · 30 sem resultado (50%)')).toBeTruthy();
    expect(screen.getByText('WhatsApp: 4')).toBeTruthy();
    // Guia × Explorer 3D (0025)
    const comparativo = within(
      screen.getByRole('region', { name: 'Uso do guia e do Explorer 3D' }),
    );
    expect(comparativo.getByRole('row', { name: /Aberturas do Explorer 60/ })).toBeTruthy();
    expect(comparativo.getByRole('row', { name: /Do Explorer para o perfil 30/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Padaria Estrela' }).getAttribute('href')).toBe(
      '/cidade-demo/empresas/padaria-estrela',
    );
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(screen.getByRole('button', { name: '7 dias' }));
    await waitFor(() => expect(calls.at(-1)!.url.searchParams.get('dias')).toBe('7'));
    expect(await screen.findByText('7 no período · 7 nos últimos 7 dias')).toBeTruthy();
  });
});
