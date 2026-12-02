// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any -- corpos JSON de teste sem esquema */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { ModerationPanel } from '../src/components/ModerationQueues';
import { ProfileEditor } from '../src/components/ProfileEditor';
import { CandidatesQueue, DuplicatesQueue } from '../src/components/ReviewQueues';
import { setCsrf } from '../src/lib/browser-api';
import { describeHistory, describeValue, type ManageData } from '../src/lib/moderation';
import {
  addressLine,
  formatCnpj,
  parseLatLng,
  quickRows,
  scoreLabel,
  type CandidateItem,
  type CoreData,
  type DuplicateItem,
  type Overview,
} from '../src/lib/review';
import { err, json, mockApi } from './mock-api';

// O mapa do pin (MapLibre) precisa de WebGL, que o jsdom não tem: o dublê guarda as props e deixa o teste "clicar".
const pinMap: { props: any } = { props: null };
vi.mock('next/dynamic', () => ({
  default: () => (props: any) => {
    pinMap.props = props;
    return <div data-testid="pin-map" />;
  },
}));

const click = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: RegExp | string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => setCsrf(''));
afterEach(() => vi.unstubAllGlobals());

const overview = (over: Partial<Overview['city']> = {}): Overview => ({
  city: {
    slug: 'cidade-demo',
    name: 'Cidade Demo',
    uf: 'BA',
    status: 'preparacao',
    public: false,
    canManage: false,
    ...over,
  },
  counts: { toReview: 7, approved: 2, published: 0, duplicates: 1 },
  categories: [
    { slug: 'alimentacao', name: 'Alimentação' },
    { slug: 'farmacias-e-saude', name: 'Farmácias e saúde' },
  ],
});
const candidate = (over: Partial<CandidateItem> = {}): CandidateItem => ({
  id: 'c1',
  slug: 'padaria-sol',
  name: 'Padaria Sol',
  status: 'importado',
  cnpj: '12345678000190',
  source: 'receita_federal',
  flags: ['sem_cep'],
  approvedAt: null,
  category: { slug: 'alimentacao', name: 'Alimentação' },
  address: {
    street: 'Rua das Flores',
    number: '10',
    complement: null,
    neighborhood: 'Centro',
    postalCode: '45985000',
    visibility: 'privada',
  },
  hasPin: false,
  publicContacts: 0,
  privateContacts: 1,
  openDuplicates: 1,
  suppressed: false,
  createdAt: '2026-11-28T10:00:00.000Z',
  ...over,
});
const page =
  <T,>(items: T[], nextCursor: string | null = null) =>
  () =>
    json(200, { items, nextCursor });

describe('utilitários da revisão', () => {
  it('lê coordenada colada (ponto ou vírgula decimal) e recusa o resto', () => {
    expect(parseLatLng('-17.5393, -39.7437')).toEqual({ lat: -17.5393, lng: -39.7437 });
    expect(parseLatLng(' -17,5393 -39,7437 ')).toEqual({ lat: -17.5393, lng: -39.7437 });
    expect(parseLatLng('-17.5393')).toBeNull();
    expect(parseLatLng('abc')).toBeNull();
    expect(parseLatLng('-95, 10')).toBeNull();
  });
  it('endereço numa linha, CNPJ com máscara e semelhança em palavras', () => {
    expect(addressLine(candidate().address)).toBe('Rua das Flores, 10 · Centro · CEP 45985-000');
    expect(addressLine(null)).toBe('Sem endereço cadastrado');
    expect(formatCnpj('12345678000190')).toBe('12.345.678/0001-90');
    expect(scoreLabel(0.8)).toBe('Semelhança alta');
    expect(scoreLabel(0.5)).toBe('Semelhança média');
    expect(scoreLabel(0.36)).toBe('Semelhança baixa');
  });
  it('o histórico descreve as decisões novas e os campos cadastrais em texto simples', () => {
    const h = (kind: any, field: any = null, n: unknown = null) =>
      ({
        at: '2026-11-28T10:00:00Z',
        kind,
        field,
        actor: 'moderacao',
        old: null,
        new: n,
        reason: null,
      }) as any;
    expect(describeHistory(h('publicacao'))).toBe('Moderação aprovou e publicou o perfil');
    expect(describeHistory(h('aprovacao'))).toMatch(/quando a cidade abrir/);
    expect(describeHistory(h('arquivamento', null, { duplicata_de: 'x' }))).toMatch(/repetido/);
    expect(describeHistory(h('arquivamento', null, { supressao: 'residencial' }))).toMatch(
      /suprimiu/,
    );
    expect(describeHistory(h('duplicidade'))).toMatch(/perfil repetido deste/);
    expect(describeHistory(h('edicao', 'localizacao'))).toBe('Moderação alterou o pin no mapa');
    // 0020: o importador retira da fila o que saiu da fonte
    const imp = (motivo: string) => ({
      ...h('arquivamento', null, { retirado_pela_importacao: motivo }),
      actor: 'importador',
    });
    expect(describeHistory(imp('nome_indica_encerramento'))).toMatch(/falida ou em liquidação/);
    expect(describeHistory(imp('situacao_nao_ativa'))).toMatch(/não está mais ativa/);
    expect(describeValue('nome', '<b>Nome</b>')).toBe('<b>Nome</b>');
    expect(
      describeValue('endereco', {
        street: 'Rua A',
        number: '1',
        postal_code: '45985000',
        visibility: 'privada',
      }),
    ).toBe('Rua A, 1 · CEP 45985000 (privado)');
    expect(describeValue('localizacao', { lat: -17.5, lng: -39.7, precision: 'aproximada' })).toBe(
      '-17.5, -39.7 (aproximado)',
    );
  });
});

