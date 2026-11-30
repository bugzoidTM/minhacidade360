'use client';
/**
 * "Cadastrar minha empresa" (F1-08a): quem não está no guia — inclusive MEI, que só entra quando o próprio dono pede —
 * informa a empresa e envia documentos. A moderação confere como num pedido de posse; aprovado, a empresa entra já
 * verificada e com a pessoa no controle. Se o CNPJ já é de um candidato importado, vira a reivindicação dele.
 */
import { isValidCnpj, normalizeCnpj } from '@mc360/domain';
import { Alert, Button, Field, LoadingList, SelectField, TextAreaField } from '@mc360/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { api, go } from '../lib/browser-api';
import {
  FILE_ACCEPT,
  MAX_FILES,
  RELATIONSHIP_LABEL,
  uploadEvidence,
  validateFile,
} from '../lib/claims';
import { CHANNELS, type ContactChannel } from '../lib/moderation';
import { AccountGate } from './session';

interface Options {
  cities: { slug: string; name: string; uf: string; open: boolean }[];
  categories: { slug: string; name: string }[];
}
interface ContactRow {
  channel: ContactChannel;
  value: string;
}
const MAX_CONTACTS = 5;

export function BusinessSignupScreen() {
  return <AccountGate here="/para-empresas/cadastrar">{() => <BusinessSignupForm />}</AccountGate>;
}

