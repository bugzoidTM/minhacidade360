'use client';

import { Alert, Badge, Button, Field } from '@mc360/ui';
import { useState, type FormEvent } from 'react';
import { api, go, type SessionPayload } from '../lib/browser-api';
import { safeNext } from '../lib/safe-next';
import { QrCode } from './QrCode';

type Navigate = (path: string) => void;
type Step = 'inicio' | 'configurar' | 'codigos';

/** Chave em blocos de 4 para digitar sem errar (o aplicativo ignora os espaços). */
export const groupSecret = (secret: string): string =>
  secret
    .replace(/\s+/g, '')
    .replace(/(.{4})/g, '$1 ')
    .trim();

function TwoFactor({
  session,
  next,
  onChanged,
  navigate,
}: {
  session: SessionPayload;
  next?: string;
  onChanged: () => void;
  navigate: Navigate;
}) {
  const required = session.mfa.state === 'cadastro_obrigatorio';
  const active = session.mfa.state === 'verificado';
  const [step, setStep] = useState<Step>('inicio');
  const [enrolled, setEnrolled] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    const r = await api<{ secret: string; otpauthUri: string }>('POST', '/v1/auth/mfa/enroll');
    if (r.ok && r.data) {
      setEnrolled(r.data);
      setStep('configurar');
    } else setError(r.error?.message ?? 'Não foi possível iniciar a ativação.');
    setBusy(false);
  }

  async function confirm(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await api<{ recoveryCodes: string[] }>('POST', '/v1/auth/mfa/confirm', { code });
    if (r.ok && r.data) {
      setCodes(r.data.recoveryCodes);
      setStep('codigos');
    } else {
      setCode('');
      setError(r.error?.message ?? 'Não foi possível confirmar o código.');
    }
    setBusy(false);
  }

  function finish() {
    // Com `next` (veio de uma tela que exigia o 2º fator), volta para lá; senão só atualiza esta página.
    if (next) navigate(safeNext(next));
    else onChanged();
  }

  return (
    <section className="mc-stack" aria-labelledby="sec-2fa">
      <h2 id="sec-2fa">Verificação em duas etapas</h2>
      {error && <Alert kind="erro">{error}</Alert>}

      {step === 'inicio' && active && (
        <>
          <p>
            <Badge tone="success">Ativa</Badge>
          </p>
          <p>
            Ao entrar, você informa também um código do aplicativo autenticador. Se perder o
            aplicativo, use um dos códigos de recuperação que guardou ao ativar.
          </p>
        </>
      )}

      {step === 'inicio' && !active && (
        <>
          {required ? (
            <Alert kind="aviso" title="Sua função exige verificação em duas etapas">
              Ative agora para usar a moderação e as demais áreas restritas.
            </Alert>
          ) : (
            <p>
              Além da senha, pede um código do aplicativo autenticador do seu celular. Protege a
              conta mesmo que a senha vaze. É opcional para quem só quer reivindicar uma empresa,
              mas recomendamos.
            </p>
          )}
          <div>
            <Button onClick={start} disabled={busy}>
              {busy ? 'Preparando…' : 'Ativar verificação em duas etapas'}
            </Button>
          </div>
        </>
      )}

      {step === 'configurar' && enrolled && (
        <form onSubmit={confirm} className="mc-stack form-narrow" aria-busy={busy}>
          <ol className="steps">
            <li>
              Instale um aplicativo autenticador no celular (por exemplo, Google Authenticator,
              Authy ou Aegis).
            </li>
            <li>
              No aplicativo, leia este QR code com a câmera:
              <QrCode
                text={enrolled.otpauthUri}
                label="QR code para cadastrar o MinhaCidade360 no aplicativo autenticador"
                size={176}
              />
            </li>
            <li>
              Sem câmera? Adicione uma conta digitando esta chave (escolha “baseada em tempo”):
              <code className="secret-box" data-testid="chave-2fa">
                {groupSecret(enrolled.secret)}
              </code>
              No celular, você também pode{' '}
              <a href={enrolled.otpauthUri}>abrir direto no aplicativo</a>.
            </li>
            <li>Digite abaixo o código de 6 números que o aplicativo mostrar.</li>
          </ol>
          <Field
            label="Código do aplicativo"
            name="codigo"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            maxLength={12}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <div>
            <Button type="submit" disabled={busy}>
              {busy ? 'Confirmando…' : 'Confirmar e ativar'}
            </Button>
          </div>
        </form>
      )}

      {step === 'codigos' && (
        <div className="mc-stack">
          <Alert kind="aviso" title="Guarde estes códigos de recuperação agora">
            Cada um vale uma única vez e serve se você perder o aplicativo. Por segurança, eles não
            aparecem de novo.
          </Alert>
          <ul
            className="recovery-codes"
            aria-label="Códigos de recuperação"
            data-testid="codigos-recuperacao"
          >
            {codes.map((c) => (
              <li key={c}>
                <code>{c}</code>
              </li>
            ))}
          </ul>
          <label className="check">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />{' '}
            Guardei os códigos em um lugar seguro
          </label>
          <div>
            <Button onClick={finish} disabled={!saved}>
              Continuar
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState('');
  const [fresh, setFresh] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [freshError, setFreshError] = useState<string | undefined>();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFreshError(undefined);
    setDone(false);
    const r = await api('POST', '/v1/auth/password', {
      currentPassword: current,
      newPassword: fresh,
    });
    if (r.ok) {
      setDone(true);
      setCurrent('');
      setFresh('');
    } else if (r.error?.code === 'senha_fraca') setFreshError(r.error.message);
    else setError(r.error?.message ?? 'Não foi possível trocar a senha.');
    setBusy(false);
  }

  return (
    <section className="mc-stack" aria-labelledby="sec-senha">
      <h2 id="sec-senha">Trocar a senha</h2>
      {done && (
        <Alert kind="sucesso" title="Senha alterada">
          Os seus outros acessos (outros aparelhos e navegadores) foram encerrados.
        </Alert>
      )}
      {error && <Alert kind="erro">{error}</Alert>}
      <form onSubmit={submit} className="mc-stack form-narrow" aria-busy={busy}>
        <Field
          label="Senha atual"
          name="senha-atual"
          type="password"
          autoComplete="current-password"
          required
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <Field
          label="Nova senha"
          name="senha-nova"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={128}
          hint="Pelo menos 10 caracteres."
          error={freshError}
          value={fresh}
          onChange={(e) => setFresh(e.target.value)}
        />
        <div>
          <Button type="submit" disabled={busy}>
            {busy ? 'Salvando…' : 'Trocar senha'}
          </Button>
        </div>
      </form>
    </section>
  );
}

export function SecurityPanel({
  session,
  next,
  onChanged,
  navigate = go,
}: {
  session: SessionPayload;
  next?: string;
  onChanged: () => void;
  navigate?: Navigate;
}) {
  return (
    <div className="mc-stack">
      <TwoFactor session={session} next={next} onChanged={onChanged} navigate={navigate} />
      {session.mfa.complete && <ChangePassword />}
    </div>
  );
}
