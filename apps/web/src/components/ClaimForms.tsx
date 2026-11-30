'use client';

import {
  Alert,
  Badge,
  Button,
  Field,
  SelectField,
  StateBlock,
  TextAreaField,
  LoadingList,
} from '@mc360/ui';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, go } from '../lib/browser-api';
import {
  FILE_ACCEPT,
  MAX_FILES,
  RELATIONSHIP_LABEL,
  STATUS_LABEL,
  evidenceHref,
  formatBytes,
  formatDateTime,
  uploadEvidence,
  validateFile,
  type ClaimDetail,
  type ClaimItem,
} from '../lib/claims';

type Navigate = (path: string) => void;

const tone = (s: ClaimItem['status']) =>
  s === 'aprovada' ? 'success' : s === 'pendente' ? 'info' : 'neutral';

/** "Sou o dono desta empresa": pedido + documentos de prova. Só abre depois do login (o AccountGate cuida disso). */
export function ClaimForm({
  city,
  slug,
  businessName,
  navigate = go,
}: {
  city: string;
  slug: string;
  businessName: string;
  navigate?: Navigate;
}) {
  const [relationship, setRelationship] = useState('proprietario');
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [partial, setPartial] = useState<string | null>(null);

  function pick(list: FileList | null) {
    const chosen = Array.from(list ?? []);
    setFileError(
      chosen.length > MAX_FILES
        ? `Escolha no máximo ${MAX_FILES} arquivos.`
        : (chosen.map(validateFile).find((m) => m !== null) ?? null),
    );
    setFiles(chosen);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPartial(null);
    if (files.length === 0)
      return setFileError('Envie pelo menos um documento que comprove o seu vínculo.');
    if (fileError || files.length > MAX_FILES) return;
    setBusy(true);
    setProgress('Enviando o pedido…');
    const created = await api<{ id: string }>(
      'POST',
      `/v1/cities/${city}/businesses/${slug}/claims`,
      {
        relationship,
        ...(message.trim() ? { message: message.trim() } : {}),
      },
    );
    if (!created.ok || !created.data) {
      setError(created.error?.message ?? 'Não foi possível enviar o pedido.');
      setBusy(false);
      setProgress(null);
      return;
    }
    for (const [i, file] of files.entries()) {
      setProgress(`Enviando documento ${i + 1} de ${files.length}…`);
      const up = await uploadEvidence(created.data.id, file);
      if (!up.ok) {
        setPartial(
          `O pedido foi criado, mas o documento “${file.name}” não foi enviado: ${up.error?.message ?? 'erro'} Você pode enviá-lo de novo em “Meus pedidos”.`,
        );
        setBusy(false);
        setProgress(null);
        return;
      }
    }
    navigate('/conta/pedidos?novo=1');
  }

  return (
    <form onSubmit={submit} className="mc-stack form-narrow" aria-busy={busy}>
      <p className="lead">
        Para assumir o perfil de <strong>{businessName}</strong>, conte qual é o seu vínculo e envie
        documentos que o comprovem. Uma pessoa da nossa moderação confere e decide — saber o CNPJ da
        empresa não basta.
      </p>
      {error && <Alert kind="erro">{error}</Alert>}
      {partial && (
        <Alert kind="aviso">
          {partial} <a href="/conta/pedidos">Ir para Meus pedidos</a>
        </Alert>
      )}
      <SelectField
        label="Seu vínculo com a empresa"
        value={relationship}
        onChange={(e) => setRelationship(e.target.value)}
        options={Object.entries(RELATIONSHIP_LABEL).map(([value, label]) => ({ value, label }))}
      />
      <TextAreaField
        label="Mensagem para a moderação (opcional)"
        hint="Até 1000 caracteres. Não escreva senhas nem números de documentos aqui: use os arquivos."
        maxLength={1000}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      <Field
        label="Documentos de prova"
        type="file"
        multiple
        accept={FILE_ACCEPT}
        hint={`Pelo menos 1, no máximo ${MAX_FILES}; PDF, JPEG ou PNG de até 2 MB cada. Exemplo: o contrato social (ou a certidão de empresário individual) e um documento seu com foto.`}
        error={fileError ?? undefined}
        onChange={(e) => pick(e.target.files)}
      />
      <Alert kind="info" title="Como cuidamos dos seus documentos">
        Ficam cifrados, só você e a moderação da sua cidade conseguem abri-los, nunca aparecem no
        site e são apagados 90 dias depois da decisão.
      </Alert>
      <div className="mc-cluster">
        <Button type="submit" disabled={busy}>
          {busy ? (progress ?? 'Enviando…') : 'Enviar pedido'}
        </Button>
        <a href={`/${city}/empresas/${slug}`}>Voltar ao perfil</a>
      </div>
    </form>
  );
}

