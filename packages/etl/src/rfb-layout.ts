/**
 * Layout dos arquivos de dados abertos do CNPJ (Receita Federal).
 * Fonte: "Novo Layout para os DADOS ABERTOS do CNPJ" (cnpj-metadados.pdf, 6 páginas), lido em
 * 2026-11-28. Ordem das colunas = ordem do documento. Formato: texto, separador ';', sem cabeçalho.
 *
 * ⚠️ A codificação (ISO-8859-1) e o uso de aspas em todos os campos NÃO constam do PDF; são o
 * comportamento conhecido dos arquivos publicados e devem ser CONFIRMADOS na primeira amostra real
 * (docs/licenses/fontes-de-dados.md). Por isso a codificação é configurável.
 */

export const ESTABELECIMENTO_COLUMNS = [
  'cnpj_basico',
  'cnpj_ordem',
  'cnpj_dv',
  'matriz_filial',
  'nome_fantasia',
  'situacao_cadastral',
  'data_situacao_cadastral',
  'motivo_situacao_cadastral',
  'cidade_exterior',
  'pais',
  'data_inicio_atividade',
  'cnae_principal',
  'cnae_secundaria',
  'tipo_logradouro',
  'logradouro',
  'numero',
  'complemento',
  'bairro',
  'cep',
  'uf',
  'municipio',
  'ddd1',
  'telefone1',
  'ddd2',
  'telefone2',
  'ddd_fax',
  'fax',
  'email',
  'situacao_especial',
  'data_situacao_especial',
] as const;

export const EMPRESA_COLUMNS = [
  'cnpj_basico',
  'razao_social',
  'natureza_juridica',
  'qualificacao_responsavel',
  'capital_social',
  'porte',
  'ente_federativo',
] as const;

export const SIMPLES_COLUMNS = [
  'cnpj_basico',
  'opcao_simples',
  'data_opcao_simples',
  'data_exclusao_simples',
  'opcao_mei',
  'data_opcao_mei',
  'data_exclusao_mei',
] as const;

export type Estabelecimento = Record<(typeof ESTABELECIMENTO_COLUMNS)[number], string>;
export type Empresa = Record<(typeof EMPRESA_COLUMNS)[number], string>;
export type Simples = Record<(typeof SIMPLES_COLUMNS)[number], string>;

export function rowToRecord<K extends string>(
  columns: readonly K[],
  row: readonly string[],
): Record<K, string> | null {
  if (row.length !== columns.length) return null;
  const record = {} as Record<K, string>;
  columns.forEach((name, i) => {
    record[name] = (row[i] as string).trim();
  });
  return record;
}
