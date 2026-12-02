'use client';

import { Alert, Badge, Button, Chip, LoadingList, StateBlock } from '@mc360/ui';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/browser-api';
import { formatDateTime } from '../lib/claims';
import {
  CORRECTION_STATUS_LABEL,
  FIELD_LABEL,
  REPORT_REASON_LABEL,
  REPORT_STATUS_LABEL,
  type CorrectionItem,
  type CorrectionStatus,
  type ReportItem,
  type ReportStatus,
  type SuspendedItem,
} from '../lib/moderation';
import { ModerationQueue } from './Moderation';
import { ReasonForm } from './ReasonForm';
import { CandidatesQueue, DuplicatesQueue } from './ReviewQueues';
import { CityNumbers } from './Numbers';
import { CityShare } from './SharePanel';

type Page<T> = { items: T[]; nextCursor: string | null };

/** Carrega uma fila paginada por situação (cursor) e deixa recarregar depois de uma decisão. */
function useQueue<T, S extends string>(
  city: string,
  kind: 'corrections' | 'reports',
  status: S,
  cityName?: string,
) {
  const [items, setItems] = useState<T[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const load = useCallback(
    async (after?: string) => {
      const q = new URLSearchParams({ status, limit: '20', ...(after ? { cursor: after } : {}) });
      const r = await api<Page<T>>('GET', `/v1/cities/${city}/${kind}?${q}`);
      if (!r.ok || !r.data) {
        setError(
          r.status === 403 || r.status === 404
            ? `Você não tem acesso à moderação${cityName ? ` de ${cityName}` : ' desta cidade'}.`
            : (r.error?.message ?? 'Não foi possível carregar a fila.'),
        );
        return;
      }
      setError(null);
      setItems((prev) => (after && prev ? [...prev, ...r.data!.items] : r.data!.items));
      setCursor(r.data.nextCursor);
    },
    [city, kind, status, cityName],
  );
  useEffect(() => {
    setItems(null);
    void load();
  }, [load]);
  const loadMore = async () => {
    if (!cursor) return;
    setMore(true);
    await load(cursor);
    setMore(false);
  };
  const retry = () => {
    setError(null);
    setItems(null);
    void load();
  };
  return { items, cursor, error, more, load, loadMore, retry };
}

function Shell<T>({
  q,
  empty,
  render,
}: {
  q: ReturnType<typeof useQueue<T, string>>;
  empty: string;
  render: (item: T) => React.ReactNode;
}) {
  if (q.error)
    return (
      <StateBlock
        kind="error"
        title="Não foi possível mostrar a fila"
        action={
          <Button variant="secondary" onClick={q.retry}>
            Tentar de novo
          </Button>
        }
      >
        {q.error}
      </StateBlock>
    );
  if (!q.items) return <LoadingList count={2} label="Carregando a fila" />;
  if (q.items.length === 0)
    return (
      <StateBlock kind="empty" title="Nada por aqui">
        {empty}
      </StateBlock>
    );
  return (
    <>
      {q.items.map(render)}
      {q.cursor && (
        <div>
          <Button variant="secondary" disabled={q.more} onClick={() => void q.loadMore()}>
            {q.more ? 'Carregando…' : 'Mostrar mais'}
          </Button>
        </div>
      )}
    </>
  );
}

const CORRECTION_TABS: { status: CorrectionStatus; label: string }[] = [
  { status: 'aberta', label: 'Em análise' },
  { status: 'aceita', label: 'Aceitas' },
  { status: 'rejeitada', label: 'Rejeitadas' },
];

function CorrectionCard({ item, onDecided }: { item: CorrectionItem; onDecided: () => void }) {
  const open = item.status === 'aberta';
  const [mode, setMode] = useState<'none' | 'accept' | 'reject'>('none');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: 'aceitar' | 'rejeitar', reason?: string) {
    setBusy(true);
    setError(null);
    const r = await api('POST', `/v1/corrections/${item.id}/decision`, {
      decision,
      ...(reason ? { reason } : {}),
    });
    if (r.ok) return onDecided();
    setError(r.error?.message ?? 'Não foi possível decidir.');
    setBusy(false);
  }

  return (
    <article className="mc-card claim-card" aria-labelledby={`cor-${item.id}`}>
      <div className="mc-cluster">
        <Badge tone={item.status === 'aceita' ? 'success' : open ? 'info' : 'neutral'}>
          {CORRECTION_STATUS_LABEL[item.status]}
        </Badge>
        <span className="mc-small mc-muted">Enviada em {formatDateTime(item.createdAt)}</span>
      </div>
      <h3 id={`cor-${item.id}`} className="mc-card__title">
        <a href={`/${item.business.city}/empresas/${item.business.slug}`}>{item.business.name}</a>
      </h3>
      <p>
        <strong>{FIELD_LABEL[item.field] ?? item.field}:</strong>{' '}
        <span className="claim-message-inline">{item.proposed}</span>
      </p>
      {item.note && <blockquote className="claim-message">{item.note}</blockquote>}
      {item.requester && (
        <p className="mc-small">
          Quem sugeriu: {item.requester.name ? `${item.requester.name} · ` : ''}
          {item.requester.email}
        </p>
      )}
      {item.decisionReason && <p className="mc-small">Motivo registrado: {item.decisionReason}</p>}
      {error && <Alert kind="erro">{error}</Alert>}
      {open && mode === 'none' && (
        <div className="mc-cluster">
          <a
            className="mc-btn mc-btn--secondary"
            href={`/conta/empresas/${item.business.city}/${item.business.slug}`}
          >
            Editar o perfil
          </a>
          <Button onClick={() => setMode('accept')} disabled={busy}>
            Aceitar…
          </Button>
          <Button variant="secondary" onClick={() => setMode('reject')} disabled={busy}>
            Rejeitar…
          </Button>
        </div>
      )}
      {open && mode === 'accept' && (
        <Alert kind="aviso" title="Aceitar significa que o perfil JÁ foi atualizado">
          Aplique a mudança antes em “Editar o perfil”: descrição, contatos e horário no formulário;
          nome, endereço, categoria e pin em “Dados cadastrais”. O sistema não aplica o texto
          sozinho.
          <div className="mc-cluster">
            <Button disabled={busy} onClick={() => void decide('aceitar')}>
              {busy ? 'Salvando…' : 'Já apliquei: aceitar'}
            </Button>
            <Button variant="ghost" onClick={() => setMode('none')} disabled={busy}>
              Voltar
            </Button>
          </div>
        </Alert>
      )}
      {open && mode === 'reject' && (
        <ReasonForm
          label="Motivo da rejeição"
          hint="Obrigatório, mínimo 10 caracteres. A pessoa lê este texto."
          submitLabel="Confirmar rejeição"
          busy={busy}
          onSubmit={(r) => void decide('rejeitar', r)}
          onCancel={() => setMode('none')}
        />
      )}
    </article>
  );
}

