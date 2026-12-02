import { AddressPlate, Badge, LinkButton, StateBlock } from '@mc360/ui';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound, permanentRedirect } from 'next/navigation';
import { getProfile, getRedirect } from '../../../../lib/api';
import { CHANNEL_LABEL, contactHref } from '../../../../lib/contacts';
import { explorerFor } from '../../../../lib/explorer';
import { CLAIM_TEXT, SOURCE_TEXT, formatDate, weekdayName } from '../../../../lib/format';
import { isIndexableProfile, jsonLdScript, localBusinessJsonLd } from '../../../../lib/jsonld';
import { indexingAllowed, siteUrl } from '../../../../lib/site';
import { ContactTracker, TrackView } from '../../../../components/Track';
import { OfficialCheckBadge, OfficialCheckRow } from '../../../../components/OfficialCheck';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ cidade: string; slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { cidade, slug } = await params;
  const p = await getProfile(cidade, slug).catch(() => null);
  if (!p) return { title: 'Empresa não encontrada', robots: { index: false, follow: false } };
  const indexable = indexingAllowed() && isIndexableProfile(p);
  const where = [p.address?.neighborhood, `${p.city.name} (${p.city.uf})`]
    .filter(Boolean)
    .join(', ');
  return {
    title: `${p.name} em ${p.city.name}`,
    description: `${p.category?.name ?? 'Empresa'} em ${where}. Endereço, contato e horário confirmados.`,
    alternates: indexingAllowed()
      ? { canonical: `${siteUrl()}/${p.city.slug}/empresas/${p.slug}` }
      : undefined,
    robots: { index: indexable, follow: indexable },
  };
}

