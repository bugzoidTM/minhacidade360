import { AddressPlate, Badge, Button, LoadingList, StateBlock } from '@mc360/ui';
import { notFound } from 'next/navigation';
import { claimBadge, claimText } from '../../../../prototype/badges';
import { findDemo } from '../../../../prototype/data';
import { formatDate } from '../../../../prototype/format';
import { parseScreenState } from '../../../../prototype/search';

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Pick<Props, 'params'>) {
  const business = findDemo((await params).slug);
  return { title: business ? `${business.name} (protótipo)` : 'Empresa não encontrada' };
}

export default async function ProfilePage({ params, searchParams }: Props) {
  const business = findDemo((await params).slug);
  if (!business) notFound();
  const state = parseScreenState((await searchParams).estado);
  const [lon, lat] = business.position ?? [null, null];

  return (
    <main className="mc-container page">
      <p>
        <a href="/prototipo/busca">← Voltar para a busca</a>
      </p>
      <div className="mc-cluster">
        <Badge tone="neutral">{business.categoryName}</Badge>
        <Badge tone="warning">Fictício</Badge>
        {claimBadge(business.claim)}
        {business.sourceChecked && <Badge>Dados conferidos na fonte</Badge>}
      </div>
      <h1>{business.name}</h1>

      {state === 'carregando' ? (
        <LoadingList count={2} label="Carregando o perfil" />
      ) : state === 'erro' ? (
        <StateBlock
          kind="error"
          title="Não foi possível carregar este perfil"
          action={
            <a className="mc-btn mc-btn--primary" href={`/prototipo/empresa/${business.slug}`}>
              Tentar de novo
            </a>
          }
        >
          O perfil não respondeu. Confira sua conexão e tente de novo. Se continuar, avise o
          suporte.
        </StateBlock>
      ) : state === 'vazio' ? (
        <StateBlock kind="empty" title="Este perfil ainda não tem informações publicadas">
          Quando o comerciante ou a moderação publicar dados confirmados, eles aparecerão aqui.
        </StateBlock>
      ) : (
        <div className="profile">
          <div className="mc-stack">
            <section aria-labelledby="endereco">
              <h2 id="endereco">Endereço</h2>
              <AddressPlate address={business.address} />
              <p className="mc-small mc-muted" style={{ marginTop: '0.75rem' }}>
                {lat !== null && lon !== null ? (
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Abrir a localização no OpenStreetMap (nova aba)
                  </a>
                ) : (
                  'Sem localização precisa: não mostramos pin nem rota para este perfil.'
                )}
              </p>
            </section>
            <section aria-labelledby="sobre">
              <h2 id="sobre">Sobre</h2>
              <p>{business.description}</p>
            </section>
            <section aria-labelledby="horario">
              <h2 id="horario">Horário</h2>
              <p>
                Horário não informado. Só mostramos &quot;aberto agora&quot; quando o comerciante
                confirma os horários.
              </p>
            </section>
          </div>

          <aside className="panel" aria-label="Contato e informações do perfil">
            <h2>Falar com a empresa</h2>
            <p className="mc-muted">
              Este perfil não tem canal de contato publicado. Nos perfis reais, só mostramos
              contatos que o comerciante autorizou.
            </p>
            <div className="actions">
              <Button unavailableReason="Sem WhatsApp publicado neste perfil.">
                Chamar no WhatsApp
              </Button>
              <Button variant="secondary" unavailableReason="Sem telefone publicado neste perfil.">
                Ligar
              </Button>
            </div>
            <h2>Origem dos dados</h2>
            <dl className="dl">
              <dt>Fonte</dt>
              <dd>Dados fictícios de demonstração</dd>
              <dt>Atualizado em</dt>
              <dd>{formatDate(business.updatedAt)}</dd>
              <dt>Situação do perfil</dt>
              <dd>{claimText[business.claim]}</dd>
            </dl>
            <h2>Ajude a manter correto</h2>
            <div className="actions">
              <Button variant="secondary" unavailableReason="O envio de correções abre na Fase 1.">
                Sugerir correção
              </Button>
              <Button variant="secondary" unavailableReason="As denúncias abrem na Fase 1.">
                Denunciar
              </Button>
              <Button
                variant="secondary"
                unavailableReason="A reivindicação de perfil abre na Fase 1."
              >
                Sou o dono desta empresa
              </Button>
            </div>
          </aside>
        </div>
      )}
    </main>
  );
}
