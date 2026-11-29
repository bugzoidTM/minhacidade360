/**
 * Gerador de dados SINTÉTICOS no layout da Receita (nenhuma empresa real, nenhum CPF real).
 * Serve a testes e à homologação do pipeline antes de qualquer carga real. Cada registro carrega
 * o resultado esperado ("verdade"), então medimos acerto do pipeline, não apenas "rodou".
 * CNPJ básico com prefixo ZZ marca o registro como sintético.
 */
import { computeCnpjCheckDigits, createRng, pick } from '@mc360/domain';
import iconv from 'iconv-lite';
import { EMPRESA_COLUMNS, ESTABELECIMENTO_COLUMNS, SIMPLES_COLUMNS } from './rfb-layout';

export type SyntheticKind =
  | 'pj_normal'
  | 'pj_sem_cep'
  | 'mei_com_fantasia'
  | 'mei_cpf_sem_fantasia'
  | 'baixada'
  | 'outro_municipio'
  | 'cnae_fora'
  | 'filial'
  | 'duplicata_cnpj'
  | 'suprimido'
  | 'possivel_duplicidade'
  | 'linha_malformada'
  | 'falida_ou_em_liquidacao'
  | 'liquidacao_promocao';

export interface TruthRow {
  cnpj: string | null;
  kind: SyntheticKind;
  expect: 'candidato' | 'quarentena' | 'excluido';
}

export interface SyntheticOptions {
  seed: number;
  count: number;
  rfbMunicipalityCode: string;
  uf: string;
}

export interface SyntheticSet {
  estabelecimentos: Buffer[];
  empresas: Buffer[];
  simples: Buffer[];
  truth: TruthRow[];
  suppressed: Set<string>;
}

const BUSINESS_TYPES: readonly { name: string; cnae: string }[] = [
  { name: 'RESTAURANTE', cnae: '5611201' },
  { name: 'PADARIA', cnae: '4721102' },
  { name: 'SUPERMERCADO', cnae: '4711302' },
  { name: 'FARMACIA', cnae: '4771701' },
  { name: 'OFICINA MECANICA', cnae: '4520001' },
  { name: 'MATERIAIS DE CONSTRUCAO', cnae: '4744001' },
  { name: 'ELETRICISTA', cnae: '4321500' },
  { name: 'MODA E CONFECCAO', cnae: '4781400' },
  { name: 'SALAO DE BELEZA', cnae: '9602501' },
  { name: 'POUSADA', cnae: '5510801' },
  { name: 'VARIEDADES', cnae: '4759899' },
];
const STREET_KINDS = ['AVENIDA', 'RUA', 'TRAVESSA', 'PRACA'] as const;
const STREET_NAMES = [
  'DOS COQUEIROS',
  'SAO JOSE',
  'PRIMEIRO DE MAIO',
  'DAS FLORES',
  'JOAO XXIII',
  'DO COMERCIO',
] as const;
const NEIGHBORHOODS = [
  'CENTRO',
  'LIBERDADE',
  'SAO LOURENÇO',
  'BOA VISTA',
  'MONTE CASTELO',
  'IPÊ',
] as const;
const FIRST_NAMES = [
  'MARIA',
  'JOSE',
  'ANA',
  'JOAO',
  'PAULO',
  'LUCIA',
  'CARLOS',
  'FERNANDA',
] as const;
const LAST_NAMES = [
  'SILVA',
  'SOUZA',
  'OLIVEIRA',
  'SANTOS',
  'PEREIRA',
  'LIMA',
  'CARVALHO',
  'ALMEIDA',
] as const;
const ACCENTED = [
  'SÃO JOÃO',
  'AÇAÍ',
  'CONFEITARIA DA VOVÓ',
  'PÃO QUENTE',
  'AÇOUGUE BOM JESUS',
] as const;

const quote = (fields: readonly string[]) =>
  fields.map((f) => `"${f.replace(/"/g, '""')}"`).join(';');
const encode = (lines: string[]) => iconv.encode(lines.join('\n') + '\n', 'latin1');