function ClaimCard({ claim, onChanged }: { claim: ClaimItem; onChanged: () => void }) {
  const [detail, setDetail] = useState<ClaimDetail | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = claim.status === 'pendente';

  const loadDetail = useCallback(async () => {
    const r = await api<ClaimDetail>('GET', `/v1/claims/${claim.id}`);
    if (r.ok && r.data) setDetail(r.data);
  }, [claim.id]);
  useEffect(() => {
    if (pending) void loadDetail();
  }, [pending, loadDetail]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!file) return setFileError('Escolha um arquivo.');
    setBusy(true);
    setError(null);
    const r = await uploadEvidence(claim.id, file);
    if (!r.ok) setError(r.error?.message ?? 'Não foi possível enviar o documento.');
    else {
      setFile(null);
      await loadDetail();
      onChanged();
    }
    setBusy(false);
  }

  async function cancel() {
    setBusy(true);
    const r = await api('POST', `/v1/claims/${claim.id}/cancel`);
    if (!r.ok) {
      setError(r.error?.message ?? 'Não foi possível cancelar.');
      setBusy(false);
      return;
    }
    onChanged();
  }

  const count = detail?.evidence.length ?? claim.evidenceCount;
  return (
    <article className="mc-card claim-card" aria-labelledby={`pedido-${claim.id}`}>
      <div className="mc-cluster">
        <Badge tone={tone(claim.status)}>{STATUS_LABEL[claim.status]}</Badge>
        <span className="mc-small mc-muted">Pedido de {formatDateTime(claim.createdAt)}</span>
      </div>
      <h3 id={`pedido-${claim.id}`} className="mc-card__title">
        {claim.business.public === false ? (
          claim.business.name
        ) : (
          <a href={`/${claim.business.city}/empresas/${claim.business.slug}`}>
            {claim.business.name}
          </a>
        )}
      </h3>
      {claim.kind === 'inclusao' && (
        <p className="mc-small">
          <Badge tone="info">Cadastro de empresa nova</Badge>{' '}
          {claim.business.public === false &&
            'O perfil só aparece no guia depois da aprovação (e da abertura da cidade).'}
        </p>
      )}
      <p className="mc-small">
        Vínculo informado: {RELATIONSHIP_LABEL[claim.relationship] ?? claim.relationship} ·
        Documentos enviados: {count}
      </p>
      {claim.status === 'aprovada' && (
        <Alert kind="sucesso" title="Você é responsável por esta empresa">
          {claim.decisionReason ?? 'A moderação confirmou o seu vínculo.'}
        </Alert>
      )}
      {claim.status === 'rejeitada' && (
        <Alert kind="aviso" title="O pedido não foi aprovado">
          {claim.decisionReason} Você pode fazer um novo pedido com documentos melhores.
        </Alert>
      )}
      {error && <Alert kind="erro">{error}</Alert>}
      {pending && (
        <div className="mc-stack">
          {detail && detail.evidence.length > 0 && (
            <ul className="evidence-list">
              {detail.evidence.map((ev) => (
                <li key={ev.id}>
                  <a href={evidenceHref(claim.id, ev.id)}>{ev.filename}</a>{' '}
                  <span className="mc-small mc-muted">({formatBytes(ev.sizeBytes)})</span>
                </li>
              ))}
            </ul>
          )}
          {count < MAX_FILES && (
            <form onSubmit={send} className="mc-stack">
              <Field
                label="Enviar mais um documento"
                type="file"
                accept={FILE_ACCEPT}
                error={fileError ?? undefined}
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  setFile(f);
                  setFileError(f ? validateFile(f) : null);
                }}
              />
              <div>
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={busy || !file || fileError !== null}
                >
                  Enviar documento
                </Button>
              </div>
            </form>
          )}
          {confirmCancel ? (
            <Alert kind="aviso" title="Cancelar este pedido?">
              Os documentos enviados serão apagados. Você pode fazer um novo pedido depois.
              <div className="mc-cluster">
                <Button variant="secondary" disabled={busy} onClick={cancel}>
                  Sim, cancelar o pedido
                </Button>
                <Button variant="ghost" onClick={() => setConfirmCancel(false)}>
                  Voltar
                </Button>
              </div>
            </Alert>
          ) : (
            <div>
              <Button variant="ghost" onClick={() => setConfirmCancel(true)}>
                Cancelar pedido
              </Button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export function MyClaims({ justCreated }: { justCreated?: boolean }) {
  const [items, setItems] = useState<ClaimItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await api<{ items: ClaimItem[] }>('GET', '/v1/me/claims');
    if (r.ok && r.data) setItems(r.data.items);
    else setError(r.error?.message ?? 'Não foi possível carregar seus pedidos.');
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (error)
    return (
      <StateBlock
        kind="error"
        title="Não foi possível carregar seus pedidos"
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
  if (!items) return <LoadingList count={2} label="Carregando seus pedidos" />;
  return (
    <div className="mc-stack">
      {justCreated && (
        <Alert kind="sucesso" title="Pedido enviado">
          A moderação vai analisar os seus documentos. Ainda não avisamos por e-mail: volte a esta
          página para ver a decisão.
        </Alert>
      )}
      {items.length === 0 ? (
        <StateBlock kind="empty" title="Você ainda não fez nenhum pedido">
          Para assumir o perfil de uma empresa, abra a página dela e escolha “Sou o dono desta
          empresa”.
        </StateBlock>
      ) : (
        items.map((c) => <ClaimCard key={c.id} claim={c} onChanged={() => void load()} />)
      )}
    </div>
  );
}
