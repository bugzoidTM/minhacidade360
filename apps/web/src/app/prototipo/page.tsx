import { DEMO_BUSINESSES } from '../../prototype/data';

export const metadata = { title: 'Protótipo: estados das telas' };

const SCREENS = [
  { name: 'Busca com lista e mapa', path: '/prototipo/busca' },
  { name: 'Painel do comerciante', path: '/prototipo/painel' },
] as const;

export default function PrototypeIndex() {
  const profile =
    DEMO_BUSINESSES.find((b) => b.position && b.claim === 'verificado') ?? DEMO_BUSINESSES[0]!;
  return (
    <main className="mc-container page">
      <h1>Protótipo de interface (F0-03)</h1>
      <p className="lead">
        Telas para aprovação de identidade visual e fluxo. Os dados são fictícios e determinísticos.
        Cada tela tem os estados de carregamento, vazio e erro, que podem ser abertos pelos links
        abaixo.
      </p>
      <table className="states-table">
        <caption className="mc-sr-only">Telas do protótipo e seus estados</caption>
        <thead>
          <tr>
            <th scope="col">Tela</th>
            <th scope="col">Normal</th>
            <th scope="col">Carregando</th>
            <th scope="col">Vazio</th>
            <th scope="col">Erro</th>
          </tr>
        </thead>
        <tbody>
          {SCREENS.map((s) => (
            <tr key={s.path}>
              <th scope="row">{s.name}</th>
              <td>
                <a href={s.path}>Abrir</a>
              </td>
              <td>
                <a href={`${s.path}?estado=carregando`}>Ver</a>
              </td>
              <td>
                <a href={`${s.path}?estado=vazio`}>Ver</a>
              </td>
              <td>
                <a href={`${s.path}?estado=erro`}>Ver</a>
              </td>
            </tr>
          ))}
          <tr>
            <th scope="row">Perfil da empresa</th>
            <td>
              <a href={`/prototipo/empresa/${profile.slug}`}>Abrir</a>
            </td>
            <td>
              <a href={`/prototipo/empresa/${profile.slug}?estado=carregando`}>Ver</a>
            </td>
            <td>
              <a href={`/prototipo/empresa/${profile.slug}?estado=vazio`}>Ver</a>
            </td>
            <td>
              <a href={`/prototipo/empresa/${profile.slug}?estado=erro`}>Ver</a>
            </td>
          </tr>
        </tbody>
      </table>
      <section aria-labelledby="regras">
        <h2 id="regras">O que este protótipo promete</h2>
        <ul>
          <li>Nenhuma empresa, telefone ou endereço é real.</li>
          <li>
            Controles que ainda não funcionam aparecem como indisponíveis, com o motivo escrito.
          </li>
          <li>
            O mapa não usa nenhum serviço de mapa de terceiros: só o limite oficial do município
            (IBGE) e os pontos fictícios.
          </li>
          <li>A lista traz todas as ações do mapa (alternativa para teclado e leitor de tela).</li>
        </ul>
      </section>
    </main>
  );
}
