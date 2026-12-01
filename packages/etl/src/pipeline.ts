/**
 * Pipeline ETL do CNPJ (PRD 4.2). Entrada: fluxos de bytes no layout da Receita. Saída: CANDIDATOS
 * para revisão (nunca páginas públicas), quarentena e relatório. Não escreve em banco: a persistência
 * idempotente é a F1-01. Determinístico: mesma entrada + mesma config = mesma saída (mesmo jobId).
 *
 * Princípios de privacidade (docs/privacy/politica-de-publicacao.md):
 *  - minimização: telefone/e-mail do cadastro NÃO entram na saída (só "havia ou não");
 *  - razão social com CPF jamais sai; MEI/EI sem nome fantasia vai para quarentena;
 *  - endereço de MEI/EI (possível residência) não é publicável;
 *  - linhas descartadas não são guardadas, só contadas por motivo.
 */
import { createHash } from 'node:crypto';
import {
  buildCnpj,
  categoryForCnae,
  decidePublication,
  isMatrizByOrdem,
  isValidCnpj,
  maskCnpj,
  situationFromRfbCode,
  slugify,
  stripCpfLike,
  toDisplayName,
  uniqueSlug,
} from '@mc360/domain';
import {
  EMPRESA_COLUMNS,
  ESTABELECIMENTO_COLUMNS,
  SIMPLES_COLUMNS,
  rowToRecord,
} from './rfb-layout';
import { parseRfbCsv, type ByteSource, type InputStats } from './rfb-parse';

export interface PipelineConfig {
  /** Código do município na tabela da RECEITA (≠ código IBGE). */
  rfbMunicipalityCode: string;
  uf: string;
  /** Edição da fonte, ex.: "2026-11". */
  sourceVersion: string;
  collectedAt: string;
  license: string;
  suppressedCnpjs?: ReadonlySet<string>;
  encoding?: 'latin1' | 'utf8';
  /** Tamanho da amostra de auditoria (PRD F0-04: 100). */
  sampleSize?: number;
}

export interface PipelineInput {
  estabelecimentos: ByteSource[];
  empresas: ByteSource[];
  simples: ByteSource[];
}

export interface CandidateAddress {
  street: string | null;
  number: string | null;
  complement: string | null;
  neighborhood: string | null;
  postalCode: string | null;
}

export interface Candidate {
  cnpj: string;
  isMatriz: boolean;
  name: string;
  slug: string;
  categorySlug: string;
  cnae: string;
  /** Data de início de atividade (AAAA-MM-DD), dado público do CNPJ; null se ausente ou inválida. */
  startedAt: string | null;
  /** De onde veio o nome exibido: nome fantasia ou razão social de pessoa jurídica. */
  nameSource: string;
  /** null = endereço não publicável (ver reasons/flags). */
  address: CandidateAddress | null;
  flags: string[];
  possibleDuplicateOf: string | null;
  provenance: { source: 'receita_federal'; version: string; license: string; collectedAt: string };
}

export interface QuarantineEntry {
  reason: string;
  stage: 'estabelecimentos' | 'empresas' | 'simples' | 'montagem';
  /** Presente quando a empresa é identificável (CNPJ é dado público de PJ). */
  cnpj: string | null;
  displayName: string | null;
  categorySlug: string | null;
  flags: string[];
  reasons: string[];
  /** Linha/arquivo, para localizar linhas malformadas sem copiar o conteúdo delas. */
  where: string | null;
}

export interface SampleRow {
  cnpjMasked: string;
  outcome: 'candidato' | 'quarentena';
  displayName: string | null;
  categorySlug: string | null;
  hasPublishableAddress: boolean;
  flags: string[];
  reasons: string[];
}

export interface PipelineReport {
  jobId: string;
  config: Omit<PipelineConfig, 'suppressedCnpjs'> & { suppressedCount: number };
  inputs: InputStats[];
  counters: Record<string, number>;
  totals: { candidates: number; quarantine: number; keptAfterFilters: number };
  categories: Record<string, number>;
  unmappedCnaePrefixes: Record<string, number>;
  quality: {
    withPublishableAddress: number;
    withPostalCode: number;
    filiais: number;
    possibleDuplicates: number;
  };
  sample: SampleRow[];
}

/**
 * CNPJ que a fonte diz NÃO pertencer mais ao guia: o candidato já gravado (se ainda for só importado, sem pessoa
 * nenhuma ter mexido) é arquivado pela gravação. Nunca entra no relatório (só as contagens, em `counters`).
 */
