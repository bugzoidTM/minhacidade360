'use client';

import {
  Alert,
  Badge,
  Button,
  Chip,
  Field,
  LoadingList,
  SelectField,
  StateBlock,
  TextAreaField,
} from '@mc360/ui';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/browser-api';
import { formatDateTime } from '../lib/claims';
import {
  BUSINESS_STATUS_LABEL,
  CONFIDENCE_LABEL,
  DUPLICATE_STATUS_LABEL,
  GEO_LEVEL_LABEL,
  OFFICIAL_SOURCE_LABEL,
  PUBLIC_SERVICE_LABEL,
  publicServiceLabel,
  SENSITIVE_FLAGS,
  SUPPRESSIONS,
  addressLine,
  flagLabel,
  formatCnpj,
  hasAddress,
  quickRows,
  reasonLabel,
  scoreLabel,
  type CandidateFilter,
  type CandidateItem,
  type CoreData,
  type QuickField,
  type QuickRow,
  type DuplicateItem,
  type DuplicateSide,
  type DuplicateStatus,
  type Overview,
  type QueueEnrichment,
  type QueueItem,
} from '../lib/review';
import { CityOpening } from './CityOpening';
import { MIN_REASON, ReasonForm } from './ReasonForm';

type Page<T> = { items: T[]; nextCursor: string | null };

const noAccess = (status: number, message: string | undefined, cityName?: string) =>
  status === 403 || status === 404
    ? `Você não tem acesso à moderação${cityName ? ` de ${cityName}` : ' desta cidade'}.`
    : (message ?? 'Não foi possível carregar a fila.');

/** Visão geral da cidade para a moderação (inclui cidade em preparação). */
export function useOverview(city: string) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const load = useCallback(async () => {
    const r = await api<Overview>('GET', `/v1/cities/${city}/moderation/overview`);
    if (r.ok && r.data) {
      setError(null);
      setOverview(r.data);
    } else setError({ status: r.status, message: r.error?.message ?? 'Falha ao carregar.' });
  }, [city]);
  useEffect(() => {
    void load();
  }, [load]);
  return { overview, error, reload: load };
}

// =====================================================================================================
// Candidatos
// =====================================================================================================

/** Campos que a API diz ter mudado numa aprovação com sugestões. */
const APPLIED_LABEL: Record<string, string> = {
  nome: 'nome',
  categoria: 'categoria',
  endereco: 'endereço',
  localizacao: 'pin aproximado',
};

/** Linha do enriquecimento no cartão: nota, lista curta, atendimento, verificação e o que há para conferir. */
function EnrichmentLine({ e }: { e: QueueEnrichment }) {
  const sugere = [
    e.suggests.name && 'nome com acentos',
    e.suggests.category && 'outra categoria',
    e.suggests.location &&
      `local (${GEO_LEVEL_LABEL[e.suggests.location.level] ?? e.suggests.location.level}, ${
        CONFIDENCE_LABEL[e.suggests.location.confidence] ?? e.suggests.location.confidence
      })`,
  ].filter(Boolean);
  return (
    <div className="mc-stack enrichment-line">
      <div className="mc-cluster">
        <Badge tone="info">{`Prioridade ${e.priority}/100`}</Badge>
        {e.shortlistRank !== null && (
          <Badge tone="success">{`Lista curta: nº ${e.shortlistRank}`}</Badge>
        )}
        <Badge tone={e.publicService === 'sem_atendimento' ? 'warning' : 'neutral'}>
          {publicServiceLabel(e.publicService)}
        </Badge>
        {e.verifiedBy && (
          <Badge tone="success">
            {`Verificado: ${OFFICIAL_SOURCE_LABEL[e.verifiedBy] ?? e.verifiedBy}`}
          </Badge>
        )}
      </div>
      {sugere.length > 0 && (
        <p className="mc-small mc-muted">
          Sugestões (aplique junto em “Aprovar…” ou confira em “Editar dados”): {sugere.join(' · ')}
          .
        </p>
      )}
    </div>
  );
}

