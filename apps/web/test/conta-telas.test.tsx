// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { LoginForm, MfaVerifyForm, RegisterForm } from '../src/components/AuthForms';
import { ClaimForm, MyClaims } from '../src/components/ClaimForms';
import { ModerationQueue } from '../src/components/Moderation';
import { SecurityPanel, groupSecret } from '../src/components/Security';
import { AccountGate } from '../src/components/session';
import { go, setCsrf, type SessionPayload } from '../src/lib/browser-api';
import type * as BrowserApi from '../src/lib/browser-api';

vi.mock('../src/lib/browser-api', async (importOriginal) => ({
  ...(await importOriginal<typeof BrowserApi>()),
  go: vi.fn(),
}));

type Handler = (body: unknown, url: URL) => Response | Promise<Response>;
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });
const err = (status: number, code: string, message: string) =>
  json(status, { error: { code, message } });

/** Roteia o `fetch` por "MÉTODO /caminho" (sem /api e sem query) e guarda as chamadas na ordem. */
function mockApi(routes: Record<string, Handler>) {
  const calls: { key: string; url: URL; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://site.test');
      const key = `${init?.method ?? 'GET'} ${url.pathname.replace(/^\/api/, '')}`;
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ key, url, body });
      const handler = routes[key];
      if (!handler) throw new Error(`rota não prevista no teste: ${key}`);
      return handler(body, url);
    }),
  );
  return calls;
}

const session = (
  mfa: SessionPayload['mfa']['state'],
  extra: Partial<SessionPayload> = {},
): SessionPayload => ({
  user: { id: 'u1', email: 'ana@exemplo.test', name: 'Ana Souza' },
  mfa: { state: mfa, complete: mfa === 'nao_exigido' || mfa === 'verificado' },
  csrfToken: 'csrf-1',
  ...extra,
});

const pdf = (name = 'contrato.pdf') =>
  new File(['%PDF-1.4 conteúdo'], name, { type: 'application/pdf' });