describe('fila de candidatos', () => {
  it('cidade em preparação: avisa, mostra contadores, fatos e sinais; aprovar manda a decisão do endereço', async () => {
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/moderation/overview': () => json(200, overview()),
      'GET /v1/cities/cidade-demo/candidates': page([candidate()]),
      'POST /v1/cities/cidade-demo/businesses/padaria-sol/review': () =>
        json(200, { status: 'em_revisao' }),
    });
    const { container } = render(<CandidatesQueue city="cidade-demo" cityName="Cidade Demo" />);
    expect(await screen.findByText('Cidade Demo: cidade em preparação')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Padaria Sol' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'A revisar (7)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      screen.getByText(/Rua das Flores, 10 · Centro · CEP 45985-000 \(privado\)/),
    ).toBeInTheDocument();
    expect(screen.getByText('Sem CEP no cadastro')).toBeInTheDocument();
    expect(screen.getByText('1 suspeita de duplicidade')).toBeInTheDocument();
    expect(screen.getByText('12.345.678/0001-90')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Editar dados' })).toHaveAttribute(
      'href',
      '/conta/empresas/cidade-demo/padaria-sol',
    );
    expect(await axe(container)).toHaveNoViolations();

    click('Aprovar…');
    expect(screen.getByText(/só entra no ar quando a cidade for aberta/)).toBeInTheDocument();
    const box = screen.getByRole('checkbox', { name: /Mostrar o endereço comercial/ });
    expect(box).toBeChecked();
    click('Confirmar: aprovar');
    expect(
      await screen.findByText('Padaria Sol foi aprovado e entra no ar quando a cidade abrir.'),
    ).toBeInTheDocument();
    const sent = calls.find((c) => c.key.startsWith('POST'))!;
    expect(sent.body).toEqual({ decision: 'aprovar', publishAddress: true });
    // Recarrega a fila e os contadores depois de decidir.
    expect(calls.filter((c) => c.key.endsWith('/overview')).length).toBe(2);
  });

  it('possível pessoa física: endereço desmarcado por padrão; publicar exige explicar', async () => {
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/moderation/overview': () =>
        json(200, overview({ public: true, status: 'publica' })),
      'GET /v1/cities/cidade-demo/candidates': page([
        candidate({ flags: ['possivel_pessoa_fisica'], publicContacts: 0 }),
      ]),
      'POST /v1/cities/cidade-demo/businesses/padaria-sol/review': () =>
        json(200, { status: 'publicado' }),
    });
    render(<CandidatesQueue city="cidade-demo" />);
    await screen.findByRole('heading', { name: 'Padaria Sol' });
    expect(screen.queryByText(/cidade em preparação/)).toBeNull();
    click('Aprovar e publicar…');
    const box = screen.getByRole('checkbox', { name: /Mostrar o endereço comercial/ });
    expect(box).not.toBeChecked();
    expect(screen.getByText(/o perfil não vai ao ar/)).toBeInTheDocument();
    fireEvent.click(box);
    expect(screen.getByText('Pode ser endereço de casa')).toBeInTheDocument();
    click('Confirmar: publicar');
    expect(await screen.findByText(/o cadastro pode ser de pessoa física/)).toBeInTheDocument();
    expect(calls.some((c) => c.key.startsWith('POST'))).toBe(false);
    type('Observação', 'Placa na fachada, visitado em 28/11.');
    click('Confirmar: publicar');
    expect(await screen.findByText('Padaria Sol está no ar.')).toBeInTheDocument();
    expect(calls.find((c) => c.key.startsWith('POST'))!.body).toEqual({
      decision: 'aprovar',
      publishAddress: true,
      reason: 'Placa na fachada, visitado em 28/11.',
    });
  });

  it('arquivar exige motivo; suprimir manda o código; erro da regra aparece no cartão', async () => {
    let n = 0;
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/moderation/overview': () => json(200, overview()),
      'GET /v1/cities/cidade-demo/candidates': page([candidate()]),
      'POST /v1/cities/cidade-demo/businesses/padaria-sol/review': () =>
        ++n === 1
          ? err(
              409,
              'revisao_sem_conteudo',
              'Sem endereço público nem contato público, o perfil não ajuda ninguém.',
            )
          : json(200, { status: 'arquivado' }),
    });
    render(<CandidatesQueue city="cidade-demo" />);
    await screen.findByRole('heading', { name: 'Padaria Sol' });
    click('Aprovar…');
    fireEvent.click(screen.getByRole('checkbox', { name: /Mostrar o endereço comercial/ }));
    click('Confirmar: aprovar');
    expect(await screen.findByText(/o perfil não ajuda ninguém/)).toBeInTheDocument();
    click('Voltar');
    click('Suprimir…');
    fireEvent.change(screen.getByLabelText('Motivo da supressão'), {
      target: { value: 'fora_de_escopo' },
    });
    type('O que foi conferido', 'curto');
    click('Confirmar: suprimir');
    expect(await screen.findByText(/pelo menos 10 caracteres/)).toBeInTheDocument();
    type('O que foi conferido', 'Escritório sem atendimento ao público.');
    click('Confirmar: suprimir');
    expect(await screen.findByText('Padaria Sol foi arquivado.')).toBeInTheDocument();
    expect(calls.filter((c) => c.key.startsWith('POST')).at(-1)!.body).toEqual({
      decision: 'suprimir',
      reason: 'Escritório sem atendimento ao público.',
      suppression: 'fora_de_escopo',
    });
  });

  it('por prioridade: fila do enriquecimento com nota, lista curta, verificação e sugestões; filtros na consulta', async () => {
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/moderation/overview': () => json(200, overview()),
      'GET /v1/cities/cidade-demo/candidates': page([]),
      'GET /v1/cities/cidade-demo/candidates/queue': page([
        {
          ...candidate(),
          enrichment: {
            priority: 87,
            shortlistRank: 3,
            verifiedBy: 'cnes',
            publicService: 'loja',
            signals: ['filial'],
            suggests: {
              name: true,
              category: false,
              location: { level: 'rua_bairro', confidence: 'media' },
            },
          },
        },
        {
          ...candidate({ id: 'c2', slug: 'sem-sugestao', name: 'Sem Sugestão' }),
          enrichment: null,
        },
      ]),
    });
    const { container } = render(<CandidatesQueue city="cidade-demo" />);
    await screen.findByText(/Nenhum candidato esperando revisão/);
    click('Por prioridade');
    expect(await screen.findByRole('heading', { name: 'Padaria Sol' })).toBeInTheDocument();
    expect(screen.getByText('Prioridade 87/100')).toBeInTheDocument();
    expect(screen.getByText('Lista curta: nº 3')).toBeInTheDocument();
    const cartao = within(screen.getByRole('article', { name: 'Padaria Sol' }));
    expect(cartao.getByText('Porta aberta ao público')).toBeInTheDocument();
    expect(screen.getByText('Verificado: CNES (Ministério da Saúde)')).toBeInTheDocument();
    expect(
      screen.getByText(
        /nome com acentos · local \(rua perto do bairro informado, confiança média\)/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sem Sugestão' })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Só a lista curta' }));
    fireEvent.change(screen.getByLabelText('Atendimento'), { target: { value: 'loja' } });
    await waitFor(() => {
      const last = calls.filter((c) => c.key.endsWith('/candidates/queue')).at(-1)!;
      expect(last.url.searchParams.get('shortlist')).toBe('1');
      expect(last.url.searchParams.get('service')).toBe('loja');
      expect(last.url.searchParams.get('filter')).toBeNull();
    });
  });

  it('procurar e filtrar mandam a consulta; aprovados não oferecem aprovar de novo; sem acesso explica', async () => {
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/moderation/overview': () => json(200, overview()),
      'GET /v1/cities/cidade-demo/candidates': (_b, url) =>
        json(200, {
          items:
            url.searchParams.get('filter') === 'aprovados'
              ? [candidate({ status: 'em_revisao', approvedAt: '2026-11-28T11:00:00.000Z' })]
              : [],
          nextCursor: null,
        }),
    });
    render(<CandidatesQueue city="cidade-demo" />);
    expect(await screen.findByText(/Nenhum candidato esperando revisão/)).toBeInTheDocument();
    type('Procurar pelo nome', 'padaria');
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'alimentacao' } });
    click('Procurar');
    await waitFor(() => {
      const last = calls.filter((c) => c.key.endsWith('/candidates')).at(-1)!;
      expect(last.url.searchParams.get('q')).toBe('padaria');
      expect(last.url.searchParams.get('category')).toBe('alimentacao');
    });
    click('Aprovados, aguardando a cidade (2)');
    expect(await screen.findByText('Aprovado, aguardando a cidade')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Aprovar/ })).toBeNull();

    vi.unstubAllGlobals();
    mockApi({
      'GET /v1/cities/outra/moderation/overview': () =>
        err(404, 'not_found', 'Cidade não encontrada.'),
      'GET /v1/cities/outra/candidates': () => err(404, 'not_found', 'Cidade não encontrada.'),
    });
    render(<CandidatesQueue city="outra" cityName="Outra" />);
    expect(
      await screen.findByText('Você não tem acesso à moderação de Outra.'),
    ).toBeInTheDocument();
  });
});

