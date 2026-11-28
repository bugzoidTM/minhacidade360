/**
 * Varredura de segredos para o Git (portão do CI). Nunca imprime o valor encontrado.
 * Linha com o marcador `check-secrets:allow` é ignorada (uso restrito a testes/fixtures).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Senhas/valores de exemplo reconhecíveis: não são segredos. */
const PLACEHOLDER =
  /change[_-]?me|exemplo|example|placeholder|definir|your[_-]|xxxx|\$\{|<[a-z_ -]+>|^(?:postgres|password|test|senha|secret|root|admin|mc360)$/i;
/** Hosts de desenvolvimento onde senha fraca de exemplo é esperada. */
const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\]|db|postgres|postgis)$/i;

/** @type {{ id: string, re: RegExp, allow?: (m: RegExpExecArray) => boolean }[]} */
export const RULES = [
  {
    id: 'chave-privada',
    re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY(?: BLOCK)?-----/,
  },
  { id: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { id: 'slack-token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
  { id: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { id: 'telegram-bot-token', re: /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/ },
  { id: 'openai-key', re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/ },
  { id: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  {
    id: 'url-de-banco-com-senha',
    re: /\bpostgres(?:ql)?:\/\/([^:\s/@]+):([^@\s]+)@([^/\s:?#]+)/,
    allow: (m) => PLACEHOLDER.test(m[2] ?? '') || LOCAL_HOST.test(m[3] ?? ''),
  },
  {
    id: 'atribuicao-de-segredo',
    re: /\b(?:api[_-]?key|secret|token|passw(?:or)?d|senha)\b\s*[:=]\s*['"]([A-Za-z0-9_\-/+=.]{16,})['"]/i,
    allow: (m) => PLACEHOLDER.test(m[1] ?? ''),
  },
];

/** @returns {{ rule: string, line: number }[]} */
export function scanText(text) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, index) => {
    if (line.includes('check-secrets:allow')) return;
    for (const rule of RULES) {
      const match = rule.re.exec(line);
      if (match && !(rule.allow && rule.allow(match)))
        findings.push({ rule: rule.id, line: index + 1 });
    }
  });
  return findings;
}

/** Valores de .env.example: só vazios ou claramente de exemplo/locais. */
export function scanEnvExample(text) {
  const findings = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!m) return;
    const [, key, valueRaw] = m;
    const value = (valueRaw ?? '').trim();
    if (value === '' || /^(?:0|1|true|false|local|test|staging|production)$/.test(value)) return;
    if (
      /(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|PRIVATE)/.test(key ?? '') &&
      !PLACEHOLDER.test(value)
    ) {
      findings.push({ rule: 'env-example-com-valor-real', line: index + 1 });
    }
  });
  return findings;
}

const SKIP_DIRS = /(?:^|\/)(?:node_modules|dist|\.next|coverage|data)\//;
const SKIP_FILES = /(?:pnpm-lock\.yaml|\.(?:png|jpe?g|webp|woff2?|ico|pdf|zip|gz))$/i;

/** Varre arquivos rastreados e novos (não ignorados) sob `root`. */
export function scanRepo(root) {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\n')
    .filter(Boolean);
  const findings = [];
  let scanned = 0;
  for (const file of files) {
    if (SKIP_DIRS.test(file) || SKIP_FILES.test(file)) continue;
    const base = file.split('/').pop() ?? '';
    if (/^\.env(?:\..+)?$/.test(base) && !/\.example$/.test(base)) {
      findings.push({ file, rule: 'arquivo-.env-versionado', line: 0 });
      continue;
    }
    const path = join(root, file);
    let size;
    try {
      size = statSync(path).size;
    } catch {
      continue; // listado mas removido do disco
    }
    if (size > 1_000_000) continue;
    const text = readFileSync(path, 'utf8');
    scanned += 1;
    for (const f of scanText(text)) findings.push({ file, ...f });
    if (/\.env\.[\w.-]*example$|^\.env\.example$/.test(base)) {
      for (const f of scanEnvExample(text)) findings.push({ file, ...f });
    }
  }
  return { scanned, findings };
}
