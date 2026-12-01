'use client';

import { Alert, Badge, Button, Field, SelectField, TextAreaField } from '@mc360/ui';
import dynamic from 'next/dynamic';
import { useState, type FormEvent } from 'react';
import { api } from '../lib/browser-api';
import {
  CONFIDENCE_LABEL,
  GEO_LEVEL_LABEL,
  OFFICIAL_SOURCE_LABEL,
  SENSITIVE_FLAGS,
  flagLabel,
  formatCnpj,
  parseLatLng,
  publicServiceLabel,
  type CoreData,
  type Suggestions,
} from '../lib/review';
import { MIN_REASON } from './ReasonForm';

// MapLibre (~1 MB) só quando a pessoa escolhe marcar um ponto.
const PinPicker = dynamic(() => import('./PinPicker'), {
  ssr: false,
  loading: () => <p className="mc-small mc-muted">Carregando o mapa…</p>,
});

const SOURCE_LABEL: Record<string, string> = {
  'osm-recorte': 'recorte do OpenStreetMap',
  cnes: 'CNES (Ministério da Saúde)',
};

/**
 * Sugestões do enriquecimento (Etapa 2). Cada uma só entra no formulário quando a pessoa clica em "Usar" — e só vai
 * para o cadastro quando ela salvar, com motivo. Nada é aplicado sozinho.
 */
