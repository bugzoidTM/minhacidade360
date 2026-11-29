// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { CorrectionForm, MyFeedback, ReportForm } from '../src/components/FeedbackForms';
import {
  CorrectionsQueue,
  ModerationPanel,
  ReportsQueue,
  SuspendedList,
} from '../src/components/ModerationQueues';
import { ProfileEditor } from '../src/components/ProfileEditor';
import { setCsrf } from '../src/lib/browser-api';
import {
  describeHistory,
  describeValue,
  type HistoryItem,
  type ManageData,
} from '../src/lib/moderation';
import { err, json, mockApi } from './mock-api';

const type = (label: RegExp | string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => setCsrf(''));
afterEach(() => vi.unstubAllGlobals());

const manage = (over: Partial<ManageData> = {}): ManageData => ({
  business: {
    slug: 'padaria-estrela',
    name: 'Padaria Estrela',
    status: 'publicado',
    claim: 'verificado',
    city: { slug: 'cidade-demo', name: 'Cidade Demo' },
  },
  access: 'proprietario',
  description: 'Pães e bolos.',
  contacts: [{ channel: 'telefone', value: '(73) 3000-0001', visibility: 'publica' }],
  hours: [{ weekday: 1, opens: '07:00', closes: '18:00' }],
  history: [],
  ...over,
});
const BASE = '/v1/cities/cidade-demo/businesses/padaria-estrela';
const editor = () => render(<ProfileEditor city="cidade-demo" slug="padaria-estrela" />);

describe('histórico em texto simples', () => {
  it('descreve quem fez o quê e mostra antes/depois sem HTML', () => {
    const base = {
      at: '2026-11-28T12:00:00Z',
      actor: 'proprietario',
      reason: null,
      old: null,
      new: null,
    } as const;
    expect(describeHistory({ ...base, kind: 'edicao', field: 'contatos' } as HistoryItem)).toBe(
      'Responsável pelo perfil alterou os contatos',
    );
    expect(
      describeHistory({
        ...base,
        actor: 'moderacao',
        kind: 'suspensao',
        field: null,
      } as HistoryItem),
    ).toBe('Moderação tirou o perfil do ar');
    expect(describeValue('descricao', '<b>oi</b>')).toBe('<b>oi</b>'); // texto, nunca interpretado
    expect(describeValue('descricao', null)).toBe('(vazio)');
    expect(
      describeValue('contatos', [{ channel: 'email', value: 'a@b.c', visibility: 'privada' }]),
    ).toBe('E-mail: a@b.c (privado)');
    expect(describeValue('horarios', [{ weekday: 2, opens: '08:00', closes: '12:00' }])).toBe(
      'Terça 08:00–12:00',
    );
    expect(describeValue('horarios', [])).toBe('(nenhum)');
  });
});

