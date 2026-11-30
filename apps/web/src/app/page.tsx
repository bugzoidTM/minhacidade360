import { LinkButton } from '@mc360/ui';
import { isPrototypeEnabled } from '../prototype/flags';

export const dynamic = 'force-dynamic';

export default function Home() {
  const prototype = isPrototypeEnabled();
  return (
    <main className="mc-container page">
      <h1>Tudo o que você procura, na sua cidade.</h1>
      <p className="lead">
        O MinhaCidade360 ainda está em construção e não está aberto ao público. Quando abrir, você
        poderá buscar empresas, serviços e contatos de Teixeira de Freitas em um só lugar.
      </p>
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
