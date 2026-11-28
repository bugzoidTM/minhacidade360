import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import {
  Alert,
  AddressPlate,
  Badge,
  BusinessCard,
  Button,
  ChecklistItem,
  Chip,
  Field,
  LoadingList,
  Logo,
  SelectField,
  TextAreaField,
  PrototypeBanner,
  SkipLink,
  StateBlock,
  formatCep,
} from '../src';

describe('componentes', () => {
  it('botão indisponível continua focável, explica o motivo e não executa', () => {
    let clicks = 0;
    render(
      <Button unavailableReason="Disponível na Fase 2." onClick={() => (clicks += 1)}>
        Salvar
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Salvar' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled(); // continua na ordem de tabulação
    expect(button).toHaveAccessibleDescription('Disponível na Fase 2.');
    button.click();
    expect(clicks).toBe(0);
  });

  it('botão disponível executa a ação', () => {
    let clicks = 0;
    render(<Button onClick={() => (clicks += 1)}>Buscar</Button>);
    screen.getByRole('button', { name: 'Buscar' }).click();
    expect(clicks).toBe(1);
  });

  it('chip expõe estado pressionado', () => {
    render(<Chip pressed>Farmácias</Chip>);
    expect(screen.getByRole('button', { name: 'Farmácias' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('placa de endereço: formata, e sem endereço diz que não foi publicado', () => {
    const { container, rerender } = render(
      <AddressPlate
        address={{
          street: 'Avenida Modelo',
          number: '120',
          neighborhood: 'Centro',
          postalCode: '45995000',
        }}
      />,
    );
    expect(container.querySelector('address')).toHaveTextContent('Avenida Modelo, 120');
    expect(container).toHaveTextContent('Centro · CEP 45995-000');
    rerender(<AddressPlate address={null} />);
    expect(container.querySelector('address')).toHaveTextContent('Endereço não publicado');
    expect(formatCep('45995000')).toBe('45995-000');
    expect(formatCep('123')).toBe('123');
  });

  it('erro é anunciado (alert); vazio não; carregando é status ocupado', () => {
    const { rerender } = render(
      <StateBlock kind="error" title="Não foi possível buscar">
        Tente de novo.
      </StateBlock>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível buscar');
    rerender(<StateBlock kind="empty" title="Nada por aqui" />);
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(<LoadingList label="Carregando empresas" />);
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Carregando empresas…');
  });

  it('campo associa rótulo, dica e erro', () => {
    render(<Field label="Nome da empresa" hint="Como aparece na placa." error="Informe o nome." />);
    const input = screen.getByLabelText('Nome da empresa');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Como aparece na placa. Informe o nome.');
  });

  it('cartão de empresa: título é link, marca seleção e mostra frescor', () => {
    render(
      <BusinessCard
        name="Padaria Modelo"
        href="/x"
        categoryName="Alimentação"
        address={{ street: 'Rua A', number: '1' }}
        freshness="Atualizado em 28/11/2026 · Dados fictícios"
        selected
        badges={<Badge tone="success">Verificado</Badge>}
      />,
    );
    const card = screen.getByRole('article');
    expect(card).toHaveAttribute('aria-current', 'true');
    expect(within(card).getByRole('link', { name: 'Padaria Modelo' })).toHaveAttribute(
      'href',
      '/x',
    );
    expect(card).toHaveTextContent('Atualizado em 28/11/2026');
  });

  it('checklist informa concluído/pendente a leitores de tela', () => {
    render(
      <ul>
        <ChecklistItem done label="Nome" />
        <ChecklistItem done={false} label="Horário" hint="Informe de segunda a sábado." />
      </ul>,
    );
    expect(screen.getByText('(concluído)')).toBeInTheDocument();
    expect(screen.getByText('(pendente)')).toBeInTheDocument();
  });

  it('composição completa não tem violações automáticas de acessibilidade (axe)', async () => {
    const { container } = render(
      <div>
        <SkipLink />
        <PrototypeBanner>Protótipo · dados fictícios</PrototypeBanner>
        <header>
          <Logo href="/" />
        </header>
        <main id="conteudo">
          <h1>Buscar na sua cidade</h1>
          <Field label="O que você procura?" />
          <SelectField
            label="Seu vínculo"
            hint="Escolha um."
            options={[{ value: 'a', label: 'Proprietário' }]}
          />
          <TextAreaField label="Mensagem" hint="Até 1000 caracteres." error="Texto longo demais." />
          <Alert kind="sucesso" title="Pedido enviado">
            Aguarde a análise.
          </Alert>
          <Alert kind="erro">Algo deu errado.</Alert>
          <Chip pressed={false}>Farmácias</Chip>
          <Button unavailableReason="Disponível na Fase 2.">Salvar</Button>
          <h2>Resultados</h2>
          <ul>
            <li>
              <BusinessCard
                name="Padaria Modelo"
                href="/x"
                categoryName="Alimentação"
                address={null}
                freshness="Atualizado em 28/11/2026"
              />
            </li>
          </ul>
          <StateBlock kind="error" title="Erro">
            Tente novamente.
          </StateBlock>
          <LoadingList />
        </main>
      </div>,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});
