/**
 * Dados estruturados (schema.org). Regra do PRD: SOMENTE fatos publicados e confirmados — nunca
 * estrelas, avaliações, "aberto agora" ou qualquer campo que não esteja no perfil público.
 */
import type { BusinessProfile } from '@mc360/contracts';

const DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/** Página "forte": tem endereço OU contato público. As demais ficam fora do índice e do sitemap. */
export function isIndexableProfile(p: Pick<BusinessProfile, 'address' | 'contacts'>): boolean {
  return p.address !== null || p.contacts.length > 0;
}

export function localBusinessJsonLd(p: BusinessProfile, url: string): Record<string, unknown> {
  const ld: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: p.name,
    url,
  };
  if (p.description) ld.description = p.description;
  if (p.address) {
    const street = [p.address.street, p.address.number].filter(Boolean).join(', ');
    ld.address = {
      '@type': 'PostalAddress',
      ...(street ? { streetAddress: street } : {}),
      ...(p.address.neighborhood ? { addressNeighborhood: p.address.neighborhood } : {}),
      addressLocality: p.city.name,
      addressRegion: p.city.uf,
      ...(p.address.postalCode ? { postalCode: p.address.postalCode } : {}),
      addressCountry: 'BR',
    };
  }
  const phone = p.contacts.find((c) => c.channel === 'telefone');
  if (phone) ld.telephone = phone.value;
  // Coordenada só quando é a porta (exata): ponto aproximado no dado estruturado vira "verdade" para o buscador.
  if (p.location && p.location.precision === 'exata') {
    ld.geo = { '@type': 'GeoCoordinates', latitude: p.location.lat, longitude: p.location.lng };
  }
  if (p.hours.length > 0) {
    const byRange = new Map<string, string[]>();
    for (const h of p.hours) {
      const key = `${h.opens}|${h.closes}`;
      byRange.set(key, [...(byRange.get(key) ?? []), DAYS[h.weekday] ?? 'Monday']);
    }
    ld.openingHoursSpecification = [...byRange.entries()].map(([key, days]) => {
      const [opens, closes] = key.split('|');
      return { '@type': 'OpeningHoursSpecification', dayOfWeek: days, opens, closes };
    });
  }
  return ld;
}

/** Serializa para dentro de <script type="application/ld+json"> sem permitir fechar a tag. */
export function jsonLdScript(data: unknown): string {
  // Separadores de linha/parágrafo Unicode montados por código (nunca literais no arquivo).
  const lineSep = String.fromCharCode(0x2028);
  const paraSep = String.fromCharCode(0x2029);
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .split(lineSep)
    .join('\\u2028')
    .split(paraSep)
    .join('\\u2029');
}