export default async function ProfilePage({ params }: Props) {
  const { cidade, slug } = await params;
  let profile: Awaited<ReturnType<typeof getProfile>>;
  try {
    profile = await getProfile(cidade, slug);
  } catch {
    return (
      <main className="mc-container page">
        <StateBlock
          kind="error"
          title="Não foi possível carregar este perfil"
          action={
            <a className="mc-btn mc-btn--primary" href={`/${cidade}/empresas/${slug}`}>
              Tentar de novo
            </a>
          }
        >
          O perfil não respondeu. Confira sua conexão e tente de novo. Se continuar, avise o
          suporte.
        </StateBlock>
      </main>
    );
  }
  if (!profile) {
    // Perfil arquivado como duplicata: o endereço antigo leva, permanentemente, ao perfil que ficou.
    const target = await getRedirect(cidade, slug).catch(() => null);
    if (target && target !== slug) permanentRedirect(`/${cidade}/empresas/${target}`);
    notFound();
  }

  const jsonLd =
    indexingAllowed() && isIndexableProfile(profile)
      ? localBusinessJsonLd(profile, `${siteUrl()}/${profile.city.slug}/empresas/${profile.slug}`)
      : null;
  // Nonce da CSP desta requisição (src/proxy.ts): o JSON-LD é dado, mas sem nonce o navegador ainda o acusa.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const pin = profile.location;
  // Rota (F1C): pin exato → a coordenada; pin aproximado → o endereço escrito, quando publicado (o serviço de rotas
  // acha a porta melhor do que o nosso ponto aproximado); sem endereço → a coordenada, com o rótulo "até perto".
  const addressText = profile.address?.street
    ? [
        [profile.address.street, profile.address.number].filter(Boolean).join(', '),
        profile.address.neighborhood,
        `${profile.city.name} - ${profile.city.uf}`,
      ]
        .filter(Boolean)
        .join(', ')
    : null;
  const routeByAddress = pin?.precision === 'aproximada' && addressText !== null;
  const routeDestination = pin
    ? routeByAddress
      ? encodeURIComponent(addressText!)
      : `${pin.lat},${pin.lng}`
    : '';
  const hasContent =
    profile.address !== null ||
    profile.contacts.length > 0 ||
    profile.hours.length > 0 ||
    Boolean(profile.description);

  return (
    <main className="mc-container page">
      <TrackView event={{ tipo: 'perfil', cidade: profile.city.slug, empresa: profile.slug }} />
      <ContactTracker city={profile.city.slug} business={profile.slug} />
      {jsonLd && (
        <script
          nonce={nonce}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdScript(jsonLd) }}
        />
      )}
      <p>
        <a href={`/${profile.city.slug}`}>← Voltar para {profile.city.name}</a>
      </p>
      <div className="mc-cluster">
        {profile.categories.map((c) => (
          <Badge key={c.slug} tone="neutral">
            {c.name}
          </Badge>
        ))}
        {profile.claim === 'verificado' && <Badge tone="success">Perfil verificado</Badge>}
        <OfficialCheckBadge check={profile.officialCheck} />
        {profile.claim === 'reivindicado' && <Badge>Perfil reivindicado</Badge>}
        {profile.claim === 'nao_reivindicado' && (
          <Badge tone="neutral">Perfil não reivindicado</Badge>
        )}
        {profile.source === 'sintetico' && <Badge tone="warning">Dados de teste</Badge>}
      </div>
      <h1>{profile.name}</h1>

      {!hasContent ? (
        <StateBlock kind="empty" title="Este perfil ainda não tem informações publicadas">
          Quando o comerciante ou a moderação publicar dados confirmados, eles aparecerão aqui.
        </StateBlock>
      ) : (
        <div className="profile">
          <div className="mc-stack">
            <section aria-labelledby="endereco">
              <h2 id="endereco">Endereço</h2>
              <AddressPlate
                address={
                  profile.address?.street
                    ? {
                        street: profile.address.street,
                        number: profile.address.number,
                        neighborhood: profile.address.neighborhood,
                        postalCode: profile.address.postalCode,
                      }
                    : null
                }
              />
              <p className="mc-small mc-muted" style={{ marginTop: '0.75rem' }}>
                {pin ? (
                  <>
                    {pin.precision === 'aproximada' &&
                      'Localização aproximada: o ponto no mapa pode não ser a porta. Confira o endereço. '}
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${pin.lat}&mlon=${pin.lng}#map=17/${pin.lat}/${pin.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Abrir no OpenStreetMap (nova aba)
                    </a>
                    {' · '}
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${routeDestination}`}
                      data-mc-contato="rota"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {pin.precision === 'exata' || routeByAddress
                        ? 'Traçar rota (nova aba)'
                        : 'Traçar rota até perto do local (nova aba)'}
                    </a>
                    {explorerFor(
                      profile.city.slug,
                      process.env.MC_EXPLORER_CIDADES,
                      profile.slug,
                    ) && (
                      <>
                        {' · '}
                        <a
                          href={explorerFor(
                            profile.city.slug,
                            process.env.MC_EXPLORER_CIDADES,
                            profile.slug,
                          )!}
                        >
                          Ver no Explorer 3D
                        </a>
                      </>
                    )}
                  </>
                ) : (
                  'Sem localização precisa: não mostramos pin nem rota para este perfil.'
                )}
              </p>
            </section>
            {profile.description && (
              <section aria-labelledby="sobre">
                <h2 id="sobre">Sobre</h2>
                <p>{profile.description}</p>
              </section>
            )}
            <section aria-labelledby="horario">
              <h2 id="horario">Horário</h2>
              {profile.hours.length > 0 ? (
                <dl className="dl">
                  {profile.hours.map((h) => (
                    <div key={`${h.weekday}-${h.opens}`} style={{ display: 'contents' }}>
                      <dt>{weekdayName(h.weekday)}</dt>
                      <dd>
                        {h.opens} às {h.closes}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p>
                  Horário não informado. Só mostramos o horário quando o comerciante o confirma.
                </p>
              )}
            </section>
          </div>

          <aside className="panel" aria-label="Contato e informações do perfil">
            <h2>Falar com a empresa</h2>
            {profile.contacts.length === 0 ? (
              <p className="mc-muted">Este perfil não tem canal de contato publicado.</p>
            ) : (
              <ul className="actions" style={{ listStyle: 'none', padding: 0 }}>
                {profile.contacts.map((c) => {
                  const href = contactHref(c.channel, c.value);
                  return (
                    <li key={`${c.channel}-${c.value}`}>
                      {href ? (
                        <a
                          className="mc-btn mc-btn--secondary"
                          href={href}
                          data-mc-contato={c.channel}
                          {...(href.startsWith('http')
                            ? { target: '_blank', rel: 'noopener noreferrer nofollow' }
                            : {})}
                        >
                          {CHANNEL_LABEL[c.channel]}: {c.value}
                        </a>
                      ) : (
                        <span>
                          {CHANNEL_LABEL[c.channel]}: {c.value}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <h2>Origem dos dados</h2>
            <dl className="dl">
              <dt>Fonte</dt>
              <dd>{SOURCE_TEXT[profile.source] ?? profile.source}</dd>
              <dt>Atualizado em</dt>
              <dd>{formatDate(profile.updatedAt)}</dd>
              <dt>Situação do perfil</dt>
              <dd>{CLAIM_TEXT[profile.claim]}</dd>
              <OfficialCheckRow check={profile.officialCheck} />
            </dl>
          </aside>
        </div>
      )}

      {profile.claim !== 'verificado' && (
        <section className="panel" aria-labelledby="dono">
          <h2 id="dono">É o dono desta empresa?</h2>
          <p>
            Assuma o perfil para manter endereço, contatos e horário em dia. A nossa moderação
            confere os seus documentos antes de liberar.
          </p>
          <div>
            <LinkButton href={`/${profile.city.slug}/empresas/${profile.slug}/reivindicar`}>
              Sou o dono desta empresa
            </LinkButton>
          </div>
        </section>
      )}

      <p className="mc-small" aria-label="Algo errado neste perfil?">
        Algo errado neste perfil?{' '}
        <a href={`/${profile.city.slug}/empresas/${profile.slug}/corrigir`}>Sugerir uma correção</a>
        {' · '}
        <a href={`/${profile.city.slug}/empresas/${profile.slug}/denunciar`}>Denunciar</a>
      </p>
    </main>
  );
}
