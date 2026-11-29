'use client';

import { Alert, Badge, Button, Field, SelectField, TextAreaField } from '@mc360/ui';
import { useState, type FormEvent } from 'react';
import { api } from '../lib/browser-api';
import { SENSITIVE_FLAGS, flagLabel, formatCnpj, parseLatLng, type CoreData } from '../lib/review';
import { MIN_REASON } from './ReasonForm';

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
  onSaved,
}: {
  core: CoreData;
  base: string;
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
            Não há busca automática de coordenadas: confira o ponto num mapa e cole aqui. O ponto
            precisa ficar dentro do município.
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
