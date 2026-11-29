'use client';

import { Alert, Badge, LinkButton, LoadingList } from '@mc360/ui';
import { useEffect, useState } from 'react';
import { api, type SessionPayload } from '../lib/browser-api';
import { EmailStatus } from './EmailForms';
import { AccountGate } from './session';

interface Access {
  moderation: { slug: string; name: string }[];
  businesses: { city: string; slug: string; name: string }[];
}

function Hub({ session }: { session: SessionPayload }) {
  const [access, setAccess] = useState<Access | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    void api<Access>('GET', '/v1/me/access').then((r) => {
      if (!alive) return;
      if (r.ok && r.data) setAccess(r.data);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="mc-stack">
      <EmailStatus />
      <p className="lead">
        Você entrou como <strong>{session.user.email}</strong>.{' '}
        {session.mfa.state === 'verificado' ? (
          <Badge tone="success">Verificação em duas etapas ativa</Badge>
        ) : (
          <Badge tone="neutral">Verificação em duas etapas desativada</Badge>
        )}
      </p>

      <section className="mc-stack" aria-labelledby="hub-empresas">
        <h2 id="hub-empresas">Minhas empresas</h2>
        {!access && !failed && <LoadingList count={1} label="Carregando suas empresas" />}
        {failed && (
          <Alert kind="erro">
            Não foi possível carregar suas empresas agora. Recarregue a página.
          </Alert>
        )}
        {access && access.businesses.length === 0 && (
          <p className="mc-muted">
            Você ainda não responde por nenhuma empresa. Abra a página de uma empresa e escolha “Sou
            o dono desta empresa” para pedir o vínculo.
          </p>
        )}
        {access && access.businesses.length > 0 && (
          <ul className="evidence-list">
            {access.businesses.map((b) => (
              <li key={`${b.city}/${b.slug}`}>
                <a href={`/${b.city}/empresas/${b.slug}`}>{b.name}</a>
                {' · '}
                <a href={`/conta/empresas/${b.city}/${b.slug}`}>Editar perfil</a>
              </li>
            ))}
          </ul>
        )}
        <div>
          <LinkButton href="/conta/pedidos">Meus pedidos de reivindicação</LinkButton>
        </div>
      </section>

      {access && access.moderation.length > 0 && (
        <section className="mc-stack" aria-labelledby="hub-moderacao">
          <h2 id="hub-moderacao">Moderação</h2>
          <ul className="evidence-list">
            {access.moderation.map((c) => (
              <li key={c.slug}>
                <a href={`/moderacao/${c.slug}`}>Fila de pedidos de {c.name}</a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mc-stack" aria-labelledby="hub-seguranca">
        <h2 id="hub-seguranca">Segurança</h2>
        <div>
          <LinkButton href="/conta/seguranca">Senha e verificação em duas etapas</LinkButton>
        </div>
      </section>
    </div>
  );
}

export function AccountHome() {
  return <AccountGate here="/conta">{(session) => <Hub session={session} />}</AccountGate>;
}
