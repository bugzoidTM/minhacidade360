import { Badge, BusinessCard, Button, Field, StateBlock } from '@mc360/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getCategories, getCity, searchBusinesses } from '../../lib/api';
import { SOURCE_TEXT, formatDate } from '../../lib/format';
import { explorerFor } from '../../lib/explorer';
import { filtersHref } from '../../lib/map';
import { indexingAllowed, siteUrl } from '../../lib/site';
import { TrackView } from '../../components/Track';

export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ cidade: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const one = (v: string | string[] | undefined): string | undefined =>
  (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const city = await getCity((await params).cidade).catch(() => null);
  if (!city) return { title: 'Cidade não encontrada', robots: { index: false, follow: false } };
  const sp = await searchParams;
  const filtered = Boolean(one(sp.q) || one(sp.categoria) || one(sp.cursor));
  const indexable = indexingAllowed() && !filtered;
  return {
    title: `Empresas em ${city.name} (${city.uf})`,
    description: `Encontre empresas, serviços e contatos em ${city.name}, ${city.uf}.`,
    alternates: indexingAllowed() ? { canonical: `${siteUrl()}/${city.slug}` } : undefined,
    // páginas de busca/filtro/paginação não entram no índice (só a página da cidade)
    robots: { index: indexable, follow: indexingAllowed() },
  };
}

function link(slug: string, params: Record<string, string | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
  const s = qs.toString();
  return `/${slug}${s ? `?${s}` : ''}`;
}

export default async function CityPage({ params, searchParams }: Props) {
  const slug = (await params).cidade;
  const city = await getCity(slug).catch(() => undefined);
  if (city === null) notFound();
  const sp = await searchParams;
  const q = one(sp.q)?.slice(0, 80);
  const category = one(sp.categoria);
  const cursor = one(sp.cursor);

  if (city === undefined) {
    return (
      <main className="mc-container page">
        <StateBlock
          kind="error"
          title="Não foi possível carregar a cidade"
          action={
            <a className="mc-btn mc-btn--primary" href={`/${slug}`}>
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

  let result: Awaited<ReturnType<typeof searchBusinesses>> = null;
  let categories: Awaited<ReturnType<typeof getCategories>> = null;
  let failed = false;
  try {
    [result, categories] = await Promise.all([
      searchBusinesses(city.slug, { q, category, cursor }),
      getCategories(city.slug),
    ]);
  } catch {
    failed = true;
  }
  // Explorer 3D (F1B-06/F1C-02): só nas cidades em MC_EXPLORER_CIDADES.
  const explorer = explorerFor(city.slug, process.env.MC_EXPLORER_CIDADES);

  return (
    <main className="mc-container page">
      <TrackView event={{ tipo: 'visita', cidade: city.slug, pagina: 'cidade' }} />
      {q && !cursor && result && (
        <TrackView
          event={{
            tipo: 'busca',
            cidade: city.slug,
            resultado: result.items.length > 0 ? 'com' : 'sem',
          }}
        />
      )}
      <h1>Empresas em {city.name}</h1>
      <form method="get" action={`/${city.slug}`} role="search" className="mc-stack">
        <Field
          name="q"
          type="search"
          label="O que você procura?"
          hint="Nome da empresa ou tipo de serviço. Pode escrever sem acento."
          defaultValue={q}
          maxLength={80}
        />
        {category && <input type="hidden" name="categoria" value={category} />}
        <div>
          <Button type="submit" variant="primary">
            Buscar
          </Button>
        </div>
      </form>

      {categories && categories.items.length > 0 && (
        <nav aria-label="Categorias">
          <ul className="mc-cluster" style={{ listStyle: 'none', padding: 0 }}>
            <li>
              <a className="mc-chip" href={link(city.slug, { q })} aria-current={!category}>
                Todas
              </a>
            </li>
            {categories.items.map((c) => (
              <li key={c.slug}>
                <a
                  className="mc-chip"
                  href={link(city.slug, { q, categoria: c.slug })}
                  aria-current={category === c.slug}
                >
                  {c.name} ({c.count})
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <section aria-labelledby="resultados">
        <div className="mc-cluster section-head">
          <h2 id="resultados">{q ? `Resultados para “${q}”` : 'Empresas'}</h2>
          <a
            className="mc-btn mc-btn--secondary"
            href={filtersHref(`/${city.slug}/mapa`, q, category)}
          >
            Ver no mapa
          </a>
          {explorer && (
            <a className="mc-btn mc-btn--secondary" href={explorer}>
              Ver a cidade em 3D
            </a>
          )}
        </div>
        {failed || !result ? (
          <StateBlock
            kind="error"
            title="Não foi possível carregar a lista"
            action={
              <a
                className="mc-btn mc-btn--primary"
                href={link(city.slug, { q, categoria: category })}
              >
                Tentar de novo
              </a>
            }
          >
            A busca não respondeu. Confira sua conexão e tente de novo. Se continuar, avise o
            suporte.
          </StateBlock>
        ) : result.items.length === 0 ? (
          <StateBlock kind="empty" title="Nada encontrado">
            Tente uma palavra mais simples (por exemplo “padaria” em vez de “padaria de pão
            francês”) ou escolha uma categoria.
          </StateBlock>
        ) : (
          <>
            <div className="mc-stack">
              {result.items.map((b) => (
                <BusinessCard
                  key={b.id}
                  name={b.name}
                  href={`/${city.slug}/empresas/${b.slug}`}
                  categoryName={b.category?.name ?? 'Sem categoria'}
                  address={b.neighborhood ? { street: `Bairro ${b.neighborhood}` } : null}
                  badges={
                    b.claim === 'verificado' ? (
                      <Badge tone="success">Perfil verificado</Badge>
                    ) : b.claim === 'reivindicado' ? (
                      <Badge>Perfil reivindicado</Badge>
                    ) : undefined
                  }
                  freshness={`Atualizado em ${formatDate(b.updatedAt)} · ${SOURCE_TEXT[b.source] ?? b.source}`}
                />
              ))}
            </div>
            {result.nextCursor && (
              <p>
                <a
                  className="mc-btn mc-btn--secondary"
                  rel="next"
                  href={link(city.slug, { q, categoria: category, cursor: result.nextCursor })}
                >
                  Ver mais resultados
                </a>
              </p>
            )}
          </>
        )}
      </section>
    </main>
  );
}
