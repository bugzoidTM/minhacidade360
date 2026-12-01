#!/usr/bin/env node
/**
 * Fork seletivo do God's Eye View (ADR 0016).
 *
 *   node scripts/sincronizar-gev.mjs <pasta-do-clone>   copia o fecho de imports de gev.config.json para vendor/
 *   node scripts/sincronizar-gev.mjs --verificar        confere vendor/ contra o manifesto (sem clone; usado no teste)
 *
 * Regras:
 *  - o clone precisa estar EXATAMENTE no commit fixado em gev.config.json;
 *  - só entram arquivos alcançados pelos imports das entradas (estáticos, dinâmicos literais e `new URL(..., import.meta.url)`);
 *  - import de pacote só se estiver em `externasPermitidas` (hoje: cesium);
 *  - nenhum caminho pode conter um termo da lista de vetos (vigilância, dado não comercial, serviço pago);
 *  - vendor/ nunca é editado à mão: mudança nossa fica fora dele (o manifesto de SHA-256 acusa).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const destino = join(raiz, 'vendor', 'gods-eye-view');
const manifestoPath = join(destino, 'ORIGEM.json');
const config = JSON.parse(readFileSync(join(raiz, 'gev.config.json'), 'utf8'));

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const vetado = (caminho) =>
  config.vetos.find((termo) => caminho.toLowerCase().includes(termo.toLowerCase())) ?? null;

/** Especificadores importados por um arquivo JS. Comentários saem antes (o JSDoc cita tipos com `import('x')`). */
export function especificadores(texto) {
  const fonte = texto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const achados = new Set();
  const padroes = [
    /\b(?:import|export)\s[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
    /new\s+URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url/g,
  ];
  for (const re of padroes) for (const m of fonte.matchAll(re)) achados.add(m[1]);
  return [...achados];
}

function fecho(clone) {
  const visitados = new Set();
  const externas = new Set();
  const fila = [...config.entradas];
  while (fila.length) {
    const atual = fila.shift();
    if (visitados.has(atual)) continue;
    const abs = join(clone, atual);
    if (!existsSync(abs)) throw new Error(`arquivo do fecho não existe no clone: ${atual}`);
    visitados.add(atual);
    if (!/\.(m?js)$/.test(atual)) continue; // JSON, imagens: copiados, não analisados
    for (const spec of especificadores(readFileSync(abs, 'utf8'))) {
      if (spec.startsWith('.')) {
        fila.push(posix.normalize(posix.join(posix.dirname(atual), spec)));
      } else {
        const pacote = spec.startsWith('@')
          ? spec.split('/').slice(0, 2).join('/')
          : spec.split('/')[0];
        if (!config.externasPermitidas.includes(pacote))
          throw new Error(`${atual} importa o pacote "${spec}", fora de externasPermitidas`);
        externas.add(pacote);
      }
    }
  }
  return { arquivos: [...visitados].sort(), externas: [...externas].sort() };
}

function listar(pasta, base = pasta) {
  return readdirSync(pasta).flatMap((nome) => {
    const abs = join(pasta, nome);
    return statSync(abs).isDirectory()
      ? listar(abs, base)
      : [relative(base, abs).split('\\').join('/')];
  });
}

function sincronizar(clone) {
  const head = execFileSync('git', ['-C', clone, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (head !== config.commit)
    throw new Error(`o clone está em ${head}; gev.config.json fixa ${config.commit}`);
  const { arquivos, externas } = fecho(clone);
  const todos = [...new Set([...arquivos, ...config.extras])].sort();
  const proibidos = todos.filter(vetado);
  if (proibidos.length) throw new Error(`caminhos vetados no fecho: ${proibidos.join(', ')}`);

  rmSync(destino, { recursive: true, force: true });
  const hashes = {};
  for (const arq of todos) {
    const conteudo = readFileSync(join(clone, arq));
    mkdirSync(dirname(join(destino, arq)), { recursive: true });
    writeFileSync(join(destino, arq), conteudo);
    hashes[arq] = sha256(conteudo);
  }
  const manifesto = {
    aviso:
      "Cópia SEM alteração de arquivos do God's Eye View (MIT, ver LICENSE nesta pasta). Gerado por scripts/sincronizar-gev.mjs — não editar à mão.",
    repositorio: config.repositorio,
    commit: config.commit,
    entradas: config.entradas,
    externas,
    arquivos: hashes,
  };
  writeFileSync(manifestoPath, `${JSON.stringify(manifesto, null, 2)}\n`);
  console.log(
    `ok: ${todos.length} arquivos do commit ${config.commit.slice(0, 7)} (externas: ${externas.join(', ') || 'nenhuma'})`,
  );
}

/** Confere vendor/ contra o manifesto e a configuração. Devolve a lista de problemas (vazia = ok). */
export function verificar() {
  if (!existsSync(manifestoPath)) return ['vendor/gods-eye-view/ORIGEM.json não existe'];
  const manifesto = JSON.parse(readFileSync(manifestoPath, 'utf8'));
  const problemas = [];
  if (manifesto.commit !== config.commit) problemas.push('commit do manifesto ≠ gev.config.json');
  if (JSON.stringify(manifesto.entradas) !== JSON.stringify(config.entradas))
    problemas.push('entradas do manifesto ≠ gev.config.json (rode a sincronização)');
  const presentes = listar(destino).filter((a) => a !== 'ORIGEM.json');
  for (const arq of presentes) {
    if (!(arq in manifesto.arquivos)) problemas.push(`arquivo fora do manifesto: ${arq}`);
    if (vetado(arq)) problemas.push(`caminho vetado: ${arq}`);
  }
  for (const [arq, hash] of Object.entries(manifesto.arquivos)) {
    const abs = join(destino, arq);
    if (!existsSync(abs)) problemas.push(`faltando: ${arq}`);
    else if (sha256(readFileSync(abs)) !== hash) problemas.push(`alterado à mão: ${arq}`);
  }
  if (!('LICENSE' in manifesto.arquivos)) problemas.push('LICENSE do original ausente');
  for (const ext of manifesto.externas)
    if (!config.externasPermitidas.includes(ext))
      problemas.push(`pacote externo não permitido: ${ext}`);
  return problemas;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2];
  if (arg === '--verificar') {
    const problemas = verificar();
    if (problemas.length) {
      console.error(problemas.join('\n'));
      process.exit(1);
    }
    console.log('ok: vendor/gods-eye-view confere com o manifesto');
  } else if (arg) {
    sincronizar(resolve(arg));
  } else {
    console.error('uso: sincronizar-gev.mjs <pasta-do-clone> | --verificar');
    process.exit(2);
  }
}
