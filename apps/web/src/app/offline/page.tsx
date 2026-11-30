/** Página que o service worker mostra quando não há internet (F1-07b). Sem dado de empresa: nada que fique velho. */
import type { Metadata } from 'next';
import { RetryButton } from '../../components/pwa';

export const metadata: Metadata = {
  title: 'Sem internet',
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <main className="mc-container page mc-stack">
      <h1>Sem internet no momento</h1>
      <p className="lead">
        Não conseguimos falar com o MinhaCidade360 agora. Confira a conexão do celular e tente de
        novo.
      </p>
      <p className="mc-muted">
        Para não mostrar endereço, horário ou contato desatualizado, as páginas das empresas não
        ficam guardadas no aparelho: elas só aparecem com internet.
      </p>
      <div>
        <RetryButton />
      </div>
    </main>
  );
}