export function CorrectionsQueue({ city, cityName }: { city: string; cityName?: string }) {
  const [status, setStatus] = useState<CorrectionStatus>('aberta');
  const q = useQueue<CorrectionItem, CorrectionStatus>(city, 'corrections', status, cityName);
  return (
    <div className="mc-stack">
      <div className="mc-cluster" role="group" aria-label="Filtrar correções por situação">
        {CORRECTION_TABS.map((t) => (
          <Chip key={t.status} pressed={status === t.status} onClick={() => setStatus(t.status)}>
            {t.label}
          </Chip>
        ))}
      </div>
      <Shell
        q={q as never}
        empty={
          status === 'aberta'
            ? 'Nenhuma correção esperando.'
            : 'Ainda não há correções nesta situação.'
        }
        render={(i: CorrectionItem) => (
          <CorrectionCard key={i.id} item={i} onDecided={() => void q.load()} />
        )}
      />
    </div>
  );
}

const REPORT_TABS: { status: ReportStatus; label: string }[] = [
  { status: 'aberta', label: 'Em análise' },
  { status: 'procedente', label: 'Procedentes' },
  { status: 'improcedente', label: 'Improcedentes' },
];

function ReportCard({ item, onDecided }: { item: ReportItem; onDecided: () => void }) {
  const open = item.status === 'aberta';
  const [mode, setMode] = useState<'none' | 'valid' | 'invalid'>('none');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suspend, setSuspend] = useState(item.priority);
  const already = item.business.status === 'suspenso';

  async function decide(decision: 'procedente' | 'improcedente', reason: string) {
    setBusy(true);
    setError(null);
    const r = await api('POST', `/v1/reports/${item.id}/decision`, {
      decision,
      reason,
      suspend: decision === 'procedente' && suspend && !already,
    });
    if (r.ok) return onDecided();
    setError(r.error?.message ?? 'Não foi possível decidir.');
    setBusy(false);
  }

  return (
    <article className="mc-card claim-card" aria-labelledby={`den-${item.id}`}>
      <div className="mc-cluster">
        <Badge tone={item.status === 'procedente' ? 'warning' : open ? 'info' : 'neutral'}>
          {REPORT_STATUS_LABEL[item.status]}
        </Badge>
        {item.priority && open && <Badge tone="warning">Prioridade</Badge>}
        {already && <Badge tone="neutral">Perfil fora do ar</Badge>}
        <span className="mc-small mc-muted">Enviada em {formatDateTime(item.createdAt)}</span>
      </div>
      <h3 id={`den-${item.id}`} className="mc-card__title">
        <a href={`/${item.business.city}/empresas/${item.business.slug}`}>{item.business.name}</a>
      </h3>
      <p>
        <strong>{REPORT_REASON_LABEL[item.reason] ?? item.reason}</strong>
        {item.openForBusiness > 1 && open ? (
          <span className="mc-small mc-muted">
            {' '}
            · {item.openForBusiness} denúncias abertas para esta empresa (cada uma precisa de
            conferência: quantidade não prova nada)
          </span>
        ) : null}
      </p>
      {item.details && <blockquote className="claim-message">{item.details}</blockquote>}
      {item.reporter && (
        <p className="mc-small">
          Quem denunciou: {item.reporter.name ? `${item.reporter.name} · ` : ''}
          {item.reporter.email}
        </p>
      )}
      {item.decisionReason && (
        <p className="mc-small">
          Decisão: {item.decisionReason}
          {item.suspended ? ' (perfil tirado do ar)' : ''}
        </p>
      )}
      {error && <Alert kind="erro">{error}</Alert>}
      {open && mode === 'none' && (
        <div className="mc-cluster">
          <a
            className="mc-btn mc-btn--secondary"
            href={`/conta/empresas/${item.business.city}/${item.business.slug}`}
          >
            Abrir o perfil
          </a>
          <Button onClick={() => setMode('valid')} disabled={busy}>
            Procedente…
          </Button>
          <Button variant="secondary" onClick={() => setMode('invalid')} disabled={busy}>
            Improcedente…
          </Button>
        </div>
      )}
      {open && mode === 'valid' && (
        <div className="mc-stack">
          {!already && (
            <label className="check">
              <input
                type="checkbox"
                checked={suspend}
                onChange={(e) => setSuspend(e.target.checked)}
              />{' '}
              Tirar o perfil do ar agora (some da busca em até 30 segundos)
            </label>
          )}
          <ReasonForm
            label="O que foi conferido"
            hint="Obrigatório, de 10 a 500 caracteres. Fica no histórico do perfil. Não escreva dados pessoais."
            submitLabel="Confirmar: procedente"
            busy={busy}
            onSubmit={(r) => void decide('procedente', r)}
            onCancel={() => setMode('none')}
          />
        </div>
      )}
      {open && mode === 'invalid' && (
        <ReasonForm
          label="Por que é improcedente"
          hint="Obrigatório, de 10 a 500 caracteres."
          submitLabel="Confirmar: improcedente"
          busy={busy}
          onSubmit={(r) => void decide('improcedente', r)}
          onCancel={() => setMode('none')}
        />
      )}
    </article>
  );
}

