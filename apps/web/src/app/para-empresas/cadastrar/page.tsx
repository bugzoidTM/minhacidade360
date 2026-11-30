/** "Cadastrar minha empresa" (F1-08a): só com conta; a tela é de ação, nunca indexa. */
import type { Metadata } from 'next';
import { BusinessSignupScreen } from '../../../components/BusinessSignup';

export const metadata: Metadata = {
  title: 'Cadastrar minha empresa',
  robots: { index: false, follow: false },
};

export default function CadastrarEmpresaPage() {
  return (
    <main className="mc-container page">
      <p>
        <a href="/para-empresas">← Para empresas</a>
      </p>
      <h1>Cadastrar minha empresa</h1>
      <BusinessSignupScreen />
    </main>
  );
}
