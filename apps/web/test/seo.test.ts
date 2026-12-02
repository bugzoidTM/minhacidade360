import type { BusinessProfile } from '@mc360/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import robots from '../src/app/robots';
import sitemap from '../src/app/sitemap';
import { contactHref } from '../src/lib/contacts';
import { formatDate } from '../src/lib/format';
import { isIndexableProfile, jsonLdScript, localBusinessJsonLd } from '../src/lib/jsonld';
import { environmentNotice, indexingAllowed } from '../src/lib/site';

const profile = (over: Partial<BusinessProfile> = {}): BusinessProfile => ({
  id: '00000000-0000-4000-8000-000000000001',
  slug: 'padaria-estrela',
  name: 'Padaria Estrela',
  category: { slug: 'alimentacao', name: 'Alimentação' },
  neighborhood: 'Centro',
  location: { lat: -17.54, lng: -39.74, precision: 'exata' },
  claim: 'verificado',
  source: 'comerciante',
  updatedAt: '2026-11-28T12:00:00.000Z',
  description: 'Pães e bolos.',
  categories: [{ slug: 'alimentacao', name: 'Alimentação' }],
  address: {
    street: 'Rua das Flores',
    number: '10',
    complement: null,
    neighborhood: 'Centro',
    postalCode: '45990000',
  },
  contacts: [{ channel: 'telefone', value: '(73) 3000-0001' }],
  hours: [
    { weekday: 1, opens: '07:00', closes: '19:00' },
    { weekday: 2, opens: '07:00', closes: '19:00' },
    { weekday: 6, opens: '07:00', closes: '12:00' },
  ],
  city: { slug: 'teixeira-de-freitas', name: 'Teixeira de Freitas', uf: 'BA' },
  sourceUpdatedAt: null,
  officialCheck: null,
  ...over,
});

afterEach(() => vi.unstubAllEnvs());

describe('dados estruturados: só fatos publicados', () => {
  it('monta LocalBusiness com endereço, telefone, geo e horários agrupados', () => {
    const ld = localBusinessJsonLd(
      profile(),
      'https://exemplo.test/teixeira-de-freitas/empresas/padaria-estrela',
    );
    expect(ld).toMatchObject({
      '@type': 'LocalBusiness',
      name: 'Padaria Estrela',
      telephone: '(73) 3000-0001',
      address: {
        streetAddress: 'Rua das Flores, 10',
        addressLocality: 'Teixeira de Freitas',
        addressRegion: 'BA',
        postalCode: '45990000',
        addressCountry: 'BR',
      },
      geo: { latitude: -17.54, longitude: -39.74 },
    });
    // ponto aproximado (F1C): fica fora do dado estruturado — o buscador o trataria como a porta
    const aproximado = localBusinessJsonLd(
      { ...profile(), location: { ...profile().location!, precision: 'aproximada' } },
      'https://exemplo.test/x',
    );
    expect(aproximado.geo).toBeUndefined();
    expect(aproximado.address).toBeDefined();
    expect(ld.openingHoursSpecification).toEqual([
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['Monday', 'Tuesday'],
        opens: '07:00',
        closes: '19:00',
      },
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['Saturday'],
        opens: '07:00',
        closes: '12:00',
      },
    ]);
  });

  it('NUNCA inclui avaliação, estrelas ou "aberto agora"; sem dado => sem campo', () => {
    const full = JSON.stringify(localBusinessJsonLd(profile(), 'https://x.test/p'));
    expect(full).not.toMatch(/aggregateRating|review|ratingValue|openNow/i);
    const bare = localBusinessJsonLd(
      profile({ address: null, contacts: [], hours: [], location: null, description: null }),
      'https://x.test/p',
    );
    expect(Object.keys(bare).sort()).toEqual(['@context', '@type', 'name', 'url']);
  });

  it('o JSON dentro do <script> não consegue fechar a tag nem injetar HTML', () => {
    const hostile = profile({ name: 'Loja </script><script>alert(1)</script>' });
    const out = jsonLdScript(localBusinessJsonLd(hostile, 'https://x.test/p'));
    expect(out).not.toContain('</script>');
    expect(out).not.toContain('<');
    expect(JSON.parse(out).name).toBe('Loja </script><script>alert(1)</script>');
  });

  it('página fraca (sem endereço nem contato público) não é indexável', () => {
    expect(isIndexableProfile(profile())).toBe(true);
    expect(isIndexableProfile(profile({ address: null }))).toBe(true); // ainda tem telefone
    expect(isIndexableProfile(profile({ contacts: [] }))).toBe(true); // ainda tem endereço
    expect(isIndexableProfile(profile({ address: null, contacts: [] }))).toBe(false);
  });
});

