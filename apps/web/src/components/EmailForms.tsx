'use client';

/**
 * Telas do e-mail do sistema: "esqueci a senha", "nova senha" e "confirmar e-mail", e o aviso de e-mail não
 * confirmado na conta. O token do link vem no FRAGMENTO (`#t=…`): ele nunca vai ao servidor da página nem aos
 * logs; a tela lê, apaga da barra de endereço e manda à API só no clique.
 */
import { Alert, Button, Field } from '@mc360/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/browser-api';

/** Token do fragmento `#t=<43 caracteres base64url>` (ou null). */
export function tokenFromHash(hash: string): string | null {
  const m = /^#t=([A-Za-z0-9_-]{43})$/.exec(hash);
  return m ? m[1]! : null;
}

/** Lê o token do endereço e o tira da barra (não fica no histórico nem em captura de tela). */
function readAndClearToken(): string | null {
  const token = tokenFromHash(window.location.hash);
  if (window.location.hash) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  return token;
}

const BAD_LINK = (
  <>
    Este link não vale mais: ele já foi usado, venceu ou foi trocado por um mais novo.{' '}
    <a href="/esqueci-a-senha">Pedir um link novo</a>.
  </>
);

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await api('POST', '/v1/auth/password/forgot', { email });
    setBusy(false);
    if (r.ok) return setSent(true);
    setError(
      r.status === 404
        ? 'A recuperação por e-mail não está disponível agora. Fale com o suporte.'
        : (r.error?.message ?? 'Não foi possível enviar o pedido.'),
    );
  }

  if (sent) {
    return (
      <Alert kind="sucesso">
        Se existir uma conta com o e-mail <strong>{email}</strong>, enviamos um link para criar uma
        nova senha. Ele vale por 30 minutos e uma única vez. Não chegou em alguns minutos? Confira a
        caixa de spam ou lixo eletrônico.
      </Alert>
    );
  }
  return (
    <form onSubmit={submit} className="mc-stack form-narrow" aria-busy={busy}>
      {error && <Alert kind="erro">{error}</Alert>}
      <p>Informe o e-mail da sua conta. Vamos mandar um link para você criar uma nova senha.</p>
      <Field
        label="E-mail"
        name="email"
        type="email"
        autoComplete="username"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <div className="mc-cluster">
        <Button type="submit" disabled={busy}>
          {busy ? 'Enviando…' : 'Enviar link'}
        </Button>
        <a href="/entrar">Voltar para entrar</a>
      </div>
    </form>
  );
}

export function ResetPasswordForm({
  readToken = readAndClearToken,
}: {
  readToken?: () => string | null;
}) {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [badLink, setBadLink] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | undefined>();

  useEffect(() => setToken(readToken()), [readToken]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPasswordError(undefined);
    if (password !== confirm) return setPasswordError('As duas senhas não são iguais.');
    setBusy(true);
    const r = await api('POST', '/v1/auth/password/reset', { token, password });
    setBusy(false);
    if (r.ok) return setDone(true);
    if (r.error?.code === 'senha_fraca') setPasswordError(r.error.message);
    else if (r.error?.code === 'link_invalido') setBadLink(true);
    else setError(r.error?.message ?? 'Não foi possível trocar a senha.');
  }

  if (token === undefined) return null;
  if (done) {
    return (
      <Alert kind="sucesso">
        Senha trocada. Por segurança, todos os acessos abertos da conta foram encerrados.{' '}
        <a href="/entrar">Entrar com a nova senha</a>.
      </Alert>
    );
  }
  if (token === null || badLink) return <Alert kind="aviso">{BAD_LINK}</Alert>;
  return (
    <form onSubmit={submit} className="mc-stack form-narrow" aria-busy={busy}>
      {error && <Alert kind="erro">{error}</Alert>}
      <Field
        label="Nova senha"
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
      <Field
        label="Repita a nova senha"
        name="senha2"
        type="password"
        autoComplete="new-password"
        required
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
      />
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar nova senha'}
        </Button>
      </div>
    </form>
  );
}

export function ConfirmEmail({
  readToken = readAndClearToken,
}: {
  readToken?: () => string | null;
}) {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [state, setState] = useState<'pronto' | 'enviando' | 'ok' | 'invalido' | 'erro'>('pronto');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setToken(readToken()), [readToken]);

  async function confirmNow() {
    setState('enviando');
    const r = await api('POST', '/v1/auth/email/verify', { token });
    if (r.ok) return setState('ok');
    if (r.error?.code === 'link_invalido') return setState('invalido');
    setError(r.error?.message ?? 'Não foi possível confirmar agora.');
    setState('erro');
  }

  if (token === undefined) return null;
  if (state === 'ok') {
    return (
      <Alert kind="sucesso">
        E-mail confirmado. Obrigado! <a href="/conta">Ir para a minha conta</a>.
      </Alert>
    );
  }
  if (token === null || state === 'invalido') {
    return (
      <Alert kind="aviso">
        Este link não vale mais: ele já foi usado, venceu ou foi trocado por um mais novo. Entre na
        sua conta e peça outro em <a href="/conta">Minha conta</a>.
      </Alert>
    );
  }
  return (
    <div className="mc-stack form-narrow">
      {error && <Alert kind="erro">{error}</Alert>}
      <p>Toque no botão para confirmar que este e-mail é seu.</p>
      <div>
        <Button onClick={() => void confirmNow()} disabled={state === 'enviando'}>
          {state === 'enviando' ? 'Confirmando…' : 'Confirmar meu e-mail'}
        </Button>
      </div>
    </div>
  );
}

/** Aviso na conta quando o e-mail ainda não foi confirmado (some se o e-mail do sistema estiver desligado). */
export function EmailStatus() {
  const [info, setInfo] = useState<{ email: string; verified: boolean } | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void api<{ email: string; verified: boolean }>('GET', '/v1/auth/email').then((r) => {
      if (alive && r.ok && r.data) setInfo(r.data);
    });
    return () => {
      alive = false;
    };
  }, []);

  async function resend() {
    setBusy(true);
    setError(null);
    const r = await api<{ verified: boolean }>('POST', '/v1/auth/email/resend');
    setBusy(false);
    if (r.ok && r.data?.verified) return setInfo((i) => (i ? { ...i, verified: true } : i));
    if (r.ok) return setSent(true);
    setError(r.error?.message ?? 'Não foi possível reenviar agora.');
  }

  if (!info || info.verified) return null;
  return (
    <Alert kind="aviso">
      <span className="mc-stack">
        <span>
          Confirme o seu e-mail: mandamos um link para <strong>{info.email}</strong>. É por ele que
          avisamos quando um pedido seu é decidido e que você recupera a senha.
        </span>
        {sent ? (
          <span>Link reenviado. Confira também a caixa de spam.</span>
        ) : (
          <span>
            <Button variant="secondary" onClick={() => void resend()} disabled={busy}>
              {busy ? 'Reenviando…' : 'Reenviar o link'}
            </Button>
          </span>
        )}
        {error && <span>{error}</span>}
      </span>
    </Alert>
  );
}