function SuggestionsPanel({
  s,
  onUse,
}: {
  s: Suggestions;
  onUse: (field: 'name' | 'category' | 'street' | 'neighborhood' | 'location') => void;
}) {
  const rows: { field: Parameters<typeof onUse>[0]; label: string; value: string }[] = [];
  if (s.name) rows.push({ field: 'name', label: 'Nome com acentos', value: s.name });
  if (s.category)
    rows.push({
      field: 'category',
      label: 'O nome indica a categoria',
      value: s.category.name ?? s.category.slug,
    });
  if (s.street) rows.push({ field: 'street', label: 'Rua com acentos', value: s.street });
  if (s.neighborhood)
    rows.push({ field: 'neighborhood', label: 'Bairro com acentos', value: s.neighborhood });
  if (s.location)
    rows.push({
      field: 'location',
      label: 'Local aproximado',
      value: `${GEO_LEVEL_LABEL[s.location.level] ?? s.location.level} · ${
        CONFIDENCE_LABEL[s.location.confidence] ?? s.location.confidence
      } · erro provável até ${s.location.radiusM} m · fonte: ${SOURCE_LABEL[s.location.source] ?? s.location.source}`,
    });
  return (
    <section className="mc-stack fieldset suggestions" aria-labelledby="sugestoes">
      <h3 id="sugestoes">Sugestões do enriquecimento</h3>
      <p className="mc-small mc-muted">
        Calculadas a partir do cadastro público (CNAE, nome, endereço) e do mapa. São só sugestões:
        confira e use o que estiver certo; nada muda no cadastro até você salvar.
      </p>
      <dl className="facts">
        <dt>Prioridade</dt>
        <dd>
          {`${s.priority}/100`}
          {s.shortlistRank !== null ? ` · lista curta nº ${s.shortlistRank}` : ''}
        </dd>
        <dt>Atendimento</dt>
        <dd>{publicServiceLabel(s.publicService)}</dd>
        <dt>CNAE principal</dt>
        <dd>{s.cnae}</dd>
        {s.verification && (
          <>
            <dt>Verificação</dt>
            <dd>
              {`Ativo no ${OFFICIAL_SOURCE_LABEL[s.verification.source] ?? s.verification.source} (código ${s.verification.ref})`}
            </dd>
          </>
        )}
      </dl>
      {s.signals.length > 0 && (
        <ul className="mc-cluster flag-list" aria-label="Sinais do enriquecimento">
          {s.signals.map((f) => (
            <li key={f}>
              <Badge tone="neutral">{flagLabel(f)}</Badge>
            </li>
          ))}
        </ul>
      )}
      {rows.length > 0 && (
        <ul className="mc-stack suggestion-list">
          {rows.map((r) => (
            <li key={r.field} className="mc-cluster">
              <span>
                <strong>{r.label}:</strong> {r.value}
              </span>
              <Button variant="secondary" onClick={() => onUse(r.field)}>
                {r.field === 'location'
                  ? 'Partir deste ponto no mapa'
                  : `Usar (${r.label.toLowerCase()})`}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type PinMode = 'manter' | 'ponto' | 'remover';
const FIELD_NAME: Record<string, string> = {
  nome: 'nome',
  categoria: 'categoria',
  endereco: 'endereço',
  localizacao: 'pin no mapa',
};

/**
 * Dados cadastrais pela moderação (F1-06c): nome, categoria, endereço e pin. O endereço da página (slug) não muda.
 * Sem geocodificação contratada: o ponto é conferido por pessoa e o banco recusa ponto fora do município.
 */
export function CoreEditor({
  core,
  base,
  city,
  onSaved,
}: {
  core: CoreData;
  base: string;
  /** Cidade (slug): o mapa do pin usa o recorte dela em /tiles quando existe. */
  city: string;
  onSaved: () => void;
}) {
  const a = core.address;
  const [name, setName] = useState(core.name);
  const [category, setCategory] = useState(core.category ?? '');
  const [street, setStreet] = useState(a?.street ?? '');
  const [number, setNumber] = useState(a?.number ?? '');
  const [complement, setComplement] = useState(a?.complement ?? '');
  const [neighborhood, setNeighborhood] = useState(a?.neighborhood ?? '');
  const [postalCode, setPostalCode] = useState(a?.postalCode ?? '');
  const [addressPublic, setAddressPublic] = useState(a?.visibility === 'publica');
  const [pin, setPin] = useState<PinMode>('manter');
  const [pinChecked, setPinChecked] = useState(false);
  const [coords, setCoords] = useState(
    core.location ? `${core.location.lat}, ${core.location.lng}` : '',
  );
  const [precision, setPrecision] = useState<'exata' | 'aproximada'>(
    core.location?.precision === 'aproximada' ? 'aproximada' : 'exata',
  );
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ reason?: string; coords?: string; name?: string }>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string[] | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const suggestions = core.suggestions ?? null;

  function applySuggestion(field: 'name' | 'category' | 'street' | 'neighborhood' | 'location') {
    const s = suggestions;
    if (!s) return;
    if (field === 'name' && s.name) setName(s.name);
    if (field === 'category' && s.category) setCategory(s.category.slug);
    if (field === 'street' && s.street) setStreet(s.street);
    if (field === 'neighborhood' && s.neighborhood) setNeighborhood(s.neighborhood);
    if (field === 'location' && s.location) {
      setPin('ponto');
      setCoords(`${s.location.lat}, ${s.location.lng}`);
      // O ponto sugerido nunca é a porta: começa como aproximado; a pessoa ajusta no mapa e decide a precisão.
      setPrecision('aproximada');
    }
  }

  const trimmedOrNull = (v: string) => (v.trim() === '' ? null : v.trim());
  const addressChanged =
    (a?.street ?? '') !== street.trim() ||
    (a?.number ?? '') !== number.trim() ||
    (a?.neighborhood ?? '') !== neighborhood.trim() ||
    (a?.postalCode ?? '') !== postalCode.replace(/\D/g, '');
  const needsPinCheck = Boolean(core.location) && addressChanged && pin === 'manter';
  const sensitive = core.importFlags.some((f) => SENSITIVE_FLAGS.has(f));

  async function save(e: FormEvent) {
    e.preventDefault();
    const next: typeof errors = {};
    if (name.trim().length < 2) next.name = 'O nome precisa ter pelo menos 2 caracteres.';
    if (reason.trim().length < MIN_REASON)
      next.reason = `Explique o motivo em pelo menos ${MIN_REASON} caracteres. Fica no histórico.`;
    const point = pin === 'ponto' ? parseLatLng(coords) : null;
    if (pin === 'ponto' && !point)
      next.coords = 'Escreva latitude e longitude, nesta ordem. Ex.: -17.5393, -39.7437';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    setError(null);
    setSaved(null);
    const r = await api<{ changed: string[] }>('POST', `${base}/core`, {
      name: name.trim(),
      ...(category ? { category } : {}),
      address: {
        street: trimmedOrNull(street),
        number: trimmedOrNull(number),
        complement: trimmedOrNull(complement),
        neighborhood: trimmedOrNull(neighborhood),
        postalCode: trimmedOrNull(postalCode),
        visibility: addressPublic ? 'publica' : 'privada',
      },
      location:
        pin === 'ponto' && point
          ? { mode: 'ponto', lat: point.lat, lng: point.lng, precision }
          : pin === 'remover'
            ? { mode: 'remover' }
            : { mode: 'manter', pinChecked },
      reason: reason.trim(),
    });
    if (r.ok && r.data) {
      setSaved(r.data.changed);
      setReason('');
      setPinChecked(false);
      setPin('manter');
      onSaved();
    } else setError(r.error?.message ?? 'Não foi possível salvar.');
    setBusy(false);
  }

  return (
    <section className="mc-stack panel" aria-labelledby="dados-cadastrais">
      <h2 id="dados-cadastrais">Dados cadastrais (moderação)</h2>
      <p className="mc-muted">
        Nome, categoria, endereço e pin no mapa. O endereço da página continua o mesmo. Toda mudança
        exige motivo e fica no histórico.
      </p>
      <dl className="facts">
        <dt>CNPJ</dt>
        <dd>{core.cnpj ? formatCnpj(core.cnpj) : 'Sem CNPJ'}</dd>
        <dt>Origem</dt>
        <dd>{core.source}</dd>
      </dl>
      {core.importFlags.length > 0 && (
        <ul className="mc-cluster flag-list" aria-label="Sinais do importador">
          {core.importFlags.map((f) => (
            <li key={f}>
              <Badge tone={SENSITIVE_FLAGS.has(f) ? 'warning' : 'neutral'}>{flagLabel(f)}</Badge>
            </li>
          ))}
        </ul>
      )}
      {saved && (
        <Alert kind="sucesso" title={saved.length === 0 ? 'Nada mudou' : 'Dados salvos'}>
          {saved.length === 0
            ? 'O que foi enviado é igual ao que já estava cadastrado.'
            : `Mudou: ${saved.map((f) => FIELD_NAME[f] ?? f).join(', ')}. O perfil público reflete em até 30 segundos.`}
        </Alert>
      )}
      {error && <Alert kind="erro">{error}</Alert>}
      {suggestions && <SuggestionsPanel s={suggestions} onUse={applySuggestion} />}

      <form onSubmit={save} className="mc-stack form-wide" aria-busy={busy}>
        <Field
          label="Nome da empresa"
          maxLength={120}
          error={errors.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <SelectField
          label="Categoria principal"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          options={[
            ...(core.category ? [] : [{ value: '', label: 'Escolha a categoria' }]),
            ...core.categoryOptions.map((c) => ({ value: c.slug, label: c.name })),
          ]}
        />

        <fieldset className="mc-stack fieldset">
          <legend>Endereço</legend>
          <Field
            label="Rua"
            maxLength={120}
            value={street}
            onChange={(e) => setStreet(e.target.value)}
          />
          <Field
            label="Número"
            maxLength={20}
            value={number}
            onChange={(e) => setNumber(e.target.value)}
          />
          <Field
            label="Complemento"
            maxLength={80}
            value={complement}
            onChange={(e) => setComplement(e.target.value)}
          />
          <Field
            label="Bairro"
            maxLength={80}
            value={neighborhood}
            onChange={(e) => setNeighborhood(e.target.value)}
          />
          <Field
            label="CEP"
            inputMode="numeric"
            maxLength={9}
            hint="8 dígitos. Ex.: 45985-000"
            value={postalCode}
            onChange={(e) => setPostalCode(e.target.value)}
          />
          <label className="check">
            <input
              type="checkbox"
              checked={addressPublic}
              onChange={(e) => setAddressPublic(e.target.checked)}
            />{' '}
            Mostrar o endereço no perfil público
          </label>
          {sensitive && addressPublic && (
            <Alert kind="aviso">
              O importador marcou este cadastro como possível pessoa física: confira que o endereço
              é comercial antes de publicá-lo.
            </Alert>
          )}
        </fieldset>

        <fieldset className="mc-stack fieldset">
          <legend>Pin no mapa</legend>
          <p className="mc-small mc-muted">
            {core.location
              ? `Pin atual: ${core.location.lat}, ${core.location.lng}${core.location.precision === 'aproximada' ? ' (aproximado)' : ''}.`
              : 'Sem pin: a empresa aparece só na lista.'}{' '}
            Em “Marcar um ponto”, clique no mapa no lugar da porta (ou cole as coordenadas). A
            sugestão do enriquecimento é aproximada: confira. O ponto precisa ficar dentro do
            município.
          </p>
          <div className="pin-options">
            <label className="check">
              <input
                type="radio"
                name="pin"
                checked={pin === 'manter'}
                onChange={() => setPin('manter')}
              />{' '}
              {core.location ? 'Manter o pin como está' : 'Continuar sem pin'}
            </label>
            <label className="check">
              <input
                type="radio"
                name="pin"
                checked={pin === 'ponto'}
                onChange={() => setPin('ponto')}
              />{' '}
              Marcar um ponto
            </label>
            {core.location && (
              <label className="check">
                <input
                  type="radio"
                  name="pin"
                  checked={pin === 'remover'}
                  onChange={() => setPin('remover')}
                />{' '}
                Remover o pin
              </label>
            )}
          </div>
          {pin === 'ponto' && (
            <>
              {!mapFailed && (parseLatLng(coords) || suggestions?.location || core.location) && (
                <PinPicker
                  city={city}
                  point={parseLatLng(coords) ?? core.location}
                  suggestion={suggestions?.location ?? null}
                  onPick={(p) => setCoords(`${p.lat}, ${p.lng}`)}
                  onFailure={() => setMapFailed(true)}
                />
              )}
              <Field
                label="Coordenadas (latitude, longitude)"
                hint="Cole do mapa ou do celular. Ex.: -17.5393, -39.7437"
                error={errors.coords}
                value={coords}
                onChange={(e) => setCoords(e.target.value)}
              />
              <SelectField
                label="Precisão"
                value={precision}
                onChange={(e) => setPrecision(e.target.value as 'exata' | 'aproximada')}
                options={[
                  { value: 'exata', label: 'Exata (a porta da empresa)' },
                  { value: 'aproximada', label: 'Aproximada (o quarteirão)' },
                ]}
              />
            </>
          )}
          {needsPinCheck && (
            <label className="check">
              <input
                type="checkbox"
                checked={pinChecked}
                onChange={(e) => setPinChecked(e.target.checked)}
              />{' '}
              O endereço mudou: conferi no mapa e o pin continua no lugar certo
            </label>
          )}
        </fieldset>

        <TextAreaField
          label="Motivo da mudança"
          hint={`Obrigatório, de ${MIN_REASON} a 500 caracteres. Ex.: correção aceita, conferido com o responsável.`}
          maxLength={500}
          required
          error={errors.reason}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <div>
          <Button type="submit" disabled={busy}>
            {busy ? 'Salvando…' : 'Salvar dados cadastrais'}
          </Button>
        </div>
      </form>
    </section>
  );
}