const side = (id: string, over: Partial<DuplicateItem['a']> = {}): DuplicateItem['a'] => ({
  id,
  slug: `perfil-${id}`,
  name: `Perfil ${id.toUpperCase()}`,
  status: 'importado',
  claim: 'nao_reivindicado',
  cnpj: null,
  source: 'sintetico',
  category: 'Alimentação',
  address: {
    street: 'Rua A',
    number: '1',
    complement: null,
    neighborhood: null,
    postalCode: null,
    visibility: 'privada',
  },
  hasPin: false,
  phones: ['73 99999-0001'],
  responsible: false,
  createdAt: '2026-11-28T10:00:00Z',
  ...over,
});
const dup = (over: Partial<DuplicateItem> = {}): DuplicateItem => ({
  id: 'd1',
  status: 'aberta',
  score: 0.8,
  reasons: ['mesmo_telefone', 'nome_parecido'],
  decisionReason: null,
  keptId: null,
  createdAt: '2026-11-28T10:00:00Z',
  decidedAt: null,
  a: side('a'),
  b: side('b'),
  ...over,
});

describe('duplicidades', () => {
  it('mostra os dois lados e os motivos; quem tem responsável fica; "mesma empresa" exige motivo', async () => {
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/duplicates': page([
        dup({ a: side('a', { responsible: true, status: 'publicado' }) }),
      ]),
      'POST /v1/duplicates/d1/decision': () => new Response(null, { status: 204 }),
    });
    const { container } = render(<DuplicatesQueue city="cidade-demo" />);
    expect(await screen.findByRole('heading', { name: 'Perfil A × Perfil B' })).toBeInTheDocument();
    expect(screen.getByText('Semelhança alta')).toBeInTheDocument();
    expect(screen.getByText('Mesmo telefone')).toBeInTheDocument();
    expect(screen.getByText('Tem responsável')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();

    click('São a mesma empresa…');
    const group = screen.getByRole('group', { name: 'Qual perfil fica?' });
    const keepA = within(group).getByRole('radio', { name: /^Perfil A/ });
    const keepB = within(group).getByRole('radio', { name: /^Perfil B/ });
    expect(keepA).toBeChecked();
    expect(keepB).toBeDisabled();
    type('Por que são a mesma empresa', 'curto');
    click('Confirmar: mesma empresa');
    expect(await screen.findByText(/pelo menos 10 caracteres/)).toBeInTheDocument();
    type('Por que são a mesma empresa', 'Mesmo telefone e mesma fachada.');
    click('Confirmar: mesma empresa');
    expect(await screen.findByText(/“Perfil B” foi arquivado/)).toBeInTheDocument();
    expect(calls.find((c) => c.key.startsWith('POST'))!.body).toEqual({
      decision: 'mesma_empresa',
      keep: 'a',
      reason: 'Mesmo telefone e mesma fachada.',
    });
  });

  it('CNPJs diferentes avisam; "empresas diferentes" aceita sem observação; procurar mostra quantas novas', async () => {
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/duplicates': page([
        dup({
          reasons: ['mesmo_endereco', 'mesmo_nome', 'mesma_raiz_cnpj'],
          score: 0.6,
          a: side('a', { cnpj: '12345678000190' }),
          b: side('b', { cnpj: '12345678000270' }),
        }),
      ]),
      'POST /v1/duplicates/d1/decision': () => new Response(null, { status: 204 }),
      'POST /v1/cities/cidade-demo/duplicates/scan': () => json(200, { found: 3 }),
    });
    render(<DuplicatesQueue city="cidade-demo" />);
    expect(await screen.findByText('CNPJs diferentes')).toBeInTheDocument();
    expect(screen.getByText(/filial\?/)).toBeInTheDocument();
    click('São empresas diferentes…');
    click('Confirmar: empresas diferentes');
    expect(await screen.findByText(/O par não volta a aparecer/)).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /v1/duplicates/d1/decision')!.body).toEqual({
      decision: 'distintas',
    });
    click('Procurar duplicidades agora');
    expect(await screen.findByText('3 suspeitas novas.')).toBeInTheDocument();
  });

  it('decididas mostram a decisão e quem ficou, sem botões', async () => {
    mockApi({
      'GET /v1/cities/cidade-demo/duplicates': (_b, url) =>
        json(200, {
          items:
            url.searchParams.get('status') === 'mesma_empresa'
              ? [dup({ status: 'mesma_empresa', keptId: 'b', decisionReason: 'Mesmo ponto.' })]
              : [],
          nextCursor: null,
        }),
    });
    render(<DuplicatesQueue city="cidade-demo" />);
    expect(await screen.findByText(/Nenhuma suspeita de duplicidade/)).toBeInTheDocument();
    click('Mesma empresa');
    expect(await screen.findByText('Decisão: Mesmo ponto. (ficou “Perfil B”)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /São a mesma empresa/ })).toBeNull();
  });
});

