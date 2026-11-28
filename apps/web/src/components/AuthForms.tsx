'use client';

import { Alert, Button, Field } from '@mc360/ui';
import { useState, type FormEvent } from 'react';
import { api, go, type SessionPayload } from '../lib/browser-api';
import { safeNext } from '../lib/safe-next';

type Navigate = (path: string) => void;

/** Para onde ir depois de entrar, conforme o estado do 2º fator. */
export function destinationAfterAuth(session: SessionPayload, next: string): string {
  const q = `?next=${encodeURIComponent(next)}`;
  if (session.mfa.state === 'pendente') return `/conta/verificacao${q}`;
  if (session.mfa.state === 'cadastro_obrigatorio') return `/conta/seguranca${q}`;
  return next;
}

export function LoginForm({ next, navigate = go }: { next?: string; navigate?: Navigate }) {
  const target = safeNext(next);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await api<SessionPayload>('POST', '/v1/auth/login', { email, password });
    if (r.ok && r.data) return navigate(destinationAfterAuth(r.data, target));
    setPassword('');
    setError(r.error?.message ?? 'Não foi possível entrar.');
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="mc-stack form-narrow" aria-busy={busy}>
      {error && <Alert kind="erro">{error}</Alert>}
      <Field
        label="E-mail"
        name="email"
        type="email"
        autoComplete="username"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <Field
        label="Senha"
        name="senha"
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <div className="mc-cluster">
        <Button type="submit" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar'}
        </Button>
        <a href={`/cadastrar?next=${encodeURIComponent(target)}`}>Ainda não tenho conta</a>
      </div>
      <p className="mc-small mc-muted">
        Esqueceu a senha? Por enquanto a recuperação é feita pela nossa equipe: fale com o suporte.
      </p>
    </form>
  );
}

export function RegisterForm({ next, navigate = go }: { next?: string; navigate?: Navigate }) {
  const target = safeNext(next);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | undefined>();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setPasswordError(undefined);
    const r = await api<SessionPayload>('POST', '/v1/auth/register', { name, email, password });
    if (r.ok && r.data) return navigate(target);
    if (r.error?.code === 'senha_fraca') setPasswordError(r.error.message);
    else setError(r.error?.message ?? 'Não foi possível criar a conta.');
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="mc-stack form-narrow" aria-busy={busy}>
      {error && <Alert kind="erro">{error}</Alert>}
      <Field
        label="Seu nome"
        name="nome"
        autoComplete="name"
        required
        minLength={2}
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Field
        label="E-mail"
        name="email"
        type="email"
        autoComplete="username"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <Field
        label="Senha"
        name="senha"
        type="password"
        autoComplete="new-password"
        required
        minLength={10}
        maxLength={128}
        hint="Pelo menos 10 caracteres. Uma frase com várias palavras é mais segura que uma palavra com símbolos."
        error={passwordError}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <div className="mc-cluster">
        <Button type="submit" disabled={busy}>
          {busy ? 'Criando…' : 'Criar conta'}
        </Button>
        <a href={`/entrar?next=${encodeURIComponent(target)}`}>Já tenho conta</a>
      </div>
      <p className="mc-small mc-muted">
        Não conferimos o seu e-mail por enquanto: por isso a conta sozinha não dá controle sobre
        nenhuma empresa. Para assumir um perfil você envia documentos e a nossa moderação decide.
      </p>
    </form>
  );
}

export function MfaVerifyForm({ next, navigate = go }: { next?: string; navigate?: Navigate }) {
  const target = safeNext(next);
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await api(
      'POST',
      '/v1/auth/mfa/verify',
      recovery ? { recoveryCode: code } : { code },
    );
    if (r.ok) return navigate(target);
    setCode('');
    setError(r.error?.message ?? 'Não foi possível verificar o código.');
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="mc-stack form-narrow" aria-busy={busy}>
      {error && <Alert kind="erro">{error}</Alert>}
      <Field
        key={recovery ? 'recuperacao' : 'app'}
        label={recovery ? 'Código de recuperação' : 'Código do aplicativo autenticador'}
        name="codigo"
        inputMode={recovery ? 'text' : 'numeric'}
        autoComplete="one-time-code"
        required
        maxLength={recovery ? 24 : 12}
        hint={
          recovery
            ? 'Use um dos códigos que você guardou ao ativar a verificação. Cada um vale uma única vez.'
            : 'São 6 números, que mudam a cada 30 segundos.'
        }
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      <div className="mc-cluster">
        <Button type="submit" disabled={busy}>
          {busy ? 'Verificando…' : 'Verificar'}
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setRecovery((v) => !v);
            setCode('');
            setError(null);
          }}
        >
          {recovery ? 'Usar o aplicativo' : 'Perdi o aplicativo: usar código de recuperação'}
        </Button>
      </div>
    </form>
  );
}
