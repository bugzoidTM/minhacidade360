import { describe, expect, it } from 'vitest';
import {
  acentuarNome,
  atendimentoPorCnae,
  categoryForCnae,
  categoriaSugerida,
  categoriasPeloNome,
  chaveDeBairro,
  chaveDeLogradouro,
  pontuarPrioridade,
  selecionarLista,
  sinaisDoNome,
  termosDaAtividade,
  type EntradaDePrioridade,
  type ItemDaLista,
} from '../src';

describe('acentos', () => {
  it('devolve os acentos que a Receita tira, mantendo a caixa', () => {
    expect(acentuarNome('Clinica Sao Jose')).toEqual({ texto: 'Clínica São José', trocas: 3 });
    expect(acentuarNome('MOVEIS E ELETRO').texto).toBe('MÓVEIS E ELETRO');
    expect(acentuarNome('Acougue do Ze').texto).toBe('Açougue do Zé');
    expect(acentuarNome('farmacia popular').texto).toBe('farmácia popular');
    expect(acentuarNome('Estacao do Acai').texto).toBe('Estação do Açaí');
  });

  it('não mexe em palavra ambígua nem em palavra que já tem acento', () => {
    // "e" pode ser "é"; "secretaria" pode ser "secretária"; "Luis" tem as duas grafias.
    expect(acentuarNome('Pizza e Cia').trocas).toBe(0);
    expect(acentuarNome('Secretaria Luis').trocas).toBe(0);
    expect(acentuarNome('Clínica Sao Paulo').texto).toBe('Clínica São Paulo');
    expect(acentuarNome('').texto).toBe('');
  });

  it('não inventa: palavra desconhecida passa igual', () => {
    expect(acentuarNome('Venturim Gasperini Brauer')).toEqual({
      texto: 'Venturim Gasperini Brauer',
      trocas: 0,
    });
  });
});

describe('atendimento ao público pelo CNAE', () => {
  it('comércio varejista, restaurante, salão e oficina têm porta aberta', () => {
    expect(atendimentoPorCnae('4781400').atendimento).toBe('loja');
    expect(atendimentoPorCnae('5611201').atendimento).toBe('loja');
    expect(atendimentoPorCnae('9602501').atendimento).toBe('loja');
    expect(atendimentoPorCnae('4520001').atendimento).toBe('loja');
    expect(atendimentoPorCnae('8640202').atendimento).toBe('loja'); // laboratório
  });

  it('atacado, obra pesada e cantina privativa não atendem o consumidor', () => {
    expect(atendimentoPorCnae('4530701').atendimento).toBe('sem_atendimento');
    expect(atendimentoPorCnae('4211101').atendimento).toBe('sem_atendimento');
    expect(atendimentoPorCnae('5620103').atendimento).toBe('sem_atendimento');
    expect(atendimentoPorCnae('1091101').atendimento).toBe('sem_atendimento');
  });

  it('pedreiro, eletricista e dedetização vão até o cliente', () => {
    expect(atendimentoPorCnae('4399103').atendimento).toBe('no_cliente');
    expect(atendimentoPorCnae('4321500').atendimento).toBe('no_cliente');
    expect(atendimentoPorCnae('8122200').atendimento).toBe('no_cliente');
  });

  it('o prefixo mais longo vence (4321 é serviço, não obra; 4744 é loja, não obra)', () => {
    expect(atendimentoPorCnae('4744099')).toEqual({ atendimento: 'loja', motivo: 'cnae_47' });
    expect(atendimentoPorCnae('4321500').motivo).toBe('cnae_4321');
  });

  it('PJ de saúde só é consultório quando o nome dá sinal de lugar de atendimento', () => {
    expect(atendimentoPorCnae('8630503', 'Clinica Brauer').atendimento).toBe('consultorio');
    expect(atendimentoPorCnae('8630504', 'Odonto Sorriso').atendimento).toBe('consultorio');
    expect(atendimentoPorCnae('8630503', 'Fulano Servicos Medicos')).toEqual({
      atendimento: 'incerto',
      motivo: 'pj_de_profissional_sem_sinal_de_consultorio',
    });
    expect(atendimentoPorCnae('8610102', 'Qualquer Nome').atendimento).toBe('loja'); // hospital
  });

  it('CNAE sem regra fica incerto', () => {
    expect(atendimentoPorCnae('0161003')).toEqual({
      atendimento: 'incerto',
      motivo: 'cnae_sem_regra',
    });
  });
});

