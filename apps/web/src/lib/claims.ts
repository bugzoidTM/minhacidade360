/** Tipos, rótulos e utilitários das telas de reivindicação (espelham os contratos da API, sem dado inventado). */
import { api, fileToBase64, type ApiResult } from './browser-api';

export type ClaimStatus = 'pendente' | 'aprovada' | 'rejeitada' | 'cancelada';

export interface ClaimItem {
  id: string;
  status: ClaimStatus;
  relationship: string;
  message: string | null;
  decisionReason: string | null;
  createdAt: string;
  decidedAt: string | null;
  /** `public`: a página do perfil existe (está no ar). */
  business: { id: string; slug: string; name: string; city: string; public?: boolean };
  /** `inclusao` = empresa cadastrada pelo próprio dono, ainda não existia no guia (F1-08a). */
  kind?: 'posse' | 'inclusao';
  evidenceCount: number;
  /** Só a moderação recebe. */
  requester?: { name: string | null; email: string };
}

export interface EvidenceItem {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface ClaimDetail extends ClaimItem {
  evidence: EvidenceItem[];
}

export const STATUS_LABEL: Record<ClaimStatus, string> = {
  pendente: 'Em análise',
  aprovada: 'Aprovado',
  rejeitada: 'Rejeitado',
  cancelada: 'Cancelado',
};

export const RELATIONSHIP_LABEL: Record<string, string> = {
  proprietario: 'Proprietário(a)',
  socio: 'Sócio(a)',
  representante_legal: 'Representante legal',
};

export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_FILES = 3;
const ACCEPTED = new Set(['application/pdf', 'image/jpeg', 'image/png']);
export const FILE_ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';

/** Confere o arquivo ANTES de enviar (a API confere de novo, pelo conteúdo). Devolve a mensagem ou null. */
export function validateFile(file: Pick<File, 'name' | 'size' | 'type'>): string | null {
  if (!ACCEPTED.has(file.type)) return `“${file.name}”: envie um arquivo PDF, JPEG ou PNG.`;
  if (file.size === 0) return `“${file.name}” está vazio.`;
  if (file.size > MAX_FILE_BYTES)
    return `“${file.name}” tem mais de 2 MB. Reduza o tamanho e envie de novo.`;
  return null;
}

export const formatBytes = (n: number): string =>
  n >= 1024 * 1024
    ? `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`
    : `${Math.max(1, Math.round(n / 1024))} KB`;

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Bahia',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(d);
}

export async function uploadEvidence(
  claimId: string,
  file: File,
): Promise<ApiResult<{ id: string }>> {
  const problem = validateFile(file);
  if (problem)
    return {
      ok: false,
      status: 0,
      data: null,
      error: { code: 'arquivo_invalido', message: problem },
    };
  return api<{ id: string }>('POST', `/v1/claims/${claimId}/evidence`, {
    filename: file.name,
    contentType: file.type,
    dataBase64: await fileToBase64(file),
  });
}

export const evidenceHref = (claimId: string, evidenceId: string): string =>
  `/api/v1/claims/${claimId}/evidence/${evidenceId}`;