describe('indexação: trava por ambiente', () => {
  it('só produção + autorização + URL pública liberam', () => {
    const set = (env: Record<string, string>) => {
      for (const [k, v] of Object.entries({
        MC_ENV: '',
        MC_ALLOW_INDEXING: '',
        MC_SITE_URL: '',
        ...env,
      }))
        vi.stubEnv(k, v);
      return indexingAllowed();
    };
    expect(set({})).toBe(false);
    expect(
      set({ MC_ENV: 'staging', MC_ALLOW_INDEXING: 'true', MC_SITE_URL: 'https://a.test' }),
    ).toBe(false);
    expect(set({ MC_ENV: 'production', MC_SITE_URL: 'https://a.test' })).toBe(false);
    expect(set({ MC_ENV: 'production', MC_ALLOW_INDEXING: 'true' })).toBe(false);
    expect(
      set({ MC_ENV: 'production', MC_ALLOW_INDEXING: 'true', MC_SITE_URL: 'https://a.test/' }),
    ).toBe(true);
  });

  it('robots.txt bloqueia tudo fora de produção autorizada; autorizada, aponta o sitemap e protege protótipo/API', () => {
    vi.stubEnv('MC_ENV', 'staging');
    expect(robots()).toEqual({ rules: [{ userAgent: '*', disallow: '/' }] });
    vi.stubEnv('MC_ENV', 'production');
    vi.stubEnv('MC_ALLOW_INDEXING', 'true');
    vi.stubEnv('MC_SITE_URL', 'https://minhacidade.test/');
    const r = robots();
    expect(r.sitemap).toBe('https://minhacidade.test/sitemap.xml');
    expect(JSON.stringify(r.rules)).toContain('/prototipo');
  });

  it('sitemap é vazio (e nem consulta a API) quando a indexação não está autorizada', async () => {
    vi.stubEnv('MC_ENV', 'staging');
    const spy = vi.spyOn(globalThis, 'fetch');
    expect(await sitemap()).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('links de contato', () => {
  it('telefone e WhatsApp viram links com DDI 55; lixo vira texto simples', () => {
    expect(contactHref('telefone', '(73) 3000-0001')).toBe('tel:+557330000001');
    expect(contactHref('whatsapp', '73 99999-0000')).toBe('https://wa.me/5573999990000');
    expect(contactHref('whatsapp', '+55 73 99999-0000')).toBe('https://wa.me/5573999990000');
    expect(contactHref('telefone', 'sem número')).toBeNull();
  });

  it('só http/https para sites e redes; e-mail validado; nada de javascript:', () => {
    expect(contactHref('site', 'loja.exemplo.com.br')).toBe('https://loja.exemplo.com.br/');
    expect(contactHref('instagram', 'https://instagram.com/loja')).toBe(
      'https://instagram.com/loja',
    );
    expect(contactHref('site', 'javascript:alert(1)')).toBeNull();
    expect(contactHref('site', 'data:text/html,<b>x</b>')).toBeNull();
    expect(contactHref('email', 'contato@loja.com')).toBe('mailto:contato@loja.com');
    expect(contactHref('email', 'a@b.c"><script>')).toBeNull();
  });
});

describe('datas', () => {
  it('mostra a data no fuso de Teixeira de Freitas (UTC−3)', () => {
    expect(formatDate('2026-11-28T01:30:00.000Z')).toBe('27/11/2026');
    expect(formatDate('2026-11-28T12:00:00.000Z')).toBe('28/11/2026');
    expect(formatDate('lixo')).toBe('lixo');
  });
});

describe('aviso de ambiente de teste', () => {
  it('aparece em tudo que não é produção (staging público, teste, local) e some só em produção', () => {
    const saved = process.env.MC_ENV;
    try {
      for (const env of ['staging', 'test', 'local', '']) {
        process.env.MC_ENV = env;
        expect(environmentNotice(), env).toMatch(/fictícias/);
      }
      delete process.env.MC_ENV;
      expect(environmentNotice()).toMatch(/fictícias/);
      process.env.MC_ENV = 'production';
      expect(environmentNotice()).toBeNull();
    } finally {
      if (saved === undefined) delete process.env.MC_ENV;
      else process.env.MC_ENV = saved;
    }
  });
});