describe('categoria pelo nome', () => {
  it('acha a categoria pela expressão mais longa', () => {
    expect(categoriasPeloNome('Padaria Pao Quente')).toEqual(['alimentacao']);
    expect(categoriasPeloNome('Estetica Automotiva Brilho')).toEqual(['oficinas-e-autopecas']);
    expect(categoriasPeloNome('Studio de Estetica Bela')).toEqual(['beleza']);
    expect(categoriasPeloNome('Casa de Materiais de Construcao')).toEqual(['construcao']);
  });

  it('nome de pessoa ou sem pista não sugere nada', () => {
    expect(categoriasPeloNome('Venturim Gasperini')).toEqual([]);
    expect(categoriasPeloNome('Barbosa e Filhos')).toEqual([]); // "bar" só como palavra inteira
  });

  it('sugere outra categoria só quando o nome aponta para uma, diferente da do CNAE', () => {
    expect(categoriaSugerida('Auto Pecas Silva', 'construcao')).toBe('oficinas-e-autopecas');
    expect(categoriaSugerida('Auto Pecas Silva', 'oficinas-e-autopecas')).toBeNull();
    // "celulares" serve a serviços e a comércio: nenhuma das duas contradiz o CNAE.
    expect(categoriaSugerida('Celulares Center', 'comercio-geral')).toBeNull();
    expect(categoriaSugerida('Celulares Center', 'servicos-domesticos-e-tecnicos')).toBeNull();
    expect(categoriaSugerida('Fulano de Tal', 'beleza')).toBeNull();
  });
});

describe('sinais do nome', () => {
  it('reconhece sigla, nome genérico, cara de B2B e PJ de profissional', () => {
    expect(sinaisDoNome('JMR Comercio')).toContain('nome_sigla');
    expect(sinaisDoNome('J M Silva Moveis')).toContain('nome_sigla');
    expect(sinaisDoNome('Comercio e Servicos Ltda')).toContain('nome_generico');
    expect(sinaisDoNome('Distribuidora de Bebidas Sul')).toContain('nome_b2b');
    expect(sinaisDoNome('Ana Souza Servicos Medicos')).toContain('pj_de_profissional');
    expect(sinaisDoNome('Abc')).toContain('nome_curto');
    expect(sinaisDoNome('Dr. Pet Clinica Veterinaria')).not.toContain('nome_sigla');
    expect(sinaisDoNome('Spe Teixeira de Freitas Eficiencia Energetica')).toContain('nome_b2b');
    expect(sinaisDoNome('Farmacia Popular')).toEqual([]);
  });
});

describe('chaves de endereço', () => {
  it('iguala abreviação, acento, tipo repetido e preposição', () => {
    const osm = chaveDeLogradouro('Avenida Presidente Getúlio Vargas');
    expect(chaveDeLogradouro('Av. Pres. Getulio Vargas')).toEqual(osm);
    expect(chaveDeLogradouro('AVENIDA AVENIDA PRESIDENTE GETULIO VARGAS')).toEqual(osm);
    expect(osm).toEqual({ tipo: 'avenida', nome: 'presidente getulio vargas' });
    expect(chaveDeLogradouro('Rua Sao Paulo').nome).toBe(
      chaveDeLogradouro('Rua de São Paulo').nome,
    );
  });

  it('rodovias e números', () => {
    expect(chaveDeLogradouro('Rodovia Br 101')).toEqual({ tipo: 'rodovia', nome: 'br101' });
    expect(chaveDeLogradouro('Rodovia BR-101').nome).toBe('br101');
    expect(chaveDeLogradouro('Rua Um').nome).toBe(chaveDeLogradouro('Rua 1').nome);
  });

  it('rua de uma letra continua com nome', () => {
    expect(chaveDeLogradouro('Rua A')).toEqual({ tipo: 'rua', nome: 'a' });
    expect(chaveDeLogradouro('Rua E').nome).toBe('e');
  });

  it('bairros: número romano, por extenso e prefixo "bairro"', () => {
    expect(chaveDeBairro('Liberdade II')).toBe(chaveDeBairro('Liberdade Dois'));
    expect(chaveDeBairro('Jd. Caraipe')).toBe(chaveDeBairro('Jardim Caraípe'));
    expect(chaveDeBairro('Bairro Centro')).toBe('centro');
    expect(chaveDeBairro('Urbis I')).toBe('urbis 1');
  });
});

