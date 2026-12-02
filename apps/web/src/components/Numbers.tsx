'use client';
/**
 * Aba "Números" da moderação (F1-07c): o uso da cidade em contagens por dia, sem dado pessoal. A métrica norte do PRD é
 * "contato iniciado" (clique em telefone, WhatsApp, site...), uma vez por pessoa, por perfil, por dia, sem robôs nem a
 * equipe. Não equivale a venda.
 */
import type { CityNumbersResponse } from '@mc360/contracts';
import { Alert, Chip, LoadingList, StateBlock } from '@mc360/ui';
import { useEffect, useState } from 'react';
import { api } from '../lib/browser-api';

const PERIODS = [7, 30, 90] as const;
const CHANNEL_LABEL: Record<string, string> = {
  telefone: 'Telefone',
  whatsapp: 'WhatsApp',
  email: 'E-mail',
  site: 'Site',
  instagram: 'Instagram',
  facebook: 'Facebook',
  rota: 'Rota até a empresa',
};
const fmt = (n: number) => n.toLocaleString('pt-BR');
const dayLabel = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

export function CityNumbers({ city }: { city: string }) {
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const [data, setData] = useState<CityNumbersResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    void api<CityNumbersResponse>('GET', `/v1/cities/${city}/numeros?dias=${days}`).then((r) => {
      if (!alive) return;
      if (r.ok && r.data) setData(r.data);
      else setError(r.error?.message ?? 'Não foi possível carregar os números.');
    });
    return () => {
      alive = false;
    };
  }, [city, days]);

  const sum = (k: keyof CityNumbersResponse['days'][number], list = data?.days ?? []) =>
    list.reduce((n, d) => n + (typeof d[k] === 'number' ? (d[k] as number) : 0), 0);
  const last7 = data?.days.slice(-7) ?? [];
  const searches = sum('searchesWithResults') + sum('searchesWithoutResults');
  const activeDays = [...(data?.days ?? [])]
    .reverse()
    .filter(
      (d) =>
        d.visits +
          d.profiles +
          d.contacts +
          d.searchesWithResults +
          d.searchesWithoutResults +
          d.explorerOpens >
        0,
    );

  return (
    <section className="mc-stack" aria-labelledby="numeros-titulo">
      <h2 id="numeros-titulo">Números da cidade</h2>
      <p className="mc-muted">
        Contagens por dia, sem dado pessoal: nenhum cookie, nome, IP ou texto de busca é guardado.
        Robôs, a equipe e o responsável pela própria empresa não entram na conta. Guardados por 12
        meses.
      </p>
      <div className="mc-cluster" role="group" aria-label="Período">
        {PERIODS.map((p) => (
          <Chip key={p} pressed={days === p} onClick={() => setDays(p)}>
            {p} dias
          </Chip>
        ))}
      </div>

      {error && <Alert kind="erro">{error}</Alert>}
      {!error && !data && <LoadingList count={2} label="Carregando os números" />}
      {data && (
        <>
          <dl className="facts" aria-label="Resumo do período">
            <dt>Contatos iniciados (métrica norte)</dt>
            <dd>
              {fmt(sum('contacts'))} no período · {fmt(sum('contacts', last7))} nos últimos 7 dias
            </dd>
            <dt>Perfis vistos</dt>
            <dd>{fmt(sum('profiles'))}</dd>
            <dt>Visitas à cidade e ao mapa</dt>
            <dd>{fmt(sum('visits'))}</dd>
            <dt>Buscas</dt>
            <dd>
              {fmt(searches)}
              {searches > 0 &&
                ` · ${fmt(sum('searchesWithoutResults'))} sem resultado (${Math.round(
                  (100 * sum('searchesWithoutResults')) / searches,
                )}%)`}
            </dd>
          </dl>

          <h3>Guia × Explorer 3D</h3>
          <div
            className="table-wrap"
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- região que rola precisa de foco pelo teclado (WCAG 2.1.1)
            tabIndex={0}
            role="region"
            aria-label="Uso do guia e do Explorer 3D"
          >
            <table className="states-table">
              <caption className="mc-sr-only">
                Uso do guia e do Explorer 3D no período (pessoas por dia)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Guia</th>
                  <th scope="col">No período</th>
                  <th scope="col">Explorer 3D</th>
                  <th scope="col">No período</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Visitas à cidade e ao mapa</td>
                  <td>{fmt(sum('visits'))}</td>
                  <td>Aberturas do Explorer</td>
                  <td>{fmt(sum('explorerOpens'))}</td>
                </tr>
                <tr>
                  <td>Perfis vistos</td>
                  <td>{fmt(sum('profiles'))}</td>
                  <td>Do Explorer para o perfil</td>
                  <td>{fmt(sum('explorerProfiles'))}</td>
                </tr>
                <tr>
                  <td>Buscas</td>
                  <td>{fmt(searches)}</td>
                  <td>Voos até uma empresa</td>
                  <td>{fmt(sum('explorerFlights'))}</td>
                </tr>
                <tr>
                  <td>Contatos iniciados</td>
                  <td>{fmt(sum('contacts'))}</td>
                  <td>Uso das camadas</td>
                  <td>{fmt(sum('explorerLayers'))}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mc-small mc-muted">
            O contato acontece sempre no perfil do guia: quem chega pelo Explorer aparece em “Do
            Explorer para o perfil” e, se ligar ou mandar mensagem, nos contatos iniciados.
          </p>

          <h3>Contatos por canal</h3>
          {Object.keys(data.contactsByChannel).length === 0 ? (
            <p className="mc-muted">Nenhum contato iniciado no período.</p>
          ) : (
            <ul aria-label="Contatos por canal">
              {Object.entries(data.contactsByChannel)
                .sort((a, b) => b[1] - a[1])
                .map(([ch, n]) => (
                  <li key={ch}>
                    {CHANNEL_LABEL[ch] ?? ch}: {fmt(n)}
                  </li>
                ))}
            </ul>
          )}

          <h3>Empresas mais procuradas</h3>
          {data.businesses.length === 0 ? (
            <StateBlock kind="empty" title="Ainda sem perfis vistos no período">
              Os números aparecem conforme os visitantes abrem os perfis.
            </StateBlock>
          ) : (
            <div
              className="table-wrap"
              // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- região que rola precisa de foco pelo teclado (WCAG 2.1.1)
              tabIndex={0}
              role="region"
              aria-label="Empresas mais procuradas"
            >
              <table className="states-table">
                <caption className="mc-sr-only">Empresas mais procuradas no período</caption>
                <thead>
                  <tr>
                    <th scope="col">Empresa</th>
                    <th scope="col">Contatos iniciados</th>
                    <th scope="col">Perfil visto</th>
                  </tr>
                </thead>
                <tbody>
                  {data.businesses.map((b) => (
                    <tr key={b.slug}>
                      <td>
                        <a href={`/${city}/empresas/${b.slug}`}>{b.name}</a>
                      </td>
                      <td>{fmt(b.contacts)}</td>
                      <td>{fmt(b.profiles)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3>Dia a dia</h3>
          {activeDays.length === 0 ? (
            <p className="mc-muted">Nenhum movimento no período.</p>
          ) : (
            <>
              <div
                className="table-wrap"
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- região que rola precisa de foco pelo teclado (WCAG 2.1.1)
                tabIndex={0}
                role="region"
                aria-label="Dia a dia"
              >
                <table className="states-table">
                  <caption className="mc-sr-only">
                    Contagens por dia com movimento, do mais recente ao mais antigo
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Dia</th>
                      <th scope="col">Visitas</th>
                      <th scope="col">Perfis</th>
                      <th scope="col">Contatos</th>
                      <th scope="col">Buscas sem resultado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeDays.map((d) => (
                      <tr key={d.day}>
                        <th scope="row">{dayLabel(d.day)}</th>
                        <td>{fmt(d.visits)}</td>
                        <td>{fmt(d.profiles)}</td>
                        <td>{fmt(d.contacts)}</td>
                        <td>{fmt(d.searchesWithoutResults)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {activeDays.length < data.days.length && (
                <p className="mc-small mc-muted">Dias sem nenhum movimento ficam de fora.</p>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
