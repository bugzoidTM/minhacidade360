/**
 * Landing para empresas (F1-08, PRD: "landing para anunciantes, tutorial, QR/link compartilhável e canais de suporte;
 * perfil gratuito não depende de pagamento"). Só texto factual: nada de promessa de clientes ou de resultado.
 */
import { LinkButton } from '@mc360/ui';
import type { Metadata } from 'next';
import { getOnboardingCities } from '../../lib/api';
import { supportEmail } from '../../lib/site';

export const metadata: Metadata = {
  title: 'Para empresas',
  description:
    'Coloque sua empresa no MinhaCidade360 de graça: perfil com endereço, contatos e horário, verificado pela moderação.',
};

const QUESTIONS: { q: string; a: string }[] = [
  {
    q: 'Quanto custa?',
    a: 'Nada. O perfil no guia é gratuito e não depende de pagamento. Se um dia houver recursos pagos, eles serão opcionais e o perfil gratuito continua.',
  },
  {
    q: 'Minha empresa já aparece no guia. O que faço?',
    a: 'Abra o perfil dela e use “Sou o dono desta empresa”. Você envia os documentos, a moderação confere e libera a edição para você.',
  },
  {
    q: 'Sou MEI. Vou aparecer no guia?',
    a: 'Só se você pedir. Cadastros de MEI não entram no guia sozinhos, porque o endereço costuma ser a casa da pessoa. Pelo cadastro, você escolhe se o endereço aparece.',
  },
  {
    q: 'Que documentos preciso enviar?',
    a: 'O cartão CNPJ ou o certificado do MEI (CCMEI) e um documento seu com foto. Também servem o contrato social ou outro documento que mostre o seu vínculo com a empresa.',
  },
  {
    q: 'Quem vê os meus documentos?',
    a: 'Só você e a moderação da cidade. Eles ficam cifrados, nunca aparecem no site e são apagados 90 dias depois da decisão.',
  },
  {
    q: 'Quanto tempo demora?',
    a: 'Uma pessoa da moderação confere cada pedido. Você acompanha em “Meus pedidos” e recebe a decisão por e-mail.',
  },
  {
    q: 'O que aparece no meu perfil?',
    a: 'O nome, a categoria, o endereço comercial (se você quiser), os contatos que você informar, o horário e uma descrição do que a empresa faz. O telefone e o e-mail do cadastro da Receita nunca são publicados sem a sua confirmação.',
  },
  {
    q: 'E se um dado estiver errado?',
    a: 'Depois de aprovado, você mesmo edita descrição, contatos e horário. Nome, categoria e endereço mudam por pedido de correção, para a moderação conferir.',
  },
];

export default async function ParaEmpresasPage() {
  const cities = await getOnboardingCities().catch(() => []);
  const open = cities.filter((c) => c.open);
  const email = supportEmail();
  return (
    <main className="mc-container page">
      <h1>Sua empresa no MinhaCidade360, de graça</h1>
      <p className="lead">
        Quem procura um serviço na cidade encontra a sua empresa com endereço, contatos e horário
        certos. O perfil é gratuito, conferido por uma pessoa da moderação e editado por você.
      </p>
      <div className="mc-cluster">
        <LinkButton href="/para-empresas/cadastrar" variant="primary">
          Cadastrar minha empresa
        </LinkButton>
        {open.map((c) => (
          <LinkButton key={c.slug} href={`/${c.slug}`} variant="secondary">
            Procurar minha empresa em {c.name}
          </LinkButton>
        ))}
      </div>

      <section aria-labelledby="como-funciona" className="mc-stack">
        <h2 id="como-funciona">Como funciona</h2>
        <ol className="steps">
          <li>
            <strong>Procure a sua empresa no guia.</strong> Se ela já aparece, abra o perfil e use
            “Sou o dono desta empresa”.
          </li>
          <li>
            <strong>Não achou?</strong> Use{' '}
            <a href="/para-empresas/cadastrar">Cadastrar minha empresa</a> com o CNPJ (vale MEI).
          </li>
          <li>
            <strong>Envie os documentos.</strong> Uma pessoa da moderação confere o seu vínculo com
            a empresa: saber o CNPJ não basta.
          </li>
          <li>
            <strong>Aprovado, o perfil é seu.</strong> Edite descrição, contatos e horário quando
            quiser, em “Minha conta”.
          </li>
          <li>
            <strong>Divulgue.</strong> O seu perfil tem um link e um QR code para imprimir e colocar
            no balcão, no cartão e nas redes.
          </li>
        </ol>
      </section>

      <section aria-labelledby="perguntas" className="mc-stack">
        <h2 id="perguntas">Perguntas frequentes</h2>
        {QUESTIONS.map(({ q, a }) => (
          <details key={q} className="faq">
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </section>

      <section aria-labelledby="suporte" className="panel mc-stack">
        <h2 id="suporte">Suporte</h2>
        {email ? (
          <p>
            Dúvidas sobre o cadastro ou o seu perfil: escreva para{' '}
            <a href={`mailto:${email}`}>{email}</a>. Não envie documentos por e-mail: use o
            formulário do pedido, que guarda tudo cifrado.
          </p>
        ) : (
          <p>
            Dúvidas sobre um pedido: acompanhe em <a href="/conta/pedidos">Meus pedidos</a>, onde a
            moderação explica cada decisão. Dado errado num perfil: use “Sugerir uma correção” na
            página da empresa.
          </p>
        )}
      </section>
    </main>
  );
}
