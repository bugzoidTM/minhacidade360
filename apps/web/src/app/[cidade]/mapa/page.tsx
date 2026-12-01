import { Button, Field, StateBlock } from '@mc360/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CityMap } from '../../../components/CityMap';
import { getBoundary, getCategories, getCity } from '../../../lib/api';
import { basemapFor } from '../../../lib/basemap';
import { explorerFor } from '../../../lib/explorer';
import { filtersHref } from '../../../lib/map';
import { TrackView } from '../../../components/Track';

export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ cidade: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const one = (v: string | string[] | undefined): string | undefined =>
  (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const city = await getCity((await params).cidade).catch(() => null);
  if (!city) return { title: 'Cidade não encontrada', robots: { index: false, follow: false } };
  // O mapa é uma ferramenta (JavaScript, sem texto próprio): a página que vai para o índice é a da cidade.
  return {
    title: `Mapa de empresas em ${city.name} (${city.uf})`,
    description: `Veja no mapa as empresas com endereço confirmado em ${city.name}, ${city.uf}.`,
    robots: { index: false, follow: true },
  };
}

export default async function CityMapPage({ params, searchParams }: Props) {
  const slug = (await params).cidade;
  const city = await getCity(slug).catch(() => undefined);
  if (city === null) notFound();
  const sp = await searchParams;
  const q = one(sp.q)?.slice(0, 80);
  const rawCategory = one(sp.categoria);
  const category = rawCategory && SLUG.test(rawCategory) ? rawCategory : undefined;

  if (city === undefined) {
    return (
      <main className="mc-container page">
        <StateBlock
          kind="error"
          title="Não foi possível carregar a cidade"
          action={
            <a className="mc-btn mc-btn--primary" href={`/${slug}/mapa`}>
              Tentar de novo
            </a>
          }
        >
          O serviço não respondeu. Confira sua conexão e tente de novo. Se continuar, avise o
          suporte.
        </StateBlock>
      </main>
    );
  }

  // Sem contorno ou sem categorias o mapa ainda funciona (só perde o desenho do limite / os atalhos).
  const [boundary, categories] = await Promise.all([
    getBoundary(city.slug).catch(() => null),
    getCategories(city.slug).catch(() => null),
  ]);
  const base = `/${city.slug}/mapa`;
  const explorer = explorerFor(city.slug, process.env.MC_EXPLORER_CIDADES);

  return (
    <main className="mc-container page">
      <TrackView event={{ tipo: 'visita', cidade: city.slug, pagina: 'mapa' }} />
      <h1>Mapa de empresas em {city.name}</h1>
      <form method="get" action={base} role="search" className="mc-stack">
        <Field
          name="q"
          type="search"
          label="O que você procura?"
          hint="Nome da empresa ou tipo de serviço. Pode escrever sem acento."
          defaultValue={q}
          maxLength={80}
        />
        {category && <input type="hidden" name="categoria" value={category} />}
        <div className="mc-cluster">
          <Button type="submit" variant="primary">
            Buscar no mapa
          </Button>
          <a className="mc-btn mc-btn--secondary" href={filtersHref(`/${city.slug}`, q, category)}>
            Ver em lista
          </a>
          {explorer && (
            <a className="mc-btn mc-btn--secondary" href={explorer}>
              Ver no Explorer 3D
            </a>
          )}
        </div>
      </form>
      {categories && categories.items.length > 0 && (
        <nav aria-label="Categorias">
          <ul className="mc-cluster" style={{ listStyle: 'none', padding: 0 }}>
            <li>
              <a className="mc-chip" href={filtersHref(base, q)} aria-current={!category}>
                Todas
              </a>
            </li>
            {categories.items.map((c) => (
              <li key={c.slug}>
                <a
                  className="mc-chip"
                  href={filtersHref(base, q, c.slug)}
                  aria-current={category === c.slug}
                >
                  {c.name}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <CityMap
        city={city.slug}
        bbox={city.bbox}
        boundary={boundary}
        basemap={basemapFor(city.slug, process.env.MC_BASEMAP_CIDADES)}
        q={q}
        category={category}
      />
    </main>
  );
}
