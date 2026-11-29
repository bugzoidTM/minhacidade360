// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import {
  ConfirmEmail,
  EmailStatus,
  ForgotPasswordForm,
  ResetPasswordForm,
  tokenFromHash,
} from '../src/components/EmailForms';
import { LoginForm } from '../src/components/AuthForms';
import { setCsrf } from '../src/lib/browser-api';
import { err, json, mockApi } from './mock-api';
import { vi } from 'vitest';

const TOKEN = 'A'.repeat(20) + '_-' + 'b'.repeat(21);
const type = (label: RegExp | string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => setCsrf('csrf-1'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('token do link', () => {
  it('só aceita #t= com 43 caracteres base64url', () => {
    expect(tokenFromHash(`#t=${TOKEN}`)).toBe(TOKEN);
    expect(tokenFromHash(`#t=${TOKEN}x`)).toBeNull();
    expect(tokenFromHash('#t=<script>')).toBeNull();
    expect(tokenFromHash('')).toBeNull();
  });

  it('a tela lê o fragmento e o apaga da barra de endereço', async () => {
    window.history.replaceState(null, '', `/confirmar-email#t=${TOKEN}`);
    const calls = mockApi({ 'POST /v1/auth/email/verify': () => json(200, { verified: true }) });
    render(<ConfirmEmail />);
    await screen.findByRole('button', { name: 'Confirmar meu e-mail' });
    expect(window.location.hash).toBe('');
    expect(window.location.pathname).toBe('/confirmar-email');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar meu e-mail' }));
    await screen.findByText(/E-mail confirmado/);
    expect(calls[0]!.body).toEqual({ token: TOKEN });
  });
});

describe('esqueci a senha', () => {
  it('envia o e-mail e mostra a mesma mensagem neutra', async () => {
    const calls = mockApi({ 'POST /v1/auth/password/forgot': () => json(202, { ok: true }) });
    const { container } = render(<ForgotPasswordForm />);
    expect(await axe(container)).toHaveNoViolations();
    type('E-mail', 'ana@exemplo.test');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar link' }));
    await screen.findByText(/Se existir uma conta com o e-mail/);
    expect(calls[0]!.body).toEqual({ email: 'ana@exemplo.test' });
  });

  it('e-mail do sistema desligado (404) => manda falar com o suporte', async () => {
    mockApi({ 'POST /v1/auth/password/forgot': () => err(404, 'not_found', 'x') });
    render(<ForgotPasswordForm />);
    type('E-mail', 'ana@exemplo.test');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar link' }));
    await screen.findByText(/não está disponível agora/);
  });

  it('a tela de entrar leva ao "esqueci a senha"', () => {
    render(<LoginForm />);
    expect(screen.getByRole('link', { name: 'Esqueci a senha' }).getAttribute('href')).toBe(
      '/esqueci-a-senha',
    );
  });
});

describe('nova senha', () => {
  it('confere a repetição antes de chamar a API; senha fraca aparece no campo; sucesso manda entrar', async () => {
    const calls = mockApi({
      'POST /v1/auth/password/reset': (body) =>
        (body as { password: string }).password === 'curta demais'
          ? err(400, 'senha_fraca', 'A senha precisa de pelo menos 10 caracteres.')
          : new Response(null, { status: 204 }),
    });
    const { container } = render(<ResetPasswordForm readToken={() => TOKEN} />);
    await screen.findByLabelText('Nova senha');
    expect(await axe(container)).toHaveNoViolations();
    type('Nova senha', 'girassol janela trem azul');
    type('Repita a nova senha', 'outra coisa qualquer');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
    await screen.findByText('As duas senhas não são iguais.');
    expect(calls).toHaveLength(0);
    type('Nova senha', 'curta demais');
    type('Repita a nova senha', 'curta demais');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
    await screen.findByText('A senha precisa de pelo menos 10 caracteres.');
    type('Nova senha', 'girassol janela trem azul');
    type('Repita a nova senha', 'girassol janela trem azul');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
    await screen.findByText(/Senha trocada/);
    expect(calls.at(-1)!.body).toEqual({ token: TOKEN, password: 'girassol janela trem azul' });
    expect(screen.getByRole('link', { name: 'Entrar com a nova senha' })).toBeTruthy();
  });

  it('sem token ou link vencido => explica e oferece link novo', async () => {
    render(<ResetPasswordForm readToken={() => null} />);
    await screen.findByText(/Este link não vale mais/);
    expect(screen.getByRole('link', { name: 'Pedir um link novo' }).getAttribute('href')).toBe(
      '/esqueci-a-senha',
    );
    cleanup();
    mockApi({ 'POST /v1/auth/password/reset': () => err(400, 'link_invalido', 'x') });
    render(<ResetPasswordForm readToken={() => TOKEN} />);
    await screen.findByLabelText('Nova senha');
    type('Nova senha', 'girassol janela trem azul');
    type('Repita a nova senha', 'girassol janela trem azul');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
    await screen.findByText(/Este link não vale mais/);
  });
});

describe('aviso de e-mail não confirmado', () => {
  it('mostra o aviso e reenvia; confirmado ou e-mail desligado => nada aparece', async () => {
    const calls = mockApi({
      'GET /v1/auth/email': () => json(200, { email: 'ana@exemplo.test', verified: false }),
      'POST /v1/auth/email/resend': () => json(202, { verified: false, sent: true }),
    });
    const { container } = render(<EmailStatus />);
    await screen.findByText(/Confirme o seu e-mail/);
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(screen.getByRole('button', { name: 'Reenviar o link' }));
    await screen.findByText(/Link reenviado/);
    expect(calls.at(-1)!.key).toBe('POST /v1/auth/email/resend');
    cleanup();

    mockApi({ 'GET /v1/auth/email': () => json(200, { email: 'a@b.cd', verified: true }) });
    const ok = render(<EmailStatus />);
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled());
    expect(ok.container.textContent).toBe('');
    cleanup();

    mockApi({ 'GET /v1/auth/email': () => err(404, 'not_found', 'x') });
    const off = render(<EmailStatus />);
    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled());
    expect(off.container.textContent).toBe('');
  });
});