function CandidateCard({
  item,
  city,
  cityPublic,
  onDecided,
}: {
  item: CandidateItem & { enrichment?: QueueEnrichment | null };
  city: string;
  cityPublic: boolean;
  onDecided: (message: string) => void;
}) {
  const sensitive = item.flags.some((f) => SENSITIVE_FLAGS.has(f));
  const canPublishAddress = hasAddress(item.address);
  const [mode, setMode] = useState<'none' | 'approve' | 'archive' | 'suppress'>('none');
  // Endereço público por padrão só quando existe e nada indica pessoa física.
  const [publishAddress, setPublishAddress] = useState(canPublishAddress && !sensitive);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | undefined>();
  const [suppression, setSuppression] = useState('residencial');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const approved = item.approvedAt !== null;
  const editHref = `/conta/empresas/${city}/${item.slug}`;
  // Aprovação com sugestões: as sugestões (com o valor atual e o sugerido) chegam ao abrir "Aprovar…".
  const [quick, setQuick] = useState<QuickRow[] | null>(null);
  const [apply, setApply] = useState<Set<QuickField>>(new Set());
  useEffect(() => {
    if (mode !== 'approve' || !item.enrichment || quick !== null) return;
    let alive = true;
    void api<{ core?: CoreData }>('GET', `/v1/cities/${city}/businesses/${item.slug}/manage`).then(
      (r) => {
        if (!alive) return;
        const rows = r.ok && r.data?.core ? quickRows(r.data.core) : [];
        setQuick(rows);
        setApply(new Set(rows.filter((x) => x.preselected).map((x) => x.field)));
      },
    );
    return () => {
      alive = false;
    };
  }, [mode, item.enrichment, item.slug, city, quick]);
  const toggle = (f: QuickField, on: boolean) =>
    setApply((prev) => {
      const next = new Set(prev);
      if (on) next.add(f);
      else next.delete(f);
      return next;
    });

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const r = await api<{ status: string; applied?: string[] }>(
      'POST',
      `/v1/cities/${city}/businesses/${item.slug}/review`,
      body,
    );
    if (r.ok && r.data) {
      const extra =
        r.data.applied && r.data.applied.length > 0
          ? ` Sugestões aplicadas: ${r.data.applied.map((f) => APPLIED_LABEL[f] ?? f).join(', ')}.`
          : '';
      const msg =
        r.data.status === 'publicado'
          ? `${item.name} está no ar.${extra}`
          : r.data.status === 'em_revisao'
            ? `${item.name} foi aprovado e entra no ar quando a cidade abrir.${extra}`
            : `${item.name} foi arquivado.`;
      return onDecided(msg);
    }
    setError(r.error?.message ?? 'Não foi possível decidir.');
    setBusy(false);
  }

  function approve(e: FormEvent) {
    e.preventDefault();
    const n = note.trim();
    if (publishAddress && sensitive && n.length < MIN_REASON) {
      return setNoteError(
        `Explique o que foi conferido (pelo menos ${MIN_REASON} caracteres): o cadastro pode ser de pessoa física.`,
      );
    }
    setNoteError(undefined);
    const fields = (quick ?? []).map((x) => x.field).filter((f) => apply.has(f));
    void send({
      decision: 'aprovar',
      publishAddress,
      ...(n ? { reason: n } : {}),
      ...(fields.length > 0 ? { apply: fields } : {}),
    });
  }

  const emptyProfile = !(publishAddress && canPublishAddress) && item.publicContacts === 0;
  return (
    <article className="mc-card claim-card" aria-labelledby={`cand-${item.id}`}>
      <div className="mc-cluster">
        <Badge tone={approved ? 'success' : 'info'}>
          {approved
            ? 'Aprovado, aguardando a cidade'
            : (BUSINESS_STATUS_LABEL[item.status] ?? item.status)}
        </Badge>
        {item.openDuplicates > 0 && (
          <Badge tone="warning">
            {item.openDuplicates === 1
              ? '1 suspeita de duplicidade'
              : `${item.openDuplicates} suspeitas de duplicidade`}
          </Badge>
        )}
        {item.suppressed && <Badge tone="neutral">Suprimido</Badge>}
        <span className="mc-small mc-muted">Importado em {formatDateTime(item.createdAt)}</span>
      </div>
      <h3 id={`cand-${item.id}`} className="mc-card__title">
        {item.name}
      </h3>
      {item.enrichment && <EnrichmentLine e={item.enrichment} />}
      <dl className="facts">
        <dt>Categoria</dt>
        <dd>{item.category?.name ?? 'Sem categoria'}</dd>
        <dt>Endereço</dt>
        <dd>
          {addressLine(item.address)}
          {item.address && item.address.visibility === 'privada' ? ' (privado)' : ''}
        </dd>
        <dt>Contatos</dt>
        <dd>
          {item.publicContacts} público(s) · {item.privateContacts} privado(s)
        </dd>
        <dt>Pin no mapa</dt>
        <dd>{item.hasPin ? 'Tem pin' : 'Sem pin (aparece só na lista)'}</dd>
        {item.cnpj && (
          <>
            <dt>CNPJ</dt>
            <dd>{formatCnpj(item.cnpj)}</dd>
          </>
        )}
      </dl>
      {item.flags.length > 0 && (
        <ul className="mc-cluster flag-list" aria-label="Sinais do importador">
          {item.flags.map((f) => (
            <li key={f}>
              <Badge tone={SENSITIVE_FLAGS.has(f) ? 'warning' : 'neutral'}>{flagLabel(f)}</Badge>
            </li>
          ))}
        </ul>
      )}
      {error && <Alert kind="erro">{error}</Alert>}

      {mode === 'none' && (
        <div className="mc-cluster">
          <a className="mc-btn mc-btn--secondary" href={editHref}>
            Editar dados
          </a>
          {!(approved && !cityPublic) && (
            <Button onClick={() => setMode('approve')} disabled={busy}>
              {cityPublic ? 'Aprovar e publicar…' : 'Aprovar…'}
            </Button>
          )}
          <Button variant="secondary" onClick={() => setMode('archive')} disabled={busy}>
            Arquivar…
          </Button>
          <Button variant="ghost" onClick={() => setMode('suppress')} disabled={busy}>
            Suprimir…
          </Button>
        </div>
      )}

      {mode === 'approve' && (
        <form onSubmit={approve} className="mc-stack" aria-busy={busy}>
          {!cityPublic && (
            <p className="mc-small mc-muted">
              A cidade ainda não abriu: o perfil fica aprovado e só entra no ar quando a cidade for
              aberta.
            </p>
          )}
          {item.enrichment && quick === null && (
            <p className="mc-small mc-muted">Carregando as sugestões do enriquecimento…</p>
          )}
          {quick && quick.length > 0 && (
            <fieldset className="mc-stack fieldset">
              <legend>Aplicar sugestões junto com a aprovação</legend>
              <p className="mc-small mc-muted">
                Cada item marcado entra no cadastro com registro próprio no histórico (“Aprovação
                com sugestões do enriquecimento”). O pin entra sempre como aproximado: a porta só
                fica exata quando alguém marca no mapa em “Editar dados”.
              </p>
              {quick.map((x) => (
                <label key={x.field} className="check">
                  <input
                    type="checkbox"
                    checked={apply.has(x.field)}
                    onChange={(e) => toggle(x.field, e.target.checked)}
                  />{' '}
                  {`${x.label}: ${x.from} → ${x.to}`}
                </label>
              ))}
            </fieldset>
          )}
          {item.enrichment?.verifiedBy && (
            <p className="mc-small">
              {`Conferido em fonte oficial — ${OFFICIAL_SOURCE_LABEL[item.enrichment.verifiedBy] ?? item.enrichment.verifiedBy}: ao aprovar, o perfil público mostra o selo de conferência, com o crédito da fonte e a data (diferente de “Perfil verificado”, que é do dono).`}
            </p>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={publishAddress && canPublishAddress}
              disabled={!canPublishAddress}
              onChange={(e) => setPublishAddress(e.target.checked)}
            />{' '}
            Mostrar o endereço comercial no perfil público
            {!canPublishAddress && ' (sem endereço cadastrado)'}
          </label>
          {sensitive && publishAddress && (
            <Alert kind="aviso" title="Pode ser endereço de casa">
              O importador marcou este cadastro como possível pessoa física. Só publique o endereço
              se conferiu que é um ponto comercial (placa, fachada, o próprio dono).
            </Alert>
          )}
          {emptyProfile && (
            <Alert kind="aviso">
              Sem endereço público nem contato público, o perfil não vai ao ar. Publique o endereço
              ou cadastre um contato em “Editar dados”.
            </Alert>
          )}
          <TextAreaField
            label="Observação"
            hint={
              sensitive && publishAddress
                ? `Obrigatória aqui: o que foi conferido (mínimo ${MIN_REASON} caracteres). Fica no histórico.`
                : 'Opcional. Fica no histórico do perfil. Não escreva dados pessoais.'
            }
            maxLength={500}
            error={noteError}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="mc-cluster">
            <Button type="submit" disabled={busy}>
              {busy ? 'Salvando…' : cityPublic ? 'Confirmar: publicar' : 'Confirmar: aprovar'}
            </Button>
            <Button variant="ghost" onClick={() => setMode('none')} disabled={busy}>
              Voltar
            </Button>
          </div>
        </form>
      )}

      {mode === 'archive' && (
        <ReasonForm
          label="Por que arquivar"
          hint="Obrigatório, de 10 a 500 caracteres. Ex.: a empresa fechou, não atende o público. A importação pode trazer de volta: para impedir, use Suprimir."
          submitLabel="Confirmar: arquivar"
          busy={busy}
          onSubmit={(reason) => void send({ decision: 'arquivar', reason })}
          onCancel={() => setMode('none')}
        />
      )}

      {mode === 'suppress' && (
        <div className="mc-stack">
          <SelectField
            label="Motivo da supressão"
            value={suppression}
            onChange={(e) => setSuppression(e.target.value)}
            options={SUPPRESSIONS}
          />
          <ReasonForm
            label="O que foi conferido"
            hint="Obrigatório, de 10 a 500 caracteres. Suprimir arquiva e impede que a próxima importação traga o cadastro de volta."
            submitLabel="Confirmar: suprimir"
            busy={busy}
            onSubmit={(reason) => void send({ decision: 'suprimir', reason, suppression })}
            onCancel={() => setMode('none')}
          />
        </div>
      )}
    </article>
  );
}

export function CandidatesQueue({ city, cityName }: { city: string; cityName?: string }) {
  const { overview, error: overviewError, reload } = useOverview(city);
  const [filter, setFilter] = useState<CandidateFilter>('revisar');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [shortlist, setShortlist] = useState(false);
  const [service, setService] = useState('');
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(
    async (after?: string) => {
      const priority = filter === 'prioridade';
      const params = new URLSearchParams(priority ? { limit: '20' } : { filter, limit: '20' });
      if (query) params.set('q', query);
      if (category) params.set('category', category);
      if (priority && shortlist) params.set('shortlist', '1');
      if (priority && service) params.set('service', service);
      if (after) params.set('cursor', after);
      const r = await api<Page<QueueItem>>(
        'GET',
        `/v1/cities/${city}/candidates${priority ? '/queue' : ''}?${params}`,
      );
      if (!r.ok || !r.data) return setError(noAccess(r.status, r.error?.message, cityName));
      setError(null);
      setItems((prev) => (after && prev ? [...prev, ...r.data!.items] : r.data!.items));
      setCursor(r.data.nextCursor);
    },
    [city, cityName, filter, query, category, shortlist, service],
  );
  useEffect(() => {
    setItems(null);
    void load();
  }, [load]);

  if (overviewError)
    return (
      <StateBlock kind="error" title="Não foi possível mostrar a revisão">
        {noAccess(overviewError.status, overviewError.message, cityName)}
      </StateBlock>
    );
  const cityPublic = overview?.city.public ?? false;
  const counts = overview?.counts;
  return (
    <div className="mc-stack">
      {overview && !cityPublic && (
        <Alert kind="info" title={`${overview.city.name}: cidade em preparação`}>
          Nada vai ao ar agora. Aprovar deixa o perfil pronto; ele só aparece quando a cidade for
          aberta ao público (decisão da NUTEF).
        </Alert>
      )}
      {overview?.city.canManage && (
        <CityOpening
          city={city}
          overview={overview}
          onChanged={() => {
            void reload();
            void load();
          }}
        />
      )}
      <p className="mc-muted">
        Cadastros importados só vão ao ar por decisão de uma pessoa. Confira categoria, endereço e
        contatos; publique o endereço só se for comercial.
      </p>
      {notice && <Alert kind="sucesso">{notice}</Alert>}
      <div className="mc-cluster" role="group" aria-label="Filtrar candidatos">
        <Chip pressed={filter === 'prioridade'} onClick={() => setFilter('prioridade')}>
          Por prioridade
        </Chip>
        <Chip pressed={filter === 'revisar'} onClick={() => setFilter('revisar')}>
          {`A revisar${counts ? ` (${counts.toReview})` : ''}`}
        </Chip>
        <Chip pressed={filter === 'aprovados'} onClick={() => setFilter('aprovados')}>
          {`Aprovados, aguardando a cidade${counts ? ` (${counts.approved})` : ''}`}
        </Chip>
      </div>
      <form
        className="mc-cluster"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(q.trim());
        }}
      >
        <Field
          label="Procurar pelo nome"
          value={q}
          maxLength={80}
          onChange={(e) => setQ(e.target.value)}
        />
        <SelectField
          label="Categoria"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          options={[
            { value: '', label: 'Todas' },
            ...(overview?.categories ?? []).map((c) => ({ value: c.slug, label: c.name })),
          ]}
        />
        <Button type="submit" variant="secondary">
          Procurar
        </Button>
      </form>
      {filter === 'prioridade' && (
        <div className="mc-cluster" role="group" aria-label="Filtros da fila por prioridade">
          <label className="check">
            <input
              type="checkbox"
              checked={shortlist}
              onChange={(e) => setShortlist(e.target.checked)}
            />{' '}
            Só a lista curta
          </label>
          <SelectField
            label="Atendimento"
            value={service}
            onChange={(e) => setService(e.target.value)}
            options={[
              { value: '', label: 'Todos' },
              ...Object.entries(PUBLIC_SERVICE_LABEL).map(([value, label]) => ({ value, label })),
            ]}
          />
        </div>
      )}
      {filter === 'prioridade' && (
        <p className="mc-small mc-muted">
          Ordem: primeiro a lista curta, depois a nota de prioridade (porta aberta ao público,
          categoria procurada, local encontrado, nome conhecido). As sugestões são só sugestões:
          nada muda no cadastro sem uma pessoa conferir e salvar.
        </p>
      )}
      {error ? (
        <StateBlock
          kind="error"
          title="Não foi possível mostrar a fila"
          action={
            <Button variant="secondary" onClick={() => void load()}>
              Tentar de novo
            </Button>
          }
        >
          {error}
        </StateBlock>
      ) : !items ? (
        <LoadingList count={2} label="Carregando os candidatos" />
      ) : items.length === 0 ? (
        <StateBlock kind="empty" title="Nada por aqui">
          {filter !== 'aprovados'
            ? 'Nenhum candidato esperando revisão com esse filtro.'
            : 'Nenhum perfil aprovado aguardando a cidade abrir.'}
        </StateBlock>
      ) : (
        <>
          {items.map((i) => (
            <CandidateCard
              key={i.id}
              item={i}
              city={city}
              cityPublic={cityPublic}
              onDecided={(msg) => {
                setNotice(msg);
                void load();
                void reload();
              }}
            />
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

// =====================================================================================================
// Duplicidades
// =====================================================================================================
function SidePanel({ side, city, label }: { side: DuplicateSide; city: string; label: string }) {
  return (
    <section className="mc-stack dup-side" aria-label={`${label}: ${side.name}`}>
      <p className="mc-small mc-muted">{label}</p>
      <h4 className="mc-card__title">
        <a href={`/conta/empresas/${city}/${side.slug}`}>{side.name}</a>
      </h4>
      <div className="mc-cluster">
        <Badge tone={side.status === 'publicado' ? 'success' : 'neutral'}>
          {BUSINESS_STATUS_LABEL[side.status] ?? side.status}
        </Badge>
        {side.responsible && <Badge tone="info">Tem responsável</Badge>}
      </div>
      <dl className="facts">
        <dt>Categoria</dt>
        <dd>{side.category ?? 'Sem categoria'}</dd>
        <dt>Endereço</dt>
        <dd>{addressLine(side.address)}</dd>
        <dt>Telefones</dt>
        <dd>{side.phones.length > 0 ? side.phones.join(' · ') : 'Nenhum'}</dd>
        <dt>CNPJ</dt>
        <dd>{side.cnpj ? formatCnpj(side.cnpj) : 'Sem CNPJ'}</dd>
        <dt>Pin</dt>
        <dd>{side.hasPin ? 'Tem pin' : 'Sem pin'}</dd>
      </dl>
    </section>
  );
}

/** Qual lado pode ficar: o outro não pode ter responsável nem estar no ar enquanto este não está. */
function keepProblem(keep: DuplicateSide, drop: DuplicateSide): string | null {
  if (drop.responsible)
    return `“${drop.name}” tem responsável ou pedido de posse: ele é quem fica.`;
  if (drop.status === 'publicado' && keep.status !== 'publicado')
    return `“${drop.name}” está no ar e este não: mantenha o que está no ar.`;
  return null;
}

function DuplicateCard({
  item,
  city,
  onDecided,
}: {
  item: DuplicateItem;
  city: string;
  onDecided: (message: string) => void;
}) {
  const open = item.status === 'aberta';
  const problems = {
    a: keepProblem(item.a, item.b),
    b: keepProblem(item.b, item.a),
  };
  const suggested: 'a' | 'b' = problems.a
    ? 'b'
    : problems.b
      ? 'a'
      : item.a.cnpj || !item.b.cnpj
        ? 'a'
        : 'b';
  const [mode, setMode] = useState<'none' | 'same' | 'distinct'>('none');
  const [keep, setKeep] = useState<'a' | 'b'>(suggested);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const diffCnpj =
    item.reasons.includes('mesma_raiz_cnpj') || item.reasons.includes('cnpj_diferentes');
  const kept = item.keptId === item.a.id ? item.a : item.keptId === item.b.id ? item.b : null;

  async function decide(decision: 'mesma_empresa' | 'distintas', reason: string) {
    setBusy(true);
    setError(null);
    const r = await api('POST', `/v1/duplicates/${item.id}/decision`, {
      decision,
      ...(decision === 'mesma_empresa' ? { keep: item[keep].id } : {}),
      ...(reason ? { reason } : {}),
    });
    if (r.ok)
      return onDecided(
        decision === 'mesma_empresa'
          ? `“${item[keep === 'a' ? 'b' : 'a'].name}” foi arquivado e o endereço antigo leva a “${item[keep].name}”.`
          : 'Registrado: são empresas diferentes. O par não volta a aparecer.',
      );
    setError(r.error?.message ?? 'Não foi possível decidir.');
    setBusy(false);
  }

  return (
    <article className="mc-card claim-card" aria-labelledby={`dup-${item.id}`}>
      <div className="mc-cluster">
        <Badge tone={open ? 'warning' : 'neutral'}>{DUPLICATE_STATUS_LABEL[item.status]}</Badge>
        <span className="mc-small mc-muted">{scoreLabel(item.score)}</span>
      </div>
      <h3 id={`dup-${item.id}`} className="mc-card__title">
        {item.a.name} × {item.b.name}
      </h3>
      <ul className="mc-cluster flag-list" aria-label="Por que parecem a mesma empresa">
        {item.reasons.map((r) => (
          <li key={r}>
            <Badge tone="neutral">{reasonLabel(r)}</Badge>
          </li>
        ))}
      </ul>
      <div className="dup-sides">
        <SidePanel side={item.a} city={city} label="Perfil 1" />
        <SidePanel side={item.b} city={city} label="Perfil 2" />
      </div>
      {open && diffCnpj && (
        <Alert kind="aviso" title="CNPJs diferentes">
          Em regra são estabelecimentos distintos (matriz e filial, ou duas empresas). Só marque
          “mesma empresa” se for o mesmo ponto com o cadastro repetido.
        </Alert>
      )}
      {item.decisionReason && (
        <p className="mc-small">
          Decisão: {item.decisionReason}
          {kept ? ` (ficou “${kept.name}”)` : ''}
        </p>
      )}
      {error && <Alert kind="erro">{error}</Alert>}

      {open && mode === 'none' && (
        <div className="mc-cluster">
          <Button onClick={() => setMode('same')} disabled={busy}>
            São a mesma empresa…
          </Button>
          <Button variant="secondary" onClick={() => setMode('distinct')} disabled={busy}>
            São empresas diferentes…
          </Button>
        </div>
      )}
      {open && mode === 'same' && (
        <div className="mc-stack">
          <fieldset className="mc-stack fieldset">
            <legend>Qual perfil fica?</legend>
            {(['a', 'b'] as const).map((k) => (
              <label key={k} className="check">
                <input
                  type="radio"
                  name={`keep-${item.id}`}
                  value={k}
                  checked={keep === k}
                  disabled={Boolean(problems[k])}
                  onChange={() => setKeep(k)}
                />{' '}
                {item[k].name}
                {problems[k] ? ` — ${problems[k]}` : ''}
              </label>
            ))}
            <p className="mc-small mc-muted">
              O outro é arquivado, não volta pela importação e o endereço antigo da página leva ao
              que fica. Contatos e horários NÃO são copiados sozinhos: copie no editor o que valer.
            </p>
          </fieldset>
          <ReasonForm
            label="Por que são a mesma empresa"
            hint="Obrigatório, de 10 a 500 caracteres. Fica no histórico dos dois perfis."
            submitLabel="Confirmar: mesma empresa"
            busy={busy || Boolean(problems.a && problems.b)}
            onSubmit={(reason) => void decide('mesma_empresa', reason)}
            onCancel={() => setMode('none')}
          />
        </div>
      )}
      {open && mode === 'distinct' && (
        <ReasonForm
          optional
          label="Observação"
          hint="Opcional (se escrever, mínimo 10 caracteres). Ex.: lojas diferentes na mesma galeria."
          submitLabel="Confirmar: empresas diferentes"
          busy={busy}
          onSubmit={(reason) => void decide('distintas', reason)}
          onCancel={() => setMode('none')}
        />
      )}
    </article>
  );
}

const DUP_TABS: { status: DuplicateStatus; label: string }[] = [
  { status: 'aberta', label: 'Em análise' },
  { status: 'mesma_empresa', label: 'Mesma empresa' },
  { status: 'distintas', label: 'Empresas diferentes' },
];

export function DuplicatesQueue({ city, cityName }: { city: string; cityName?: string }) {
  const [status, setStatus] = useState<DuplicateStatus>('aberta');
  const [items, setItems] = useState<DuplicateItem[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(
    async (after?: string) => {
      const params = new URLSearchParams({
        status,
        limit: '20',
        ...(after ? { cursor: after } : {}),
      });
      const r = await api<Page<DuplicateItem>>('GET', `/v1/cities/${city}/duplicates?${params}`);
      if (!r.ok || !r.data) return setError(noAccess(r.status, r.error?.message, cityName));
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

  async function scan() {
    setScanning(true);
    setNotice(null);
    const r = await api<{ found: number }>('POST', `/v1/cities/${city}/duplicates/scan`);
    if (r.ok && r.data) {
      setNotice(
        r.data.found === 0
          ? 'Nenhuma suspeita nova.'
          : r.data.found === 1
            ? '1 suspeita nova.'
            : `${r.data.found} suspeitas novas.`,
      );
      await load();
    } else setError(r.error?.message ?? 'Não foi possível procurar agora.');
    setScanning(false);
  }

  return (
    <div className="mc-stack">
      <p className="mc-muted">
        O sistema só aponta suspeitas (mesmo telefone, mesmo endereço, nome parecido, perto no
        mapa). Nada é juntado sozinho: quem decide é você.
      </p>
      <div className="mc-cluster">
        <Button variant="secondary" onClick={() => void scan()} disabled={scanning}>
          {scanning ? 'Procurando…' : 'Procurar duplicidades agora'}
        </Button>
      </div>
      {notice && <Alert kind="sucesso">{notice}</Alert>}
      <div className="mc-cluster" role="group" aria-label="Filtrar duplicidades por situação">
        {DUP_TABS.map((t) => (
          <Chip key={t.status} pressed={status === t.status} onClick={() => setStatus(t.status)}>
            {t.label}
          </Chip>
        ))}
      </div>
      {error ? (
        <StateBlock
          kind="error"
          title="Não foi possível mostrar as duplicidades"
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
      ) : !items ? (
        <LoadingList count={2} label="Carregando as duplicidades" />
      ) : items.length === 0 ? (
        <StateBlock kind="empty" title="Nada por aqui">
          {status === 'aberta'
            ? 'Nenhuma suspeita de duplicidade esperando decisão.'
            : 'Ainda não há decisões nesta situação.'}
        </StateBlock>
      ) : (
        <>
          {items.map((i) => (
            <DuplicateCard
              key={i.id}
              item={i}
              city={city}
              onDecided={(msg) => {
                setNotice(msg);
                void load();
              }}
            />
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
