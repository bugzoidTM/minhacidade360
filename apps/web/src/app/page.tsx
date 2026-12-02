import { LinkButton } from '@mc360/ui';
import { HomeCities } from '../components/HomeCities';
import { getCities } from '../lib/api';
import { explorerFor } from '../lib/explorer';
import { isPrototypeEnabled } from '../prototype/flags';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const prototype = isPrototypeEnabled();
  // Só cidades abertas ao público (a API esconde as em preparação e as de teste). Falha da API = aviso de espera.
  const cities = await getCities().catch(() => []);
  return (
    <main className="mc-container page">
      <h1>Tudo o que você procura, na sua cidade.</h1>
      <HomeCities
        cities={cities.map((c) => ({
          slug: c.slug,
          name: c.name,
          uf: c.uf,
          explorer: explorerFor(c.slug, process.env.MC_EXPLORER_CIDADES),
        }))}
      />
      <p>
        Tem uma empresa em Teixeira de Freitas?{' '}
        <a href="/para-empresas">Coloque no guia de graça</a>.
      </p>
      {prototype && (
        <p>
          <LinkButton variant="primary" href="/prototipo">
            Ver o protótipo de interface
          </LinkButton>
        </p>
      )}
    </main>
  );
}
