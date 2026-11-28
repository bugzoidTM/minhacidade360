'use client';

import { Alert, Button, LinkButton, LoadingList } from '@mc360/ui';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, go, loadSession, type SessionPayload, type SessionResult } from '../lib/browser-api';

export type SessionState = { status: 'carregando' } | SessionResult;

export function useSession(): { state: SessionState; reload: () => void } {
  const [state, setState] = useState<SessionState>({ status: 'carregando' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    void loadSession().then((r) => {
      if (alive) setState(r);
    });
    return () => {
      alive = false;
    };
  }, [tick]);
  const reload = useCallback(() => {
    setState({ status: 'carregando' });
    setTick((n) => n + 1);
  }, []);
  return { state, reload };
}

/**
 * Porteiro das telas da conta. Sem sessão → manda entrar (voltando para cá depois). Com 2º fator pendente ou
 * obrigatório e não cadastrado → leva para a tela certa. `allow` lista os estados que PODEM ver a tela (as telas do
 * próprio 2º fator aceitam os estados incompletos). Quem manda no acesso é a API; isto só evita telas inúteis.
 */
export function AccountGate({
  here,
  allow = ['nao_exigido', 'verificado'],
  children,
}: {
  /** Caminho desta tela (vira o `next` do login). */
  here: string;
  allow?: SessionPayload['mfa']['state'][];
  children: (session: SessionPayload, reload: () => void) => ReactNode;
}) {
  const { state, reload } = useSession();
  const next = encodeURIComponent(here);
  useEffect(() => {
    if (state.status === 'anonimo') go(`/entrar?next=${next}`);
    else if (state.status === 'ativa' && !allow.includes(state.session.mfa.state)) {
      go(
        state.session.mfa.state === 'pendente'
          ? `/conta/verificacao?next=${next}`
          : `/conta/seguranca?next=${next}`,
      );
    }
  }, [state, allow, next]);

  if (state.status === 'carregando' || state.status === 'anonimo') {
    return <LoadingList count={1} label="Carregando sua conta" />;
  }
  if (state.status === 'erro') {
    return (
      <Alert kind="erro" title="Não foi possível carregar sua conta">
        {state.error.message}{' '}
        <Button variant="secondary" onClick={reload}>
          Tentar de novo
        </Button>
      </Alert>
    );
  }
  if (!allow.includes(state.session.mfa.state))
    return <LoadingList count={1} label="Redirecionando" />;
  return <>{children(state.session, reload)}</>;
}

/** Atalhos de conta no cabeçalho (todas as páginas). */
export function AccountNav() {
  const { state } = useSession();
  const [leaving, setLeaving] = useState(false);
  if (state.status === 'carregando' || state.status === 'erro') return <nav aria-label="Conta" />;
  if (state.status === 'anonimo') {
    return (
      <nav aria-label="Conta" className="mc-cluster">
        <a href="/entrar">Entrar</a>
        <LinkButton variant="secondary" href="/cadastrar">
          Criar conta
        </LinkButton>
      </nav>
    );
  }
  const first = (state.session.user.name ?? state.session.user.email).split(' ')[0];
  return (
    <nav aria-label="Conta" className="mc-cluster">
      <a href="/conta">Minha conta ({first})</a>
      <Button
        variant="ghost"
        disabled={leaving}
        onClick={async () => {
          setLeaving(true);
          await api('POST', '/v1/auth/logout');
          go('/');
        }}
      >
        Sair
      </Button>
    </nav>
  );
}
