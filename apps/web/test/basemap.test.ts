import { describe, expect, it } from 'vitest';
import { BASEMAP_ATTRIBUTION, basemapFor, basemapStyle } from '../src/lib/basemap';

describe('mapa-base com ruas (F1-03b)', () => {
  it('só para as cidades com recorte publicado; slug estranho nunca vira caminho', () => {
    expect(basemapFor('teixeira-de-freitas', 'teixeira-de-freitas, outra')).toEqual({
      tiles: '/tiles/teixeira-de-freitas.pmtiles',
      assets: '/tiles',
    });
    expect(basemapFor('cidade-sintetica', 'teixeira-de-freitas')).toBeNull();
    expect(basemapFor('teixeira-de-freitas', undefined)).toBeNull();
    expect(basemapFor('teixeira-de-freitas', '')).toBeNull();
    expect(basemapFor('../etc', '../etc')).toBeNull();
  });

  it('estilo: tudo da nossa origem, rótulos em português, atribuição OSM + oferta do recorte, sem pontos do OSM', () => {
    const s = basemapStyle(
      { tiles: '/tiles/teixeira-de-freitas.pmtiles', assets: '/tiles' },
      'https://minhacidade360.nutef.com/',
    );
    expect(s.glyphs).toBe('https://minhacidade360.nutef.com/tiles/fonts/{fontstack}/{range}.pbf');
    expect(s.sprite).toBe('https://minhacidade360.nutef.com/tiles/sprites/v4/light');
    const src = s.sources.protomaps as { type: string; url: string; attribution: string };
    expect(src).toMatchObject({
      type: 'vector',
      url: 'pmtiles://https://minhacidade360.nutef.com/tiles/teixeira-de-freitas.pmtiles',
    });
    expect(src.attribution).toBe(BASEMAP_ATTRIBUTION);
    expect(BASEMAP_ATTRIBUTION).toContain('openstreetmap.org/copyright');
    expect(BASEMAP_ATTRIBUTION).toContain('/tiles/LEIAME.txt');
    const ids = s.layers.map((l) => l.id);
    expect(ids).not.toContain('pois');
    expect(ids).toEqual(expect.arrayContaining(['roads_minor', 'roads_labels_minor', 'water']));
    // Nenhuma URL de terceiro no estilo (o visitante só fala com a nossa origem).
    const urls = JSON.stringify(s).match(/https?:\/\/[^"'\s]+/g) ?? [];
    expect(
      urls.every(
        (u) =>
          u.startsWith('https://minhacidade360.nutef.com/') ||
          u.startsWith('https://www.openstreetmap.org/'),
      ),
    ).toBe(true);
    // Rótulos em português quando o nome existe.
    expect(JSON.stringify(s.layers)).toContain('name:pt');
  });
});
