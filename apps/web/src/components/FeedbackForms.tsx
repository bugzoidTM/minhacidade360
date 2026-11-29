'use client';

import {
  Alert,
  Badge,
  Button,
  LoadingList,
  SelectField,
  StateBlock,
  TextAreaField,
} from '@mc360/ui';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/browser-api';
import { formatDateTime } from '../lib/claims';
import {
  CORRECTION_STATUS_LABEL,
  FIELD_LABEL,
  REPORT_REASONS,
  REPORT_REASON_LABEL,
  REPORT_STATUS_LABEL,
  type CorrectionItem,
  type ReportItem,
} from '../lib/moderation';

type Navigate = (path: string) => void;

/** "Sugerir uma correção": qualquer pessoa autenticada; a moderação decide. */
export function CorrectionForm({
  city,
  slug,
  businessName,
}: {
  city: string;
  slug: string;
  businessName: string;
}) {
  const [field, setField] = useState('endereco');
  const [proposed, setProposed] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await api('POST', `/v1/cities/${city}/businesses/${slug}/corrections`, {
      field,
      proposed: proposed.trim(),
      ...(note.trim() ? { note: note.trim() } : {}),
    });
    if (r.ok) setDone(true);
    else setError(r.error?.message ?? 'Não foi possível enviar a correção.');
    setBusy(false);
  }

  if (done) {
    return (
      <div className="mc-stack form-narrow">
        <Alert kind="sucesso" title="Correção enviada">
          A moderação vai conferir. Ainda não avisamos por e-mail: acompanhe em{' '}
          <a href="/conta/pedidos">Meus pedidos</a>.
        </Alert>
        <a href={`/${city}/empresas/${slug}`}>Voltar ao perfil</a>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="mc-stack form-narrow" aria-busy={busy}>
      <p className="lead">
        Viu algo errado ou desatualizado em <strong>{businessName}</strong>? Conte o que mudou. Uma
        pessoa da moderação confere e atualiza o perfil.
      </p>
      {error && <Alert kind="erro">{error}</Alert>}
      <SelectField
        label="O que precisa de correção?"
        value={field}
        onChange={(e) => setField(e.target.value)}
        options={Object.entries(FIELD_LABEL).map(([value, label]) => ({ value, label }))}
      />
      <TextAreaField
        label="Como deveria ser?"
        hint="De 3 a 500 caracteres. Escreva o dado correto (ex.: o endereço novo, o telefone certo)."
        required
        minLength={3}
        maxLength={500}
        value={proposed}
        onChange={(e) => setProposed(e.target.value)}
      />
      <TextAreaField
        label="Como você sabe? (opcional)"
        hint="Ex.: “passei lá hoje” ou o endereço de uma página oficial. Não envie documentos pessoais."
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="mc-cluster">
        <Button type="submit" disabled={busy}>
          {busy ? 'Enviando…' : 'Enviar correção'}
        </Button>
        <a href={`/${city}/empresas/${slug}`}>Voltar ao perfil</a>
      </div>
      <p className="mc-small mc-muted">
        Seu nome e e-mail ficam visíveis só para a moderação. Se você é o responsável pela empresa,
        edite o perfil direto em Minha conta.
      </p>
    </form>
  );
}

/** "Denunciar": motivo da lista + explicação. Nada some do ar sozinho: a moderação decide. */
export function ReportForm({
  city,
  slug,
  businessName,
}: {
  city: string;
  slug: string;
  businessName: string;
}) {
  const [reason, setReason] = useState('empresa_inexistente');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const chosen = REPORT_REASONS.find((r) => r.value === reason);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await api('POST', `/v1/cities/${city}/businesses/${slug}/reports`, {
      reason,
      ...(details.trim() ? { details: details.trim() } : {}),
    });
    if (r.ok) setDone(true);
    else setError(r.error?.message ?? 'Não foi possível enviar a denúncia.');
    setBusy(false);
  }

  if (done) {
    return (
      <div className="mc-stack form-narrow">
        <Alert kind="sucesso" title="Denúncia recebida">
          A moderação vai analisar. Ainda não avisamos por e-mail: acompanhe a situação em{' '}
          <a href="/conta/pedidos">Meus pedidos</a>.
        </Alert>
        <a href={`/${city}/empresas/${slug}`}>Voltar ao perfil</a>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="mc-stack form-narrow" aria-busy={busy}>
      <p className="lead">
        Use a denúncia para algo grave em <strong>{businessName}</strong>. Para um dado errado ou
        desatualizado, prefira{' '}
        <a href={`/${city}/empresas/${slug}/corrigir`}>sugerir uma correção</a>.
      </p>
      {error && <Alert kind="erro">{error}</Alert>}
      <SelectField
        label="Qual o problema?"
        value={reason}
        hint={chosen?.hint}
        onChange={(e) => setReason(e.target.value)}
        options={REPORT_REASONS.map((r) => ({ value: r.value, label: r.label }))}
      />
      <TextAreaField
        label={reason === 'outro' ? 'Explique o que aconteceu' : 'Detalhes (opcional)'}
        hint="Até 500 caracteres. Não cole documentos nem dados de terceiros."
        required={reason === 'outro'}
        maxLength={500}
        value={details}
        onChange={(e) => setDetails(e.target.value)}
      />
      <div className="mc-cluster">
        <Button type="submit" disabled={busy}>
          {busy ? 'Enviando…' : 'Enviar denúncia'}
        </Button>
        <a href={`/${city}/empresas/${slug}`}>Voltar ao perfil</a>
      </div>
      <p className="mc-small mc-muted">
        Denúncia sem fundamento prejudica uma empresa de verdade: a moderação confere cada caso
        antes de qualquer decisão. Seu nome e e-mail ficam visíveis só para ela.
      </p>
    </form>
  );
}