export function ReportsQueue({ city, cityName }: { city: string; cityName?: string }) {
  const [status, setStatus] = useState<ReportStatus>('aberta');
  const q = useQueue<ReportItem, ReportStatus>(city, 'reports', status, cityName);
  return (
    <div className="mc-stack">
      <div className="mc-cluster" role="group" aria-label="Filtrar denúncias por situação">
        {REPORT_TABS.map((t) => (
          <Chip key={t.status} pressed={status === t.status} onClick={() => setStatus(t.status)}>
            {t.label}
          </Chip>
        ))}
      </div>
      <Shell
        q={q as never}
        empty={
          status === 'aberta'
            ? 'Nenhuma denúncia esperando.'
            : 'Ainda não há denúncias nesta situação.'
        }
        render={(i: ReportItem) => (
          <ReportCard key={i.id} item={i} onDecided={() => void q.load()} />
        )}
      />
    </div>
  );
}

export function SuspendedList({ city }: { city: string }) {
  const [items, setItems] = useState<SuspendedItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await api<{ items: SuspendedItem[] }>(
      'GET',
      `/v1/cities/${city}/moderation/suspended`,
    );
    if (r.ok && r.data) {
      setError(null);
      setItems(r.data.items);
    } else setError(r.error?.message ?? 'Não foi possível carregar.');
  }, [city]);
  useEffect(() => {
    void load();
  }, [load]);
  if (error)
    return (
      <StateBlock
        kind="error"
        title="Não foi possível mostrar os perfis fora do ar"
        action={
          <Button variant="secondary" onClick={() => void load()}>
            Tentar de novo
          </Button>
        }
      >
        {error}
      </StateBlock>
    );
  if (!items) return <LoadingList count={1} label="Carregando perfis fora do ar" />;
  if (items.length === 0)
    return (
      <StateBlock kind="empty" title="Nenhum perfil fora do ar">
        Os perfis que a moderação tira do ar aparecem aqui, com o motivo.
      </StateBlock>
    );
  return (
    <ul className="history">
      {items.map((s) => (
        <li key={s.slug}>
          <strong>{s.name}</strong>
          <p className="mc-small">
            {s.since ? `Fora do ar desde ${formatDateTime(s.since)}. ` : ''}
            {s.reason ? `Motivo: ${s.reason}` : ''}
          </p>
          <a className="mc-btn mc-btn--secondary" href={`/conta/empresas/${s.city}/${s.slug}`}>
            Abrir para devolver ao ar
          </a>
        </li>
      ))}
    </ul>
  );
}