describe('prioridade', () => {
  const base: EntradaDePrioridade = {
    atendimento: 'loja',
    categoria: 'farmacias-e-saude',
    nivelGeo: 'rua_bairro',
    temNumero: true,
    temEnderecoPublicavel: true,
    temNomeFantasia: true,
    inicioAtividade: '2015-03-01',
    hoje: '2026-12-01',
    sinais: [],
  };

  it('soma os pesos e explica cada parcela', () => {
    const p = pontuarPrioridade(base);
    expect(p.pontos).toBe(40 + 12 + 12 + 4 + 4 + 8 + 6);
    expect(p.motivos).toEqual([
      'atendimento:loja+40',
      'categoria:farmacias-e-saude+12',
      'local:rua_bairro+12',
      'numero+4',
      'endereco_publicavel+4',
      'nome_fantasia+8',
      'antiguidade+6',
    ]);
  });

  it('penaliza sinais, nunca passa de 0 a 100 e é determinística', () => {
    const ruim = pontuarPrioridade({
      ...base,
      atendimento: 'sem_atendimento',
      nivelGeo: null,
      temNumero: false,
      temNomeFantasia: false,
      inicioAtividade: '2026-10-01',
      sinais: ['nome_b2b', 'nome_sigla', 'nome_b2b'],
    });
    expect(ruim.pontos).toBe(0);
    expect(ruim.motivos).toContain('nome_b2b-20');
    expect(pontuarPrioridade(base)).toEqual(pontuarPrioridade(base));
  });
});

describe('lista curta', () => {
  const item = (
    chave: string,
    categoria: string,
    pontos: number,
    extra: Partial<ItemDaLista> = {},
  ) => ({
    chave,
    categoria,
    pontos,
    atendimento: 'loja' as const,
    sinais: [] as string[],
    ...extra,
  });

  it('garante o mínimo de cada categoria, depois completa por nota com teto', () => {
    const itens = [
      ...Array.from({ length: 10 }, (_, i) => item(`f${i}`, 'farmacias', 90 - i)),
      item('h1', 'hospedagem', 41),
      item('h2', 'hospedagem', 40),
      item('b1', 'beleza', 50),
    ];
    const lista = selecionarLista(itens, {
      total: 6,
      minimoPorCategoria: 2,
      maximoPorCategoria: 3,
      notaMinima: 30,
    });
    expect(lista.map((i) => i.chave)).toEqual(['f0', 'f1', 'f2', 'b1', 'h1', 'h2']);
  });

  it('deixa de fora quem não atende, nome B2B, duplicidade e nota baixa', () => {
    const lista = selecionarLista(
      [
        item('a', 'x', 80, { atendimento: 'sem_atendimento' }),
        item('b', 'x', 80, { sinais: ['nome_b2b'] }),
        item('c', 'x', 80, { sinais: ['possivel_duplicidade'] }),
        item('d', 'x', 10),
        item('e', 'x', 60),
      ],
      { total: 10, minimoPorCategoria: 1, maximoPorCategoria: 10, notaMinima: 30 },
    );
    expect(lista.map((i) => i.chave)).toEqual(['e']);
  });

  it('verificado em fonte oficial entra primeiro e não conta no teto; as exclusões valem para ele também', () => {
    const itens = [
      ...Array.from({ length: 4 }, (_, i) => item(`f${i}`, 'farmacias', 90 - i)),
      item('v1', 'farmacias', 40, { verificado: true }),
      item('v2', 'farmacias', 38, { verificado: true }),
      item('v3', 'farmacias', 80, { verificado: true, atendimento: 'sem_atendimento' }),
      item('v4', 'farmacias', 20, { verificado: true }), // nota abaixo do mínimo
      item('b1', 'beleza', 50),
      item('b2', 'beleza', 45),
    ];
    const lista = selecionarLista(itens, {
      total: 6,
      minimoPorCategoria: 1,
      maximoPorCategoria: 2,
      notaMinima: 30,
    });
    // v1 e v2 primeiro; beleza garante o mínimo (b1); o teto de 2 só conta f0 e f1 — v1/v2 não ocupam vaga nele.
    expect(lista.map((i) => i.chave)).toEqual(['f0', 'f1', 'b1', 'b2', 'v1', 'v2']);
  });
});

describe('termos de atividade (busca)', () => {
  it('dão as palavras com que o consumidor procura a atividade do CNAE (prefixo mais longo)', () => {
    expect(termosDaAtividade('8630504')).toBe('dentista odontologia consultório odontológico');
    expect(termosDaAtividade('8640202')).toMatch(/^laboratório/);
    expect(termosDaAtividade('8640205')).toMatch(/^exames/);
    expect(termosDaAtividade('4781400')).toMatch(/loja de roupas/);
    expect(termosDaAtividade('0161003')).toBeNull();
  });
});

describe('correções da auditoria de 01/12/2026', () => {
  it('medicamento veterinário (4771704) é comércio geral (agropecuária/pet), não farmácia', () => {
    expect(categoryForCnae('4771704')).toBe('comercio-geral');
    expect(categoryForCnae('4771701')).toBe('farmacias-e-saude');
  });
});