type EstRow = Record<(typeof ESTABELECIMENTO_COLUMNS)[number], string>;

function estRow(
  overrides: Partial<EstRow> & Pick<EstRow, 'cnpj_basico' | 'cnpj_ordem' | 'cnpj_dv'>,
): string[] {
  const base: Omit<EstRow, 'cnpj_basico' | 'cnpj_ordem' | 'cnpj_dv'> = {
    matriz_filial: '1',
    nome_fantasia: '',
    situacao_cadastral: '02',
    data_situacao_cadastral: '20200101',
    motivo_situacao_cadastral: '00',
    cidade_exterior: '',
    pais: '',
    data_inicio_atividade: '20190101',
    cnae_principal: '4721102',
    cnae_secundaria: '',
    tipo_logradouro: 'RUA',
    logradouro: 'SAO JOSE',
    numero: '100',
    complemento: '',
    bairro: 'CENTRO',
    cep: '45995000',
    uf: 'BA',
    municipio: '0000',
    ddd1: '73',
    telefone1: '30111234',
    ddd2: '',
    telefone2: '',
    ddd_fax: '',
    fax: '',
    email: 'contabilidade@exemplo.invalid',
    situacao_especial: '',
    data_situacao_especial: '',
  };
  const merged: EstRow = { ...base, ...overrides };
  return ESTABELECIMENTO_COLUMNS.map((c) => merged[c]);
}

