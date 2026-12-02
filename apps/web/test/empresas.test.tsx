// @vitest-environment jsdom
/**
 * F1-08: "Cadastrar minha empresa" (inclusão pelo dono), QR code e "Divulgue seu perfil", e a página Para empresas.
 */
import { computeCnpjCheckDigits } from '@mc360/domain';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { BusinessSignupForm } from '../src/components/BusinessSignup';
import { QrCode, qrSvg } from '../src/components/QrCode';
import { CityShare, SharePanel } from '../src/components/SharePanel';
import { setCsrf } from '../src/lib/browser-api';
import { err, json, mockApi } from './mock-api';

const base = 'ZZINCL000001';
const CNPJ = `${base}${computeCnpjCheckDigits(base)}`;
const OPTIONS = {
  cities: [{ slug: 'cidade-preparo', name: 'Cidade Preparo', uf: 'XX', open: false }],
  categories: [{ slug: 'alimentacao', name: 'Alimentação' }],
};
const pdf = (name = 'ccmei.pdf') => new File(['%PDF-1.4'], name, { type: 'application/pdf' });
const type = (label: RegExp | string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pick = (label: RegExp | string, ...files: File[]) =>
  fireEvent.change(screen.getByLabelText(label), { target: { files } });

async function fill() {
  await screen.findByLabelText('Nome da empresa');
  type('Nome da empresa', 'Doces da Ana');
  type('CNPJ', CNPJ);
  type('Categoria', 'alimentacao');
  type('Rua', 'Rua das Flores');
  type('Contato 1', '(73) 99999-0000');
  pick('Documentos de prova', pdf());
}

beforeEach(() => setCsrf(''));
afterEach(() => vi.unstubAllGlobals());

describe('Cadastrar minha empresa', () => {
  it('a cidade única vem escolhida; o formulário passa no axe', async () => {
    mockApi({ 'GET /v1/empresas/cidades': () => json(200, OPTIONS) });
    const { container } = render(<BusinessSignupForm navigate={vi.fn()} />);
    expect(await screen.findByLabelText('Cidade da empresa')).toHaveValue('cidade-preparo');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('CNPJ com dígito errado é recusado antes de enviar', async () => {
    const calls = mockApi({ 'GET /v1/empresas/cidades': () => json(200, OPTIONS) });
    render(<BusinessSignupForm navigate={vi.fn()} />);
    await fill();
    type('CNPJ', '11.111.111/1111-11');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar cadastro' }));
    expect(await screen.findByText(/dígitos verificadores/)).toBeTruthy();
    expect(calls.map((c) => c.key)).toEqual(['GET /v1/empresas/cidades']);
  });

  it('envia o cadastro (endereço privado por padrão), os documentos e vai para Meus pedidos', async () => {
    const calls = mockApi({
      'GET /v1/empresas/cidades': () => json(200, OPTIONS),
      'POST /v1/empresas/cadastro': () =>
        json(201, { claimId: 'c9', businessSlug: 'doces-da-ana', kind: 'inclusao' }),
      'POST /v1/claims/c9/evidence': () => json(201, { id: 'ev' }),
    });
    const navigate = vi.fn();
    render(<BusinessSignupForm navigate={navigate} />);
    await fill();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar cadastro' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/conta/pedidos?novo=1'));
    expect(calls.map((c) => c.key)).toEqual([
      'GET /v1/empresas/cidades',
      'POST /v1/empresas/cadastro',
      'POST /v1/claims/c9/evidence',
    ]);
    expect(calls[1]!.body).toMatchObject({
      cidade: 'cidade-preparo',
      nome: 'Doces da Ana',
      cnpj: CNPJ,
      categoria: 'alimentacao',
      endereco: { rua: 'Rua das Flores', publico: false },
      contatos: [{ canal: 'whatsapp', valor: '(73) 99999-0000' }],
      vinculo: 'proprietario',
    });
  });

  it('empresa que já está no guia: aponta o pedido de posse do perfil', async () => {
    mockApi({
      'GET /v1/empresas/cidades': () => json(200, OPTIONS),
      'POST /v1/empresas/cadastro': () =>
        json(409, {
          error: {
            code: 'inclusao_ja_no_guia',
            message: 'Já está no guia.',
            businessSlug: 'loja-x',
          },
        }),
    });
    render(<BusinessSignupForm navigate={vi.fn()} />);
    await fill();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar cadastro' }));
    const link = await screen.findByRole('link', { name: 'pedir a posse do perfil' });
    expect(link.getAttribute('href')).toBe('/cidade-preparo/empresas/loja-x/reivindicar');
  });

  it('limite de pedidos (429 de regra) mostra a mensagem da regra, não "muitas tentativas"', async () => {
    mockApi({
      'GET /v1/empresas/cidades': () => json(200, OPTIONS),
      'POST /v1/empresas/cadastro': () =>
        err(429, 'inclusao_limite_usuario', 'Você já tem 5 pedidos em análise.'),
    });
    render(<BusinessSignupForm navigate={vi.fn()} />);
    await fill();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar cadastro' }));
    expect(await screen.findByText('Você já tem 5 pedidos em análise.')).toBeTruthy();
  });
});

describe('QR code e Divulgue seu perfil', () => {
  it('QR em SVG acessível, com a zona quieta; o arquivo baixado é um SVG completo', () => {
    render(
      <QrCode text="https://minhacidade360.nutef.com/cidade/empresas/x" label="QR do perfil" />,
    );
    const svg = screen.getByRole('img', { name: 'QR do perfil' });
    const side = Number(svg.getAttribute('viewBox')!.split(' ')[2]);
    expect(side).toBeGreaterThanOrEqual(21 + 8); // versão 1 (21 módulos) + 4 de margem de cada lado
    expect(svg.querySelector('path')!.getAttribute('d')).toMatch(/^M\d+ \d+h1v1h-1z/);
    expect(qrSvg('abc')).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*>.*<\/svg>$/);
  });

  it('mostra o link público do perfil, copia e tem o QR', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<SharePanel city="cidade-demo" slug="padaria-estrela" name="Padaria Estrela" />);
    const url = `${window.location.origin}/cidade-demo/empresas/padaria-estrela`;
    expect(await screen.findByRole('link', { name: url })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copiar link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(url));
    expect(screen.getByRole('img', { name: /QR code do perfil de Padaria Estrela/ })).toBeTruthy();
    // sem o Explorer ligado na cidade, nada de 3D
    expect(screen.queryByRole('heading', { name: 'Sua empresa no Explorer 3D' })).toBeNull();
  });

  it('com o Explorer ligado: link e QR da empresa em 3D, com nomes distintos (F1C-02)', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { container } = render(
      <SharePanel
        city="cidade-demo"
        slug="padaria-estrela"
        name="Padaria Estrela"
        explorer="/explorar/cidade-demo?e=padaria-estrela"
      />,
    );
    const url3d = `${window.location.origin}/explorar/cidade-demo?e=padaria-estrela`;
    expect(await screen.findByRole('link', { name: url3d })).toBeTruthy();
    expect(
      screen.getByRole('img', { name: 'QR code de Padaria Estrela no Explorer 3D' }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copiar link do Explorer 3D' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(url3d));
    expect(screen.getByRole('button', { name: 'Copiar link' })).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('Divulgar a cidade: QR do guia e do Explorer 3D (moderação)', async () => {
    const { container } = render(
      <CityShare city="cidade-demo" cityName="Cidade Demo" explorer="/explorar/cidade-demo" />,
    );
    expect(
      await screen.findByRole('link', { name: `${window.location.origin}/cidade-demo` }),
    ).toBeTruthy();
    expect(screen.getByRole('img', { name: 'QR code do guia de Cidade Demo' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'QR code do Explorer 3D de Cidade Demo' })).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });
});