/** Minhas correções e denúncias (na tela "Meus pedidos"). */
export function MyFeedback({ navigate }: { navigate?: Navigate }) {
  void navigate;
  const [corrections, setCorrections] = useState<CorrectionItem[] | null>(null);
  const [reports, setReports] = useState<ReportItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [c, r] = await Promise.all([
      api<{ items: CorrectionItem[] }>('GET', '/v1/me/corrections'),
      api<{ items: ReportItem[] }>('GET', '/v1/me/reports'),
    ]);
    if (c.ok && c.data && r.ok && r.data) {
      setCorrections(c.data.items);
      setReports(r.data.items);
    } else setError(c.error?.message ?? r.error?.message ?? 'Não foi possível carregar.');
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function cancel(id: string) {
    setBusy(id);
    const r = await api('POST', `/v1/corrections/${id}/cancel`);
    if (!r.ok) setError(r.error?.message ?? 'Não foi possível cancelar.');
    await load();
    setBusy(null);
  }

  if (error)
    return (
      <StateBlock
        kind="error"
        title="Não foi possível carregar suas correções e denúncias"
        action={
          <Button
            variant="secondary"
            onClick={() => {
              setError(null);
              void load();
            }}
          >
            Tentar de novo
          </Button>
        }
      >
        {error}
      </StateBlock>
    );
  if (!corrections || !reports)
    return <LoadingList count={1} label="Carregando suas correções e denúncias" />;
  if (corrections.length === 0 && reports.length === 0) return null;

  return (
    <div className="mc-stack">
      {corrections.length > 0 && (
        <section className="mc-stack" aria-labelledby="minhas-correcoes">
          <h2 id="minhas-correcoes">Minhas correções</h2>
          {corrections.map((c) => (
            <article
              key={c.id}
              className="mc-card claim-card"
              aria-label={`Correção em ${c.business.name}`}
            >
              <div className="mc-cluster">
                <Badge
                  tone={
                    c.status === 'aceita' ? 'success' : c.status === 'aberta' ? 'info' : 'neutral'
                  }
                >
                  {CORRECTION_STATUS_LABEL[c.status]}
                </Badge>
                <span className="mc-small mc-muted">Enviada em {formatDateTime(c.createdAt)}</span>
              </div>
              <h3 className="mc-card__title">
                <a href={`/${c.business.city}/empresas/${c.business.slug}`}>{c.business.name}</a>
              </h3>
              <p className="mc-small">
                {FIELD_LABEL[c.field] ?? c.field}: {c.proposed}
              </p>
              {c.status === 'rejeitada' && c.decisionReason && (
                <Alert kind="aviso" title="Correção não aceita">
                  {c.decisionReason}
                </Alert>
              )}
              {c.status === 'aceita' && (
                <Alert kind="sucesso">A moderação conferiu e atualizou o perfil. Obrigado.</Alert>
              )}
              {c.status === 'aberta' && (
                <div>
                  <Button
                    variant="ghost"
                    disabled={busy === c.id}
                    onClick={() => void cancel(c.id)}
                  >
                    Cancelar correção
                  </Button>
                </div>
              )}
            </article>
          ))}
        </section>
      )}
      {reports.length > 0 && (
        <section className="mc-stack" aria-labelledby="minhas-denuncias">
          <h2 id="minhas-denuncias">Minhas denúncias</h2>
          {reports.map((r) => (
            <article
              key={r.id}
              className="mc-card claim-card"
              aria-label={`Denúncia sobre ${r.business.name}`}
            >
              <div className="mc-cluster">
                <Badge tone={r.status === 'aberta' ? 'info' : 'neutral'}>
                  {REPORT_STATUS_LABEL[r.status]}
                </Badge>
                <span className="mc-small mc-muted">Enviada em {formatDateTime(r.createdAt)}</span>
              </div>
              <h3 className="mc-card__title">{r.business.name}</h3>
              <p className="mc-small">Motivo: {REPORT_REASON_LABEL[r.reason] ?? r.reason}</p>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