describe('editar o perfil', () => {
  it('mostra o que existe, salva a lista inteira (descrição em branco vira null) e avisa que o público demora até 30 s', async () => {
    let current = manage();
    const calls = mockApi({
      [`GET ${BASE}/manage`]: () => json(200, current),
      [`POST ${BASE}/profile`]: () => {
        current = manage({
          description: null,
          contacts: [{ channel: 'whatsapp', value: '73999990001', visibility: 'privada' }],
          hours: [],
        });
        return json(200, { changed: ['descricao', 'contatos', 'horarios'] });
      },
    });
    const { container } = editor();
    expect(await screen.findByDisplayValue('Pães e bolos.')).toBeInTheDocument();
    expect(screen.getByDisplayValue('(73) 3000-0001')).toBeInTheDocument();
    expect(screen.getByText(/13\/600/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();

    type('Descrição', '   ');
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'whatsapp' } });
    type('Contato', '  73999990001  ');
    fireEvent.click(screen.getByRole('checkbox', { name: /Mostrar no perfil público/ }));
    click('Remover horário 1');
    click('Salvar alterações');
    expect(await screen.findByText('Perfil salvo')).toBeInTheDocument();
    expect(screen.getByText(/em até 30 segundos/)).toBeInTheDocument();
    const save = calls.find((c) => c.key === `POST ${BASE}/profile`)!;
    expect(save.body).toEqual({
      description: null,
      contacts: [{ channel: 'whatsapp', value: '73999990001', visibility: 'privada' }],
      hours: [],
    });
    expect(calls.filter((c) => c.key === `GET ${BASE}/manage`)).toHaveLength(2); // recarrega depois de salvar
  });

  it('adiciona e remove contatos e horários; o limite desliga o botão', async () => {
    mockApi({ [`GET ${BASE}/manage`]: () => json(200, manage({ contacts: [], hours: [] })) });
    editor();
    await screen.findByText('Nenhum contato cadastrado.');
    for (let i = 0; i < 8; i++)
      fireEvent.click(screen.getByRole('button', { name: 'Adicionar contato' }));
    expect(screen.getAllByRole('group', { name: /^Contato \d$/ })).toHaveLength(8);
    expect(screen.getByRole('button', { name: 'Adicionar contato' })).toBeDisabled();
    click('Remover contato 3');
    expect(screen.getAllByRole('group', { name: /^Contato \d$/ })).toHaveLength(7);
    expect(screen.getByRole('button', { name: 'Adicionar contato' })).toBeEnabled();
    click('Adicionar horário');
    expect(screen.getByRole('group', { name: 'Horário 1' })).toBeInTheDocument();
  });

  it('"nada mudou" quando o servidor diz que o conteúdo é igual; erro do servidor aparece como alerta', async () => {
    let answer = json(200, { changed: [] });
    mockApi({
      [`GET ${BASE}/manage`]: () => json(200, manage()),
      [`POST ${BASE}/profile`]: () => answer,
    });
    editor();
    await screen.findByDisplayValue('Pães e bolos.');
    click('Salvar alterações');
    expect(await screen.findByText('Nada mudou')).toBeInTheDocument();
    answer = err(
      400,
      'perfil_contatos_invalidos',
      'Confira os contatos informados (até 8, sem repetir).',
    );
    click('Salvar alterações');
    expect(await screen.findByRole('alert')).toHaveTextContent('Confira os contatos informados');
    expect(screen.queryByText('Nada mudou')).not.toBeInTheDocument();
  });

  it('quem não edita recebe explicação (404); erro de servidor oferece nova tentativa', async () => {
    mockApi({ [`GET ${BASE}/manage`]: () => err(404, 'not_found', 'Empresa não encontrada.') });
    const a = editor();
    expect(await screen.findByText('Você não pode editar este perfil')).toBeInTheDocument();
    a.unmount();
    let n = 0;
    mockApi({ [`GET ${BASE}/manage`]: () => (n++ === 0 ? json(500, {}) : json(200, manage())) });
    editor();
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByDisplayValue('Pães e bolos.')).toBeInTheDocument();
  });

  it('perfil suspenso: o dono vê o aviso e não salva', async () => {
    mockApi({
      [`GET ${BASE}/manage`]: () =>
        json(200, manage({ business: { ...manage().business, status: 'suspenso' } })),
    });
    editor();
    expect(await screen.findByText('Perfil fora do ar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Salvar alterações' })).toBeDisabled();
    expect(screen.queryByText('Devolver ao ar…')).not.toBeInTheDocument(); // só a moderação
  });

  it('a moderação tira do ar com motivo (≥ 10) e devolve; ao reabrir o painel recarrega', async () => {
    let status = 'publicado';
    const calls = mockApi({
      [`GET ${BASE}/manage`]: () =>
        json(200, manage({ access: 'moderacao', business: { ...manage().business, status } })),
      [`POST ${BASE}/suspend`]: () => {
        status = 'suspenso';
        return json(204);
      },
      [`POST ${BASE}/reopen`]: () => {
        status = 'publicado';
        return json(204);
      },
    });
    editor();
    fireEvent.click(await screen.findByRole('button', { name: 'Tirar do ar…' }));
    type('Motivo para tirar do ar', 'curto');
    click('Tirar do ar');
    expect(screen.getByLabelText('Motivo para tirar do ar')).toHaveAccessibleDescription(
      /pelo menos 10/,
    );
    expect(calls.some((c) => c.key.endsWith('/suspend'))).toBe(false);
    type('Motivo para tirar do ar', 'Dados pessoais expostos.');
    click('Tirar do ar');
    expect(await screen.findByText(/Este perfil está suspenso/)).toBeInTheDocument();
    expect(calls.find((c) => c.key.endsWith('/suspend'))!.body).toEqual({
      reason: 'Dados pessoais expostos.',
    });
    // a moderação continua podendo editar o perfil suspenso
    expect(screen.getByRole('button', { name: 'Salvar alterações' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Devolver ao ar…' }));
    type('Motivo para devolver ao ar', 'Dados removidos e conferidos.');
    click('Devolver ao ar');
    await waitFor(() => expect(calls.some((c) => c.key.endsWith('/reopen'))).toBe(true));
    expect(await screen.findByRole('button', { name: 'Tirar do ar…' })).toBeInTheDocument();
  });

  it('o histórico mostra quem mudou o quê, antes e depois, e os motivos de moderação', async () => {
    mockApi({
      [`GET ${BASE}/manage`]: () =>
        json(
          200,
          manage({
            history: [
              {
                at: '2026-11-28T15:00:00Z',
                kind: 'suspensao',
                field: null,
                actor: 'moderacao',
                old: null,
                new: null,
                reason: 'Golpe confirmado pela moderação.',
              },
              {
                at: '2026-11-28T14:00:00Z',
                kind: 'edicao',
                field: 'descricao',
                actor: 'proprietario',
                old: 'Antes.',
                new: 'Depois.',
                reason: null,
              },
            ],
          }),
        ),
    });
    const { container } = editor();
    expect(await screen.findByText('Moderação tirou o perfil do ar')).toBeInTheDocument();
    expect(screen.getByText(/Motivo: Golpe confirmado/)).toBeInTheDocument();
    expect(screen.getByText('Responsável pelo perfil alterou a descrição')).toBeInTheDocument();
    expect(screen.getByText(/De: Antes\./)).toBeInTheDocument();
    expect(screen.getByText(/Para: Depois\./)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('sugerir correção e denunciar', () => {
  it('correção: envia campo, texto e nota (sem nota vazia) e confirma; erro da regra aparece', async () => {
    let answer = err(
      409,
      'correcao_ja_aberta',
      'Você já tem uma correção em análise para este item desta empresa.',
    );
    const calls = mockApi({ [`POST ${BASE}/corrections`]: () => answer });
    const { container } = render(
      <CorrectionForm city="cidade-demo" slug="padaria-estrela" businessName="Padaria Estrela" />,
    );
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.change(screen.getByLabelText('O que precisa de correção?'), {
      target: { value: 'contato' },
    });
    type('Como deveria ser?', '  O telefone certo é 73 3000-0002  ');
    click('Enviar correção');
    expect(await screen.findByRole('alert')).toHaveTextContent('já tem uma correção em análise');
    answer = json(201, { id: 'c1', status: 'aberta' });
    type('Como você sabe? (opcional)', 'Passei lá hoje');
    click('Enviar correção');
    expect(await screen.findByText('Correção enviada')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Meus pedidos' })).toHaveAttribute(
      'href',
      '/conta/pedidos',
    );
    expect(calls[0]!.body).toEqual({
      field: 'contato',
      proposed: 'O telefone certo é 73 3000-0002',
    });
    expect(calls[1]!.body).toEqual({
      field: 'contato',
      proposed: 'O telefone certo é 73 3000-0002',
      note: 'Passei lá hoje',
    });
  });

  it('denúncia: motivo da lista, detalhes só se houver; "outro" muda o rótulo; mensagens de limite aparecem', async () => {
    let answer = err(
      429,
      'denuncia_limite_usuario',
      'Você já tem 5 denúncias em análise. Espere a decisão de algumas.',
    );
    const calls = mockApi({ [`POST ${BASE}/reports`]: () => answer });
    const { container } = render(
      <ReportForm city="cidade-demo" slug="padaria-estrela" businessName="Padaria Estrela" />,
    );
    expect(await axe(container)).toHaveNoViolations();
    expect(screen.getByLabelText('Qual o problema?')).toHaveAccessibleDescription(
      /não tem essa empresa/,
    );
    fireEvent.change(screen.getByLabelText('Qual o problema?'), {
      target: { value: 'golpe_fraude' },
    });
    click('Enviar denúncia');
    expect(await screen.findByRole('alert')).toHaveTextContent('5 denúncias em análise');
    fireEvent.change(screen.getByLabelText('Qual o problema?'), { target: { value: 'outro' } });
    expect(screen.getByLabelText('Explique o que aconteceu')).toBeRequired();
    answer = json(201, { id: 'r1', status: 'aberta' });
    type('Explique o que aconteceu', 'Cobram sinal e somem depois.');
    click('Enviar denúncia');
    expect(await screen.findByText('Denúncia recebida')).toBeInTheDocument();
    expect(calls[0]!.body).toEqual({ reason: 'golpe_fraude' });
    expect(calls[1]!.body).toEqual({ reason: 'outro', details: 'Cobram sinal e somem depois.' });
  });

  it('minhas correções e denúncias: situação, motivo da rejeição, cancelar só enquanto em análise; nada → nada na tela', async () => {
    const correction = (over: Record<string, unknown>) => ({
      id: 'c1',
      status: 'aberta',
      field: 'nome',
      proposed: 'Padaria Estrela Nova',
      note: null,
      decisionReason: null,
      createdAt: '2026-11-28T12:00:00.000Z',
      decidedAt: null,
      business: { id: 'b1', slug: 'padaria-estrela', name: 'Padaria Estrela', city: 'cidade-demo' },
      ...over,
    });
    let items = [
      correction({}),
      correction({
        id: 'c2',
        status: 'rejeitada',
        field: 'endereco',
        proposed: 'Rua B',
        decisionReason: 'Não conseguimos confirmar este endereço.',
      }),
    ];
    const calls = mockApi({
      'GET /v1/me/corrections': () => json(200, { items }),
      'GET /v1/me/reports': () =>
        json(200, {
          items: [
            {
              id: 'r1',
              status: 'procedente',
              reason: 'golpe_fraude',
              details: null,
              priority: true,
              suspended: true,
              decisionReason: null,
              createdAt: '2026-11-28T12:00:00.000Z',
              decidedAt: null,
              business: {
                id: 'b2',
                slug: 'x',
                name: 'Loja X',
                city: 'cidade-demo',
                status: 'suspenso',
              },
              openForBusiness: 1,
            },
          ],
        }),
      'POST /v1/corrections/c1/cancel': () => {
        items = [correction({ status: 'cancelada' }), items[1]!];
        return json(204);
      },
    });
    const { container } = render(<MyFeedback />);
    expect(await screen.findByText('Minhas correções')).toBeInTheDocument();
    expect(screen.getByText(/Não conseguimos confirmar este endereço\./)).toBeInTheDocument();
    expect(screen.getByText('Procedente')).toBeInTheDocument();
    expect(screen.getByText(/Motivo: Parece golpe ou fraude/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Cancelar correção' })).toHaveLength(1);
    expect(await axe(container)).toHaveNoViolations();
    click('Cancelar correção');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Cancelar correção' })).not.toBeInTheDocument(),
    );
    expect(calls.some((c) => c.key === 'POST /v1/corrections/c1/cancel')).toBe(true);
  });

  it('sem correções nem denúncias a seção não aparece', async () => {
    mockApi({
      'GET /v1/me/corrections': () => json(200, { items: [] }),
      'GET /v1/me/reports': () => json(200, { items: [] }),
    });
    const { container } = render(<MyFeedback />);
    await waitFor(() => expect(container.querySelector('[aria-busy="true"]')).toBeNull());
    expect(container).toBeEmptyDOMElement();
  });
});

describe('filas da moderação', () => {
  const correction = (over: Record<string, unknown> = {}) => ({
    id: 'c1',
    status: 'aberta',
    field: 'endereco',
    proposed: 'Agora fica na Rua B, 20',
    note: 'Vi a placa nova',
    decisionReason: null,
    createdAt: '2026-11-28T12:00:00.000Z',
    decidedAt: null,
    business: { id: 'b1', slug: 'padaria-estrela', name: 'Padaria Estrela', city: 'cidade-demo' },
    requester: { name: 'Ana Souza', email: 'ana@exemplo.test' },
    ...over,
  });
  const report = (over: Record<string, unknown> = {}) => ({
    id: 'r1',
    status: 'aberta',
    reason: 'golpe_fraude',
    details: 'Cobram sinal e somem.',
    priority: true,
    suspended: false,
    decisionReason: null,
    createdAt: '2026-11-28T12:00:00.000Z',
    decidedAt: null,
    business: {
      id: 'b1',
      slug: 'padaria-estrela',
      name: 'Padaria Estrela',
      city: 'cidade-demo',
      status: 'publicado',
    },
    openForBusiness: 3,
    reporter: { name: 'Beto', email: 'beto@exemplo.test' },
    ...over,
  });
  const q =
    (items: unknown[], nextCursor: string | null = null) =>
    () =>
      json(200, { items, nextCursor });

  it('correções: mostra quem sugeriu e leva ao editor; aceitar exige a confirmação "já apliquei"; rejeitar exige motivo', async () => {
    let items = [correction()];
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/corrections': () => json(200, { items, nextCursor: null }),
      'POST /v1/corrections/c1/decision': () => {
        items = [];
        return json(204);
      },
    });
    const { container } = render(<CorrectionsQueue city="cidade-demo" cityName="Cidade Demo" />);
    expect(await screen.findByText(/Agora fica na Rua B, 20/)).toBeInTheDocument();
    expect(screen.getByText(/ana@exemplo\.test/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Editar o perfil' })).toHaveAttribute(
      'href',
      '/conta/empresas/cidade-demo/padaria-estrela',
    );
    expect(calls[0]!.url.searchParams.get('status')).toBe('aberta');
    expect(await axe(container)).toHaveNoViolations();

    click('Rejeitar…');
    type('Motivo da rejeição', 'curto');
    click('Confirmar rejeição');
    expect(screen.getByLabelText('Motivo da rejeição')).toHaveAccessibleDescription(
      /pelo menos 10/,
    );
    expect(calls.some((c) => c.key.endsWith('/decision'))).toBe(false);
    click('Voltar');
    click('Aceitar…');
    expect(
      screen.getByText('Aceitar significa que o perfil JÁ foi atualizado'),
    ).toBeInTheDocument();
    click('Já apliquei: aceitar');
    expect(await screen.findByText('Nada por aqui')).toBeInTheDocument();
    expect(calls.find((c) => c.key.endsWith('/decision'))!.body).toEqual({ decision: 'aceitar' });
  });

  it('correção rejeitada com motivo; erro da regra (ex.: a própria correção) aparece e o cartão fica', async () => {
    let fail = true;
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/corrections': q([correction()]),
      'POST /v1/corrections/c1/decision': () =>
        fail
          ? err(403, 'correcao_propria', 'Você não pode decidir a sua própria correção.')
          : json(204),
    });
    render(<CorrectionsQueue city="cidade-demo" />);
    await screen.findByText(/Agora fica na Rua B/);
    click('Rejeitar…');
    type('Motivo da rejeição', 'Não conseguimos confirmar este endereço.');
    click('Confirmar rejeição');
    expect(await screen.findByRole('alert')).toHaveTextContent('própria correção');
    expect(screen.getByText(/Agora fica na Rua B/)).toBeInTheDocument();
    expect(calls.find((c) => c.key.endsWith('/decision'))!.body).toEqual({
      decision: 'rejeitar',
      reason: 'Não conseguimos confirmar este endereço.',
    });
    fail = false;
  });

  it('denúncias: prioridade e contagem sem tom de prova; procedente sugere tirar do ar, mas a pessoa decide', async () => {
    let items = [report()];
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/reports': () => json(200, { items, nextCursor: null }),
      'POST /v1/reports/r1/decision': () => {
        items = [];
        return json(204);
      },
    });
    const { container } = render(<ReportsQueue city="cidade-demo" cityName="Cidade Demo" />);
    expect(await screen.findByText('Prioridade')).toBeInTheDocument();
    expect(screen.getByText(/3 denúncias abertas.*quantidade não prova nada/)).toBeInTheDocument();
    expect(screen.getByText(/beto@exemplo\.test/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
    click('Procedente…');
    const box = screen.getByRole('checkbox', { name: /Tirar o perfil do ar agora/ });
    expect(box).toBeChecked(); // prioridade já vem sugerida, mas pode ser desmarcada
    fireEvent.click(box);
    fireEvent.click(box);
    type('O que foi conferido', 'curto');
    click('Confirmar: procedente');
    expect(screen.getByLabelText('O que foi conferido')).toHaveAccessibleDescription(
      /pelo menos 10/,
    );
    type('O que foi conferido', 'Golpe confirmado pela moderação.');
    click('Confirmar: procedente');
    expect(await screen.findByText('Nada por aqui')).toBeInTheDocument();
    expect(calls.find((c) => c.key.endsWith('/decision'))!.body).toEqual({
      decision: 'procedente',
      reason: 'Golpe confirmado pela moderação.',
      suspend: true,
    });
  });

  it('improcedente nunca suspende; denúncia comum não vem marcada; perfil já fora do ar não oferece suspender', async () => {
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/reports': q([
        report({ id: 'r1', reason: 'duplicada', priority: false, openForBusiness: 1 }),
        report({
          id: 'r2',
          business: {
            id: 'b3',
            slug: 'loja',
            name: 'Loja',
            city: 'cidade-demo',
            status: 'suspenso',
          },
        }),
      ]),
      'POST /v1/reports/r1/decision': () => json(204),
      'POST /v1/reports/r2/decision': () => json(204),
    });
    render(<ReportsQueue city="cidade-demo" />);
    await screen.findByText('Empresa repetida');
    const cards = screen.getAllByRole('article');
    expect(within(cards[1]!).getByText('Perfil fora do ar')).toBeInTheDocument();
    fireEvent.click(within(cards[0]!).getByRole('button', { name: 'Procedente…' }));
    expect(screen.getByRole('checkbox', { name: /Tirar o perfil do ar agora/ })).not.toBeChecked();
    fireEvent.click(within(cards[0]!).getByRole('button', { name: 'Voltar' }));
    fireEvent.click(within(cards[0]!).getByRole('button', { name: 'Improcedente…' }));
    type('Por que é improcedente', 'Não há conteúdo ofensivo no perfil.');
    click('Confirmar: improcedente');
    await waitFor(() =>
      expect(calls.some((c) => c.key === 'POST /v1/reports/r1/decision')).toBe(true),
    );
    expect(calls.find((c) => c.key === 'POST /v1/reports/r1/decision')!.body).toMatchObject({
      decision: 'improcedente',
      suspend: false,
    });

    fireEvent.click(
      within(screen.getAllByRole('article')[1]!).getByRole('button', { name: 'Procedente…' }),
    );
    expect(
      screen.queryByRole('checkbox', { name: /Tirar o perfil do ar agora/ }),
    ).not.toBeInTheDocument();
  });

  it('sem acesso à cidade: mensagem clara; paginação "Mostrar mais" manda o cursor', async () => {
    mockApi({
      'GET /v1/cities/cidade-demo/reports': () => err(403, 'denuncia_sem_permissao', 'sem'),
    });
    const a = render(<ReportsQueue city="cidade-demo" cityName="Cidade Demo" />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Você não tem acesso à moderação de Cidade Demo.',
    );
    a.unmount();
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/corrections': (_b, url) =>
        json(
          200,
          url.searchParams.get('cursor')
            ? { items: [correction({ id: 'c2', proposed: 'Segunda página' })], nextCursor: null }
            : { items: [correction()], nextCursor: 'CUR1' },
        ),
    });
    render(<CorrectionsQueue city="cidade-demo" />);
    await screen.findByText(/Agora fica na Rua B/);
    click('Mostrar mais');
    expect(await screen.findByText(/Segunda página/)).toBeInTheDocument();
    expect(calls.at(-1)!.url.searchParams.get('cursor')).toBe('CUR1');
  });

  it('perfis fora do ar: motivo, desde quando e atalho para devolver; vazio explica', async () => {
    mockApi({
      'GET /v1/cities/cidade-demo/moderation/suspended': () =>
        json(200, {
          items: [
            {
              slug: 'loja',
              name: 'Loja Suspensa',
              city: 'cidade-demo',
              reason: 'Golpe confirmado pela moderação.',
              since: '2026-11-28T12:00:00Z',
            },
          ],
        }),
    });
    const a = render(<SuspendedList city="cidade-demo" />);
    expect(await screen.findByText('Loja Suspensa')).toBeInTheDocument();
    expect(screen.getByText(/Motivo: Golpe confirmado/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Abrir para devolver ao ar' })).toHaveAttribute(
      'href',
      '/conta/empresas/cidade-demo/loja',
    );
    a.unmount();
    mockApi({ 'GET /v1/cities/cidade-demo/moderation/suspended': () => json(200, { items: [] }) });
    render(<SuspendedList city="cidade-demo" />);
    expect(await screen.findByText('Nenhum perfil fora do ar')).toBeInTheDocument();
  });

  it('o painel tem uma aba por fila e só carrega a fila da aba aberta', async () => {
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/claims': q([]),
      'GET /v1/cities/cidade-demo/corrections': q([correction()]),
      'GET /v1/cities/cidade-demo/reports': q([report()]),
      'GET /v1/cities/cidade-demo/moderation/suspended': () => json(200, { items: [] }),
    });
    const { container } = render(<ModerationPanel city="cidade-demo" cityName="Cidade Demo" />);
    await screen.findByText('Nenhum pedido esperando');
    expect(calls.map((c) => c.key)).toEqual(['GET /v1/cities/cidade-demo/claims']);
    expect(screen.getByRole('button', { name: 'Pedidos de posse' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    click('Correções');
    expect(await screen.findByText(/Agora fica na Rua B/)).toBeInTheDocument();
    click('Denúncias');
    expect(await screen.findByText('Prioridade')).toBeInTheDocument();
    click('Perfis fora do ar');
    expect(await screen.findByText('Nenhum perfil fora do ar')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});