describe('painel da cidade em preparação', () => {
  it('mostra posse (pedidos de inclusão chegam antes de abrir), candidatos e duplicidades; abre em candidatos', async () => {
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/moderation/overview': () => json(200, overview()),
      'GET /v1/cities/cidade-demo/candidates': page([]),
      'GET /v1/cities/cidade-demo/duplicates': page([]),
    });
    render(<ModerationPanel city="cidade-demo" cityPublic={false} />);
    expect(await screen.findByText(/Nenhum candidato esperando/)).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Filas da moderação' });
    expect(
      within(nav)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Pedidos de posse', 'Candidatos', 'Duplicidades', 'Divulgar']);
    // A fila de posse só carrega quando a aba é aberta.
    expect(calls.some((c) => c.key.endsWith('/claims'))).toBe(false);
    click('Duplicidades');
    expect(await screen.findByText(/Nenhuma suspeita de duplicidade/)).toBeInTheDocument();
    // "Divulgar" (F1C-02): o QR do guia já na preparação; o do Explorer só quando ligado na cidade.
    click('Divulgar');
    expect(
      await screen.findByRole('img', { name: 'QR code do guia de cidade-demo' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Explorer 3D' })).toBeNull();
  });
});

const core = (over: Partial<CoreData> = {}): CoreData => ({
  name: 'Padaria Estrela',
  cnpj: null,
  source: 'sintetico',
  importFlags: [],
  approvedAt: null,
  category: 'alimentacao',
  address: {
    street: 'Rua A',
    number: '1',
    complement: null,
    neighborhood: 'Centro',
    postalCode: '45985000',
    visibility: 'publica',
  },
  location: { lat: -17.54, lng: -39.74, precision: 'exata' },
  categoryOptions: [
    { slug: 'alimentacao', name: 'Alimentação' },
    { slug: 'farmacias-e-saude', name: 'Farmácias e saúde' },
  ],
  ...over,
});
const manage = (over: Partial<ManageData> = {}): ManageData => ({
  business: {
    slug: 'padaria-estrela',
    name: 'Padaria Estrela',
    status: 'publicado',
    claim: 'nao_reivindicado',
    city: { slug: 'cidade-demo', name: 'Cidade Demo' },
  },
  access: 'moderacao',
  core: core(),
  description: null,
  contacts: [],
  hours: [],
  history: [],
  ...over,
});
const BASE = '/v1/cities/cidade-demo/businesses/padaria-estrela';

describe('dados cadastrais no editor (moderação)', () => {
  it('sugestões do enriquecimento: só entram no formulário pelo botão; o local abre o mapa como aproximado', async () => {
    pinMap.props = null;
    const calls = mockApi({
      [`GET ${BASE}/manage`]: () =>
        json(
          200,
          manage({
            core: core({
              name: 'Clinica Sao Jose',
              location: null,
              suggestions: {
                sourceVersion: '2026-11',
                computedAt: '2026-12-01T12:00:00Z',
                cnae: '8630503',
                publicService: 'consultorio',
                publicServiceReason: 'cnae_86',
                priority: 71,
                priorityReasons: ['atendimento:consultorio+28'],
                signals: ['nome_sigla'],
                shortlistRank: 12,
                verification: { source: 'cnes', ref: '2931350000469' },
                name: 'Clínica São José',
                category: null,
                street: 'Avenida São Paulo',
                neighborhood: null,
                location: {
                  lat: -17.535,
                  lng: -39.742,
                  level: 'oficial',
                  confidence: 'alta',
                  radiusM: 50,
                  method: 'cnes',
                  source: 'cnes',
                },
              },
            }),
          }),
        ),
      [`POST ${BASE}/core`]: () => json(200, { changed: ['nome', 'localizacao'] }),
    });
    const { container } = render(<ProfileEditor city="cidade-demo" slug="padaria-estrela" />);
    expect(
      await screen.findByRole('heading', { name: 'Sugestões do enriquecimento' }),
    ).toBeInTheDocument();
    expect(screen.getByText('71/100 · lista curta nº 12')).toBeInTheDocument();
    expect(screen.getByText('Atende no local, com hora marcada')).toBeInTheDocument();
    expect(
      screen.getByText('Ativo no CNES (Ministério da Saúde) (código 2931350000469)'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Nome da empresa')).toHaveValue('Clinica Sao Jose');
    expect(await axe(container)).toHaveNoViolations();

    click('Usar (nome com acentos)');
    expect(screen.getByLabelText('Nome da empresa')).toHaveValue('Clínica São José');
    expect(screen.getByLabelText('Rua')).toHaveValue('Rua A');
    click('Partir deste ponto no mapa');
    expect(screen.getByRole('radio', { name: 'Marcar um ponto' })).toBeChecked();
    expect(screen.getByLabelText('Coordenadas (latitude, longitude)')).toHaveValue(
      '-17.535, -39.742',
    );
    expect(screen.getByLabelText('Precisão')).toHaveValue('aproximada');
    expect(pinMap.props.city).toBe('cidade-demo');
    expect(pinMap.props.suggestion).toMatchObject({ lat: -17.535, lng: -39.742, radiusM: 50 });
    // Clicar no mapa troca a coordenada do campo.
    await act(async () => pinMap.props.onPick({ lat: -17.5361, lng: -39.7433 }));
    expect(screen.getByLabelText('Coordenadas (latitude, longitude)')).toHaveValue(
      '-17.5361, -39.7433',
    );
    fireEvent.change(screen.getByLabelText('Precisão'), { target: { value: 'exata' } });
    type('Motivo da mudança', 'Conferido no mapa e na fachada.');
    click('Salvar dados cadastrais');
    await screen.findByText(/Mudou: nome, pin no mapa/);
    const body = calls.find((c) => c.key === `POST ${BASE}/core`)!.body as any;
    expect(body.name).toBe('Clínica São José');
    expect(body.location).toEqual({
      mode: 'ponto',
      lat: -17.5361,
      lng: -39.7433,
      precision: 'exata',
    });
  });

  it('mudar o endereço com pin pede para conferir o pin; salvar manda tudo com o motivo', async () => {
    const calls = mockApi({
      [`GET ${BASE}/manage`]: () => json(200, manage()),
      [`POST ${BASE}/core`]: () => json(200, { changed: ['nome', 'endereco'] }),
    });
    const { container } = render(<ProfileEditor city="cidade-demo" slug="padaria-estrela" />);
    expect(
      await screen.findByRole('heading', { name: 'Dados cadastrais (moderação)' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Pin atual: -17.54, -39.74/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();

    type('Nome da empresa', 'Padaria Estrela do Sul');
    expect(screen.queryByRole('checkbox', { name: /conferi no mapa/ })).toBeNull();
    type('Rua', 'Rua B');
    const check = screen.getByRole('checkbox', { name: /conferi no mapa/ });
    type('Motivo da mudança', 'curto');
    click('Salvar dados cadastrais');
    expect(await screen.findByText(/Explique o motivo em pelo menos 10/)).toBeInTheDocument();
    fireEvent.click(check);
    type('Motivo da mudança', 'Correção aceita: mudou de rua.');
    click('Salvar dados cadastrais');
    expect(
      await screen.findByText(
        'Mudou: nome, endereço. O perfil público reflete em até 30 segundos.',
      ),
    ).toBeInTheDocument();
    expect(calls.find((c) => c.key === `POST ${BASE}/core`)!.body).toEqual({
      name: 'Padaria Estrela do Sul',
      category: 'alimentacao',
      address: {
        street: 'Rua B',
        number: '1',
        complement: null,
        neighborhood: 'Centro',
        postalCode: '45985000',
        visibility: 'publica',
      },
      location: { mode: 'manter', pinChecked: true },
      reason: 'Correção aceita: mudou de rua.',
    });
  });

  it('marcar um ponto lê a coordenada colada; coordenada ruim e erro do banco aparecem', async () => {
    const calls = mockApi({
      [`GET ${BASE}/manage`]: () => json(200, manage({ core: core({ location: null }) })),
      [`POST ${BASE}/core`]: () =>
        err(400, 'perfil_fora_da_cidade', 'Esse ponto fica fora do limite do município.'),
    });
    render(<ProfileEditor city="cidade-demo" slug="padaria-estrela" />);
    await screen.findByText(/Sem pin: a empresa aparece só na lista/);
    expect(screen.queryByRole('radio', { name: 'Remover o pin' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Marcar um ponto' }));
    type('Coordenadas (latitude, longitude)', 'perto da praça');
    type('Motivo da mudança', 'Ponto conferido no mapa.');
    click('Salvar dados cadastrais');
    expect(await screen.findByText(/Escreva latitude e longitude/)).toBeInTheDocument();
    type('Coordenadas (latitude, longitude)', '-5,1 -40,2');
    fireEvent.change(screen.getByLabelText('Precisão'), { target: { value: 'aproximada' } });
    click('Salvar dados cadastrais');
    expect(
      await screen.findByText('Esse ponto fica fora do limite do município.'),
    ).toBeInTheDocument();
    expect((calls.find((c) => c.key === `POST ${BASE}/core`)!.body as any).location).toEqual({
      mode: 'ponto',
      lat: -5.1,
      lng: -40.2,
      precision: 'aproximada',
    });
  });

  it('candidato: o painel leva à fila; o dono não vê os dados cadastrais', async () => {
    mockApi({
      [`GET ${BASE}/manage`]: () =>
        json(200, manage({ business: { ...manage().business, status: 'importado' } })),
    });
    render(<ProfileEditor city="cidade-demo" slug="padaria-estrela" />);
    expect(
      await screen.findByRole('heading', { name: 'Candidato a publicação' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Abrir a fila de candidatos' })).toHaveAttribute(
      'href',
      '/moderacao/cidade-demo',
    );
    expect(screen.queryByRole('button', { name: /Tirar do ar/ })).toBeNull();

    vi.unstubAllGlobals();
    mockApi({
      [`GET ${BASE}/manage`]: () => {
        const { core: _omit, ...rest } = manage({ access: 'proprietario' });
        return json(200, rest);
      },
    });
    const owner = render(<ProfileEditor city="cidade-demo" slug="padaria-estrela" />);
    await within(owner.container).findByText(/mudam por pedido de correção/);
    expect(within(owner.container).queryByRole('heading', { name: /Dados cadastrais/ })).toBeNull();
  });
});

describe('abertura da cidade (só administração)', () => {
  it('moderação comum não vê o bloco; o administrador vê a prévia, confirma com motivo e recebe o relatório', async () => {
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/moderation/overview': () =>
        json(200, overview({ canManage: true })),
      'GET /v1/cities/cidade-demo/candidates': page([]),
      'GET /v1/cities/cidade-demo/opening': () =>
        json(200, {
          status: 'preparacao',
          approved: 3,
          ready: 2,
          published: 0,
          toReview: 5,
          problems: [{ slug: 'sem-nada', name: 'Sem Nada', reason: 'sem_conteudo' }],
        }),
      'POST /v1/cities/cidade-demo/open': () =>
        json(200, {
          status: 'publica',
          published: 2,
          refused: [{ slug: 'sem-nada', name: 'Sem Nada', reason: 'sem_conteudo' }],
        }),
    });
    const { container } = render(<CandidatesQueue city="cidade-demo" />);
    expect(await screen.findByRole('heading', { name: 'Abertura da cidade' })).toBeInTheDocument();
    click('Ver o que acontece ao abrir…');
    expect(await screen.findByText('Isto torna a cidade pública agora')).toBeInTheDocument();
    expect(screen.getByText('Sem endereço nem contato público')).toBeInTheDocument();
    expect(screen.getByText('5 (não vão ao ar)')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
    type('Motivo da abertura', 'curto');
    click('Abrir a cidade e publicar 2 perfis');
    expect(await screen.findByText(/pelo menos 10 caracteres/)).toBeInTheDocument();
    expect(calls.some((c) => c.key.startsWith('POST'))).toBe(false);
    type('Motivo da abertura', 'Abertura do piloto autorizada.');
    click('Abrir a cidade e publicar 2 perfis');
    expect(await screen.findByText('Cidade aberta')).toBeInTheDocument();
    expect(screen.getByText(/2 perfis foram ao ar/)).toBeInTheDocument();
    expect(calls.find((c) => c.key.startsWith('POST'))!.body).toEqual({
      reason: 'Abertura do piloto autorizada.',
    });
    // Recarrega a visão geral (a cidade mudou de situação).
    expect(calls.filter((c) => c.key.endsWith('/overview')).length).toBe(2);
  });

  it('com a cidade no ar oferece tirá-la do ar com motivo; moderação comum não vê nada disso', async () => {
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/moderation/overview': () =>
        json(200, overview({ canManage: true, public: true, status: 'publica' })),
      'GET /v1/cities/cidade-demo/candidates': page([]),
      'POST /v1/cities/cidade-demo/close': () => new Response(null, { status: 204 }),
    });
    render(<CandidatesQueue city="cidade-demo" />);
    expect(await screen.findByText('No ar')).toBeInTheDocument();
    click('Tirar a cidade do ar…');
    type('Motivo para tirar a cidade do ar', 'Problema grave em conferência.');
    click('Confirmar: tirar a cidade do ar');
    expect(await screen.findByText('Cidade fora do ar')).toBeInTheDocument();
    expect(calls.find((c) => c.key.startsWith('POST'))!.body).toEqual({
      reason: 'Problema grave em conferência.',
    });

    vi.unstubAllGlobals();
    mockApi({
      'GET /v1/cities/outra/moderation/overview': () => json(200, overview({ slug: 'outra' })),
      'GET /v1/cities/outra/candidates': page([]),
    });
    const other = render(<CandidatesQueue city="outra" />);
    await within(other.container).findByText(/Nenhum candidato esperando/);
    expect(
      within(other.container).queryByRole('heading', { name: 'Abertura da cidade' }),
    ).toBeNull();
  });
});

describe('aprovação com sugestões (missão F1C)', () => {
  const sugestoes = (over: Partial<NonNullable<CoreData['suggestions']>> = {}) => ({
    sourceVersion: '2026-11',
    computedAt: '2026-11-30T10:00:00Z',
    cnae: '4721102',
    publicService: 'loja',
    publicServiceReason: 'cnae_47',
    priority: 80,
    priorityReasons: [],
    signals: [],
    shortlistRank: 4,
    verification: null,
    name: 'Padaria São José',
    category: { slug: 'farmacias-e-saude', name: 'Farmácias e saúde' },
    street: 'Rua das Flôres',
    neighborhood: null,
    location: {
      lat: -17.5,
      lng: -39.7,
      level: 'oficial',
      confidence: 'alta',
      radiusM: 50,
      method: 'cnes',
      source: 'cnes',
    },
    ...over,
  });

  it('quickRows: só acento vem marcado; sugestão velha, igual ou pin já existente somem', () => {
    const base = core({
      name: 'PADARIA SAO JOSE',
      address: { ...core().address!, street: 'Rua das Flores' },
      location: null,
      suggestions: sugestoes(),
    });
    expect(quickRows(base)).toEqual([
      {
        field: 'name',
        label: 'Nome',
        from: 'PADARIA SAO JOSE',
        to: 'Padaria São José',
        preselected: true,
      },
      {
        field: 'street',
        label: 'Rua',
        from: 'Rua das Flores',
        to: 'Rua das Flôres',
        preselected: true,
      },
      {
        field: 'category',
        label: 'Categoria (o nome indica)',
        from: 'Alimentação',
        to: 'Farmácias e saúde',
        preselected: false,
      },
      {
        field: 'location',
        label: 'Pin no mapa, como aproximado',
        from: 'sem pin',
        to: 'coordenada do cadastro oficial · confiança alta · erro provável até 50 m',
        preselected: true,
      },
    ]);
    // o nome foi trocado à mão depois do enriquecimento; já tem pin; categoria já é a sugerida
    const mexido = core({
      name: 'Outro Nome',
      category: 'farmacias-e-saude',
      suggestions: sugestoes({ street: null }),
    });
    expect(quickRows(mexido)).toEqual([]);
    expect(quickRows(core({ suggestions: null }))).toEqual([]);
    // sem categoria: a sugerida vem marcada (sem ela, a aprovação é recusada)
    expect(
      quickRows(
        core({
          category: null,
          location: null,
          suggestions: sugestoes({ name: null, street: null }),
        }),
      ).map((r) => [r.field, r.preselected]),
    ).toEqual([
      ['category', true],
      ['location', true],
    ]);
  });

  it('“Aprovar…” mostra de → para, a pessoa desmarca o que não quer e a API recebe só os campos', async () => {
    const calls = mockApi({
      'GET /v1/cities/cidade-demo/moderation/overview': () => json(200, overview()),
      'GET /v1/cities/cidade-demo/candidates': page([]),
      'GET /v1/cities/cidade-demo/candidates/queue': page([
        {
          ...candidate({ name: 'PADARIA SAO JOSE', slug: 'padaria-sao-jose' }),
          enrichment: {
            priority: 80,
            shortlistRank: 4,
            verifiedBy: 'cnes',
            publicService: 'loja',
            signals: [],
            suggests: {
              name: true,
              category: true,
              location: { level: 'oficial', confidence: 'alta' },
            },
          },
        },
      ]),
      'GET /v1/cities/cidade-demo/businesses/padaria-sao-jose/manage': () =>
        json(
          200,
          manage({
            core: core({
              name: 'PADARIA SAO JOSE',
              address: { ...core().address!, street: 'Rua das Flores', visibility: 'privada' },
              location: null,
              suggestions: sugestoes(),
            }),
          }),
        ),
      'POST /v1/cities/cidade-demo/businesses/padaria-sao-jose/review': () =>
        json(200, { status: 'em_revisao', applied: ['nome', 'endereco'] }),
    });
    const { container } = render(<CandidatesQueue city="cidade-demo" />);
    await screen.findByText(/Nenhum candidato esperando revisão/);
    click('Por prioridade');
    await screen.findByRole('heading', { name: 'PADARIA SAO JOSE' });
    click('Aprovar…');
    const nome = await screen.findByRole('checkbox', {
      name: 'Nome: PADARIA SAO JOSE → Padaria São José',
    });
    expect(nome).toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: /^Rua: Rua das Flores → Rua das Flôres/ }),
    ).toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: /^Categoria \(o nome indica\)/ }),
    ).not.toBeChecked();
    const pin = screen.getByRole('checkbox', { name: /^Pin no mapa, como aproximado/ });
    expect(pin).toBeChecked();
    // 0026: quem aprova sabe que o selo de conferência oficial vai ao perfil.
    expect(
      screen.getByText(/^Conferido em fonte oficial — CNES \(Ministério da Saúde\): ao aprovar/),
    ).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(pin); // a pessoa prefere marcar a porta depois, no mapa
    click('Confirmar: aprovar');
    expect(
      await screen.findByText(
        'PADARIA SAO JOSE foi aprovado e entra no ar quando a cidade abrir. Sugestões aplicadas: nome, endereço.',
      ),
    ).toBeInTheDocument();
    expect(calls.filter((c) => c.key.startsWith('POST')).at(-1)!.body).toEqual({
      decision: 'aprovar',
      publishAddress: true,
      apply: ['name', 'street'],
    });
  });
});