export function BusinessSignupForm({ navigate = go }: { navigate?: (path: string) => void }) {
  const [options, setOptions] = useState<Options | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [city, setCity] = useState('');
  const [name, setName] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [cnpjError, setCnpjError] = useState<string | null>(null);
  const [category, setCategory] = useState('');
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [complement, setComplement] = useState('');
  const [hood, setHood] = useState('');
  const [cep, setCep] = useState('');
  const [showAddress, setShowAddress] = useState(false);
  const [contacts, setContacts] = useState<ContactRow[]>([{ channel: 'whatsapp', value: '' }]);
  const [description, setDescription] = useState('');
  const [relationship, setRelationship] = useState('proprietario');
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<{ city: string; slug: string } | null>(null);
  const [partial, setPartial] = useState<string | null>(null);

  useEffect(() => {
    void api<Options>('GET', '/v1/empresas/cidades').then((r) => {
      if (r.ok && r.data) {
        setOptions(r.data);
        if (r.data.cities.length === 1) setCity(r.data.cities[0]!.slug);
      } else setLoadError(r.error?.message ?? 'Não foi possível carregar as cidades.');
    });
  }, []);

  const setContact = (i: number, patch: Partial<ContactRow>) =>
    setContacts((list) => list.map((c, j) => (j === i ? { ...c, ...patch } : c)));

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
    setExisting(null);
    setPartial(null);
    const doc = normalizeCnpj(cnpj);
    if (!isValidCnpj(doc)) {
      setCnpjError('Confira o CNPJ: 14 caracteres, com os dígitos verificadores certos.');
      return;
    }
    setCnpjError(null);
    if (files.length === 0)
      return setFileError(
        'Envie pelo menos um documento: o cartão CNPJ ou o certificado do MEI (CCMEI) e um documento seu com foto.',
      );
    if (fileError || files.length > MAX_FILES) return;
    const filled = contacts.filter((c) => c.value.trim() !== '');
    setBusy(true);
    setProgress('Enviando o cadastro…');
    const created = await api<{ claimId: string; businessSlug: string; kind: string }>(
      'POST',
      '/v1/empresas/cadastro',
      {
        cidade: city,
        nome: name.trim(),
        cnpj: doc,
        categoria: category,
        endereco:
          street || hood || cep
            ? {
                rua: street,
                numero: number,
                complemento: complement,
                bairro: hood,
                cep,
                publico: showAddress,
              }
            : null,
        contatos: filled.map((c) => ({ canal: c.channel, valor: c.value.trim() })),
        ...(description.trim() ? { descricao: description.trim() } : {}),
        vinculo: relationship,
        ...(message.trim() ? { mensagem: message.trim() } : {}),
      },
    );
    if (!created.ok || !created.data) {
      const slug = created.error?.businessSlug;
      if (created.error?.code === 'inclusao_ja_no_guia' && slug) setExisting({ city, slug });
      else setError(created.error?.message ?? 'Não foi possível enviar o cadastro.');
      setBusy(false);
      setProgress(null);
      return;
    }
    for (const [i, file] of files.entries()) {
      setProgress(`Enviando documento ${i + 1} de ${files.length}…`);
      const up = await uploadEvidence(created.data.claimId, file);
      if (!up.ok) {
        setPartial(
          `O cadastro foi recebido, mas o documento “${file.name}” não foi enviado: ${up.error?.message ?? 'erro'} Você pode enviá-lo de novo em “Meus pedidos”.`,
        );
        setBusy(false);
        setProgress(null);
        return;
      }
    }
    navigate('/conta/pedidos?novo=1');
  }

  if (loadError) return <Alert kind="erro">{loadError}</Alert>;
  if (!options) return <LoadingList count={2} label="Carregando o formulário" />;

  return (
    <form onSubmit={submit} className="mc-stack form-narrow" aria-busy={busy}>
      <p className="lead">
        Sua empresa não aparece no guia? Informe os dados e envie os documentos. Uma pessoa da
        moderação confere e, aprovado, o perfil entra no guia já com você no controle. É gratuito.
      </p>
      {error && <Alert kind="erro">{error}</Alert>}
      {existing && (
        <Alert kind="aviso" title="Esta empresa já está no guia">
          Abra o perfil e use “Sou o dono desta empresa”:{' '}
          <a href={`/${existing.city}/empresas/${existing.slug}/reivindicar`}>
            pedir a posse do perfil
          </a>
          .
        </Alert>
      )}
      {partial && (
        <Alert kind="aviso">
          {partial} <a href="/conta/pedidos">Ir para Meus pedidos</a>
        </Alert>
      )}

      <SelectField
        label="Cidade da empresa"
        required
        value={city}
        onChange={(e) => setCity(e.target.value)}
        options={[
          { value: '', label: 'Escolha a cidade' },
          ...options.cities.map((c) => ({ value: c.slug, label: `${c.name} (${c.uf})` })),
        ]}
      />
      <Field
        label="Nome da empresa"
        autoComplete="organization"
        hint="O nome que as pessoas conhecem (nome fantasia)."
        required
        minLength={2}
        maxLength={120}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Field
        label="CNPJ"
        hint="Também vale o CNPJ do MEI. Pode digitar com ou sem pontos."
        required
        inputMode="text"
        maxLength={24}
        error={cnpjError ?? undefined}
        value={cnpj}
        onChange={(e) => setCnpj(e.target.value)}
      />
      <SelectField
        label="Categoria"
        required
        value={category}
        onChange={(e) => setCategory(e.target.value)}
        options={[
          { value: '', label: 'Escolha a categoria' },
          ...options.categories.map((c) => ({ value: c.slug, label: c.name })),
        ]}
      />

      <fieldset className="mc-stack">
        <legend>Endereço comercial</legend>
        <Field
          label="Rua"
          autoComplete="address-line1"
          maxLength={200}
          value={street}
          onChange={(e) => setStreet(e.target.value)}
        />
        <Field
          label="Número"
          maxLength={40}
          value={number}
          onChange={(e) => setNumber(e.target.value)}
        />
        <Field
          label="Complemento"
          maxLength={120}
          value={complement}
          onChange={(e) => setComplement(e.target.value)}
        />
        <Field
          label="Bairro"
          autoComplete="address-level3"
          maxLength={120}
          value={hood}
          onChange={(e) => setHood(e.target.value)}
        />
        <Field
          label="CEP"
          autoComplete="postal-code"
          inputMode="numeric"
          maxLength={12}
          value={cep}
          onChange={(e) => setCep(e.target.value)}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={showAddress}
            onChange={(e) => setShowAddress(e.target.checked)}
          />{' '}
          Mostrar este endereço no guia
        </label>
        <p className="mc-small mc-muted">
          Se o endereço é a sua casa, deixe desmarcado: o perfil aparece só com os contatos.
        </p>
      </fieldset>

      <fieldset className="mc-stack">
        <legend>Contatos que aparecem no perfil</legend>
        {contacts.map((c, i) => (
          <div key={i} className="mc-cluster">
            <SelectField
              label={`Tipo do contato ${i + 1}`}
              value={c.channel}
              onChange={(e) => setContact(i, { channel: e.target.value as ContactChannel })}
              options={CHANNELS.map((ch) => ({ value: ch.value, label: ch.label }))}
            />
            <Field
              label={`Contato ${i + 1}`}
              hint={CHANNELS.find((ch) => ch.value === c.channel)?.hint}
              maxLength={200}
              value={c.value}
              onChange={(e) => setContact(i, { value: e.target.value })}
            />
          </div>
        ))}
        {contacts.length < MAX_CONTACTS && (
          <div>
            <Button
              variant="secondary"
              onClick={() => setContacts((l) => [...l, { channel: 'telefone', value: '' }])}
            >
              Adicionar outro contato
            </Button>
          </div>
        )}
      </fieldset>

      <TextAreaField
        label="Sobre a empresa (opcional)"
        hint="O que você faz ou vende. Até 1000 caracteres."
        maxLength={1000}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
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
        hint={`Pelo menos 1, no máximo ${MAX_FILES}; PDF, JPEG ou PNG de até 2 MB cada. Exemplo: cartão CNPJ ou CCMEI e um documento seu com foto.`}
        error={fileError ?? undefined}
        onChange={(e) => pick(e.target.files)}
      />
      <Alert kind="info" title="Como cuidamos dos seus dados">
        Os documentos ficam cifrados, só você e a moderação da cidade conseguem abri-los, nunca
        aparecem no site e são apagados 90 dias depois da decisão. Nada vai ao ar antes da
        aprovação.
      </Alert>
      <div className="mc-cluster">
        <Button type="submit" disabled={busy}>
          {busy ? (progress ?? 'Enviando…') : 'Enviar cadastro'}
        </Button>
        <a href="/para-empresas">Voltar</a>
      </div>
    </form>
  );
}
