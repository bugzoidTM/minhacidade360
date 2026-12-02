'use client';

import {
  Alert,
  Badge,
  Button,
  Field,
  LoadingList,
  SelectField,
  StateBlock,
  TextAreaField,
} from '@mc360/ui';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/browser-api';
import { formatDateTime } from '../lib/claims';
import { CoreEditor } from './CoreEditor';
import { SharePanel } from './SharePanel';
import {
  CHANNELS,
  MAX_CONTACTS,
  MAX_DESCRIPTION,
  MAX_HOURS,
  WEEKDAYS,
  describeHistory,
  describeValue,
  type ContactChannel,
  type ContactRow,
  type HourRow,
  type ManageData,
} from '../lib/moderation';

const emptyContact = (): ContactRow => ({ channel: 'telefone', value: '', visibility: 'publica' });
const emptyHour = (): HourRow => ({ weekday: 1, opens: '08:00', closes: '18:00' });

/** Tirar do ar / devolver ao ar: só aparece para a moderação. */
function ModerationPanel({
  data,
  base,
  onChanged,
}: {
  data: ManageData;
  base: string;
  onChanged: () => void;
}) {
  const suspended = data.business.status === 'suspenso';
  const candidate = data.business.status === 'importado' || data.business.status === 'em_revisao';
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  async function run(e: FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 10)
      return setError('Explique o motivo em pelo menos 10 caracteres.');
    setBusy(true);
    setError(undefined);
    const r = await api('POST', `${base}/${suspended ? 'reopen' : 'suspend'}`, {
      reason: reason.trim(),
    });
    if (r.ok) {
      setReason('');
      setConfirm(false);
      onChanged();
    } else setError(r.error?.message ?? 'Não foi possível concluir.');
    setBusy(false);
  }

  if (candidate)
    return (
      <section className="mc-stack panel" aria-labelledby="mod-acao">
        <h2 id="mod-acao">Candidato a publicação</h2>
        <p className="mc-muted">
          Este perfil ainda não está no ar. Ajuste os dados aqui e decida (aprovar, arquivar ou
          suprimir) na fila de candidatos.
        </p>
        <div>
          <a className="mc-btn mc-btn--secondary" href={`/moderacao/${data.business.city.slug}`}>
            Abrir a fila de candidatos
          </a>
        </div>
      </section>
    );
  if (data.business.status === 'arquivado')
    return (
      <section className="mc-stack panel" aria-labelledby="mod-acao">
        <h2 id="mod-acao">Perfil arquivado</h2>
        <p className="mc-muted">Este perfil foi arquivado e não aparece em lugar nenhum do guia.</p>
      </section>
    );
  return (
    <section className="mc-stack panel" aria-labelledby="mod-acao">
      <h2 id="mod-acao">{suspended ? 'Perfil fora do ar' : 'Moderação'}</h2>
      {suspended ? (
        <Alert kind="aviso">
          Este perfil está suspenso: visitantes recebem “não encontrado” e ele não aparece na busca.
        </Alert>
      ) : (
        <p className="mc-muted">
          Tirar do ar some com o perfil da busca e das páginas públicas em até 30 segundos.
        </p>
      )}
      {confirm ? (
        <form onSubmit={run} className="mc-stack" aria-busy={busy}>
          <TextAreaField
            label={suspended ? 'Motivo para devolver ao ar' : 'Motivo para tirar do ar'}
            hint="Fica no histórico do perfil. De 10 a 500 caracteres. Não escreva dados pessoais."
            maxLength={500}
            required
            error={error}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="mc-cluster">
            <Button type="submit" disabled={busy}>
              {busy ? 'Salvando…' : suspended ? 'Devolver ao ar' : 'Tirar do ar'}
            </Button>
            <Button variant="ghost" onClick={() => setConfirm(false)} disabled={busy}>
              Voltar
            </Button>
          </div>
        </form>
      ) : (
        <div>
          <Button variant="secondary" onClick={() => setConfirm(true)}>
            {suspended ? 'Devolver ao ar…' : 'Tirar do ar…'}
          </Button>
        </div>
      )}
    </section>
  );
}

