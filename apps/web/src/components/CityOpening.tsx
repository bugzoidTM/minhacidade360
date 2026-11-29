'use client';

/**
 * Abertura da cidade (F1-06d) — só para o administrador (o banco confere `city.manage` com 2º fator). Prévia sem efeito,
 * confirmação com motivo e relatório do que foi ao ar; com a cidade no ar, "Tirar a cidade do ar" é a volta imediata.
 * Abrir uma cidade é decisão expressa da NUTEF: a tela lembra disso antes de confirmar.
 */
import { Alert, Badge, Button, LoadingList, TextAreaField } from '@mc360/ui';
import { useState, type FormEvent } from 'react';
import { api } from '../lib/browser-api';
import {
  OPEN_PROBLEM_LABEL,
  type OpeningPreview,
  type OpeningResult,
  type Overview,
} from '../lib/review';
import { MIN_REASON, ReasonForm } from './ReasonForm';

export function CityOpening({
  city,
  overview,
  onChanged,
}: {
  city: string;
  overview: Overview;
  onChanged: () => void;
}) {
  const isOpen = overview.city.public;
  const [preview, setPreview] = useState<OpeningPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<'none' | 'confirm' | 'close'>('none');
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OpeningResult | null>(null);
  const [closed, setClosed] = useState(false);

  async function loadPreview() {
    setLoading(true);
    setError(null);
    const r = await api<OpeningPreview>('GET', `/v1/cities/${city}/opening`);
    if (r.ok && r.data) {
      setPreview(r.data);
      setMode('confirm');
    } else setError(r.error?.message ?? 'Não foi possível calcular a prévia.');
    setLoading(false);
  }

  async function open(e: FormEvent) {
    e.preventDefault();
    if (reason.trim().length < MIN_REASON)
      return setReasonError(`Explique o motivo em pelo menos ${MIN_REASON} caracteres.`);
    setReasonError(undefined);
    setBusy(true);
    setError(null);
    const r = await api<OpeningResult>('POST', `/v1/cities/${city}/open`, {
      reason: reason.trim(),
    });
    if (r.ok && r.data) {
      setResult(r.data);
      setMode('none');
      setPreview(null);
      onChanged();
    } else setError(r.error?.message ?? 'Não foi possível abrir a cidade.');
    setBusy(false);
  }

  async function close(text: string) {
    setBusy(true);
    setError(null);
    const r = await api('POST', `/v1/cities/${city}/close`, { reason: text });
    if (r.ok) {
      setClosed(true);
      setResult(null);
      setMode('none');
      onChanged();
    } else setError(r.error?.message ?? 'Não foi possível tirar a cidade do ar.');
    setBusy(false);
  }

  return (
    <section className="mc-stack panel" aria-labelledby="abertura-cidade">
      <div className="mc-cluster">
        <h2 id="abertura-cidade">Abertura da cidade</h2>
        <Badge tone={isOpen ? 'success' : 'neutral'}>{isOpen ? 'No ar' : 'Fora do ar'}</Badge>
        <span className="mc-small mc-muted">Só administração</span>
      </div>
      {error && <Alert kind="erro">{error}</Alert>}
      {result && (
        <Alert kind="sucesso" title="Cidade aberta">
          {result.published === 1
            ? '1 perfil foi ao ar.'
            : `${result.published} perfis foram ao ar.`}
          {result.refused.length > 0 && (
            <>
              {' '}
              {result.refused.length} ficaram de fora e continuam aprovados aguardando correção:
              <ul>
                {result.refused.map((x) => (
                  <li key={x.slug}>
                    <a href={`/conta/empresas/${city}/${x.slug}`}>{x.name}</a> —{' '}
                    {OPEN_PROBLEM_LABEL[x.reason] ?? x.reason}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Alert>
      )}
      {closed && (
        <Alert kind="aviso" title="Cidade fora do ar">
          A cidade e todos os perfis dela sumiram do site e da busca. Reabrir devolve tudo.
        </Alert>
      )}

      {!isOpen && mode === 'none' && (
        <>
          <p className="mc-muted">
            Abrir publica, de uma vez, todos os perfis aprovados desta cidade. Os que não passarem
            nas regras de publicação ficam de fora e aparecem no relatório.
          </p>
          <div>
            <Button variant="secondary" onClick={() => void loadPreview()} disabled={loading}>
              {loading ? 'Calculando…' : 'Ver o que acontece ao abrir…'}
            </Button>
          </div>
          {loading && <LoadingList count={1} label="Calculando a prévia" />}
        </>
      )}

      {!isOpen && mode === 'confirm' && preview && (
        <form onSubmit={open} className="mc-stack" aria-busy={busy}>
          <dl className="facts">
            <dt>Aprovados</dt>
            <dd>{preview.approved}</dd>
            <dt>Vão ao ar</dt>
            <dd>{preview.ready}</dd>
            <dt>Ficam de fora</dt>
            <dd>{preview.problems.length}</dd>
            <dt>Ainda a revisar</dt>
            <dd>{preview.toReview} (não vão ao ar)</dd>
          </dl>
          {preview.problems.length > 0 && (
            <ul className="history">
              {preview.problems.map((p) => (
                <li key={p.slug}>
                  <a href={`/conta/empresas/${city}/${p.slug}`}>{p.name}</a>
                  <p className="mc-small">{OPEN_PROBLEM_LABEL[p.reason] ?? p.reason}</p>
                </li>
              ))}
            </ul>
          )}
          <Alert kind="aviso" title="Isto torna a cidade pública agora">
            Visitantes passam a ver a cidade e os {preview.ready} perfis na hora. Só confirme com o
            pedido expresso da NUTEF para abrir esta cidade.
          </Alert>
          <TextAreaField
            label="Motivo da abertura"
            hint={`Obrigatório, de ${MIN_REASON} a 500 caracteres. Fica na trilha de auditoria.`}
            maxLength={500}
            error={reasonError}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="mc-cluster">
            <Button type="submit" disabled={busy}>
              {busy
                ? 'Abrindo…'
                : `Abrir a cidade e publicar ${preview.ready} ${preview.ready === 1 ? 'perfil' : 'perfis'}`}
            </Button>
            <Button variant="ghost" onClick={() => setMode('none')} disabled={busy}>
              Voltar
            </Button>
          </div>
        </form>
      )}

      {isOpen && mode === 'none' && (
        <>
          <p className="mc-muted">
            Tirar a cidade do ar esconde a cidade e todos os perfis na hora, sem mudar nenhum
            perfil. Use em problema grave; reabrir devolve tudo.
          </p>
          <div>
            <Button variant="secondary" onClick={() => setMode('close')} disabled={busy}>
              Tirar a cidade do ar…
            </Button>
          </div>
        </>
      )}
      {isOpen && mode === 'close' && (
        <ReasonForm
          label="Motivo para tirar a cidade do ar"
          hint="Obrigatório, de 10 a 500 caracteres. Fica na trilha de auditoria."
          submitLabel="Confirmar: tirar a cidade do ar"
          busy={busy}
          onSubmit={(text) => void close(text)}
          onCancel={() => setMode('none')}
        />
      )}
    </section>
  );
}