const type = (label: RegExp | string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pick = (label: RegExp | string, ...files: File[]) =>
  fireEvent.change(screen.getByLabelText(label), { target: { files } });

beforeEach(() => {
  setCsrf('');
  vi.mocked(go).mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('entrar, criar conta e 2º fator', () => {
  it('login: envia e-mail e senha, e segue para o destino seguro', async () => {
    const calls = mockApi({ 'POST /v1/auth/login': () => json(200, session('nao_exigido')) });
    const navigate = vi.fn();
    render(<LoginForm next="/conta/pedidos" navigate={navigate} />);
    type('E-mail', 'ana@exemplo.test');
    type('Senha', 'uma frase bem longa');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/conta/pedidos'));
    expect(calls[0]!.body).toEqual({ email: 'ana@exemplo.test', password: 'uma frase bem longa' });
  });

  it('login: destino malicioso vira /conta; 2º fator pendente leva à verificação', async () => {
    mockApi({ 'POST /v1/auth/login': () => json(200, session('pendente')) });
    const navigate = vi.fn();
    render(<LoginForm next="https://evil.example" navigate={navigate} />);
    type('E-mail', 'ana@exemplo.test');
    type('Senha', 'x'.repeat(12));
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/conta/verificacao?next=%2Fconta'));
  });

  it('login: erro aparece como alerta, a senha é limpa e o e-mail permanece', async () => {
    mockApi({
      'POST /v1/auth/login': () => err(401, 'credenciais_invalidas', 'E-mail ou senha incorretos.'),
    });
    const navigate = vi.fn();
    render(<LoginForm navigate={navigate} />);
    type('E-mail', 'ana@exemplo.test');
    type('Senha', 'errada errada');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha incorretos.');
    expect(screen.getByLabelText('Senha')).toHaveValue('');
    expect(screen.getByLabelText('E-mail')).toHaveValue('ana@exemplo.test');
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled();
  });

  it('cadastro: senha fraca aparece junto do campo; sucesso segue para o destino', async () => {
    let n = 0;
    const calls = mockApi({
      'POST /v1/auth/register': () =>
        n++ === 0
          ? err(400, 'senha_fraca', 'Escolha uma senha menos comum.')
          : json(201, session('nao_exigido')),
    });
    const navigate = vi.fn();
    render(<RegisterForm next="/conta/pedidos" navigate={navigate} />);
    type('Seu nome', 'Ana Souza');
    type('E-mail', 'ana@exemplo.test');
    type(/^Senha/, '1234567890');
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    const field = await screen.findByLabelText(/^Senha/);
    await waitFor(() => expect(field).toHaveAccessibleDescription(/menos comum/));
    expect(field).toBeInvalid();
    expect(navigate).not.toHaveBeenCalled();
    type(/^Senha/, 'uma frase bem longa e rara');
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/conta/pedidos'));
    expect(calls[1]!.body).toMatchObject({ name: 'Ana Souza', email: 'ana@exemplo.test' });
  });

  it('verificação: código do aplicativo, ou código de recuperação ao trocar o modo', async () => {
    const calls = mockApi({
      'POST /v1/auth/mfa/verify': () =>
        json(200, { mfa: { state: 'verificado', complete: true }, recoveryCodesLeft: null }),
    });
    const navigate = vi.fn();
    render(<MfaVerifyForm next="/moderacao/teixeira-de-freitas" navigate={navigate} />);
    type(/aplicativo autenticador/, '123456');
    fireEvent.click(screen.getByRole('button', { name: 'Verificar' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/moderacao/teixeira-de-freitas'));
    expect(calls[0]!.body).toEqual({ code: '123456' });

    cleanup();
    render(<MfaVerifyForm navigate={navigate} />);
    fireEvent.click(screen.getByRole('button', { name: /usar código de recuperação/ }));
    type('Código de recuperação', 'ABCD-EFGH-IJKL');
    fireEvent.click(screen.getByRole('button', { name: 'Verificar' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]!.body).toEqual({ recoveryCode: 'ABCD-EFGH-IJKL' });
  });

  it('formulários sem violações de acessibilidade (axe)', async () => {
    const a = render(<LoginForm />);
    expect(await axe(a.container)).toHaveNoViolations();
    a.unmount();
    const b = render(<RegisterForm />);
    expect(await axe(b.container)).toHaveNoViolations();
    b.unmount();
    const c = render(<MfaVerifyForm />);
    expect(await axe(c.container)).toHaveNoViolations();
  });
});

describe('porteiro das telas de conta', () => {
  it('sem sessão manda entrar e volta para a mesma tela depois', async () => {
    mockApi({ 'GET /v1/auth/me': () => err(401, 'nao_autenticado', 'Entre.') });
    render(<AccountGate here="/conta/pedidos">{() => <p>segredo</p>}</AccountGate>);
    await waitFor(() => expect(go).toHaveBeenCalledWith('/entrar?next=%2Fconta%2Fpedidos'));
    expect(screen.queryByText('segredo')).not.toBeInTheDocument();
  });

  it('2º fator pendente ou obrigatório sem cadastro leva à tela certa; sem isso, mostra o conteúdo', async () => {
    mockApi({ 'GET /v1/auth/me': () => json(200, session('pendente')) });
    const a = render(<AccountGate here="/conta">{() => <p>segredo</p>}</AccountGate>);
    await waitFor(() => expect(go).toHaveBeenCalledWith('/conta/verificacao?next=%2Fconta'));
    expect(screen.queryByText('segredo')).not.toBeInTheDocument();
    a.unmount();

    mockApi({ 'GET /v1/auth/me': () => json(200, session('cadastro_obrigatorio')) });
    const b = render(<AccountGate here="/conta">{() => <p>segredo</p>}</AccountGate>);
    await waitFor(() => expect(go).toHaveBeenCalledWith('/conta/seguranca?next=%2Fconta'));
    b.unmount();

    mockApi({ 'GET /v1/auth/me': () => json(200, session('verificado')) });
    render(<AccountGate here="/conta">{() => <p>segredo</p>}</AccountGate>);
    expect(await screen.findByText('segredo')).toBeInTheDocument();
  });

  it('servidor fora do ar mostra erro com nova tentativa, sem mandar entrar', async () => {
    mockApi({ 'GET /v1/auth/me': () => json(500, {}) });
    render(<AccountGate here="/conta">{() => <p>segredo</p>}</AccountGate>);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar sua conta',
    );
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
    expect(go).not.toHaveBeenCalled();
  });
});

describe('pedido de posse (Sou o dono)', () => {
  const claimUrl = 'POST /v1/cities/teixeira-de-freitas/businesses/padaria-estrela/claims';
  const form = (navigate = vi.fn()) =>
    render(
      <ClaimForm
        city="teixeira-de-freitas"
        slug="padaria-estrela"
        businessName="Padaria Estrela"
        navigate={navigate}
      />,
    );

  it('exige pelo menos um documento e não chama a API sem ele', () => {
    const calls = mockApi({});
    form();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    expect(screen.getByLabelText('Documentos de prova')).toHaveAccessibleDescription(
      /pelo menos um documento/,
    );
    expect(calls).toHaveLength(0);
  });

  it('recusa arquivo de tipo ou tamanho errados antes de enviar', () => {
    const calls = mockApi({});
    form();
    pick('Documentos de prova', new File(['GIF89a'], 'foto.gif', { type: 'image/gif' }));
    expect(screen.getByLabelText('Documentos de prova')).toHaveAccessibleDescription(
      /PDF, JPEG ou PNG/,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    expect(calls).toHaveLength(0);
    pick('Documentos de prova', pdf('1.pdf'), pdf('2.pdf'), pdf('3.pdf'), pdf('4.pdf'));
    expect(screen.getByLabelText('Documentos de prova')).toHaveAccessibleDescription(/no máximo 3/);
  });

  it('cria o pedido e envia os documentos na ordem; só então vai para "Meus pedidos"', async () => {
    const calls = mockApi({
      [claimUrl]: () => json(201, { id: 'c1', status: 'pendente' }),
      'POST /v1/claims/c1/evidence': () => json(201, { id: 'ev' }),
    });
    const navigate = vi.fn();
    form(navigate);
    fireEvent.change(screen.getByLabelText('Seu vínculo com a empresa'), {
      target: { value: 'socio' },
    });
    type(/Mensagem para a moderação/, '  Sou sócio desde 2019.  ');
    pick('Documentos de prova', pdf('a.pdf'), pdf('b.pdf'));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/conta/pedidos?novo=1'));
    expect(calls.map((c) => c.key)).toEqual([
      claimUrl,
      'POST /v1/claims/c1/evidence',
      'POST /v1/claims/c1/evidence',
    ]);
    expect(calls[0]!.body).toEqual({ relationship: 'socio', message: 'Sou sócio desde 2019.' });
    expect(calls[1]!.body).toMatchObject({ filename: 'a.pdf', contentType: 'application/pdf' });
    expect(calls[2]!.body).toMatchObject({ filename: 'b.pdf' });
  });

  it('falha ao subir um documento: avisa, aponta "Meus pedidos" e não navega', async () => {
    mockApi({
      [claimUrl]: () => json(201, { id: 'c1', status: 'pendente' }),
      'POST /v1/claims/c1/evidence': () =>
        err(
          415,
          'arquivo_invalido',
          'O conteúdo do arquivo não corresponde a um PDF, JPEG ou PNG.',
        ),
    });
    const navigate = vi.fn();
    form(navigate);
    pick('Documentos de prova', pdf('falso.pdf'));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    const status = (await screen.findByText(/O pedido foi criado/)).closest(
      '[role="status"]',
    ) as HTMLElement;
    expect(status).toHaveTextContent('O pedido foi criado');
    expect(status).toHaveTextContent('falso.pdf');
    expect(within(status).getByRole('link', { name: 'Ir para Meus pedidos' })).toHaveAttribute(
      'href',
      '/conta/pedidos',
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it('pedido recusado pela regra (já existe um aberto) mostra o motivo e não sobe documento', async () => {
    const calls = mockApi({
      [claimUrl]: () =>
        err(409, 'claim_ja_existe', 'Você já tem um pedido aberto para esta empresa.'),
    });
    form();
    pick('Documentos de prova', pdf());
    fireEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Você já tem um pedido aberto');
    expect(calls).toHaveLength(1);
  });

  it('formulário sem violações de acessibilidade (axe) e com o aviso de privacidade', async () => {
    const { container } = form();
    expect(screen.getByText(/apagados 90 dias depois da decisão/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('meus pedidos', () => {
  const claim = (over: Record<string, unknown> = {}) => ({
    id: 'c1',
    status: 'pendente',
    relationship: 'proprietario',
    message: null,
    decisionReason: null,
    createdAt: '2026-11-28T12:00:00.000Z',
    decidedAt: null,
    business: {
      id: 'b1',
      slug: 'padaria-estrela',
      name: 'Padaria Estrela',
      city: 'teixeira-de-freitas',
    },
    evidenceCount: 1,
    ...over,
  });
  const detail = {
    ...claim(),
    evidence: [
      {
        id: 'ev1',
        filename: 'contrato.pdf',
        contentType: 'application/pdf',
        sizeBytes: 150 * 1024,
        createdAt: '2026-11-28T12:01:00.000Z',
      },
    ],
  };

  it('lista vazia explica como começar', async () => {
    mockApi({ 'GET /v1/me/claims': () => json(200, { items: [] }) });
    render(<MyClaims />);
    expect(await screen.findByText('Você ainda não fez nenhum pedido')).toBeInTheDocument();
  });

  it('pedido em análise mostra documentos e só cancela depois de confirmar', async () => {
    let listed = [claim()];
    const calls = mockApi({
      'GET /v1/me/claims': () => json(200, { items: listed }),
      'GET /v1/claims/c1': () => json(200, detail),
      'POST /v1/claims/c1/cancel': () => {
        listed = [claim({ status: 'cancelada' })];
        return json(204);
      },
    });
    const { container } = render(<MyClaims justCreated />);
    expect(await screen.findByText('Padaria Estrela')).toBeInTheDocument();
    expect(screen.getByText('Pedido enviado')).toBeInTheDocument();
    expect(screen.getByText('Em análise')).toBeInTheDocument();
    const link = await screen.findByRole('link', { name: 'contrato.pdf' });
    expect(link).toHaveAttribute('href', '/api/v1/claims/c1/evidence/ev1');
    expect(await axe(container)).toHaveNoViolations();

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar pedido' }));
    expect(calls.some((c) => c.key.endsWith('/cancel'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Sim, cancelar o pedido' }));
    expect(await screen.findByText('Cancelado')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /v1/claims/c1/cancel')).toBe(true);
  });

  it('voltar na confirmação não cancela', async () => {
    const calls = mockApi({
      'GET /v1/me/claims': () => json(200, { items: [claim()] }),
      'GET /v1/claims/c1': () => json(200, detail),
    });
    render(<MyClaims />);
    await screen.findByText('Padaria Estrela');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar pedido' }));
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.getByRole('button', { name: 'Cancelar pedido' })).toBeInTheDocument();
    expect(calls.some((c) => c.key.endsWith('/cancel'))).toBe(false);
  });

  it('mais um documento: sobe e atualiza a lista', async () => {
    let evidence = detail.evidence;
    const calls = mockApi({
      'GET /v1/me/claims': () => json(200, { items: [claim()] }),
      'GET /v1/claims/c1': () => json(200, { ...detail, evidence }),
      'POST /v1/claims/c1/evidence': () => {
        evidence = [
          ...evidence,
          {
            id: 'ev2',
            filename: 'rg.pdf',
            contentType: 'application/pdf',
            sizeBytes: 2048,
            createdAt: '2026-11-28T12:05:00.000Z',
          },
        ];
        return json(201, { id: 'ev2' });
      },
    });
    render(<MyClaims />);
    await screen.findByRole('link', { name: 'contrato.pdf' });
    pick('Enviar mais um documento', pdf('rg.pdf'));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar documento' }));
    expect(await screen.findByRole('link', { name: 'rg.pdf' })).toBeInTheDocument();
    expect(calls.filter((c) => c.key === 'POST /v1/claims/c1/evidence')).toHaveLength(1);
  });

  it('aprovado e rejeitado mostram a decisão; rejeitado mostra o motivo escrito pela moderação', async () => {
    mockApi({
      'GET /v1/me/claims': () =>
        json(200, {
          items: [
            claim({ id: 'c2', status: 'aprovada', decisionReason: null }),
            claim({
              id: 'c3',
              status: 'rejeitada',
              decisionReason: 'O documento enviado está ilegível.',
            }),
          ],
        }),
    });
    render(<MyClaims />);
    expect(await screen.findByText('Você é responsável por esta empresa')).toBeInTheDocument();
    expect(screen.getByText('O pedido não foi aprovado')).toBeInTheDocument();
    expect(screen.getByText(/O documento enviado está ilegível\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar pedido' })).not.toBeInTheDocument();
  });

  it('erro de carga oferece nova tentativa', async () => {
    let n = 0;
    mockApi({ 'GET /v1/me/claims': () => (n++ === 0 ? json(500, {}) : json(200, { items: [] })) });
    render(<MyClaims />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Você ainda não fez nenhum pedido')).toBeInTheDocument();
  });
});

describe('segurança da conta', () => {
  const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'; // check-secrets:allow (chave fictícia de teste)
  const enroll = () =>
    json(200, { secret: SECRET, otpauthUri: `otpauth://totp/MinhaCidade360:ana?secret=${SECRET}` });

  it('groupSecret separa a chave em blocos de 4', () => {
    expect(groupSecret('ABCDEFGHIJ')).toBe('ABCD EFGH IJ');
  });

  it('ativar o 2º fator: chave, confirmação, códigos de recuperação e só então continuar', async () => {
    const calls = mockApi({
      'POST /v1/auth/mfa/enroll': enroll,
      'POST /v1/auth/mfa/confirm': () => json(200, { recoveryCodes: ['AAAA-1111', 'BBBB-2222'] }),
    });
    const onChanged = vi.fn();
    const { container } = render(
      <SecurityPanel session={session('nao_exigido')} onChanged={onChanged} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ativar verificação em duas etapas' }));
    expect(await screen.findByTestId('chave-2fa')).toHaveTextContent(groupSecret(SECRET));
    expect(screen.getByRole('link', { name: /abrir direto no aplicativo/ })).toHaveAttribute(
      'href',
      expect.stringMatching(/^otpauth:\/\/totp\//),
    );
    expect(await axe(container)).toHaveNoViolations();

    type('Código do aplicativo', '123456');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e ativar' }));
    const codes = await screen.findByTestId('codigos-recuperacao');
    expect(
      within(codes)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['AAAA-1111', 'BBBB-2222']);
    expect(calls[1]!.body).toEqual({ code: '123456' });

    const next = screen.getByRole('button', { name: 'Continuar' });
    fireEvent.click(next);
    expect(onChanged).not.toHaveBeenCalled(); // "indisponível" até marcar que guardou
    fireEvent.click(screen.getByRole('checkbox', { name: /Guardei os códigos/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it('com destino (veio de tela que exigia o 2º fator), volta para lá em vez de só recarregar', async () => {
    mockApi({
      'POST /v1/auth/mfa/enroll': enroll,
      'POST /v1/auth/mfa/confirm': () => json(200, { recoveryCodes: ['AAAA-1111'] }),
    });
    const navigate = vi.fn();
    const onChanged = vi.fn();
    render(
      <SecurityPanel
        session={session('cadastro_obrigatorio')}
        next="/moderacao/teixeira-de-freitas"
        onChanged={onChanged}
        navigate={navigate}
      />,
    );
    expect(screen.getByText('Sua função exige verificação em duas etapas')).toBeInTheDocument();
    expect(screen.queryByText('Trocar a senha')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ativar verificação em duas etapas' }));
    await screen.findByTestId('chave-2fa');
    type('Código do aplicativo', '654321');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e ativar' }));
    await screen.findByTestId('codigos-recuperacao');
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(navigate).toHaveBeenCalledWith('/moderacao/teixeira-de-freitas');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('código errado: mostra o erro, limpa o campo e continua na configuração', async () => {
    mockApi({
      'POST /v1/auth/mfa/enroll': enroll,
      'POST /v1/auth/mfa/confirm': () =>
        err(
          400,
          'codigo_invalido',
          'Código inválido. Confira o aplicativo autenticador e tente de novo.',
        ),
    });
    render(<SecurityPanel session={session('nao_exigido')} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ativar verificação em duas etapas' }));
    await screen.findByTestId('chave-2fa');
    type('Código do aplicativo', '000000');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e ativar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Código inválido');
    expect(screen.getByLabelText('Código do aplicativo')).toHaveValue('');
    expect(screen.queryByTestId('codigos-recuperacao')).not.toBeInTheDocument();
  });

  it('2º fator ativo: mostra "Ativa" e não oferece reativar; troca de senha informa o efeito', async () => {
    const calls = mockApi({ 'POST /v1/auth/password': () => json(204) });
    const { container } = render(
      <SecurityPanel session={session('verificado')} onChanged={vi.fn()} />,
    );
    expect(screen.getByText('Ativa')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ativar verificação/ })).not.toBeInTheDocument();
    type('Senha atual', 'senha antiga muito longa');
    type('Nova senha', 'senha nova ainda mais longa');
    fireEvent.click(screen.getByRole('button', { name: 'Trocar senha' }));
    expect(await screen.findByText('Senha alterada')).toBeInTheDocument();
    expect(screen.getByText(/outros acessos/)).toBeInTheDocument();
    expect(calls[0]!.body).toEqual({
      currentPassword: 'senha antiga muito longa',
      newPassword: 'senha nova ainda mais longa',
    });
    expect(screen.getByLabelText('Senha atual')).toHaveValue('');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('troca de senha: senha atual errada e senha fraca mostram a mensagem certa', async () => {
    let n = 0;
    mockApi({
      'POST /v1/auth/password': () =>
        n++ === 0
          ? err(401, 'senha_atual_incorreta', 'A senha atual está incorreta.')
          : err(400, 'senha_fraca', 'Use uma senha mais longa.'),
    });
    render(<SecurityPanel session={session('nao_exigido')} onChanged={vi.fn()} />);
    type('Senha atual', 'errada errada errada');
    type('Nova senha', 'senha nova ainda mais longa');
    fireEvent.click(screen.getByRole('button', { name: 'Trocar senha' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A senha atual está incorreta.');
    fireEvent.click(screen.getByRole('button', { name: 'Trocar senha' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Nova senha')).toHaveAccessibleDescription(/senha mais longa/),
    );
  });
});

describe('fila da moderação', () => {
  const item = (over: Record<string, unknown> = {}) => ({
    id: 'c1',
    status: 'pendente',
    relationship: 'socio',
    message: 'Sou sócio desde 2019.',
    decisionReason: null,
    createdAt: '2026-11-28T12:00:00.000Z',
    decidedAt: null,
    business: {
      id: 'b1',
      slug: 'padaria-estrela',
      name: 'Padaria Estrela',
      city: 'teixeira-de-freitas',
    },
    evidenceCount: 2,
    requester: { name: 'Ana Souza', email: 'ana@exemplo.test' },
    ...over,
  });
  const queue =
    (items: unknown[], nextCursor: string | null = null) =>
    () =>
      json(200, { items, nextCursor });
  const q = 'GET /v1/cities/teixeira-de-freitas/claims';
  const render_ = () =>
    render(<ModerationQueue city="teixeira-de-freitas" cityName="Teixeira de Freitas" />);

  it('mostra quem pediu, o vínculo e a mensagem; pede os pendentes mais antigos primeiro', async () => {
    const calls = mockApi({ [q]: queue([item()]) });
    const { container } = render_();
    expect(await screen.findByText('Padaria Estrela')).toBeInTheDocument();
    expect(screen.getByText(/ana@exemplo\.test/)).toBeInTheDocument();
    expect(screen.getByText(/Sócio\(a\)/)).toBeInTheDocument();
    expect(screen.getByText('Sou sócio desde 2019.')).toBeInTheDocument();
    expect(calls[0]!.url.searchParams.get('status')).toBe('pendente');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('aprovar sem documento fica indisponível e explica o motivo; nada é enviado', async () => {
    const calls = mockApi({ [q]: queue([item({ evidenceCount: 0 })]) });
    render_();
    const approve = await screen.findByRole('button', { name: 'Aprovar' });
    expect(approve).toHaveAttribute('aria-disabled', 'true');
    expect(approve).toHaveAccessibleDescription(/pelo menos um documento/);
    fireEvent.click(approve);
    expect(calls.some((c) => c.key.endsWith('/decision'))).toBe(false);
  });

  it('aprova com documento e recarrega a fila', async () => {
    let items = [item()];
    const calls = mockApi({
      [q]: () => json(200, { items, nextCursor: null }),
      'POST /v1/claims/c1/decision': () => {
        items = [];
        return json(204);
      },
    });
    render_();
    fireEvent.click(await screen.findByRole('button', { name: 'Aprovar' }));
    expect(await screen.findByText('Nenhum pedido esperando')).toBeInTheDocument();
    expect(calls.find((c) => c.key.endsWith('/decision'))!.body).toEqual({ decision: 'aprovar' });
  });

  it('rejeitar exige motivo de pelo menos 10 caracteres e o envia', async () => {
    let items = [item()];
    const calls = mockApi({
      [q]: () => json(200, { items, nextCursor: null }),
      'POST /v1/claims/c1/decision': () => {
        items = [];
        return json(204);
      },
    });
    render_();
    fireEvent.click(await screen.findByRole('button', { name: 'Rejeitar…' }));
    type('Motivo da rejeição', 'curto');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar rejeição' }));
    expect(screen.getByLabelText('Motivo da rejeição')).toHaveAccessibleDescription(
      /pelo menos 10 caracteres/,
    );
    expect(calls.some((c) => c.key.endsWith('/decision'))).toBe(false);
    type('Motivo da rejeição', '  O documento enviado está ilegível.  ');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar rejeição' }));
    await screen.findByText('Nenhum pedido esperando');
    expect(calls.find((c) => c.key.endsWith('/decision'))!.body).toEqual({
      decision: 'rejeitar',
      reason: 'O documento enviado está ilegível.',
    });
  });

  it('decisão recusada pela regra (ex.: o próprio solicitante) mostra o motivo', async () => {
    mockApi({
      [q]: queue([item()]),
      'POST /v1/claims/c1/decision': () =>
        err(403, 'claim_proprio_pedido', 'Quem fez o pedido não pode decidi-lo.'),
    });
    render_();
    fireEvent.click(await screen.findByRole('button', { name: 'Aprovar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Quem fez o pedido não pode decidi-lo.',
    );
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeInTheDocument();
  });

  it('ver documentos carrega a lista com link de download como anexo', async () => {
    mockApi({
      [q]: queue([item()]),
      'GET /v1/claims/c1': () =>
        json(200, {
          ...item(),
          evidence: [
            {
              id: 'ev1',
              filename: 'contrato.pdf',
              contentType: 'application/pdf',
              sizeBytes: 2048,
              createdAt: '2026-11-28T12:01:00.000Z',
            },
          ],
        }),
    });
    render_();
    fireEvent.click(await screen.findByRole('button', { name: 'Ver documentos' }));
    const link = await screen.findByRole('link', { name: 'contrato.pdf' });
    expect(link).toHaveAttribute('href', '/api/v1/claims/c1/evidence/ev1');
    expect(screen.getByRole('button', { name: 'Ocultar documentos' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('trocar de aba pede outra situação; pedidos decididos não têm botões de decisão', async () => {
    const calls = mockApi({
      [q]: (_b, url) =>
        json(200, {
          items:
            url.searchParams.get('status') === 'aprovada'
              ? [item({ status: 'aprovada', decisionReason: null })]
              : [],
          nextCursor: null,
        }),
    });
    render_();
    await screen.findByText('Nenhum pedido esperando');
    fireEvent.click(screen.getByRole('button', { name: 'Aprovados' }));
    expect(await screen.findByText('Padaria Estrela')).toBeInTheDocument();
    expect(calls.at(-1)!.url.searchParams.get('status')).toBe('aprovada');
    expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aprovados' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('paginação: "Mostrar mais" manda o cursor e acrescenta à lista', async () => {
    const calls = mockApi({
      [q]: (_b, url) =>
        url.searchParams.get('cursor')
          ? json(200, {
              items: [
                item({
                  id: 'c2',
                  business: {
                    id: 'b2',
                    slug: 'farmacia',
                    name: 'Farmácia Central',
                    city: 'teixeira-de-freitas',
                  },
                }),
              ],
              nextCursor: null,
            })
          : json(200, { items: [item()], nextCursor: 'CUR1' }),
    });
    render_();
    await screen.findByText('Padaria Estrela');
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar mais' }));
    expect(await screen.findByText('Farmácia Central')).toBeInTheDocument();
    expect(screen.getByText('Padaria Estrela')).toBeInTheDocument();
    expect(calls.at(-1)!.url.searchParams.get('cursor')).toBe('CUR1');
    expect(screen.queryByRole('button', { name: 'Mostrar mais' })).not.toBeInTheDocument();
  });

  it('sem permissão na cidade: mensagem clara, sem lista', async () => {
    mockApi({ [q]: () => err(403, 'claim_sem_permissao', 'Sem permissão.') });
    render_();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Você não tem acesso à moderação de Teixeira de Freitas.',
    );
  });
});