export interface Withdrawal {
  cnpj: string;
  reason: 'situacao_nao_ativa' | 'nome_indica_encerramento';
}

export interface PipelineResult {
  candidates: Candidate[];
  quarantine: QuarantineEntry[];
  withdrawn: Withdrawal[];
  report: PipelineReport;
}

interface Kept {
  cnpj: string;
  basico: string;
  isMatriz: boolean;
  tradeName: string | null;
  cnae: string;
  categorySlug: string;
  startedAt: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  neighborhood: string | null;
  postalCode: string | null;
  hasPhone: boolean;
  hasEmail: boolean;
}

const bump = (counters: Map<string, number>, key: string, by = 1) =>
  counters.set(key, (counters.get(key) ?? 0) + by);
const sortedObject = (map: Map<string, number>): Record<string, number> =>
  Object.fromEntries([...map.entries()].sort(([a], [b]) => a.localeCompare(b)));
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

function cleanText(value: string): string | null {
  const text = stripCpfLike(value).replace(/\s+/g, ' ').trim();
  return text === '' ? null : text;
}

/** "20190315" → "2019-03-15"; vazio, zeros ou data impossível → null. */
function isoDate(value: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

function normalizeNumber(value: string): string | null {
  const v = value.trim().toUpperCase();
  return v === '' || v === 'S/N' || v === 'SN' || v === '0' ? null : v;
}

export async function runPipeline(
  input: PipelineInput,
  config: PipelineConfig,
): Promise<PipelineResult> {
  const counters = new Map<string, number>();
  const unmapped = new Map<string, number>();
  const inputs: InputStats[] = [];
  const quarantine: QuarantineEntry[] = [];
  const withdrawn: Withdrawal[] = [];
  const suppressed = config.suppressedCnpjs ?? new Set<string>();
  const parseOptions = { encoding: config.encoding ?? ('latin1' as const) };

  // ---- Passo 1: estabelecimentos (filtra município, situação, exterior, CNPJ, CNAE, supressão)
  const kept = new Map<string, Kept>();
  for (const [index, source] of input.estabelecimentos.entries()) {
    const name = `Estabelecimentos${index}`;
    const parsed = parseRfbCsv(name, source, parseOptions);
    let line = 0;
    for await (const row of parsed.rows) {
      line += 1;
      bump(counters, 'estabelecimentos_lidos');
      const rec = rowToRecord(ESTABELECIMENTO_COLUMNS, row);
      if (!rec) {
        bump(counters, 'linha_malformada');
        quarantine.push({
          reason: 'linha_malformada',
          stage: 'estabelecimentos',
          cnpj: null,
          displayName: null,
          categorySlug: null,
          flags: [],
          reasons: ['linha_malformada'],
          where: `${name}:${line}`,
        });
        continue;
      }
      if (rec.uf !== config.uf || rec.municipio !== config.rfbMunicipalityCode) {
        bump(counters, 'fora_do_municipio');
        continue;
      }
      const situation = situationFromRfbCode(rec.situacao_cadastral);
      if (situation !== 'ativa') {
        bump(counters, `situacao_${situation}`);
        // Fechou (ou nunca abriu) desde a carga anterior: o candidato antigo sai da fila.
        withdrawn.push({
          cnpj: buildCnpj(rec.cnpj_basico, rec.cnpj_ordem, rec.cnpj_dv),
          reason: 'situacao_nao_ativa',
        });
        continue;
      }
      if (rec.pais !== '' || rec.cidade_exterior !== '') {
        bump(counters, 'estabelecimento_no_exterior');
        continue;
      }
      const cnpj = buildCnpj(rec.cnpj_basico, rec.cnpj_ordem, rec.cnpj_dv);
      if (!isValidCnpj(cnpj)) {
        bump(counters, 'cnpj_invalido');
        quarantine.push({
          reason: 'cnpj_invalido',
          stage: 'estabelecimentos',
          cnpj: null,
          displayName: null,
          categorySlug: null,
          flags: [],
          reasons: ['cnpj_invalido'],
          where: `${name}:${line}`,
        });
        continue;
      }
      if (suppressed.has(cnpj)) {
        bump(counters, 'suprimido');
        continue;
      }
      const categorySlug = categoryForCnae(rec.cnae_principal);
      if (categorySlug === null) {
        bump(counters, 'cnae_fora_do_escopo');
        bump(unmapped, rec.cnae_principal.replace(/\D/g, '').slice(0, 2) || 'vazio');
        continue;
      }
      if (kept.has(cnpj)) {
        bump(counters, 'duplicado_cnpj');
        continue;
      }
      kept.set(cnpj, {
        cnpj,
        basico: rec.cnpj_basico,
        isMatriz: isMatrizByOrdem(rec.cnpj_ordem),
        tradeName: cleanText(rec.nome_fantasia),
        cnae: rec.cnae_principal,
        categorySlug,
        startedAt: isoDate(rec.data_inicio_atividade),
        street: cleanText(`${rec.tipo_logradouro} ${rec.logradouro}`),
        number: normalizeNumber(rec.numero),
        complement: cleanText(rec.complemento),
        neighborhood: cleanText(rec.bairro),
        postalCode: /^\d{8}$/.test(rec.cep) ? rec.cep : null,
        // Minimização: só registramos se EXISTIA contato, nunca o contato.
        hasPhone: rec.telefone1 !== '' || rec.telefone2 !== '',
        hasEmail: rec.email !== '',
      });
    }
    inputs.push(parsed.stats());
  }
  const basicos = new Set([...kept.values()].map((k) => k.basico));

  // ---- Passo 2: empresas (razão social e natureza jurídica) só dos CNPJ básicos mantidos
  const empresas = new Map<string, { legalName: string; legalNature: string }>();
  for (const [index, source] of input.empresas.entries()) {
    const parsed = parseRfbCsv(`Empresas${index}`, source, parseOptions);
    for await (const row of parsed.rows) {
      const rec = rowToRecord(EMPRESA_COLUMNS, row);
      if (!rec || !basicos.has(rec.cnpj_basico) || empresas.has(rec.cnpj_basico)) continue;
      empresas.set(rec.cnpj_basico, {
        legalName: rec.razao_social,
        legalNature: rec.natureza_juridica,
      });
    }
    inputs.push(parsed.stats());
  }

  // ---- Passo 3: simples/MEI
  const mei = new Map<string, boolean | null>();
  for (const [index, source] of input.simples.entries()) {
    const parsed = parseRfbCsv(`Simples${index}`, source, parseOptions);
    for await (const row of parsed.rows) {
      const rec = rowToRecord(SIMPLES_COLUMNS, row);
      if (!rec || !basicos.has(rec.cnpj_basico)) continue;
      mei.set(rec.cnpj_basico, rec.opcao_mei === 'S' ? true : rec.opcao_mei === 'N' ? false : null);
    }
    inputs.push(parsed.stats());
  }

  // ---- Passo 4: política de publicação, quarentena, slug e duplicidade provável (ordem estável)
  const candidates: Candidate[] = [];
  const categories = new Map<string, number>();
  const takenSlugs = new Set<string>();
  const seenKeys = new Map<string, string>();
  const flagsCount = {
    withPublishableAddress: 0,
    withPostalCode: 0,
    filiais: 0,
    possibleDuplicates: 0,
  };
  const analysis: SampleRow[] = [];

  for (const k of [...kept.values()].sort((a, b) => a.cnpj.localeCompare(b.cnpj))) {
    const base = empresas.get(k.basico);
    if (!base) {
      bump(counters, 'empresa_sem_cadastro_base');
      quarantine.push({
        reason: 'empresa_sem_cadastro_base',
        stage: 'montagem',
        cnpj: k.cnpj,
        displayName: null,
        categorySlug: k.categorySlug,
        flags: [],
        reasons: ['empresa_sem_cadastro_base'],
        where: null,
      });
      continue;
    }
    const decision = decidePublication({
      legalName: base.legalName,
      tradeName: k.tradeName,
      legalNatureCode: base.legalNature || null,
      isMei: mei.get(k.basico) ?? null,
      situation: 'ativa',
      address: { street: k.street, postalCode: k.postalCode, neighborhood: k.neighborhood },
      hasPhone: k.hasPhone,
      hasEmail: k.hasEmail,
    });
    if (!decision.eligible) {
      // Falida ou em liquidação pelo nome (decisão do dono, 29/11/2026): fora do guia, nem candidato nem quarentena.
      const reason = decision.reasons[0] ?? 'nao_elegivel';
      bump(counters, reason);
      if (reason === 'nome_indica_encerramento') withdrawn.push({ cnpj: k.cnpj, reason });
      continue;
    }
    const flags = [...decision.flags];
    if (!k.isMatriz) flags.push('filial');
    if (k.postalCode === null) flags.push('sem_cep');

    if (decision.quarantine || decision.displayName === null) {
      bump(counters, 'em_quarentena');
      quarantine.push({
        reason: decision.reasons[0] ?? 'sem_nome_publicavel',
        stage: 'montagem',
        cnpj: k.cnpj,
        displayName: decision.displayName,
        categorySlug: k.categorySlug,
        flags,
        reasons: decision.reasons,
        where: null,
      });
      analysis.push({
        cnpjMasked: maskCnpj(k.cnpj),
        outcome: 'quarentena',
        displayName: decision.displayName,
        categorySlug: k.categorySlug,
        hasPublishableAddress: false,
        flags,
        reasons: decision.reasons,
      });
      continue;
    }

    const name = decision.displayName;
    const publishAddress = decision.fields.address.publish;
    const address: CandidateAddress | null = publishAddress
      ? {
          street: k.street ? toDisplayName(k.street) : null,
          number: k.number,
          complement: k.complement ? toDisplayName(k.complement) : null,
          neighborhood: k.neighborhood ? toDisplayName(k.neighborhood) : null,
          postalCode: k.postalCode,
        }
      : null;

    const slug = uniqueSlug(slugify(name), takenSlugs);
    takenSlugs.add(slug);
    // Duplicidade provável (nome + CEP + número). NUNCA mescla: só sinaliza para revisão humana.
    const dupKey = `${slugify(name)}|${k.postalCode ?? ''}|${k.number ?? ''}`;
    const firstOwner = seenKeys.get(dupKey);
    let possibleDuplicateOf: string | null = null;
    if (firstOwner && k.postalCode !== null) {
      possibleDuplicateOf = firstOwner;
      flags.push('possivel_duplicidade');
      flagsCount.possibleDuplicates += 1;
    } else {
      seenKeys.set(dupKey, k.cnpj);
    }

    candidates.push({
      cnpj: k.cnpj,
      isMatriz: k.isMatriz,
      name,
      slug,
      categorySlug: k.categorySlug,
      cnae: k.cnae,
      startedAt: k.startedAt,
      nameSource: decision.fields.name.reason,
      address,
      flags,
      possibleDuplicateOf,
      provenance: {
        source: 'receita_federal',
        version: config.sourceVersion,
        license: config.license,
        collectedAt: config.collectedAt,
      },
    });
    bump(categories, k.categorySlug);
    if (address) flagsCount.withPublishableAddress += 1;
    if (k.postalCode) flagsCount.withPostalCode += 1;
    if (!k.isMatriz) flagsCount.filiais += 1;
    analysis.push({
      cnpjMasked: maskCnpj(k.cnpj),
      outcome: 'candidato',
      displayName: name,
      categorySlug: k.categorySlug,
      hasPublishableAddress: address !== null,
      flags,
      reasons: decision.reasons,
    });
  }

  // Amostra de auditoria estável: ordenada por hash do CNPJ mascarado + versão, primeiros N.
  const sampleSize = config.sampleSize ?? 100;
  const sample = [...analysis]
    .sort((a, b) =>
      sha(`${a.cnpjMasked}${a.displayName}${config.sourceVersion}`).localeCompare(
        sha(`${b.cnpjMasked}${b.displayName}${config.sourceVersion}`),
      ),
    )
    .slice(0, sampleSize);

  const { suppressedCnpjs: _omit, ...configForReport } = config;
  const jobId = sha(
    JSON.stringify({
      inputs: inputs.map((i) => [i.name, i.sha256]),
      config: { ...configForReport, suppressed: [...suppressed].sort() },
    }),
  ).slice(0, 16);

  // Defesa: um CNPJ que também saiu como candidato nesta carga (linha repetida na fonte) nunca é arquivado.
  const candidateCnpjs = new Set(candidates.map((c) => c.cnpj));
  const seenWithdrawn = new Set<string>();
  const withdrawals = withdrawn.filter((w) => {
    if (candidateCnpjs.has(w.cnpj) || seenWithdrawn.has(w.cnpj)) return false;
    seenWithdrawn.add(w.cnpj);
    return true;
  });

  return {
    candidates,
    quarantine,
    withdrawn: withdrawals,
    report: {
      jobId,
      config: { ...configForReport, suppressedCount: suppressed.size },
      inputs,
      counters: sortedObject(counters),
      totals: {
        candidates: candidates.length,
        quarantine: quarantine.length,
        keptAfterFilters: kept.size,
      },
      categories: sortedObject(categories),
      unmappedCnaePrefixes: sortedObject(unmapped),
      quality: flagsCount,
      sample,
    },
  };
}
