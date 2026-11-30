'use client';

import { Alert, Badge, Button, Chip, StateBlock, LoadingList, TextAreaField } from '@mc360/ui';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/browser-api';
import {
  RELATIONSHIP_LABEL,
  STATUS_LABEL,
  evidenceHref,
  formatBytes,
  formatDateTime,
  type ClaimDetail,
  type ClaimItem,
  type ClaimStatus,
} from '../lib/claims';

const TABS: { status: ClaimStatus; label: string }[] = [
  { status: 'pendente', label: 'Em análise' },
  { status: 'aprovada', label: 'Aprovados' },
  { status: 'rejeitada', label: 'Rejeitados' },
];
const MIN_REASON = 10;

function ReviewCard({ claim, onDecided }: { claim: ClaimItem; onDecided: () => void }) {
  const pending = claim.status === 'pendente';
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<ClaimDetail | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !detail) {
      const r = await api<ClaimDetail>('GET', `/v1/claims/${claim.id}`);
      if (r.ok && r.data) setDetail(r.data);
      else setError(r.error?.message ?? 'Não foi possível abrir os documentos.');
    }
  }

  async function approve() {
    setBusy(true);
    setError(null);
    const r = await api('POST', `/v1/claims/${claim.id}/decision`, { decision: 'aprovar' });
    if (r.ok) return onDecided();
    setError(r.error?.message ?? 'Não foi possível aprovar.');
    setBusy(false);
  }

  async function reject(e: FormEvent) {
    e.preventDefault();
    if (reason.trim().length < MIN_REASON) {
      return setReasonError(
        `Explique o motivo em pelo menos ${MIN_REASON} caracteres: o solicitante vai ler.`,
      );
    }
    setReasonError(undefined);
    setBusy(true);
    setError(null);
    const r = await api('POST', `/v1/claims/${claim.id}/decision`, {
      decision: 'rejeitar',
      reason: reason.trim(),
    });
    if (r.ok) return onDecided();
    setError(r.error?.message ?? 'Não foi possível rejeitar.');
    setBusy(false);
  }

  const evidence = detail?.evidence ?? [];
  return (
    <article className="mc-card claim-card" aria-labelledby={`mod-${claim.id}`}>
      <div className="mc-cluster">
        <Badge
          tone={
            claim.status === 'aprovada'
              ? 'success'
              : claim.status === 'pendente'
                ? 'info'
                : 'neutral'
          }
        >
          {STATUS_LABEL[claim.status]}
        </Badge>
        <span className="mc-small mc-muted">Pedido de {formatDateTime(claim.createdAt)}</span>
      </div>
      <h3 id={`mod-${claim.id}`} className="mc-card__title">
        <a
          href={
            claim.business.public === false
              ? `/conta/empresas/${claim.business.city}/${claim.business.slug}`
              : `/${claim.business.city}/empresas/${claim.business.slug}`
          }
        >
          {claim.business.name}
        </a>
      </h3>
      {claim.kind === 'inclusao' && (
        <p className="mc-small">
          <Badge tone="info">Empresa nova, cadastrada pelo dono</Badge> Aprovar também aprova o
          perfil para o guia; rejeitar arquiva o cadastro. Confira os dados pelo nome acima.
        </p>
      )}
      <p className="mc-small">
        {claim.requester ? (
          <>
            Quem pediu: {claim.requester.name ? `${claim.requester.name} · ` : ''}
            {claim.requester.email}
          </>
        ) : null}
        <br />
        Vínculo informado: {RELATIONSHIP_LABEL[claim.relationship] ?? claim.relationship} ·
        Documentos: {claim.evidenceCount}
      </p>
      {claim.message && <blockquote className="claim-message">{claim.message}</blockquote>}
      {claim.decisionReason && (
        <p className="mc-small">Motivo registrado: {claim.decisionReason}</p>
      )}
      {error && <Alert kind="erro">{error}</Alert>}

      <div className="mc-cluster">
        <Button variant="secondary" onClick={toggle} aria-expanded={open}>
          {open ? 'Ocultar documentos' : 'Ver documentos'}
        </Button>
      </div>
      {open && (
        <div className="mc-stack">
          {evidence.length === 0 ? (
            <p className="mc-muted">{detail ? 'Nenhum documento enviado.' : 'Carregando…'}</p>
          ) : (
            <ul className="evidence-list">
              {evidence.map((ev) => (
                <li key={ev.id}>
                  <a href={evidenceHref(claim.id, ev.id)}>{ev.filename}</a>{' '}
                  <span className="mc-small mc-muted">
                    ({formatBytes(ev.sizeBytes)} · baixa como anexo)
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {pending && !rejecting && (
        <div className="mc-cluster">
          <Button
            onClick={approve}
            disabled={busy}
            unavailableReason={
              claim.evidenceCount === 0
                ? 'Só dá para aprovar com pelo menos um documento enviado.'
                : undefined
            }
          >
            Aprovar
          </Button>
          <Button variant="secondary" onClick={() => setRejecting(true)} disabled={busy}>
            Rejeitar…
          </Button>
        </div>
      )}
      {pending && rejecting && (
        <form onSubmit={reject} className="mc-stack" aria-busy={busy}>
          <TextAreaField
            label="Motivo da rejeição"
            hint={`Obrigatório, mínimo ${MIN_REASON} caracteres. O solicitante vê este texto.`}
            maxLength={500}
            required
            error={reasonError}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="mc-cluster">
            <Button type="submit" disabled={busy}>
              {busy ? 'Salvando…' : 'Confirmar rejeição'}
            </Button>
            <Button variant="ghost" onClick={() => setRejecting(false)} disabled={busy}>
              Voltar
            </Button>
          </div>
        </form>
      )}
    </article>
  );
}

/** Fila da moderação de uma cidade. Quem pode decidir é o banco; aqui só se mostra o que a API entrega. */
export function ModerationQueue({ city, cityName }: { city: string; cityName?: string }) {
  const [status, setStatus] = useState<ClaimStatus>('pendente');
  const [items, setItems] = useState<ClaimItem[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  const load = useCallback(
    async (after?: string) => {
      const q = new URLSearchParams({ status, limit: '20', ...(after ? { cursor: after } : {}) });
      const r = await api<{ items: ClaimItem[]; nextCursor: string | null }>(
        'GET',
        `/v1/cities/${city}/claims?${q}`,
      );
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
    [city, cityName, status],
  );

  useEffect(() => {
    setItems(null);
    void load();
  }, [load]);

  return (
    <div className="mc-stack">
      <div className="mc-cluster" role="group" aria-label="Filtrar por situação">
        {TABS.map((t) => (
          <Chip key={t.status} pressed={status === t.status} onClick={() => setStatus(t.status)}>
            {t.label}
          </Chip>
        ))}
      </div>
      {error ? (
        <StateBlock
          kind="error"
          title="Não foi possível mostrar a fila"
          action={
            <Button
              variant="secondary"
              onClick={() => {
                setError(null);
                setItems(null);
                void load();
              }}
            >
              Tentar de novo
            </Button>
          }
        >
          {error}
        </StateBlock>
      ) : !items ? (
        <LoadingList count={2} label="Carregando a fila" />
      ) : items.length === 0 ? (
        <StateBlock
          kind="empty"
          title={status === 'pendente' ? 'Nenhum pedido esperando' : 'Nada por aqui'}
        >
          {status === 'pendente'
            ? 'Quando alguém pedir para assumir uma empresa, o pedido aparece aqui.'
            : 'Ainda não há pedidos nesta situação.'}
        </StateBlock>
      ) : (
        <>
          {items.map((c) => (
            <ReviewCard key={c.id} claim={c} onDecided={() => void load()} />
          ))}
          {cursor && (
            <div>
              <Button
                variant="secondary"
                disabled={more}
                onClick={async () => {
                  setMore(true);
                  await load(cursor);
                  setMore(false);
                }}
              >
                {more ? 'Carregando…' : 'Mostrar mais'}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