type Tab =
  | 'posse'
  | 'correcoes'
  | 'denuncias'
  | 'candidatos'
  | 'duplicidades'
  | 'fora'
  | 'numeros'
  | 'divulgar';
const TABS: { id: Tab; label: string; publicOnly: boolean }[] = [
  // Também em cidade em preparação: pedidos de inclusão (empresa cadastrada pelo dono) chegam antes de abrir (0022).
  { id: 'posse', label: 'Pedidos de posse', publicOnly: false },
  { id: 'correcoes', label: 'Correções', publicOnly: true },
  { id: 'denuncias', label: 'Denúncias', publicOnly: true },
  { id: 'candidatos', label: 'Candidatos', publicOnly: false },
  { id: 'duplicidades', label: 'Duplicidades', publicOnly: false },
  { id: 'fora', label: 'Perfis fora do ar', publicOnly: true },
  { id: 'numeros', label: 'Números', publicOnly: true },
  // Link e QR do guia e do Explorer 3D da cidade (cartaz, kit do comerciante, beta): já na preparação.
  { id: 'divulgar', label: 'Divulgar', publicOnly: false },
];

/**
 * Painel da moderação da cidade: uma aba por fila. Cidade em PREPARAÇÃO só tem candidatos e duplicidades (posse,
 * correções e denúncias dependem de perfil público).
 */
export function ModerationPanel({
  city,
  cityName,
  cityPublic = true,
  explorer = null,
}: {
  city: string;
  cityName?: string;
  cityPublic?: boolean;
  explorer?: string | null;
}) {
  const tabs = TABS.filter((t) => cityPublic || !t.publicOnly);
  const [tab, setTab] = useState<Tab>(cityPublic ? 'posse' : 'candidatos');
  return (
    <div className="mc-stack">
      <nav className="mc-cluster" aria-label="Filas da moderação">
        {tabs.map((t) => (
          <Chip key={t.id} pressed={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}
          </Chip>
        ))}
      </nav>
      {tab === 'posse' && <ModerationQueue city={city} cityName={cityName} />}
      {tab === 'correcoes' && <CorrectionsQueue city={city} cityName={cityName} />}
      {tab === 'denuncias' && <ReportsQueue city={city} cityName={cityName} />}
      {tab === 'candidatos' && <CandidatesQueue city={city} cityName={cityName} />}
      {tab === 'duplicidades' && <DuplicatesQueue city={city} cityName={cityName} />}
      {tab === 'fora' && <SuspendedList city={city} />}
      {tab === 'numeros' && <CityNumbers city={city} />}
      {tab === 'divulgar' && <CityShare city={city} cityName={cityName} explorer={explorer} />}
    </div>
  );
}
