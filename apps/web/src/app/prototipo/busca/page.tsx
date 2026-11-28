import { PILOT_CATEGORIES } from '@mc360/domain';
import { Button, Field, LinkButton, LoadingList, StateBlock } from '@mc360/ui';
import { CITY, DEMO_BUSINESSES } from '../../../prototype/data';
import { plural } from '../../../prototype/format';
import { neighborhoodsOf, parseScreenState, searchDemo } from '../../../prototype/search';
import { ResultsPane } from './ResultsPane';

export const metadata = { title: 'Busca (protótipo)' };

type Params = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

function href(base: Record<string, string>, change: Record<string, string>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...base, ...change }))
    if (value) query.set(key, value);
  const text = query.toString();
  return `/prototipo/busca${text ? `?${text}` : ''}`;
}

export default async function SearchPage({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const state = parseScreenState(params.estado);
  const q = first(params.q);
  const categoria = first(params.categoria);
  const bairro = first(params.bairro);
  const current = { q, categoria, bairro };

  const results = state === 'vazio' ? [] : searchDemo(DEMO_BUSINESSES, { q, categoria, bairro });
  const bairros = neighborhoodsOf(DEMO_BUSINESSES);

  return (
    <main className="mc-container page">
      <h1>Encontre o que você procura em {CITY.name}</h1>

      <form className="search-form" role="search" action="/prototipo/busca" method="get">
        <Field
          label="O que você procura?"
          name="q"
          type="search"
          defaultValue={q}
          hint="Exemplos: farmácia, padaria, eletricista. Não precisa acertar os acentos."
        />
        {categoria && <input type="hidden" name="categoria" value={categoria} />}
        {bairro && <input type="hidden" name="bairro" value={bairro} />}
        <button type="submit" className="mc-btn mc-btn--primary">
          Buscar
        </button>
      </form>

      <nav aria-label="Filtrar por categoria">
        <ul className="chips">
          <li>
            <a
              className="mc-chip"
              href={href(current, { categoria: '' })}
              aria-current={categoria === '' ? 'true' : undefined}
            >
              Todas
            </a>
          </li>
          {PILOT_CATEGORIES.map((c) => (
            <li key={c.slug}>
              <a
                className="mc-chip"
                href={href(current, { categoria: c.slug })}
                aria-current={categoria === c.slug ? 'true' : undefined}
              >
                {c.name}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <nav aria-label="Filtrar por bairro">
        <ul className="chips">
          <li>
            <a
              className="mc-chip"
              href={href(current, { bairro: '' })}
              aria-current={bairro === '' ? 'true' : undefined}
            >
              Todos os bairros
            </a>
          </li>
          {bairros.map((b) => (
            <li key={b}>
              <a
                className="mc-chip"
                href={href(current, { bairro: b })}
                aria-current={bairro === b ? 'true' : undefined}
              >
                {b}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <section aria-labelledby="resultados">
        {state === 'carregando' ? (
          <>
            <h2 id="resultados">Buscando empresas…</h2>
            <LoadingList label="Carregando empresas" />
          </>
        ) : state === 'erro' ? (
          <>
            <h2 id="resultados">Resultados</h2>
            <StateBlock
              kind="error"
              title="Não foi possível carregar as empresas"
              action={
                <LinkButton variant="primary" href="/prototipo/busca">
                  Tentar de novo
                </LinkButton>
              }
            >
              A busca não respondeu. Confira sua conexão e tente de novo. Se continuar, avise o
              suporte.
            </StateBlock>
          </>
        ) : results.length === 0 ? (
          <>
            <h2 id="resultados">Nenhuma empresa encontrada</h2>
            <StateBlock
              kind="empty"
              title="Nada por aqui ainda"
              action={
                <div className="actions">
                  <LinkButton variant="primary" href="/prototipo/busca">
                    Limpar a busca
                  </LinkButton>
                  <Button
                    variant="secondary"
                    unavailableReason="O cadastro de empresas abre na Fase 1."
                  >
                    Cadastrar minha empresa
                  </Button>
                </div>
              }
            >
              Tente outra palavra ou escolha &quot;Todas&quot; nas categorias. Se a empresa não
              aparece, ela ainda pode não ter sido cadastrada.
            </StateBlock>
          </>
        ) : (
          <>
            <h2 id="resultados">
              {results.length} {plural(results.length, 'empresa', 'empresas')} em {CITY.name}
            </h2>
            <ResultsPane items={results} />
          </>
        )}
      </section>
    </main>
  );
}