export function generateSynthetic(options: SyntheticOptions): SyntheticSet {
  const rng = createRng(options.seed);
  const truth: TruthRow[] = [];
  const suppressed = new Set<string>();
  const parts: string[][] = [[], []];
  const empresas: string[] = [];
  const simples: string[] = [];
  const pjLines: { basico: string; line: string[]; legal: string }[] = [];
  const OTHER_MUNICIPALITY = options.rfbMunicipalityCode === '9999' ? '1111' : '9999';

  const cnpjParts = (n: number, ordem = '0001') => {
    const basico = `ZZ${String(n).padStart(6, '0')}`;
    return { basico, ordem, dv: computeCnpjCheckDigits(`${basico}${ordem}`) };
  };
  const full = (c: { basico: string; ordem: string; dv: string }) => `${c.basico}${c.ordem}${c.dv}`;
  const place = (line: string[], index: number) => parts[index % 2]!.push(quote(line));
  const addCompany = (basico: string, legal: string, nature: string, isMei: boolean) => {
    empresas.push(
      quote(
        EMPRESA_COLUMNS.map(
          (c) =>
            ({
              cnpj_basico: basico,
              razao_social: legal,
              natureza_juridica: nature,
              qualificacao_responsavel: '49',
              capital_social: '0,00',
              porte: '01',
              ente_federativo: '',
            })[c],
        ),
      ),
    );
    simples.push(
      quote(
        SIMPLES_COLUMNS.map(
          (c) =>
            ({
              cnpj_basico: basico,
              opcao_simples: isMei ? 'S' : 'N',
              data_opcao_simples: '20200101',
              data_exclusao_simples: '',
              opcao_mei: isMei ? 'S' : 'N',
              data_opcao_mei: isMei ? '20200101' : '',
              data_exclusao_mei: '',
            })[c],
        ),
      ),
    );
  };
  const personName = () => `${pick(rng, FIRST_NAMES)} ${pick(rng, LAST_NAMES)}`;
  const fakeCpf = () => String(Math.floor(rng() * 1e11)).padStart(11, '0');
  const tradeName = (type: string, n: number) =>
    rng() < 0.25
      ? `${pick(rng, ACCENTED)} MODELO ${String(n).padStart(4, '0')}`
      : `${type} MODELO ${String(n).padStart(4, '0')}`;

  for (let n = 1; n <= options.count; n++) {
    const roll = rng();
    const type = pick(rng, BUSINESS_TYPES);
    const address = {
      tipo_logradouro: pick(rng, STREET_KINDS),
      logradouro: pick(rng, STREET_NAMES),
      numero: rng() < 0.1 ? 'S/N' : String(Math.floor(rng() * 900) + 1),
      bairro: pick(rng, NEIGHBORHOODS),
      cep: `4599${Math.floor(rng() * 10)}${String(Math.floor(rng() * 1000)).padStart(3, '0')}`,
    };
    const c = cnpjParts(n);
    const common = {
      cnpj_basico: c.basico,
      cnpj_ordem: c.ordem,
      cnpj_dv: c.dv,
      cnae_principal: type.cnae,
      municipio: options.rfbMunicipalityCode,
      uf: options.uf,
      ...address,
    };

    if (roll < 0.5) {
      const name = tradeName(type.name, n);
      const line = estRow({ ...common, nome_fantasia: rng() < 0.7 ? name : '' });
      const legal = `${name} LTDA`;
      addCompany(c.basico, legal, '2062', false);
      place(line, n);
      pjLines.push({ basico: c.basico, line, legal });
      truth.push({ cnpj: full(c), kind: 'pj_normal', expect: 'candidato' });
    } else if (roll < 0.55) {
      const line = estRow({ ...common, nome_fantasia: tradeName(type.name, n), cep: '' });
      addCompany(c.basico, `${tradeName(type.name, n)} LTDA`, '2062', false);
      place(line, n);
      truth.push({ cnpj: full(c), kind: 'pj_sem_cep', expect: 'candidato' });
    } else if (roll < 0.62) {
      addCompany(c.basico, `${personName()} ${fakeCpf()}`, '2135', true);
      place(estRow({ ...common, nome_fantasia: tradeName(type.name, n) }), n);
      truth.push({ cnpj: full(c), kind: 'mei_com_fantasia', expect: 'quarentena' });
    } else if (roll < 0.7) {
      addCompany(c.basico, `${personName()} ${fakeCpf()}`, '2135', true);
      place(estRow({ ...common, nome_fantasia: '' }), n);
      truth.push({ cnpj: full(c), kind: 'mei_cpf_sem_fantasia', expect: 'quarentena' });
    } else if (roll < 0.77) {
      addCompany(c.basico, `${tradeName(type.name, n)} LTDA`, '2062', false);
      place(
        estRow({ ...common, nome_fantasia: tradeName(type.name, n), situacao_cadastral: '08' }),
        n,
      );
      truth.push({ cnpj: full(c), kind: 'baixada', expect: 'excluido' });
    } else if (roll < 0.84) {
      addCompany(c.basico, `${tradeName(type.name, n)} LTDA`, '2062', false);
      place(
        estRow({
          ...common,
          nome_fantasia: tradeName(type.name, n),
          municipio: OTHER_MUNICIPALITY,
        }),
        n,
      );
      truth.push({ cnpj: full(c), kind: 'outro_municipio', expect: 'excluido' });
    } else if (roll < 0.87) {
      addCompany(c.basico, `${tradeName(type.name, n)} LTDA`, '2062', false);
      place(
        estRow({ ...common, nome_fantasia: tradeName(type.name, n), cnae_principal: '0111301' }),
        n,
      );
      truth.push({ cnpj: full(c), kind: 'cnae_fora', expect: 'excluido' });
    } else if (roll < 0.91 && pjLines.length > 0) {
      const origin = pjLines[Math.floor(rng() * pjLines.length)]!;
      const f = {
        basico: origin.basico,
        ordem: '0002',
        dv: computeCnpjCheckDigits(`${origin.basico}0002`),
      };
      place(
        estRow({
          ...common,
          cnpj_basico: f.basico,
          cnpj_ordem: f.ordem,
          cnpj_dv: f.dv,
          matriz_filial: '2',
          nome_fantasia: `FILIAL ${n}`,
          bairro: 'LIBERDADE',
        }),
        n,
      );
      truth.push({ cnpj: full(f), kind: 'filial', expect: 'candidato' });
    } else if (roll < 0.93 && pjLines.length > 0) {
      // mesma linha repetida na OUTRA parte (arquivos reais podem repetir registros)
      const origin = pjLines[Math.floor(rng() * pjLines.length)]!;
      parts[(n + 1) % 2]!.push(quote(origin.line));
      truth.push({ cnpj: null, kind: 'duplicata_cnpj', expect: 'excluido' });
    } else if (roll < 0.94) {
      addCompany(c.basico, `${tradeName(type.name, n)} LTDA`, '2062', false);
      place(estRow({ ...common, nome_fantasia: tradeName(type.name, n) }), n);
      suppressed.add(full(c));
      truth.push({ cnpj: full(c), kind: 'suprimido', expect: 'excluido' });
    } else if (roll < 0.97 && pjLines.length > 0) {
      // outro CNPJ, mesmo nome + CEP + número de uma empresa já gerada → possível duplicidade
      const origin = pjLines[Math.floor(rng() * pjLines.length)]!;
      const originRow = origin.line;
      const name =
        originRow[ESTABELECIMENTO_COLUMNS.indexOf('nome_fantasia')] ||
        origin.legal.replace(/ LTDA$/, '');
      addCompany(c.basico, `${name} LTDA`, '2062', false);
      const dupLine = estRow({
        ...common,
        nome_fantasia: name,
        cep: originRow[ESTABELECIMENTO_COLUMNS.indexOf('cep')]!,
        numero: originRow[ESTABELECIMENTO_COLUMNS.indexOf('numero')]!,
        cnae_principal: originRow[ESTABELECIMENTO_COLUMNS.indexOf('cnae_principal')]!,
      });
      place(dupLine, n);
      truth.push({ cnpj: full(c), kind: 'possivel_duplicidade', expect: 'candidato' });
    } else {
      place(['x', 'linha', 'quebrada'], n); // 3 colunas em vez de 30
      truth.push({ cnpj: null, kind: 'linha_malformada', expect: 'quarentena' });
    }
  }

  // Empresa falida ou em liquidação (situação "ativa" na Receita; decisão do dono de 29/11/2026: fica fora do guia) e o
  // falso positivo que NÃO pode ser barrado ("Tudo em Liquidação" é promoção). Acrescentadas DEPOIS do sorteio, sem
  // consumir o gerador aleatório: os registros acima continuam idênticos para a mesma semente.
  const windingUp = [
    {
      legal: 'COMERCIO MODELO %n LTDA - MASSA FALIDA',
      fantasia: 'COMERCIO MODELO %n',
      expect: 'excluido',
    },
    { legal: 'COOPERATIVA MODELO %n EM LIQUIDACAO', fantasia: '', expect: 'excluido' },
    { legal: 'LOJA MODELO %n LTDA', fantasia: 'LOJA MODELO %n (FALIDA)', expect: 'excluido' },
    { legal: 'PROMOCOES MODELO %n LTDA', fantasia: 'TUDO EM LIQUIDACAO %n', expect: 'candidato' },
  ] as const;
  const extra = Math.max(windingUp.length, Math.floor(options.count / 500) * windingUp.length);
  for (let i = 0; i < extra; i++) {
    const n = options.count + 1 + i;
    const model = windingUp[i % windingUp.length]!;
    const c = cnpjParts(n);
    const tag = String(n).padStart(4, '0');
    addCompany(c.basico, model.legal.replace('%n', tag), '2062', false);
    place(
      estRow({
        cnpj_basico: c.basico,
        cnpj_ordem: c.ordem,
        cnpj_dv: c.dv,
        cnae_principal: BUSINESS_TYPES[0]!.cnae,
        municipio: options.rfbMunicipalityCode,
        uf: options.uf,
        tipo_logradouro: 'RUA',
        logradouro: 'DAS EMPRESAS ENCERRADAS',
        numero: String(i + 1),
        bairro: 'CENTRO',
        cep: '45990100',
        nome_fantasia: model.fantasia.replace('%n', tag),
      }),
      n,
    );
    truth.push({
      cnpj: full(c),
      kind: model.expect === 'excluido' ? 'falida_ou_em_liquidacao' : 'liquidacao_promocao',
      expect: model.expect,
    });
  }

  return {
    estabelecimentos: parts.map((p) => encode(p)),
    empresas: [encode(empresas)],
    simples: [encode(simples)],
    truth,
    suppressed,
  };
}