export function ProfileEditor({
  city,
  slug,
  explorer = null,
}: {
  city: string;
  slug: string;
  /** Caminho da empresa no Explorer 3D, quando ligado na cidade (lido no servidor). */
  explorer?: string | null;
}) {
  const base = `/v1/cities/${city}/businesses/${slug}`;
  const [data, setData] = useState<ManageData | null>(null);
  const [loadError, setLoadError] = useState<{ status: number; message: string } | null>(null);
  const [description, setDescription] = useState('');
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [hours, setHours] = useState<HourRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string[] | null>(null);

  const load = useCallback(async () => {
    const r = await api<ManageData>('GET', `${base}/manage`);
    if (!r.ok || !r.data)
      return setLoadError({
        status: r.status,
        message: r.error?.message ?? 'Não foi possível abrir o perfil.',
      });
    setLoadError(null);
    setData(r.data);
    setDescription(r.data.description ?? '');
    setContacts(r.data.contacts);
    setHours(r.data.hours);
  }, [base]);
  useEffect(() => {
    void load();
  }, [load]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(null);
    const r = await api<{ changed: string[] }>('POST', `${base}/profile`, {
      description: description.trim() === '' ? null : description,
      contacts: contacts.map((c) => ({ ...c, value: c.value.trim() })),
      hours,
    });
    if (r.ok && r.data) {
      setSaved(r.data.changed);
      await load();
    } else setError(r.error?.message ?? 'Não foi possível salvar.');
    setBusy(false);
  }

  if (loadError) {
    return loadError.status === 404 ? (
      <StateBlock kind="empty" title="Você não pode editar este perfil">
        Só o responsável pela empresa (depois de aprovado pela moderação) e a moderação da cidade
        editam. Para assumir o perfil, abra a página da empresa e escolha “Sou o dono desta
        empresa”.
      </StateBlock>
    ) : (
      <StateBlock
        kind="error"
        title="Não foi possível abrir o perfil"
        action={
          <Button variant="secondary" onClick={() => void load()}>
            Tentar de novo
          </Button>
        }
      >
        {loadError.message}
      </StateBlock>
    );
  }
  if (!data) return <LoadingList count={2} label="Carregando o perfil" />;

  const suspended = data.business.status === 'suspenso';
  const locked = suspended && data.access !== 'moderacao';
  const setContact = (i: number, patch: Partial<ContactRow>) =>
    setContacts((l) => l.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const setHour = (i: number, patch: Partial<HourRow>) =>
    setHours((l) => l.map((h, j) => (j === i ? { ...h, ...patch } : h)));

  return (
    <div className="mc-stack">
      <p className="lead">
        Você edita <strong>{data.business.name}</strong> como{' '}
        {data.access === 'moderacao' ? 'moderação da cidade' : 'responsável pelo perfil'}.{' '}
        {data.access === 'moderacao'
          ? 'Nome, categoria, endereço e pin ficam em “Dados cadastrais”, abaixo.'
          : 'Endereço, nome e categoria mudam por pedido de correção, para a moderação conferir o mapa.'}
      </p>
      {data.access === 'moderacao' && (
        <ModerationPanel data={data} base={base} onChanged={() => void load()} />
      )}
      {data.access === 'moderacao' && data.core && (
        <CoreEditor core={data.core} base={base} city={city} onSaved={() => void load()} />
      )}
      {locked && (
        <Alert kind="aviso" title="Perfil fora do ar">
          Este perfil foi suspenso pela moderação e não pode ser editado agora. Fale com o suporte.
        </Alert>
      )}
      {saved && (
        <Alert kind="sucesso" title={saved.length === 0 ? 'Nada mudou' : 'Perfil salvo'}>
          {saved.length === 0
            ? 'O conteúdo enviado é igual ao que já estava no perfil.'
            : 'A mudança aparece no perfil público em até 30 segundos e fica registrada no histórico abaixo.'}
        </Alert>
      )}
      {error && <Alert kind="erro">{error}</Alert>}
      {data.business.status === 'publicado' && (
        <SharePanel
          city={data.business.city.slug}
          slug={data.business.slug}
          name={data.business.name}
          explorer={explorer}
        />
      )}

      <form onSubmit={save} className="mc-stack form-wide" aria-busy={busy}>
        <TextAreaField
          label="Descrição"
          hint={`Só fatos: o que a empresa vende ou faz. Até ${MAX_DESCRIPTION} caracteres (${description.length}/${MAX_DESCRIPTION}).`}
          maxLength={MAX_DESCRIPTION}
          disabled={locked}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />

        <fieldset className="mc-stack fieldset" disabled={locked}>
          <legend>Contatos</legend>
          <p className="mc-small mc-muted">
            Só aparecem para o visitante os marcados como públicos. Os privados ficam visíveis a
            você e à moderação.
          </p>
          {contacts.length === 0 && <p className="mc-muted">Nenhum contato cadastrado.</p>}
          {contacts.map((c, i) => (
            <div key={i} className="row-edit" role="group" aria-label={`Contato ${i + 1}`}>
              <SelectField
                label="Tipo"
                value={c.channel}
                onChange={(e) => setContact(i, { channel: e.target.value as ContactChannel })}
                options={CHANNELS.map((x) => ({ value: x.value, label: x.label }))}
              />
              <Field
                label="Contato"
                maxLength={200}
                hint={CHANNELS.find((x) => x.value === c.channel)?.hint}
                value={c.value}
                onChange={(e) => setContact(i, { value: e.target.value })}
              />
              <label className="check">
                <input
                  type="checkbox"
                  checked={c.visibility === 'publica'}
                  onChange={(e) =>
                    setContact(i, { visibility: e.target.checked ? 'publica' : 'privada' })
                  }
                />{' '}
                Mostrar no perfil público
              </label>
              <Button
                variant="ghost"
                onClick={() => setContacts((l) => l.filter((_, j) => j !== i))}
              >
                Remover contato {i + 1}
              </Button>
            </div>
          ))}
          <div>
            <Button
              variant="secondary"
              disabled={contacts.length >= MAX_CONTACTS}
              onClick={() => setContacts((l) => [...l, emptyContact()])}
            >
              Adicionar contato
            </Button>
          </div>
        </fieldset>

        <fieldset className="mc-stack fieldset" disabled={locked}>
          <legend>Horário de funcionamento</legend>
          <p className="mc-small mc-muted">
            Um intervalo por linha. Para fechar para o almoço, cadastre dois intervalos no mesmo
            dia. Dia sem linha = sem horário informado.
          </p>
          {hours.length === 0 && <p className="mc-muted">Nenhum horário cadastrado.</p>}
          {hours.map((h, i) => (
            <div key={i} className="row-edit" role="group" aria-label={`Horário ${i + 1}`}>
              <SelectField
                label="Dia"
                value={String(h.weekday)}
                onChange={(e) => setHour(i, { weekday: Number(e.target.value) })}
                options={WEEKDAYS.map((d, n) => ({ value: String(n), label: d }))}
              />
              <Field
                label="Abre"
                type="time"
                value={h.opens}
                onChange={(e) => setHour(i, { opens: e.target.value })}
              />
              <Field
                label="Fecha"
                type="time"
                value={h.closes}
                onChange={(e) => setHour(i, { closes: e.target.value })}
              />
              <Button variant="ghost" onClick={() => setHours((l) => l.filter((_, j) => j !== i))}>
                Remover horário {i + 1}
              </Button>
            </div>
          ))}
          <div>
            <Button
              variant="secondary"
              disabled={hours.length >= MAX_HOURS}
              onClick={() => setHours((l) => [...l, emptyHour()])}
            >
              Adicionar horário
            </Button>
          </div>
        </fieldset>

        <div className="mc-cluster">
          <Button type="submit" disabled={busy || locked}>
            {busy ? 'Salvando…' : 'Salvar alterações'}
          </Button>
          <a href={`/${city}/empresas/${slug}`}>Ver o perfil público</a>
        </div>
      </form>

      <section className="mc-stack" aria-labelledby="historico">
        <h2 id="historico">Histórico de mudanças</h2>
        {data.history.length === 0 ? (
          <p className="mc-muted">Ainda não há mudanças registradas.</p>
        ) : (
          <ul className="history">
            {data.history.map((h, i) => (
              <li key={`${h.at}-${i}`}>
                <div className="mc-cluster">
                  <Badge
                    tone={
                      h.kind === 'suspensao'
                        ? 'warning'
                        : h.kind === 'reabertura'
                          ? 'success'
                          : 'neutral'
                    }
                  >
                    {formatDateTime(h.at)}
                  </Badge>
                  <strong>{describeHistory(h)}</strong>
                </div>
                {h.reason && <p className="mc-small">Motivo: {h.reason}</p>}
                {h.kind === 'edicao' && (
                  <p className="mc-small mc-muted">
                    De: {describeValue(h.field, h.old)} <br />
                    Para: {describeValue(h.field, h.new)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
