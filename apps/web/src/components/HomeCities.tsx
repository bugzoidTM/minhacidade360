/**
 * Cidades abertas na página inicial (missão F1C: "Explorer integrado à home"). A lista vem da API pública, que já
 * esconde cidade em preparação e de teste; o link do 3D só aparece para as cidades ligadas em MC_EXPLORER_CIDADES.
 * Sem cidade aberta, a página inicial mostra o aviso de "em construção" (nada é inventado).
 */
export interface HomeCity {
  slug: string;
  name: string;
  uf: string;
  /** Endereço do Explorer 3D da cidade, ou null quando o 3D não está ligado nela. */
  explorer: string | null;
}

export function HomeCities({ cities }: { cities: HomeCity[] }) {
  if (cities.length === 0) {
    return (
      <p className="lead">
        O MinhaCidade360 ainda está em construção e não está aberto ao público. Quando abrir, você
        poderá buscar empresas, serviços e contatos de Teixeira de Freitas em um só lugar.
      </p>
    );
  }
  return (
    <>
      <p className="lead">
        Busque empresas, serviços e contatos da sua cidade — ou passeie por ela em 3D.
      </p>
      <ul className="home-cities" aria-label="Cidades no guia">
        {cities.map((c) => (
          <li key={c.slug} className="panel">
            <h2>
              {c.name} ({c.uf})
            </h2>
            <div className="mc-cluster">
              <a className="mc-btn mc-btn--primary" href={`/${c.slug}`}>
                Abrir o guia de {c.name}
              </a>
              {c.explorer && (
                <a className="mc-btn mc-btn--secondary" href={c.explorer}>
                  Ver {c.name} em 3D
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
